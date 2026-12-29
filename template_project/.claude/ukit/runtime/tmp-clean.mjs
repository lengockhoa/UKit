#!/usr/bin/env node
// tmp-clean.mjs - the OS temp folder does not fill up: this session's files go with the session, anybody's garbage after a day.
//
// Agents invent temp names (probe-*, x.log), so leftovers cannot be recognised afterwards. Ownership is therefore
// settled up front: each session gets its own temp root `<os tmp>/uk-<8 hex>` (TMPDIR/TMP/TEMP of every command it
// runs), and names a command puts directly in a temp folder are recorded before the command runs.
//   turn end      entries nobody touched for `idleMinutes` (the session may still need the rest)
//   session end   the whole root
//   any session   roots left by sessions that were killed, and every other entry of the OS temp folder, whoever made it,
//                 that nobody touched for `anyIdleHours` (owner request 2026-12-22)
// Kept: whatever a live process has open, runs in, or names in its command line; names carrying a live process id; folders the hosts and the OS manage;
// other users' files; mounted volumes; linked git worktrees. A git repository waits 10 days: it may hold unsaved work.
//   node tmp-clean.mjs status | clean [--idle <minutes>] [--any <hours>] | rm <path>...
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MIN = 60_000;
const WIN = process.platform === 'win32';
export const MARKER = '.ukit-tmp.json';
const NAMED = '.ukit-named.jsonl';
const TRASH = 'uk-trash-';
const ROOT_RE = /^uk-[0-9a-f]{8}$/;
// Left outside a session root: UKit's own prefix, yarn v1's per-run shim directories (yarn never removes them), and
// the default names of `mktemp` (any program may own those, so only after the days an OS temp cleaner would wait).
const OUTSIDE = [[/^(?:ukit-(?!safe-patch-lock)|uve-req-|yarn--\d{13}-0\.\d+$)/, 180 * MIN], [/^tmp\.[A-Za-z0-9]{10}$/, 3 * 24 * 60 * MIN]];
/** A killed vitest run leaves a directory with a random 21-character name holding only its module caches. */
function vitestLeftover(p) {
  if (!/^[\w-]{21}$/.test(path.basename(p))) return false;
  try { const kids = fs.readdirSync(p); return kids.length > 0 && kids.every((k) => /^(?:ssr|client|web)$/.test(k)); } catch { return false; }
}
const linkedWorktree = (p) => { try { return fs.lstatSync(path.join(p, '.git')).isFile(); } catch { return false; } };
/** Does this `.git` file belong to a repository outside the temp folders that still exists? Unreadable counts as yes. */
function outsideRepo(gitFile, bases) {
  try { const to = /^gitdir: (.+)/.exec(fs.readFileSync(gitFile, 'utf8'))?.[1].trim(); if (!to) return false; const g = real(path.resolve(path.dirname(gitFile), to)); return Boolean(g) && !bases.some((b) => inside(g, b)); } catch { return true; }
}
/** Linux: a bind mount has the device of its folder, only this list shows it. */
function mountPoints() {
  try { return fs.readFileSync('/proc/self/mountinfo', 'utf8').split('\n').map((l) => (l.split(' ')[4] ?? '').replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(Number.parseInt(o, 8)))).filter(Boolean); } catch { return []; }
}
/** 'keep': a mounted volume or a linked worktree of an outside repository is in the tree. 'clone': a repository with a remote is. */
export function holds(p, base, bases = [base], mounts = mountPoints()) {
  if (mounts.some((m) => m === p || inside(m, p))) return 'keep';
  let found = null; const dev = fs.lstatSync(base).dev; const todo = [p];
  while (todo.length) {
    const f = todo.pop(); let s; try { s = fs.lstatSync(f); } catch { continue; }
    if (s.dev !== dev) return 'keep';
    if (path.basename(f) === '.git') {
      if (s.isFile() && outsideRepo(f, bases)) return 'keep';
      if (s.isDirectory()) { try { if (/^\s*\[remote /m.test(fs.readFileSync(path.join(f, 'config'), 'utf8'))) found = 'clone'; } catch { /* no config: not a clone */ } }
    }
    if (s.isDirectory()) { try { for (const n of fs.readdirSync(f)) todo.push(path.join(f, n)); } catch { /* unreadable: same device */ } }
  }
  return found;
}
const knownIdle = (p) => OUTSIDE.find(([re]) => re.test(path.basename(p)))?.[1] ?? (vitestLeftover(p) ? 24 * 60 * MIN : null);
const DAY = 24 * 60 * MIN;
const REPO_IDLE_MS = 10 * DAY; // as long as systemd-tmpfiles waits; macOS itself deletes after 3 days
const EMPTY_IDLE_MS = 3 * DAY; // takes no space, and a running app may only write into its empty folder later
/** Never garbage of unknown origin: folders the hosts and the OS manage, and what this script keeps for itself. */
const MANAGED = /^(?:com\.apple|systemd-|snap[.-]|\.|tmux-|ssh-|launchd|powerlog$|TemporaryItems$|hsperfdata_|dbus-|pulse-|runtime-|xdg-|uk-sweep-|uk-trash-|ukit-safe-patch-lock)/i;
const managed = (p) => MANAGED.test(path.basename(p)) || (/^(?:claude|codex|omp|orca)/i.test(path.basename(p)) && !isFile(p)); // a host's loose files are leftovers too
const isFile = (p) => { try { return fs.lstatSync(p).isFile(); } catch { return false; } };
const NAMED_IDLE_MS = 24 * 60 * MIN; // a path somebody chose (/tmp/report.md) may be meant for the owner to read
const SWEEP_EVERY_MS = 10 * MIN;
const PINNED_MS = 7 * 24 * 60 * MIN; // a daemon that merely inherited the root as TMPDIR stops protecting entries idle this long
const USE_FRESH_MS = 10_000; // a long pass asks again who uses what
export const DEFAULTS = Object.freeze({ enabled: true, sessionTmpdir: true, idleMinutes: 180, anyIdleHours: 24 });

export function resolveConfig(projectRoot) {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8').replace(/^\uFEFF/, '')).tmpCleanup ?? {}; } catch { /* defaults */ }
  const idle = Number(c.idleMinutes); const any = Number(c.anyIdleHours ?? DEFAULTS.anyIdleHours);
  return { enabled: c.enabled !== false, sessionTmpdir: c.sessionTmpdir !== false, idleMinutes: Number.isFinite(idle) && idle > 0 ? idle : DEFAULTS.idleMinutes,
    anyIdleHours: Number.isFinite(any) && any >= 0 ? any : DEFAULTS.anyIdleHours }; // 0 = leave other programs' files alone
}

const real = (p) => { try { return WIN ? fs.realpathSync.native(p) : fs.realpathSync(p); } catch { return null; } };
const inside = (p, dir) => p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);

