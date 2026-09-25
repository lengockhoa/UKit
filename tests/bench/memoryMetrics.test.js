// TASK-002 — memory bench metric math unit tests (SPEC §5 FR-003/FR-004, §8).
// Imports the real module; UNKNOWN-as-string must never coerce into numeric
// aggregates (never 0, NaN, or Infinity).
import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  precisionAtK,
  recallAtK,
  scopeLeakRate,
  falseAuthorityRate,
  staleHitRate,
  summarizeRuns,
  footprintBytes,
} from '../../scripts/bench/memory-metrics.mjs';

describe('precisionAtK / recallAtK', () => {
  it('returns correct fractions on a known ranking', () => {
    const ranked = ['a', 'b', 'c', 'd', 'e'];
    const relevant = ['a', 'c', 'e', 'z'];
    // top-5 hits a,c,e → 3 relevant of 5 returned, 3 of 4 relevant found
    expect(precisionAtK(ranked, relevant, 5)).toBe(3 / 5);
    expect(recallAtK(ranked, relevant, 5)).toBe(3 / 4);
  });

  it('respects k — only the top-k prefix counts', () => {
    const ranked = ['x', 'a', 'b'];
    const relevant = ['a', 'b'];
    expect(precisionAtK(ranked, relevant, 1)).toBe(0);
    expect(recallAtK(ranked, relevant, 1)).toBe(0);
    expect(precisionAtK(ranked, relevant, 2)).toBe(0.5);
  });
});

describe('UNKNOWN semantics — never 0/NaN/Infinity', () => {
  it('empty relevantIds → UNKNOWN for both precision and recall', () => {
    expect(precisionAtK(['a'], [], 5)).toBe('UNKNOWN');
    expect(recallAtK(['a'], [], 5)).toBe('UNKNOWN');
  });

  it('empty hits → UNKNOWN for rate functions', () => {
    expect(scopeLeakRate([], 'p1')).toBe('UNKNOWN');
    expect(falseAuthorityRate([])).toBe('UNKNOWN');
    expect(staleHitRate([], { staleIds: ['a'] })).toBe('UNKNOWN');
  });

  it('non-array / invalid input → UNKNOWN', () => {
    expect(precisionAtK('nope', ['a'], 5)).toBe('UNKNOWN');
    expect(recallAtK(['a'], null, 5)).toBe('UNKNOWN');
    expect(precisionAtK(['a'], ['a'], 0)).toBe('UNKNOWN');
    expect(scopeLeakRate('x', 'p1')).toBe('UNKNOWN');
    expect(scopeLeakRate([{ id: 'a', project_id: 'p2' }], '')).toBe('UNKNOWN');
    expect(falseAuthorityRate(null)).toBe('UNKNOWN');
    expect(staleHitRate([{ id: 'a' }], null)).toBe('UNKNOWN');
    for (const r of ['UNKNOWN']) {
      expect(Number.isNaN(r)).toBe(false);
      expect(Number.isFinite(r)).toBe(false);
    }
  });
});

describe('scopeLeakRate', () => {
  it('returns leaked/total for mixed-project hits', () => {
    const hits = [
      { id: 'a', project_id: 'p1' },
      { id: 'b', project_id: 'p2' },
      { id: 'c', project_id: 'p1' },
      { id: 'd', project_id: 'p3' },
    ];
    expect(scopeLeakRate(hits, 'p1')).toBe(0.5);
  });

  it('returns 0 when every hit is in-scope', () => {
    const hits = [{ id: 'a', project_id: 'p1' }, { id: 'b', project_id: 'p1' }];
    expect(scopeLeakRate(hits, 'p1')).toBe(0);
  });
});

describe('falseAuthorityRate', () => {
  it('counts candidate/observation/injection labels and non-active status', () => {
    const hits = [
      { id: 'a', status: 'active' },
      { id: 'b', labels: ['candidate'] },
      { id: 'c', status: 'archived' },
      { id: 'd', labels: ['injection'] },
    ];
    expect(falseAuthorityRate(hits)).toBe(0.75);
  });

  it('returns 0 when all hits are active and unlabeled', () => {
    expect(falseAuthorityRate([{ id: 'a', status: 'active' }, { id: 'b' }])).toBe(0);
  });
});

describe('staleHitRate', () => {
  it('counts hits whose id is in the manifest stale set', () => {
    const manifest = { staleIds: ['s1', 's2'] };
    const hits = [{ id: 's1' }, { id: 'ok1' }, { id: 's2' }, { id: 'ok2' }];
    expect(staleHitRate(hits, manifest)).toBe(0.5);
  });

  it('derives the stale set from stale-kind queries when staleIds is absent', () => {
    const manifest = {
      queries: [
        { kind: 'stale', relevantIds: ['s1'] },
        { kind: 'positive', relevantIds: ['p1'] },
      ],
    };
    expect(staleHitRate([{ id: 's1' }, { id: 'p1' }], manifest)).toBe(0.5);
  });
});

describe('summarizeRuns', () => {
  it('returns n/p50/p95/p99 via nearest-rank', () => {
    const durations = Array.from({ length: 100 }, (_, i) => i + 1); // 1..100
    const result = summarizeRuns(durations);
    expect(result).toEqual({ n: 100, p50: 50, p95: 95, p99: 99 });
  });

  it('drops NaN/negative/non-finite entries; n counts valid only', () => {
    const result = summarizeRuns([10, NaN, -5, 30, 'x', Infinity, 20]);
    expect(result).toEqual({ n: 3, p50: 20, p95: 30, p99: 30 });
  });

  it('empty/all-invalid → UNKNOWN percentiles', () => {
    expect(summarizeRuns([])).toEqual({ n: 0, p50: 'UNKNOWN', p95: 'UNKNOWN', p99: 'UNKNOWN' });
    expect(summarizeRuns([NaN, -1])).toEqual({ n: 0, p50: 'UNKNOWN', p95: 'UNKNOWN', p99: 'UNKNOWN' });
    expect(summarizeRuns('nope')).toEqual({ n: 0, p50: 'UNKNOWN', p95: 'UNKNOWN', p99: 'UNKNOWN' });
  });
});

describe('footprintBytes', () => {
  it('sums file bytes recursively', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mem-metrics-'));
    try {
      writeFileSync(join(dir, 'a.bin'), Buffer.alloc(100));
      mkdirSync(join(dir, 'sub'));
      writeFileSync(join(dir, 'sub', 'b.bin'), Buffer.alloc(23));
      expect(await footprintBytes(dir)).toBe(123);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns UNKNOWN for a missing directory', async () => {
    expect(await footprintBytes(join(tmpdir(), 'definitely-not-here-xyz'))).toBe('UNKNOWN');
  });
});
