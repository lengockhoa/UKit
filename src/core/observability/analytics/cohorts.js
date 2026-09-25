/**
 * cohorts.js (C73 TASK-001, SPEC §2 G3-FR04/G3-FR05, §4) — cohort projection.
 *
 *   cohortize(summaries) → Map<key, cohort>
 *
 * Groups TraceSummary rows into honest cohorts. Cohort key components:
 *   operation      — operation family of the trace's first root span
 *   model_version  — summary.metric_version
 *   token_source   — sorted unique resource sources ('+'-joined when mixed)
 *   telemetry      — 'complete' | 'incomplete'
 *   task_type      — summary.task_type (appended last: key format stays
 *                    additive for existing consumers)
 *
 * Any missing or unattributable field maps to the literal key `UNKNOWN` —
 * never dropped, never coerced to 0. A trace with no resource values lands
 * in a `token_source=UNKNOWN` cohort that still carries its own denominator
 * (records + traces) so unknown usage is visible, not silently 0.
 *
 * Each cohort carries:
 *   { key, operation, model_version, token_source, telemetry, task_type,
 *     count,
 *     denominators: { records, traces },
 *     aggregates:  { resource_total, resource_numeric, resource_unknown,
 *                    critical_path_max, dropped_count, retries },
 *     coverage:    { spans, open_spans, orphan_spans, duplicate_ends } }
 *
 * Pure function: no IO, no clock, no randomness. Iteration order of the
 * returned Map is sorted cohort keys — deterministic regardless of input
 * order (summaries are sorted by trace_id before grouping).
 */

const UNKNOWN = 'UNKNOWN';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

/** Operation family: the first root span wins; unattributable → UNKNOWN. */
function operationOf(summary) {
  const spans = Array.isArray(summary.spans) ? summary.spans : [];
  if (spans.length === 0) return UNKNOWN;
  const ids = new Set(spans.map((s) => s && s.span_id));
  const root = spans.find(
    (s) => !s || typeof s.parent_span_id !== 'string' || !ids.has(s.parent_span_id),
  );
  const family = (root || spans[0]) && (root || spans[0]).family;
  return typeof family === 'string' && family.length > 0 ? family : UNKNOWN;
}

/** Token source: sorted unique resource.sources keys; none → UNKNOWN. */
function tokenSourceOf(summary) {
  const sources = isPlainObject(summary.resource) && isPlainObject(summary.resource.sources)
    ? Object.keys(summary.resource.sources).filter((k) => summary.resource.sources[k] > 0).sort()
    : [];
  return sources.length > 0 ? sources.join('+') : UNKNOWN;
}

function modelVersionOf(summary) {
  return typeof summary.metric_version === 'string' && summary.metric_version.length > 0
    ? summary.metric_version
    : UNKNOWN;
}
function taskTypeOf(summary) {
  return typeof summary.task_type === 'string' && summary.task_type.length > 0
    ? summary.task_type
    : UNKNOWN;
}

export function cohortize(summaries) {
  const input = Array.isArray(summaries) ? summaries.filter(isPlainObject) : [];
  const ordered = input
    .slice()
    .sort((a, b) => String(a.trace_id).localeCompare(String(b.trace_id)));

  const byKey = new Map();
  for (const summary of ordered) {
    const operation = operationOf(summary);
    const model_version = modelVersionOf(summary);
    const token_source = tokenSourceOf(summary);
    const telemetry = summary.telemetry_complete === true ? 'complete' : 'incomplete';
    const task_type = taskTypeOf(summary);
    const key = `operation=${operation}|model_version=${model_version}|token_source=${token_source}|telemetry=${telemetry}|task_type=${task_type}`;

    let cohort = byKey.get(key);
    if (!cohort) {
      cohort = {
        key,
        operation,
        model_version,
        token_source,
        telemetry,
        task_type,
        count: 0,
        denominators: { records: 0, traces: 0 },
        aggregates: {
          resource_total: null,
          resource_numeric: 0,
          resource_unknown: 0,
          critical_path_max: null,
          dropped_count: 0,
          retries: 0,
        },
        coverage: { spans: 0, open_spans: 0, orphan_spans: 0, duplicate_ends: 0 },
      };
      byKey.set(key, cohort);
    }

    const cov = isPlainObject(summary.coverage) ? summary.coverage : {};
    const res = isPlainObject(summary.resource) ? summary.resource : {};
    const retries = isPlainObject(summary.retries) ? summary.retries : {};
    const drops = isPlainObject(summary.drops) ? summary.drops : {};

    cohort.count += 1;
    cohort.denominators.records += num(cov.records);
    cohort.denominators.traces += 1;

    if (typeof res.total_value === 'number' && Number.isFinite(res.total_value)) {
      cohort.aggregates.resource_total = (cohort.aggregates.resource_total || 0) + res.total_value;
    }
    cohort.aggregates.resource_numeric += num(res.numeric_count);
    cohort.aggregates.resource_unknown += num(res.unknown_count);
    if (typeof summary.critical_path_ms === 'number' && Number.isFinite(summary.critical_path_ms)) {
      if (
        cohort.aggregates.critical_path_max === null ||
        summary.critical_path_ms > cohort.aggregates.critical_path_max
      ) {
        cohort.aggregates.critical_path_max = summary.critical_path_ms;
      }
    }
    cohort.aggregates.dropped_count += num(drops.dropped_count);
    cohort.aggregates.retries += num(retries.retries);

    cohort.coverage.spans += num(cov.spans);
    cohort.coverage.open_spans += num(cov.open_spans);
    cohort.coverage.orphan_spans += num(cov.orphan_spans);
    cohort.coverage.duplicate_ends += num(cov.duplicate_ends);
  }

  // Deterministic iteration: sorted cohort keys only.
  const sorted = new Map(
    [...byKey.entries()].sort((a, b) => a[0].localeCompare(b[0])),
  );
  return sorted;
}
