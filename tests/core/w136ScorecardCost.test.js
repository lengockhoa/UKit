// @test-size small
import { describe, expect, it } from 'vitest';
import { applyPruningRule, emitExperimentScorecard } from '../../src/core/experiments/scorecard.js';

const cell = (task, arm, scores, extra = {}) => scores.map((score, i) => ({ task, arm, rep: i, valid: true, probesPass: true, score, ...extra }));

describe('V5-15 the scorecard counts launch, verification, review and rework cost', () => {
  // V5-15 #203
  it('the card carries quality, rework, latency and call deltas, coerced to numbers and defaulting to zero', () => {
    const c = emitExperimentScorecard({ experimentId: 'e', verdict: 'neutral', deltas: { quality: '1', rework: -2, latency: 350, calls: 3 } });
    expect(c.deltas).toEqual({ quality: 1, rework: -2, latency: 350, calls: 3 });
    expect(emitExperimentScorecard({ experimentId: 'e', verdict: 'neutral' }).deltas).toEqual({ quality: 0, rework: 0, latency: 0, calls: 0 });
  });

  // V5-15 #203
  it('the pruning cells report median tokens, cost and duration per arm from valid runs only', () => {
    const rs = [
      ...cell('t', 'C', [5, 5], { tokens: 100, costUsd: 0.1, durationMs: 1000 }),
      { task: 't', arm: 'C', rep: 9, valid: false, probesPass: false, score: null, tokens: 99999, costUsd: 9, durationMs: 99999 },
      ...cell('t', 'B', [5, 5], { tokens: 300, costUsd: 0.3, durationMs: 3000 }),
      ...cell('t', 'A', [5, 5]),
    ];
    const r = applyPruningRule(rs);
    expect(r.perTask.t.cells.C).toMatchObject({ medianTokens: 100, medianCostUsd: 0.1, medianDurationMs: 1000 });
    expect(r.perTask.t.cells.B).toMatchObject({ medianTokens: 300, medianCostUsd: 0.3, medianDurationMs: 3000 });
    expect(r.perTask.t.cells.A).toMatchObject({ medianTokens: null, medianDurationMs: null });
  });

  // V5-15 #204 #193
  it('a larger, costlier arm is not chosen over the smallest one unless it clears the quality margin', () => {
    const rs = [
      ...cell('t', 'C', [6, 6], { tokens: 100 }), ...cell('t', 'B', [7, 7], { tokens: 400 }), ...cell('t', 'A', [7, 7], { tokens: 900 }),
    ];
    expect(applyPruningRule(rs).winner).toBe('C');
    const clear = [...cell('t', 'C', [4, 4]), ...cell('t', 'B', [7, 7]), ...cell('t', 'A', [7, 7])];
    expect(applyPruningRule(clear).winner).toBe('B');
  });

  // V5-15 #193
  it('a net-gain without scored fixtures and arms is not promotable, so extra machinery stays disabled', () => {
    const c = emitExperimentScorecard({ experimentId: 'e', verdict: 'net-gain', deltas: { latency: -500 } });
    expect(c).toMatchObject({ promotionEligible: false, disposition: 'stay-disabled', unscored: ['fixtureIds', 'armAssignment', 'armScores'] });
  });
});
