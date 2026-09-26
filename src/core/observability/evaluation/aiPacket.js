/**
 * aiPacket.js (TASK-013, SPEC §5 DF-FR12, §8) — compact offline evaluator
 * packet.
 *
 *   buildEvaluatorPacket(summaries, extras?): SafePacket
 *
 * Builds the bounded, sanitized packet an offline AI evaluator consumes.
 * The packet carries ONLY the evaluator's reading sequence — summary →
 * anomalies → representative evidence refs — derived from TraceSummaries,
 * plus (when `extras` is given) the derived `anomalies` and
 * `opportunities` sections from the analytics lane (TASK-014, DF2-FR14).
 * It never contains raw records, prompts, tee output, or payload content.
 *
 * Contract:
 *   - Hard cap: serialized packet never exceeds PACKET_MAX_BYTES (16KB).
 *     Overflow sheds whole traces first, then `opportunities`, then
 *     `anomalies` — each section omission is marked in `omitted_sections`.
 *   - Sanitized: every string passes redactString (redaction rules +
 *     secret scanner + length cap); unknown fields are dropped, not
 *     carried through.
 *   - Deterministic: no clock, no randomness; traces are sorted by
 *     trace_id so input order cannot change the output.
 *   - Evaluator opinion is a separate provenance layer (DF-FR02): this
 *     packet is INPUT to an evaluator, never a decision itself.
 */

import { scanText } from '../../sensitiveValueScanner.js';
import { redactString } from '../privacy/redaction.js';

export const PACKET_MAX_BYTES = 16 * 1024;
export const PACKET_VERSION = 'df-eval-packet-1';

const MAX_STRING_CHARS = 1024;
const MAX_SPANS_PER_TRACE = 16;
const MAX_EVIDENCE_REFS_PER_TRACE = 24;
const MAX_DEPTH = 8;
const MAX_OBJECT_KEYS = 64;
const MAX_ARRAY_ITEMS = 128;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * Recursive sanitizer: strings go through the shared redaction pipeline,
 * containers are bounded, unknown types collapse to null.
 */
function sanitizeValue(value, depth) {
  if (value === null) return null;
  const t = typeof value;
  if (t === 'boolean') return value;
  if (t === 'number') return Number.isFinite(value) ? value : null;
  if (t === 'string') {
    return redactString(value, { scanner: scanText, maxChars: MAX_STRING_CHARS });
  }
  if (depth >= MAX_DEPTH) return null;
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY_ITEMS).map((item) => sanitizeValue(item, depth + 1));
  }
  if (isPlainObject(value)) {
    const out = {};
    for (const key of Object.keys(value).slice(0, MAX_OBJECT_KEYS)) {
      out[key] = sanitizeValue(value[key], depth + 1);
    }
    return out;
  }
  return null;
}

/** Typed anomaly list — codes + counts only, mirroring digest.js rules. */
function anomaliesOf(summary) {
  const out = [];
  const drops = isPlainObject(summary.drops) ? summary.drops : {};
  const retries = isPlainObject(summary.retries) ? summary.retries : {};
  const resource = isPlainObject(summary.resource) ? summary.resource : {};
  const coverage = isPlainObject(summary.coverage) ? summary.coverage : {};

  if (summary.telemetry_complete === false) out.push({ code: 'telemetry_incomplete' });
  if (num(drops.dropped_count) > 0) {
    out.push({
      code: 'dropped_records',
      count: drops.dropped_count,
      reasons: Object.keys(isPlainObject(drops.by_reason) ? drops.by_reason : {}).sort(),
    });
  }
  if (num(drops.redacted) > 0) out.push({ code: 'redacted_records', count: drops.redacted });
  if (num(retries.retries) > 0) {
    out.push({ code: 'retries', count: retries.retries, model_attempts: num(retries.model_attempts) });
  }
  if (num(retries.failed_spans) > 0) out.push({ code: 'failed_spans', count: retries.failed_spans });
  if (num(resource.unknown_count) > 0) {
    out.push({ code: 'host_blind_resource', count: resource.unknown_count });
  }
  if (num(coverage.open_spans) > 0) out.push({ code: 'open_spans', count: coverage.open_spans });
  if (num(coverage.orphan_spans) > 0) {
    out.push({ code: 'orphan_spans', count: coverage.orphan_spans });
  }
  if (num(coverage.duplicate_ends) > 0) {
    out.push({ code: 'duplicate_ends', count: coverage.duplicate_ends });
  }
  return out;
}

/**
 * Representative evidence: record IDs of anomalous spans (failed/blocked/
 * retried) first, then the root span's end record — refs only, never
 * record content.
 */
function evidenceRefsOf(summary) {
  const spans = Array.isArray(summary.spans) ? summary.spans : [];
  const refs = [];
  for (const span of spans) {
    if (!isPlainObject(span)) continue;
    const anomalous =
      span.status === 'failed' ||
      span.status === 'blocked' ||
      (typeof span.attempt_index === 'number' && span.attempt_index > 1);
    if (anomalous && typeof span.end_record_id === 'string') refs.push(span.end_record_id);
  }
  const root = spans.find((s) => isPlainObject(s) && s.parent_span_id === null);
  if (root && typeof root.end_record_id === 'string') refs.push(root.end_record_id);
  return [...new Set(refs)].slice(0, MAX_EVIDENCE_REFS_PER_TRACE);
}

