// @test-size small
// b24 lane E: where owner preference matters, the route dispatcher offers exactly the two eligible tradeoffs with their
// difference and leaves the route untouched; no tie / no real preference offers nothing (284). 2 cases, real dispatcher + real receipt file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyRouteDecisionAccept, writeAcceptCachedResult, ACCEPT_KEY } from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';

let root;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b24-offer-'))); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const CFG = { decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true } } };
const ans = (value, probabilities) => ({ status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model', answers: [{ decisionKey: ACCEPT_KEY, value, confidence: 0.95, validationStatus: 'valid', probabilities }] });
async function dispatch(prompt, probabilities, value = 'review') {
  writeAcceptCachedResult(root, prompt, ans(value, probabilities), null);
  const rs = { intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } };
  const outcome = applyRouteDecisionAccept({ rootDir: root, config: CFG, routeSummary: rs, promptText: prompt });
  await outcome?.logged;
  return { rs, outcome };
}
const tsv = () => { try { return fs.readFileSync(path.join(root, '.ukit', 'storage', 'decisions.tsv'), 'utf8'); } catch { return ''; } };

describe('owner is offered two eligible tradeoffs only where preference matters', () => {
  it('[b24-284-offer] a real tie offers exactly the two eligible options with their score difference, keeps the route, and receipts the offer', async () => {
    const { rs, outcome } = await dispatch('tie', { review: 0.46, investigation: 0.44, mutation: 0.05 });
    expect(outcome.applied).toBeFalsy();
    expect(outcome.reason).toBe('equivalent-options');
    expect(outcome.choice.options.map((o) => o.value)).toEqual(['review', 'investigation']); // the weak third is not offered
    expect(outcome.choice.difference).toEqual({ gap: 0.02, scores: { review: 0.46, investigation: 0.44 } });
    expect(rs.intent.kind).toBe('mutation'); // nothing is decided for the owner
    expect(tsv()).toContain('reason=equivalent-options recommended=review options=review|investigation');
  });
  it('[b24-284-none] a clear leader offers no choice, so the owner is not asked where no preference matters', async () => {
    const { rs, outcome } = await dispatch('clear', { review: 0.9, investigation: 0.05 });
    expect(outcome.choice).toBeUndefined();
    expect(outcome).toMatchObject({ applied: true, value: 'review' });
    expect(rs.intent.kind).toBe('review');
    expect(tsv()).not.toContain('equivalent-options');
  });
});
