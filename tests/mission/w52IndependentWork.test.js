// V5-02 wave-5: independent ready work continues during a local wait (job, reviewer, grant), continuation follows real
// dependencies under one controller, and parallel assignments are admitted only when write scopes allow.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { dispatchStart, dispatchEnd } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, readPlan, nextStep, updateMilestone, setPlanBlocker, clearPlanBlocker, publishDecision,
  explainMissing, grantRelease,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { scheduleReport } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);

// build -> (tests waits on the build job) ; docs and changelog are independent of tests ; release after tests
async function planned() {
  const c = await setup('s1');
  await setPlan({ ...lib(c), objective: 'ship export', milestones: [
    { id: 'build', title: 'build package' },
    { id: 'tests', title: 'run tests', after: ['build'] },
    { id: 'docs', title: 'write docs', after: ['build'] },
    { id: 'release', title: 'publish', after: ['tests', 'docs'] },
  ] });
  await setCandidate({ ...lib(c), id: 'cand-1', version: '2.0.0' });
  return c;
}

describe('independent work during a local wait', () => {
  // V5-02 #164 #365
  it('while the test job gates its milestone, an independent milestone is offered as ready', async () => {
    const c = await planned();
    await updateMilestone({ ...lib(c), id: 'build', status: 'done' });
    await startJob({ ...lib(c), jobId: 'suite', kind: 'test', blocks: 'tests' });
    const n = nextStep(plan(c));
    expect(n.kind).toBe('await-job');
    expect(n.jobs.map((j) => j.jobId)).toEqual(['suite']);
    expect(n.ready).toEqual({ milestone: 'docs', action: 'Start docs: write docs' });
  });
  // V5-02 #164
  it('a milestone that depends on the waiting one is never offered as ready', async () => {
    const c = await planned();
    await updateMilestone({ ...lib(c), id: 'build', status: 'done' });
    await updateMilestone({ ...lib(c), id: 'docs', status: 'done' });
    await startJob({ ...lib(c), jobId: 'suite', kind: 'test', blocks: 'tests' });
    const n = nextStep(plan(c));
    expect(n.kind).toBe('await-job');
    expect(n.ready).toBeUndefined();
  });
  // V5-02 #164
  it('a job that names no milestone gate blocks every branch', async () => {
    const c = await planned();
    await updateMilestone({ ...lib(c), id: 'build', status: 'done' });
    await startJob({ ...lib(c), jobId: 'suite', kind: 'test', blocks: 'yarn test' });
    expect(nextStep(plan(c)).ready).toBeUndefined();
  });
  // V5-02 #365 #13
  it('the independent branch is completed during the wait and the gated milestone stays open', async () => {
    const c = await planned();
    await updateMilestone({ ...lib(c), id: 'build', status: 'done' });
    await startJob({ ...lib(c), jobId: 'suite', kind: 'test', blocks: 'tests' });
    await updateMilestone({ ...lib(c), id: 'docs', status: 'in_progress' });
    expect(nextStep(plan(c)).ready).toEqual({ milestone: 'docs', action: 'Continue docs: write docs' });
    await updateMilestone({ ...lib(c), id: 'docs', status: 'done' });
    const st = plan(c);
    expect(st.milestones.find((m) => m.id === 'docs').status).toBe('done');
    expect(st.milestones.find((m) => m.id === 'tests').status).toBe('pending');
    expect(nextStep(st)).toMatchObject({ kind: 'await-job' });
  });
  // V5-02 #13 #454
  it('a reviewer pending on one milestone parks only that milestone; the other proceeds', async () => {
    const c = await planned();
    await updateMilestone({ ...lib(c), id: 'build', status: 'done' });
    await setPlanBlocker({ ...lib(c), id: 'rev', cause: 'reviewer verdict pending', prerequisite: 'review APPROVED', milestone: 'tests' });
    expect(nextStep(plan(c))).toEqual({ kind: 'milestone', milestone: 'docs', action: 'Start docs: write docs' });
  });
  // V5-02 #13
  it('a blocker without a milestone is global and stops all branches', async () => {
    const c = await planned();
    await setPlanBlocker({ ...lib(c), id: 'net', cause: 'registry unreachable' });
    expect(nextStep(plan(c)).kind).toBe('blocked');
  });
  // V5-02 #454 #470
  it('with the publish grant pending, independent verification evidence is still recorded and counted', async () => {
    const c = await planned();
    await setPlanBlocker({ ...lib(c), id: 'grant', cause: 'publish grant missing', prerequisite: 'owner grants publish@2.0.0', milestone: 'release' });
    await addEvidence({ ...lib(c), kind: 'review', ref: 'APPROVED' });
    await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'PASS' });
    for (const id of ['build', 'tests', 'docs']) await updateMilestone({ ...lib(c), id, status: 'done' });
    const st = plan(c);
    expect(st.evidence.map((e) => e.kind)).toEqual(['review', 'release-verify']);
    expect(nextStep(st)).toEqual({ kind: 'blocked', blockers: [expect.objectContaining({ id: 'grant', milestone: 'release' })] });
  });
  // V5-02 #470
  it('only the genuinely missing approval remains once preparation and verification are done', async () => {
    const c = await planned();
    await addEvidence({ ...lib(c), kind: 'review', ref: 'APPROVED' });
    await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'PASS' });
    const req = ['review', 'release-verify', 'release-grant'];
    expect(publishDecision(plan(c), { version: '2.0.0', requiredEvidence: req })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    expect(explainMissing(plan(c), { version: '2.0.0', requiredEvidence: req })).toEqual(['release-grant: none recorded']);
    await grantRelease({ ...lib(c), version: '2.0.0', by: 'owner' });
    expect(publishDecision(plan(c), { version: '2.0.0', requiredEvidence: req }).decision).toBe('eligible');
  });
});

