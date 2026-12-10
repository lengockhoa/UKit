// @test-size small
// V5-14 wave 10: a clear recommendation applies without a routine question, every non-applied outcome keeps a typed reason,
// policy defaults come from the real config source, and invalid or expired selections are reevaluated only where needed.
import { describe, expect, it } from 'vitest';
import {
  ACCEPT_FALLBACK_REASONS, DEFAULT_ACCEPT_THRESHOLD, DEFAULT_EQUIVALENCE_MARGIN, decideAcceptance, detectEquivalence, resolveAcceptPolicy,
} from '../../template_project/.claude/ukit/index/decision-accept.mjs';

const KEY = 'route.intent-kind.v1';
const CANDS = ['informational', 'mutation', 'review'];
const on = (accept = {}) => resolveAcceptPolicy({ decisionPlane: { enabled: true, accept: { enabled: true, ...accept } } }, 'default');
const ok = (value, extra = {}) => ({ status: 'accepted', contractVersion: 'c1', observedModel: 'm1', answers: [{ decisionKey: KEY, value, validationStatus: 'valid', ...extra }] });
const run = (over = {}) => decideAcceptance({ decisionKey: KEY, deterministicValue: 'informational', candidates: CANDS, policy: on(), ...over });

describe('V5-14 effective selection and policy source', () => {
  // V5-14 #241 #11
  it('accept stays off unless the plane stage and the accept flag both allow it', () => {
    expect(resolveAcceptPolicy({ decisionPlane: { accept: { enabled: true } } }, 'off').enabled).toBe(false);
    expect(resolveAcceptPolicy({ decisionPlane: { accept: { enabled: true } } }, 'shadow').enabled).toBe(false);
    expect(resolveAcceptPolicy({ decisionPlane: { enabled: false, accept: { enabled: true } } }, 'default').enabled).toBe(false);
    expect(resolveAcceptPolicy({ decisionPlane: { accept: { enabled: false } } }, 'default').enabled).toBe(false);
    expect(resolveAcceptPolicy({ decisionPlane: { accept: { enabled: true } } }, 'canary').enabled).toBe(true);
    expect(run({ policy: resolveAcceptPolicy(null, 'off'), result: ok('mutation', { confidence: 0.99 }) })).toMatchObject({ applied: false, reason: 'accept-disabled', value: 'informational' });
  });

  // V5-14 #241 #52
  it('threshold and margin come from config when valid and fall back to the defaults when not', () => {
    expect(on({ confidenceThreshold: 0.9 }).threshold).toBe(0.9);
    expect(on({ confidenceThreshold: 7 }).threshold).toBe(DEFAULT_ACCEPT_THRESHOLD);
    expect(on({ confidenceThreshold: 'x' }).threshold).toBe(DEFAULT_ACCEPT_THRESHOLD);
    expect(on({ equivalenceMargin: 0.1 }).equivalenceMargin).toBe(0.1);
    expect(on({ equivalenceMargin: 0.9 }).equivalenceMargin).toBe(DEFAULT_EQUIVALENCE_MARGIN);
  });

  // V5-14 #241
  it('saved preferences are read only as non empty strings and ignore other shapes', () => {
    expect(on({ preferences: { [KEY]: 'review', bad: 3, empty: '' } }).preferences).toEqual({ [KEY]: 'review' });
    expect(on({ preferences: ['x'] }).preferences).toEqual({});
  });

  // V5-14 #241
  it('the configured threshold decides: the same answer applies at 0.8 and is held at 0.95', () => {
    const r = ok('mutation', { confidence: 0.9 });
    expect(run({ result: r }).applied).toBe(true);
    expect(run({ result: r, policy: on({ confidenceThreshold: 0.95 }) })).toMatchObject({ applied: false, reason: 'low-confidence' });
  });
});

