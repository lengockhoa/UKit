// V5-15 (A25): provable binding of an ad-hoc git worktree to the session/mission that created it.
// A claim marker is written at creation (hook: PostToolUse `git worktree add`; Codex: `ukit mission worktree claim <path>`).
// It binds only when git lists the worktree for THIS repo, the claim names the asking session, and the worktree HEAD
// descends from the base commit recorded for that session. Anything else stays unbound with an explicit reason.
// Store: .ukit/storage/mission/worktrees.json { v, bases: {sessionKey: sha}, claims: {realpath: {...}} }. Fail-open.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const file = (root) => path.join(root, '.ukit/storage/mission/worktrees.json');
const nul = (o) => Object.assign(Object.create(null), o && typeof o === 'object' && !Array.isArray(o) ? o : {});

function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] });
  return r.error || r.status !== 0 ? null : String(r.stdout).trim();
}
function gitRaw(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] });
  return r.error || r.status !== 0 ? null : String(r.stdout);
}
const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };

function read(root) {
  try {
    const d = JSON.parse(fs.readFileSync(file(root), 'utf8'));
    return { v: 1, bases: nul(d.bases), claims: nul(d.claims) };
  } catch { return { v: 1, bases: nul(), claims: nul() }; }
}
function write(root, d) {
  const f = file(root);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(d)}\n`);
  fs.renameSync(tmp, f);
}
// One file for every session: each session's first prompt records its base and `git worktree add` records a claim, so
// parallel sessions rewrite it at the same moment. Unserialized, the last writer dropped the others' bases and claims.
// Same protocol as active.json: mkdir lock, a holder that died is taken over after 10s, a lock that cannot be had in 2s
// does not block the caller.
function update(root, change) {
  const lock = `${file(root)}.lock`;
  const nap = new Int32Array(new SharedArrayBuffer(4));
  let held = false;
  try { fs.mkdirSync(path.dirname(lock), { recursive: true }); } catch { /* the write reports it */ }
  for (const until = Date.now() + 2000; !held && Date.now() < until;) {
    try { fs.mkdirSync(lock); held = true; } catch (e) {
      if (e?.code !== 'EEXIST' && !(process.platform === 'win32' && /^(?:EPERM|EACCES|EBUSY)$/.test(e?.code))) break;
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 10_000) fs.rmdirSync(lock); } catch { /* just released */ }
      Atomics.wait(nap, 0, 0, 5);
    }
  }
  try {
    const d = read(root);
    const out = change(d);
    if (out !== false) write(root, d);
    return out;
  } finally { if (held) { try { fs.rmdirSync(lock); } catch { /* taken over */ } } }
}

export function listedWorktrees(root) {
  const out = git(root, ['worktree', 'list', '--porcelain']);
  if (out === null) return [];
  const main = real(root);
  return out.split('\n').filter((l) => l.startsWith('worktree ')).map((l) => real(l.slice(9))).filter((d) => d && d !== main);
}

/** Record the session's base commit (main checkout HEAD) once; later prompts never move it. */
export function recordSessionBase(projectRoot, sessionKey) {
  try {
    const root = real(projectRoot);
    const known = read(root).bases[sessionKey];
    if (known) return known;
    const head = git(root, ['rev-parse', 'HEAD']);
    if (!head) return null;
    let kept = head;
    update(root, (d) => {
      if (d.bases[sessionKey]) { kept = d.bases[sessionKey]; return false; }
      d.bases[sessionKey] = head;
      return true;
    });
    return kept;
  } catch { return null; }
}

/** Write the creation-time claim. Refuses (reports) when the worktree is not listed by git or no base was recorded. */
export function claimWorktree({ projectRoot, sessionKey, missionId = null, worktree }) {
  try {
    const root = real(projectRoot);
    const wt = real(worktree);
    if (!root || !wt) return { claimed: false, reason: 'worktree-missing' };
    if (!listedWorktrees(root).includes(wt)) return { claimed: false, reason: 'not-listed-by-git' };
    let result = null;
    update(root, (d) => {
      const prior = d.claims[wt];
      if (prior && prior.sessionKey !== sessionKey) { result = { claimed: false, reason: 'foreign-session', owner: prior.sessionKey }; return false; }
      const base = d.bases[sessionKey];
      if (!base) { result = { claimed: false, reason: 'no-session-base' }; return false; }
      d.claims[wt] = { sessionKey, missionId, base, ts: Date.now() };
      result = { claimed: true, worktree: wt, base };
      return true;
    });
    return result;
  } catch { return { claimed: false, reason: 'error' }; }
}

/** Provenance verdict for one worktree and one session: bound only with every proof present. */
export function verifyWorktreeBinding({ projectRoot, sessionKey, worktree }) {
  try {
    const root = real(projectRoot);
    const wt = real(worktree) || path.resolve(worktree);
    const claim = read(root).claims[wt];
    if (!claim) return { worktree: null, source: 'claim', reason: 'unclaimed' };
    if (claim.sessionKey !== sessionKey) return { worktree: null, source: 'claim', reason: 'foreign-session' };
    if (!listedWorktrees(root).includes(wt)) return { worktree: null, source: 'claim', reason: 'worktree-removed' };
    if (git(wt, ['merge-base', '--is-ancestor', claim.base, 'HEAD']) === null) return { worktree: null, source: 'claim', reason: 'not-descended-from-base' };
    return { worktree: wt, source: 'claim', reason: 'claimed-by-session', missionId: claim.missionId };
  } catch { return { worktree: null, source: 'claim', reason: 'error' }; }
}

/** V5-04: the session's own claimed, git-verified linked worktree that contains `cwd` (its realpath), else null (main tree / unproven). */
export function isolatedWorktreeOf({ projectRoot, sessionKey, cwd, platform = process.platform }) {
  try {
    if (!cwd) return null;
    const root = real(projectRoot); const at = real(cwd);
    if (!root || !at) return null;
    for (const wt of Object.keys(read(root).claims)) {
      const fold = (p) => (platform === 'win32' ? p.toLowerCase() : p); // same case rule as declaredPathProblems
      const rel = path.relative(fold(wt), fold(at));
      if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) continue;
      return verifyWorktreeBinding({ projectRoot: root, sessionKey, worktree: wt }).worktree || null;
    }
    return null;
  } catch { return null; }
}

/** V5-04: a host whose subagents start in the main checkout names the worktree in the brief. Exactly one linked worktree of this
 *  repository named there, not claimed by another session and with no main-tree file named beside it, is the tree it writes. */
export function namedWorktreeOf({ projectRoot, sessionKey, text }) {
  try {
    const root = real(projectRoot);
    const named = String(text || '').match(/(?<![\w.@/\\-])(?:[A-Za-z]:[\\/]|\/|\.\.?[\\/])[^\s"'`,;()<>[\]]+/g);
    if (!root || !named) return null;
    const trees = listedWorktrees(root).filter((wt) => wt !== root);
    if (!trees.length) return null;
    const inside = (dir, p) => { const rel = path.relative(dir, p); return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel); };
    const found = new Set();
    for (const n of named) {
      if (n.startsWith('./')) continue; // relative to wherever the worker is
      const at = real(path.resolve(root, n.replace(/[.:!?]+$/, ''))) || path.resolve(root, n.replace(/[.:!?]+$/, ''));
      const wt = trees.find((t) => inside(t, at));
      if (wt) found.add(wt);
      else if (inside(root, at) && path.extname(at)) return null;
    }
    if (found.size !== 1) return null;
    const [wt] = found; const claim = read(root).claims[wt];
    return claim && claim.sessionKey !== sessionKey ? null : wt;
  } catch { return null; }
}

