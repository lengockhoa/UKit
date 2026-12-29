import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { bindSessionWorktree, claimOwners } from './mission/worktree-binding.mjs';

export const DEFAULT_SAFE_PATCH_CONFIG = {
  enabled: true,
  strictSharedRisk: true,
  advisoryOnly: false,
  largeFileLineThreshold: 800,
  largeFileByteThreshold: 200_000,
  backupEnabled: true,
  backupRetentionDays: 30,
  deltaMaxChangedLines: 120,
  deltaMaxHunks: 3,
  deltaMaxDiffCells: 2_000_000,
};

// When advisoryOnly is true (via config or env UKIT_SAFE_PATCH_ADVISORY=1),
// safe-patch hooks downgrade exit 2 (block) to exit 0 + WARNING. This keeps
// Claude/Codex from stalling mid-task on stale/ambiguous spec or delta-budget
// trips without losing the diagnostic message.
export function isSafePatchAdvisoryOnly(config = DEFAULT_SAFE_PATCH_CONFIG) {
  if (process.env.UKIT_SAFE_PATCH_ADVISORY === '1') return true;
  return Boolean(config?.advisoryOnly);
}

const SHARED_RISK_PATTERNS = [
  /^\.claude\/hooks\//,
  /^\.claude\/ukit\//,
  /^\.codex\//,
  /^template_project\/\.claude\/hooks\//,
  /^template_project\/\.claude\/ukit\//,
  /^src\/index\//,
  /^src\/core\/(runInstallPipeline|applyPlan|buildPlan|diffPlan|metadata|migrateLegacy|uninstall|runtimeConfig|runtimePaths)\.js$/,
  /^src\/core\/(output|token|compact)\//,
  /^manifests\/platform\.full\.yaml$/,
  // Intentional for UKit development: template edits become installed runtime behavior after `ukit install`,
  // so templates stay in the strict shared-risk lane rather than being treated as ordinary docs/assets.
  /^template_project\//,
  /^scripts\//,
  /(^|\/)(AGENTS|CLAUDE)\.md$/,
];

export function parseJsonInput(raw, fallback = {}) {
  try {
    return JSON.parse(String(raw || '').trim() || '{}');
  } catch {
    return fallback;
  }
}

export async function readRuntimeSafePatchConfig(projectRoot) {
  const configPath = path.join(projectRoot, '.ukit', 'storage', 'config.json');
  try {
    const raw = await fs.readFile(configPath, 'utf8');
    const config = JSON.parse(raw.replace(/^\uFEFF/, ''));
    return { ...DEFAULT_SAFE_PATCH_CONFIG, ...(config.safePatch && typeof config.safePatch === 'object' ? config.safePatch : {}) };
  } catch {
    return { ...DEFAULT_SAFE_PATCH_CONFIG };
  }
}

export function normalizeRelativePath(value) {
  return String(value || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

export function resolveProjectFile(projectRoot, filePath) {
  const root = path.resolve(projectRoot || process.cwd());
  const raw = String(filePath || '').trim();
  if (!raw) return null;
  const absolute = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(root, raw);
  const relative = path.relative(root, absolute);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`Path escapes project root: ${filePath}`);
  }
  return {
    absolute,
    relative: normalizeRelativePath(relative),
  };
}

function osTempRoots() {
  const roots = ['/tmp', '/private/tmp', os.tmpdir(), process.env.TMPDIR].filter(Boolean);
  for (const r of [...roots]) { try { roots.push(fsSync.realpathSync(r)); } catch { /* absent root */ } }
  return [...new Set(roots.map((r) => path.resolve(r)))].filter((r) => r !== path.parse(r).root);
}

/** True when an absolute target lies strictly inside an OS temp dir (scratch files; never project scope). */
export function isOsTempPath(filePath, projectRoot) {
  const raw = String(filePath || '').trim();
  if (!raw || !path.isAbsolute(raw)) return false;
  const candidates = [path.resolve(raw), realpathNearest(path.resolve(raw))].filter(Boolean);
  // A project that itself lives inside a temp root (sandboxes) gets no exemption for that root.
  const home = projectRoot ? [path.resolve(projectRoot), realpathNearest(path.resolve(projectRoot))].filter(Boolean) : [];
  const insideRoot = (c, root) => { const rel = path.relative(root, c); return rel && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel); };
  return candidates.some((c) => osTempRoots().filter((root) => !home.some((h) => insideRoot(h, root) || h === root)).some((root) => {
    const rel = path.relative(root, c);
    return rel && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
  }));
}

function realpathNearest(absolute) {
  // Real path of the deepest existing ancestor + the not-yet-existing tail, so a Write
  // that creates a new file is judged by where it would actually land (symlinks resolved).
  let probe = absolute;
  const tail = [];
  for (;;) {
    try {
      return path.join(fsSync.realpathSync(probe), ...tail.reverse());
    } catch {
      const parent = path.dirname(probe);
      if (parent === probe) return null;
      tail.push(path.basename(probe));
      probe = parent;
    }
  }
}

