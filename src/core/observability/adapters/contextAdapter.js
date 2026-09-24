// contextAdapter.js (TASK-010, SPEC §5 DF-FR07/DF-FR08) — read-only
// adapter over context-item provenance (retrieval lane / output history).
// It records which items were selected, injected, and later referenced —
// kind and opaque ref only, never item content.
//
//   adaptContextItems(items, options?) → records[]
//
// Each item becomes one `context.item.injected` fact. Provenance fields
// stay distinct: `selected` (chosen by the lane), `injected` (entered the
// episode), `referenced` (observed in the output). An injected-but-
// unreferenced item is marked `usage_signal: 'potentially_unused'` with an
// `evaluator_caveat` — a heuristic signal for the evaluator, never a
// `wasted` verdict: the host may have consumed the item without leaving a
// visible reference.

import {
  isPlainObject,
  asString,
  asIsoTime,
  createAdapterContext,
  emitRecord,
} from './common.js';

const UNUSED_CAVEAT =
  'injected-not-referenced is a heuristic signal only; the host may have ' +
  'consumed the item without a visible reference — requires evaluator confirmation';

export function adaptContextItems(items, options = {}) {
  if (!Array.isArray(items)) return [];
  const ctx = createAdapterContext({ writerId: 'adapter-context', ...options });
  const records = [];

  for (const item of items) {
    if (!isPlainObject(item)) continue;
    const injected = item.injected === true;
    const referenced = item.referenced === true;
    const potentiallyUnused = injected && !referenced;
    const record = emitRecord(ctx, {
      semantic_name: 'context.item.injected',
      wall_time_utc: asIsoTime(item.ts) ?? asIsoTime(item.injectedAt),
      payload: {
        kind: asString(item.kind) ?? asString(item.type),
        item_ref: asString(item.ref) ?? asString(item.id),
        selected: item.selected === true || injected,
        injected,
        referenced,
        usage_signal: potentiallyUnused ? 'potentially_unused' : referenced ? 'referenced' : null,
        evaluator_caveat: potentiallyUnused ? UNUSED_CAVEAT : null,
      },
    });
    if (record) records.push(record);
  }

  return records;
}