/** The OS temp folders, canonical. A host started from inside a session root still gets the outer folder. */
export function tmpBases(env = process.env) {
  const own = WIN ? env.TEMP || env.TMP || os.tmpdir() : env.TMPDIR || os.tmpdir();
  const outer = (p) => { const parts = p.split(path.sep); const i = parts.findIndex((x) => ROOT_RE.test(x)); return i > 0 ? parts.slice(0, i).join(path.sep) : p; };
  const list = [own, ...(WIN || env.UKIT_TMP_ONLY === '1' ? [] : ['/tmp'])].map((p) => real(p) ?? real(outer(p))).filter(Boolean).map(outer);
  return [...new Set(list)].filter((p) => p !== path.parse(p).root);
}

/**
 * Is this the temp folder the OS itself hands out? TMPDIR may point anywhere, even at a home or project directory; there
 * only names known to be leftovers may go, never "whatever is old".
 */
export function isOsTemp(base, platform = process.platform, env = process.env) {
  if (platform === 'win32') {
    const p = base.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase(); const sys = (env.SystemRoot ?? env.SYSTEMROOT ?? 'C:\\Windows').toLowerCase();
    return /^[a-z]:\\users\\[^\\]+\\appdata\\local\\temp(?:\\\d+)?$/.test(p) || p === `${sys}\\temp`;
  }
  if (platform === 'darwin') return base === '/private/tmp' || /^\/private\/var\/folders\/[^/]+\/[^/]+\/T$/.test(base);
  return base === '/tmp';
}

/** A custom TMPDIR counts as a temp folder only when it is called one; elsewhere just session roots are touched. */
export const isTempFolder = (base, env = process.env) => isOsTemp(base, process.platform, env) || (/^(?:t|te?mp\d*|.+[-_.]te?mp)$/i.test(path.basename(base)) && base !== real(os.homedir()) && !fs.existsSync(path.join(base, '.git')));

