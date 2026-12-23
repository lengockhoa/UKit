// block-dangerous.mjs — C40 TASK-003 port of block-dangerous.sh into a
// dual-mode module (SPEC §FR-006, §8):
//
//   * `runHook(ctx)` — in-proc chain step. ctx = { payload, payloadText,
//     projectRoot, env, deadlineMs, signal } -> { code, stdout, stderr }.
//     Byte-identical verdicts to the .sh: dangerous pattern / unsafe rm verdict
//     -> identical permissionDecision JSON + `BLOCKED: <reason>` stderr; safe
//     command -> code 0 empty. Under the chain marker (UKIT_HOOK_CHAIN_RUNNER)
//     decisions are `ask` + code 2; on the direct host they are `deny` + code 0
//     (bypassPermissions auto-approves `ask` — TASK-223/probe verdict).
//   * `isDirectRun()` CLI mode — the .sh thin wrapper execs
//     `node block-dangerous.mjs` with the exact env contract the bash glue
//     produced (INPUT_FILE PROJECT_ROOT UKIT_HOOK_DEADLINE_MS
//     UKIT_SALVAGE_ACTIVE UKIT_SALVAGED_COMMAND).
//
// FAIL-CLOSED gate. The raw command and matched pattern are NEVER echoed —
// arguments and comments can carry secrets, and the pattern text itself
// restates the dangerous command. Truncated/degraded input salvages only a
// provably-complete tool_input.command via ukit/runtime/hook-field-salvage.mjs;
// anything else refuses `deny` — a partial command is never evaluated.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { salvageField } from '../ukit/runtime/hook-field-salvage.mjs';
import { isTempGarbage, shellPath } from '../ukit/runtime/tmp-clean.mjs';

export const hookFailClosed = true;

// POSIX [[:space:]] exactly (grep -E semantics; JS \s also matches unicode).
const SP = '[\\t\\n\\v\\f\\r ]';

// --- byte-pinned verdicts ----------------------------------------------------
const REASON_DANGEROUS =
  'Dangerous command pattern detected; it could cause irreversible damage. UKit defers this to a human decision.';
const REASON_UNSAFE_TARGET =
  'Unsafe delete target detected; recursive force-delete could cause irreversible damage. UKit defers this to a human decision.';
const REASON_GENERIC_RM =
  'Recursive force-delete outside safe cleanup targets (dist/build/coverage/.next/.nuxt/.turbo/tmp/.cache/node_modules) is destructive. UKit defers this to a human decision.';
// Clearing the temp folder is wanted: say what works instead of only refusing.
const TEMP_HINT =
  ' Temp files: name one literal path inside the temp folder, or run `node .claude/ukit/runtime/tmp-clean.mjs rm <path>...` / `clean`.';
const REASON_SALVAGE_REFUSAL =
  'UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound) and the command could not be recovered, so dangerous-command gate cannot prove it safe.';

const TIMEOUT_REFUSAL = {
  code: 2,
  stdout:
    '{"systemMessage":"UKit dangerous-command gate timed out before finishing its scan; blocked fail-closed rather than pass an uninspected payload."}\n',
  stderr:
    'BLOCKED: dangerous-command gate timed out; blocked fail-closed rather than pass an uninspected payload.\n',
};
const CRASH_REFUSAL = {
  code: 2,
  stdout:
    '{"systemMessage":"UKit dangerous-command gate crashed before finishing its scan; blocked fail-closed rather than pass an uninspected payload. Run `ukit install` if this repeats."}\n',
  stderr: 'BLOCKED: dangerous-command gate crashed; payload never inspected (fail-closed).\n',
};

// ukit_emit_permission_decision parity (hook-input.sh): the JSON shape is
// harness-agnostic, the exit code is not — direct host exits 0 (non-zero
// discards stdout), chain exits 2 (bridge parses stdout only on code 2).
// stderr always carries the BLOCKED line.
function emitDecision(decision, reason, env) {
  const inChain = Boolean(env.UKIT_HOOK_CHAIN_RUNNER);
  return {
    code: inChain ? 2 : 0,
    stdout:
      `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"${decision}",` +
      `"permissionDecisionReason":"${reason}"}}\n`,
    stderr: `BLOCKED: ${reason}\n`,
  };
}
const emitDangerous = (reason, env) =>
  emitDecision(env.UKIT_HOOK_CHAIN_RUNNER ? 'ask' : 'deny', reason, env);
