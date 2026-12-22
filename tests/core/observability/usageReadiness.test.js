import { describe, it, expect } from 'vitest';

import {
  USAGE_REPORT_VERSION,
  buildUsageReadiness,
  renderUsageReadiness,
} from '../../../src/core/observability/analytics/usageReadiness.js';

// Synthetic schema-contract fixtures only: no production producer exists in
// this cycle, so every usage-bearing record below is hand-built to the
// validateSemanticRecord payload shape. None of this is producer output.
let seqCounter = 0;

function rec(overrides = {}) {
  const sequence = ++seqCounter;
  return {
    record_type: 'fact',
    semantic_name: 'model.completed',
    record_id: `rec-${sequence}`,
    payload: {},
    ...overrides,
  };
}

function unknownCategory() {
  return { value: null, source: 'UNKNOWN' };
}

// All five keys present, exactly `entries` overridden (PROVIDER evidence).
function categoriesWith(entries) {
  return {
    fresh_input_tokens: entries.fresh_input_tokens ?? unknownCategory(),
    cache_read_tokens: entries.cache_read_tokens ?? unknownCategory(),
    cache_write_tokens: entries.cache_write_tokens ?? unknownCategory(),
    output_tokens: entries.output_tokens ?? unknownCategory(),
    reasoning_tokens: entries.reasoning_tokens ?? unknownCategory(),
  };
}

function collectNumbers(node, out = []) {
  if (typeof node === 'number') {
    out.push(node);
  } else if (Array.isArray(node)) {
    for (const item of node) collectNumbers(item, out);
  } else if (node !== null && typeof node === 'object') {
    for (const value of Object.values(node)) collectNumbers(value, out);
  }
  return out;
}

function deepFreeze(value) {
  if (value !== null && typeof value === 'object') {
    for (const key of Object.keys(value)) deepFreeze(value[key]);
    return Object.freeze(value);
  }
  return value;
}

// Fixed deterministic permutations — no randomness anywhere.
function rotate1(list) {
  return list.slice(1).concat(list.slice(0, 1));
}

function swapPermutation(list) {
  const copy = list.slice();
  const a = 0;
  const b = list.length - 1;
  [copy[a], copy[b]] = [copy[b], copy[a]];
  return copy;
}

function expectAllTotalsNull(report) {
  for (const family of ['model', 'subagent']) {
    for (const [source, bucket] of Object.entries(report.aggregate[family].by_source)) {
      expect(bucket.total, `${family}.${source}.total`).toBeNull();
    }
  }
  for (const key of Object.keys(report.categories)) {
    for (const [source, bucket] of Object.entries(report.categories[key].by_source)) {
      expect(bucket.total, `${key}.${source}.total`).toBeNull();
    }
  }
}