describe('V5-14 clear recommendation without routine confirmation', () => {
  // V5-14 #276 #488 #61 #71
  it('a clear confident valid recommendation is applied the same turn with no choice object and a full receipt', () => {
    const r = run({ result: ok('mutation', { confidence: 0.93, probabilities: { informational: 0.04, mutation: 0.93, review: 0.03 } }) });
    expect(r).toMatchObject({ applied: true, value: 'mutation', reason: null });
    expect(r.choice).toBeUndefined();
    expect(r.receipt).toMatchObject({ applied: true, previousValue: 'informational', appliedValue: 'mutation', confidence: 0.93, observedModel: 'm1', contractVersion: 'c1' });
    expect(r.receipt.eligibility).toEqual({ source: 'model', inCandidates: true, confidenceAtLeast: 0.8, guard: 'none' });
  });

  // V5-14 #276 #488
  it('confidence taken from the probability of the chosen value when no explicit confidence is given', () => {
    const r = run({ result: ok('mutation', { probabilities: { informational: 0.05, mutation: 0.9, review: 0.05 } }) });
    expect(r).toMatchObject({ applied: true, value: 'mutation' });
    expect(r.receipt.confidence).toBe(0.9);
  });

  // V5-14 #278 #73
  it('a recommendation with no confidence at all is never applied', () => {
    expect(run({ result: ok('mutation') })).toMatchObject({ applied: false, reason: 'no-confidence', value: 'informational' });
  });

  // V5-14 #2 #206
  it('every non applied reason is one of the documented typed reasons so no silent fallthrough exists', () => {
    const cases = [
      run({ result: null }), run({ result: { status: 'refused' } }), run({ result: { status: 'accepted', answers: [] } }),
      run({ result: ok('mutation', { validationStatus: 'invalid' }) }), run({ result: ok('bogus', { confidence: 0.99 }) }),
      run({ result: ok('mutation', { confidence: 0.1 }) }), run({ result: ok('mutation', { confidence: 0.99, calibration: 'uncalibrated' }) }),
      run({ result: ok('mutation', { confidence: 0.99 }), guard: () => false }), run({ deterministicValue: null, result: ok('mutation', { confidence: 0.99 }) }),
    ];
    for (const c of cases) { expect(c.applied).toBe(false); expect(ACCEPT_FALLBACK_REASONS).toContain(c.reason); expect(c.value).toBe(c.receipt.appliedValue); }
    expect(cases.map((c) => c.reason)).toEqual(['unavailable', 'not-accepted', 'no-answer', 'invalid-answer', 'off-candidate', 'low-confidence', 'uncalibrated', 'guard-blocked', 'no-baseline']);
  });
});

describe('V5-14 invalid or expired selections are reevaluated only where needed', () => {
  // V5-14 #348 #492
  it('an answer that is invalid or off candidate is rejected while a valid one in the same result is untouched', () => {
    const bad = { status: 'accepted', answers: [{ decisionKey: 'other.key', value: 'mutation', validationStatus: 'valid', confidence: 0.99 }] };
    expect(run({ result: bad }).reason).toBe('no-answer');
    expect(run({ result: ok('mutation', { validationStatus: 'invalid', confidence: 0.99 }) }).reason).toBe('invalid-answer');
    expect(run({ result: ok('review', { confidence: 0.99 }), excluded: ['review'] }).reason).toBe('off-candidate');
    expect(run({ result: ok('mutation', { confidence: 0.99 }), excluded: ['review'] }).applied).toBe(true);
  });

  // V5-14 #492 #298 #290
  it('a saved preference outside the tied options does not settle the tie and the owner still gets the simple choice', () => {
    const probs = { informational: 0.4, mutation: 0.39, review: 0.2 };
    const r = run({ result: ok('informational', { confidence: 0.9, probabilities: probs }), policy: on({ preferences: { [KEY]: 'review' } }) });
    expect(r).toMatchObject({ applied: false, reason: 'equivalent-options' });
    expect(r.choice.options.map((o) => o.value)).toEqual(['informational', 'mutation']);
    expect(r.choice.options[0].recommended).toBe(true);
  });

  // V5-14 #492 #295
  it('a saved preference that the guard refuses is not applied silently', () => {
    const probs = { informational: 0.4, mutation: 0.39, review: 0.2 };
    const r = run({ result: ok('informational', { confidence: 0.9, probabilities: probs }), policy: on({ preferences: { [KEY]: 'mutation' } }), guard: (v) => v !== 'mutation' });
    expect(r).toMatchObject({ applied: false, reason: 'equivalent-options' });
  });

  // V5-14 #290 #298
  it('equivalence needs two scored candidates inside the margin and ignores unscored or excluded ones', () => {
    expect(detectEquivalence({ probabilities: { a: 0.5, b: 0.49 }, candidates: ['a', 'b'] })).toMatchObject({ recommended: 'a', options: ['a', 'b'] });
    expect(detectEquivalence({ probabilities: { a: 0.7, b: 0.2 }, candidates: ['a', 'b'] })).toBeNull();
    expect(detectEquivalence({ probabilities: { a: 0.5 }, candidates: ['a', 'b'] })).toBeNull();
    expect(detectEquivalence({ probabilities: { a: 0.5, b: 0.49 }, candidates: ['a', 'b'], excluded: ['b'] })).toBeNull();
    expect(detectEquivalence({ probabilities: null, candidates: ['a'] })).toBeNull();
    expect(detectEquivalence({ probabilities: { a: 0.5, b: 0.45 }, candidates: ['a', 'b'], margin: 0.01 })).toBeNull();
  });
});