describe('continuation from dependencies, evidence and authority', () => {
  // V5-02 #162 #347
  it('when the gating job ends the gated milestone becomes the next action', async () => {
    const c = await planned();
    await updateMilestone({ ...lib(c), id: 'build', status: 'done' });
    await updateMilestone({ ...lib(c), id: 'docs', status: 'done' });
    await startJob({ ...lib(c), jobId: 'suite', kind: 'test', blocks: 'tests' });
    expect(nextStep(plan(c)).kind).toBe('await-job');
    await endJob({ ...lib(c), jobId: 'suite', outcome: 'success', ref: 'pass' });
    expect(nextStep(plan(c))).toEqual({ kind: 'milestone', milestone: 'tests', action: 'Start tests: run tests' });
  });
  // V5-02 #162
  it('a failed job drives recovery instead of continuing to the dependent milestone', async () => {
    const c = await planned();
    await updateMilestone({ ...lib(c), id: 'build', status: 'done' });
    await startJob({ ...lib(c), jobId: 'suite', kind: 'test', blocks: 'tests' });
    await endJob({ ...lib(c), jobId: 'suite', outcome: 'failure', ref: 'exit 1' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'recover-job', job: { jobId: 'suite' }, strategy: 'retry' });
  });
  // V5-02 #162 #163
  it('clearing the prerequisite yields the dependent action, unchanged across repeated reads', async () => {
    const c = await planned();
    await setPlanBlocker({ ...lib(c), id: 'db', cause: 'test database down', prerequisite: 'DB reachable' });
    expect(nextStep(plan(c)).kind).toBe('blocked');
    await clearPlanBlocker({ ...lib(c), id: 'db' });
    const a = nextStep(plan(c));
    expect(a).toEqual({ kind: 'milestone', milestone: 'build', action: 'Start build: build package' });
    expect(nextStep(plan(c))).toEqual(a);
    expect(kinds(c, 'job.start')).toHaveLength(0);
  });
  // V5-02 #163 #347 #367
  it('the controlling session starts the newly ready work once; another session is fenced', async () => {
    const c = await planned();
    const lease = await acquireController({ ...lib(c), sessionKey: 's1' });
    await updateMilestone({ ...lib(c), id: 'build', status: 'done', sessionKey: 's1', controllerGeneration: lease.generation });
    const n = nextStep(plan(c));
    expect(n.milestone).toBe('tests');
    expect(await startJob({ ...lib(c), jobId: 'tests-1', kind: 'test', key: n.milestone, blocks: n.milestone, sessionKey: 's2' })).toMatchObject({ ok: false, reason: 'controller-held' });
    expect((await startJob({ ...lib(c), jobId: 'tests-1', kind: 'test', key: n.milestone, blocks: n.milestone, sessionKey: 's1', controllerGeneration: lease.generation })).ok).toBe(true);
    expect(await startJob({ ...lib(c), jobId: 'tests-2', kind: 'test', key: n.milestone, blocks: n.milestone, sessionKey: 's1' })).toEqual({ ok: false, reason: 'already-running' });
    expect(kinds(c, 'job.start')).toHaveLength(1);
    expect(plan(c).jobs[0].attempt).toBe(1);
  });
});

describe('parallel assignments', () => {
  const d = (c, id, files) => dispatchStart({ ...lib(c), sessionKey: 's1', toolUseId: id, description: id, background: true, files, cap: 4 });
  // V5-02 #14
  it('workers with disjoint write scopes run in parallel; an overlapping one is serialized', async () => {
    const c = await planned();
    expect((await d(c, 'w1', ['src/a.js'])).jobStarted).toBe(true);
    expect((await d(c, 'w2', ['src/b.js'])).jobStarted).toBe(true);
    const third = await d(c, 'w3', ['src/a.js']);
    expect(third).toMatchObject({ fileConflict: true, owner: 'w1', file: 'src/a.js', jobStarted: false });
    const rep = scheduleReport(lib(c));
    expect(rep.peakConcurrency).toBe(2);
    expect(rep.denied.byReason).toEqual({ 'file-conflict': 1 });
  });
  // V5-02 #14
  it('the resource budget caps concurrent workers', async () => {
    const c = await planned();
    for (const id of ['w1', 'w2']) await dispatchStart({ ...lib(c), sessionKey: 's1', toolUseId: id, description: id, background: true, cap: 2 });
    const over = await dispatchStart({ ...lib(c), sessionKey: 's1', toolUseId: 'w3', description: 'w3', background: true, cap: 2 });
    expect(over).toMatchObject({ overCap: true, running: 2, cap: 2, jobStarted: false });
  });
  // V5-02 #14
  it('after the owner of the file ends, the serialized worker is admitted', async () => {
    const c = await planned();
    await d(c, 'w1', ['src/a.js']);
    await dispatchEnd({ ...lib(c), sessionKey: 's1', toolUseId: 'w1', status: 'completed', force: true });
    expect((await d(c, 'w3', ['src/a.js'])).fileConflict).toBeUndefined();
  });
});
