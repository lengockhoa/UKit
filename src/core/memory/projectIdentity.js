import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { readJsonIfExists, writeJson, withFileLock } from '../fileOps.js';
import { buildUserPaths } from '../userPaths.js';
import { maybeAutoPrune } from './registryPrune.js';

/**
 * Host-owned stable project identity resolver (M01-01, SPEC §5 FR-001..003).
 *
 * Identity authority is a USER-LEVEL registry at
 * `~/.ukit/storage/projects/registry.json` — user-level because uninstall
 * removes the project `.ukit/` tree. `package.json.name` is never an identity
 * authority; it only feeds the alias index (display-name collisions degrade
 * to `ambiguous`, never a guess).
 *
 * Registry shape (SPEC §7):
 *   {schemaVersion:1,
 *    projects:{<projectId>:{roots:[realpath], gitCommonDirs:[abs],
 *              aliases:[name], rootIds?:{<realpath>:<inode>},
 *              rootBirths?:{<realpath>:<birthtime ns>}, createdAt, updatedAt}},
 *    aliasIndex:{<name>:[<projectId>|'ambiguous']}}
 */

const REGISTRY_SCHEMA_VERSION = 1;

function registryPathFor(homeDir) {
  const { storageRoot } = buildUserPaths(homeDir === undefined ? {} : { homeDir });
  return path.join(storageRoot, 'projects', 'registry.json');
}

const STAMP_FILE = 'project-identity.json';

function stampPathFor(projectRoot) {
  return path.join(projectRoot, '.ukit', 'storage', STAMP_FILE);
}

/** Repo-local projectId stamp; null when absent/corrupt/foreign. */
async function readStamp(projectRoot) {
  try {
    const data = await readJsonIfExists(stampPathFor(projectRoot));
    return data && typeof data.projectId === 'string' ? data.projectId : null;
  } catch {
    return null;
  }
}

/** Best-effort stamp write (never throws; identity must not fail on a read-only repo). */
async function writeStamp(projectRoot, projectId) {
  try {
    if ((await readStamp(projectRoot)) === projectId) return;
    await writeJson(stampPathFor(projectRoot), { schemaVersion: 1, projectId });
  } catch { /* best effort */ }
}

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

/**
 * Is this root the project `entry` at a new path? Either the directory IS a recorded root (same
 * inode), which stays true after a copy was bound meanwhile, or the folder keeps a name of the
 * project and no recorded root is left on disk. The caller has already matched the repo-local stamp.
 */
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

function lacksMark(entry, realRoot, mark) {
  const recorded = entry.rootIds?.[realRoot];
  return !recorded || (recorded === mark.ino && !!mark.keptBirth && !entry.rootBirths?.[realRoot]);
}

function setMark(entry, realRoot, mark) {
  entry.rootIds = { ...entry.rootIds, [realRoot]: mark.ino };
  if (mark.keptBirth) entry.rootBirths = { ...entry.rootBirths, [realRoot]: mark.keptBirth };
}

/** Registries written before these marks existed learn them for a root already on record (writers only). */
async function rememberRootMark(regPath, projectId, realRoot, mark) {
  try {
    await withFileLock(regPath, async () => {
      const fresh = await readRegistry(regPath);
      const entry = fresh?.projects?.[projectId];
      if (!entry?.roots?.includes(realRoot) || !lacksMark(entry, realRoot, mark)) return;
      setMark(entry, realRoot, mark);
      await writeJson(regPath, fresh);
    });
  } catch { /* best effort */ }
}

function emptyRegistry() {
  return { schemaVersion: REGISTRY_SCHEMA_VERSION, projects: {}, aliasIndex: {} };
}

/**
 * Tolerant registry read. Missing → empty registry. Corrupt → null sentinel
 * (caller degrades to `unverified`; the file is NEVER overwritten on read).
 */