const emitRefusal = (env) => emitDecision('deny', REASON_SALVAGE_REFUSAL, env);

// --- command extraction ------------------------------------------------------
// jq/node heredoc parity: tool_input.command string, else ''.
function extractCommand({ rawInput, env }) {
  if (env.UKIT_SALVAGE_ACTIVE === '1') {
    // TASK-003 degraded path: the wrapper already recovered a COMPLETE command —
    // skip normal extraction (the staged prefix would not parse anyway).
    return { command: env.UKIT_SALVAGED_COMMAND ?? '' };
  }
  try {
    const payload = JSON.parse(rawInput || '{}');
    const command = payload?.tool_input?.command;
    return { command: typeof command === 'string' ? command : '' };
  } catch {
    return { unparseable: true };
  }
}

// --- verbatim ports of the .sh scan semantics ---------------------------------
// CMD_HEAD=$(echo "$COMMAND" | sed -E 's/^[[:space:]]*//' | awk '{print $1}' | basename)
const SAFE_TEXT_HEADS = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'awk', 'sed', 'echo', 'printf', 'cat']);
const PIPE_TO_SHELL_RE = new RegExp(`\\|${SP}*(bash|sh|zsh|eval|xargs)(${SP}|$)`, 'm');

// DANGEROUS_PATTERNS — grep -E semantics preserved. Verified against BSD/GNU
// grep: the fork-bomb entry's `{` is an invalid interval, so it (and every
// other entry) is a literal substring except the three that carry real ERE.
const DANGEROUS_LITERALS = [
  'rm -rf /',
  'rm -rf ~',
  'git push --force',
  'git push -f',
  'git reset --hard',
  'git clean -fd',
  '> /dev/sda',
  'mkfs.',
  ':(){ :|:& };:',
  'dd if=/dev/',
];
const DANGEROUS_REGEXES = [
  // "rm -rf \.?\.([[:space:]]|$)" — rm -rf . / rm -rf .. (+ trailing ws/EOL)
  new RegExp(`rm -rf \\.?\\.(${SP}|$)`, 'm'),
  /git checkout \./,
  // git clean with any flag cluster/order containing f (-df, -xdf, -f -d, --force)
  new RegExp(`git clean${SP}+(?:[^;&|\\n]*${SP})?(?:-[a-zA-Z]*f[a-zA-Z]*|--force)(?:${SP}|$)`),
  // git push with -f/--force/+refspec AFTER the remote/branch
  new RegExp(`git push${SP}+[^;&|\\n]*${SP}(?:-[a-zA-Z]*f[a-zA-Z]*|--force[a-z-]*)(?:${SP}|$)`),
  new RegExp(`git push${SP}+[^;&|\\n]*${SP}\\+[^\\t\\n\\v\\f\\r ]`),
  // git checkout -- .  (same effect as git checkout .)
  new RegExp(`git checkout${SP}+--${SP}+\\.(?:${SP}|$)`),
  /git restore \./,
];

// rm segment analysis — byte-identical port of the .sh per-segment allowlist.
const SAFE_NAMES = '(?:dist|build|coverage|\\.next|\\.nuxt|\\.turbo|tmp|temp|\\.cache|node_modules)';
const SAFE_ONE_TARGET_RE = new RegExp(`^(?:\\./)?${SAFE_NAMES}(?:/.*)?$`);
const UNSAFE_ONE_TARGET_RE = /^(\/.*|~|~\/.*|\.\.|\.\.\/.*|\.)$/;
const RM_WORD_RE = new RegExp(`(^|[;&|${SP.slice(1, -1)}"'])rm([${SP.slice(1, -1)}"']|$)`, 'm');
const UNSAFE_TARGET_RE = new RegExp(`(^|${SP})(\\/|~|\\.\\.?($|\\/)|\\.($|\\/))`, 'm');
const SAFE_DELETE_RE = new RegExp(`(^|${SP})(\\./)?${SAFE_NAMES}(\\/|${SP}|$)`, 'm');
const HAS_RECURSIVE_RE = new RegExp(`(^|${SP})--recursive|(^|${SP})-[a-zA-Z]*[rR]`, 'm');
const HAS_FORCE_RE = new RegExp(`(^|${SP})--force|(^|${SP})-[a-zA-Z]*f`, 'm');

