// @test-size small
// b24 lane A: V5-03:262 — a provider recommendation that is inconsistent with an ELIGIBLE explicit owner preference loses to the preference;
// an ineligible preference (refused by the high-risk guard, or outside the tied options) does not. Real route dispatcher
// (applyRouteDecisionAccept) fed through the real accept cache. 3 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyRouteDecisionAccept, writeAcceptCachedResult, ACCEPT_KEY } from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';

const CFG = (preferences) => ({ decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true, preferences } } });
const ans = (value, probabilities) => ({ status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model', answers: [{ decisionKey: ACCEPT_KEY, value, confidence: probabilities[value], validationStatus: 'valid', probabilities }] });

let root;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b24a-pref-'))); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const tsv = () => { try { return fs.readFileSync(path.join(root, '.ukit', 'storage', 'decisions.tsv'), 'utf8'); } catch { return ''; } };
async function dispatch(prompt, result, config, floor = 'normal') {
  writeAcceptCachedResult(root, prompt, result, null);
  const rs = { intent: { kind: 'mutation' }, riskFloor: { floor } };
  const outcome = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: rs, promptText: prompt });
  await outcome?.logged;
  return { rs, outcome };
}

describe('provider recommendation vs explicit owner preference', () => {
  it('[V5-03:262] a recommendation inconsistent with an eligible saved owner preference does not win: the route runs the owner preference, with the provider value left unapplied on the receipt', async () => {
    const r = await dispatch('p1', ans('review', { review: 0.46, investigation: 0.44, mutation: 0.05 }), CFG({ [ACCEPT_KEY]: 'investigation' }));
    expect(r.outcome).toMatchObject({ applied: true, value: 'investigation', reason: 'saved-preference' });
    expect(r.rs.intent.kind).toBe('investigation'); // not the provider's 'review'
    expect(r.rs.decisionPlane.accept).toMatchObject({ applied: true, appliedValue: 'investigation', previousValue: 'mutation', reason: 'saved-preference' });
    expect(r.rs.decisionPlane.accept.eligibility).toMatchObject({ source: 'saved-preference', tiedOptions: ['review', 'investigation'], guard: 'passed' });
    expect(tsv()).toContain('reason=saved-preference prev=mutation new=investigation');
  });
  it('[V5-03:262] a preference the high-risk guard refuses is not eligible: it never overrides the provider, the route stays on the deterministic value', async () => {
    const r = await dispatch('p2', ans('review', { review: 0.46, informational: 0.44, mutation: 0.05 }), CFG({ [ACCEPT_KEY]: 'informational' }), 'high-risk');
    expect(r.outcome.applied).toBe(false);
    expect(r.rs.intent.kind).toBe('mutation');
    expect(r.rs.decisionPlane.accept).toMatchObject({ applied: false, reason: 'equivalent-options' });
    expect(tsv()).not.toContain('new=informational');
  });
  it('[V5-03:262] a preference outside the tied options is not eligible: a clear provider recommendation is applied as a model-sourced choice', async () => {
    const r = await dispatch('p3', ans('review', { review: 0.9, investigation: 0.05, mutation: 0.02 }), CFG({ [ACCEPT_KEY]: 'investigation' }));
    expect(r.outcome).toMatchObject({ applied: true, value: 'review', reason: null });
    expect(r.rs.intent.kind).toBe('review');
    expect(r.rs.decisionPlane.accept.eligibility.source).toBe('model');
  });
});