async function readRegistry(regPath) {
  let data;
  try {
    data = await readJsonIfExists(regPath);
  } catch {
    return null; // corrupt JSON — degrade, never throw, never rewrite
  }
  if (data === null) return emptyRegistry();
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

/**
 * Resolve the git common dir for a root: `.git` dir → itself; `.git` file
 * (`gitdir: <p>`) → `<p>/commondir` (linked worktrees share the main common
 * dir). Returns null when there is no git binding.
 */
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

function mintProjectId(realRoot) {
  const digest = crypto
    .createHash('sha256')
    .update(`${realRoot}|${crypto.randomBytes(16).toString('hex')}`)
    .digest('hex');
  return `prj_${digest.slice(0, 16)}`;
}

function indexAliases(registry, projectId, aliases) {
  for (const name of aliases) {
    const current = registry.aliasIndex[name];
    if (current === 'ambiguous') continue;
    const list = Array.isArray(current) ? current : (typeof current === 'string' && current ? [current] : []);
    if (!list.includes(projectId)) list.push(projectId);
    registry.aliasIndex[name] = list.length > 1 ? 'ambiguous' : list;
  }
}

/**
 * Resolve the stable project identity for `projectRoot`.
 *
 * Order: (1) canonical realpath in registry roots; (2) git common-dir binding
 * (linked worktree → same project); (3) alias index — multiple distinct
 * projectIds → ambiguous deny; (4) mint (default) under file lock, or
 * `unverified` when `mint:false`.
 *
 * @returns {Promise<{projectId: string|null, source: 'registry'|'git-common-dir'|'alias'|'unverified', ambiguous: boolean}>}
 */
export async function resolveProjectIdentity(projectRoot, { homeDir, mint = true } = {}) {
  const unverified = { projectId: null, source: 'unverified', ambiguous: false };
  const regPath = registryPathFor(homeDir);

  const registry = await readRegistry(regPath);
  if (registry === null) return unverified; // corrupt — never overwrite on read

  const realRoot = (await realpathOrNull(projectRoot)) ?? path.resolve(projectRoot);

  const byRoot = await findByRoot(registry, realRoot);
  if (byRoot) {
    if (mint) {
      await writeStamp(projectRoot, byRoot);
      const mark = await rootMarkOf(realRoot);
      if (mark && lacksMark(registry.projects[byRoot], realRoot, mark)) {
        await rememberRootMark(regPath, byRoot, realRoot, mark);
      }
    }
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
    if (mint) await writeStamp(projectRoot, byGit);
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
  // V5-17 moved project: the repo-local stamp names a project and this root is that project at a
  // new path (isMovedRoot), even under a name the registry has never seen (renamed folder, no
  // package name). A nearby copy leaves the original root on disk, has another inode, and is not
  // taken for it. A name that belongs to any other project still denies.
  const aliasHits = findByAlias(registry, aliases);
  const stamp = await readStamp(projectRoot);
  if (stamp && Object.hasOwn(registry.projects, stamp) && [...aliasHits].every((id) => id === stamp)
    && await isMovedRoot(registry.projects[stamp], realRoot)) {
    if (mint) {
      const mark = await rootMarkOf(realRoot);
      await withFileLock(regPath, async () => {
        const fresh = await readRegistry(regPath);
        const entry = fresh?.projects?.[stamp];
        if (!entry || entry.roots.includes(realRoot)) return;
        entry.roots.push(realRoot);
        if (mark) setMark(entry, realRoot, mark);
        if (commonDir && !entry.gitCommonDirs.includes(commonDir)) entry.gitCommonDirs.push(commonDir);
        // Later lookups read the names from the entry, so it learns the new ones nobody else holds.
        const names = aliases.filter((name) => [...findByAlias(fresh, [name])].every((id) => id === stamp));
        entry.aliases = [...new Set([...(entry.aliases ?? []), ...names])];
        indexAliases(fresh, stamp, names);
        entry.updatedAt = new Date().toISOString();
        await writeJson(regPath, fresh);
      });
      await writeStamp(projectRoot, stamp);
    }
    const known = registry.projects[stamp].aliases ?? [];
    return { projectId: stamp, source: 'registry', ambiguous: false, aliases: [...new Set([...known, ...aliases])] };
  }
  // Alias is a weak display-name signal only: any other hit for a different root denies
  // (ambiguous) rather than letting a same-named repo inherit an id. Privacy: an unrelated
  // same-named repo (no/foreign stamp) fails closed.
  if (aliasHits.size > 0) return { projectId: null, source: 'alias', ambiguous: true };

  if (!mint) return unverified;

  // Mint under the registry file lock; re-check inside the critical section so
  // a concurrent minter cannot produce two ids for the same root.
  const mark = await rootMarkOf(realRoot);
  const minted = await withFileLock(regPath, async () => {
    const fresh = await readRegistry(regPath);
    if (fresh === null) return null; // became corrupt between read and lock
    const existing = (await findByRoot(fresh, realRoot))
      ?? (await findByGitCommonDir(fresh, commonDir));
    if (existing) return { projectId: existing, entryCount: 0 };

    const now = new Date().toISOString();
    const projectId = mintProjectId(realRoot);
    fresh.projects[projectId] = {
      roots: [realRoot],
      gitCommonDirs: commonDir ? [commonDir] : [],
      aliases,
      createdAt: now,
      updatedAt: now,
    };
    if (mark) setMark(fresh.projects[projectId], realRoot, mark);
    indexAliases(fresh, projectId, aliases);
    await writeJson(regPath, fresh);
    return { projectId, entryCount: Object.keys(fresh.projects).length };
  });

  if (minted === undefined || minted === null) return unverified;
  if (typeof minted === 'object') {
    // Amortised stale-entry cleanup (never awaited by the caller's deadline path beyond its
    // own bounded budget; failure-proof). Runs after the lock is released.
    await writeStamp(projectRoot, minted.projectId);
    await maybeAutoPrune({ homeDir, entryCount: minted.entryCount, currentRoot: realRoot });
    return { projectId: minted.projectId, source: 'registry', ambiguous: false, aliases };
  }
  return { projectId: minted, source: 'registry', ambiguous: false, aliases };
}

/**
 * lookupRegisteredProjectId(legacyId, { homeDir } = {}) → string | 'ambiguous' | null
 * Read-only registry lookup for migration alias-collision checks (M04-01):
 * a legacy project id that IS a registered projectId resolves to itself;
 * an alias resolves to its bound projectId; 'ambiguous' when the alias is
 * contested; null when unknown. Never mints, never writes.
 */
export async function lookupRegisteredProjectId(legacyId, { homeDir } = {}) {
  if (typeof legacyId !== 'string' || !legacyId) return null;
  const registry = await readRegistry(registryPathFor(homeDir));
  if (registry === null) return null; // corrupt registry → unknown, never guess
  const own = (obj, key) => obj != null && Object.prototype.hasOwnProperty.call(obj, key);
  if (own(registry.projects, legacyId) && registry.projects[legacyId]) return legacyId;
  const aliasEntry = own(registry.aliasIndex, legacyId) ? registry.aliasIndex[legacyId] : undefined;
  if (aliasEntry === 'ambiguous') return 'ambiguous';
  if (Array.isArray(aliasEntry) && aliasEntry.length === 1) return aliasEntry[0];
  if (Array.isArray(aliasEntry) && aliasEntry.length > 1) return 'ambiguous';
  if (typeof aliasEntry === 'string' && aliasEntry) return aliasEntry;
  return null;
}