// Directory whose `.git` is a real git directory, found from `dir` upwards: that is a primary checkout.
// The edit hooks run in one nearly always, and this answers them from the file system instead of from
// four git processes. Null = not provable here (linked worktree, submodule, GIT_* override): ask git.
export function primaryCheckout(dir) {
  if (process.env.GIT_DIR || process.env.GIT_WORK_TREE || process.env.GIT_COMMON_DIR) return null;
  try {
    for (let at = fsSync.realpathSync(dir); ; at = path.dirname(at)) {
      const st = fsSync.lstatSync(path.join(at, '.git'), { throwIfNoEntry: false });
      if (st) return st.isDirectory() && fsSync.existsSync(path.join(at, '.git', 'HEAD')) ? at : null;
      if (path.dirname(at) === at) return null;
    }
  } catch {
    return null;
  }
}

function listedLinkedWorktrees(projectRoot) {
  // `git worktree list` run from the project root only names worktrees of THIS repository.
  const primary = primaryCheckout(projectRoot);
  let rootReal = null;
  try { rootReal = fsSync.realpathSync(projectRoot); } catch { return []; }
  // Git keeps one admin directory per linked worktree here; without the folder there is none to list.
  // A project in a subdirectory still asks: git lists the primary checkout itself there.
  if (primary && primary === rootReal && !fsSync.existsSync(path.join(primary, '.git', 'worktrees'))) return [];
  try {
    const r = spawnSync('git', ['worktree', 'list', '--porcelain'], {
      cwd: projectRoot, encoding: 'utf8', timeout: 800, stdio: ['ignore', 'pipe', 'ignore'],
    });
    if (r.error || r.status !== 0) return [];
    const projectReal = fsSync.realpathSync(projectRoot);
    return String(r.stdout).split('\n')
      .filter((line) => line.startsWith('worktree '))
      .map((line) => { try { return fsSync.realpathSync(line.slice('worktree '.length)); } catch { return null; } })
      .filter((dir) => dir && dir !== projectReal);
  } catch {
    return [];
  }
}

export function readBoundWorktree(projectRoot, cwd, sessionKey) {
  return readWorktreeBinding(projectRoot, cwd, sessionKey).worktree;
}

function missionStartMs(root) {
  // Mission ids are `M-<base36 Date.now()><4 hex>` (mission/store.mjs ensureMission).
  try {
    const id = JSON.parse(fsSync.readFileSync(path.join(root, '.ukit/storage/mission/active.json'), 'utf8'))?.activeMissionId;
    const m = /^M-([0-9a-z]+)[0-9a-f]{4}$/.exec(String(id || ''));
    const ms = m ? parseInt(m[1], 36) : NaN;
    return Number.isFinite(ms) && ms > 0 ? ms : null;
  } catch {
    return null;
  }
}

function worktreeCreatedMs(worktree) {
  // Birth time of git's admin dir (<common>/worktrees/<name>), named by the worktree's `.git` file.
  try {
    const gitFile = fsSync.readFileSync(path.join(worktree, '.git'), 'utf8');
    const gitdir = /^gitdir:[ \t]*(.+?)\s*$/m.exec(gitFile)?.[1];
    if (!gitdir) return null;
    const birth = fsSync.statSync(path.resolve(worktree, gitdir)).birthtimeMs;
    return birth > 0 ? birth : null;
  } catch {
    return null;
  }
}

/**
 * Ad-hoc worktree ownership from evidence only (no allocation intent): the worktree is listed by
 * git for THIS repo (same common dir), was created at/after the active mission began, and is the
 * only such worktree. Zero, several, or unprovable creation time stay unbound with a reason, so a
 * foreign or pre-existing worktree never satisfies the current task.
 */
export function inferAdhocWorktree(projectRoot, sessionKey = null) {
  try {
    const root = fsSync.realpathSync(projectRoot);
    const start = missionStartMs(root);
    if (start === null) return { worktree: null, source: 'adhoc', reason: 'adhoc-no-mission' };
    const candidates = [];
    const owners = claimOwners(root);
    for (const wt of listedLinkedWorktrees(root)) {
      if (owners[wt]) continue; // claimed worktrees bind only through their claim (own session), never by inference
      const created = worktreeCreatedMs(wt);
      if (created === null) return { worktree: null, source: 'adhoc', reason: 'adhoc-creation-unprovable' };
      if (created >= start) candidates.push(wt);
    }
    if (candidates.length === 1) return { worktree: candidates[0], source: 'adhoc', reason: 'adhoc-created-during-mission' };
    return { worktree: null, source: 'adhoc', reason: candidates.length ? 'adhoc-ambiguous' : 'adhoc-none-created-during-mission' };
  } catch {
    return { worktree: null, source: 'adhoc', reason: 'adhoc-error' };
  }
}

