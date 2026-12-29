// Memory eligibility policy — shipped mirror of src/core/memory/policy.js
// (M01-04). Self-contained: no src/ imports, no UKit runtime deps, so
// route-task/reinject hooks enforce the identical policy version.
// READ-ONLY by contract: resolveProjectIdentityMirror NEVER mints and NEVER
// writes the registry — minting stays host-side in src/core/memory/
// projectIdentity.js.
//
// Parity is enforced by tests/consistency/memoryPolicyParity.test.js — keep
// POLICY_VERSION and every verdict identical to src/core/memory/policy.js.

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const POLICY_VERSION = 'w1-2';

const REPO_BOUND_SCOPES = Object.freeze(['repo', 'project', 'task', 'session']);
const UNVERIFIED_PROVENANCE = Object.freeze([
  'learning-observation',
  'learning-candidate',
  'delta-overlay',
]);
// Trust tiers that must never surface as a current authoritative fact
// (TASK-005 / FR-010): candidates and observations are unreviewed input —
// returning them as eligible is a false-authority breach. 'verified' and
// 'legacy-unverified' (migrated records) remain admissible.
const NON_AUTHORITY_TRUST_TIERS = Object.freeze(['candidate', 'observation']);
const REQUESTED_SCOPES = Object.freeze(['repo', 'user', 'session', 'task', 'all']);

function deny(reason) {
  return { ok: false, reason };
}

// hostContext = {projectId: string|null, ambiguous?: boolean, sessionId?, taskId?, branch?}
// requestedScope ∈ 'repo'|'user'|'session'|'task'|'all' (default 'all').
// → {scope, projectId, includeUser, denied}
export function resolveEffectiveScope(hostContext = {}, requestedScope = 'all') {
  const scope = REQUESTED_SCOPES.includes(requestedScope) ? requestedScope : 'all';
  const projectId = typeof hostContext.projectId === 'string' ? hostContext.projectId : null;
  const ambiguous = hostContext.ambiguous === true;

  if (scope === 'user') {
    return { scope, projectId: null, includeUser: true, denied: false };
  }

  if (scope === 'all') {
    // 'all' keeps projectId but does not opt into user records
    // (user-repo-precedence: user records need explicit opt-in).
    return { scope, projectId, includeUser: false, denied: false };
  }

  // repo / task / session require a non-null, non-ambiguous project binding.
  if (projectId == null || ambiguous) {
    return { scope, projectId, includeUser: false, denied: true };
  }
  return { scope, projectId, includeUser: false, denied: false };
}

// record per src/core/memory/records.js
//   (scope, status, project_id, valid_until, provenance, type).
// context = {projectId, projectAliases?: string[], includeUser, now?}
// policy  = {legacyNullProjectId: 'deny'|'compat'} — default 'deny'.
// → {ok: boolean, reason: string}
export function eligible(record, context = {}, policy = {}) {
  const now = typeof context.now === 'number' ? context.now : Date.now();
  const legacyNull = policy.legacyNullProjectId === 'compat' ? 'compat' : 'deny';

  if (record == null || typeof record !== 'object') {
    return deny('status');
  }
  if (record.status !== 'active') {
    return deny('status');
  }
  if (record.valid_until != null && record.valid_until <= now) {
    return deny('expired');
  }
  if (UNVERIFIED_PROVENANCE.includes(record.provenance)) {
    return deny('unverified-provenance');
  }
  if (NON_AUTHORITY_TRUST_TIERS.includes(record.trust_tier)) {
    return deny('non-authority-trust-tier');
  }
  // Records written before candidates got trust_tier 'candidate' sit as
  // active/verified with meta.legacyStatus 'pending' — still unreviewed.
  if (record.meta?.legacyStatus === 'pending') {
    return deny('pending-approval');
  }

  if (record.scope === 'user') {
    if (context.includeUser !== true) {
      return deny('user-scope-not-included');
    }
    return { ok: true, reason: 'ok' };
  }

  if (REPO_BOUND_SCOPES.includes(record.scope)) {
    if (context.projectId == null) {
      return deny('no-project-binding');
    }
    if (record.project_id != null && record.project_id !== context.projectId
        && !(Array.isArray(context.projectAliases)
          && context.projectAliases.includes(record.project_id))) {
      return deny('project-mismatch');
    }
    if (record.project_id == null && legacyNull !== 'compat') {
      return deny('null-project-id');
    }
  }

  // V5-17: a task-scope record bound to one task (meta.taskId) is never served
  // to a caller that names a different task. Unbound records and callers that
  // name no task keep the previous behaviour.
  if (record.scope === 'task' && typeof context.taskId === 'string' && context.taskId
      && typeof record.meta?.taskId === 'string' && record.meta.taskId !== context.taskId) {
    return deny('task-mismatch');
  }

  return { ok: true, reason: 'ok' };
}

