import { describe, expect, it } from 'vitest';
import { computeDuplicates } from '../../../scripts/audit/subagent-cost/duplicates.mjs';

const agent = (agentId, overrides = {}) => ({
  agentId,
  agentType: 'worker',
  turnId: 'session#1',
  promptTokensEst: 100,
  segments: [],
  ...overrides,
});
const corpus = (agents = [], calls = []) => ({ agents, calls, turns: [] });
const segment = (h, t = 100) => ({ h, t });
const heavyCall = (agentId, turnId = 'session#1') => ({
  agentId,
  turnId,
  depth: 1,
  input: 250_000,
  cacheRead: 0,
  cacheWrite: 0,
  output: 100,
  zero: false,
});

describe('computeDuplicates', () => {
  it('computes duplicate ratio and amplification from hand-counted corpus data', () => {
    const agents = ['a', 'b', 'c'].map((agentId) => agent(agentId, { segments: [segment('shared')] }));
    const calls = agents.map(({ agentId }) => ({
      agentId, depth: 1, input: 200, cacheRead: 50, cacheWrite: 0, output: 10, zero: false,
    }));

    const result = computeDuplicates(corpus(agents, calls));

    expect(result.amplification).toBe(2.5);
    expect(result.amplificationByType).toEqual({ worker: 2.5 });
    expect(result.duplicateRatio).toBe(2 / 3);
    expect(result.topRepeatedSegments).toEqual([
      { h: 'shared', t: 100, count: 3, agentTypes: ['worker'] },
    ]);
  });

  it('returns null amplification when all prompt estimates are unknown', () => {
    const result = computeDuplicates(corpus([
      agent('a', { promptTokensEst: null, segments: [segment('shared')] }),
      agent('b', { promptTokensEst: null, segments: [segment('shared')] }),
    ]));

    expect(result.amplification).toBeNull();
    expect(result.duplicateRatio).toBe(0.5);
  });

  it('splits duplicate tokens between same-turn and cross-turn occurrences', () => {
    const agents = [
      agent('a', { turnId: 'turn-1', segments: [segment('within'), segment('cross')] }),
      agent('b', { turnId: 'turn-1', segments: [segment('within')] }),
      agent('c', { turnId: 'turn-2', segments: [segment('cross')] }),
    ];

    const result = computeDuplicates(corpus(agents));

    expect(result.withinTurn).toEqual({ tokens: 100, ratio: 1 / 4 });
    expect(result.crossTurn).toEqual({ tokens: 100, ratio: 1 / 4 });
  });

  it('marks fewer than ten heavy calls inconclusive and shared heavy-turn prompts supported', () => {
    const agents = Array.from({ length: 10 }, (_, i) => agent(`agent-${i}`, {
      segments: [segment('shared')],
    }));
    const nineHeavyCalls = agents.slice(0, 9).map(({ agentId }) => heavyCall(agentId));
    expect(computeDuplicates(corpus(agents.slice(0, 9), nineHeavyCalls)).replayHypothesis.verdict)
      .toBe('inconclusive');

    const tenHeavyCalls = agents.map(({ agentId }) => heavyCall(agentId));
    expect(computeDuplicates(corpus(agents, tenHeavyCalls)).replayHypothesis.verdict)
      .toBe('supported');
  });

  it('handles an empty corpus without throwing', () => {
    const result = computeDuplicates(corpus());

    expect(result.duplicateRatio).toBeNull();
    expect(result.amplification).toBeNull();
    expect(result.topRepeatedSegments).toEqual([]);
  });
});
