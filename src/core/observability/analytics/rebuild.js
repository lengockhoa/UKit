/**
 * rebuild.js (TASK-008, SPEC §5 DF-FR05/DF-FR09, §8) — derived index rebuild.
 *
 *   rebuildIndex(root): { summaries, coverage, ok }
 *
 * Streams every retained record through readSegments (TASK-006), groups by
 * trace_id, and re-derives each TraceSummary from facts alone. Rebuild is
 * recovery, not mutation: it writes nothing and is byte-deterministic over
 * the same retained segments — read order is sealed-seq then active, and
 * summaries are emitted sorted by trace_id.
 *
 * Coverage is the honest denominator: records read, untraced records,
 * traces summarized, plus the reader's own gap counters (corrupt lines,
 * partial tail bytes, quarantined/expired segments, degraded entries).
 * A future schema_version never reaches this layer — the reader rejects it
 * as a corrupt line and the gap shows up in coverage, never in a summary.
 */

import { readSegments } from '../segments/readSegments.js';
import { summarizeTrace } from './summary.js';

export async function rebuildIndex(root, opts = {}) {
  const byTrace = new Map();
  let recordsRead = 0;
  let untraced = 0;

  const stream = readSegments(root, opts);
  for await (const record of stream) {
    recordsRead += 1;
    const traceId = typeof record.trace_id === 'string' && record.trace_id.length > 0
      ? record.trace_id
      : null;
    if (traceId === null) {
      untraced += 1;
      continue;
    }
    const list = byTrace.get(traceId);
    if (list) list.push(record);
    else byTrace.set(traceId, [record]);
  }

  const summaries = [...byTrace.keys()]
    .sort()
    .map((traceId) => summarizeTrace(byTrace.get(traceId)));

  return {
    summaries,
    coverage: {
      records_read: recordsRead,
      untraced_records: untraced,
      traces: summaries.length,
      ...stream.coverage,
    },
    ok: stream.ok,
  };
}
