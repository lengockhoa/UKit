/**
 * usageReadiness.js (TASK-C98-005, SPEC §5 FR-06 / §9 / §10) — pure, deterministic
 * usage-readiness report.
 *
 *   buildUsageReadiness(records, options): UsageReport
 *   renderUsageReadiness(report): string
 *
 * Pure like analytics/summary.js: no IO, no clock, no randomness — the same
 * records in any order always produce a byte-identical report, and the input
 * is never mutated.
 *
 * Honesty rules (SPEC §1/§5; docs/OBSERVABILITY.md):
 *   - Totals are PER SOURCE and PER FAMILY only. Sources are never summed
 *     together, and model vs subagent usage is never combined (a subagent
 *     run may include model usage — summing would double-count).
 *   - A total is null when no numeric value was recorded for that source:
 *     unknown stays unknown, never 0. A provider-reported 0 stays 0.
 *   - Record counts count records, not unique runs (ingest may duplicate).
 *   - cache.hit/cache.miss are UKit's own lookup cache, never a provider
 *     prompt cache.
 *   - ESTIMATED / LOCAL_TOKENIZER / UNKNOWN evidence never upgrades the
 *     verdict to aggregate_only/categorized.
 *
 * The five category key names are duplicated locally (SPEC FR-02) so wave-1
 * tasks stay file-disjoint; TASK-C98-006 guards the drift by feeding a
 * validator-accepted fixture through this report.
 */

export const USAGE_REPORT_VERSION = 'df-usage-1';

// Local frozen copy of SPEC FR-02's USAGE_CATEGORY_KEYS (wave-1 parallelism).
const USAGE_CATEGORY_KEYS = Object.freeze([
  'fresh_input_tokens',
  'cache_read_tokens',
  'cache_write_tokens',
  'output_tokens',
  'reasoning_tokens',
]);

const SOURCE_KEYS = Object.freeze(['PROVIDER', 'LOCAL_TOKENIZER', 'ESTIMATED', 'UNKNOWN']);

const INTERNAL_CACHE_SCOPE = 'ukit_internal_lookup_not_provider_prompt_cache';

const MAX_DEGRADED_DEFAULT = 20;
const MAX_STRING_LENGTH = 200;

// Fixed canonical gap order (SPEC FR-06); membership is data-driven below.
const GAP_NO_MODEL_RECORDS = 'no_model_records';
const GAP_NO_PROVIDER_AGGREGATE = 'no_provider_aggregate';
const GAP_NO_PROVIDER_CATEGORIES = 'no_provider_categories';
const GAP_CATEGORIES_PARTIAL = 'categories_partial';
const GAP_SUBAGENT_USAGE_ABSENT = 'subagent_usage_absent';
const GAP_PROVIDER_IDENTITY = 'provider_identity_not_recorded';
const GAP_PROMPT_CACHE = 'prompt_cache_not_provider_reported';
const GAP_STORE_COVERAGE = 'store_coverage_degraded';
const GAP_SCAN_TRUNCATED = 'scan_truncated';

const NOTES = Object.freeze([
  'Record counts are record counts, not unique runs (ingest may duplicate records).',
  'cache.hit/cache.miss are UKit internal cache lookups, not a provider prompt cache.',
  'Estimated values are never reported as provider values.',
]);