/** Short on purpose: a unix socket path below it must stay under 104 bytes on macOS. */
export const rootName = (sid) => `uk-${crypto.createHash('sha256').update(String(sid)).digest('hex').slice(0, 8)}`;
export const sessionRoot = (sid, env = process.env) => { const [base] = tmpBases(env); return base ? path.join(base, rootName(sid)) : null; };

function ownDir(p) {
  try { const s = fs.lstatSync(p); return s.isDirectory() && (WIN || s.uid === process.getuid()); } catch { return false; }
}

export function ensureRoot(sid, env = process.env) {
  const root = sessionRoot(sid, env);
  if (!root) return null;
  try { fs.mkdirSync(root, { mode: 0o700 }); } catch (e) { if (e.code !== 'EEXIST') return null; }
  if (!ownDir(root)) return null; // someone else's directory or a link: never use it
  try { fs.writeFileSync(path.join(root, MARKER), JSON.stringify({ v: 1, createdAt: Date.now() }), { flag: 'wx', mode: 0o600 }); } catch (e) { if (e.code !== 'EEXIST') return null; }
  return root;
}

/** Shell lines the host sources before every command. A sandbox that cannot write here keeps its own TMPDIR. */
export function envFileText(root, platform = process.platform) {
  const p = root.replaceAll('\\', '/').replaceAll("'", "'\\''");
  const lines = [
    `UKIT_TMP='${p}'`,
    `if mkdir -p "$UKIT_TMP" 2>/dev/null && { [ -e "$UKIT_TMP/${MARKER}" ] || echo '{"v":1}' > "$UKIT_TMP/${MARKER}"; } 2>/dev/null && ( : > "$UKIT_TMP/.w" ) 2>/dev/null; then`,
    '  export TMPDIR="$UKIT_TMP" TMP="$UKIT_TMP" TEMP="$UKIT_TMP"',
  ];
  // macOS mktemp ignores TMPDIR unless it is given a template
  if (platform === 'darwin') lines.push('  mktemp() { case "$*" in ""|-d|-q|"-d -q"|"-q -d"|-dq|-qd) command mktemp "$@" "$TMPDIR/tmp.XXXXXXXXXX" ;; *) command mktemp "$@" ;; esac; }');
  return `${lines.join('\n')}\nfi\n`;
}

/** Temp-folder entries a command or a Write names directly and that do not exist yet: they will be this session's. */
export function namedTargets(text, env = process.env) {
  const bases = tmpBases(env); const spell = [...new Set([...bases, ...(WIN ? [] : ['/tmp', (env.TMPDIR || '').replace(/\/+$/, '')])])].filter((b) => b && b !== '/');
  if (WIN) { // Git Bash: /tmp/x, /c/Users/..., C:/Users/...
    if (env.TEMP) spell.push(env.TEMP.replaceAll('/', '\\').replace(/\\+$/, ''));
    text = String(text).replace(/(?<![\w.:\\/-])\/tmp(?=\/)/g, () => bases[0] ?? '/tmp').replace(/(?<![\w.:\\/-])\/([a-z])(?=\/)/gi, '$1:').replaceAll('/', '\\');
  }
  const out = new Set();
  for (const b of spell) {
    const re = new RegExp(`(?<![\\w./-])${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\\\/]([\\w][\\w.@+-]*)(?![\\w.@+*?\\[{$-])`, WIN ? 'gi' : 'g');
    for (const m of String(text).matchAll(re)) {
      const base = real(b); if (!base || !bases.includes(base) || !isTempFolder(base, env)) continue;
      if (hostOwned(m[1]) || ROOT_RE.test(m[1])) continue;
      const p = path.join(base, m[1]); if (!fs.existsSync(p)) out.add(p);
    }
  }
  return [...out];
}
/** Folders the hosts and the OS manage themselves. */
export const hostOwned = (name) => /^(?:claude|codex|omp|com\.|systemd-|snap|\.|tmux-|ssh-|launch|powerlog)/i.test(name);

