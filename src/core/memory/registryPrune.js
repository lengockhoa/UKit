import fs from 'node:fs/promises';
import path from 'node:path';
import { withFileLock, writeJson, readJsonIfExists } from '../fileOps.js';
import { buildUserPaths } from '../userPaths.js';

/**
 * Stale-entry pruning for the user-level project registry
 * (`~/.ukit/storage/projects/registry.json`, owned by projectIdentity.js).
 *
 * An entry is stale only when EVERY root AND every git common dir provably no longer exists
 * (a project can resolve through its git common dir after the worktree that registered it is gone):
 *   - stat of the path fails with ENOENT/ENOTDIR (any other error => keep), AND
 *   - the nearest mount-level ancestor is present and populated (an unmounted
 *     external/network volume must never make its projects look deleted), AND
 *   - the entry is not the project being registered, AND
 *   - no user-level memory record is attributed to the entry's project id.
 * Mutation re-reads the registry under the same lock and uses the same atomic
 * writer as registration; decisions made outside the lock are re-validated.
 */

export const AUTO_PRUNE_MIN_ENTRIES = 500;
export const AUTO_PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const AUTO_PRUNE_BUDGET_MS = 1500;
const STAT_CONCURRENCY = 32;

/**
 * Pure: nearest mount-level ancestor whose presence is required before a missing
 * root may be called deleted. Returns null when the path has no such ancestor
 * (plain local path: the filesystem root is always there).
 * `emptyIsUnmounted` tells the caller an empty mount-point dir is not proof.
 */
export function mountAncestorOf(rootPath, platform = process.platform) {
  if (typeof rootPath !== 'string' || rootPath === '') return null;
  if (platform === 'win32') {
    const p = path.win32;
    const parsed = p.parse(p.normalize(rootPath));
    if (!parsed.root) return null;
    // Drive root (C:\) or UNC share root (\\server\share\).
    return { path: parsed.root, emptyIsUnmounted: false };
  }
  const parts = path.posix.normalize(rootPath).split('/').filter(Boolean);
  const take = (n) => ({ path: `/${parts.slice(0, n).join('/')}`, emptyIsUnmounted: true });
  if (parts[0] === 'Volumes' && parts.length >= 2) {
    return { path: `/${parts.slice(0, 2).join('/')}`, emptyIsUnmounted: false };
  }
  if (parts[0] === 'mnt' && parts.length >= 2) return take(2);
  if (parts[0] === 'media' && parts.length >= 3) return take(3);
  if (parts[0] === 'run' && parts[1] === 'media' && parts.length >= 4) return take(4);
  return null;
}

/**
 * Classify one root. `io` = { stat(p), readdir(p) } (injectable for tests).
 * @returns {Promise<'missing'|'present'|'unproven'>}
 */
export async function classifyRoot(rootPath, { platform = process.platform, io, mountCache } = {}) {
  const fsio = io ?? { stat: (p) => fs.stat(p), readdir: (p) => fs.readdir(p) };
  try {
    await fsio.stat(rootPath);
    return 'present';
  } catch (error) {
    if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') return 'unproven';
  }
  const mount = mountAncestorOf(rootPath, platform);
  if (!mount) return 'missing';
  let ok = mountCache?.get(mount.path);
  if (ok === undefined) {
    ok = false;
    try {
      await fsio.stat(mount.path);
      ok = mount.emptyIsUnmounted ? (await fsio.readdir(mount.path)).length > 0 : true;
    } catch {
      ok = false;
    }
    mountCache?.set(mount.path, ok);
  }
  return ok ? 'missing' : 'unproven';
}

function entrySignature(entry) {
  return JSON.stringify([entry?.roots, entry?.gitCommonDirs ?? []]);
}

function registryPaths(homeDir) {
  const user = buildUserPaths(homeDir === undefined ? {} : { homeDir });
  const regPath = path.join(user.storageRoot, 'projects', 'registry.json');
  return { user, regPath, stampPath: path.join(path.dirname(regPath), 'registry.prune-stamp') };
}

async function mapLimit(items, limit, fn, shouldStop) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      if (shouldStop?.()) return;
      const i = next++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

function rebuildAliasIndex(registry, removedAliases) {
  const names = new Set(removedAliases);
  for (const name of names) {
    const ids = Object.entries(registry.projects)
      .filter(([, entry]) => Array.isArray(entry?.aliases) && entry.aliases.includes(name))
      .map(([id]) => id);
    if (ids.length === 0) delete registry.aliasIndex[name];
    else registry.aliasIndex[name] = ids.length > 1 ? 'ambiguous' : ids;
  }
}

/**
 * Prune stale registry entries.
 * @param {object} o
 * @param {string} [o.homeDir]
 * @param {boolean} [o.dryRun]            decide + count only, never write
 * @param {string[]} [o.keepRoots]        roots that must never be pruned (current project)
 * @param {number} [o.budgetMs]           stop stat-ing after this long (partial result)
 * @param {string} [o.platform]
 * @param {object} [o.io]                 injectable stat/readdir
 * @returns {Promise<{status:string, total:number, checked:number, stale:number, removed:number,
 *   keptWithMemory:number, unproven:number, truncated:boolean}>}
 */
