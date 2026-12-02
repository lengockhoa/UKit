/**
 * summary.js (TASK-008, SPEC §5 DF-FR09 / §8) — deterministic trace analyzer.
 *
 *   summarizeTrace(records): TraceSummary
 *
 * Pure function over the retained facts of ONE trace. No IO, no clock, no
 * randomness — the same records always produce a byte-identical summary.
 *
 * TraceSummary shape (SPEC §8):
 *   { trace_id, spans[], durations{}, critical_path_ms, retries, drops,
 *     cache{}, resource{}, verification{completed,failed,failed_refs[]},
 *     telemetry_complete, coverage{}, metric_version }
 *
 * Rules that make this a flight recorder and not a dashboard:
 *   - critical_path_ms is CAUSAL: a span contributes its own measured
 *     duration_ms; children contribute the max single-branch path and the
 *     wall-clock extent they span. Parallel branches are never summed.
 *   - Percentiles are reported only when the sample can support them
 *     (min n = ceil(1/(1-p/100)): p50→2, p95→20, p99→100). Below the
 *     minimum the value is null — never a fabricated number.
 *   - Missing host data stays unknown: resource totals are null when no
 *     numeric value was reported; cache.hit_rate is null when no cache
 *     records exist; telemetry_complete=false on any drop/gap/UNKNOWN.
 */

export const METRIC_VERSION = 'df-m1';

const STARTED = new Set(['execution.started', 'tool.started', 'model.started']);
const ENDED_STATUS = Object.freeze({
  'execution.completed': 'completed',
  'execution.failed': 'failed',
  'execution.blocked': 'blocked',
  'tool.completed': 'completed',
  'tool.failed': 'failed',
  'model.completed': 'completed',
  'model.failed': 'failed',
});

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function familyOf(semanticName) {
  const dot = String(semanticName).indexOf('.');
  return dot > 0 ? String(semanticName).slice(0, dot) : 'unknown';
}

/** Deterministic record order: causal clock first, then writer identity. */
function compareRecords(a, b) {
  const an = typeof a.monotonic_ns === 'number' ? a.monotonic_ns : Infinity;
  const bn = typeof b.monotonic_ns === 'number' ? b.monotonic_ns : Infinity;
  if (an !== bn) return an - bn;
  const boot = String(a.boot_id).localeCompare(String(b.boot_id));
  if (boot !== 0) return boot;
  const writer = String(a.writer_id).localeCompare(String(b.writer_id));
  if (writer !== 0) return writer;
  if (a.sequence !== b.sequence) return a.sequence - b.sequence;
  return String(a.record_id).localeCompare(String(b.record_id));
}

function compareSpans(a, b) {
  const an = typeof a.start_ns === 'number' ? a.start_ns : Infinity;
  const bn = typeof b.start_ns === 'number' ? b.start_ns : Infinity;
  if (an !== bn) return an - bn;
  return a.span_id.localeCompare(b.span_id);
}

/**
 * Nearest-rank percentile with a minimum sample size. Below the minimum the
 * percentile does not exist statistically — return null, never invent one.
 */
