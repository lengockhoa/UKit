// protect-files.mjs — UKit file guard: the single PreToolUse policy for concrete dangerous file mutations.
//
// UKit v4 contract (one implementation; protect-files.sh is a thin staging wrapper that execs this module):
//   * Decides from the tool call's explicit action + target path(s) only — never from prompt prose or from words
//     such as "publish", "delete" or "STOP" in a document.
//   * Narrow protected set (rule IDs below): credentials/private keys, Git internals, protected system paths and
//     owner-protected assets (UKit's local permission/security state + `.ukit/storage/config.json`
//     `fileGuard.protectedPaths`). Lockfiles, node_modules, CI files, migrations, fixtures and `.env.example`
//     are ordinary project files and pass.
//   * A refusal names the action, the target category and the rule ID; it never echoes the path or file content,
//     never locks the session, never touches unrelated files and never asks for another model turn.
//   * Chain marker (UKIT_HOOK_CHAIN_RUNNER) → `ask` + code 2 (a human can approve through the host's permission
//     path); direct host → `deny` + code 0 (bypassPermissions auto-approves `ask`).
//
// Coverage (reported honestly, see docs): Edit/Write/MultiEdit/NotebookEdit targets, and Bash commands whose
// write/delete/move targets are literal words (redirects, heredocs, tee, sed/perl -i, cp/mv/install/dd/ln
// destinations, rm/unlink/shred/truncate/mv sources, and the same inside `bash -c`, `echo … | bash`, `bash <<EOF`). Writes made inside scripts, through
// variables/command substitution, by subprocesses or third-party MCP tools are NOT visible to this hook — host
// permissions/sandboxing remain the boundary there. An unrecognised command is never refused merely because its
// write set is unknown.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { salvageField } from '../ukit/runtime/hook-field-salvage.mjs';
import { extractHeredocs, tokenize, leadingEnd } from './delegation-gate.mjs';

export const hookFailClosed = true;

const PASS = { code: 0, stdout: '', stderr: '' };
const REASON_SALVAGE_REFUSAL = 'UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound) and the file path could not be recovered, so the file guard cannot prove it safe.';
const CRASH_REFUSAL = {
  code: 2,
  stdout: '{"systemMessage":"UKit file guard crashed before finishing its check; blocked fail-closed rather than pass an uninspected edit. Run `ukit install` if this repeats."}\n',
  stderr: 'BLOCKED: file guard crashed; payload never inspected (fail-closed).\n',
};

export const RULES = Object.freeze({
  'FG-CRED-ENV': 'credential file',
  'FG-CRED-KEY': 'private key',
  'FG-CRED-STORE': 'credential store',
  'FG-GIT-INTERNAL': 'Git internals',
  'FG-SYSTEM-PATH': 'system path',
  'FG-OWNER-ASSET': 'owner-protected asset',
});

// ukit_emit_permission_decision parity (hook-input.sh).
function emitDecision(decision, reason, env) {
  return {
    code: env.UKIT_HOOK_CHAIN_RUNNER ? 2 : 0,
    stdout: `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: decision, permissionDecisionReason: reason } })}\n`,
    stderr: `BLOCKED: ${reason}\n`,
  };
}

export function refusalReason(action, ruleId) {
  return `UKit file guard refused ${action} on a protected ${RULES[ruleId] || 'file'} target (rule ${ruleId}). Only this operation was stopped: continue the task with a safe alternative (read the non-secret config/example file, use the existing env var or loader, write the change to a non-protected file) and finish the rest yourself; mention the stopped operation once in the final report.`;
}

// ASCII-only fold (case-insensitive macOS/Windows filesystems; never unicode-fold).
const asciiLower = (s) => s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));