/** The session's own claimed worktrees: exactly one provable = bound; several = ambiguous; none = unbound. */
export function bindSessionWorktree({ projectRoot, sessionKey }) {
  try {
    const root = real(projectRoot);
    const mine = Object.entries(read(root).claims).filter(([, c]) => c.sessionKey === sessionKey).map(([p]) => p);
    if (!mine.length) return { worktree: null, source: 'claim', reason: 'unclaimed' };
    const verdicts = mine.map((p) => verifyWorktreeBinding({ projectRoot: root, sessionKey, worktree: p }));
    const ok = verdicts.filter((v) => v.worktree);
    if (ok.length === 1) return ok[0];
    if (ok.length > 1) return { worktree: null, source: 'claim', reason: 'claim-ambiguous' };
    return verdicts[verdicts.length - 1];
  } catch { return { worktree: null, source: 'claim', reason: 'error' }; }
}

/** Every listed linked worktree with its binding verdict for the session; unprovable ones are reported, never adopted. */
export function reportWorktrees({ projectRoot, sessionKey }) {
  const root = real(projectRoot);
  const claims = read(root).claims;
  const rows = listedWorktrees(root).map((wt) => ({ path: wt, ...verifyWorktreeBinding({ projectRoot: root, sessionKey, worktree: wt }) }));
  for (const p of Object.keys(claims)) if (!rows.some((r) => r.path === p)) rows.push({ path: p, ...verifyWorktreeBinding({ projectRoot: root, sessionKey, worktree: p }) });
  return rows;
}

