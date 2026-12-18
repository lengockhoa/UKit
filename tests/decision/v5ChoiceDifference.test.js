// V5-14 #82 #85 #87: option comparison excludes unavailable/inferior options and records the material difference.
import { describe, expect, it } from 'vitest';
import { decideAcceptance, detectEquivalence, resolveAcceptPolicy } from '../../src/decision/accept.js';
import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';

const KEY = 'route.intent-kind.v1';
const CANDS = ['informational', 'mutation', 'investigation', 'review', 'delivery'];
const policy = resolveAcceptPolicy(buildDefaultRuntimeConfig(), 'default');
const ans = (probabilities, value) => ({ status: 'accepted', contractVersion: 'c1', observedModel: 'gpt-6-luna', answers: [{ decisionKey: KEY, value, confidence: 0.9, probabilities, validationStatus: 'valid' }] });

describe('V5-14 eligible option comparison', () => {
  it('an option excluded as unavailable under constraints never makes a tie, so the clear leader applies', () => {
    const p = { review: 0.46, delivery: 0.45, mutation: 0.05 };
    expect(detectEquivalence({ probabilities: p, candidates: CANDS })?.options).toEqual(['review', 'delivery']);
    expect(detectEquivalence({ probabilities: p, candidates: CANDS, excluded: ['delivery'] })).toBeNull();
    const o = decideAcceptance({ decisionKey: KEY, deterministicValue: 'mutation', candidates: CANDS, result: ans(p, 'review'), policy, excluded: ['delivery'] });
    expect(o).toMatchObject({ applied: true, value: 'review' });
    expect(o.choice).toBeUndefined();
  });
  it('the offered choice never lists an excluded option and still lists the remaining equivalent ones', () => {
    const p = { review: 0.4, delivery: 0.39, mutation: 0.38 };
    const o = decideAcceptance({ decisionKey: KEY, deterministicValue: 'mutation', candidates: CANDS, result: ans(p, 'review'), policy, excluded: ['delivery'] });
    expect(o.reason).toBe('equivalent-options');
    expect(o.choice.options.map((x) => x.value)).toEqual(['review', 'mutation']);
  });
  it('an answer that is itself excluded is refused as off-candidate and keeps the deterministic value', () => {
    const o = decideAcceptance({ decisionKey: KEY, deterministicValue: 'mutation', candidates: CANDS, result: ans({ delivery: 0.95, mutation: 0.01 }, 'delivery'), policy, excluded: ['delivery'] });
    expect(o).toMatchObject({ applied: false, reason: 'off-candidate', value: 'mutation' });
  });
  it('a clearly inferior option (score outside the margin) is excluded from the tied set', () => {
    const eq = detectEquivalence({ probabilities: { review: 0.46, mutation: 0.44, delivery: 0.2 }, candidates: CANDS });
    expect(eq.options).toEqual(['review', 'mutation']);
  });
});

describe('V5-14 material difference recorded for owner input', () => {
  it('the choice and its receipt carry the score gap and each tied option score', () => {
    const o = decideAcceptance({ decisionKey: KEY, deterministicValue: 'mutation', candidates: CANDS, result: ans({ review: 0.46, mutation: 0.44, delivery: 0.02 }, 'review'), policy });
    expect(o.choice.difference).toEqual({ gap: 0.02, scores: { review: 0.46, mutation: 0.44 } });
    expect(o.receipt.choice.difference.scores).toEqual({ review: 0.46, mutation: 0.44 });
  });
  it('no difference is recorded when no owner input is needed', () => {
    const o = decideAcceptance({ decisionKey: KEY, deterministicValue: 'mutation', candidates: CANDS, result: ans({ review: 0.9, mutation: 0.05 }, 'review'), policy });
    expect(o.applied).toBe(true);
    expect(o.receipt.choice).toBeUndefined();
  });
});