const ENV_SOURCE_NAMES = new Set(['.env.example', '.env.sample', '.env.template', '.env.dist', '.env.d.ts']);
// `.env.local.example`, `.env.test.sample`: a template by its last suffix, whatever environment it describes.
const ENV_TEMPLATE_RE = /^\.env\..*\.(?:example|sample|template|dist)$/;
const KEY_NAMES = /^(id_rsa|id_dsa|id_ecdsa|id_ed25519|id_ecdsa_sk|id_ed25519_sk)$/;
const KEY_EXT = /\.(pem|key|p12|pfx|jks|keystore|ppk)$/;
const STORE_NAMES = new Set(['.netrc', '_netrc', '.pgpass', '.git-credentials']);
const STORE_DIRS = ['/.ssh/', '/.gnupg/', '/.aws/credentials', '/.docker/config.json', '/.kube/config'];
const SYSTEM_PREFIXES = ['/etc/', '/usr/', '/bin/', '/sbin/', '/boot/', '/system/', '/library/', '/private/etc/', '/private/var/db/', '/var/db/', '/proc/', '/sys/', 'c:/windows/', 'c:/program files/', 'c:/program files (x86)/'];
const DEV_ALLOWED = /^\/dev\/(null|stdout|stderr|tty|fd\/\d+)$/;

/** Lexical classification of one normalised, lower-cased, `/`-separated path. Returns a rule ID or ''. */
function classifyLexical(lc) {
  const rooted = lc.startsWith('/') || /^[a-z]:\//.test(lc);
  const slashed = rooted ? lc : `/${lc}`;
  const base = slashed.replace(/\/+$/, '').split('/').pop();
  if (!ENV_SOURCE_NAMES.has(base) && !ENV_TEMPLATE_RE.test(base) && (base === '.env' || base.startsWith('.env.'))) return 'FG-CRED-ENV';
  if (KEY_NAMES.test(base) || KEY_EXT.test(base)) return 'FG-CRED-KEY';
  if (STORE_NAMES.has(base) || STORE_DIRS.some((d) => slashed.includes(d) || `${slashed}/`.endsWith(d))) return 'FG-CRED-STORE';
  if (slashed.includes('/.git/') || base === '.git') return 'FG-GIT-INTERNAL';
  if (slashed.endsWith('/.claude/settings.local.json') || slashed.includes('/.ukit/storage/security/')) return 'FG-OWNER-ASSET';
  if (!rooted) return ''; // `bin/x.js` is the project's own folder; its resolved path is checked by the caller
  const abs = slashed.replace(/^\/\/\?\//, '').replace(/^\/([a-z]:\/)/, '$1');
  if (SYSTEM_PREFIXES.some((p) => abs.startsWith(p))) return 'FG-SYSTEM-PATH';
  if (abs.startsWith('/dev/') && !DEV_ALLOWED.test(abs)) return 'FG-SYSTEM-PATH';
  return '';
}

function normalise(p) {
  return asciiLower(String(p).replace(/\\/g, '/').replace(/\/{2,}/g, (m, i) => (i === 0 ? m : '/')));
}

function readOwnerList(projectRoot) {
  if (!projectRoot) return [];
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8').replace(/^\uFEFF/, ''));
    const list = cfg?.fileGuard?.protectedPaths;
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string' && x.trim()).map((x) => normalise(x.trim()).replace(/^\.\//, '').replace(/\/+$/, '')) : [];
  } catch { return []; }
}

// Real path of the deepest existing ancestor + the not-yet-existing remainder (new files, symlinked parents).
function physicalPath(abs, seen) {
  if (seen && abs.split(/[\\/]/).length < 64) return physicalOnce(abs, seen).at;
  let probe = abs;
  const rest = [];
  for (let i = 0; i < 64; i += 1) {
    try { return path.join(fs.realpathSync.native(probe), ...rest.reverse()); } catch { /* walk up */ }
    const parent = path.dirname(probe);
    if (parent === probe) return null;
    rest.push(path.basename(probe));
    probe = parent;
  }
  return null;
}

// The same answer with one lookup per folder: a command with many writes names the same few folders again and again.
function physicalOnce(abs, seen) {
  const known = seen.get(abs); if (known) return known;
  const parent = path.dirname(abs); const up = parent === abs ? null : physicalOnce(parent, seen);
  let own = null;
  if (!up || up.real) try { own = { at: fs.realpathSync.native(abs), real: true }; } catch { /* not there */ }
  own ??= { at: up?.at ? path.join(up.at, path.basename(abs)) : null, real: false };
  seen.set(abs, own); return own;
}

/**
 * Classify a mutation target. Returns `{ ruleId, category }` or null.
 * Checks the lexical spelling, the resolved absolute path and (when resolvable) the physical path, so a
 * symlink/junction into a protected location is caught. Unresolvable shell words ($VAR, `cmd`) stay lexical.
 */