// ---- Read-only project identity mirror (SPEC §5 FR-001..003) ----
// Same resolution order as src/core/memory/projectIdentity.js minus minting:
// (1) canonical realpath in registry roots; (2) git common-dir binding;
// (3) alias index — multiple hits → ambiguous deny; otherwise unverified.

function registryPathFor(homeDir) {
  const home = typeof homeDir === 'string' && homeDir ? homeDir : os.homedir();
  return path.join(home, '.ukit', 'storage', 'projects', 'registry.json');
}

async function readJsonIfExists(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

// Tolerant registry read. Missing → empty registry. Corrupt → null sentinel
// (caller degrades to `unverified`; the file is NEVER overwritten on read).
async function readRegistry(regPath) {
  let data;
  try {
    data = await readJsonIfExists(regPath);
  } catch {
    return null; // corrupt JSON — degrade, never throw, never rewrite
  }
  if (data === null) return { schemaVersion: 1, projects: {}, aliasIndex: {} };
  if (typeof data !== 'object' || typeof data.projects !== 'object' || data.projects === null) {
    return null;
  }
  if (typeof data.aliasIndex !== 'object' || data.aliasIndex === null) {
    data.aliasIndex = {};
  }
  return data;
}

async function realpathOrNull(target) {
  try {
    return await fs.realpath(target);
  } catch {
    return null;
  }
}

// `.git` dir → itself; `.git` file (`gitdir: <p>`) → `<p>/commondir` (linked
// worktrees share the main common dir). Null when there is no git binding.
async function resolveGitCommonDir(projectRoot) {
  const gitPath = path.join(projectRoot, '.git');
  let stat;
  try {
    stat = await fs.stat(gitPath);
  } catch {
    return null;
  }

  if (stat.isDirectory()) {
    return await realpathOrNull(gitPath);
  }
  if (!stat.isFile()) return null;

  let content;
  try {
    content = await fs.readFile(gitPath, 'utf8');
  } catch {
    return null;
  }
  const match = content.match(/^gitdir:\s*(.+)$/m);
  if (!match) return null;
  const gitDir = path.resolve(projectRoot, match[1].trim());

  let commonDirRel;
  try {
    commonDirRel = (await fs.readFile(path.join(gitDir, 'commondir'), 'utf8')).trim();
  } catch {
    commonDirRel = '';
  }
  const commonDir = commonDirRel ? path.resolve(gitDir, commonDirRel) : gitDir;
  return await realpathOrNull(commonDir);
}

async function aliasesFor(projectRoot, realRoot) {
  const names = new Set();
  const base = path.basename(realRoot ?? projectRoot);
  if (base) names.add(base);
  const pkg = await readJsonIfExists(path.join(projectRoot, 'package.json')).catch(() => null);
  if (typeof pkg?.name === 'string' && pkg.name.trim() !== '') {
    names.add(pkg.name.trim());
  }
  return [...names];
}

async function findByRoot(registry, realRoot) {
  for (const [projectId, entry] of Object.entries(registry.projects)) {
    if (Array.isArray(entry?.roots) && entry.roots.includes(realRoot) && !(await isReplacedRoot(entry, realRoot))) {
      return projectId;
    }
  }
  return null;
}

async function findByGitCommonDir(registry, commonDir) {
  if (!commonDir) return null;
  for (const [projectId, entry] of Object.entries(registry.projects)) {
    // A new repository made where this project used to be has the same `.git` path.
    if (Array.isArray(entry?.gitCommonDirs) && entry.gitCommonDirs.includes(commonDir)
      && !(await isReplacedRoot(entry, path.dirname(commonDir)))) {
      return projectId;
    }
  }
  return null;
}

function findByAlias(registry, aliases) {
  const hits = new Set();
  for (const name of aliases) {
    const entry = registry.aliasIndex?.[name];
    if (entry === 'ambiguous') {
      hits.add('ambiguous');
      continue;
    }
    if (Array.isArray(entry)) {
      for (const id of entry) hits.add(id);
    } else if (typeof entry === 'string' && entry) {
      hits.add(entry);
    }
  }
  return hits;
}

async function readStamp(projectRoot) {
  try {
    const data = JSON.parse(await fs.readFile(path.join(projectRoot, '.ukit', 'storage', 'project-identity.json'), 'utf8'));
    return typeof data?.projectId === 'string' ? data.projectId : null;
  } catch {
    return null;
  }
}

// The next three are mirrors of the resolver's rules in src/core/memory/projectIdentity.js.
/**
 * What tells one directory from another. A rename keeps both values. A copy made beside the original
 * gets its own inode, but Linux may give a deleted directory's inode to a later one; the creation
 * time then still differs. null when the directory cannot be read.
 */
async function rootMarkOf(root) {
  try {
    const { ino, birthtimeNs, ctimeNs } = await fs.stat(root, { bigint: true });
    if (ino <= 0n) return null;
    const birth = birthtimeNs > 0n ? String(birthtimeNs) : null;
    // Without a creation time Node may report the change time, which a rename moves: never record that.
    return { ino: String(ino), birth, keptBirth: birthtimeNs === ctimeNs ? null : birth };
  } catch {
    return null;
  }
}

/** Has this directory the inode recorded for `root`, and the same creation time where one is on record? */
function isRecordedAs(entry, root, mark) {
  const born = entry.rootBirths?.[root];
  return entry.rootIds?.[root] === mark.ino && (!born || !mark.birth || born === mark.birth);
}

/**
 * Is another directory now at a recorded root? Only on proof: the recorded one is at another root
 * on record. A project cloned again or restored at its own path has no such proof and keeps its id.
 */
async function isReplacedRoot(entry, root) {
  const recorded = entry?.rootIds?.[root];
  if (!recorded) return false;
  const own = await rootMarkOf(root);
  if (!own || isRecordedAs(entry, root, own)) return false;
  for (const other of entry.roots ?? []) {
    if (other === root || entry.rootIds[other] !== recorded) continue;
    const mark = await rootMarkOf(other);
    if (mark && isRecordedAs(entry, other, mark)) return true;
  }
  return false;
}

async function isMovedRoot(entry, realRoot) {
  const roots = Array.isArray(entry?.roots) ? entry.roots : [];
  if (roots.length === 0) return false;
  // "Every recorded root is gone" (deleted, or on a drive that is not mounted) proves nothing about a
  // folder under a new name: a copy of the project looks the same. It needs the directory itself.
  const named = (entry.aliases ?? []).includes(path.basename(realRoot));
  if (named && !(await Promise.all(roots.map(realpathOrNull))).some(Boolean)) return true;
  const own = await rootMarkOf(realRoot);
  return own !== null && Object.keys(entry.rootIds ?? {}).some((root) => isRecordedAs(entry, root, own));
}

/**
 * Read-only mirror of resolveProjectIdentity (mint:false path only).
 * Corrupt/missing registry → {projectId:null, source:'unverified'}.
 * NEVER mints, NEVER writes.
 *
 * @returns {Promise<{projectId: string|null, source: 'registry'|'git-common-dir'|'alias'|'unverified', ambiguous: boolean}>}
 */
export async function resolveProjectIdentityMirror(projectRoot, { homeDir } = {}) {
  const unverified = { projectId: null, source: 'unverified', ambiguous: false };
  const regPath = registryPathFor(homeDir);

  const registry = await readRegistry(regPath);
  if (registry === null) return unverified; // corrupt — never overwrite on read

  const realRoot = (await realpathOrNull(projectRoot)) ?? path.resolve(projectRoot);
  const byRoot = await findByRoot(registry, realRoot);
  if (byRoot) {
    return {
      projectId: byRoot,
      source: 'registry',
      ambiguous: false,
      aliases: Array.isArray(registry.projects[byRoot]?.aliases)
        ? registry.projects[byRoot].aliases.filter((a) => typeof a === 'string')
        : [],
    };
  }

  const commonDir = await resolveGitCommonDir(projectRoot);
  const byGit = await findByGitCommonDir(registry, commonDir);
  if (byGit) {
    return {
      projectId: byGit,
      source: 'git-common-dir',
      ambiguous: false,
      aliases: Array.isArray(registry.projects[byGit]?.aliases)
        ? registry.projects[byGit].aliases.filter((a) => typeof a === 'string')
        : [],
    };
  }

  const aliases = await aliasesFor(projectRoot, realRoot);
  // Moved project: the repo-local stamp names a project and this root is that project at a new
  // path, even under a name the registry has never seen. A name of any other project still denies.
  const aliasHits = findByAlias(registry, aliases);
  const stamp = await readStamp(projectRoot);
  if (stamp && Object.hasOwn(registry.projects, stamp) && [...aliasHits].every((id) => id === stamp)
    && await isMovedRoot(registry.projects[stamp], realRoot)) {
    const known = registry.projects[stamp].aliases ?? [];
    return { projectId: stamp, source: 'registry', ambiguous: false, aliases: [...new Set([...known, ...aliases])] };
  }
  // Alias is a weak display-name signal only: any other hit for a different root
  // denies (ambiguous) rather than letting a same-named repo inherit an id.
  if (aliasHits.size > 0) return { projectId: null, source: 'alias', ambiguous: true };

  return unverified;
}
