/**
 * digest.js (TASK-008, SPEC §5 DF-FR09/DF-FR12, §8) — bounded AI-readable digest.
 *
 *   renderTraceDigest(summary, evidence): string
 *
 * Renders one TraceSummary (+ optional evidence records) as deterministic
 * markdown for an AI reader. Section order mirrors the evaluator's reading
 * sequence (SPEC §12): summary → anomalies → digest → evidence.
 *
 * Contract:
 *   - Hard cap: output never exceeds DIGEST_MAX_BYTES (8KB). Overflow is
 *     truncated deterministically with an explicit marker — never silent.
 *   - Unknowns stay explicit: null metrics render as `unknown`, never 0.
 *   - Drill-down: the evidence section names real record_ids so a reader
 *     can jump from digest back to retained facts.
 *   - Deterministic: no clock, no randomness, stable ordering — the same
 *     summary always renders byte-identical output.
 */

export const DIGEST_MAX_BYTES = 8 * 1024;

const MAX_SPAN_ROWS = 40;
const MAX_EVIDENCE_REFS = 24;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fmtMs(value) {
  return typeof value === 'number' && Number.isFinite(value) ? `${value}ms` : 'unknown';
}

function fmtNum(value) {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : 'unknown';
}

function fmtRate(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? `${(value * 100).toFixed(1)}%`
    : 'unknown';
}

function fmtPctile(stats) {
  if (!isPlainObject(stats)) return 'p50=unknown p95=unknown p99=unknown';
  return `n=${stats.count} p50=${fmtMs(stats.p50)} p95=${fmtMs(stats.p95)} p99=${fmtMs(stats.p99)}`;
}

function normalizeEvidence(evidence) {
  if (Array.isArray(evidence)) return { records: evidence.filter(isPlainObject), coverage: null };
  if (isPlainObject(evidence)) {
    return {
      records: Array.isArray(evidence.records) ? evidence.records.filter(isPlainObject) : [],
      coverage: isPlainObject(evidence.coverage) ? evidence.coverage : null,
    };
  }
  return { records: [], coverage: null };
}

/** Record IDs worth drilling into: drops, failures, redactions, high-importance. */
function evidenceRefs(records) {
  const refs = [];
  for (const record of records) {
    const name = record.semantic_name || '';
    const anomalous =
      name.startsWith('telemetry.') ||
      name.endsWith('.failed') ||
      name.endsWith('.blocked') ||
      record.importance === 'high' ||
      record.importance === 'critical';
    if (anomalous && typeof record.record_id === 'string') {
      refs.push(`${record.record_id} (${name})`);
    }
  }
  return refs;
}

function anomalyLines(summary) {
  const lines = [];
  if (summary.telemetry_complete === false) {
    lines.push('- telemetry incomplete: drops, gaps, or host-blind fields present');
  }
  if (summary.drops && summary.drops.dropped_count > 0) {
    const reasons = Object.keys(summary.drops.by_reason || {}).sort();
    lines.push(`- dropped records: ${summary.drops.dropped_count} (reasons: ${reasons.join(', ') || 'UNSPECIFIED'})`);
  }
  if (summary.drops && summary.drops.redacted > 0) {
    lines.push(`- redacted records: ${summary.drops.redacted}`);
  }
  if (summary.retries && summary.retries.retries > 0) {
    lines.push(`- retries: ${summary.retries.retries} (model attempts: ${summary.retries.model_attempts})`);
  }
  if (summary.retries && summary.retries.failed_spans > 0) {
    lines.push(`- failed spans: ${summary.retries.failed_spans}`);
  }
  if (summary.resource && summary.resource.unknown_count > 0) {
    lines.push(`- host-blind resource usage: ${summary.resource.unknown_count} record(s) UNKNOWN`);
  }
  if (summary.coverage) {
    if (summary.coverage.open_spans > 0) lines.push(`- open spans (no end record): ${summary.coverage.open_spans}`);
    if (summary.coverage.orphan_spans > 0) lines.push(`- orphan spans (missing parent): ${summary.coverage.orphan_spans}`);
    if (summary.coverage.duplicate_ends > 0) lines.push(`- duplicate span ends: ${summary.coverage.duplicate_ends}`);
  }
  if (lines.length === 0) lines.push('- none');
  return lines;
}