// V5-19 #321/#331: every gap names what to do next, or says plainly that nothing in UKit can close it.
const NEXT_ACTIONS = Object.freeze({
  [GAP_NO_MODEL_RECORDS]: 'this store holds only model calls UKit itself routed, never the tokens of your own Claude Code, Codex or omp session: read those in the host or the provider console. If UKit routed a call, run `ukit telemetry collect` and rerun `ukit telemetry usage`; `ukit telemetry status` shows whether recording is on',
  [GAP_NO_PROVIDER_AGGREGATE]: 'run `ukit telemetry collect` after a task whose host reports token usage; until then read totals in the provider console',
  [GAP_NO_PROVIDER_CATEGORIES]: 'no action in UKit unless the host reports per-category usage; read the category split in the provider console',
  [GAP_CATEGORIES_PARTIAL]: 'read the categories marked unknown in the provider console; the host did not report them',
  [GAP_SUBAGENT_USAGE_ABSENT]: 'only needed if subagents ran: run `ukit telemetry collect` after a run that uses one',
  [GAP_PROVIDER_IDENTITY]: 'UKit does not record the provider identity; check the host or gateway configuration to name it',
  [GAP_PROMPT_CACHE]: 'read cache_read_tokens/cache_write_tokens under Categories when provider-reported, else the provider console; the internal cache count is not a substitute',
  [GAP_STORE_COVERAGE]: 'run `ukit doctor` to see the affected segments; totals above cover only the readable records',
  [GAP_SCAN_TRUNCATED]: 'totals cover only the scanned records; do not read them as the whole store',
});

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNumeric(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function truncateString(value) {
  return typeof value === 'string' && value.length > MAX_STRING_LENGTH
    ? value.slice(0, MAX_STRING_LENGTH)
    : value;
}

function emptyBySource() {
  const bySource = {};
  for (const source of SOURCE_KEYS) {
    bySource[source] = { records: 0, total: null };
  }
  return bySource;
}

/** Bucket one {value, source} entry. UNKNOWN totals stay null by shape. */
function addUsageEntry(bySource, flags, entry) {
  const source = isPlainObject(entry) && typeof entry.source === 'string' ? entry.source : null;
  // Own-property guard: an inherited name like 'toString' must never resolve
  // to a prototype member (R-A finding — purity/pollution).
  const bucket = source === null || !Object.hasOwn(bySource, source)
    ? null
    : bySource[source];
  if (!bucket) return;
  bucket.records += 1;
  const numeric = isNumeric(entry.value);
  if (!numeric) return;
  if (source === 'PROVIDER') flags.providerAggregate = true;
  else if (source === 'ESTIMATED' || source === 'LOCAL_TOKENIZER') flags.numericNonProvider = true;
  if (source !== 'UNKNOWN') {
    bucket.total = (bucket.total === null ? 0 : bucket.total) + entry.value;
  }
}

/** Capped, sorted, string-truncated copy of the reader coverage; input untouched. */
function capCoverage(coverage, maxDegraded) {
  if (!isPlainObject(coverage)) return null;
  const capped = { ...coverage };
  const degraded = Array.isArray(coverage.degraded)
    ? coverage.degraded.filter(isPlainObject).map((entry) => ({
        ...entry,
        reason: truncateString(typeof entry.reason === 'string' ? entry.reason : ''),
        file: truncateString(typeof entry.file === 'string' ? entry.file : ''),
      }))
    : [];
  degraded.sort((a, b) => a.reason.localeCompare(b.reason) || a.file.localeCompare(b.file));
  capped.degraded = degraded.slice(0, maxDegraded);
  if (degraded.length > capped.degraded.length) {
    capped.degraded_truncated = degraded.length - capped.degraded.length;
  } else {
    delete capped.degraded_truncated;
  }
  return capped;
}

function coverageIsDegraded(coverage) {
  if (!isPlainObject(coverage)) return false;
  if (Array.isArray(coverage.degraded) && coverage.degraded.length > 0) return true;
  for (const key of ['corrupt_lines', 'quarantined_segments', 'expired_segments', 'unquarantined_segments']) {
    if (isNumeric(coverage[key]) && coverage[key] > 0) return true;
  }
  return false;
}

export function buildUsageReadiness(records, options = {}) {
  const opts = isPlainObject(options) ? options : {};
  const maxDegraded =
    Number.isInteger(opts.maxDegraded) && opts.maxDegraded > 0 ? opts.maxDegraded : MAX_DEGRADED_DEFAULT;
  const scanLimit = Number.isInteger(opts.scanLimit) && opts.scanLimit >= 0 ? opts.scanLimit : null;

  const counts = { model_completed: 0, model_failed: 0, subagent_usage: 0, cache_hit: 0, cache_miss: 0 };
  const modelBySource = emptyBySource();
  const subagentBySource = emptyBySource();
  const categories = {};
  for (const key of USAGE_CATEGORY_KEYS) {
    categories[key] = { by_source: emptyBySource(), unknown_records: 0 };
  }
  const flags = { providerAggregate: false, numericNonProvider: false, usageRecord: false };
  let providerCategory = false;

  let recordsScanned = 0;
  let truncated = opts.truncated === true;

  const visit = (record) => {
    if (!isPlainObject(record)) return;
    const name = typeof record.semantic_name === 'string' ? record.semantic_name : '';
    if (
      name !== 'model.completed' &&
      name !== 'model.failed' &&
      name !== 'subagent.usage' &&
      name !== 'cache.hit' &&
      name !== 'cache.miss'
    ) {
      return;
    }
    const payload = isPlainObject(record.payload) ? record.payload : {};

    if (name === 'cache.hit') {
      counts.cache_hit += 1;
      return;
    }
    if (name === 'cache.miss') {
      counts.cache_miss += 1;
      return;
    }

    const isModel = name === 'model.completed' || name === 'model.failed';
    if (isModel) {
      if (name === 'model.completed') counts.model_completed += 1;
      else counts.model_failed += 1;
    } else {
      counts.subagent_usage += 1;
    }

    if (isModel && isPlainObject(payload.usage_categories)) {
      let hasEntries = false;
      for (const key of USAGE_CATEGORY_KEYS) {
        const entry = payload.usage_categories[key];
        if (!isPlainObject(entry)) continue;
        hasEntries = true;
        addUsageEntry(categories[key].by_source, flags, entry);
        if (entry.source === 'UNKNOWN') categories[key].unknown_records += 1;
        if (entry.source === 'PROVIDER' && isNumeric(entry.value)) providerCategory = true;
      }
      if (hasEntries) flags.usageRecord = true;
    }

    if (isPlainObject(payload.resource)) {
      flags.usageRecord = true;
      addUsageEntry(isModel ? modelBySource : subagentBySource, flags, payload.resource);
    }
  };

  if (records !== null && records !== undefined && typeof records[Symbol.iterator] === 'function') {
    for (const record of records) {
      if (scanLimit !== null && recordsScanned === scanLimit) {
        truncated = true;
        break;
      }
      recordsScanned += 1;
      visit(record);
    }
  }

  let verdict;
  let verdict_reason;
  if (providerCategory) {
    verdict = 'categorized';
    verdict_reason = 'provider_categories';
  } else if (flags.providerAggregate) {
    verdict = 'aggregate_only';
    verdict_reason = 'provider_aggregate';
  } else {
    verdict = 'no_data';
    if (flags.numericNonProvider) verdict_reason = 'estimated_only';
    else if (flags.usageRecord) verdict_reason = 'unknown_only';
    else verdict_reason = 'no_usage_records';
  }

  const coverage = capCoverage(opts.coverage, maxDegraded);
  const modelRecords = counts.model_completed + counts.model_failed;
  const providerAggregatePresent =
    modelBySource.PROVIDER.total !== null || subagentBySource.PROVIDER.total !== null;
  const providerCategoryKeys = USAGE_CATEGORY_KEYS.filter(
    (key) => categories[key].by_source.PROVIDER.total !== null,
  );

  const gaps = [];
  if (modelRecords === 0) gaps.push(GAP_NO_MODEL_RECORDS);
  if (!providerAggregatePresent) gaps.push(GAP_NO_PROVIDER_AGGREGATE);
  if (providerCategoryKeys.length === 0) gaps.push(GAP_NO_PROVIDER_CATEGORIES);
  else if (providerCategoryKeys.length < USAGE_CATEGORY_KEYS.length) gaps.push(GAP_CATEGORIES_PARTIAL);
  if (counts.subagent_usage === 0) gaps.push(GAP_SUBAGENT_USAGE_ABSENT);
  gaps.push(GAP_PROVIDER_IDENTITY);
  gaps.push(GAP_PROMPT_CACHE);
  if (coverageIsDegraded(coverage)) gaps.push(GAP_STORE_COVERAGE);
  if (truncated) gaps.push(GAP_SCAN_TRUNCATED);

  // What this scan actually saw for each gap, so the action points at an observed operation, not a generic hint.
  const observedFor = {
    [GAP_NO_MODEL_RECORDS]: `scanned ${recordsScanned} record(s), model.completed ${counts.model_completed}, model.failed ${counts.model_failed}`,
    [GAP_NO_PROVIDER_AGGREGATE]: `${modelRecords} model and ${counts.subagent_usage} subagent record(s), none with a provider total`,
    [GAP_NO_PROVIDER_CATEGORIES]: `${modelRecords} model record(s), none with a provider category value`,
    [GAP_CATEGORIES_PARTIAL]: `not provider-reported: ${USAGE_CATEGORY_KEYS.filter((key) => !providerCategoryKeys.includes(key)).join(', ')}`,
    [GAP_SUBAGENT_USAGE_ABSENT]: `subagent.usage 0 in ${recordsScanned} scanned record(s)`,
    [GAP_PROVIDER_IDENTITY]: `${modelRecords} model record(s) carry no provider identity field`,
    [GAP_PROMPT_CACHE]: `internal lookups: cache.hit ${counts.cache_hit}, cache.miss ${counts.cache_miss}`,
    [GAP_STORE_COVERAGE]: `${coverage?.degraded?.length ?? 0} degraded entr(ies), ${coverage?.corrupt_lines ?? 0} corrupt line(s)`,
    [GAP_SCAN_TRUNCATED]: `scan stopped after ${recordsScanned} record(s)`,
  };
  const next_actions = gaps.map((gap) => ({ gap, observed: observedFor[gap], action: NEXT_ACTIONS[gap] }));

  return {
    report_version: USAGE_REPORT_VERSION,
    verdict,
    verdict_reason,
    records_scanned: recordsScanned,
    truncated,
    scan_limit: scanLimit,
    counts,
    aggregate: { model: { by_source: modelBySource }, subagent: { by_source: subagentBySource } },
    categories,
    internal_cache: { hit: counts.cache_hit, miss: counts.cache_miss, scope: INTERNAL_CACHE_SCOPE },
    gaps,
    next_actions,
    notes: NOTES.slice(),
    coverage,
  };
}

function renderBySource(indent, bySource) {
  const lines = [];
  for (const source of SOURCE_KEYS) {
    const bucket = bySource[source];
    const total = isNumeric(bucket.total) ? String(bucket.total) : 'unknown';
    lines.push(`${indent}${source}: ${total} (${bucket.records} records)`);
  }
  return lines;
}

function renderCoverage(coverage) {
  const lines = [];
  if (!isPlainObject(coverage)) {
    lines.push('  (no coverage information)');
    return lines;
  }
  const counters = [
    'records_read',
    'corrupt_lines',
    'quarantined_segments',
    'expired_segments',
    'unquarantined_segments',
    'partial_tail_bytes',
  ];
  for (const key of counters) {
    if (isNumeric(coverage[key])) lines.push(`  ${key}: ${coverage[key]}`);
  }
  if (isNumeric(coverage.degraded_truncated)) lines.push(`  degraded_truncated: ${coverage.degraded_truncated}`);
  const degraded = Array.isArray(coverage.degraded) ? coverage.degraded : [];
  if (degraded.length === 0) lines.push('  degraded: (none)');
  else {
    lines.push('  degraded:');
    for (const entry of degraded) lines.push(`    - ${entry.reason} ${entry.file}`);
  }
  return lines;
}

export function renderUsageReadiness(report) {
  const lines = [];
  lines.push('Usage readiness (local, read-only)');
  lines.push(`Readiness: ${report.verdict} (${report.verdict_reason})`);
  let scannedLine = `Records scanned: ${report.records_scanned}`;
  if (report.truncated && Number.isInteger(report.scan_limit)) {
    scannedLine += ` (truncated at ${report.scan_limit})`;
  }
  lines.push(scannedLine);

  lines.push('Aggregate usage (provider-reported only, per source)');
  for (const family of ['model', 'subagent']) {
    lines.push(`  ${family}:`);
    lines.push(...renderBySource('    ', report.aggregate[family].by_source));
  }

  lines.push('Categories');
  for (const key of USAGE_CATEGORY_KEYS) {
    lines.push(`  ${key}:`);
    lines.push(...renderBySource('    ', report.categories[key].by_source));
    lines.push(`    unknown records: ${report.categories[key].unknown_records}`);
  }

  const cache = report.internal_cache;
  const hit = isNumeric(cache.hit) ? String(cache.hit) : 'unknown';
  const miss = isNumeric(cache.miss) ? String(cache.miss) : 'unknown';
  lines.push(`Internal UKit cache lookups (not a provider prompt cache): hit ${hit} miss ${miss}`);

  lines.push('Gaps:');
  if (report.gaps.length === 0) lines.push('  (none)');
  else {
    const byGap = new Map((report.next_actions ?? []).map((entry) => [entry.gap, entry]));
    for (const gap of report.gaps) {
      lines.push(`  - ${gap}`);
      const entry = byGap.get(gap);
      if (entry) lines.push(`      observed: ${entry.observed}`, `      next: ${entry.action}`);
    }
  }

  lines.push('Store coverage:');
  lines.push(...renderCoverage(report.coverage));

  lines.push('Notes:');
  for (const note of report.notes) lines.push(`  - ${note}`);

  return lines.join('\n');
}
