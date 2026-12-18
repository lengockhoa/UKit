// @test-size medium
import { afterEach, expect, it } from 'vitest';
import { decideAcceptance, resolveAcceptPolicy } from '../../src/decision/accept.js';
import { cleanRoots, setup } from '../mission/_wp3-helpers.js';
import { setPlan, setCandidate, addEvidence, grantRelease, readPlan, publishDecision } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

// One integration case, isolated temporary mission state, removed after the test; no network.
afterEach(cleanRoots);

// V5-03 #198 #381
it('keeps automatic selection preference and release authority distinct after candidate changes', async () => {
  const c = await setup('authority-distinction');
  const p = { projectRoot: c.projectRoot, missionId: c.missionId };
  const key = 'route.intent-kind.v1';
  const candidates = ['informational', 'mutation', 'investigation'];
  const policy = (preferences = {}) => resolveAcceptPolicy({ decisionPlane: { accept: { enabled: true, preferences } } }, 'canary');
  const answer = (probabilities, confidence) => ({ status: 'accepted', answers: [{ decisionKey: key, validationStatus: 'valid', value: 'mutation', probabilities, confidence }] });
  const choose = (result, extra = {}) => decideAcceptance({ decisionKey: key, deterministicValue: 'informational', candidates, policy: policy(), result, ...extra });
  const clear = answer({ mutation: 0.95, investigation: 0.03, informational: 0.02 }, 0.95);
  const tie = answer({ mutation: 0.48, investigation: 0.46, informational: 0.06 }, 0.48);
  await setPlan({ ...p, objective: 'release', milestones: [{ id: 'm1', title: 'ship' }], releaseGates: ['release-verify', 'review', 'release-grant'] });
  await setCandidate({ ...p, id: 'a', version: '9.1.0' });
  const decision = () => publishDecision(readPlan(c.projectRoot, c.missionId), { version: '9.1.0' });
  for (const kind of ['release-verify', 'review']) await addEvidence({ ...p, kind, ref: kind, candidate: 'a' });
  expect(choose(clear)).toMatchObject({ applied: true, value: 'mutation' });
  expect(choose(tie)).toMatchObject({ applied: false, reason: 'equivalent-options', choice: { kind: 'simple-choice' } });
  expect(choose(tie, { policy: policy({ [key]: 'investigation' }) })).toMatchObject({ applied: true, value: 'investigation', reason: 'saved-preference' });
  expect(decision().missing).toEqual(['release-grant']);
  await grantRelease({ ...p, version: '9.1.0', candidate: 'a', by: 'owner' });
  expect(decision().decision).toBe('eligible');
  await setCandidate({ ...p, id: 'b', version: '9.1.0' });
  for (const kind of ['release-verify', 'review']) await addEvidence({ ...p, kind, ref: kind, candidate: 'b' });
  expect(decision().missing).toEqual(['release-grant']);
  expect(choose(clear, { candidates: ['informational', 'investigation'] })).toMatchObject({ applied: false, reason: 'off-candidate' });
  expect(choose(tie, { policy: policy({ [key]: 'investigation' }), guard: (v) => v !== 'investigation' })).toMatchObject({ applied: false, reason: 'equivalent-options' });
  expect(choose(clear)).toMatchObject({ applied: true, value: 'mutation' });
  expect(decision().missing).toEqual(['release-grant']);
});