export function recordNamed(sid, targets, env = process.env) {
  if (!targets.length) return;
  const root = ensureRoot(sid, env); if (!root) return;
  const fd = fs.openSync(path.join(root, NAMED), 'a+', 0o600);
  try {
    // A crash can leave the last line unterminated: end it, or the first new path is glued to it and lost.
    const { size } = fs.fstatSync(fd); const last = Buffer.alloc(1);
    const torn = size > 0 && fs.readSync(fd, last, 0, 1, size - 1) === 1 && last[0] !== 10;
    fs.writeSync(fd, `${torn ? '\n' : ''}${targets.map((p) => `${JSON.stringify({ p, at: Date.now() })}\n`).join('')}`);
  } finally { fs.closeSync(fd); }
}

/** Newest change anywhere in the tree (ctime too: unpacked archives carry old mtimes). Stops as soon as it is recent. */
function lastTouched(p, floor) {
  let newest = 0; const todo = [p];
  while (todo.length) {
    const f = todo.pop(); let s;
    try { s = fs.lstatSync(f); } catch { continue; }
    newest = Math.max(newest, s.mtimeMs, s.ctimeMs); if (newest > floor) return newest;
    if (s.isDirectory()) { try { for (const n of fs.readdirSync(f)) todo.push(path.join(f, n)); } catch { /* unreadable: its own times count */ } }
  }
  return newest;
}

const alive = (pid) => { if (!(pid > 1)) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
/** Process ids in a name: 4 to 7 digits, or 2 and 3 when they stand alone. The 12 in a random `Ab12Cd` is none (low ids always run on Linux). */
export const pidsIn = (name) => (name.match(/(?<!\d)\d{4,7}(?!\d)|(?<![A-Za-z0-9])\d{2,3}(?![A-Za-z0-9])/g) ?? []).map(Number);
/** Programs often put their process id in the name: such an entry stays as long as that program runs. */
const namesLivePid = (p) => pidsIn(path.basename(p)).some(alive);
/**
 * May an entry of unknown origin go? It must be this user's, on this volume and idle: `ms` normally, 3 days when it holds
 * no data, 10 days when there is a git repository in it. A worktree of a repository outside the temp folder never goes.
 * File contents are read only with `last`, right before deletion: reading renews the access time this very check looks at.
 */
function strayDue(p, ms, now, bases, last = false) {
  let top; try { top = fs.lstatSync(p); } catch { return false; }
  if (!WIN && top.uid !== process.getuid()) return false;
  if (!top.isDirectory() && !top.isFile() && !top.isSymbolicLink() && !top.isSocket()) return false;
  let dev; try { dev = fs.lstatSync(path.dirname(p)).dev; } catch { return false; }
  let need = ms; let data = false; let newest = 0; const todo = [p];
  while (todo.length) {
    const f = todo.pop(); let s;
    try { s = fs.lstatSync(f); } catch { continue; }
    if (s.dev !== dev) return false;
    if (path.basename(f) === '.git') {
      need = Math.max(need, REPO_IDLE_MS);
      if (last && s.isFile() && outsideRepo(f, bases)) return false;
    }
    if (s.isFile() && s.size) data = true;
    newest = Math.max(newest, s.mtimeMs, s.ctimeMs, s.isFile() ? s.atimeMs : 0); if (newest > now - need) return false;
    if (s.isDirectory()) { let names; try { names = fs.readdirSync(f); } catch { return false; } for (const n of names) todo.push(path.join(f, n)); }
  }
  if (!data) { // a plain word is a system service's own folder (macOS: homed, talagent); garbage carries a number or a random part
    if (top.isDirectory() && /^[A-Za-z]+$/.test(path.basename(p))) return false;
    need = Math.max(need, EMPTY_IDLE_MS);
  }
  // a daemon's pid file is not held open
  if (last && top.isFile() && top.size < 32) { try { const pid = Number.parseInt(fs.readFileSync(p, 'utf8'), 10); if (alive(pid)) return false; } catch { /* unreadable */ } }
  return newest <= now - need;
}

/** Null when the output is missing or cut short (timeout, too long); an exit code alone is fine, lsof ends with 1. */
export const run = (cmd, args, timeout) => new Promise((resolve) => {
  try { execFile(cmd, args, { timeout, maxBuffer: 256 << 20, windowsHide: true }, (e, out) => resolve(e && (e.killed || e.signal || typeof e.code === 'string') ? null : out || null)); } catch { resolve(null); }
});

const notCleaner = (line) => !line.includes('tmp-clean.mjs'); // this script and the shell that runs it name what they delete
/** What live processes use. `known` is false when it cannot be told: then nothing that could be in use is removed. */
export async function processUse() {
  if (WIN) { // open handles and cwds are not listed: they make the rename below fail, which Windows itself guarantees
    const cmd = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "Get-CimInstance Win32_Process | ForEach-Object { $_.CommandLine -replace '\\s+', ' ' }"], 120_000); // a cold PowerShell took 25-30 s on a Windows ARM machine
    return { known: cmd !== null, text: (cmd ?? '').split('\n').filter(notCleaner).join('\n').replaceAll('/', '\\').toLowerCase(), env: '' };
  }
  if (process.platform === 'linux') {
    const me = process.getuid(); let text = ''; let env = '';
    try { text += fs.readFileSync('/proc/net/unix', 'utf8'); } catch { /* no socket list */ }
    for (const pid of fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n) && n !== String(process.pid))) {
      const d = `/proc/${pid}`;
      try { if (me && fs.statSync(d).uid !== me) continue; } catch { continue; }
      try { const c = fs.readFileSync(`${d}/cmdline`, 'utf8').replaceAll('\0', ' '); if (notCleaner(c)) text += `${c}\n`; } catch { /* gone */ }
      try { env += `${fs.readFileSync(`${d}/environ`, 'utf8').replaceAll('\0', '\n')}\n`; } catch { /* gone */ }
      try { text += `${fs.readlinkSync(`${d}/cwd`)}\n`; } catch { /* gone */ }
      try { for (const fd of fs.readdirSync(`${d}/fd`)) { try { text += `${fs.readlinkSync(`${d}/fd/${fd}`)}\n`; } catch { /* closed */ } } } catch { /* gone */ }
    }
    return { known: true, text, env };
  }
  const [cmd, env, files] = await Promise.all([
    run('ps', ['-axww', '-o', 'pid=,command='], 15_000), run('ps', ['-axEww', '-o', 'pid=,command='], 15_000),
    run('lsof', ['-w', '-n', '-P', ...(process.getuid() ? ['-u', String(process.getuid())] : []), '-F', 'n'], 60_000),
  ]);
  const others = (cmd ?? '').split('\n').filter((l) => Number.parseInt(l, 10) !== process.pid && notCleaner(l)).join('\n');
  return { known: Boolean(cmd && files), stray: Boolean(env), text: `${others}\n${files ?? ''}`, env: env ?? '' };
}