/**
 * Lightweight self-binding: the session itself runs inside a linked worktree of THIS repository
 * (cwd's git-common-dir differs from its git-dir, and its toplevel is listed by git for the
 * project root) while a mission is active. Binds to that worktree's own root; main-checkout
 * sessions, foreign repos, no mission and any git error stay unbound (fail-open).
 */
export function inferSessionWorktree(projectRoot, cwd = process.cwd()) {
  try {
    const root = fsSync.realpathSync(projectRoot);
    if (missionStartMs(root) === null) return null;
    if (primaryCheckout(cwd)) return null; // git-dir and git-common-dir are the same directory
    const git = (args) => {
      const r = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 800, stdio: ['ignore', 'pipe', 'ignore'] });
      return r.error || r.status !== 0 ? null : String(r.stdout).trim();
    };
    const common = git(['rev-parse', '--git-common-dir']);
    const gitDir = git(['rev-parse', '--git-dir']);
    const top = git(['rev-parse', '--show-toplevel']);
    if (!common || !gitDir || !top) return null;
    if (fsSync.realpathSync(path.resolve(cwd, common)) === fsSync.realpathSync(path.resolve(cwd, gitDir))) return null;
    const topReal = fsSync.realpathSync(top);
    return listedLinkedWorktrees(root).includes(topReal) ? topReal : null;
  } catch {
    return null;
  }
}

// Session cwd: the hook payload's own `cwd` (Claude Code and the omp bridge forward it; the omp
// bridge runs hook children with cwd = project root, so process.cwd() is NOT the session cwd there).
// Absent/invalid -> process.cwd() (Codex is CLI-only, process cwd is the session cwd).
function sessionCwd(cwd) {
  return typeof cwd === 'string' && path.isAbsolute(cwd) ? cwd : process.cwd();
}

function bindSessionWorktreeSync(root, rawKey) {
  const sessionKey = String(rawKey || '').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80);
  return sessionKey ? bindSessionWorktree({ projectRoot: root, sessionKey }) : null;
}

function inferUnboundWorktree(root, cwd, sessionKey) {
  // V5-15 (A25): a claim written at creation by this session, with provable provenance, wins over inference.
  if (sessionKey) {
    const claimed = bindSessionWorktreeSync(root, sessionKey);
    if (claimed?.worktree) return claimed;
  }
  const own = inferSessionWorktree(root, sessionCwd(cwd));
  return own ? { worktree: own, source: 'session', reason: 'session-in-linked-worktree' } : inferAdhocWorktree(root, sessionKey);
}

