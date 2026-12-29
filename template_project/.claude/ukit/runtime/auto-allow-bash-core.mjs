// auto-allow-bash core: PreToolUse hook that mints Bash(<binary>:*) allow rules into settings.local.json for
// frequently used commands. Shared by the in-proc chain step (hooks/auto-allow-bash.mjs) and the CLI entry used by
// auto-allow-bash.sh. ADVISORY: never blocks, emits nothing on stdout (infra failures are silent, as before:
// the command simply falls back to the normal permission prompt).
//
// Settings/usage updates run as ONE locked, atomic read-modify-write. The lock is the shared async-lock utility
// (`<usage>.lock` mkdir + owner file; same protocol as token-utils withFileLock / auto-prune-bash), the usage file
// being the single serialization point for both files written. Atomic tmp+rename writes: Claude Code re-reads
// settings.local.json, so a torn write would drop the whole allow list. FAIL-CLOSED on lock failure: busy/aborted/
// missing lock module => nothing is written, never an unlocked write.
//
// Deadline/abandon safety (in-proc): the deadline may abandon the step only BEFORE the write phase starts. All reads
// and the whole mutation are computed in memory first; `state.writing` flips just before the first append/write,
// and from then on the deadline no longer abandons (the short write phase completes, the lock is released in
// withAsyncLock's finally). An abandoned acquisition/compute phase observes `signal.aborted` and returns without
// writing, releasing the lock.
import fsSync from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const fsp = fsSync.promises;

// UKIT:AUTO-ALLOW:DENYLIST:BEGIN v1
// Single source of truth for basenames that must never be auto-minted as Bash(<token>:*) allow rules.
// reset-auto-permissions.mjs --sanitize imports these exports, so the hook and the sanitizer share ONE definition.
// Tokens are matched as whole words against the BASENAME (`./cd` / `/bin/cd` are denied like `cd`).
//   UKIT_DENY_SHELL_CONSTRUCT - shell reserved words, control constructs, compound openers and `builtin`.
//   UKIT_DENY_STATE_BUILTIN   - builtins that only mutate shell state/context (cd included). Real binaries that share
//                               a builtin name (/usr/bin/test, /bin/echo, printf, pwd) keep minting.
//   UKIT_DENY_WRAPPER         - executables that launch an arbitrary operand (W2-D02); skipping them would resolve
//                               BIN to the operand token and mint a nonsense wildcard rule.
// `time` is deliberately NOT denylisted: it stays in the token-skip list so `time ls` resolves to `ls`.
export const UKIT_DENY_SHELL_CONSTRUCT = 'for while until if then else elif fi do done case esac select function coproc { } [[ ]] ! builtin';
export const UKIT_DENY_STATE_BUILTIN = 'cd pushd popd source . exec export set unset alias trap declare typeset local readonly let shopt umask ulimit wait return exit shift break continue';
export const UKIT_DENY_WRAPPER = 'eval nice timeout xargs ssh su chroot docker sudo doas watch stdbuf noglob nohup setsid caffeinate pkexec runuser flock ionice parallel taskset setpriv chronic unshare systemd-run busybox';
// UKIT:AUTO-ALLOW:DENYLIST:END

const DENY_TOKENS = new Set(
  `${UKIT_DENY_SHELL_CONSTRUCT} ${UKIT_DENY_STATE_BUILTIN} ${UKIT_DENY_WRAPPER}`.split(/\s+/).filter(Boolean),
);
export const denyTokens = () => new Set(DENY_TOKENS);

const DANGEROUS_RE = /^(rm|sudo|dd|mkfs(\.[a-z0-9]+)?|shutdown|reboot|halt|poweroff|chown|killall|pkill)$/;
// A version suffix (python3.12, node18) or Windows pythonw names the same interpreter.
const INTERPRETER_RE = /^(bash|sh|zsh|fish|dash|ksh|node|nodejs|bun|deno|python|pythonw|ruby|perl|php|pwsh|powershell|cmd|wscript|cscript|osascript)([0-9]+(\.[0-9]+)*)?$/;
const SIMPLE_BRACE_RE = /^\$\{[A-Za-z_][A-Za-z_0-9]*\}/;
const ASSIGN_RE = /^[A-Za-z_][A-Za-z_0-9]*\+?=/;
const WORD_BREAK = ' \t;|&()<>\n';
const OPERATOR_BREAK = ';|&()<>\n';