export async function pruneRegistry({
  homeDir, dryRun = false, keepRoots = [], budgetMs = Infinity, platform = process.platform, io,
} = {}) {
  const { user, regPath } = registryPaths(homeDir);
  const result = { status: 'ok', total: 0, checked: 0, stale: 0, removed: 0, keptWithMemory: 0, unproven: 0, truncated: false };

  let registry;
  try {
    registry = await readJsonIfExists(regPath);
  } catch {
    return { ...result, status: 'registry-corrupt' };
  }
  if (!registry || typeof registry.projects !== 'object' || registry.projects === null) {
    return { ...result, status: registry ? 'registry-corrupt' : 'no-registry' };
  }

  // Conservative: read the RAW user-memory document (not normalized) so even records this build
  // would skip still protect their project id. Project-scoped memory lives under the project's own
  // `.ukit/` (gone with the root) and is unreachable; the user-level store is the only data keyed by id.
  let userDoc;
  try {
    userDoc = await readJsonIfExists(user.memoryV2RecordsPath);
  } catch {
    return { ...result, status: 'user-memory-unreadable' };
  }
  const memoryIds = new Set(
    (Array.isArray(userDoc?.records) ? userDoc.records : [])
      .map((r) => r?.project_id).filter((id) => typeof id === 'string'),
  );

  const keep = new Set(keepRoots);
  const entries = Object.entries(registry.projects);
  result.total = entries.length;
  const started = Date.now();
  const mountCache = new Map();
  const staleIds = new Map(); // id -> roots signature
  const shouldStop = () => Date.now() - started > budgetMs;

  await mapLimit(entries, STAT_CONCURRENCY, async ([id, entry]) => {
    result.checked += 1;
    const roots = entry?.roots;
    if (!Array.isArray(roots) || roots.length === 0 || roots.some((r) => typeof r !== 'string')) return;
    // gitCommonDirs: absent => none; present but malformed => keep (cannot prove anything).
    const gitDirs = entry?.gitCommonDirs ?? [];
    if (!Array.isArray(gitDirs) || gitDirs.some((g) => typeof g !== 'string')) return;
    if (roots.some((r) => keep.has(r))) return;
    for (const p of [...roots, ...gitDirs]) {
      const verdict = await classifyRoot(p, { platform, io, mountCache });
      if (verdict !== 'missing') {
        if (verdict === 'unproven') result.unproven += 1;
        return; // any present/unproven root or git directory keeps the entry
      }
    }
    if (memoryIds.has(id)) { result.keptWithMemory += 1; return; }
    staleIds.set(id, entrySignature(entry));
  }, shouldStop);

  result.truncated = result.checked < entries.length && shouldStop();
  result.stale = staleIds.size;
  if (dryRun || staleIds.size === 0) return result;

  const outcome = await withFileLock(regPath, async () => {
    const fresh = await readJsonIfExists(regPath).catch(() => null);
    if (!fresh || typeof fresh.projects !== 'object' || fresh.projects === null) return 0;
    if (typeof fresh.aliasIndex !== 'object' || fresh.aliasIndex === null) fresh.aliasIndex = {};
    const removedAliases = [];
    let removed = 0;
    for (const [id, signature] of staleIds) {
      const current = fresh.projects[id];
      // Re-validate: entry must still exist unchanged (a concurrent writer may have re-bound it).
      if (!current || entrySignature(current) !== signature) continue;
      if (Array.isArray(current.aliases)) removedAliases.push(...current.aliases);
      delete fresh.projects[id];
      removed += 1;
    }
    if (removed === 0) return 0;
    rebuildAliasIndex(fresh, removedAliases);
    await writeJson(regPath, fresh);
    return removed;
  });
  if (outcome === undefined) return { ...result, status: 'lock-busy' };
  return { ...result, removed: outcome };
}

/**
 * Bounded automatic prune used during registration. Never throws; async fs only;
 * skipped below the entry threshold or when run within the last day.
 */
export async function maybeAutoPrune({ homeDir, entryCount, currentRoot, now = Date.now() } = {}) {
  try {
    if (!(entryCount >= AUTO_PRUNE_MIN_ENTRIES)) return null;
    const { stampPath } = registryPaths(homeDir);
    try {
      const st = await fs.stat(stampPath);
      if (now - st.mtimeMs < AUTO_PRUNE_INTERVAL_MS) return null;
    } catch { /* no stamp yet */ }
    // Stamp first: concurrent/failed runs do not retry within the interval.
    await fs.mkdir(path.dirname(stampPath), { recursive: true });
    await fs.writeFile(stampPath, `${new Date(now).toISOString()}\n`);
    return await pruneRegistry({
      homeDir, keepRoots: currentRoot ? [currentRoot] : [], budgetMs: AUTO_PRUNE_BUDGET_MS,
    });
  } catch {
    return null;
  }
}
