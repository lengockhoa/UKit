/**
 * fingerprints.js (TASK-012, SPEC §5 DF-FR09 / §8) — structural fingerprints.
 *
 *   computeFingerprint(summary): { hash, kind, count, metric_version }
 *
 * Pure function over ONE TraceSummary. No IO, no clock, no randomness — the
 * same summary always produces the same fingerprint, and two traces with the
 * same STRUCTURE (same span families/operations/statuses/attempt pattern and
 * the same signal counts) share a fingerprint even when every ID differs.
 *
 * What the hash covers — and what it deliberately excludes:
 *   - IN: ordered span descriptors (family, operation, status, attempt_index,
 *     parent link expressed as a positional index / 'root' / 'orphan') and
 *     the signal counts (retries, failed spans, cache hits/misses, drop
 *     events, telemetry completeness).
 *   - OUT: record/span/trace IDs, timestamps, durations, resource values.
 *     A fingerprint is a shape, not an identity — durations belong to the
 *     opportunity layer, never to the grouping key.
 *
 * `kind` names the dominant failure/inefficiency pattern, precedence:
 *   dropped > failure > retry > cache-miss > clean.
 * `count` is the number of pattern occurrences inside the trace (retries,
 * failed spans, dropped records, cache misses; 1 for a clean trace).
 */

import crypto from 'node:crypto';

const FINGERPRINT_VERSION = 1;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/**
 * Positional parent link: index of the parent inside the summary's own
 * deterministic span order, 'root' when no parent is declared, 'orphan'
 * when the declared parent is absent from the summary.
 */
function spanDescriptors(spans) {
  const indexById = new Map();
  spans.forEach((span, index) => {
    if (typeof span.span_id === 'string') indexById.set(span.span_id, index);
  });
  return spans.map((span) => {
    let parent = 'root';
    if (typeof span.parent_span_id === 'string' && span.parent_span_id.length > 0) {
      parent = indexById.has(span.parent_span_id) ? indexById.get(span.parent_span_id) : 'orphan';
    }
    // Model-span operation is the model/version axis — a COHORT key, not a
    // pattern key. Normalizing it keeps mixed-model traces in one cluster so
    // the opportunity layer can flag the confound instead of silently
    // splitting (Simpson's-paradox guard, SPEC §12).
    const operation =
      span.family === 'model' ? '<model>' : typeof span.operation === 'string' ? span.operation : null;
    return [
      typeof span.family === 'string' ? span.family : 'unknown',
      operation,
      typeof span.status === 'string' ? span.status : 'unknown',
      Number.isInteger(span.attempt_index) ? span.attempt_index : null,
      parent,
    ];
  });
}

function signalsOf(summary) {
  const retries = isPlainObject(summary.retries) ? summary.retries : {};
  const cache = isPlainObject(summary.cache) ? summary.cache : {};
  const drops = isPlainObject(summary.drops) ? summary.drops : {};
  return {
    retries: num(retries.retries),
    failed_spans: num(retries.failed_spans),
    cache_hits: num(cache.hits),
    cache_misses: num(cache.misses),
    drop_events: num(drops.events),
    dropped_count: num(drops.dropped_count),
    telemetry_complete: summary.telemetry_complete === true ? 1 : 0,
  };
}

function kindOf(signals) {
  if (signals.drop_events > 0) return 'dropped';
  if (signals.failed_spans > 0) return 'failure';
  if (signals.retries > 0) return 'retry';
  if (signals.cache_misses > 0) return 'cache-miss';
  return 'clean';
}

function countOf(kind, signals) {
  switch (kind) {
    case 'dropped':
      return signals.dropped_count;
    case 'failure':
      return signals.failed_spans;
    case 'retry':
      return signals.retries;
    case 'cache-miss':
      return signals.cache_misses;
    default:
      return 1;
  }
}

export function computeFingerprint(summary) {
  if (!isPlainObject(summary) || !Array.isArray(summary.spans)) {
    throw new TypeError('computeFingerprint: summary must be a TraceSummary object with a spans array');
  }
  const spans = summary.spans.filter(isPlainObject);
  const signals = signalsOf(summary);
  const kind = kindOf(signals);
  const canonical = JSON.stringify({
    v: FINGERPRINT_VERSION,
    kind,
    spans: spanDescriptors(spans),
    signals,
  });
  return {
    hash: crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 16),
    kind,
    count: countOf(kind, signals),
    metric_version: typeof summary.metric_version === 'string' ? summary.metric_version : 'unknown',
  };
}