// Binary resolution: a small shell-word scanner (NOT a whitespace split). Leading env assignments are skipped as
// WHOLE shell words (quoted values / $(...) containing spaces); if the first command word cannot be determined
// confidently (unbalanced quote/substitution, leading operator, redirection, subshell) '' is returned: nothing is
// minted and the normal permission prompt applies, which is always safe. Bounded to the first 4096 characters.
export function resolveBinary(commandIn) {
  let C = commandIn;
  let cut = false;
  if (C.length > 4096) { C = C.slice(0, 4096); cut = true; }
  const N = C.length;
  let I = 0;

  const scanSq = () => { // I is after the opening '
    const idx = C.indexOf("'", I);
    if (idx === -1) return false;
    I = idx + 1;
    return true;
  };
  const scanBt = () => { // I is after the opening backtick
    while (I < N) {
      const c = C[I];
      if (c === '\\') I += 2;
      else if (c === '`') { I += 1; return true; }
      else I += 1;
    }
    return false;
  };
  // I is AT a `$`. Understood: `$(...)`, plain `$NAME`-style, simple `${NAME}`; anything whose end cannot be proven
  // returns false. dq = scanning inside double quotes, where `$'` / `$"` are a literal dollar.
  const scanDollar = (dq) => {
    const n = C[I + 1];
    if (n === '(') { I += 2; return scanParen(); }
    if (n === '{') {
      const m = SIMPLE_BRACE_RE.exec(C.slice(I));
      if (!m) return false;
      I += m[0].length;
      return true;
    }
    if (n === '[') return false;
    if (n === "'" || n === '"') {
      if (!dq) return false;
      I += 1;
      return true;
    }
    I += 1;
    return true;
  };
  const scanDq = () => { // I is after the opening "
    while (I < N) {
      const c = C[I];
      if (c === '\\') I += 2;
      else if (c === '"') { I += 1; return true; }
      else if (c === '`') { I += 1; if (!scanBt()) return false; }
      else if (c === '$') { if (!scanDollar(true)) return false; }
      else I += 1;
    }
    return false;
  };
  // Not a full parser: anything scanDollar rejects, a `#`, a heredoc (`<<`) and `case` patterns give up (return false).
  const scanParen = () => { // I is after an opening ( - consume through its matching )
    const start = I;
    while (I < N) {
      const c = C[I];
      if (c === ')') {
        I += 1;
        return !C.slice(start, I).includes('case');
      }
      if (c === '#') return false;
      if (c === '<') { if (C[I + 1] === '<') return false; I += 1; }
      else if (c === '$') { if (!scanDollar(false)) return false; }
      else if (c === '(') { I += 1; if (!scanParen()) return false; }
      else if (c === "'") { I += 1; if (!scanSq()) return false; }
      else if (c === '"') { I += 1; if (!scanDq()) return false; }
      else if (c === '`') { I += 1; if (!scanBt()) return false; }
      else if (c === '\\') I += 2;
      else I += 1;
    }
    return false;
  };

  while (true) {
    while (I < N && (C[I] === ' ' || C[I] === '\t')) I += 1;
    if (I >= N) break;
    if (OPERATOR_BREAK.includes(C[I])) break;
    const ws = I;
    let ok = true;
    while (I < N) {
      const c = C[I];
      if (WORD_BREAK.includes(c)) break;
      if (c === '\\') I += 2;
      else if (c === "'") { I += 1; if (!scanSq()) { ok = false; break; } }
      else if (c === '"') { I += 1; if (!scanDq()) { ok = false; break; } }
      else if (c === '`') { I += 1; if (!scanBt()) { ok = false; break; } }
      else if (c === '$') { if (!scanDollar(false)) { ok = false; break; } }
      else I += 1;
    }
    if (!ok) break;
    // The word ran into the scan window's edge: it may continue past it.
    if (cut && I >= N) break;
    const word = C.slice(ws, I);
    if (ASSIGN_RE.test(word)) continue;
    // An all-digit word glued to a redirection operator is a file-descriptor prefix (`2>&1 ls`), not a binary.
    if (/^[0-9]+$/.test(word) && (C[I] === '<' || C[I] === '>')) break;
    // Wrappers may be spelled by path (`/usr/bin/env ls`): the basename decides.
    const base = word.slice(word.lastIndexOf('/') + 1);
    if (base === 'time' || base === 'command' || base === 'env') continue;
    return word;
  }
  return '';
}