export function percentileOf(sorted, p) {
  const minN = Math.ceil(1 / (1 - p / 100));
  if (!Array.isArray(sorted) || sorted.length < minN) return null;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

function durationStats(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  return {
    count: sorted.length,
    min: sorted.length ? sorted[0] : null,
    max: sorted.length ? sorted[sorted.length - 1] : null,
    p50: percentileOf(sorted, 50),
    p95: percentileOf(sorted, 95),
    p99: percentileOf(sorted, 99),
  };
}

export function summarizeTrace(records) {
  const input = Array.isArray(records) ? records.filter(isPlainObject) : [];
  const ordered = input.slice().sort(compareRecords);

  const traceIds = new Set();
  const spansById = new Map();
  const durationsByFamily = { execution: [], tool: [], model: [] };
  const allDurations = [];

  const drops = { events: 0, dropped_count: 0, by_reason: {}, redacted: 0, recovered: 0 };
  const cache = { observed: false, hits: 0, misses: 0, hit_rate: null };
  const resource = { total_value: null, numeric_count: 0, unknown_count: 0, sources: {} };
  const retries = { model_attempts: 0, retries: 0, failed_spans: 0 };
  const verification = { completed: 0, failed: 0, failed_refs: [] };
  const coverage = {
    records: ordered.length,
    records_with_trace: 0,
    spans: 0,
    open_spans: 0,
    orphan_spans: 0,
    duplicate_ends: 0,
    trace_ids: 0,
  };

  let explicitIncomplete = false;

  const spanFor = (spanId) => {
    let span = spansById.get(spanId);
    if (!span) {
      span = {
        span_id: spanId,
        parent_span_id: null,
        family: 'unknown',
        operation: null,
        status: 'open',
        attempt_index: null,
        start_ns: null,
        end_ns: null,
        duration_ms: null,
        start_record_id: null,
        end_record_id: null,
      };
      spansById.set(spanId, span);
    }
    return span;
  };

  for (const record of ordered) {
    if (typeof record.trace_id === 'string' && record.trace_id.length > 0) {
      traceIds.add(record.trace_id);
      coverage.records_with_trace += 1;
    }
    const payload = isPlainObject(record.payload) ? record.payload : {};
    const name = record.semantic_name;

    if (payload.telemetry_complete === false) explicitIncomplete = true;

    // Typed resource usage (DF-FR08): reported on completed/failed records
    // only — counting started records would double-count the same attempt.
    if (ENDED_STATUS[name] && isPlainObject(payload.resource)) {
      const source = typeof payload.resource.source === 'string' ? payload.resource.source : 'UNKNOWN';
      resource.sources[source] = (resource.sources[source] || 0) + 1;
      if (typeof payload.resource.value === 'number' && Number.isFinite(payload.resource.value)) {
        resource.numeric_count += 1;
        resource.total_value = (resource.total_value || 0) + payload.resource.value;
      } else {
        resource.unknown_count += 1;
      }
    }

    // Verification gate outcomes (event-level, not span pairs): outcome
    // verdict + the record's own id for downstream evidence citation.
    if (name === 'verification.completed') {
      verification.completed += 1;
      if (payload.outcome === 'failed') {
        verification.failed += 1;
        if (typeof record.record_id === 'string' && record.record_id.length > 0) {
          verification.failed_refs.push(record.record_id);
        }
      }
    }

    if (name === 'cache.hit') cache.hits += 1;
    if (name === 'cache.miss') cache.misses += 1;
    if (name === 'telemetry.dropped') {
      drops.events += 1;
      const count = Number.isFinite(payload.dropped_count) && payload.dropped_count >= 0 ? payload.dropped_count : 1;
      drops.dropped_count += count;
      const reason = typeof payload.reason_code === 'string' ? payload.reason_code : 'UNSPECIFIED';
      drops.by_reason[reason] = (drops.by_reason[reason] || 0) + count;
    }
    if (name === 'telemetry.redacted') drops.redacted += 1;
    if (name === 'telemetry.recovered') drops.recovered += 1;

    if (typeof record.span_id !== 'string' || record.span_id.length === 0) continue;

    if (STARTED.has(name)) {
      const span = spanFor(record.span_id);
      span.family = familyOf(name);
      if (typeof record.parent_span_id === 'string') span.parent_span_id = record.parent_span_id;
      if (typeof record.monotonic_ns === 'number') span.start_ns = record.monotonic_ns;
      if (typeof payload.operation === 'string') span.operation = payload.operation;
      else if (typeof payload.tool === 'string') span.operation = payload.tool;
      if (Number.isInteger(payload.attempt_index)) span.attempt_index = payload.attempt_index;
      span.start_record_id = record.record_id;
      if (span.family === 'model') retries.model_attempts += 1;
    } else if (ENDED_STATUS[name]) {
      const span = spanFor(record.span_id);
      if (span.family === 'unknown') span.family = familyOf(name);
      if (span.parent_span_id === null && typeof record.parent_span_id === 'string') {
        span.parent_span_id = record.parent_span_id;
      }
      if (span.status !== 'open') coverage.duplicate_ends += 1;
      else {
        span.status = ENDED_STATUS[name];
        if (typeof record.monotonic_ns === 'number') span.end_ns = record.monotonic_ns;
        if (typeof payload.duration_ms === 'number' && Number.isFinite(payload.duration_ms)) {
          span.duration_ms = payload.duration_ms;
        }
        if (span.attempt_index === null && Number.isInteger(payload.attempt_index)) {
          span.attempt_index = payload.attempt_index;
          if (span.family === 'model') retries.model_attempts += 1;
        }
        span.end_record_id = record.record_id;
        if (span.status === 'failed') retries.failed_spans += 1;
        if (span.duration_ms !== null) {
          allDurations.push(span.duration_ms);
          if (durationsByFamily[span.family]) durationsByFamily[span.family].push(span.duration_ms);
        }
      }
    }
  }

  const spans = [...spansById.values()].sort(compareSpans);
  coverage.spans = spans.length;
  coverage.trace_ids = traceIds.size;

  // Causality tree: a parent link that points nowhere is a typed gap.
  const children = new Map();
  const roots = [];
  for (const span of spans) {
    if (span.status === 'open') coverage.open_spans += 1;
    if (typeof span.attempt_index === 'number' && span.attempt_index > 1) {
      retries.retries += 1;
    }
    if (span.parent_span_id && span.parent_span_id !== span.span_id && spansById.has(span.parent_span_id)) {
      const list = children.get(span.parent_span_id) || [];
      list.push(span);
      children.set(span.parent_span_id, list);
    } else {
      if (span.parent_span_id) coverage.orphan_spans += 1;
      roots.push(span);
    }
  }

  /**
   * Causal critical path (DF-FR09): a node's path weight is the max of
   *   - its own measured duration_ms (explicit only — never derived),
   *   - the longest single child branch (parallel children → max, not sum),
   *   - the wall-clock extent its children span (sequential children
   *     accumulate through their measured intervals, gaps included).
   * A span with no measured duration and no measured children contributes
   * nothing — unknown stays unknown.
   */
  function criticalPath(span) {
    const kids = children.get(span.span_id) || [];
    let best = typeof span.duration_ms === 'number' ? span.duration_ms : null;
    let minStart = Infinity;
    let maxEnd = -Infinity;
    for (const kid of kids) {
      const kidPath = criticalPath(kid);
      if (kidPath !== null && (best === null || kidPath > best)) best = kidPath;
      if (typeof kid.start_ns === 'number' && typeof kid.end_ns === 'number') {
        if (kid.start_ns < minStart) minStart = kid.start_ns;
        if (kid.end_ns > maxEnd) maxEnd = kid.end_ns;
      }
    }
    if (maxEnd >= minStart) {
      const extent = (maxEnd - minStart) / 1e6;
      if (best === null || extent > best) best = extent;
    }
    return best;
  }

  let critical_path_ms = null;
  for (const root of roots) {
    const path = criticalPath(root);
    if (path !== null && (critical_path_ms === null || path > critical_path_ms)) {
      critical_path_ms = path;
    }
  }

  const lookups = cache.hits + cache.misses;
  cache.observed = lookups > 0;
  cache.hit_rate = lookups > 0 ? cache.hits / lookups : null;

  const telemetry_complete =
    !explicitIncomplete &&
    drops.events === 0 &&
    resource.unknown_count === 0 &&
    coverage.open_spans === 0 &&
    coverage.orphan_spans === 0;

  return {
    trace_id: traceIds.size ? [...traceIds].sort()[0] : null,
    spans,
    durations: {
      overall: durationStats(allDurations),
      execution: durationStats(durationsByFamily.execution),
      tool: durationStats(durationsByFamily.tool),
      model: durationStats(durationsByFamily.model),
    },
    critical_path_ms,
    retries,
    drops,
    cache,
    verification,
    resource,
    telemetry_complete,
    coverage,
    metric_version: METRIC_VERSION,
  };
}
