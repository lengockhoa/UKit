import { describe, it, expect } from 'vitest';

import {
  planControlledRollout,
  ROLLOUT_ACTIONS,
} from '../../../src/core/observability/evaluation/experimentPlan.js';
import { SEAM_MIN_STAGE } from '../../../src/core/observability/rollout.js';

function passGate() {
  return {
    forbiddenFailures: 0,
    qualityDelta: 0.01,
    wallP50Delta: -2,
    wallP95Delta: -4,
    verdict: 'pass',
    comparable: true,
    envMismatch: [],
    reasons: ['gate:pass'],
  };
}

function optimizationWithEvidence() {
  return {
    decision: 'promoted',
    controlled_rollout: { evidence_refs: ['bench:run/abc', 'test:gate'] },
  };
}

describe('experimentPlan — controlled-rollout planner (GAP-c)', () => {
  it('pass verdict + evidence refs emits promote actions in stage-rank order over all 4 seams', () => {
    const { actions } = planControlledRollout({
      optimization: optimizationWithEvidence(),
      gate: passGate(),
    });
    const promotes = actions.filter((a) => a.type === 'promote');
    expect(actions.every((a) => ROLLOUT_ACTIONS.includes(a.type))).toBe(true);
    expect(promotes).toHaveLength(4);
    expect(promotes.map((a) => a.seam).sort()).toEqual(
      Object.keys(SEAM_MIN_STAGE).sort(),
    );
    expect(promotes.every((a) => a.requires_evidence_refs === true)).toBe(true);
    // stage-rank order: shadow unlocks first, canary, then default
    const stageRank = { shadow: 1, canary: 2, default: 3 };
    const ranks = promotes.map((a) => stageRank[a.stage]);
    expect([...ranks].sort((x, y) => x - y)).toEqual(ranks);
    expect(promotes.every((a) => a.stage === SEAM_MIN_STAGE[a.seam])).toBe(true);
  });

  it.each(['non-inferior', 'unknown'])(
    'verdict %s emits exactly one hold and zero promote actions',
    (verdict) => {
      const gate = { ...passGate(), verdict };
      const { actions } = planControlledRollout({
        optimization: optimizationWithEvidence(),
        gate,
      });
      expect(actions).toHaveLength(1);
      expect(actions[0].type).toBe('hold');
      expect(actions[0].reason).toBe(verdict);
      expect(actions.some((a) => a.type === 'promote')).toBe(false);
    },
  );

  it('pass + forbiddenFailures>0 emits kill, no promote (defensive: real gates verdict non-inferior first)', () => {
    // NOTE: fabricated gate — computeGateComparison verdict-order makes
    // forbiddenFailures>0 return 'non-inferior' before 'pass' is reachable;
    // the planner still defends against the shape.
    const gate = { ...passGate(), verdict: 'pass', forbiddenFailures: 3 };
    const { actions } = planControlledRollout({
      optimization: optimizationWithEvidence(),
      gate,
    });
    expect(actions[0]).toMatchObject({ type: 'kill', reason: 'forbidden-failures' });
    expect(actions.some((a) => a.type === 'promote')).toBe(false);
  });

  it('non-pass + forbiddenFailures>0 prepends kill before hold', () => {
    const gate = { ...passGate(), verdict: 'non-inferior', forbiddenFailures: 2 };
    const { actions } = planControlledRollout({
      optimization: optimizationWithEvidence(),
      gate,
    });
    expect(actions[0]).toMatchObject({ type: 'kill', reason: 'forbidden-failures' });
    expect(actions[1]).toMatchObject({ type: 'hold', reason: 'non-inferior' });
    expect(actions).toHaveLength(2);
  });

  it('pass but missing controlled_rollout.evidence_refs → hold missing-controlled-rollout-evidence', () => {
    for (const opt of [
      { decision: 'promoted' },
      { decision: 'promoted', controlled_rollout: {} },
      { decision: 'promoted', controlled_rollout: { evidence_refs: [] } },
    ]) {
      const { actions } = planControlledRollout({ optimization: opt, gate: passGate() });
      expect(actions).toHaveLength(1);
      expect(actions[0]).toMatchObject({
        type: 'hold',
        reason: 'missing-controlled-rollout-evidence',
      });
    }
  });

  it('malformed gate ({}) throws TypeError', () => {
    expect(() =>
      planControlledRollout({ optimization: optimizationWithEvidence(), gate: {} }),
    ).toThrow(TypeError);
    expect(() => planControlledRollout({ optimization: optimizationWithEvidence() })).toThrow(
      TypeError,
    );
  });

  it('abort:true + pass verdict → kill abort-requested, no promote', () => {
    const { actions } = planControlledRollout({
      optimization: optimizationWithEvidence(),
      gate: passGate(),
      abort: true,
    });
    expect(actions[0]).toMatchObject({ type: 'kill', reason: 'abort-requested' });
    expect(actions.some((a) => a.type === 'promote')).toBe(false);
  });

  it('result is frozen and module performs no mutation', () => {
    const { actions } = planControlledRollout({
      optimization: optimizationWithEvidence(),
      gate: passGate(),
    });
    expect(Object.isFrozen(actions)).toBe(true);
    expect(() => actions.push({ type: 'kill' })).toThrow();
  });
});
