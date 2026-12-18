// V5-14: recommendation applies, a genuine tie yields one simple choice, a missing release grant blocks only publication.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { decideAcceptance, resolveAcceptPolicy } from '../../src/decision/accept.js';
import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';
import { listDecisions } from '../../src/decision/registry.js';
import {
  setPlan, setCandidate, addEvidence, updateMilestone, setPlanBlocker, clearPlanBlocker, readPlan, nextStep, publishDecision, intendMutation,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);

const KEY = 'route.intent-kind.v1';
const CANDS = ['informational', 'mutation', 'investigation', 'review', 'delivery'];
const answer = (probabilities, value = 'review') => ({ status: 'accepted', contractVersion: 'c1', observedModel: 'gpt-6-luna', answers: [{ decisionKey: KEY, value, confidence: 0.95, probabilities, validationStatus: 'valid' }] });
const policy = resolveAcceptPolicy(buildDefaultRuntimeConfig(), 'default');
const decide = (result) => decideAcceptance({ decisionKey: KEY, deterministicValue: 'mutation', candidates: CANDS, result, policy });

describe('V5-14 ordinary choices (default shipped policy)', () => {
  it('a clear recommendation applies automatically with a receipt; no question is produced', () => {
    const o = decide(answer({ review: 0.9, mutation: 0.05 }));
    expect(o).toMatchObject({ applied: true, value: 'review' });
    expect(o.choice).toBeUndefined();
    expect(o.receipt).toMatchObject({ previousValue: 'mutation', appliedValue: 'review', observedModel: 'gpt-6-luna' });
  });
  it('an unavailable service keeps the established deterministic default without asking', () => {
    const o = decide({ status: 'unavailable' });
    expect(o).toMatchObject({ applied: false, reason: 'unavailable', value: 'mutation' });
    expect(o.choice).toBeUndefined();
  });
  it('a genuine tie yields exactly one simple choice, Recommended first, and applies nothing', () => {
    const o = decide(answer({ review: 0.46, mutation: 0.44, delivery: 0.02 }));
    expect(o).toMatchObject({ applied: false, reason: 'equivalent-options', value: 'mutation' });
    expect(o.choice.kind).toBe('simple-choice');
    expect(o.choice.options).toEqual([{ value: 'review', recommended: true }, { value: 'mutation', recommended: false }]);
  });
  it('every decision key that touches publish/auth/destructive stays advisory (never auto-applied)', () => {
    const apply = listDecisions().filter((d) => d.applyClass === 'apply').map((d) => d.decisionKey);
    expect(apply).toEqual([KEY]);
  });
});

describe('V5-14 missing release grant blocks only its dependent action', () => {
  it('publication is not-eligible with the exact missing evidence while independent milestones stay ready', async () => {
    const c = await setup('codex');
    await setPlan({ ...c, objective: 'ship v2', milestones: [{ id: 'impl', title: 'implement' }, { id: 'docs', title: 'write docs' }, { id: 'publish', title: 'publish to npm' }] });
    await setCandidate({ ...c, id: 'cand-1', version: '2.0.0' });
    await addEvidence({ ...c, kind: 'release-verify', ref: 'rv-1', candidate: 'cand-1' }); // review/owner grant evidence is missing
    // the dependent action is refused, naming precisely what is missing
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '2.0.0' })).toEqual({ decision: 'not-eligible', missing: ['review'] });
    // park only the publish milestone on its prerequisite
    await updateMilestone({ ...c, id: 'impl', status: 'done' });
    await setPlanBlocker({ ...c, id: 'grant-publish', cause: 'publication of 2.0.0 candidate cand-1 needs an independent review receipt', prerequisite: 'review receipt on cand-1', milestone: 'publish' });
    let st = readPlan(c.projectRoot, c.missionId);
    expect(nextStep(st)).toMatchObject({ kind: 'milestone', milestone: 'docs' }); // independent work continues
    await updateMilestone({ ...c, id: 'docs', status: 'done' });
    st = readPlan(c.projectRoot, c.missionId);
    expect(nextStep(st).kind).toBe('blocked'); // only the parked publish remains
    expect(nextStep(st).blockers[0]).toMatchObject({ id: 'grant-publish', milestone: 'publish' });
    // the grant (review evidence on the same candidate) arrives: publication becomes eligible and the blocker clears
    await addEvidence({ ...c, kind: 'review', ref: 'rev-1', candidate: 'cand-1' });
    await clearPlanBlocker({ ...c, id: 'grant-publish' });
    st = readPlan(c.projectRoot, c.missionId);
    expect(publishDecision(st, { version: '2.0.0' })).toEqual({ decision: 'eligible', missing: [] });
    expect(nextStep(st)).toMatchObject({ kind: 'milestone', milestone: 'publish' });
    expect((await intendMutation({ ...c, id: 'publish-2.0.0', action: 'npm publish', target: 'npm:pkg@2.0.0' })).ok).toBe(true);
  });
  it('evidence bound to a different candidate is not a grant for the current one', async () => {
    const c = await setup('codex');
    await setPlan({ ...c, objective: 'ship', milestones: [{ id: 'publish', title: 'publish' }] });
    await setCandidate({ ...c, id: 'cand-1', version: '2.0.0' });
    await addEvidence({ ...c, kind: 'release-verify', ref: 'rv', candidate: 'cand-1' });
    await addEvidence({ ...c, kind: 'review', ref: 'rev', candidate: 'cand-1' });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '2.0.0' }).decision).toBe('eligible');
    await setCandidate({ ...c, id: 'cand-2', version: '2.0.0' }); // the candidate changed
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '2.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
  });
});