/** Both spellings: /private/tmp/x and /tmp/x, /private/var and /var. */
const spellings = (p) => (WIN ? [p.toLowerCase()] : p.startsWith('/private/') ? [p, p.slice(8)] : [p]);
const mentions = (text, p) => spellings(p).some((s) => { for (let i = text.indexOf(s); i >= 0; i = text.indexOf(s, i + 1)) if (!/[\w.@+-]/.test(text[i + s.length] ?? '')) return true; return false; });

function removeTree(p) {
  const opt = { recursive: true, force: true, maxRetries: 3, retryDelay: 100 };
  try { fs.rmSync(p, opt); } catch {
    const open = (d) => { let s; try { s = fs.lstatSync(d); } catch { return; } if (s.isSymbolicLink()) return; try { fs.chmodSync(d, s.isDirectory() ? 0o700 : 0o600); } catch { return; } if (s.isDirectory()) for (const n of fs.readdirSync(d)) open(path.join(d, n)); };
    open(p); fs.rmSync(p, opt); // read-only trees, e.g. a Go module cache
  }
}
/** Renamed first: a half-deleted tree never sits under its old name, and Windows refuses the rename while it is in use. */
function remove(p, base) {
  const s = fs.lstatSync(p);
  if (!WIN && s.uid !== process.getuid()) return false;
  const bin = path.join(base, `${TRASH}${crypto.randomBytes(6).toString('hex')}`);
  try { fs.renameSync(p, bin); } catch (e) { if (e.code === 'ENOENT') return false; if (WIN || !['EACCES', 'EPERM'].includes(e.code)) throw e; removeTree(p); return true; } // EBUSY, EXDEV: a mount
  removeTree(bin); return true;
}

/**
 * @param end   session id whose root goes completely
 * @param skip  session id whose root is left alone (its background work still runs)
 * @param osTemp  may entries of unknown origin go from this folder?
 */