const basename = (token) => token.split('/').pop();

// BUG-C90-04 (FR-001): a shell word is formed AFTER quote removal and
// backslash escapes, so `r''m`, `r""m`, `r'm'`, `\rm` are all the single word
// `rm`. Whitespace-splitting the raw text leaves those splices inside token[0]
// and the literal 'rm' comparison below would silently pass them. Minimal
// normalization only (strip ' " \, then basename) — this is not a shell
// parser; every other token keeps its raw bytes.
const normalizeExecWord = (token) => basename(token.replace(/['"\\]/g, ''));

// ukit_canonical_path parity: realpath -m semantics — resolve the deepest
// existing ancestor, append the lexical remainder; unresolvable -> '' (the
// caller fails closed, never silently allows). UKIT_REALPATH_MISSING=1 (set by
// the wrapper when no system realpath exists) forces the same fail-closed —
// the pre-port gate could not prove containment without realpath.
//
// TASK-007 (C79-09): every fs probe below is ASYNC (libuv) and raced against
// the remaining scan budget — never realpathSync/lstatSync. A sync probe on a
// stalled mount pins the event loop, so runHook's Promise.race deadline timer
// can never fire and the gate freezes instead of refusing. A timed-out or
// erroring probe degrades to the lexical ancestor walk; a timed-out final
// realpath returns '' => downstream fail-closed.
const FS_OP_BUDGET_MS = 3000;

function timedFs(op, deadlineMs, signal) {
  if (signal && signal.aborted) return Promise.reject(new Error('aborted'));
  const budget = Number.isFinite(deadlineMs) ? deadlineMs : FS_OP_BUDGET_MS;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('fs probe timed out')), Math.max(0, budget));
    if (timer && typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([op(), timeout]).finally(() => clearTimeout(timer));
}

// Windows: Node returns C:\\… paths while the gate's containment checks and the
// project-relative joins use '/'; compare in one separator form.
const toSlash = (s) => (process.platform === 'win32' ? s.replace(/\\/g, '/') : s);

async function canonicalPath(p, env, deadlineMs, signal) {
  const raw = await canonicalPathRaw(typeof p === 'string' ? toSlash(p) : p, env, deadlineMs, signal);
  return raw ? toSlash(raw) : raw;
}

async function canonicalPathRaw(p, env, deadlineMs, signal) {
  if (env && env.UKIT_REALPATH_MISSING === '1') return '';
  const deadlineAt = Date.now() + (Number.isFinite(deadlineMs) ? deadlineMs : FS_OP_BUDGET_MS);
  const remaining = () => deadlineAt - Date.now();
  try {
    const out = await timedFs(() => fsp.realpath(p), remaining(), signal);
    if (out) return out;
  } catch {}
  let rest = '';
  let cur = p;
  const existsOrLink = async (q) => {
    try {
      await timedFs(() => fsp.lstat(q), remaining(), signal);
      return true;
    } catch {
      return false;
    }
  };
  while (cur && cur !== '/' && !(await existsOrLink(cur))) {
    rest = `/${path.basename(cur)}${rest}`;
    const parent = cur.slice(0, cur.lastIndexOf('/')) || (cur.startsWith('/') ? '/' : cur);
    if (parent === cur) break;
    cur = parent;
  }
  if (!cur) cur = '/';
  try {
    const out = await timedFs(() => fsp.realpath(cur), remaining(), signal);
    return `${out}${rest}`;
  } catch {
    return '';
  }
}

async function evaluate({ command, projectRoot, env, deadlineMs, signal }) {
  if (!command) return { code: 0, stdout: '', stderr: '' };
  if (signal && signal.aborted) return TIMEOUT_REFUSAL;
  const deadlineAt = Date.now() + (Number.isFinite(deadlineMs) ? deadlineMs : FS_OP_BUDGET_MS);
  const remaining = () => deadlineAt - Date.now();

  // Quoted-span scrub: only when the invoked command is a pure text tool AND
  // its output cannot reach a shell — `echo "rm -rf /" | bash` executes the
  // quoted text, so it must never be scrubbed.
  const head = (command.trimStart().split(/\s+/)[0] || '');
  const cmdHead = normalizeExecWord(head);
  let scan = command;
  // A quoted-delimiter heredoc body is inert literal text (no expansion, no execution) when the
  // command that RECEIVES it is a pure text tool — wherever it sits in a compound command
  // (`cd x && cat > f <<'EOF'`). An interpreter (`python3 - <<'EOF'`, `bash <<'EOF'`) executes its
  // body, and a pipe on the heredoc line can forward it to one, so those stay scanned. Unquoted
  // delimiters expand $(...) and stay scanned too. Only the body is dropped.
  if (!PIPE_TO_SHELL_RE.test(command)) {
    scan = scan.replace(/^([^\n]*?)(<<-?[ \t]*(['"])([A-Za-z_]\w*)\3([^\n]*)\n)[\s\S]*?\n[ \t]*\4[ \t]*(?=\n|$)/gm,
      (whole, before, opener, _q, _d, after) => {
        if (/[|`]|\$\(/.test(before) && !/[;&]/.test(before.split(/[|`]/).pop() || '')) return whole;
        if (/[|`]|\$\(/.test(after)) return whole;
        const last = before.split(/&&|\|\||[;&]/).pop().trim();
        const word = normalizeExecWord(last.split(/\s+/)[0] || '');
        return SAFE_TEXT_HEADS.has(word) ? `${before}${opener}Q` : whole;
      });
  }
  if (SAFE_TEXT_HEADS.has(cmdHead) && !PIPE_TO_SHELL_RE.test(command)) {
    // A quoted-delimiter heredoc body (<<'EOF') is inert literal text — no
    // expansion, no execution. Unquoted delimiters expand $(...) so they stay
    // scanned. Only the body is dropped; the command line itself is still scanned.
    scan = command
      .replace(/(<<-?[ \t]*(['"])([A-Za-z_][\w]*)\2[^\n]*\n)[\s\S]*?\n[ \t]*\3[ \t]*(?=\n|$)/g, '$1Q')
      .replace(/'[^']*'/g, "'Q'")
      .replace(/"[^"]*"/g, '"Q"');
  }

  // Garbage in the OS temp folder may go. Not when this command could still move the target: a new link or another TMPDIR.
  const hint = /\/tmp\b|\/var\/folders\/|\bTMPDIR\b|[\\/]Temp[\\/]/.test(scan) ? TEMP_HINT : '';
  const tempStable = !/\bln\b|\bmklink\b|TMPDIR/.test(scan.replace(/\$TMPDIR\b|\$\{TMPDIR\}/g, ''));
  // Something else may have changed or emptied the variable: `$TMPDIR/usr` would then be `/usr`.
  const varStable = !/\b(?:unset|source|eval|read|env|sudo|su|doas)\b|(?:^|[;&|({\n])\s*\.\s/.test(scan);
  const SHELL_ROOT = process.platform === 'win32' ? [...'abcdefghijklmnopqrstuvwxyz', 'usr', 'bin', 'var', 'opt', 'clangarm64', 'clang64', 'ucrt64', 'mingw32', 'etc', 'dev', 'proc', 'tmp', 'home', 'cmd', 'mingw64', 'Users', 'Windows'] : []; // what `/` is in Git Bash
  const atRoot = (top) => { const lit = top.split(/[*?[]/)[0]; try { return [...fs.readdirSync('/'), ...SHELL_ROOT].some((n) => (lit === top ? n.toLowerCase() === top.toLowerCase() : n.toLowerCase().startsWith(lit.toLowerCase()))); } catch { return true; } };
  const isTempTarget = (word) => {
    if (!tempStable) return false;
    // "$TMPDIR/x", "$TMPDIR"/x and $TMPDIR/x are the same word (single quotes would keep the name literal).
    const v = /^(?:"(\$TMPDIR|\$\{TMPDIR\})(\/[^"'$`\\\s]+)"|"(\$TMPDIR|\$\{TMPDIR\})"(\/[^"'$`\\\s]+)|(\$TMPDIR|\$\{TMPDIR\})(\/[^"'$`\\\s]+))$/.exec(word);
    const q = /^(["'])([^"'$`\s]+)\1$/.exec(word);
    if (v && (!varStable || atRoot((v[2] ?? v[4] ?? v[6]).split('/').find(Boolean) ?? ''))) return false;
    let t = v ? (v[1] ?? v[3] ?? v[5]) + (v[2] ?? v[4] ?? v[6]) : q ? q[2] : word;
    if (t.length > 1) t = t.replace(/\/+$/, '');
    if (!v && t.includes('$')) return false;
    try { return isTempGarbage(shellPath(t, env), { env, projectRoot }); } catch { return false; }
  };
  // A plain delete of nothing but such paths is settled here, so the literal patterns below never see it.
  scan = scan.split(/([;&|\n])/).map((segment) => {
    const words = segment.trim().split(/\s+/).filter((w) => !/^2?>{1,2}\/dev\/null$/.test(w));
    if (/^(?:then|do|else)$/.test(words[0])) words.shift();
    if (words[0] !== 'rm') return segment;
    const rest = words.slice(1); let n = 0;
    while (/^-[a-zA-Z]+$|^--(?:recursive|force|verbose)$/.test(rest[n] ?? '')) n += 1;
    if (rest[n] === '--') n += 1;
    const targets = rest.slice(n);
    return targets.length && targets.every(isTempTarget) ? ' true ' : segment;
  }).join('');

  // Blank runs between words are one separator to the shell: `git  reset  --hard` and
  // `git<TAB>push -f` run exactly like the single-space spelling, so the single-space literals
  // below must see them collapsed (newlines stay: they separate commands).
  const flatScan = scan.replace(/[ \t]+/g, ' ');
  for (const literal of DANGEROUS_LITERALS) {
    if (flatScan.includes(literal)) return emitDangerous(REASON_DANGEROUS + (literal.startsWith('rm ') ? hint : ''), env);
  }
  for (const re of DANGEROUS_REGEXES) {
    if (re.test(flatScan)) return emitDangerous(REASON_DANGEROUS, env);
  }


  // rm handling: allow safe cleanup targets only; everything else defers.
  const projectRootCanon = await canonicalPath(projectRoot, env, remaining(), signal);

  let verdictUnsafe = false;
  let verdictGeneric = false;
  let directSeen = false;

  // R6-4: a quoted `"$P"` target is a directory this same command just created with
  // `P=$(mktemp -d …)` — safe to remove. Only when that assignment is the ONLY place the
  // name appears unexpanded. Builtins can assign through COMPUTED names (read/getopts/
  // printf -v/eval/((…))/wait -p …), so enumerating them is unsound: instead EVERY other
  // segment must start with a literal allow-listed command that cannot assign shell
  // variables, and the command may hold no other substitution/arithmetic/grouping syntax.
  const segments = scan.split(/[;&|\n]/);
  const mktempVars = new Map(); // name -> index of the segment that assigned it
  const MKTEMP_ASSIGN = /^\s*([A-Za-z_]\w*)=\$\(\s*mktemp((?:\s+[-\w.\/]+)*)\s*\)\s*$/;
  const SAFE_HEAD = new Set(['cd', 'echo', 'ls', 'cat', 'cp', 'mv', 'mkdir', 'touch', 'git', 'node', 'npm', 'npx', 'yarn', 'pnpm', 'tar', 'unzip', 'grep', 'find', 'true', 'pwd', 'rm', 'sed', 'head', 'tail', 'wc', 'diff', 'cmp']);
  const otherSegmentsSafe = segments.every((seg) => {
    if (!seg.trim() || MKTEMP_ASSIGN.test(seg)) return true;
    const head = seg.trim().split(/\s+/)[0];
    return SAFE_HEAD.has(head);
  });
  const scanWithoutAssigns = scan.split('\n').join(';').split(/(?=[;&|])/).map((s) => s.replace(/^([;&|]+\s*)?[A-Za-z_]\w*=\$\(\s*mktemp[^)]*\)/, '$1')).join('');
  const plainBraces = scanWithoutAssigns.replace(/\$\{[A-Za-z_]\w*\}/g, '$V');
  const exoticSyntax = /\$\(|`|\$'|\$"|\(\(|[(){}]|\beval\b|\bprintf\b/.test(plainBraces);
  if (otherSegmentsSafe && !exoticSyntax) segments.forEach((seg, idx) => {
    const m = MKTEMP_ASSIGN.exec(seg);
    if (!m || !/(^|\s)-[a-zA-Z]*d/.test(m[2]) || /(^|\s)-[a-zA-Z]*u/.test(m[2])) return;
    const bare = scan.match(new RegExp(`(^|[^$\\w{])${m[1]}(?!\\w)`, 'g')) || [];
    if (bare.length === 1 && !mktempVars.has(m[1])) mktempVars.set(m[1], idx);
  });
  const isFreshTempTarget = (target, idx) => {
    const v = /^"\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))"$/.exec(target);
    const name = v && (v[1] || v[2]);
    return Boolean(name) && mktempVars.has(name) && mktempVars.get(name) < idx;
  };

  for (const [segIdx, rawSegment] of segments.entries()) {
    const segment = rawSegment;
    if (!segment) continue;
    const tokens = segment.trimStart().split(/\s+/).filter(Boolean);
    if (normalizeExecWord(tokens[0] || '') !== 'rm') continue;

    // flags: leading -x tokens until `--` or the first non-flag word.
    let hasR = false;
    let hasF = false;
    let i = 1;
    for (; i < tokens.length; i += 1) {
      const t = tokens[i];
      if (t === '--') break;
      if (!t.startsWith('-')) break;
      if (t === '--recursive') hasR = true;
      else if (t === '--force') hasF = true;
      else if (t.startsWith('--')) { /* other long flag: ignore */ }
      else {
        if (/[rR]/.test(t)) hasR = true;
        if (t.includes('f')) hasF = true;
      }
    }
    if (!(hasR && hasF)) continue;
    directSeen = true;

    // targets: the first non-flag word and every later non-dash word.
    const targets = [];
    {
      let saw = false;
      for (let j = 1; j < tokens.length; j += 1) {
        const t = tokens[j];
        if (!saw) {
          if (t === '--') {
            saw = true;
            continue;
          }
          if (t.startsWith('-')) continue;
          saw = true;
          targets.push(t);
        } else if (!t.startsWith('-')) {
          targets.push(t);
        }
      }
    }

    let allSafe = true;
    let anyUnsafe = false;
    for (let target of targets) {
      // Strip ONE trailing slash (never shrink a bare `/` or `~` to '').
      // A fully-quoted literal word is the same word after shell quote removal.
      const q = /^(["'])([^"'$`\\\s]+)\1$/.exec(target);
      if (q) target = q[2];
      if (target.length > 1 && target.endsWith('/')) target = target.slice(0, -1);
      if (isFreshTempTarget(target, segIdx)) {
        // created by this command's own `mktemp -d`: always inside the OS temp area
      } else if (isTempTarget(target)) {
        // leftovers of finished work
      } else if (UNSAFE_ONE_TARGET_RE.test(target)) {
        anyUnsafe = true;
        allSafe = false;
      } else if (SAFE_ONE_TARGET_RE.test(target)) {
        // TASK-013 containment gate: the allowlisted NAME is not enough — the
        // canonical target must live inside the canonical project root.
        if (target.includes('..')) {
          allSafe = false;
        } else {
          const abs = target.startsWith('/') ? target : `${projectRootCanon}/${target}`;
          const canon = await canonicalPath(abs, env, remaining(), signal);
          if (!projectRootCanon || !canon || !canon.startsWith(`${projectRootCanon}/`)) {
            allSafe = false;
          }
        }
      } else {
        allSafe = false;
      }
    }
    if (anyUnsafe) verdictUnsafe = true;
    else if (!allSafe) verdictGeneric = true;
  }

  if (!directSeen && RM_WORD_RE.test(scan) && HAS_RECURSIVE_RE.test(scan) && HAS_FORCE_RE.test(scan)) {
    // Whole-command fallback (wrapped/quoted rm, flags after targets): unsafe
    // wins over the allowlist — a safe word elsewhere never legitimises an
    // absolute/home/parent target we can also see.
    if (UNSAFE_TARGET_RE.test(scan)) verdictUnsafe = true;
    else if (!SAFE_DELETE_RE.test(scan)) verdictGeneric = true;
  }

  if (verdictUnsafe) return emitDangerous(REASON_UNSAFE_TARGET + hint, env);
  if (verdictGeneric) return emitDangerous(REASON_GENERIC_RM + hint, env);
  return { code: 0, stdout: '', stderr: '' };
}

