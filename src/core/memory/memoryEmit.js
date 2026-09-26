// memoryEmit.js (TASK-007, SPEC §5 DF2-FR08) — the single telemetry seam for
// memory/retrieval call sites. Every record here is metadata-only: counts,
// kind buckets, opaque sha256 refs, durations. Record text, query text,
// paths and ids never enter a payload — the allowlist is the backstop, this
// module is the discipline.
//
// Contract: O(1) hot path and never-throw. resolveStage(config) !== 'off'
// short-circuits BEFORE any hashing/payload work so an off stage costs one
// property walk; emit() itself already never throws and the wrapper swallows
// anyway (a telemetry fault can never break the write/read path).

import crypto from 'node:crypto';

import { getRecorder } from '../observability/emit/lifecycle.js';
import { resolveStage } from '../observability/emit/config.js';

const REFS_MAX = 32;

function sha256(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

function kindBuckets(records) {
  const kinds = {};
  for (const record of records) {
    const kind = typeof record?.type === 'string' ? record.type : 'unknown';
    kinds[kind] = (kinds[kind] ?? 0) + 1;
  }
  return kinds;
}

function safeEmit(recorder, record) {
  try {
    recorder.emit(record);
  } catch {
    // Never-throw: a recorder fault must not break the memory path.
  }
}

/**
 * emitMemoryWrite({projectRoot, config, op, subject, recordCount, tombstoneCount})
 * One `memory.write` record per persisted doc write. `subject` is the
 * record(s) this write materially changed (or a raw id string) — hashed into
 * opaque refs; `recordCount`/`tombstoneCount` describe the persisted doc.
 */
export function emitMemoryWrite({
  projectRoot,
  config,
  op,
  subject,
  recordCount,
  tombstoneCount,
} = {}) {
  if (resolveStage(config) === 'off') return;
  const recorder = getRecorder({ projectRoot, config });
  const list = (Array.isArray(subject) ? subject : subject == null ? [] : [subject])
    .slice(0, REFS_MAX);
  const refs = [];
  for (const entry of list) {
    const id = typeof entry === 'string' ? entry : entry?.id;
    if (typeof id === 'string' && id.length > 0) refs.push(sha256(id));
  }
  safeEmit(recorder, {
    semantic_name: 'memory.write',
    payload: {
      op: typeof op === 'string' ? op : 'write',
      record_count: Number.isInteger(recordCount) ? recordCount : 0,
      changed_count: refs.length,
      kinds: kindBuckets(list.filter((e) => e != null && typeof e === 'object')),
      record_refs: refs,
      tombstone_count: Number.isInteger(tombstoneCount) ? tombstoneCount : 0,
    },
  });
}

/**
 * emitRetrievalQuery({projectRoot, config, lane, scope, indexed,
 *   candidateCount, returnedCount, durationMs, freshness})
 * One `retrieval.query` record per search() call — lanes 'v2'|'legacy',
 * never the query text.
 */
export function emitRetrievalQuery({
  projectRoot,
  config,
  lane,
  scope,
  indexed,
  candidateCount,
  returnedCount,
  durationMs,
  freshness,
} = {}) {
  if (resolveStage(config) === 'off') return;
  const recorder = getRecorder({ projectRoot, config });
  const buckets = freshness && typeof freshness === 'object' ? freshness : {};
  safeEmit(recorder, {
    semantic_name: 'retrieval.query',
    payload: {
      lane: lane === 'legacy' ? 'legacy' : 'v2',
      scope: typeof scope === 'string' ? scope : 'all',
      indexed: indexed === true,
      candidate_count: Number.isInteger(candidateCount) ? candidateCount : 0,
      returned_count: Number.isInteger(returnedCount) ? returnedCount : 0,
      duration_ms: Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0,
      freshness: buckets,
    },
  });
}

/**
 * emitMemoryRetrieved({projectRoot, config, hits}) — one `memory.retrieved`
 * record per returned hit: kind + opaque ref only.
 */
export function emitMemoryRetrieved({ projectRoot, config, hits } = {}) {
  if (!Array.isArray(hits) || hits.length === 0) return;
  if (resolveStage(config) === 'off') return;
  const recorder = getRecorder({ projectRoot, config });
  for (const hit of hits) {
    const id = hit?.id;
    if (typeof id !== 'string' || id.length === 0) continue;
    safeEmit(recorder, {
      semantic_name: 'memory.retrieved',
      payload: {
        kind: typeof hit.type === 'string' ? hit.type
          : typeof hit.source === 'string' ? hit.source
            : 'unknown',
        record_ref: sha256(id),
      },
    });
  }
}