export async function clean({ env = process.env, idleMinutes = DEFAULTS.idleMinutes, anyIdleHours = DEFAULTS.anyIdleHours, end = null, skip = null, now = Date.now(), use = null, sweep = true, projectRoot = null, osTemp = isOsTemp, freshMs = USE_FRESH_MS } = {}) {
  const res = { at: new Date(now).toISOString(), removed: [], inUse: [], kept: [], failed: [] };
  const bases = tmpBases(env); const tempBases = bases.filter((b) => isTempFolder(b, env)); const idleMs = idleMinutes * MIN;
  const isProject = (p) => Boolean(projectRoot) && (projectRoot === p || inside(projectRoot, p));
  const jobs = []; // {p, base, idle, pinnedBy, own}
  for (const base of bases) {
    let names = []; try { names = fs.readdirSync(base); } catch { continue; }
    for (const n of names) {
      const p = path.join(base, n);
      if (ROOT_RE.test(n) && fs.existsSync(path.join(p, MARKER))) {
        if (!ownDir(p) || (skip && n === rootName(skip))) continue;
        const whole = Boolean(end) && n === rootName(end);
        if (!whole && !sweep) continue;
        const ownIdle = whole ? 0 : idleMs; const kids = fs.readdirSync(p).filter((k) => ![MARKER, NAMED, '.w'].includes(k));
        for (const k of kids) if (!isProject(path.join(p, k))) jobs.push({ p: path.join(p, k), base, idle: ownIdle, pinnedBy: p });
        for (const r of readNamed(p)) if (tempBases.some((b) => path.dirname(r.p) === b) && !hostOwned(path.basename(r.p)) && !ROOT_RE.test(path.basename(r.p)) && !isProject(r.p)) { try { if (fs.lstatSync(r.p).birthtimeMs + 2000 >= r.at) jobs.push({ p: r.p, base, idle: NAMED_IDLE_MS }); } catch { /* never created or already gone */ } }
        jobs.push({ root: p, base, idle: whole ? 0 : PINNED_MS });
      } else if (n.startsWith(TRASH) && ownDir(p)) jobs.push({ p, base, idle: 10 * MIN });
      else if (!sweep || isProject(p)) continue;
      else if (isTempFolder(base, env) && knownIdle(p)) jobs.push({ p, base, idle: knownIdle(p) });
      else if (anyIdleHours && osTemp(base) && !managed(p)) jobs.push({ p, base, stray: anyIdleHours * 60 * MIN });
    }
  }
  const due = jobs.filter((j) => { if (j.root) return true; if (j.stray) return strayDue(j.p, j.stray, now, tempBases); j.touched = lastTouched(j.p, now - j.idle); return j.idle === 0 || j.touched <= now - j.idle; });
  if (!due.length) return res;
  const near = bases.flatMap(spellings); // only lines about a temp folder matter; there can be thousands of entries to check
  let live; let next = -Infinity;
  const look = async () => {
    const t0 = performance.now();
    live = { ...(typeof use === 'function' ? await use() : use ?? await processUse()) }; const t1 = performance.now(); next = t1 + (freshMs && Math.max(freshMs, 3 * (t1 - t0))); // where asking is slow, ask less often
    for (const k of ['text', 'env']) live[k] = live[k].split('\n').filter((l) => near.some((b) => l.includes(b))).join('\n');
  };
  for (const j of due) {
    const target = j.root ?? j.p;
    try {
      if (performance.now() >= next) await look();
      if (!live.known) { if (!j.root) res.inUse.push(target); continue; }
      if (j.root) { // the empty shell of a finished session; an active one gets it back with its next command
        const left = fs.readdirSync(target).filter((k) => ![MARKER, NAMED, '.w'].includes(k));
        const named = readNamed(target).some((r) => fs.existsSync(r.p));
        if (left.length || named || (j.idle && lastTouched(target, now - j.idle) > now - j.idle) || mentions(live.text, target) || mentions(live.env, target)) continue;
        remove(target, j.base); continue;
      }
      const pinned = j.pinnedBy && mentions(live.env, j.pinnedBy) && j.touched > now - PINNED_MS;
      const inEnv = mentions(live.env, target); // e.g. a shim folder on the PATH of a running script, a fixture handed to a test
      if ((j.stray && live.stray === false) || pinned || inEnv || mentions(live.text, target) || (!j.pinnedBy && namesLivePid(target))) { res.inUse.push(target); continue; }
      // somebody may have started using it since it was looked at
      if (j.idle !== 0 && !(j.stray ? strayDue(target, j.stray, now, tempBases, true) : lastTouched(target, now - j.idle) <= now - j.idle)) { res.inUse.push(target); continue; }
      const h = holds(target, j.base, tempBases);
      if (h === 'keep' || (h === 'clone' && j.idle && lastTouched(target, now - REPO_IDLE_MS) > now - REPO_IDLE_MS)) { res.kept.push(target); continue; }
      if (remove(target, j.base)) res.removed.push(target);
    } catch (e) { if (e.code !== 'ENOENT') res.failed.push({ path: target, error: e.code ?? String(e) }); }
  }
  return res;
}
function readNamed(root) {
  try { return fs.readFileSync(path.join(root, NAMED), 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }).filter((r) => typeof r.p === 'string'); } catch { return []; }
}

