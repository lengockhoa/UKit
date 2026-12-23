// V5-03 the owner's saved preference against a provider that recommends something else: the same request on an installed project, with
// and without the preference, followed from the answer to the work order the prompt hook prints. Cases: 2.
import { beforeAll, describe, expect, it } from 'vitest';
import { PROMPTS, ask, inline, project, view } from '../../../scripts/e2e/lib/decision-scenarios.mjs';
import { drive } from './l4-decision-drive.mjs';

const KEY = 'route.intent-kind.v1'; let o;
/** The provider puts `delivery` first and `mutation` within the margin of it. */
const answer = { [KEY]: { value: 'delivery', confidence: 0.5, confidenceSource: 'provider-logprobs', probabilities: { delivery: 0.5, mutation: 0.48, review: 0.02 } } };
const clear = { [KEY]: { value: 'delivery', confidence: 0.95 } };
function owner(w) {
  const run = (name, prefer, a) => { const p = project(w, name, { config: (c) => { inline(c); if (prefer) c.decisionPlane.accept.preferences = { [KEY]: prefer }; } }); p.mode('stub', a); return { r: view(ask(p, 's-1', PROMPTS[0].text)), calls: p.calls() }; };
  return { none: run('none', null, answer), saved: run('saved', 'mutation', answer), outside: run('outside', 'review', answer), clear: run('clear', 'mutation', clear) };
}
beforeAll(() => { o = drive(owner).owner; }, 420000);

describe('V5-03 owner preference', () => {
  it('V5-03:262 the provider really recommends another option than the eligible preference, and the preference settles it', () => {
    expect(o.saved.calls[0].answers[0]).toMatchObject({ decisionKey: KEY, value: 'delivery', validationStatus: 'valid' });
    expect(o.saved.r.accept).toMatchObject({ applied: true, reason: 'saved-preference', appliedValue: 'mutation', eligibility: { source: 'saved-preference', tiedOptions: ['delivery', 'mutation'] } });
    // eligible means one of the near-equal options: a preference outside them, or against a clear answer, changes nothing
    expect(o.outside.r.accept.reason).not.toBe('saved-preference'); expect(o.clear.r.accept).toMatchObject({ applied: true, appliedValue: 'delivery', reason: null });
  });
  it('V5-03:263 the owner choice reaches the work order: its Playbook and steps replace the open choice', () => {
    expect(o.saved.r).toMatchObject({ intent: 'mutation', playbookId: 'bug-fix', playbookReason: 'accepted-intent' }); expect(o.saved.r.injected).toMatch(/bug-fix/); expect(o.saved.r.steps[0]).toMatch(/Reproduce it yourself/);
    expect(o.none.r).toMatchObject({ playbookId: null, injected: null }); expect(o.none.r.accept.applied).toBe(false); expect(o.clear.r.playbookId).toBe('release');
  });
});