export function readWorktreeBinding(projectRoot, cwd, sessionKey) {
  // Primary binding: the task allocation intent written by allocateTaskWorktree
  // (.ukit/storage/runs/worktree-allocations/<cycle>-<TASK>.json, relativePath under the root).
  // Exactly one allocation = a bound task; several = unbound (ambiguous, never guessed).
  // With no handoff run or no allocation intents at all, ad-hoc worktrees may bind via inferAdhocWorktree.
  try {
    const root = fsSync.realpathSync(projectRoot);
    const dir = path.join(root, '.ukit/storage/runs/worktree-allocations');
    let cursor = null;
    try { cursor = fsSync.readFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'utf8'); } catch { /* no handoff run */ }
    let intents = [];
    try { intents = fsSync.readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { /* none */ }
    if (!cursor || !intents.length) return inferUnboundWorktree(root, cwd, sessionKey);
    // Intents are never deleted (recovery debt), so only the live run's cycle counts: a finished or
    // blocked run, or an intent left from an older cycle, must not keep binding later work.
    const phase = /^Phase:[ \t]*(\S+)/m.exec(cursor)?.[1];
    const cycles = [...cursor.matchAll(/^Cycle:[ \t]*(\d+)(?:[ \t]+#.*)?[ \t]*$/gm)];
    if (!phase || /^(done|blocked)$/i.test(phase) || cycles.length !== 1) return { worktree: null, source: 'allocation', reason: 'run-not-live' };
    const files = intents.filter((f) => f.startsWith(`${cycles[0][1]}-`));
    if (files.length !== 1) return { worktree: null, source: 'allocation', reason: files.length ? 'allocation-ambiguous' : 'no-allocation-for-cycle' };
    const rel = JSON.parse(fsSync.readFileSync(path.join(dir, files[0]), 'utf8'))?.relativePath;
    if (typeof rel !== 'string' || !rel) return { worktree: null, source: 'allocation', reason: 'allocation-invalid' };
    return { worktree: fsSync.realpathSync(path.resolve(root, rel)), source: 'allocation', reason: 'allocation-intent' };
  } catch {
    return { worktree: null, source: 'allocation', reason: 'allocation-error' };
  }
}

/**
 * Edit/Write target resolver for the Safe Patch hooks. CLAUDE_PROJECT_DIR stays pinned to the
 * primary checkout, so a file in a linked worktree is lexically "outside" it. The strict
 * resolveProjectFile contract is tried first and is unchanged; only when it rejects does the
 * target get a second chance, and only if its REAL path (symlinks resolved) lies inside a
 * worktree that git lists for this same repository and not inside that worktree's `.git`.
 * With `allowedWorktree` (a task bound to one checkout) only that worktree qualifies.
 * Anything else rethrows the original "Path escapes project root" error.
 * `relative` is worktree-relative (risk classification); `key` is the project-root-relative
 * identity used for backup manifests so primary and worktree copies of one path never collide.
 */
export function resolveEditTarget(projectRoot, filePath, { allowedWorktree = null } = {}) {
  try {
    const resolved = resolveProjectFile(projectRoot, filePath);
    return resolved && { ...resolved, key: resolved.relative };
  } catch (error) {
    const root = path.resolve(projectRoot || process.cwd());
    const absolute = path.resolve(String(filePath).trim());
    const real = path.isAbsolute(String(filePath).trim()) ? realpathNearest(absolute) : null;
    if (real) {
      for (const worktree of listedLinkedWorktrees(root)) {
        const inside = path.relative(worktree, real);
        if (!inside || inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) continue;
        if (inside.split(path.sep)[0] === '.git') break;
        // V5-15: inside a listed linked worktree other than the bound one → tag it so callers deny;
        // paths outside every worktree keep the plain escape error (advisory).
        if (allowedWorktree && worktree !== allowedWorktree) { error.siblingWorktree = worktree; break; }
        return {
          absolute: real,
          relative: normalizeRelativePath(inside),
          key: normalizeRelativePath(path.relative(root, real)),
          worktreeRoot: worktree,
        };
      }
    }
    if (isOsTempPath(filePath, root)) error.osTemp = true;
    throw error;
  }
}

export async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export function classifySafePatchRisk(relativePath, profile = null, config = DEFAULT_SAFE_PATCH_CONFIG) {
  const normalized = normalizeRelativePath(relativePath);
  const labels = [];
  if (SHARED_RISK_PATTERNS.some((pattern) => pattern.test(normalized))) {
    labels.push('shared-risk');
  }
  if (profile?.size > Number(config.largeFileByteThreshold || DEFAULT_SAFE_PATCH_CONFIG.largeFileByteThreshold)) {
    labels.push('large-file');
  }
  if (profile?.text) {
    const lines = profile.text.split(/\r\n|\n|\r/).length;
    if (lines > Number(config.largeFileLineThreshold || DEFAULT_SAFE_PATCH_CONFIG.largeFileLineThreshold)) {
      labels.push('large-file');
    }
  }
  if (profile?.hasBom) labels.push('bom-sensitive');
  if (profile?.newline === 'CRLF' || profile?.newline === 'CR' || profile?.newline === 'mixed') labels.push('newline-sensitive');
  if (profile?.text && /[^\x00-\x7f]/.test(profile.text)) labels.push('multilingual-text');
  if (profile?.shebangHasBom) labels.push('shebang-bom');
  if (profile?.binaryLike || profile?.utf8Valid === false) labels.push('non-text');

  return {
    labels: [...new Set(labels)],
    strict: labels.includes('shared-risk') || labels.includes('large-file') || labels.includes('shebang-bom'),
  };
}

export function countOccurrences(text, needle) {
  const haystack = String(text ?? '');
  const query = String(needle ?? '');
  if (!query) return { count: 0, indexes: [] };
  const indexes = [];
  let start = 0;
  while (start <= haystack.length) {
    const index = haystack.indexOf(query, start);
    if (index === -1) break;
    indexes.push(index);
    start = index + 1;
  }
  return { count: indexes.length, indexes };
}

export function lineNumberForIndex(text, index) {
  return String(text ?? '').slice(0, Math.max(0, index)).split(/\r\n|\n|\r/).length;
}

export function buildLineWindow(text, line, contextLines = 3) {
  const lines = String(text ?? '').split(/\r\n|\n|\r/);
  const startLine = Math.max(1, Number(line || 1) - contextLines);
  const endLine = Math.min(lines.length, Number(line || 1) + contextLines);
  return {
    startLine,
    endLine,
    text: lines.slice(startLine - 1, endLine).join('\n'),
  };
}

export function summarizeSnippet(value, max = 240) {
  const compact = String(value || '').replace(/\s+/g, ' ').trim();
  return compact.length > max ? `${compact.slice(0, max - 3)}...` : compact;
}
