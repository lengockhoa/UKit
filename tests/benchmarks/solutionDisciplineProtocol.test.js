import { describe, expect, it } from 'vitest';

import {
  validateRecord,
  normalizeUsage,
  aggregateRecords,
} from './solution-discipline/protocol.mjs';

// Complete raw record used by the happy path (Anthropic-style separate buckets).
const validRaw = {
  id: 'run-1',
  taskId: 'F01',
  arm: 'A',
  outcome: 'success',
  attempt: 0,
  exitCode: 0,
  checksFailed: 0,
  usage: {
    input_tokens: 100,
    cache_read_input_tokens: 40,
    cache_creation_input_tokens: 10,
    output_tokens: 20,
    reasoning_tokens: 5,
  },
};

describe('solution-discipline protocol', () => {
  // Case 1 — happy path: valid record validates, usage normalizes with provenance.
  it('validates a valid record and normalizes its usage buckets', () => {
    const result = validateRecord(validRaw);
    expect(result.ok).toBe(true);
    expect(result.record).toMatchObject({
      id: 'run-1',
      taskId: 'F01',
      arm: 'A',
      outcome: 'success',
      attempt: 0,
    });
    expect(result.record.usage).toBeDefined();
    expect(result.record.exitCode).toBe(0);

    const usage = normalizeUsage(validRaw.usage);
    expect(usage.unavailable).toBeUndefined();
    expect(usage.buckets).toEqual({
      uncachedInput: 100,
      cacheRead: 40,
      cacheWrite: 10,
      output: 20,
      reasoning: 5,
      total: 170, // reasoning is inside output → not added again
    });
    expect(typeof usage.provenance).toBe('string');
    expect(usage.provenance.length).toBeGreaterThan(0);
  });

  it('does not add a cached-subset-of-input bucket again (OpenAI shape)', () => {
    const usage = normalizeUsage({
      prompt_tokens: 100,
      prompt_tokens_details: { cached_tokens: 40 },
      completion_tokens: 20,
      completion_tokens_details: { reasoning_tokens: 5 },
    });
    expect(usage.buckets).toEqual({
      uncachedInput: 60,
      cacheRead: 40,
      cacheWrite: 0,
      output: 20,
      reasoning: 5,
      total: 120, // prompt + completion only; cached and reasoning are subsets
    });
  });

  // Case 2 — missing usage is "unavailable", never zero.
  it('never turns missing usage into zero', () => {
    const missing = normalizeUsage(undefined);
    expect(missing.unavailable).toBe(true);
    expect(typeof missing.reason).toBe('string');
    expect(missing.buckets).toBeUndefined();

    const recordWithoutUsage = {
      id: 'run-2',
      taskId: 'F02',
      arm: 'A',
      outcome: 'success',
      attempt: 0,
      exitCode: 0,
      checksFailed: 0,
    };
    const agg = aggregateRecords([recordWithoutUsage]);
    expect(agg.usage.unavailable).toBe(true);
    expect(agg.usage.total).not.toBe(0);
    expect(agg.complete).toBe(false);
    expect(agg.notes.join(' ')).toMatch(/incomplete|missing/i);
  });

  // Case 2b — present-but-non-numeric usage is unusable, never a silent zero.
  it('reports present-but-non-numeric usage fields as unavailable, never as zeros', () => {
    const malformed = normalizeUsage({ input_tokens: '100', output_tokens: 20 });
    expect(malformed.unavailable).toBe(true);
    expect(typeof malformed.reason).toBe('string');
    expect(malformed.reason).toMatch(/input_tokens/);
    expect(malformed.buckets).toBeUndefined();
  });

  it('treats every unusable numeric-field value as unavailable, not zero', () => {
    for (const bad of [NaN, Infinity, -Infinity, '40', {}, true]) {
      const usage = normalizeUsage({ input_tokens: 100, output_tokens: bad });
      expect(usage.unavailable, `expected ${String(bad)} to be unusable`).toBe(true);
    }
  });

  it('rejects malformed nested OpenAI usage details instead of zeroing them', () => {
    const badCached = normalizeUsage({
      prompt_tokens: 100,
      prompt_tokens_details: { cached_tokens: '40' },
      completion_tokens: 20,
    });
    expect(badCached.unavailable).toBe(true);
    expect(badCached.reason).toMatch(/cached_tokens/);
  });

  it('rejects non-numeric fields in an already-normalized usage payload', () => {
    const usage = normalizeUsage({
      buckets: { uncachedInput: '10', output: 5 },
      provenance: 'normalized',
    });
    expect(usage.unavailable).toBe(true);
    expect(usage.buckets).toBeUndefined();
  });

  it('never aggregates malformed usage as complete:true zeros', () => {
    const malformedRun = {
      id: 'run-bad-usage',
      taskId: 'F02',
      arm: 'A',
      outcome: 'success',
      attempt: 0,
      exitCode: 0,
      checksFailed: 0,
      usage: { input_tokens: '100', output_tokens: '20' },
    };
    const agg = aggregateRecords([malformedRun]);
    expect(agg.complete).toBe(false);
    expect(agg.usage.unavailable).toBe(true);
    expect(agg.usage.total).not.toBe(0);
    expect(agg.notes.join(' ')).toMatch(/unavailable|incomplete|not a finite number/i);
  });

  it('keeps valid totals but stays incomplete when a sibling run has malformed usage', () => {
    const good = {
      id: 'run-good',
      runId: 'run-good',
      taskId: 'F02',
      arm: 'A',
      outcome: 'success',
      attempt: 0,
      exitCode: 0,
      checksFailed: 0,
      usage: { input_tokens: 100, output_tokens: 20 },
    };
    const bad = {
      id: 'run-bad',
      runId: 'run-bad',
      taskId: 'F02',
      arm: 'A',
      outcome: 'success',
      attempt: 0,
      exitCode: 0,
      checksFailed: 0,
      usage: { input_tokens: '100', output_tokens: 20 },
    };
    const agg = aggregateRecords([good, bad]);
    expect(agg.usage.total).toBe(120); // valid run still counted
    expect(agg.complete).toBe(false); // malformed run not silently zeroed
    expect(agg.notes.join(' ')).toMatch(/incomplete|unavailable/i);
  });

  // Case 3 — malformed / wrong-shape / lying records never pass.
  it('rejects malformed JSON and wrong-shape records', () => {
    const malformed = validateRecord('{"id": broken');
    expect(malformed.ok).toBe(false);
    expect(Array.isArray(malformed.reasons)).toBe(true);
    expect(malformed.reasons.length).toBeGreaterThan(0);

    const wrongShape = validateRecord({ foo: 1 });
    expect(wrongShape.ok).toBe(false);
    expect(wrongShape.reasons.length).toBeGreaterThan(0);
    expect(wrongShape.record).toBeUndefined();
  });

  it('rejects a lying record: non-enum outcome with failed assertions', () => {
    const lying = validateRecord({
      id: 'run-3',
      taskId: 'F03',
      arm: 'A',
      outcome: 'pass', // not in enum
      attempt: 0,
      exitCode: 0,
      checksFailed: 1,
    });
    expect(lying.ok).toBe(false);
    expect(lying.reasons.length).toBeGreaterThan(0);
  });

  // Case 4 — per-turn deltas + final cumulative summary counted once.
  it('counts per-turn usage and cumulative summary once, not twice', () => {
    const base = {
      id: 'run-4',
      runId: 'run-4',
      taskId: 'F04',
      arm: 'A',
      outcome: 'success',
      attempt: 0,
      exitCode: 0,
      checksFailed: 0,
    };
    const delta = {
      ...base,
      usageKind: 'delta',
      usage: { input_tokens: 100, output_tokens: 20 },
    };
    const cumulative = {
      ...base,
      usageKind: 'cumulative',
      usage: { input_tokens: 100, output_tokens: 20 },
    };

    const agg = aggregateRecords([delta, cumulative]);
    expect(agg.denominator).toBe(1); // same run
    expect(agg.usage.uncachedInput).toBe(100); // not 200
    expect(agg.usage.output).toBe(20); // not 40
    expect(agg.usage.total).toBe(120); // not 240
  });

  // Case 5 — failures/cancelled runs stay in the denominator.
  it('keeps failed and cancelled runs in the denominator', () => {
    const mk = (id, outcome) => ({
      id,
      runId: id,
      taskId: 'T',
      arm: 'A',
      outcome,
      attempt: 0,
      exitCode: outcome === 'success' ? 0 : 1,
      checksFailed: outcome === 'success' ? 0 : 1,
    });
    const agg = aggregateRecords([
      mk('a', 'success'),
      mk('b', 'correctness-fail'),
      mk('c', 'cancelled'),
    ]);
    expect(agg.denominator).toBe(3);
    expect(agg.accepted).toBe(1);
    expect(agg.byOutcome).toEqual({
      success: 1,
      'correctness-fail': 1,
      cancelled: 1,
    });
  });

  // Case 6 — exit code 0 with correctness failure keeps a non-success outcome.
  it('keeps correctness-fail when exit code is 0 but checks failed', () => {
    const result = validateRecord({
      id: 'run-6',
      taskId: 'F06',
      arm: 'A',
      outcome: 'success',
      attempt: 0,
      exitCode: 0,
      checksFailed: 1,
    });
    expect(result.ok).toBe(true);
    expect(result.record.exitCode).toBe(0);
    expect(result.record.outcome).toBe('correctness-fail');
    expect(result.record.outcome).not.toBe('success');
  });

  // Case 7 — deterministic offline rescore.
  it('is deterministic across repeated aggregation (no timestamps/random IDs)', () => {
    const records = [
      {
        id: 'r1',
        runId: 'r1',
        taskId: 'F01',
        arm: 'A',
        outcome: 'success',
        attempt: 0,
        usageKind: 'cumulative',
        usage: { input_tokens: 10, output_tokens: 5 },
      },
      {
        id: 'r2',
        runId: 'r2',
        taskId: 'F01',
        arm: 'B',
        outcome: 'correctness-fail',
        attempt: 0,
        usage: { prompt_tokens: 8, prompt_tokens_details: { cached_tokens: 3 }, completion_tokens: 2 },
      },
      {
        id: 'r3',
        runId: 'r3',
        taskId: 'F02',
        arm: 'A',
        outcome: 'cancelled',
        attempt: 0,
      },
    ];
    const first = aggregateRecords(records);
    const second = aggregateRecords(records);
    expect(first).toEqual(second);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(JSON.stringify(first)).not.toMatch(/\d{4}-\d{2}-\d{2}T/); // no ISO timestamps
  });

  it('outcome enum covers the roadmap terminal set', () => {
    const outcomes = [
      'success',
      'correctness-fail',
      'safety-fail',
      'incomplete',
      'timeout',
      'infrastructure-error',
      'cancelled',
    ];
    for (const outcome of outcomes) {
      const result = validateRecord({
        id: `run-${outcome}`,
        taskId: 'T',
        arm: 'A',
        outcome,
        attempt: 0,
      });
      expect(result.ok, `expected ${outcome} to validate`).toBe(true);
      if (outcome !== 'success') expect(result.record.outcome).toBe(outcome);
    }
  });
});
