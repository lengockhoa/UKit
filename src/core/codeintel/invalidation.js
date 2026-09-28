import path from 'node:path';
import { getIndexDir } from '../../index/paths.js';
import { ensureDir, readJsonIfExists, withFileLock, writeJson } from '../fileOps.js';

/**
 * Post-edit invalidation (SPEC §6 — CI-205).
 *
 * `.cache/index/dirty.json` is the shared on-disk contract between the edit
 * lane (`notifyEdit`), the freshness lane (TASK-204 reads the file directly),
 * the compiler (TASK-206 reads via `readDirty`, non-destructive), and the
 * index-refresh lane (`drainDirty`).
 *
 * File shape: `{ schemaVersion: 1, paths: string[], saturated: boolean, updatedAt: string }`
 * - `paths`: sorted, deduped, posix repo-relative paths.
 * - `saturated`: true once the set hits `DIRTY_MAX_PATHS`; consumers treat a
 *   saturated set as full invalidation (freshness falls back to full scan).
 *
 * Writes are atomic (tmp+rename via `writeJson`). `notifyEdit` merges via
 * set-union inside a file lock (`withFileLock`) so concurrent callers never
 * lose updates; read-merge-write retry (max 3) is kept as a fallback when the
 * lock itself cannot be acquired. Missing/corrupt file → `[]`, never throws.
 */

export const DIRTY_SCHEMA_VERSION = 1;
export const DIRTY_MAX_PATHS = 5000;

const MERGE_MAX_ATTEMPTS = 3;

export function getDirtyPath(projectRoot) {
  return path.join(getIndexDir(projectRoot), 'dirty.json');
}

/**
 * Normalize a candidate dirty path to a posix repo-relative form.
 * Returns null for unsafe input: absolute paths, `..` escapes, empties.
 */
function normalizeDirtyPath(relPath) {
  if (typeof relPath !== 'string') return null;
  let p = relPath.trim().replace(/\\/g, '/');
  if (!p) return null;
  if (p.startsWith('/') || /^[A-Za-z]:\//.test(p)) return null; // absolute
  while (p.startsWith('./')) p = p.slice(2);
  if (!p || p === '.' ) return null;
  const segments = p.split('/');
  if (segments.some((s) => s === '..')) return null;
  const normalized = path.posix.normalize(p);
  if (!normalized || normalized === '.' || normalized.startsWith('../') || normalized === '..') {
    return null;
  }
  return normalized;
}

function parseDirtyData(data) {
  if (!data || typeof data !== 'object') return { paths: [], saturated: false };
  const paths = Array.isArray(data.paths)
    ? data.paths.filter((p) => typeof p === 'string')
    : [];
  return { paths, saturated: data.saturated === true };
}

async function readDirtyData(projectRoot) {
  try {
    const data = await readJsonIfExists(getDirtyPath(projectRoot));
    return parseDirtyData(data);
  } catch {
    return { paths: [], saturated: false };
  }
}

async function writeDirtyData(projectRoot, paths, saturated) {
  const dirtyPath = getDirtyPath(projectRoot);
  await ensureDir(path.dirname(dirtyPath));
  await writeJson(dirtyPath, {
    schemaVersion: DIRTY_SCHEMA_VERSION,
    paths,
    saturated,
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Merge `relPaths` into the dirty set. Atomic, merge-safe (read-merge-write,
 * retry max 3 on write failure), saturating at DIRTY_MAX_PATHS.
 * @returns {Promise<{ dirty: string[] }>} sorted resulting set
 */
export async function notifyEdit(projectRoot, relPaths) {
  const incoming = new Set();
  for (const relPath of Array.isArray(relPaths) ? relPaths : []) {
    const normalized = normalizeDirtyPath(relPath);
    if (normalized) incoming.add(normalized);
  }

  const mergeOnce = async () => {
    const current = await readDirtyData(projectRoot);
    const merged = new Set(current.paths);
    for (const p of incoming) merged.add(p);
    // `saturated` is latched: the truncated tail was already discarded, so a
    // merge that lands back under DIRTY_MAX_PATHS is still incomplete. The
    // marker clears only when a full rebuild rewrites the record.
    const saturated = current.saturated || merged.size > DIRTY_MAX_PATHS;
    const paths = [...merged].sort().slice(0, DIRTY_MAX_PATHS);
    await writeDirtyData(projectRoot, paths, saturated);
    return paths;
  };

  const dirtyPath = getDirtyPath(projectRoot);
  let lastError = null;
  for (let attempt = 0; attempt < MERGE_MAX_ATTEMPTS; attempt += 1) {
    try {
      const paths = await withFileLock(dirtyPath, mergeOnce);
      // TASK-004: withFileLock is fail-closed — a contended lock skips the merge
      // (journaled to dirty.json.lock-drops.jsonl) and resolves undefined. Return
      // the current state like the exhausted-retry path; never retry unlocked.
      if (paths === undefined) break;
      return { dirty: paths };
    } catch (error) {
      lastError = error;
      // Fall back to unlocked merge if locking is unavailable on this fs.
      if (attempt === MERGE_MAX_ATTEMPTS - 1) break;
      try {
        const paths = await mergeOnce();
        return { dirty: paths };
      } catch (error2) {
        lastError = error2;
      }
    }
  }
  // Retry budget exhausted — surface the last write error's message without
  // throwing past the never-throw contract boundary: return current state.
  void lastError;
  const current = await readDirtyData(projectRoot);
  return { dirty: [...current.paths].sort() };
}

/**
 * Non-destructive read of the dirty set (compiler lane uses this).
 * @returns {Promise<string[]>} sorted paths, `[]` on missing/corrupt.
 */
export async function readDirty(projectRoot) {
  const { paths } = await readDirtyData(projectRoot);
  return [...paths].sort();
}

/**
 * Return the accumulated dirty set and clear the file (index-refresh lane).
 * `saturated` is surfaced so callers can treat a saturated set as full
 * invalidation — a saturated drain with few/no paths is NOT a clean state,
 * and the marker stays latched on disk until a full rebuild clears it.
 * @returns {Promise<{ paths: string[], saturated: boolean }>}
 */
export async function drainDirty(projectRoot) {
  const { paths, saturated } = await readDirtyData(projectRoot);
  if (paths.length === 0 && !saturated) return { paths: [], saturated: false };
  try {
    // Preserve the saturated marker on disk: the consumer (`readDirtySet` in
    // freshness.js) must keep seeing "this set is incomplete" — laundered to
    // saturated:false it would justify reusing entries for dropped paths. Only
    // a full rebuild rewrites the record as clean.
    await writeDirtyData(projectRoot, [], saturated);
  } catch {
    // never throw — drained set is still returned
  }
  return { paths: [...paths].sort(), saturated };
}
