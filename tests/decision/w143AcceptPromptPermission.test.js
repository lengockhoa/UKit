// @test-size small
import { describe, expect, it } from 'vitest';
import {
  ACCEPT_DECISION_KEYS, decideAcceptance, resolveAcceptPolicy,
} from '../../src/decision/accept.js';

const KEY = 'route.intent-kind.v1';
const CANDS = ['informational', 'mutation', 'investigation'];
const policy = (accept = {}, stage = 'canary', extra = {}) =>
  resolveAcceptPolicy({ decisionPlane: { accept: { enabled: true, ...accept }, ...extra } }, stage);
const answer = (probabilities, value = 'mutation', extra = {}) => ({
  status: 'accepted',
  contractVersion: 'c-7',
  observedModel: 'm-x',
  answers: [{ decisionKey: KEY, validationStatus: 'valid', value, probabilities, confidence: probabilities[value], ...extra }],
});
const CLEAR = answer({ mutation: 0.95, investigation: 0.03, informational: 0.02 });
const TIE = answer({ mutation: 0.48, investigation: 0.46, informational: 0.06 });
const run = (over = {}) => decideAcceptance({ decisionKey: KEY, deterministicValue: 'informational', candidates: CANDS, policy: policy(), result: CLEAR, ...over });

describe('V5-03 prompt and permission acceptance behaviour', () => {
  // V5-03 #181
  it('current effect: a clear recommendation is applied automatically while a genuine tie becomes one simple choice with the difference', () => {
    expect(run()).toMatchObject({ applied: true, value: 'mutation', reason: null });
    const tie = run({ result: TIE });
    expect(tie).toMatchObject({ applied: false, value: 'informational', reason: 'equivalent-options' });
    expect(tie.choice.kind).toBe('simple-choice');
    expect(tie.choice.recommended).toBe('mutation');
    expect(tie.choice.options).toEqual([{ value: 'mutation', recommended: true }, { value: 'investigation', recommended: false }]);
    expect(tie.choice.difference.scores).toEqual({ mutation: 0.48, investigation: 0.46 });
  });

  // V5-03 #189
  it('receipt retains the explicit decision key previous value threshold and scope exclusions while the value changes', () => {
    const applied = run({ policy: policy({ confidenceThreshold: 0.9 }) }).receipt;
    expect(applied).toMatchObject({ decisionKey: KEY, previousValue: 'informational', appliedValue: 'mutation', threshold: 0.9, applied: true });
    const excluded = run({ excluded: ['mutation'] });
    expect(excluded.reason).toBe('off-candidate');
    expect(excluded.receipt).toMatchObject({ decisionKey: KEY, previousValue: 'informational', appliedValue: 'informational', applied: false });
  });

  // V5-03 #191
  it('evidence provenance stays distinct: model source vs saved-preference source plus contract version and observed model', () => {
    const model = run().receipt;
    expect(model.eligibility.source).toBe('model');
    expect(model.contractVersion).toBe('c-7');
    expect(model.observedModel).toBe('m-x');
    const saved = run({ result: TIE, policy: policy({ preferences: { [KEY]: 'investigation' } }) });
    expect(saved.reason).toBe('saved-preference');
    expect(saved.receipt.eligibility.source).toBe('saved-preference');
    expect(saved.receipt.eligibility.tiedOptions).toEqual(['mutation', 'investigation']);
    const unknown = run({ result: { ...CLEAR, contractVersion: undefined, observedModel: undefined } }).receipt;
    expect(unknown.contractVersion).toBe('UNKNOWN');
    expect(unknown.observedModel).toBe('UNKNOWN');
  });

  // V5-03 #196
  it('related caller behaviour is unchanged: disabled policy keeps the deterministic value and a failing guard blocks without ever applying', () => {
    const off = run({ policy: policy({}, 'shadow') });
    expect(off).toMatchObject({ applied: false, value: 'informational', reason: 'accept-disabled' });
    expect(run({ policy: policy({ enabled: false }) }).reason).toBe('accept-disabled');
    expect(run({ guard: () => false })).toMatchObject({ applied: false, value: 'informational', reason: 'guard-blocked' });
    expect(run({ result: null }).reason).toBe('unavailable');
    expect(run({ deterministicValue: '' }).reason).toBe('no-baseline');
    expect(run({ result: answer({ mutation: 0.5, investigation: 0.2, informational: 0.3 }) }).reason).toBe('low-confidence');
  });

  // V5-03 #390
  it('mode and configuration coverage is explicit: only canary or default stage with the enabled flag turns the policy on', () => {
    expect(policy({}, 'off').enabled).toBe(false);
    expect(policy({}, 'shadow').enabled).toBe(false);
    expect(policy({}, 'canary').enabled).toBe(true);
    expect(policy({}, 'default').enabled).toBe(true);
    expect(policy({}, 'canary', { enabled: false }).enabled).toBe(false);
    expect(policy({ enabled: false }).enabled).toBe(false);
    expect(policy({}).threshold).toBe(0.8);
    expect(policy({ confidenceThreshold: 7 }).threshold).toBe(0.8);
    expect(policy({ equivalenceMargin: 0.9 }).equivalenceMargin).toBe(0.05);
    expect(policy({}).keys).toEqual(ACCEPT_DECISION_KEYS);
    expect(ACCEPT_DECISION_KEYS).toEqual([KEY]);
  });

  // V5-03 #390
  it('automatic choice and brief preference stay distinct: a preference is ignored unless it is among genuinely tied options', () => {
    const pref = policy({ preferences: { [KEY]: 'informational' } });
    // preference outside the tied set does not override: the owner still gets the simple choice
    expect(run({ result: TIE, policy: pref })).toMatchObject({ applied: false, reason: 'equivalent-options' });
    // a clear model win is applied on model authority and ignores the saved preference
    const clear = run({ policy: pref });
    expect(clear.value).toBe('mutation');
    expect(clear.receipt.eligibility.source).toBe('model');
    // non-string preferences are dropped from the policy
    expect(policy({ preferences: { [KEY]: 5, other: '' } }).preferences).toEqual({});
  });

  // V5-03 #397
  it('inapplicable cases record their actual scope condition as the typed reason', () => {
    expect(run({ result: { status: 'timeout' } }).reason).toBe('unavailable');
    expect(run({ result: { status: 'rejected' } }).reason).toBe('not-accepted');
    expect(run({ result: { status: 'accepted', answers: [] } }).reason).toBe('no-answer');
    expect(run({ result: answer(CLEAR.answers[0].probabilities, 'mutation', { validationStatus: 'invalid' }) }).reason).toBe('invalid-answer');
    expect(run({ result: answer(CLEAR.answers[0].probabilities, 'mutation', { calibration: 'uncalibrated' }) }).reason).toBe('uncalibrated');
    expect(run({ candidates: ['informational', 'investigation'] }).reason).toBe('off-candidate');
  });

  // V5-03 #399
  it('receipt actual result is reconciled with the requested scope: applied value equals returned value and previous value is kept', () => {
    for (const out of [run(), run({ result: TIE, policy: policy({ preferences: { [KEY]: 'investigation' } }) }), run({ guard: () => false })]) {
      expect(out.receipt.applied).toBe(out.applied);
      expect(out.receipt.appliedValue).toBe(out.value);
      expect(out.receipt.previousValue).toBe('informational');
      expect(out.receipt.reason).toBe(out.reason);
    }
  });
});
