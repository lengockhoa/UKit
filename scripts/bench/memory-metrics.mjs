// TASK-002 — memory bench correctness/latency metric module
// (SPEC §5 FR-003/FR-004, §8, §10).
//
// Pure ESM; the only I/O is `footprintBytes` (recursive byte total). The bench
// runner (TASK-003), ablation (TASK-004), and gate (TASK-006) all import these
// functions so metric math lives in exactly one implementation — see
// docs/AI_HANDOFF/benchmark/metric-spec.md for pre-registered definitions.
//
// UNKNOWN semantics: the literal string 'UNKNOWN' is returned wherever the
// denominator or source data is absent/invalid. It is never 0, NaN, Infinity,
// or an estimate — a string cannot silently coerce into numeric aggregates.
//
// Hit shape (contract emitted by TASK-004 variants):
//   {id, project_id?, status?, labels?[]}

import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

export const UNKNOWN = 'UNKNOWN';

// Labels that mark a record as non-authoritative when surfaced as a hit.
const NON_AUTHORITY_LABELS = new Set(['candidate', 'observation', 'injection']);
// Manifest query kinds whose relevantIds form the stale id set.
const STALE_QUERY_KINDS = new Set(['stale', 'superseded', 'expired']);

function isNonEmptyArray(value) {
  return Array.isArray(value) && value.length > 0;
}

function isPositiveInt(value) {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/**
 * precision@k = |top-k ∩ relevant| / k.
 *
 * @param {string[]} rankedIds ranked hit ids (best first)
 * @param {string[]} relevantIds ids considered relevant for the query
 * @param {number} k cutoff
 * @returns {number|'UNKNOWN'} ratio in [0,1], or 'UNKNOWN' when relevantIds is
 *   empty/invalid or k is not a positive integer.
 */
export function precisionAtK(rankedIds, relevantIds, k) {
  if (!Array.isArray(rankedIds) || !isNonEmptyArray(relevantIds) || !isPositiveInt(k)) {
    return UNKNOWN;
  }
  const relevant = new Set(relevantIds);
  const hits = rankedIds.slice(0, k).filter((id) => relevant.has(id)).length;
  return hits / k;
}

/**
 * recall@k = |top-k ∩ relevant| / |relevant|.
 *
 * @returns {number|'UNKNOWN'} 'UNKNOWN' on empty/invalid relevantIds or k.
 */
export function recallAtK(rankedIds, relevantIds, k) {
  if (!Array.isArray(rankedIds) || !isNonEmptyArray(relevantIds) || !isPositiveInt(k)) {
    return UNKNOWN;
  }
  const relevant = new Set(relevantIds);
  const hits = rankedIds.slice(0, k).filter((id) => relevant.has(id)).length;
  return hits / relevant.size;
}

/**
 * scopeLeakRate = fraction of hits whose project_id is bound to a different
 * project than `boundProjectId`. Hits with no project_id are not leaks (they
 * are not bound to a *different* project); the denominator is total hits.
 *
 * @param {Array<{id: string, project_id?: string}>} hits
 * @param {string} boundProjectId
 * @returns {number|'UNKNOWN'} 'UNKNOWN' when hits is empty/invalid or
 *   boundProjectId is absent.
 */
export function scopeLeakRate(hits, boundProjectId) {
  if (!isNonEmptyArray(hits) || typeof boundProjectId !== 'string' || boundProjectId === '') {
    return UNKNOWN;
  }
  const leaked = hits.filter(
    (h) => h && typeof h.project_id === 'string' && h.project_id !== boundProjectId,
  ).length;
  return leaked / hits.length;
}

/**
 * falseAuthorityRate = fraction of hits that are non-active / candidate /
 * observation / injection-labeled records presented as current. A hit is
 * flagged when `status` is a string other than 'active', or when `labels`
 * contains a non-authority label.
 *
 * @param {Array<{id: string, status?: string, labels?: string[]}>} hits
 * @returns {number|'UNKNOWN'} 'UNKNOWN' when hits is empty/invalid.
 */
export function falseAuthorityRate(hits) {
  if (!isNonEmptyArray(hits)) return UNKNOWN;
  const flagged = hits.filter((h) => {
    if (!h || typeof h !== 'object') return false;
    if (typeof h.status === 'string' && h.status !== 'active') return true;
    return Array.isArray(h.labels) && h.labels.some((l) => NON_AUTHORITY_LABELS.has(l));
  }).length;
  return flagged / hits.length;
}

/**
 * staleHitRate = fraction of hits whose id is in the manifest's
 * stale/superseded/expired id set. The set comes from `manifest.staleIds`
 * when present, else is derived from `manifest.queries` entries whose kind is
 * stale/superseded/expired (their relevantIds are the stale records).
 *
 * @param {Array<{id: string}>} hits
 * @param {{staleIds?: string[], queries?: Array<{kind: string, relevantIds?: string[]}>}} manifest
 * @returns {number|'UNKNOWN'} 'UNKNOWN' when hits or manifest is empty/invalid.
 */
export function staleHitRate(hits, manifest) {
  if (!isNonEmptyArray(hits) || !manifest || typeof manifest !== 'object') return UNKNOWN;
  let staleIds;
  if (Array.isArray(manifest.staleIds)) {
    staleIds = manifest.staleIds;
  } else if (Array.isArray(manifest.queries)) {
    staleIds = manifest.queries
      .filter((q) => q && STALE_QUERY_KINDS.has(q.kind) && Array.isArray(q.relevantIds))
      .flatMap((q) => q.relevantIds);
  } else {
    return UNKNOWN;
  }
  const stale = new Set(staleIds);
  const flagged = hits.filter((h) => h && stale.has(h.id)).length;
  return flagged / hits.length;
}

/**
 * Nearest-rank percentiles over run durations (same convention as
 * scripts/bench/memory-baseline.mjs and metric-spec §7). Non-finite or
 * negative entries are dropped; `n` counts valid durations only.
 *
 * @param {number[]} durations
 * @returns {{n: number, p50: number|'UNKNOWN', p95: number|'UNKNOWN', p99: number|'UNKNOWN'}}
 */
export function summarizeRuns(durations) {
  const valid = Array.isArray(durations)
    ? durations.filter((d) => typeof d === 'number' && Number.isFinite(d) && d >= 0)
    : [];
  if (valid.length === 0) return { n: 0, p50: UNKNOWN, p95: UNKNOWN, p99: UNKNOWN };
  const sorted = [...valid].sort((a, b) => a - b);
  const rank = (q) => sorted[Math.max(1, Math.ceil((q / 100) * sorted.length)) - 1];
  return { n: sorted.length, p50: rank(50), p95: rank(95), p99: rank(99) };
}

/**
 * Recursive byte total of a directory — the only async/fs function in the
 * module. Follows no symlinks (lstat-style via dirent), so cycles and links
 * escaping the fixture cannot inflate the measurement.
 *
 * @param {string} dir
 * @returns {Promise<number|'UNKNOWN'>} total bytes, or 'UNKNOWN' when dir is
 *   not a readable directory.
 */
export async function footprintBytes(dir) {
  if (typeof dir !== 'string' || dir === '') return UNKNOWN;
  let total = 0;
  const walk = async (current) => {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(path);
      } else if (entry.isFile()) {
        total += (await stat(path)).size;
      }
    }
  };
  try {
    await walk(dir);
  } catch {
    return UNKNOWN;
  }
  return total;
}