/** The word a shell command uses for a path, as a path of this OS: $TMPDIR, and Git Bash's /tmp and /c/ on Windows. */
export function shellPath(word, env = process.env) {
  const dir = env.TMPDIR || (WIN ? env.TEMP : '');
  let p = word.replace(/^\$(?:TMPDIR|\{TMPDIR\})(?=\/)/, () => (dir ? dir.replace(/[\\/]+$/, '') : word));
  if (WIN) p = p.replace(/^\/tmp(?=\/)/, () => tmpBases(env)[0] ?? '/tmp').replace(/^\/([a-z])(?=\/)/i, '$1:').replaceAll('\\', '/');
  return p;
}
/** Is `target` a temp-folder path that may be force-deleted? Never the folder itself, a host's folder, or this project. */
export function isTempGarbage(target, { env = process.env, projectRoot = null } = {}) {
  const same = (p) => (WIN ? p.replaceAll('\\', '/').toLowerCase() : p);
  if (!path.isAbsolute(target) || /(^|[\\/])\.\.?([\\/]|$)|[$`"'{}()~\s]/.test(target.replace(/~\d/g, ''))) return false;
  const bases = tmpBases(env); // spelled first: a path elsewhere is never probed (it may sit on a stalled mount)
  if (![...bases.flatMap(spellings), env.TMPDIR ?? '', env.TEMP ?? ''].some((b) => b && same(target).startsWith(`${same(b).replace(/\/+$/, '')}/`))) return false;
  const parent = real(path.dirname(target)); if (!parent) return false;
  const p = path.join(parent, path.basename(target)); const base = bases.find((b) => inside(p, b)); if (!base) return false;
  const [top, ...rest] = path.relative(base, p).split(path.sep); const glob = target.search(/[*?[]/);
  if (hostOwned(top) || !(isTempFolder(base, env) || ROOT_RE.test(top))) return false;
  try { const s = fs.lstatSync(p); if (s.isSymbolicLink() || s.dev !== fs.lstatSync(base).dev) return false; } catch { /* absent, or a glob */ }
  if (linkedWorktree(p)) return false; // that one goes with `git worktree remove`
  if (glob >= 0) { // only in the last part; directly in the temp folder only after a literal start no host folder shares
    if (/[*?[]/.test(path.dirname(target))) return false;
    if (!rest.length) { const lit = top.slice(0, top.search(/[*?[]/)); if (lit.length < 3 || fs.readdirSync(base).some((n) => n.startsWith(lit) && hostOwned(n))) return false; }
  }
  const project = projectRoot && real(projectRoot);
  return !(project && (project === p || inside(project, p) || inside(p, project) || (glob >= 0 && inside(project, path.dirname(p)))));
}

const stateFile = (projectRoot) => path.join(projectRoot, '.ukit', 'storage', 'tmp-clean.json');

/** Start the cleaner without making anybody wait. Returns the child, or null when there is nothing to look at. */
export function startClean({ projectRoot, env = process.env, end = null, skip = null, idleMinutes = DEFAULTS.idleMinutes }) {
  const [base] = tmpBases(env); if (!base) return null;
  const stamp = path.join(base, `uk-sweep-${WIN ? 'u' : process.getuid()}`); let recent = false;
  try { recent = Date.now() - fs.lstatSync(stamp).mtimeMs < SWEEP_EVERY_MS; } catch { /* first */ }
  if (recent && !end) return null;
  if (!recent) { try { fs.rmSync(stamp, { force: true }); fs.writeFileSync(stamp, '', { flag: 'wx', mode: 0o600 }); } catch { /* another session is doing it */ } }
  const args = [fileURLToPath(import.meta.url), 'clean', '--project', projectRoot, '--idle', String(idleMinutes), ...(end ? ['--end', end] : []), ...(skip ? ['--skip', skip] : []), ...(recent ? ['--only-end'] : [])];
  const outer = { ...env, TMPDIR: base, TMP: base, TEMP: base }; // the cleaner itself must not count as a user of the root
  const child = spawn(process.execPath, args, { cwd: base, env: outer, detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {}); child.unref(); return child;
}

async function main(argv) {
  const opt = (n) => { const i = argv.indexOf(n); return i > 0 ? argv[i + 1] : null; };
  const projectRoot = path.resolve(opt('--project') ?? process.cwd()); const cfg = resolveConfig(projectRoot);
  if (argv[0] === 'rm') {
    const use = await processUse(); let bad = 0;
    const env = use.env.split('\n').filter(notCleaner).join('\n'); // macOS lists the command line with the environment, this script's own too
    for (const t of argv.slice(1)) {
      const p = path.resolve(t);
      if (!isTempGarbage(p, { projectRoot })) { console.log(`kept ${t}: not a removable temp-folder path`); bad += 1; } else if (!fs.existsSync(p)) console.log(`gone ${t}`);
      else if (!use.known || mentions(use.text, real(p) ?? p) || mentions(env, real(p) ?? p)) { console.log(`kept ${t}: a running process uses it`); bad += 1; }
      else if (holds(real(p) ?? p, path.dirname(real(p) ?? p), tmpBases().filter((b) => isTempFolder(b))) === 'keep') { console.log(`kept ${t}: it holds a mounted volume or a linked git worktree`); bad += 1; } else { remove(p, path.dirname(p)); console.log(`removed ${t}`); }
    }
    return bad ? 1 : 0;
  }
  if (argv[0] === 'clean') {
    setTimeout(() => process.exit(1), 10 * MIN).unref(); // never linger; the next pass finishes the rest
    // 0 means "everything now", so a missing or unreadable value must not turn into it
    const num = (n) => (opt(n)?.trim() && Number.isFinite(Number(opt(n))) ? Math.max(0, Number(opt(n))) : null);
    const res = await clean({ idleMinutes: num('--idle') ?? cfg.idleMinutes, anyIdleHours: opt('--any') === null ? cfg.anyIdleHours : Math.max(0, Number(opt('--any')) || 0), end: opt('--end'), skip: opt('--skip'), sweep: !argv.includes('--only-end'), projectRoot: real(projectRoot) });
    if (fs.existsSync(path.dirname(stateFile(projectRoot)))) fs.writeFileSync(stateFile(projectRoot), `${JSON.stringify({ at: res.at, removed: res.removed.length, inUse: res.inUse.slice(0, 50), failed: res.failed.slice(0, 50) })}\n`);
    console.log(`tmp-clean: removed ${res.removed.length}, in use ${res.inUse.length}, kept ${res.kept.length}, failed ${res.failed.length}`);
    for (const p of res.kept) console.log(`  kept ${p}: holds a mounted volume, a linked git worktree or a recent clone`);
    for (const f of res.failed) console.log(`  failed ${f.path}: ${f.error}`);
    return res.failed.length ? 1 : 0;
  }
  if (!argv.length || argv[0] === 'status') {
    const rows = tmpBases().map((b) => { const n = fs.readdirSync(b); return { folder: b, entries: n.length, sessions: n.filter((x) => ROOT_RE.test(x)).length, leftovers: n.filter((x) => knownIdle(path.join(b, x)) || x.startsWith(TRASH)).length, idleOthers: n.filter((x) => isOsTemp(b) && !ROOT_RE.test(x) && !managed(path.join(b, x)) && !knownIdle(path.join(b, x)) && strayDue(path.join(b, x), (cfg.anyIdleHours || DEFAULTS.anyIdleHours) * 60 * MIN, Date.now(), [b])).length }; });
    let last = null; try { last = JSON.parse(fs.readFileSync(stateFile(projectRoot), 'utf8')); } catch { /* none yet */ }
    console.log(JSON.stringify({ config: cfg, folders: rows, last }, null, 1)); return 0;
  }
  console.log('usage: tmp-clean.mjs status | clean [--idle <minutes>] [--any <hours>] | rm <path>...'); return 2;
}
if (process.argv[1] && import.meta.url === pathToFileURL(real(process.argv[1]) ?? process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
