// shell-watch.mjs - on every user prompt, find hung/orphaned shells and stalled host
// background tasks, auto-kill only deterministic hangs, and emit an ACTION directive.
//
// Suspects (one `ps`, bounded 300 ms):
//   (a) self-matching wait loops: shell `-c` with until/while + `pgrep -f` whose pattern
//       matches the loop's own command line. Auto-killed only when the shell is proven to be inside
//       a never-ending loop right now (see waitLoop and inLoopNow), owned by the current user and
//       older than staleMinutes (config shellWatch.autoKillSelfMatchingLoops). Any doubt: report only.
//       Linux pgrep sees its own shell, so one such loop never ends. macOS pgrep skips its own
//       ancestors (unless -a): one loop ends by itself; two loops that match each other, with no
//       other process matching either, never end, and one of them is killed.
//   (b) agent-launched shells older than staleMinutes running a loop/wait
//       (while/until/tail -f/sleep): Claude Code marker `.claude/shell-snapshots/snapshot-`,
//       or a generic `sh|bash|zsh -c` loop whose parent is PID 1 (orphaned). Codex and omp
//       expose no known command-line marker: only the generic orphan rule covers them.
//   (c) orphaned (ppid 1) vitest/jest/mocha older than staleMinutes.
//   (d) stalled Claude Code background tasks: `<tmp>/claude-<uid>/<slug>/<session>/tasks/*.output`
//       whose (symlink-resolved) mtime is older than staleMinutes while the transcript
//       is unfinished (last message is not a final assistant turn).
// (a)-(c) count only when the process works in this project (its working directory is inside the project root):
// the same user may run tests of other projects, and those are never reported or killed. An unreadable directory
// means "not ours". Report-only except (a). Fail-open: any error -> no output. Result cached ~60 s.
// Engines: Claude Code + omp share the UserPromptSubmit chain step (hooks/shell-watch.mjs);
// Codex has no hook surface (not covered); omp does not use the Claude tasks dir (no task scan).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { ASSIGN_RE, URL_CRED_RE, redactBearer } from './mission/redact.mjs';

export const DEFAULTS = Object.freeze({
  enabled: true,
  staleMinutes: 20,
  autoKillSelfMatchingLoops: true,
});
const CACHE_TTL_MS = 60_000;
const PS_TIMEOUT_MS = 300;
const CWD_TIMEOUT_MS = 500;
const MAX_CMD = 100;
const SNAPSHOT_MARKER = '.claude/shell-snapshots/snapshot-';

export function resolveConfig(config) {
  const c = config && typeof config.shellWatch === 'object' && config.shellWatch ? config.shellWatch : {};
  const stale = Number(c.staleMinutes);
  return {
    enabled: c.enabled !== false,
    staleMinutes: Number.isFinite(stale) && stale > 0 ? stale : DEFAULTS.staleMinutes,
    autoKillSelfMatchingLoops: c.autoKillSelfMatchingLoops !== false,
  };
}