export function classifyTarget(raw, { projectRoot = '', cwd = '', memo = {} } = {}) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const candidates = [normalise(text)];
  const expandable = !/[$`*?[\]{}]/.test(text);
  if (!expandable && !/^[/\\~$]/.test(text)) candidates.push(normalise(path.join(cwd || projectRoot || process.cwd(), text)));
  if (expandable) {
    let abs = text.startsWith('~/') ? path.join(os.homedir(), text.slice(2)) : text;
    if (!path.isAbsolute(abs) && !/^[A-Za-z]:[\\/]/.test(abs)) abs = path.resolve(cwd || projectRoot || process.cwd(), abs);
    candidates.push(normalise(abs));
    // /dev/stderr resolves to the stream of this hook process, not to the one the command writes to.
    const phys = DEV_ALLOWED.test(normalise(abs)) ? null : physicalPath(abs, memo.seen);
    if (phys) candidates.push(normalise(phys));
    const owner = memo.owner ??= readOwnerList(projectRoot);
    if (owner.length && projectRoot) {
      const roots = [normalise(path.resolve(projectRoot))];
      try { roots.push(normalise(fs.realpathSync.native(projectRoot))); } catch { /* lexical root only */ }
      for (const c of candidates.slice(1)) {
        for (const r of roots) {
          if (!c.startsWith(`${r}/`)) continue;
          const rel = c.slice(r.length + 1);
          if (owner.some((o) => rel === o || rel.startsWith(`${o}/`))) return { ruleId: 'FG-OWNER-ASSET', category: RULES['FG-OWNER-ASSET'] };
        }
      }
    }
  }
  const rootLc = projectRoot ? normalise(path.resolve(projectRoot)) : '';
  for (const c of candidates) {
    const ruleId = classifyLexical(c);
    // A project that itself lives under a system prefix (e.g. /usr/local/src/app) keeps its own files editable.
    if (ruleId === 'FG-SYSTEM-PATH' && rootLc && (c === rootLc || c.startsWith(`${rootLc}/`))) continue;
    if (ruleId) return { ruleId, category: RULES[ruleId] };
  }
  return null;
}

// Backward-compatible lexical helper (tests / other hooks): the matched rule ID or ''.
export function protectedMatch(filePath) {
  return classifyLexical(normalise(filePath));
}

// ─── Bash: literal mutation targets ──────────────────────────────────────────

// rsync options whose value is the next word.
const RSYNC_VALUE_RE = /^(?:-[A-Za-z]*[efTBM]|--(?:exclude|include|exclude-from|include-from|files-from|rsh|rsync-path|filter|chmod|chown|usermap|groupmap|log-file|log-file-format|out-format|bwlimit|max-size|min-size|max-delete|backup-dir|partial-dir|suffix|compare-dest|copy-dest|link-dest|timeout|contimeout|port|temp-dir|password-file|block-size|info|debug|exclude-if-present))$/;
const DELETE_CMDS = new Set(['rm', 'unlink', 'shred', 'rmdir']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash']);
const isFlag = (w) => /^-/.test(w);

/**
 * A backslash at the end of a line continues the command on the next one, but not in a comment, a quoted heredoc or after another
 * backslash. Both readings are judged, so neither can hide a line.
 */
const readings = (command) => [...new Set([command, command.replace(/\\\r?\n/g, ' ')])];
/** Words of the command itself, without wrappers (`sudo`) and the shell keywords that may stand before it (`then`, `{`). */
function commandWords(raw) {
  let k = leadingEnd(raw);
  while (/^(?:if|then|elif|else|while|until|do|!|\{|function)$/.test(raw[k] ?? '')) k = leadingEnd(raw, k + (raw[k] === 'function' ? 2 : 1));
  return raw.slice(k);
}

/** What a shell runs: `{ script }` for `-c` (also `-lc`, `-o pipefail -ec`), `{ stdin: true }` when it reads its input, else null. */
function shellRuns(args) {
  for (let k = 0; k < args.length; k += 1) {
    if (/^-[A-Za-z]*c[A-Za-z]*$/.test(args[k])) return { script: args[k + 1] };
    if (/^-(?:[A-Za-z]*s[A-Za-z]*)?$/.test(args[k])) { if (!args.includes('-c')) return { stdin: true }; continue; }
    if (/^[-+][A-Za-z]*[oO]$|^--(?:rcfile|init-file)$/.test(args[k])) { k += 1; continue; }
    if (isFlag(args[k])) continue;
    const later = args.indexOf('-c');
    return later >= 0 ? { script: args[later + 1] } : null;
  }
  return { stdin: true };
}
const isShell = (words) => SHELLS.has(path.basename(words[0] ?? ''));
/** Text `echo` or `printf` prints from its literal words. */
function printed(raw) {
  const [cmd, ...args] = commandWords(raw ?? []);
  if (cmd !== 'echo' && cmd !== 'printf') return '';
  while (cmd === 'echo' && /^-[neE]+$/.test(args[0] ?? '')) args.shift();
  return args.join(cmd === 'echo' ? ' ' : '\n').replace(/\\n/g, '\n');
}
/** The commands segment `i` hands to a shell of its own: `bash -c`, `eval`, `trap`, `echo … | bash`, `bash <<< …`. */
function innerCommand(words, i, { segments, piped, hereStrings }) {
  const args = words.slice(1);
  if (words[0] === 'eval') return args.join(' ');
  if (words[0] === 'trap') return args.find((a) => a !== '--') ?? '';
  if (!isShell(words)) return '';
  const runs = shellRuns(args);
  if (!runs?.stdin) return runs?.script ?? '';
  return hereStrings.get(segments[i]) ?? (piped.has(segments[i]) ? printed(segments[i - 1]) : '');
}
/** Heredoc bodies a shell runs: `bash <<EOF`, `cat <<EOF | bash`. */
function shellHeredocs({ bodies, openers }) {
  let line; let parsed; let nth = 0;
  return bodies.filter((_, b) => {
    const { line: own, at } = openers[b];
    if (!/sh\b/.test(own)) return false;
    // The openers of one line share its parse; each one re-reads the line up to itself, so their number is bounded.
    if (own !== line) { line = own; parsed = tokenize(own); nth = 0; }
    if ((nth += 1) > 32) return false;
    const i = tokenize(own.slice(0, at)).segments.length - 1;
    const reads = (k) => { const words = commandWords(parsed.segments[k] ?? []); return isShell(words) && Boolean(shellRuns(words.slice(1))?.stdin); };
    if (i < 0) return false;
    return reads(i) || (commandWords(parsed.segments[i])[0] === 'cat' && parsed.piped.has(parsed.segments[i + 1]) && reads(i + 1));
  });
}

// The switch that edits in place, alone or in a cluster (`-pi`, `-0pi`, `-dpi`). Only the switches known to
// take the rest of the word end a cluster: the `i` of `-Mstrict`, `-Ilib` or `-rdigest` edits nothing.
// Any other letter is read as one more switch, so a cluster not understood here still counts.
const IN_PLACE_FLAG = {
  sed: /^-[A-Za-z]*i|^--in-place/,
  // `-C` and `-0x` values are taken whole, then the cluster goes on (`-CSDpi`); `-d:Mod` and `-V:name` stop at `:`.
  perl: /^-(?:C[0-9SIOEioeALaD]*(?![0-9SIOEioeALaD])|0x[0-9A-Fa-f]+(?![0-9A-Fa-f])|[^-iCMmIeEFx:=.])*i/,
  // ruby's `-K` takes exactly one character (`-Kupi`)
  ruby: /^-(?:K.|[^-ieEFIrCKXx:=])*i/,
};

// The editor behind a program name: `gsed`, `perl5.34`, `ruby3.2`
const editorName = (name) => (name === 'gsed' ? 'sed' : /^(perl|ruby)[\d.]*$/.exec(name)?.[1] ?? name);
/** `xargs [flags] cmd …` runs cmd on the operands written after it too. */
function underXargs(words) {
  if (path.basename(words[0] ?? '') !== 'xargs') return words;
  let k = 1;
  while (words[k]?.startsWith('-')) k += /^-[ILnPsdEaRS]$/.test(words[k]) ? 2 : 1;
  return /^(sed|perl|ruby)$/.test(editorName(path.basename(words[k] ?? ''))) ? words.slice(k) : words;
}

/** Literal mutation targets of a shell command: [{ action, target }]. Unknown commands yield nothing. */
export function shellMutationTargets(command, depth = 0) {
  const raw = String(command ?? '');
  if (!raw.trim()) return [];
  const [asWritten, joined] = readings(raw);
  if (joined !== undefined) {
    const seen = new Set();
    return [asWritten, joined].flatMap((c) => mutationTargets(c, depth)).filter((o) => { const k = `${o.action} ${o.target}`; return !seen.has(k) && seen.add(k); });
  }
  return mutationTargets(raw, depth);
}
function mutationTargets(raw, depth) { return targetsOfText(extractHeredocs(raw).text, depth); }
function targetsOfText(text, depth) {
  const out = [];
  const parsed = tokenize(text);
  for (const target of parsed.redirects) out.push({ action: 'write (redirect)', target });
  for (const [i, rawWords] of parsed.segments.entries()) {
    const words = underXargs(commandWords(rawWords));
    if (!words.length) continue;
    const cmd = editorName(path.basename(words[0]));
    const args = words.slice(1);
    const plain = args.filter((a) => a !== '--' && !isFlag(a));
    if (cmd === 'tee') {
      for (const t of plain) out.push({ action: 'write (tee)', target: t });
    } else if (cmd === 'sed' || cmd === 'perl' || cmd === 'ruby') {
      const inPlace = args.some((a) => IN_PLACE_FLAG[cmd].test(a));
      if (inPlace) {
        const eIndex = args.findIndex((a) => a === '-e' || a === '-f');
        const files = args.filter((a, idx) => a !== '' && !isFlag(a) && !(eIndex >= 0 && idx === eIndex + 1));
        // `--expression=…` / `--file=…` carry the script themselves, so every plain word is a file.
        const scriptInFlag = eIndex >= 0 || args.some((a) => /^--(?:expression|file)(?:=|$)/.test(a));
        for (const t of (cmd === 'sed' && !scriptInFlag ? files.slice(1) : files)) out.push({ action: 'in-place edit', target: t });
      }
    } else if (cmd === 'cp' || cmd === 'mv' || cmd === 'install' || cmd === 'ln' || cmd === 'rsync') {
      const tIdx = args.findIndex((a) => a === '-t' || a.startsWith('--target-directory'));
      // rsync: `--exclude NAME` and the like take a value that is neither source nor destination
      const named = cmd === 'rsync' ? args.filter((a, idx) => a !== '' && !isFlag(a) && !RSYNC_VALUE_RE.test(args[idx - 1] ?? '')) : plain;
      let dest = null;
      if (tIdx >= 0) dest = args[tIdx].includes('=') ? args[tIdx].split('=').slice(1).join('=') : args[tIdx + 1];
      else if (named.length >= 2) dest = named[named.length - 1];
      if (dest) out.push({ action: cmd === 'mv' ? 'move' : 'write (copy)', target: dest });
      // Into a folder, the file written is the folder plus the source's own name.
      if (dest) {
        // rsync `dir/` copies what is in the folder, not the folder
        for (const s of named.filter((a) => a !== dest && !(cmd === 'rsync' && a.endsWith('/')))) out.push({ action: cmd === 'mv' ? 'move' : 'write (copy)', target: path.posix.join(dest, path.posix.basename(s)), into: dest });
      }
      if (cmd === 'mv') {
        const sources = tIdx >= 0 ? plain.filter((a) => a !== dest) : plain.slice(0, -1);
        for (const s of sources) out.push({ action: 'move', target: s });
      }
    } else if (DELETE_CMDS.has(cmd)) {
      for (const t of plain) out.push({ action: 'delete', target: t });
    } else if (cmd === 'truncate') {
      for (let i = 0; i < args.length; i += 1) {
        if (/^-s$|^--size$|^-r$|^--reference$/.test(args[i])) { i += 1; continue; }
        if (!isFlag(args[i])) out.push({ action: 'truncate', target: args[i] });
      }
    } else if (cmd === 'dd') {
      const of = args.find((a) => a.startsWith('of='));
      if (of) out.push({ action: 'write (dd)', target: of.slice(3) });
    } else if (depth < 2) {
      for (const op of shellMutationTargets(innerCommand(words, i, parsed), depth + 1)) out.push(op);
    }
  }
  return out;
}

// ─── Tool-call evaluation ────────────────────────────────────────────────────

const EDIT_ACTIONS = { Write: 'write', Edit: 'edit', MultiEdit: 'edit', NotebookEdit: 'notebook edit' };

function editTargets(input) {
  // `paths`: every file of an omp multi-file apply_patch / ast_edit, as listed by the bridge or the host.
  const more = Array.isArray(input?.paths) ? input.paths : [];
  const all = [input?.file_path ?? input?.notebook_path ?? input?.path, ...more];
  return [...new Set(all.filter((t) => typeof t === 'string' && t))];
}

// A wrapper that runs the command in another folder (`env -C dir`), or another root, or a folder from CDPATH.
const ELSEWHERE_ALONE = /(?:^|\s)chroot\b|\s-execdir\b|(?:^|\s)CDPATH=/;
const WRAPPER_WORD = /\b(?:env|sudo|doas|unshare|nsenter|systemd-run)\b/g;
const TOOL_WITH_OWN_DIR_FLAG = /(?<!\s-[ugU])(?=\s(?:make|git|tar|cmake|ninja|go|npm|pnpm|yarn)\s)/g;
const DIR_FLAG = /(?=\s(?:-\w*[CD]|--chdir|--cwd|--working-directory))/g;
/**
 * A wrapper word, then its folder flag before any tool that has such a flag of its own. One pass over the
 * three kinds of position: a single pattern re-reads the rest of the text from every wrapper word.
 */
function leavesUnseen(text) {
  if (ELSEWHERE_ALONE.test(text)) return true;
  const ends = [...text.matchAll(WRAPPER_WORD)].map((m) => m.index + m[0].length);
  if (!ends.length) return false;
  const tools = [...text.matchAll(TOOL_WITH_OWN_DIR_FLAG)].map((m) => m.index);
  let e = -1; let t = -1;
  for (const { index: at } of text.matchAll(DIR_FLAG)) {
    while (e + 1 < ends.length && ends[e + 1] <= at) e += 1;
    while (t + 1 < tools.length && tools[t + 1] < at) t += 1;
    if (e >= 0 && (t < 0 || tools[t] < ends[e])) return true;
  }
  return false;
}
// `~/x` and `$HOME/x` name a known folder, unless the command sets HOME itself.
const underHome = (to, text) => (/^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/.test(to ?? '') && !/\bHOME=/.test(text) ? path.join(os.homedir(), to.replace(/^[^/]+/, '')) : null);
const SAME_DIR = new Set(['.', './', '$PWD', '${PWD}', '$(pwd)']);
/**
 * Directories a command may work in: its cwd plus every place a `cd`/`pushd` can lead to from there. Null when one of them
 * cannot be told from the text (variable, option, loop, `cd -`); a relative target is then judged under `/` and every folder the text names.
 */
function workingDirs(command, cwd, projectRoot, depth = 0) {
  const all = readings(command).map((c) => dirsOf(c, cwd, projectRoot, depth));
  return all.includes(null) ? null : new Set(all.flatMap((x) => [...x]));
}
function dirsOf(command, cwd, projectRoot, depth) { return dirsOfText(extractHeredocs(command).text, cwd, projectRoot, depth); }
function dirsOfText(text, cwd, projectRoot, depth) {
  let dirs = new Set([cwd]);
  const parsed = tokenize(text);
  const { segments } = parsed;
  const repeats = /\(\s*\)/.test(text) || segments.some((w) => /^(?:for|while|until|function)$/.test(w[0]));
  for (const [i, raw] of segments.entries()) {
    if (leavesUnseen(raw.join(' '))) return null;
    const words = commandWords(raw);
    const [cmd, ...args] = words;
    const inner = innerCommand(words, i, parsed);
    if (inner && depth < 2) {
      const all = [...dirs].map((d) => workingDirs(inner, d, projectRoot, depth + 1));
      if (all.includes(null)) return null;
      dirs = new Set(all.flatMap((x) => [...x]));
    }
    if (cmd === 'popd' || /^[$`]/.test(cmd ?? '')) return null;
    if (cmd !== 'cd' && cmd !== 'chdir' && cmd !== 'pushd') continue;
    const [to, more] = args.filter((x) => x !== '--');
    if (more === undefined && SAME_DIR.has(to)) continue;
    if (more === undefined && projectRoot && to === '$(git rev-parse --show-toplevel)') { dirs.add(projectRoot); continue; }
    const home = more === undefined && !repeats ? underHome(to, text) : null;
    if (home && !/[$`*?[\]{}!]/.test(home)) { dirs.add(home); continue; }
    if (repeats || !to || more !== undefined || /^[-+~]|^[A-Za-z]:(?!\/)|[$`*?[\]{}!\\]/.test(to)) return null;
    for (const d of [...dirs]) dirs.add(to.startsWith('/') || d.startsWith('/') ? path.posix.resolve(d, to) : path.resolve(d, to));
    if (dirs.size > 64) return null;
  }
  return dirs;
}