// --- SPEC §8 chain-step entry --------------------------------------------------
export async function runHook(ctx) {
  const env = (ctx && ctx.env) || {};
  const projectRoot =
    env.CLAUDE_PROJECT_DIR || (ctx && ctx.projectRoot) || env.PROJECT_ROOT || process.cwd();
  const deadlineMs =
    Number.parseInt((ctx && ctx.deadlineMs) ?? env.UKIT_HOOK_DEADLINE_MS ?? '', 10) || 3000;

  const rawInput =
    typeof (ctx && ctx.payloadText) === 'string' && ctx.payloadText.length > 0
      ? ctx.payloadText
      : (() => {
          try {
            return JSON.stringify((ctx && ctx.payload) ?? {});
          } catch {
            return '';
          }
        })();

  let extracted = extractCommand({ rawInput, env });
  if (extracted.unparseable) {
    // The .sh only salvages on a staging-degraded flag; in-proc there is no flag
    // — an unparseable payloadText IS the degradation. `{"…`-prefixed text that
    // fails to parse is a truncated payload: salvage tool_input.command only
    // when provably complete, else refuse deny (a partial command is never
    // evaluated). Non-JSON garbage is nothing to scan -> pass, same as jq
    // failing on the .sh path.
    if (rawInput.trimStart().startsWith('{')) {
      const salvaged = salvageField(rawInput, 'tool_input.command');
      if (!salvaged.complete || salvaged.value === null) return emitRefusal(env);
      extracted = { command: salvaged.value };
    } else {
      extracted = { command: '' };
    }
  }

  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(TIMEOUT_REFUSAL), Math.max(1, deadlineMs));
    if (timer && typeof timer.unref === 'function') timer.unref();
  });
  try {
    const run = (async () => {
      if (ctx && ctx.signal && ctx.signal.aborted) return TIMEOUT_REFUSAL;
      return evaluate({
        command: extracted.command,
        projectRoot,
        env,
        deadlineMs,
        signal: ctx && ctx.signal,
      });
    })();
    return await Promise.race([run, timeout]);
  } catch {
    return CRASH_REFUSAL;
  } finally {
    clearTimeout(timer);
  }
}

