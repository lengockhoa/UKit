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
    const d = read(root);
    if (d.bases[sessionKey]) return d.bases[sessionKey];
    const head = git(root, ['rev-parse', 'HEAD']);
    if (!head) return null;
    d.bases[sessionKey] = head;
    write(root, d);
    return head;
  } catch { return null; }
}

/** Write the creation-time claim. Refuses (reports) when the worktree is not listed by git or no base was recorded. */
export function claimWorktree({ projectRoot, sessionKey, missionId = null, worktree }) {
  try {
    const root = real(projectRoot);
    const wt = real(worktree);
    if (!root || !wt) return { claimed: false, reason: 'worktree-missing' };
    if (!listedWorktrees(root).includes(wt)) return { claimed: false, reason: 'not-listed-by-git' };
    const d = read(root);
    const prior = d.claims[wt];
    if (prior && prior.sessionKey !== sessionKey) return { claimed: false, reason: 'foreign-session', owner: prior.sessionKey };
    const base = d.bases[sessionKey];
    if (!base) return { claimed: false, reason: 'no-session-base' };
    d.claims[wt] = { sessionKey, missionId, base, ts: Date.now() };
    write(root, d);
    return { claimed: true, worktree: wt, base };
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
  const m = /(?:^|[;&|]\s*|\s)git\s+(?:-C\s+(\S+)\s+)?worktree\s+add\s+([^;&|]*)/.exec(String(command || ''));
  if (!m) return null;
  const withValue = new Set(['-b', '-B', '--reason']);
  const t = m[2].trim().split(/\s+/).filter(Boolean);
  for (let i = 0; i < t.length; i += 1) {
    if (withValue.has(t[i])) { i += 1; continue; }
    if (t[i].startsWith('-')) continue;
    const base = m[1] ? path.resolve(cwd, m[1]) : cwd;
    return path.resolve(base, t[i].replace(/^["']|["']$/g, ''));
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
      const changed = head ? (git(wt, ['diff', '--name-only', `${c.base}..HEAD`]) || '').split('\n').filter(Boolean) : [];
      // -z keeps each record's leading status column (git() trims stdout, which would eat " M"'s space) and raw paths.
      const dirty = head ? (gitRaw(wt, ['status', '--porcelain', '-z', '--untracked-files=all']) || '').split('\0').filter((l) => l.length > 3).map((l) => l.slice(3)) : [];
      return { path: wt, bound: Boolean(v.worktree), reason: v.reason, base: c.base, head, changed, dirty, missionId: c.missionId ?? null };
    });
  } catch { return []; }
}

/**
 * V5-04 (127/327): remove only worktrees this session claimed and can still prove, and only when their outputs are
 * preserved (no uncommitted or untracked file; commits stay on the branch). Foreign, unclaimed or dirty worktrees are
 * reported and never touched. `git worktree remove` without --force, so git itself refuses anything not clean.
 */
export function cleanupWorktrees({ projectRoot, sessionKey, dryRun = false }) {
  const root = real(projectRoot);
  const out = { removed: [], kept: [] };
  try {
    for (const s of worktreeSnapshot({ projectRoot: root, sessionKey })) {
      if (!s.bound) { out.kept.push({ path: s.path, reason: s.reason }); continue; }
      if (s.dirty.length) { out.kept.push({ path: s.path, reason: 'uncommitted-changes', dirty: s.dirty }); continue; }
      // Git worktree remove also deletes ignored files, so treat them as unpreserved user data.
      const ignored = gitRaw(s.path, ['ls-files', '--others', '--ignored', '--exclude-standard', '-z']);
      if (ignored === null) { out.kept.push({ path: s.path, reason: 'git-refused' }); continue; }
      const ignoredPaths = ignored.split('\0').filter(Boolean);
      if (ignoredPaths.length) { out.kept.push({ path: s.path, reason: 'ignored-files', dirty: ignoredPaths }); continue; }
      // Detached HEAD may be the only reference to committed work; removal would make it unreachable.
      if (!git(s.path, ['symbolic-ref', '--quiet', 'HEAD'])) { out.kept.push({ path: s.path, reason: 'detached-head' }); continue; }
      if (dryRun) { out.removed.push({ path: s.path, head: s.head, dryRun: true }); continue; }
      if (git(root, ['worktree', 'remove', s.path]) === null) { out.kept.push({ path: s.path, reason: 'git-refused' }); continue; }
      const d = read(root); delete d.claims[s.path]; write(root, d);
      out.removed.push({ path: s.path, head: s.head });
    }
  } catch { /* fail-open: report what was done */ }
  return out;
}

/** Claim owner per worktree path; ad-hoc inference must never adopt a worktree claimed by another session. */
export function claimOwners(projectRoot) {
  try { return Object.fromEntries(Object.entries(read(real(projectRoot)).claims).map(([p, c]) => [p, c.sessionKey])); } catch { return {}; }
}
