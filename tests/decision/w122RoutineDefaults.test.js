// @test-size small
// V5-18/V5-19 #11: decide routine reversible details with established defaults and eligible Unic Decision recommendations.
import { describe, it, expect } from 'vitest';
import { decideAcceptance, resolveAcceptPolicy } from '../../src/decision/accept.js';
import { DECISION_REGISTRY } from '../../src/decision/registry.js';

const KEY = 'route.intent-kind.v1';
const CANDS = ['informational', 'mutation', 'investigation', 'review', 'delivery'];
const ans = (over = {}) => ({ status: 'accepted', answers: [{ decisionKey: KEY, value: 'review', confidence: 0.95, validationStatus: 'valid', ...over }] });
const on = resolveAcceptPolicy({ decisionPlane: { enabled: true, accept: { enabled: true } } }, 'canary');
const run = (result, extra = {}) => decideAcceptance({ decisionKey: KEY, deterministicValue: 'mutation', candidates: CANDS, result, policy: on, ...extra });

describe('established defaults stay in force unless a recommendation is eligible', () => {
  // V5-18 #11 / V5-19 #11
  it('the deterministic default wins by default: accept is off unless the owner enables it on a canary or default stage', () => {
    const cfg = { decisionPlane: { enabled: true, accept: { enabled: true } } };
    expect(resolveAcceptPolicy({}, 'default').enabled).toBe(false);
    expect(resolveAcceptPolicy(cfg, 'shadow').enabled).toBe(false);
    expect(resolveAcceptPolicy(cfg, 'canary').enabled).toBe(true);
    const off = decideAcceptance({ decisionKey: KEY, deterministicValue: 'mutation', candidates: CANDS, result: ans(), policy: resolveAcceptPolicy({}, 'default') });
    expect(off).toMatchObject({ applied: false, value: 'mutation', reason: 'accept-disabled' });
  });

  // V5-18 #11 / V5-19 #11
  it('an unavailable, invalid, off-candidate or unconfident recommendation leaves the default untouched', () => {
    const cases = [
      [null, 'unavailable'],
      [{ status: 'timeout' }, 'unavailable'],
      [ans({ validationStatus: 'invalid' }), 'invalid-answer'],
      [ans({ value: 'deploy-prod' }), 'off-candidate'],
      [ans({ confidence: 0.79 }), 'low-confidence'],
    ];
    for (const [result, reason] of cases) {
      const o = run(result);
      expect(o, reason).toMatchObject({ applied: false, value: 'mutation', reason });
    }
  });

  // V5-18 #11 / V5-19 #11
  it('an uncalibrated model-stated confidence never crosses the threshold', () => {
    expect(run(ans({ calibration: 'uncalibrated', confidence: 0.99 }))).toMatchObject({ applied: false, value: 'mutation', reason: 'uncalibrated' });
  });
});

describe('eligible recommendations are applied for routine reversible choices', () => {
  // V5-18 #11 / V5-19 #11
  it('a valid in-candidate answer at or above the threshold is applied and the receipt names both values', () => {
    const o = run(ans({ confidence: 0.8 }));
    expect(o).toMatchObject({ applied: true, value: 'review', reason: null });
    expect(o.receipt).toMatchObject({ previousValue: 'mutation', appliedValue: 'review', confidence: 0.8, threshold: 0.8 });
  });

  // V5-18 #11 / V5-19 #11
  it('a safety guard can still veto an otherwise eligible recommendation', () => {
    expect(run(ans(), { guard: (v) => v !== 'review' })).toMatchObject({ applied: false, value: 'mutation', reason: 'guard-blocked' });
    expect(run(ans(), { guard: (v) => v === 'review' })).toMatchObject({ applied: true, value: 'review' });
  });

  // V5-18 #11 / V5-19 #11
  it('a saved owner preference settles a genuine tie without asking again, otherwise the owner gets one simple choice', () => {
    const probabilities = { review: 0.41, mutation: 0.4, informational: 0.05, investigation: 0.07, delivery: 0.07 };
    const tied = ans({ confidence: undefined, probabilities });
    const asked = run(tied);
    expect(asked).toMatchObject({ applied: false, reason: 'equivalent-options', value: 'mutation' });
    expect(asked.choice.options[0]).toMatchObject({ recommended: true });
    const saved = run(tied, { policy: { ...on, preferences: { [KEY]: 'mutation' } } });
    expect(saved).toMatchObject({ applied: true, value: 'mutation', reason: 'saved-preference' });
  });
});

describe('only reversible decision kinds are eligible to be applied', () => {
  // V5-18 #11 / V5-19 #11
  it('exactly the reversible routing key is applyClass apply and every other decision is advisory', () => {
    const applied = DECISION_REGISTRY.filter((e) => e.applyClass === 'apply').map((e) => e.decisionKey);
    expect(applied).toEqual([KEY]);
    expect(DECISION_REGISTRY.length).toBeGreaterThan(5);
    for (const e of DECISION_REGISTRY.filter((x) => x.decisionKey !== KEY)) expect(e.applyClass, e.decisionKey).toBe('advisory');
  });

});