// --- direct-run CLI mode (the .sh thin wrapper's target) -----------------------
export function isDirectRun() {
  try {
    const invoked = process.argv[1] ? fs.realpathSync(process.argv[1]) : '';
    const self = fs.realpathSync(fileURLToPath(import.meta.url));
    return invoked === self;
  } catch {
    return false;
  }
}

async function main() {
  const env = process.env;
  const HOOK_DEADLINE_MS = Number.parseInt(env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
  // Fail-closed (BUG-C21-03 parity): the deadline bounds the WHOLE scan —
  // extraction plus evaluation. A wedged scan (stalled realpath, dead mount)
  // must refuse exactly like runHook's TIMEOUT_REFUSAL, never silently pass an
  // uninspected payload: the pre-port .sh had no scan deadline, so a hang ended
  // as a non-zero hook error = blocked; a silent exit 0 would pass it.
  const timer = setTimeout(() => {
    try { process.stdout.write(TIMEOUT_REFUSAL.stdout); } catch {}
    try { process.stderr.write(TIMEOUT_REFUSAL.stderr); } catch {}
    process.exit(TIMEOUT_REFUSAL.code);
  }, HOOK_DEADLINE_MS);
  if (timer && typeof timer.unref === 'function') timer.unref();

  let rawInput = '';
  try {
    rawInput = await fsp.readFile(env.INPUT_FILE || '', 'utf8');
  } catch {}
  const projectRoot = env.PROJECT_ROOT || env.CLAUDE_PROJECT_DIR || process.cwd();

  try {
    const extracted = extractCommand({ rawInput, env });
    const command = extracted.unparseable ? '' : extracted.command;
    const verdict = await evaluate({ command, projectRoot, env, deadlineMs: HOOK_DEADLINE_MS });
    if (verdict.stdout) process.stdout.write(verdict.stdout);
    if (verdict.stderr) process.stderr.write(verdict.stderr);
    process.exit(verdict.code);
  } catch {
    // Fail-closed (guard parity): a crash means the payload was never
    // inspected — refuse, never a silent non-blocking hook error.
    if (CRASH_REFUSAL.stdout) process.stdout.write(CRASH_REFUSAL.stdout);
    if (CRASH_REFUSAL.stderr) process.stderr.write(CRASH_REFUSAL.stderr);
    process.exit(CRASH_REFUSAL.code);
  }
}

if (isDirectRun()) {
  main();
}