/** Path argument of a `git worktree add [opts] <path> [<commit-ish>]` command, or null. */
export function worktreeAddPath(command, cwd) {
  // A shell word keeps quoted text and escaped spaces together: paths may hold spaces.
  const word = String.raw`(?:"[^"]*"|'[^']*'|\\ |[^\s;&|"'])+`;
  const m = new RegExp(String.raw`(?:^|[;&|]\s*|\s)git\s+(?:-C\s+(${word})\s+)?worktree\s+add\s+((?:${word}|[^\S\n]+)*)`).exec(String(command || ''));
  if (!m) return null;
  const unquote = (w) => w.replace(/"([^"]*)"|'([^']*)'|\\ /g, (x, d, q) => d ?? q ?? ' ');
  const withValue = new Set(['-b', '-B', '--reason']);
  const t = m[2].match(new RegExp(word, 'g')) || [];
  for (let i = 0; i < t.length; i += 1) {
    if (withValue.has(t[i])) { i += 1; continue; }
    if (t[i].startsWith('-')) continue;
    const base = m[1] ? path.resolve(cwd, unquote(m[1])) : cwd;
    return path.resolve(base, unquote(t[i]));
  }
  return null;
}

/**
 * V5-04 (122/323): the actual state of each worktree this session claimed: directory, base (input revision), current HEAD,
 * files changed since the base, and uncommitted (dirty/untracked) paths. Derived from git each call; never cached.
 */
export function worktreeSnapshot({ projectRoot, sessionKey }) {
  try {
    const root = real(projectRoot);
    return Object.entries(read(root).claims).filter(([, c]) => c.sessionKey === sessionKey).map(([wt, c]) => {
      const v = verifyWorktreeBinding({ projectRoot: root, sessionKey, worktree: wt });
      const head = v.worktree ? git(wt, ['rev-parse', 'HEAD']) : null;
      const branch = head ? git(wt, ['symbolic-ref', '--short', '-q', 'HEAD']) : null; // null = detached HEAD or unbound
      const changed = head ? (git(wt, ['diff', '--name-only', `${c.base}..HEAD`]) || '').split('\n').filter(Boolean) : [];
      // -z keeps each record's leading status column (git() trims stdout, which would eat " M"'s space) and raw paths.
      const dirty = head ? (gitRaw(wt, ['status', '--porcelain', '-z', '--untracked-files=all']) || '').split('\0').filter((l) => l.length > 3).map((l) => l.slice(3)) : [];
      return { path: wt, bound: Boolean(v.worktree), reason: v.reason, base: c.base, head, branch, changed, dirty, missionId: c.missionId ?? null };
    });
  } catch { return []; }
}

/**
 * Claims establish association, not authority to destroy a worktree. Until creation ownership can be proved,
 * cleanup reports claimed worktrees as kept and never removes them, including in dry-run mode.
 */
export function cleanupWorktrees({ projectRoot, sessionKey, dryRun = false }) {
  const root = real(projectRoot);
  const out = { removed: [], kept: [] };
  try {
    for (const s of worktreeSnapshot({ projectRoot: root, sessionKey })) {
      if (!s.bound) { out.kept.push({ path: s.path, reason: s.reason }); continue; }
      // A claim proves session association, not creation or consent to delete existing user data.
      out.kept.push({ path: s.path, reason: 'ownership-unproven' });
    }
  } catch { /* fail-open: report what was done */ }
  return out;
}

/** Claim owner per worktree path; ad-hoc inference must never adopt a worktree claimed by another session. */
export function claimOwners(projectRoot) {
  try { return Object.fromEntries(Object.entries(read(real(projectRoot)).claims).map(([p, c]) => [p, c.sessionKey])); } catch { return {}; }
}
