// V5-14 / V5-15: release grant bound to action + version + candidate, reevaluated only where a material input
// changed, and independent work advancing while the grant (or a reviewer / capability) is pending.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, grantRelease, recordDecision, updateMilestone, setPlanBlocker, clearPlanBlocker,
  startJob, endJob, readPlan, nextStep, publishDecision, explainMissing, guardCommand,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);

const GATES = ['release-verify', 'review', 'release-grant'];
async function shipPlan(milestones = [{ id: 'impl', title: 'implement' }, { id: 'docs', title: 'docs' }, { id: 'publish', title: 'publish' }]) {
  const c = await setup('w35');
  await setPlan({ ...c, objective: 'ship 3.0.0', milestones, releaseGates: GATES });
  await setCandidate({ ...c, id: 'cand-a', version: '3.0.0' });
  return c;
}
const st = (c) => readPlan(c.projectRoot, c.missionId);
const PUBLISH = 'npm publish --access public';

describe('V5-14 grant applies to exact action, version and candidate', () => {
  // V5-14 #322
  it('a publish lacking its required grant is refused with the exact missing permission', async () => {
    const c = await shipPlan();
    await addEvidence({ ...c, kind: 'release-verify', ref: 'rv', candidate: 'cand-a' });
    await addEvidence({ ...c, kind: 'review', ref: 'rev', candidate: 'cand-a' });
    const g = guardCommand(PUBLISH, { st: st(c) });
    expect(g).toMatchObject({ allowed: false, kind: 'publish', reason: 'release-gate', missing: ['release-grant'] });
    expect(explainMissing(st(c), { version: '3.0.0' })).toEqual(['release-grant: none recorded']);
  });

  // V5-14 #326
  it('a valid matching grant in a fixture makes the same publish eligible', async () => {
    const c = await shipPlan();
    await addEvidence({ ...c, kind: 'release-verify', ref: 'rv', candidate: 'cand-a' });
    await addEvidence({ ...c, kind: 'review', ref: 'rev', candidate: 'cand-a' });
    await grantRelease({ ...c, version: '3.0.0', by: 'owner' });
    expect(publishDecision(st(c), { version: '3.0.0' })).toEqual({ decision: 'eligible', missing: [] });
    expect(guardCommand(PUBLISH, { st: st(c) })).toEqual({ allowed: true, kind: 'publish' });
  });

  // V5-14 #344 #137
  it('changing the candidate of a release grant invalidates it and names the superseded candidate', async () => {
    const c = await shipPlan();
    await addEvidence({ ...c, kind: 'release-verify', ref: 'rv', candidate: 'cand-a' });
    await addEvidence({ ...c, kind: 'review', ref: 'rev', candidate: 'cand-a' });
    await grantRelease({ ...c, version: '3.0.0' });
    await setCandidate({ ...c, id: 'cand-b', version: '3.0.0' });
    expect(publishDecision(st(c), { version: '3.0.0' })).toEqual({ decision: 'not-eligible', missing: GATES });
    expect(explainMissing(st(c), { version: '3.0.0' })).toContain('release-grant: bound to superseded candidate cand-a, current is cand-b');
    expect(guardCommand(PUBLISH, { st: st(c) }).allowed).toBe(false);
  });

  // V5-14 #337 #142
  it('a requirement change (another version) is reevaluated: the old grant is reported for its own version only', async () => {
    const c = await shipPlan();
    await addEvidence({ ...c, kind: 'release-verify', ref: 'rv', candidate: 'cand-a' });
    await addEvidence({ ...c, kind: 'review', ref: 'rev', candidate: 'cand-a' });
    await grantRelease({ ...c, version: '3.0.0' });
    expect(publishDecision(st(c), { version: '3.0.1' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    expect(explainMissing(st(c), { version: '3.0.1' })).toEqual(['release-grant: granted for publish@3.0.0, not publish@3.0.1']);
  });

  // V5-14 #167
  it('the gate is rechecked at the moment of the effect, not reused from an earlier eligible read', async () => {
    const c = await shipPlan();
    await addEvidence({ ...c, kind: 'release-verify', ref: 'rv', candidate: 'cand-a' });
    await addEvidence({ ...c, kind: 'review', ref: 'rev', candidate: 'cand-a' });
    await grantRelease({ ...c, version: '3.0.0' });
    const before = st(c);
    expect(guardCommand(PUBLISH, { st: before }).allowed).toBe(true);
    await setCandidate({ ...c, id: 'cand-b', version: '3.0.0' }); // changes after the earlier check
    expect(guardCommand(PUBLISH, { st: st(c) })).toMatchObject({ allowed: false, reason: 'release-gate' });
  });

  // V5-14 #469 V5-15 #469
  it('existing authority is reused while action and scope still match, with no second grant needed', async () => {
    const c = await shipPlan();
    await addEvidence({ ...c, kind: 'release-verify', ref: 'rv', candidate: 'cand-a' });
    await addEvidence({ ...c, kind: 'review', ref: 'rev', candidate: 'cand-a' });
    await grantRelease({ ...c, version: '3.0.0' });
    await addEvidence({ ...c, kind: 'lint', ref: 'lint-2', candidate: 'cand-a' }); // unrelated proof added later
    await updateMilestone({ ...c, id: 'impl', status: 'done' });
    const s = st(c);
    expect(s.evidence.filter((x) => x.kind === 'release-grant')).toHaveLength(1);
    expect(publishDecision(s, { version: '3.0.0' }).decision).toBe('eligible');
    expect(explainMissing(s, { version: '3.0.0' })).toEqual([]);
  });
});

describe('V5-14 reevaluation only where needed', () => {
  // V5-14 #342 #343 #145
  it('a saved owner decision and unbound proof stay valid when an unrelated candidate change happens', async () => {
    const c = await shipPlan();
    await recordDecision({ ...c, id: 'pref-storage', decision: 'use S3 for artifacts', scope: 'storage choice' });
    await addEvidence({ ...c, kind: 'env-check', ref: 'node22', candidate: '' }); // not bound to a candidate
    await addEvidence({ ...c, kind: 'review', ref: 'rev-a', candidate: 'cand-a' });
    await setCandidate({ ...c, id: 'cand-b', version: '3.0.0' });
    const s = st(c);
    expect(s.decisions).toEqual([expect.objectContaining({ id: 'pref-storage', decision: 'use S3 for artifacts', rejected: false })]);
    expect(s.evidence.find((x) => x.kind === 'env-check').stale).toBe(false);
    expect(s.evidence.find((x) => x.kind === 'review').stale).toBe(true);
  });

  // V5-14 #360
  it('after a candidate change only the bound proof must be redone; done milestones keep their status', async () => {
    const c = await shipPlan();
    await updateMilestone({ ...c, id: 'impl', status: 'done' });
    for (const k of ['release-verify', 'review']) await addEvidence({ ...c, kind: k, ref: k, candidate: 'cand-a' });
    await grantRelease({ ...c, version: '3.0.0' });
    await setCandidate({ ...c, id: 'cand-b', version: '3.0.0' });
    await addEvidence({ ...c, kind: 'release-verify', ref: 'rv-b', candidate: 'cand-b' });
    const s = st(c);
    expect(s.milestones.find((m) => m.id === 'impl').status).toBe('done');
    expect(publishDecision(s, { version: '3.0.0' }).missing).toEqual(['review', 'release-grant']);
  });

  // V5-14 #364
  it('replaying an unchanged blocked event keeps one blocker and asks for the grant once', async () => {
    const c = await shipPlan();
    const ev = { ...c, id: 'need-grant', cause: 'publish 3.0.0 needs owner grant', prerequisite: 'release-grant publish@3.0.0', milestone: 'publish' };
    await setPlanBlocker(ev);
    await setPlanBlocker(ev);
    await setPlanBlocker(ev);
    const s = st(c);
    expect(s.blockers).toHaveLength(1);
    expect(explainMissing(s, { version: '3.0.0' }).filter((l) => l.startsWith('release-grant'))).toHaveLength(1);
  });
});

describe('V5-14 / V5-15 independent work while a grant, reviewer or capability is pending', () => {
  // V5-14 #425 #470 V5-15 #470 V5-15 #165
  it('the grant boundary stays effective while independent milestones advance', async () => {
    const c = await shipPlan();
    await setPlanBlocker({ ...c, id: 'grant', cause: 'no owner grant', prerequisite: 'release-grant publish@3.0.0', milestone: 'publish' });
    expect(nextStep(st(c))).toMatchObject({ kind: 'milestone', milestone: 'impl' });
    await updateMilestone({ ...c, id: 'impl', status: 'done' });
    for (const k of ['release-verify', 'review']) await addEvidence({ ...c, kind: k, ref: k, candidate: 'cand-a' });
    expect(nextStep(st(c))).toMatchObject({ kind: 'milestone', milestone: 'docs' });
    expect(guardCommand(PUBLISH, { st: st(c) })).toMatchObject({ allowed: false, missing: ['release-grant'] });
    await updateMilestone({ ...c, id: 'docs', status: 'done' });
    expect(nextStep(st(c)).kind).toBe('blocked');
  });

  // V5-15 #13 #454
  it('a pending reviewer job or a missing capability parks only the milestone it gates', async () => {
    const c = await shipPlan();
    await startJob({ ...c, jobId: 'rev-1', kind: 'review', blocks: 'publish' });
    const s1 = nextStep(st(c));
    expect(s1.kind).toBe('await-job');
    expect(s1.ready).toMatchObject({ milestone: 'impl' });
    await endJob({ ...c, jobId: 'rev-1', outcome: 'success' });
    await setPlanBlocker({ ...c, id: 'cap', cause: 'no GPU runner', prerequisite: 'runner with GPU', milestone: 'docs' });
    await updateMilestone({ ...c, id: 'impl', status: 'done' });
    expect(nextStep(st(c))).toMatchObject({ kind: 'milestone', milestone: 'publish' });
  });

  // V5-15 #167
  it('the blocked publish becomes eligible only when its own predicate changes', async () => {
    const c = await shipPlan();
    for (const k of ['release-verify', 'review']) await addEvidence({ ...c, kind: k, ref: k, candidate: 'cand-a' });
    await addEvidence({ ...c, kind: 'docs-check', ref: 'd', candidate: 'cand-a' }); // unrelated change
    await updateMilestone({ ...c, id: 'docs', status: 'done' });
    expect(publishDecision(st(c), { version: '3.0.0' }).decision).toBe('not-eligible');
    await grantRelease({ ...c, version: '3.0.0' });
    expect(publishDecision(st(c), { version: '3.0.0' }).decision).toBe('eligible');
  });

  // V5-14 #453 V5-15 #453
  it('active, failed, waiting, blocked and verified states stay distinct', async () => {
    const c = await shipPlan([{ id: 'a', title: 'a' }]);
    await startJob({ ...c, jobId: 'j1', kind: 'test' });
    expect(nextStep(st(c)).kind).toBe('await-job'); // active / waiting on a job
    await endJob({ ...c, jobId: 'j1', outcome: 'failure' });
    expect(nextStep(st(c))).toMatchObject({ kind: 'recover-job', job: { status: 'failure' } }); // failed
    await startJob({ ...c, jobId: 'j2', kind: 'test' });
    await endJob({ ...c, jobId: 'j2', outcome: 'success' });
    await setPlanBlocker({ ...c, id: 'b', cause: 'x', prerequisite: 'y' });
    expect(nextStep(st(c)).kind).toBe('blocked'); // blocked
    await clearPlanBlocker({ ...c, id: 'b' });
    await updateMilestone({ ...c, id: 'a', status: 'done' });
    const s = st(c);
    expect(nextStep(s).kind).toBe('complete'); // verified / done
    expect(s.complete).toBe(true);
  });

  // V5-14 #459 V5-15 #459
  it('an outstanding prerequisite gives an exact next safe condition', async () => {
    const c = await shipPlan([{ id: 'verify', title: 'final verification' }]);
    await setPlanBlocker({ ...c, id: 'need-runner', cause: 'final verification needs the CI runner', prerequisite: 'runner ci-1 online', milestone: 'verify' });
    const n = nextStep(st(c));
    expect(n.kind).toBe('blocked');
    expect(n.blockers[0]).toMatchObject({ id: 'need-runner', prerequisite: 'runner ci-1 online', milestone: 'verify' });
  });
});