describe('buildUsageReadiness — verdict, per-source totals, gaps (FR-06, synthetic fixtures)', () => {
  it('case 1: PROVIDER usage_categories upgrade the verdict to categorized with per-source totals', () => {
    const records = [
      rec({
        semantic_name: 'model.completed',
        payload: {
          usage_categories: categoriesWith({
            cache_read_tokens: { value: 300, source: 'PROVIDER' },
            output_tokens: { value: 50, source: 'PROVIDER' },
          }),
        },
      }),
    ];
    const report = buildUsageReadiness(records);
    expect(report.report_version).toBe('df-usage-1');
    expect(USAGE_REPORT_VERSION).toBe('df-usage-1');
    expect(report.verdict).toBe('categorized');
    expect(report.categories.cache_read_tokens.by_source.PROVIDER).toEqual({ records: 1, total: 300 });
    expect(report.categories.fresh_input_tokens.unknown_records).toBe(1);
    expect(report.counts.model_completed).toBe(1);
  });

  it('case 2: empty/missing store -> no_data, every total null, named gaps, human text says unknown', () => {
    for (const input of [[], undefined]) {
      const report = buildUsageReadiness(input);
      expect(report.verdict).toBe('no_data');
      expect(report.verdict_reason).toBe('no_usage_records');
      expect(report.records_scanned).toBe(0);
      expectAllTotalsNull(report);
      expect(report.gaps).toEqual([
        'no_model_records',
        'no_provider_aggregate',
        'no_provider_categories',
        'subagent_usage_absent',
        'provider_identity_not_recorded',
        'prompt_cache_not_provider_reported',
      ]);
      const text = renderUsageReadiness(report);
      expect(text).toContain('unknown');
      expect(text).toContain('Usage readiness (local, read-only)');
      expect(text).toContain('Readiness: no_data (no_usage_records)');
      // Unknown is never rendered as a fabricated 0 token count.
      expect(text).not.toMatch(/0 tokens/);
    }
  });

  it('case 3: PROVIDER 512 + ESTIMATED 100 stay per source; no number anywhere equals 612', () => {
    const records = [
      rec({ semantic_name: 'model.completed', payload: { resource: { value: 512, source: 'PROVIDER' } } }),
      rec({ semantic_name: 'model.completed', payload: { resource: { value: 100, source: 'ESTIMATED' } } }),
    ];
    const report = buildUsageReadiness(records);
    expect(report.aggregate.model.by_source.PROVIDER.total).toBe(512);
    expect(report.aggregate.model.by_source.ESTIMATED.total).toBe(100);
    expect(report.verdict).toBe('aggregate_only');
    const numbers = collectNumbers(report);
    expect(numbers).not.toContain(612);
    expect(numbers).toContain(512);
    expect(numbers).toContain(100);
  });

  it('case 4: ESTIMATED/LOCAL_TOKENIZER/UNKNOWN-only evidence never upgrades the verdict', () => {
    const estimated = [
      rec({ semantic_name: 'model.completed', payload: { resource: { value: 100, source: 'ESTIMATED' } } }),
    ];
    const estimatedReport = buildUsageReadiness(estimated);
    expect(estimatedReport.verdict).toBe('no_data');
    expect(estimatedReport.verdict_reason).toBe('estimated_only');

    const tokenizer = [
      rec({ semantic_name: 'subagent.usage', payload: { resource: { value: 7, source: 'LOCAL_TOKENIZER' } } }),
    ];
    const tokenizerReport = buildUsageReadiness(tokenizer);
    expect(tokenizerReport.verdict).toBe('no_data');
    expect(tokenizerReport.verdict_reason).toBe('estimated_only');

    const unknown = [
      rec({
        semantic_name: 'model.completed',
        payload: {
          resource: { value: null, source: 'UNKNOWN' },
          usage_categories: categoriesWith({}),
        },
      }),
    ];
    const unknownReport = buildUsageReadiness(unknown);
    expect(unknownReport.verdict).toBe('no_data');
    expect(unknownReport.verdict_reason).toBe('unknown_only');
  });

  it('case 5: PROVIDER aggregate without categories -> aggregate_only with no_provider_categories gap', () => {
    const records = [
      rec({ semantic_name: 'model.completed', payload: { resource: { value: 42, source: 'PROVIDER' } } }),
    ];
    const report = buildUsageReadiness(records);
    expect(report.verdict).toBe('aggregate_only');
    expect(report.gaps).toContain('no_provider_categories');
    expect(report.gaps).not.toContain('no_provider_aggregate');
  });

  it('case 6: model and subagent families stay separate; cache records are labelled internal', () => {
    const records = [
      rec({ semantic_name: 'subagent.usage', payload: { resource: { value: 900, source: 'PROVIDER' } } }),
      rec({ semantic_name: 'model.completed', payload: { resource: { value: 100, source: 'PROVIDER' } } }),
      rec({ semantic_name: 'cache.hit', payload: {} }),
      rec({ semantic_name: 'cache.hit', payload: {} }),
      rec({ semantic_name: 'cache.hit', payload: {} }),
      rec({ semantic_name: 'cache.miss', payload: {} }),
    ];
    const report = buildUsageReadiness(records);
    expect(report.aggregate.subagent.by_source.PROVIDER.total).toBe(900);
    expect(report.aggregate.model.by_source.PROVIDER.total).toBe(100);
    expect(report.internal_cache).toEqual({
      hit: 3,
      miss: 1,
      scope: 'ukit_internal_lookup_not_provider_prompt_cache',
    });
    const numbers = collectNumbers(report);
    expect(numbers).not.toContain(1000);
    const text = renderUsageReadiness(report);
    expect(text).toContain('not a provider prompt cache');
  });

  it('case 7: shuffled input order gives byte-identical reports; input is never mutated', () => {
    const base = [
      rec({
        semantic_name: 'model.completed',
        payload: {
          usage_categories: categoriesWith({ output_tokens: { value: 50, source: 'PROVIDER' } }),
          resource: { value: 512, source: 'PROVIDER' },
        },
      }),
      rec({ semantic_name: 'subagent.usage', payload: { resource: { value: 900, source: 'PROVIDER' } } }),
      rec({ semantic_name: 'cache.hit', payload: {} }),
      rec({ semantic_name: 'cache.miss', payload: {} }),
    ];
    const before = JSON.parse(JSON.stringify(base));
    const reportA = JSON.stringify(buildUsageReadiness(base));
    const reportB = JSON.stringify(buildUsageReadiness(rotate1(base)));
    const reportC = JSON.stringify(buildUsageReadiness(swapPermutation(rotate1(base))));
    const reportFrozen = JSON.stringify(buildUsageReadiness(deepFreeze(JSON.parse(JSON.stringify(base)))));
    expect(reportA).toBe(reportB);
    expect(reportB).toBe(reportC);
    expect(reportC).toBe(reportFrozen);
    expect(JSON.parse(JSON.stringify(base))).toEqual(before);
  });

  it('case 8: degraded list capped at maxDegraded sorted by reason,file; truncated flag and gaps propagate', () => {
    const degraded = Array.from({ length: 60 }, (_, i) => {
      const reason = i === 0 ? 'a'.repeat(500) : `reason_${String((i * 7) % 60).padStart(2, '0')}`;
      return { reason, file: `seg-${String(i).padStart(3, '0')}-boot-A-writer-A.jsonl` };
    });
    const coverage = { corrupt_lines: 2, degraded };
    const report = buildUsageReadiness([], { coverage, truncated: true });
    expect(report.truncated).toBe(true);
    expect(report.coverage.degraded).toHaveLength(20);
    const truncatedReasons = degraded.map((entry) => ({ ...entry, reason: entry.reason.slice(0, 200) }));
    const sorted = truncatedReasons.sort(
      (a, b) => a.reason.localeCompare(b.reason) || a.file.localeCompare(b.file),
    );
    expect(report.coverage.degraded).toEqual(sorted.slice(0, 20));
    expect(report.coverage.degraded[0].reason).toHaveLength(200);
    expect(report.coverage.degraded_truncated).toBe(40);
    expect(report.gaps).toContain('scan_truncated');
    expect(report.gaps).toContain('store_coverage_degraded');

    const tighter = buildUsageReadiness([], { coverage, maxDegraded: 5 });
    expect(tighter.coverage.degraded).toHaveLength(5);
    expect(tighter.coverage.degraded_truncated).toBe(55);

    const scanCapped = buildUsageReadiness(
      [rec({ payload: {} }), rec({ payload: {} }), rec({ payload: {} })],
      { scanLimit: 2 },
    );
    expect(scanCapped.records_scanned).toBe(2);
    expect(scanCapped.truncated).toBe(true);
    expect(scanCapped.scan_limit).toBe(2);
    expect(scanCapped.gaps).toContain('scan_truncated');
    expect(renderUsageReadiness(scanCapped)).toContain('Records scanned: 2 (truncated at 2)');
  });

  it('case 9 (R-A): inherited source names like toString never touch Object.prototype buckets', () => {
    const before = Object.prototype.toString.records;
    const report = buildUsageReadiness([
      rec({ payload: { resource: { value: 7, source: 'toString' } } }),
      rec({ payload: { resource: { value: 9, source: 'PROVIDER' } } }),
    ]);
    expect(Object.prototype.toString.records).toBe(before);
    expect(report.aggregate.model.by_source.PROVIDER).toEqual({ records: 1, total: 9 });
    expect(Object.hasOwn(report.aggregate.model.by_source, 'toString')).toBe(false);
    expect(report.verdict).toBe('aggregate_only');
  });
});

describe('V5-19 #321 #331 every gap names its next action', () => {
  it('each reported gap has one action and the counts this scan observed, and the text report prints both', async () => {
    const report = await buildUsageReadiness([rec({ semantic_name: 'model.failed' }), rec({ semantic_name: 'cache.hit' })]);
    expect(report.gaps.length).toBeGreaterThan(2);
    expect(report.next_actions.map((a) => a.gap)).toEqual(report.gaps);
    for (const a of report.next_actions) {
      expect(a.action, a.gap).toEqual(expect.any(String));
      expect(a.observed, a.gap).toEqual(expect.any(String));
    }
    const text = renderUsageReadiness(report);
    for (const a of report.next_actions) {
      expect(text).toContain(`observed: ${a.observed}`);
      expect(text).toContain(`next: ${a.action}`);
    }
    const noRecords = await buildUsageReadiness([]);
    expect(noRecords.next_actions[0].observed).toContain('scanned 0 record(s)');
  });
});
