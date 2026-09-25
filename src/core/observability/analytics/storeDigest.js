/**
 * storeDigest.js (C73 TASK-001, SPEC §2 G3-FR02/G3-FR03, §4) — store-level
 * deterministic digest over a rebuildIndex result.
 *
 *   renderStoreDigest(rebuildResult, opts?) → string
 *   digestStoreHash(rebuildResult)          → sha256 hex
 *
 * The store digest is the W3 byte-identity artifact: one bounded markdown
 * document over the whole rebuild result — a store header (records read,
 * traces, coverage gaps, ok flag), one compact fingerprint line per trace,
 * and a cohort table where every aggregate carries numerator/denominator
 * and coverage. Unknowns render as `unknown`, never `0`.
 *
 *   digestStoreHash canonicalizes the rebuild result (stable key order,
 *   trace order sorted by trace_id) and hashes it — two rebuilds over the
 *   same retained facts MUST produce the same hex string.
 *
 * Contract:
 *   - Hard cap: output never exceeds STORE_DIGEST_MAX_BYTES (default 16KB;
 *     opts.maxBytes overrides). Overflow is truncated deterministically
 *     with an explicit marker — never silent.
 *   - Deterministic: no clock, no randomness; sorted trace order and
 *     sorted cohort keys only.
 *   - Pure/read-only: no fs, no writes.
 */

import crypto from 'node:crypto';

import { cohortize } from './cohorts.js';

export const STORE_DIGEST_MAX_BYTES = 16 * 1024;

const MAX_TRACE_ROWS = 256;
const MAX_COHORT_ROWS = 64;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fmtNum(value) {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : 'unknown';
}

/** Stable stringify: object keys sorted at every depth, arrays in order. */
function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  const parts = keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`);
  return `{${parts.join(',')}}`;
}

function canonicalResult(rebuildResult) {
  const r = isPlainObject(rebuildResult) ? rebuildResult : {};
  const summaries = (Array.isArray(r.summaries) ? r.summaries : [])
    .slice()
    .sort((a, b) => String(a && a.trace_id).localeCompare(String(b && b.trace_id)));
  return { summaries, coverage: isPlainObject(r.coverage) ? r.coverage : {}, ok: r.ok === true };
}

/**
 * sha256 over the canonical serialization of { summaries, coverage, ok }.
 * Trace order is normalized by trace_id and object key order is stable, so
 * byte-identity of the hash is byte-identity of the rebuild, not of the
 * in-memory shape.
 */
export function digestStoreHash(rebuildResult) {
  const canonical = stableStringify(canonicalResult(rebuildResult));
  return crypto.createHash('sha256').update(canonical, 'utf8').digest('hex');
}

function traceLine(summary) {
  const s = isPlainObject(summary) ? summary : {};
  const cov = isPlainObject(s.coverage) ? s.coverage : {};
  const res = isPlainObject(s.resource) ? s.resource : {};
  const drops = isPlainObject(s.drops) ? s.drops : {};
  return (
    `- ${s.trace_id || 'unknown'}` +
    ` | spans=${fmtNum(cov.spans)}` +
    ` | critical_path_ms=${fmtNum(s.critical_path_ms)}` +
    ` | resource_total=${fmtNum(res.total_value)} (numeric=${fmtNum(res.numeric_count)}, unknown=${fmtNum(res.unknown_count)})` +
    ` | drops=${fmtNum(drops.dropped_count)}` +
    ` | telemetry=${s.telemetry_complete === true ? 'complete' : 'incomplete'}`
  );
}

function cohortRow(cohort) {
  return (
    `| ${cohort.operation} | ${cohort.model_version} | ${cohort.token_source}` +
    ` | ${cohort.telemetry} | ${cohort.denominators.traces}` +
    ` | ${cohort.denominators.records}` +
    ` | ${fmtNum(cohort.aggregates.resource_total)}` +
    ` | ${cohort.aggregates.resource_numeric}/${cohort.aggregates.resource_unknown}` +
    ` | ${fmtNum(cohort.aggregates.critical_path_max)}` +
    ` | ${cohort.aggregates.dropped_count}` +
    ` | ${cohort.coverage.open_spans} |`
  );
}

export function renderStoreDigest(rebuildResult, opts = {}) {
  const r = canonicalResult(rebuildResult);
  const cov = r.coverage;
  const maxBytes = Number.isInteger(opts.maxBytes) && opts.maxBytes > 0
    ? opts.maxBytes
    : STORE_DIGEST_MAX_BYTES;

  const head = [
    '# store digest',
    `ok: ${r.ok ? 'true' : 'false'}`,
    `records_read: ${fmtNum(cov.records_read)}`,
    `traces: ${fmtNum(cov.traces)}`,
    `untraced_records: ${fmtNum(cov.untraced_records)}`,
    '',
    '## coverage gaps',
    `corrupt_lines: ${fmtNum(cov.corrupt_lines)}`,
    `partial_tail_bytes: ${fmtNum(cov.partial_tail_bytes)}`,
    `quarantined: ${fmtNum(cov.quarantined_segments)}`,
    `expired_segments: ${fmtNum(cov.expired_segments)}`,
    `cursor_missed: ${cov.cursor_missed === true ? 'true' : 'false'}`,
    `degraded: ${Array.isArray(cov.degraded) ? cov.degraded.length : 0}`,
    '',
  ];

  const summaries = r.summaries;
  const shown = summaries.slice(0, MAX_TRACE_ROWS);
  const traceLines = ['## traces', `summaries: ${summaries.length} total, ${shown.length} shown`];
  for (const summary of shown) traceLines.push(traceLine(summary));
  if (summaries.length > shown.length) {
    traceLines.push(`- … truncated: ${summaries.length - shown.length} trace(s) omitted (digest cap)`);
  }
  traceLines.push('');

  const cohorts = [...cohortize(summaries).values()];
  const shownCohorts = cohorts.slice(0, MAX_COHORT_ROWS);
  const cohortLines = [
    '## cohorts',
    `cohorts: ${cohorts.length} total`,
    '| operation | model_version | token_source | telemetry | traces | records | resource_total | resource(numeric/unknown) | critical_path_max | dropped | open_spans |',
  ];
  for (const cohort of shownCohorts) cohortLines.push(cohortRow(cohort));
  if (cohorts.length > shownCohorts.length) {
    cohortLines.push(`- … truncated: ${cohorts.length - shownCohorts.length} cohort(s) omitted (digest cap)`);
  }

  let out = [...head, ...traceLines, ...cohortLines].join('\n');

  // Hard cap: deterministic tail truncation with an explicit marker.
  if (Buffer.byteLength(out, 'utf8') > maxBytes) {
    const marker = '\n[truncated: store digest exceeded byte cap]\n';
    const budget = maxBytes - Buffer.byteLength(marker, 'utf8');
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