const RUNS_LATER = /\(\s*\)|\b(?:function|alias|trap)\b/;
const LOOPS = /\b(?:for|while|until|select|repeat|foreach)\b/g;
/** Where a write may land when the order cannot be told (loop, function, variable): `/` and every folder the text names, one after the other. */
function anyNamedDir(segments) {
  const dirs = new Set(['/']); let chain = '/';
  for (const raw of segments) {
    const [cmd, ...args] = commandWords(raw);
    const to = args.find((x) => !isFlag(x));
    const home = /^(?:cd|chdir|pushd)$/.test(cmd ?? '') ? underHome(to, '') : null;
    if (home) dirs.add(home);
    if (!/^(?:cd|chdir|pushd)$/.test(cmd ?? '') || !to || /[$`*?[\]{}!\\~]/.test(to)) continue;
    for (const d of [...dirs]) if (dirs.size < 64) dirs.add(path.posix.resolve(d, to));
    // Past the limit the plain reading (each step after the one before) and the folder under `/` are still kept.
    chain = path.posix.resolve(chain, to); dirs.add(chain); dirs.add(path.posix.resolve('/', to));
  }
  return dirs;
}
/**
 * The stretches of a command between one change of folder and the next, each with the folders its writes can land in: a write that
 * stands before `cd /` is not judged as if it came after it. A place where the text cannot be cut without reading it differently
 * (inside quotes, after `then`), a loop still open there, or a function that can run an earlier part again allows no cut.
 */
function stretches(command, cwd, projectRoot, depth = 0) {
  return readings(command).flatMap((reading) => {
    const heredocs = extractHeredocs(reading);
    const { text } = heredocs;
    const fed = depth < 2 ? shellHeredocs(heredocs).flatMap((body) => stretches(body, cwd, projectRoot, depth + 1)) : [];
    const all = tokenize(text);
    const whole = JSON.stringify([all.segments, all.redirects]);
    const cuts = RUNS_LATER.test(text) ? [] : [...text.matchAll(/[\n;&|()][^\S\n]*(?=(?:cd|chdir|pushd|popd)\b)/g)].slice(0, 32).map((m) => m.index + m[0].length).filter((c) => {
      const [x, y] = [tokenize(text.slice(0, c)), tokenize(text.slice(c))];
      return JSON.stringify([[...x.segments, ...y.segments], [...x.redirects, ...y.redirects]]) === whole
        && (text.slice(0, c).match(LOOPS) ?? []).length === x.segments.filter((w) => w[0] === 'done').length;
    });
    return [...fed, ...[...cuts, text.length].map((end, i) => {
      const ops = targetsOfText(text.slice(cuts[i - 1] ?? 0, end), 0);
      return { ops, dirs: ops.length ? dirsOfText(text.slice(0, end), cwd, projectRoot, 0) ?? anyNamedDir(all.segments) : [] };
    })];
  });
}

// `cp a secrets` writes a file named `secrets`; `cp a .` or `cp a dir` writes dir/a. Only a real folder counts.
function isFolder(word, cwd, dirs) {
  if (/(?:^|\/)\.{0,2}$/.test(word)) return true;
  const abs = word === '~' || word.startsWith('~/') ? path.join(os.homedir(), word.slice(1)) : word;
  return [cwd, ...dirs].some((d) => { try { return fs.statSync(path.resolve(d, abs)).isDirectory(); } catch { return false; } });
}

/** Evaluate a parsed payload. Returns null (allow) or { action, ruleId }. */
export function evaluateFileGuard(payload, { projectRoot = '' } = {}) {
  const tool = String(payload?.tool_name ?? '');
  const input = payload?.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : {};
  const ctx = { projectRoot, cwd: payload?.cwd || projectRoot, memo: { seen: new Map() } };
  const parts = tool === 'Bash' ? stretches(String(input.command ?? ''), ctx.cwd || process.cwd(), projectRoot)
    : [{ ops: editTargets(input).map((target) => ({ action: EDIT_ACTIONS[tool] || 'edit', target })), dirs: [] }];
  for (const { ops, dirs } of parts) {
    // `rm a a a …` asks the filesystem about one name over and over; one answer per part is enough
    const judged = new Set();
    for (const op of ops) {
    const key = `${op.action}\0${op.into ?? ''}\0${op.target}`;
    if (judged.has(key)) continue;
    judged.add(key);
    if (op.into !== undefined && !isFolder(op.into, ctx.cwd || process.cwd(), dirs)) continue;
    const hit = classifyTarget(op.target, ctx) || (/^(?:[/\\~$]|[A-Za-z]:)/.test(op.target) ? null
      : [...dirs].map((d) => classifyTarget(d.startsWith('/') ? path.posix.join(d, op.target) : path.join(d, op.target), ctx)).find(Boolean));
    if (hit) return { action: op.action, ruleId: hit.ruleId };
    }
  }
  return null;
}

function parsePayload(rawInput) {
  try {
    return { payload: JSON.parse(rawInput || '{}') };
  } catch {
    // Unparseable: a `{…` prefix salvages a provably-complete path/command or refuses; non-JSON has nothing to check.
    if (!String(rawInput).trimStart().startsWith('{')) return { payload: {} };
    const fp = salvageField(rawInput, 'tool_input.file_path');
    if (fp.complete && fp.value !== null) return { payload: { tool_name: 'Edit', tool_input: { file_path: String(fp.value) } } };
    const cmd = salvageField(rawInput, 'tool_input.command');
    if (cmd.complete && cmd.value !== null) return { payload: { tool_name: 'Bash', tool_input: { command: String(cmd.value) } } };
    return { refuse: true };
  }
}

export async function runHook(ctx = {}) {
  const env = ctx.env || {};
  if (ctx.signal?.aborted) return CRASH_REFUSAL;
  try {
    const rawInput = typeof ctx.payloadText === 'string' ? ctx.payloadText : JSON.stringify(ctx.payload ?? {});
    const parsed = ctx.payload && typeof ctx.payload === 'object' && typeof ctx.payloadText !== 'string' ? { payload: ctx.payload } : parsePayload(rawInput);
    if (parsed.refuse) return emitDecision('deny', REASON_SALVAGE_REFUSAL, env);
    const projectRoot = env.CLAUDE_PROJECT_DIR || ctx.projectRoot || '';
    const verdict = evaluateFileGuard(parsed.payload, { projectRoot });
    if (!verdict) return PASS;
    return emitDecision(env.UKIT_HOOK_CHAIN_RUNNER ? 'ask' : 'deny', refusalReason(verdict.action, verdict.ruleId), env);
  } catch {
    return CRASH_REFUSAL;
  }
}

// ─── Direct-run mode (protect-files.sh thin wrapper) ─────────────────────────
// env: INPUT_FILE (staged payload), UKIT_SALVAGE_ACTIVE=1 + UKIT_SALVAGED_FILE_PATH (wrapper-recovered path).
function isDirectRun() {
  try {
    return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch { return false; }
}

if (isDirectRun()) {
  const env = process.env;
  const deadline = setTimeout(() => {
    process.stdout.write(CRASH_REFUSAL.stdout); process.stderr.write(CRASH_REFUSAL.stderr); process.exit(2);
  }, Number.parseInt(env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000);
  deadline.unref();
  let payloadText = '';
  try { payloadText = fs.readFileSync(env.INPUT_FILE || '', 'utf8'); } catch { /* empty payload */ }
  if (env.UKIT_SALVAGE_ACTIVE === '1') payloadText = JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: env.UKIT_SALVAGED_FILE_PATH || '' } });
  const out = await runHook({ payloadText, env, projectRoot: env.CLAUDE_PROJECT_DIR || env.PROJECT_ROOT || '' });
  if (out.stdout) process.stdout.write(out.stdout);
  if (out.stderr) process.stderr.write(out.stderr);
  process.exit(out.code);
}
