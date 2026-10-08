import { describe, expect, it } from 'vitest';
import { computeMetrics, percentile } from '../../../scripts/audit/subagent-cost/metrics.mjs';

const emptyCorpus = (overrides = {}) => ({
  calls: [], turns: [], agents: [],
  stats: { files: 0, lines: 0, malformed: 0, zeroUsage: 0, dupIds: 0, missingMeta: 0, noParent: 0, unattributed: 0 },
  ...overrides,
});

const call = (id, values = {}) => ({
  id, sessionId: 's1', turnId: 's1#1', agentId: null, agentType: null,
  depth: 0, model: null, ts: 1, latencyMs: null,
  input: 0, cacheRead: 0, cacheWrite: 0, output: 0, zero: false,
  ...values,
});

describe('subagent-cost metrics', () => {
  it('computes main/sub shares and cache rates from a hand-built corpus', () => {
    const result = computeMetrics(emptyCorpus({ calls: [
      call('m1', { input: 100, cacheRead: 50, cacheWrite: 10, output: 20 }),
      call('a1', { agentId: 'a1', agentType: 'local-fix', depth: 1, input: 30, cacheRead: 10, output: 5 }),
      call('a2', { agentId: 'a2', agentType: 'local-fix', depth: 1, input: 20, output: 5 }),
    ] }));
    expect(result.totals.main.inputSide).toBe(160);
    expect(result.totals.sub.inputSide).toBe(60);
    expect(result.share.subOfInputSide).toBeCloseTo(60 / 220);
    expect(result.share.subOfUncached).toBeCloseTo(50 / 160);
    expect(result.cache.sub.hitRate).toBeCloseTo(10 / 60);
    expect(result.cache.main.hitRate).toBeCloseTo(50 / 160);
    expect(result.cache.byType['local-fix'].hitRate).toBeCloseTo(10 / 60);
  });

  it('returns null shares and percentiles for empty inputs without throwing', () => {
    const result = computeMetrics(emptyCorpus());
    expect(result.share).toEqual({ subOfInputSide: null, subOfUncached: null, subOfOutput: null, subOfCalls: null });
    expect(result.perTask.p50Calls).toBeNull();
    expect(result.perTask.p90Calls).toBeNull();
    expect(result.perTask.p90Tokens).toBeNull();
    expect(result.perTask.p99Tokens).toBeNull();
    expect(result.fanout.p90).toBeNull();
    expect(result.heavyCalls.share).toBeNull();
    expect(result.topAgents).toEqual([]);
    expect(result.topTurns).toEqual([]);
    expect(result.tokenFlow).toEqual([]);
    expect(result.byType).toEqual({});
    expect(result.byDepth).toEqual({});
    expect(result.byModel).toEqual({});
    expect(result.cache.sub.hitRate).toBeNull();
    expect(result.nPlusOne).toEqual({ count: 0, turnIds: [] });
    expect(result.retryLoops).toEqual({ count: 0, turnIds: [] });
    expect(result.loops).toEqual({ count: 0, turnIds: [] });
    expect(result.heavyCalls.count).toBe(0);
    expect(result.fanout.max).toBe(0);
    expect(result.perTask.tasks).toBe(0);
    expect(result.perTask.avgCalls).toBeNull();
    expect(result.perTask.avgSubAgents).toBeNull();
    expect(result.totals.main).toEqual({ calls: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, uncached: 0, inputSide: 0 });
    expect(result.totals.sub).toEqual({ calls: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, uncached: 0, inputSide: 0 });
    expect(result.cache.byType).toEqual({});
    expect(result.cache.main.hitRate).toBeNull();
    expect(result.topTurns).toEqual([]);
    expect(result.share.subOfInputSide).toBeNull();
    expect(result.share.subOfUncached).toBeNull();
    expect(result.share.subOfOutput).toBeNull();
    expect(result.share.subOfCalls).toBeNull();
    expect(result.heavyCalls.byType).toEqual({});
    expect(result.heavyCalls.bySession).toEqual({});
    expect(result.fanout.histogram).toEqual({});
    expect(result.perTask.p50Tokens).toBeNull();
    expect(result.perTask.p99Calls).toBeNull();
    expect(result.perTask.p99Tokens).toBeNull();
    expect(result.byType).not.toHaveProperty('unknown');
    expect(percentile([], 0.5)).toBeNull();
  });

  it('excludes zero-flagged calls from call counts and token totals', () => {
    const result = computeMetrics(emptyCorpus({ calls: [
      call('real', { input: 7, output: 2 }),
      call('zero', { input: 999, output: 999, zero: true }),
    ] }));
    expect(result.totals.main.calls).toBe(1);
    expect(result.totals.main.input).toBe(7);
    expect(result.totals.main.output).toBe(2);
  });

  it('detects sequential small-prompt N+1, retries, and repeated-type loops per turn', () => {
    const agents = [1, 2, 3, 4, 5].map((n) => ({
      agentId: `a${n}`, sessionId: 's1', turnId: 's1#1', agentType: 'worker',
      descriptionHash: `d${n}`, toolUseId: null, depth: 1, parentAgentId: null,
      metaModel: null, hasMeta: true, promptHash: n < 3 ? 'same' : `p${n}`,
      promptTokensEst: 100, segments: [], finalTokensEst: null, finalRefRatio: null,
      firstTs: n * 10, lastTs: n * 10 + 5,
    }));
    const result = computeMetrics(emptyCorpus({ agents }));
    expect(result.nPlusOne.turnIds).toContain('s1#1');
    expect(result.retryLoops.turnIds).toContain('s1#1');
    expect(result.loops.turnIds).toContain('s1#1');
    const clean = computeMetrics(emptyCorpus({ agents: agents.slice(2, 4).map((a, i) => ({ ...a, turnId: 's1#clean', promptHash: `clean${i}` })) }));
    expect(clean.nPlusOne.turnIds).not.toContain('s1#clean');
  });

  it('counts heavy calls at the inclusive inputSide boundary with an output cap', () => {
    const result = computeMetrics(emptyCorpus({ calls: [
      call('boundary', { agentId: 'a', agentType: 'worker', depth: 1, input: 250000, output: 2000 }),
      call('below', { agentId: 'b', agentType: 'worker', depth: 1, input: 249999, output: 2000 }),
      call('tooMuchOutput', { agentId: 'c', agentType: 'worker', depth: 1, input: 250000, output: 2001 }),
    ] }));
    expect(result.heavyCalls.count).toBe(1);
  });

  it('uses nearest-rank percentiles and orders top agents by uncached tokens', () => {
    expect(percentile([10, 1, 2, 3, 4, 5, 6, 7, 8, 9], 0.5)).toBe(5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9);
    const agents = Array.from({ length: 22 }, (_, i) => ({ agentId: `a${i}`, agentType: 'worker', turnId: 's1#1' }));
    const calls = agents.map((agent, i) => call(`c${i}`, {
      agentId: agent.agentId, agentType: 'worker', depth: 1, input: i + 1,
    }));
    const result = computeMetrics(emptyCorpus({ agents, calls }));
    expect(result.topAgents).toHaveLength(20);
    expect(result.topAgents[0].uncached).toBe(22);
    expect(result.topAgents[0].agentId).toBe('a21');
    expect(result.topAgents[0].uncached).toBeGreaterThanOrEqual(result.topAgents[1].uncached);
  });
});