// Returns the rule to mint for a command, or '' when nothing is eligible.
export function ruleForCommand(command) {
  // Bash command substitution strips trailing newlines (the .sh read the command that way).
  // A loop, not /\n+$/: that regex retries from every newline of a long run.
  const text = String(command ?? '');
  let end = text.length;
  while (end > 0 && text[end - 1] === '\n') end -= 1;
  const cmd = text.slice(0, end);
  if (!cmd) return '';
  const bin = resolveBinary(cmd);
  if (!bin) return '';
  // A leading dash is an option of a skipped wrapper or leftover junk, never a binary.
  if (bin.startsWith('-')) return '';
  if (!/^[a-zA-Z0-9._/-]+$/.test(bin)) return '';
  // `python.exe` and `BASH` (case-insensitive file systems) run the same program as `python` and `bash`.
  const base = path.posix.basename(bin).toLowerCase().replace(/\.(exe|cmd|bat|com)$/, '');
  if (DANGEROUS_RE.test(base)) return '';
  if (DENY_TOKENS.has(base)) return '';
  if (INTERPRETER_RE.test(base)) return '';
  return `Bash(${bin}:*)`;
}

const pathExists = async (p) => { try { await fsp.access(p); return true; } catch { return false; } };
async function readJson(p, fallback, unreadable = fallback) {
  if (!(await pathExists(p))) return fallback;
  try { return JSON.parse((await fsp.readFile(p, 'utf8')).replace(/^\uFEFF/, '')); } catch { return unreadable; }
}
async function writeJsonAtomic(p, value) {
  await fsp.mkdir(path.dirname(p), { recursive: true });
  const tempPath = `${p}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  try {
    // Keep CRLF, never write a BOM: nothing shows that a host reads settings.json with one.
    const eol = (await fsp.readFile(p, 'utf8').catch(() => '')).includes('\r\n') ? '\r\n' : '\n';
    await fsp.writeFile(tempPath, (JSON.stringify(value, null, 2) + '\n').replace(/\n/g, eol));
    await fsp.rename(tempPath, p);
  } catch (error) {
    try { await fsp.rm(tempPath, { force: true }); } catch {}
    throw error;
  }
}

/**
 * @param {{ payload?: object, projectRoot?: string, env?: object, runtimeDir?: string, deadlineMs?: number,
 *           signal?: AbortSignal, state?: { writing: boolean }, nowUtc?: string }} opts
 * @returns {Promise<string>} stdout (always '' - advisory, silent)
 */
export async function evaluateAutoAllowBash({ payload, projectRoot, env = process.env, runtimeDir = '', deadlineMs = 8000, signal, state = { writing: false }, nowUtc } = {}) {
  const startedAt = Date.now();
  const toolInput = payload?.tool_input;
  const command = toolInput && typeof toolInput.command === 'string' ? toolInput.command : '';
  const rule = ruleForCommand(command);
  if (!rule) return '';

  const root = projectRoot || process.cwd();
  const settingsPath = path.join(root, '.claude', 'settings.local.json');
  const usagePath = path.join(root, '.claude', 'ukit', 'permission-usage.json');
  const auditPath = path.join(root, '.claude', 'ukit', 'permission-audit.log');
  const now = nowUtc || `${new Date().toISOString().slice(0, 19)}Z`;
  const maxRules = Math.max(1, Number(env?.CLAUDE_AUTO_ALLOW_MAX_RULES) || 150);
  const aborted = () => signal?.aborted === true;

  let lockModule = null;
  try {
    if (runtimeDir) {
      const lockPath = path.join(runtimeDir, 'async-lock.mjs');
      if (await pathExists(lockPath)) lockModule = await import(pathToFileURL(lockPath).href);
    }
  } catch { lockModule = null; }

  const applyMutation = async () => {
    // Reads and compute are abandonable (aborted => return without writing); the write phase is not.
    // A settings file that will not parse stays as it is: rebuilding it from {} drops the owner's deny rules.
    const settings = await readJson(settingsPath, {}, null);
    if (aborted() || !settings) return;
    if (!settings.permissions || typeof settings.permissions !== 'object') settings.permissions = {};
    if (!Array.isArray(settings.permissions.allow)) settings.permissions.allow = [];
    const usage = await readJson(usagePath, {});
    if (aborted()) return;
    if (!usage.managedRules || typeof usage.managedRules !== 'object') usage.managedRules = {};

    const allow = settings.permissions.allow;
    const audits = [];
    let settingsChanged = false;
    let usageChanged = false;

    let added = false;
    if (!allow.includes(rule)) {
      allow.push(rule);
      settingsChanged = true;
      added = true;
      audits.push(['auto_add', { rule }]);
    }

    // LA-02: provenance is recorded ONLY when the hook itself added the rule (a pre-existing rule is
    // user-authored); already-managed rules keep lastSeen fresh; legacy records are never laundered.
    const prevMeta = usage.managedRules[rule];
    if (added) {
      usage.managedRules[rule] = {
        firstSeen: prevMeta && typeof prevMeta === 'object' && prevMeta.firstSeen ? prevMeta.firstSeen : now,
        lastSeen: now,
        added: true,
        addedBy: 'auto-allow-bash/prov2',
      };
      usageChanged = true;
    } else if (prevMeta && typeof prevMeta === 'object' && prevMeta.lastSeen !== now) {
      usage.managedRules[rule] = { ...prevMeta, lastSeen: now };
      usageChanged = true;
    }

    const managedSorted = Object.entries(usage.managedRules).sort((a, b) => {
      const ta = Date.parse(a[1]?.lastSeen || '') || 0;
      const tb = Date.parse(b[1]?.lastSeen || '') || 0;
      return tb - ta;
    });
    if (managedSorted.length > maxRules) {
      for (const [evictRule] of managedSorted.slice(maxRules)) {
        delete usage.managedRules[evictRule];
        usageChanged = true;
        const idx = allow.indexOf(evictRule);
        if (idx !== -1) { allow.splice(idx, 1); settingsChanged = true; }
        audits.push(['auto_prune_cap', { rule: evictRule, maxRules }]);
      }
    }

    if (aborted()) return;
    state.writing = true; // point of no return: the deadline no longer abandons the step
    for (const [event, extra] of audits) {
      await fsp.appendFile(auditPath, JSON.stringify({ ts: now, event, ...extra }) + '\n');
    }
    if (settingsChanged) await writeJsonAtomic(settingsPath, settings);
    if (usageChanged) await writeJsonAtomic(usagePath, usage);
  };

  try {
    // The lock directory lives beside the usage file, so its parent must exist BEFORE the lock is taken.
    await fsp.mkdir(path.dirname(settingsPath), { recursive: true });
    await fsp.mkdir(path.dirname(usagePath), { recursive: true });
    if (!lockModule || typeof lockModule.withAsyncLock !== 'function') return ''; // degraded install: fail closed
    // Bounded slice (min with remaining deadline minus cleanup reserve); exhaustion stays fail-closed.
    const lockDeadlineMs = lockModule.lockBudgetMs({ hookDeadlineMs: deadlineMs, startedAt, maxWaitMs: 3000 });
    const outcome = await lockModule.withAsyncLock(usagePath, { deadlineMs: lockDeadlineMs, signal }, applyMutation);
    if (!outcome.ok && typeof lockModule.journalDroppedLockMutation === 'function') {
      await lockModule.journalDroppedLockMutation(usagePath, { reason: outcome.reason, waitedMs: outcome.waitedMs });
    }
  } catch (error) {
    // A throw inside the locked mutation is also a dropped rule: record only the errno-style code.
    try {
      const code = /^[A-Z0-9_]{2,24}$/.test(String(error && error.code)) ? error.code : 'UNKNOWN';
      if (lockModule && typeof lockModule.journalDroppedLockMutation === 'function') {
        await lockModule.journalDroppedLockMutation(usagePath, { reason: `error:${code}`, waitedMs: Date.now() - startedAt });
      }
    } catch {}
  }
  return '';
}

// CLI (auto-allow-bash.sh): INPUT_FILE staged payload, PROJECT_ROOT. The deadline SIGKILLs: a wedged fs op parks a
// libuv thread and process.exit() would wait for it; the .sh masks the exit status (always exit 0).
const isCli = (() => { try { return !!process.argv[1] && fsSync.realpathSync(process.argv[1]) === fsSync.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isCli) {
  const deadlineMs = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 8000;
  setTimeout(() => { try { process.kill(process.pid, 'SIGKILL'); } catch {} }, deadlineMs).unref();
  let payload = {};
  try { payload = JSON.parse(await fsp.readFile(process.env.INPUT_FILE || '', 'utf8') || '{}'); } catch {}
  try {
    await evaluateAutoAllowBash({
      payload,
      projectRoot: process.env.PROJECT_ROOT || process.cwd(),
      env: process.env,
      runtimeDir: path.dirname(fileURLToPath(import.meta.url)),
      deadlineMs,
    });
  } catch {}
  process.exit(0);
}