export function redact(text) {
  return String(text)
    .replace(/\b(sk|pk|rk)-[A-Za-z0-9_-]{8,}/g, '[redacted]')
    .replace(/\bgh[pousr]_[A-Za-z0-9]{10,}/g, '[redacted]')
    .replace(/\b(Bearer)\s+(\S+)/gi, (m, s, t) => (/[0-9=.]/.test(t) || t.length >= 20 ? `${s} [redacted]` : m))
    .replace(/\bBasic\s+\S+/g, (m) => redactBearer(m, '[redacted]'))
    .replace(URL_CRED_RE, '$1[redacted]')
    .replace(/(?<![A-Za-z0-9_.-])(--?[A-Za-z0-9_.-]+)(\s+)(?!-)("[^"]*"|'[^']*'|\S+)/g, (m, k, sp) => (/key|token|secret|password|passwd|pwd/i.test(k) ? `${k}${sp}[redacted]` : m))
    // Linear: one candidate per identifier run, keyword test in the callback (a `[\w.-]*keyword` prefix backtracks quadratically).
    .replace(/(?<![A-Za-z0-9_.-])([A-Za-z0-9_.-]+["']?)(\s*[=:]\s*)("(?:[^"\\]|\\.)*"|'[^']*'|\S+)/g, (m, k, sep) => (/key|token|secret|password|passwd|pwd|auth/i.test(k) ? `${k}${sep}[redacted]` : m))
    .replace(ASSIGN_RE, '$1[redacted]')
    .replace(/\b[0-9a-fA-F]{32,}\b/g, '[redacted]')
    .replace(/[A-Za-z0-9+/_-]{40,}={0,2}/g, '[redacted]');
}

function brief(command) {
  const one = redact(command.replace(/\s+/g, ' ').trim());
  return one.length > MAX_CMD ? `${one.slice(0, MAX_CMD)}...` : one;
}

export function parseEtimeMinutes(etime) {
  const m = /^(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+)$/.exec(String(etime || '').trim());
  if (!m) return null;
  const [, d = 0, h = 0, mi, s] = m;
  return Number(d) * 1440 + Number(h) * 60 + Number(mi) + Number(s) / 60;
}

const fmtAge = (min) => (min >= 60 ? `${Math.floor(min / 60)}h${String(Math.floor(min % 60)).padStart(2, '0')}m` : `${Math.floor(min)}m`);

export function parsePs(text) {
  const rows = [];
  for (const line of String(text || '').split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (!m) continue;
    const ageMin = parseEtimeMinutes(m[4]);
    if (ageMin === null) continue;
    rows.push({ pid: Number(m[1]), ppid: Number(m[2]), uid: Number(m[3]), ageMin, command: m[5] });
  }
  return rows;
}

const SHELL_C_RE = /(?:^|[\s/])(?:sh|bash|zsh|dash)\s+(?:-\w+\s+)*-\w*c\b/;
const LOOP_RE = /\b(?:while|until)\b|\btail\s+-[A-Za-z]*f|\bsleep\s+\d/;
const SELF_MATCH_RE = /\bpgrep\b[^;&|\n]*?\s(?:-\w*f\w*|--full)\b/;
const RUNNER_RE = /\b(?:vitest|jest|mocha)\b/;

// The one shape that provably has no other way out: the whole script is a single pgrep with plain options (nothing
// that narrows the search) as the condition of a while/until whose body is one sleep. Only the agent's own wrapper may
// run before it and only an `echo` after it: anything else (another command, a sourced helper, a newline that ps prints
// as `\012`) could put the shell past the loop or hide a second sleep, so it is reported instead.
const PGREP_CALL_RE = /\bpgrep[ \t]+((?:(?:-[afilq]+|--full|--)[ \t]+)*)("[^"]*"|'[^']*'|[^\s;|&()<>"']+)(?:[ \t]*(?:(?:[12]|&)?>[ \t]*\/dev\/null|[12]?>&[12]))*/;
const LOOP_SRC = String.raw`(?:while[ \t]+@|until[ \t]+![ \t]*@|while[ \t]+\[\[?[ \t]+-n[ \t]+"?\$\(@\)"?[ \t]+\]\]?|until[ \t]+\[\[?[ \t]+-z[ \t]+"?\$\(@\)"?[ \t]+\]\]?)[ \t]*;[ \t]*do[ \t]+sleep[ \t]+([\d.]+[smhd]?)[ \t]*;[ \t]*done(?:[ \t]*;[ \t]*echo(?:[ \t]+[\w.-]+)*)?[ \t]*;?`;
// Claude Code's wrapper: source the snapshot, set up variables and options, then `eval '<script>'`
const SETUP_SRC = String.raw`(?:2>\/dev\/null|true|:|export [A-Za-z_]\w*=(?:'[^']*'|[^\s;&|'"$()\\]*)|(?:\\builtin )?(?:setopt|shopt -u)(?: \w+)+|\{ (?:\\builtin (?:unalias|unset -f) -- '\w+'; )+\} >\/dev\/null 2>&1)`;
const SEP_SRC = String.raw`(?:[ \t]|&&|\|\||;|\\012)+`;
const WRAPPER_SRC = String.raw`source [^\s;&|]*\.claude\/shell-snapshots\/snapshot-[\w-]+\.sh(?:${SEP_SRC}${SETUP_SRC})*${SEP_SRC}eval '`;
const WRAPPER_END_SRC = String.raw`'(?: \\?< \/dev\/null)?(?: && pwd -P >\| [^\s;&|\\]+)?`;
const SHELL_SRC = String.raw`^(?:\S*\/)?(?:ba|z|da)?sh[ \t]+(?:-l[ \t]+)?-l?c(?:[ \t]+-l)?[ \t]+`;
const WAIT_SCRIPT_RE = new RegExp(`${SHELL_SRC}(?:${LOOP_SRC}|${WRAPPER_SRC}${LOOP_SRC}${WRAPPER_END_SRC})$`);
/** { re, sleep, seesAncestors } when `cmd` runs nothing but such a loop and its pgrep matches `cmd` itself, else null. */
function waitLoop(cmd) {
  const call = PGREP_CALL_RE.exec(cmd);
  const loop = call && WAIT_SCRIPT_RE.exec(`${cmd.slice(0, call.index)}@${cmd.slice(call.index + call[0].length)}`);
  if (!loop) return null;
  const [, flags, raw] = call;
  const pattern = raw.replace(/^(["'])(.*)\1$/, '$2');
  // shell variables, and `\b` or `[[:class:]]` syntax that pgrep and JavaScript read differently, cannot be judged
  if (!/-\w*f|--full/.test(flags) || !pattern || /[$`]|\\[A-Za-z0-9<>']|\[[:.=][a-z]/.test(pattern)) return null;
  try {
    const re = new RegExp(pattern, /-\w*i/.test(flags) ? 'i' : '');
    return re.test(cmd) ? { re, sleep: loop[1] ?? loop[2], seesAncestors: /-\w*a/.test(flags) } : null;
  } catch { return null; }
}

// Between two commands, or running anything else (the build before or after the loop), a shell is not proven waiting.
// macOS ps shows a child that is just starting or ending as `(sleep)` / `(pgrep)`
const PGREP_CHILD_RE = /^(?:(?:\S*\/)?pgrep\s|\(pgrep\)$)/;
function inLoopNow(children, sleep) {
  return children.length > 0 && children.every((c) => PGREP_CHILD_RE.test(c) || c === '(sleep)' || c.replace(/^\S*\//, '') === `sleep ${sleep}`);
}

/**
 * Pids of the proven loops that can never end. `loops` holds { row, re, seesAncestors } of shells in their loop now.
 * macOS: a loop needs a partner it sees and that sees it; one kill per pair releases the other.
 */
function provenHangs(loops, rows, platform, candidate) {
  if (platform !== 'darwin') return new Set(loops.map((l) => l.row.pid));
  const waiting = new Set(loops.map((l) => l.row.pid));
  const others = rows.filter((r) => !waiting.has(r.pid) && !PGREP_CHILD_RE.test(r.command));
  const free = loops.filter((l) => !others.some((r) => l.re.test(r.command)));
  const hung = new Set(loops.filter((l) => l.seesAncestors).map((l) => l.row.pid));
  for (const a of free) {
    if (candidate(a.row) && free.some((b) => b !== a && !hung.has(b.row.pid) && a.re.test(b.row.command) && b.re.test(a.row.command))) hung.add(a.row.pid);
  }
  return hung;
}

function excluded(row, selfSet, uid) {
  if (selfSet.has(row.pid)) return true;
  if (uid !== null && row.uid !== uid) return true;
  const c = row.command.trimStart();
  return c.startsWith('-') || /^(?:\S*\/)?login\s+-f/.test(c) || /\bps\s+-[A-Za-z]*o\b/.test(c.slice(0, 40));
}

function selfTree(rows, selfPid) {
  const set = new Set([selfPid]);
  const byPid = new Map(rows.map((r) => [r.pid, r]));
  for (let p = byPid.get(selfPid)?.ppid, n = 0; p > 1 && !set.has(p) && n < 64; n += 1) {
    set.add(p);
    p = byPid.get(p)?.ppid;
  }
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of rows) if (!set.has(r.pid) && set.has(r.ppid) && r.ppid > 1) { set.add(r.pid); grew = true; }
  }
  return set;
}

// Agent host processes (Claude Code / codex / omp). A shell whose ancestor chain reaches a live
// host outside our own tree belongs to ANOTHER live session: never kill or report it.
const HOST_RE = /^(?:\S*\/)?(?:claude|codex|omp)(?:\s|$)|^(?:\S*\/)?node\s+(?:\S+\s+)*\S*\/(?:claude|codex|omp)(?:\.m?js)?(?:\s|$)/;
function ownedByOtherLiveHost(row, byPid, selfSet) {
  for (let p = row.ppid, n = 0; p > 1 && n < 64; n += 1) {
    if (selfSet.has(p)) return false;
    const a = byPid.get(p);
    if (!a) return false;
    if (HOST_RE.test(a.command.trimStart())) return true;
    p = a.ppid;
  }
  return false;
}

/** Pure classification of ps rows -> [{ kind, pid, ageMin, text, deterministic }]. `mine`: pids a deadlock may be broken at. */
export function classifyShells(rows, { staleMinutes, uid = null, selfPid = process.pid, platform = process.platform, mine = null }) {
  const selfSet = selfTree(rows, selfPid);
  const byPid = new Map(rows.map((r) => [r.pid, r]));
  const out = [];
  const isShellCommand = (cmd) => SHELL_C_RE.test(cmd) || cmd.includes(SNAPSHOT_MARKER);
  const killable = (row) => !excluded(row, selfSet, uid) && !ownedByOtherLiveHost(row, byPid, selfSet); // another live session's shell: skip, never kill
  const children = new Map();
  for (const r of rows) children.set(r.ppid, [...(children.get(r.ppid) ?? []), r.command]);
  const timeLimited = (row) => { // `timeout` anywhere above the shell is another way out
    for (let p = byPid.get(row.ppid), n = 0; p && n < 64; p = byPid.get(p.ppid), n += 1) {
      if (/^(?:\S*\/)?g?timeout\s/.test(p.command)) return true;
    }
    return false;
  };
  // another user's or session's loop is never killed, but it can be the other half of a deadlock
  const loops = rows.filter((r) => !selfSet.has(r.pid) && isShellCommand(r.command) && !timeLimited(r))
    .map((row) => ({ row, ...waitLoop(row.command) }))
    .filter((l) => l.re && inLoopNow(children.get(l.row.pid) ?? [], l.sleep));
  const waits = new Set(loops.map((l) => l.row.pid));
  const hung = provenHangs(loops, rows, platform, (row) => row.ageMin >= staleMinutes && killable(row) && (!mine || mine.has(row.pid)));
  for (const row of rows) {
    if (!killable(row)) continue;
    const cmd = row.command;
    const isShell = isShellCommand(cmd);
    const old = row.ageMin >= staleMinutes;
    if (waits.has(row.pid) && (old || hung.has(row.pid))) {
      out.push({ kind: 'shell', pid: row.pid, ageMin: row.ageMin, text: brief(cmd), deterministic: old && hung.has(row.pid) });
    } else if (isShell && old && LOOP_RE.test(cmd) && (cmd.includes(SNAPSHOT_MARKER) || row.ppid === 1 || SELF_MATCH_RE.test(cmd))) { // an unproven pgrep -f wait is still reported
      out.push({ kind: 'shell', pid: row.pid, ageMin: row.ageMin, text: brief(cmd), deterministic: false });
    } else if (old && row.ppid === 1 && RUNNER_RE.test(cmd) && !isShell) {
      out.push({ kind: 'runner', pid: row.pid, ageMin: row.ageMin, text: brief(cmd), deterministic: false });
    }
  }
  return out;
}

async function lastTurnFinished(file) {
  let fh;
  try {
    fh = await fsp.open(file, 'r');
    const { size } = await fh.stat();
    const len = Math.min(size, 65536);
    const buf = Buffer.alloc(len);
    await fh.read(buf, 0, len, size - len);
    const lines = buf.toString('utf8').split('\n').filter(Boolean).reverse();
    for (const l of lines) {
      let j;
      try { j = JSON.parse(l); } catch { continue; }
      if (j?.type !== 'assistant' && j?.type !== 'user') continue;
      if (j.type === 'user') {
        // An interrupted subagent is terminal (dead), not hung — nothing left to kill or finish.
        const c = j.message?.content;
        const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => p?.text || '').join(' ') : '';
        return /^\s*\[Request interrupted by user/.test(text);
      }
      const stop = j.message?.stop_reason;
      return stop !== 'tool_use' && stop != null;
    }
    return true; // undeterminable: conservative, never flag
  } catch {
    return true;
  } finally {
    await fh?.close().catch(() => {});
  }
}

export function claudeTaskDirs(projectRoot, uid, tmpRoots = ['/tmp', os.tmpdir()]) {
  const slug = path.resolve(projectRoot).replace(/[^A-Za-z0-9]/g, '-');
  const dirs = [];
  for (const root of new Set(tmpRoots)) {
    const base = path.join(root, `claude-${uid}`, slug);
    let sessions = [];
    try { sessions = fs.readdirSync(base); } catch { continue; }
    for (const s of sessions.slice(0, 40)) dirs.push(path.join(base, s, 'tasks'));
  }
  return dirs;
}

/** Stalled Claude Code background tasks: stale mtime + unfinished transcript. */
export async function findStalledTasks({ taskDirs, now, staleMinutes, deadline }) {
  const out = [];
  const maxAgeMs = 7 * 864e5;
  let budget = 120;
  for (const dir of taskDirs) {
    let names;
    try { names = await fsp.readdir(dir); } catch { continue; }
    for (const n of names) {
      if (!n.endsWith('.output') || budget <= 0 || Date.now() > deadline) continue;
      budget -= 1;
      try {
        const f = path.join(dir, n);
        const st = await fsp.stat(f); // follows the symlink to the live transcript
        const idleMs = now - st.mtimeMs;
        if (idleMs < staleMinutes * 60_000 || idleMs > maxAgeMs) continue;
        if (!(await fsp.lstat(f)).isSymbolicLink()) continue; // plain bash output has no completion marker
        if (await lastTurnFinished(f)) continue;
        out.push({ kind: 'task', id: n.replace(/\.output$/, ''), ageMin: idleMs / 60_000, text: 'host background task (subagent)' });
      } catch { /* skip entry */ }
    }
  }
  return out;
}

const defaultReadPs = () => new Promise((resolve) => {
  execFile('ps', ['-Ao', 'pid=,ppid=,uid=,etime=,command='], { timeout: PS_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
    resolve(err ? null : String(stdout));
  });
});

/** Working directory per pid: /proc on Linux, lsof elsewhere. A process that cannot be read is left out. */
const defaultReadCwds = (pids) => {
  if (process.platform === 'linux') {
    return new Map(pids.flatMap((pid) => { try { return [[pid, fs.readlinkSync(`/proc/${pid}/cwd`)]]; } catch { return []; } }));
  }
  return new Promise((resolve) => {
    execFile('lsof', ['-a', '-w', '-n', '-P', '-d', 'cwd', '-p', pids.join(','), '-Fpn'], { timeout: CWD_TIMEOUT_MS, maxBuffer: 1024 * 1024 }, (_err, stdout) => {
      const out = new Map(); let pid = null; // lsof exits 1 when one of the pids is gone, and still lists the others
      for (const l of String(stdout || '').split('\n')) { if (l[0] === 'p') pid = Number(l.slice(1)); else if (l[0] === 'n' && pid) out.set(pid, l.slice(1)); }
      resolve(out);
    });
  });
};

const real = (dir) => { try { return fs.realpathSync.native(dir); } catch { return path.resolve(dir); } };
/** The suspects that work inside the project; everything else belongs to somebody else. */
async function ownSuspects(suspects, projectRoot, readCwds) {
  if (!suspects.length) return [];
  const cwds = await readCwds(suspects.map((s) => s.pid)); const root = real(projectRoot);
  return suspects.filter((s) => { const cwd = cwds.get(s.pid); if (!cwd) return false; const rel = path.relative(root, real(cwd)); return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)); });
}

export function formatDirective(pending, killed) {
  const items = pending.map((s) => (s.kind === 'task'
    ? `- task ${s.id} (${fmtAge(s.ageMin)} idle): ${s.text}`
    : `- ${s.kind} pid ${s.pid} (${fmtAge(s.ageMin)}): ${s.text}`));
  const lines = [];
  const tail = 'Do not leave pending work across days.';
  if (pending.length === 0) {
    lines.push(`[ukit-shell-watch] ACTION before the new prompt: auto-killed ${killed.length} self-matching pgrep -f wait loop(s): pid ${killed.map((k) => k.pid).join(', ')} (log .ukit/storage/logs/shell-watch.log).`);
    lines.push(`Re-run or finish the work they were doing (relaunch with a correct wait: pidfile/\`kill -0 <pid>\`, never \`pgrep -f\`), and report what was cleaned up. ${tail}`);
    return lines.join('\n');
  }
  lines.push(`[ukit-shell-watch] ACTION before the new prompt: ${pending.length} hung shell(s)/stalled task(s):`);
  if (killed.length) lines.push(`Auto-killed ${killed.length} self-matching pgrep -f loop(s): pid ${killed.map((k) => k.pid).join(', ')}.`);
  const room = killed.length ? 1 : 2;
  if (items.length <= room) lines.push(...items);
  else lines.push(...items.slice(0, room - 1), `- +${items.length - room + 1} more`);
  lines.push(`Kill the hung ones (\`kill <pid>\`; TaskStop for host tasks), then re-run or finish the work they were doing (relaunch with a correct wait: pidfile/\`kill -0 <pid>\`, never \`pgrep -f\`), and report what was cleaned up. ${tail}`);
  return lines.join('\n');
}

async function logKill(projectRoot, entry) {
  try {
    const dir = path.join(projectRoot, '.ukit', 'storage', 'logs');
    await fsp.mkdir(dir, { recursive: true });
    await fsp.appendFile(path.join(dir, 'shell-watch.log'), `${JSON.stringify(entry)}\n`);
  } catch { /* logging is best-effort */ }
}

/**
 * @returns {Promise<string>} directive text, or '' when nothing is found / disabled / any error.
 * Injectables for tests: readPs, readCwds, killer, now, uid, selfPid, taskDirs, platform.
 */
export async function runShellWatch({
  projectRoot, config, readPs = defaultReadPs, readCwds = defaultReadCwds, killer = (pid) => process.kill(pid, 'SIGTERM'),
  now = Date.now(), uid = typeof process.getuid === 'function' ? process.getuid() : null,
  selfPid = process.pid, taskDirs, platform = process.platform, useCache = true,
}) {
  try {
    const cfg = resolveConfig(config);
    if (!cfg.enabled || platform === 'win32') return '';
    const cacheFile = path.join(projectRoot, '.ukit', 'storage', 'cache', 'shell-watch.json');
    if (useCache) {
      try {
        const c = JSON.parse(await fsp.readFile(cacheFile, 'utf8'));
        if (typeof c?.at === 'number' && now - c.at >= 0 && now - c.at < CACHE_TTL_MS && typeof c.text === 'string') return c.text;
      } catch { /* no cache */ }
    }
    const deadline = Date.now() + 250;
    const psText = await readPs();
    if (typeof psText !== 'string') return '';
    const rows = parsePs(psText);
    const opts = { staleMinutes: cfg.staleMinutes, uid, selfPid, platform };
    const own = await ownSuspects(classifyShells(rows, opts), projectRoot, readCwds);
    // classify again so the loop killed to break a deadlock is one of this project's
    const mine = new Set(own.map((s) => s.pid));
    const suspects = classifyShells(rows, { ...opts, mine }).filter((s) => mine.has(s.pid));
    const killed = [];
    const pending = [];
    for (const s of suspects) {
      if (s.deterministic && cfg.autoKillSelfMatchingLoops && s.pid > 1 && s.pid !== selfPid) {
        try {
          await killer(s.pid);
          killed.push(s);
          await logKill(projectRoot, { at: new Date(now).toISOString(), pid: s.pid, ageMin: Math.round(s.ageMin), reason: 'self-matching pgrep -f loop', command: s.text });
          continue;
        } catch { /* fall through to directive-only */ }
      }
      pending.push(s);
    }
    const dirs = taskDirs ?? claudeTaskDirs(projectRoot, uid);
    pending.push(...await findStalledTasks({ taskDirs: dirs, now, staleMinutes: cfg.staleMinutes, deadline: deadline + 150 }));
    const text = pending.length || killed.length ? formatDirective(pending, killed) : '';
    if (useCache) {
      try {
        await fsp.mkdir(path.dirname(cacheFile), { recursive: true });
        await fsp.writeFile(cacheFile, JSON.stringify({ at: now, text }));
      } catch { /* cache is best-effort */ }
    }
    return text;
  } catch {
    return '';
  }
}