function spanRow(span) {
  const parent = span.parent_span_id ? ` parent=${span.parent_span_id}` : '';
  const attempt = typeof span.attempt_index === 'number' ? ` attempt=${span.attempt_index}` : '';
  const op = span.operation ? ` op=${span.operation}` : '';
  return `- ${span.span_id} ${span.family}.${span.status} dur=${fmtMs(span.duration_ms)}${attempt}${op}${parent}`;
}

export function renderTraceDigest(summary, evidence) {
  const s = isPlainObject(summary) ? summary : {};
  const { records, coverage } = normalizeEvidence(evidence);

  const head = [
    '# trace digest',
    `metric_version: ${s.metric_version || 'unknown'}`,
    `trace_id: ${s.trace_id || 'unknown'}`,
    '',
  ];

  const summaryLines = [
    '## summary',
    `telemetry_complete: ${s.telemetry_complete === true ? 'true' : 'false'}`,
    `critical_path_ms: ${fmtNum(s.critical_path_ms)}`,
    `durations.overall: ${fmtPctile(s.durations && s.durations.overall)}`,
    `durations.model: ${fmtPctile(s.durations && s.durations.model)}`,
    `durations.tool: ${fmtPctile(s.durations && s.durations.tool)}`,
    `retries: ${s.retries ? s.retries.retries : 'unknown'} (model_attempts=${s.retries ? s.retries.model_attempts : 'unknown'}, failed_spans=${s.retries ? s.retries.failed_spans : 'unknown'})`,
    `drops: ${s.drops ? s.drops.dropped_count : 'unknown'} (events=${s.drops ? s.drops.events : 'unknown'})`,
    `cache: hit_rate=${fmtRate(s.cache && s.cache.hit_rate)} (hits=${s.cache ? s.cache.hits : 'unknown'}, misses=${s.cache ? s.cache.misses : 'unknown'})`,
    `resource: total_value=${fmtNum(s.resource && s.resource.total_value)} (numeric=${s.resource ? s.resource.numeric_count : 'unknown'}, unknown=${s.resource ? s.resource.unknown_count : 'unknown'})`,
    `coverage: records=${s.coverage ? s.coverage.records : 'unknown'} spans=${s.coverage ? s.coverage.spans : 'unknown'}`,
    '',
  ];

  const anomalySection = ['## anomalies', ...anomalyLines(s), ''];

  const spans = Array.isArray(s.spans) ? s.spans : [];
  const shownSpans = spans.slice(0, MAX_SPAN_ROWS);
  const digestLines = ['## digest', `spans: ${spans.length} total, ${shownSpans.length} shown`];
  for (const span of shownSpans) digestLines.push(spanRow(span));
  if (spans.length > shownSpans.length) {
    digestLines.push(`- … truncated: ${spans.length - shownSpans.length} span(s) omitted (digest cap)`);
  }
  digestLines.push('');

  const refs = evidenceRefs(records);
  const shownRefs = refs.slice(0, MAX_EVIDENCE_REFS);
  const evidenceLines = ['## evidence'];
  if (coverage) {
    evidenceLines.push(
      `store: records_read=${fmtNum(coverage.records_read)} traces=${fmtNum(coverage.traces)} corrupt_lines=${fmtNum(coverage.corrupt_lines)} partial_tail_bytes=${fmtNum(coverage.partial_tail_bytes)} quarantined=${fmtNum(coverage.quarantined_segments)}`,
    );
  }
  evidenceLines.push(`records_available: ${records.length}`);
  if (shownRefs.length > 0) {
    evidenceLines.push('anomalous record refs:');
    for (const ref of shownRefs) evidenceLines.push(`- ${ref}`);
    if (refs.length > shownRefs.length) {
      evidenceLines.push(`- … truncated: ${refs.length - shownRefs.length} ref(s) omitted (digest cap)`);
    }
  } else {
    evidenceLines.push('anomalous record refs: none');
  }

  let out = [...head, ...summaryLines, ...anomalySection, ...digestLines, ...evidenceLines].join('\n');

  // Hard cap: deterministic tail truncation with an explicit marker.
  if (Buffer.byteLength(out, 'utf8') > DIGEST_MAX_BYTES) {
    const marker = '\n[truncated: digest exceeded 8KB cap]\n';
    const budget = DIGEST_MAX_BYTES - Buffer.byteLength(marker, 'utf8');
    let lo = 0;
    let hi = out.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (Buffer.byteLength(out.slice(0, mid), 'utf8') <= budget) lo = mid;
      else hi = mid - 1;
    }
    out = out.slice(0, lo) + marker;
  }
  return out;
}