function spanDigestOf(span) {
  if (!isPlainObject(span)) return null;
  return {
    span_id: typeof span.span_id === 'string' ? span.span_id : null,
    family: typeof span.family === 'string' ? span.family : 'unknown',
    operation: typeof span.operation === 'string' ? span.operation : null,
    status: typeof span.status === 'string' ? span.status : 'open',
    duration_ms: num(span.duration_ms),
    attempt_index: Number.isInteger(span.attempt_index) ? span.attempt_index : null,
  };
}

function traceEntryOf(summary) {
  const s = isPlainObject(summary) ? summary : {};
  const spans = Array.isArray(s.spans) ? s.spans : [];
  const durations = isPlainObject(s.durations) ? s.durations : {};
  const retries = isPlainObject(s.retries) ? s.retries : {};
  const drops = isPlainObject(s.drops) ? s.drops : {};
  const cache = isPlainObject(s.cache) ? s.cache : {};
  const resource = isPlainObject(s.resource) ? s.resource : {};
  const coverage = isPlainObject(s.coverage) ? s.coverage : {};

  return {
    trace_id: typeof s.trace_id === 'string' ? s.trace_id : null,
    metric_version: typeof s.metric_version === 'string' ? s.metric_version : null,
    telemetry_complete: s.telemetry_complete === true,
    critical_path_ms: num(s.critical_path_ms),
    durations: {
      overall: sanitizeValue(durations.overall, 1),
      model: sanitizeValue(durations.model, 1),
      tool: sanitizeValue(durations.tool, 1),
    },
    retries: {
      retries: num(retries.retries),
      model_attempts: num(retries.model_attempts),
      failed_spans: num(retries.failed_spans),
    },
    drops: { events: num(drops.events), dropped_count: num(drops.dropped_count) },
    cache: { hit_rate: num(cache.hit_rate), hits: num(cache.hits), misses: num(cache.misses) },
    resource: {
      total_value: num(resource.total_value),
      numeric_count: num(resource.numeric_count),
      unknown_count: num(resource.unknown_count),
    },
    coverage: { records: num(coverage.records), spans: num(coverage.spans) },
    anomalies: anomaliesOf(s),
    spans: spans.slice(0, MAX_SPANS_PER_TRACE).map(spanDigestOf).filter(Boolean),
    evidence_refs: evidenceRefsOf(s),
  };
}

function buildPacket(traces, totalCount, truncated, omitted, sections = null, omittedSections = []) {
  const packet = {
    packet_version: PACKET_VERSION,
    generated_by: 'buildEvaluatorPacket',
    metric_versions: [...new Set(traces.map((t) => t.metric_version).filter(Boolean))].sort(),
    trace_count: totalCount,
    truncated,
    omitted_traces: omitted,
    limits: {
      max_bytes: PACKET_MAX_BYTES,
      max_spans_per_trace: MAX_SPANS_PER_TRACE,
      max_evidence_refs_per_trace: MAX_EVIDENCE_REFS_PER_TRACE,
    },
    traces,
  };
  // Extras keys exist only when the caller supplied them — the unpinned
  // trace-only shape (no anomalies/opportunities keys) stays intact.
  if (sections !== null) {
    packet.anomalies = sections.anomalies;
    packet.opportunities = sections.opportunities;
    packet.omitted_sections = omittedSections;
  }
  return packet;
}

function packetBytes(packet) {
  return Buffer.byteLength(JSON.stringify(packet), 'utf8');
}

export function buildEvaluatorPacket(summaries, extras = {}) {
  if (!Array.isArray(summaries)) {
    throw new TypeError('buildEvaluatorPacket: summaries must be an array of TraceSummary');
  }

  // DF2-FR14: the runner passes the derived analytics sections alongside
  // the trace summaries. Both go through the same sanitizer as trace
  // content — no caller field survives untouched.
  const hasExtras =
    isPlainObject(extras) &&
    (extras.anomalies !== undefined || extras.opportunities !== undefined);
  const anomalies =
    hasExtras && Array.isArray(extras.anomalies) ? sanitizeValue(extras.anomalies, 0) : [];
  const opportunities =
    hasExtras && Array.isArray(extras.opportunities) ? sanitizeValue(extras.opportunities, 0) : [];
  const sections = hasExtras ? { anomalies, opportunities } : null;

  const traces = summaries
    .map(traceEntryOf)
    .map((entry) => sanitizeValue(entry, 0))
    .sort((a, b) => {
      const at = a.trace_id === null ? '' : a.trace_id;
      const bt = b.trace_id === null ? '' : b.trace_id;
      return at < bt ? -1 : at > bt ? 1 : 0;
    });

  const total = traces.length;
  let packet = buildPacket(traces, total, false, 0, sections);
  if (packetBytes(packet) <= PACKET_MAX_BYTES) return packet;

  // Deterministic bound: keep the largest trace prefix that fits the cap.
  let lo = 0;
  let hi = traces.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (
      packetBytes(buildPacket(traces.slice(0, mid), total, true, total - mid, sections)) <=
      PACKET_MAX_BYTES
    ) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  packet = buildPacket(traces.slice(0, lo), total, true, total - lo, sections);
  if (packetBytes(packet) <= PACKET_MAX_BYTES) return packet;

  // Traces alone no longer fit: shed the derived sections next —
  // opportunities before anomalies — each omission recorded explicitly.
  const omittedSections = [];
  for (const name of ['opportunities', 'anomalies']) {
    const kept =
      name === 'opportunities'
        ? { anomalies, opportunities: [] }
        : { anomalies: [], opportunities: [] };
    packet = buildPacket(traces.slice(0, lo), total, true, total - lo, kept, [
      ...omittedSections,
      name,
    ]);
    omittedSections.push(name);
    if (packetBytes(packet) <= PACKET_MAX_BYTES) return packet;
  }
  return packet;
}
