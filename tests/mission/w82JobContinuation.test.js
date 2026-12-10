// Wave 8 (N=2) V5-02 job continuation and closure on the plan fold: candidate-bound results, unchanged input yields,
// new evidence resumes, timeouts reconcile before retry, prerequisites hand off exactly, and release proof controls closure.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, readPlan, startJob, endJob, nextStep, setPlanBlocker, clearPlanBlocker, recordRelease, publishDecision, explainMissing,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const A = (c, extra = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...extra });
const st = (c, now) => readPlan(c.projectRoot, c.missionId, now ? { now } : {});
async function planned(milestones = [{ id: 'M1', title: 'build' }, { id: 'M2', title: 'verify' }]) {
  const c = await setup();
  await setPlan(A(c, { objective: 'ship', milestones }));
  await setCandidate(A(c, { id: 'c1', version: '5.3.0' }));
  return c;
}

describe('job results bind to the candidate they ran on', () => {
  // V5-02 #124
  it('a success reported for another candidate is recorded as a failure with both candidate ids', async () => {
    const c = await planned();
    await startJob(A(c, { jobId: 'j1', kind: 'review' }));
    const r = await endJob(A(c, { jobId: 'j1', outcome: 'success', candidate: 'c0' }));
    expect(r).toMatchObject({ outcome: 'failure', candidateMismatch: { requested: 'c1', executed: 'c0' } });
    expect(st(c).jobs.find((j) => j.jobId === 'j1').status).toBe('failure');
    await startJob(A(c, { jobId: 'j2', kind: 'review' }));
    expect(await endJob(A(c, { jobId: 'j2', outcome: 'success', candidate: 'c1' }))).not.toHaveProperty('candidateMismatch');
    expect(st(c).jobs.find((j) => j.jobId === 'j2').status).toBe('success');
  });

  // V5-02 #76 #450
  it('a candidate change makes bound evidence and jobs stale while unbound evidence stays usable', async () => {
    const c = await planned();
    await addEvidence(A(c, { kind: 'review', ref: 'review-1' }));
    await addEvidence(A(c, { kind: 'note', ref: 'unbound-1', candidate: null }));
    await startJob(A(c, { jobId: 'j1', kind: 'release-verify' }));
    await setCandidate(A(c, { id: 'c2', version: '5.3.0' }));
    const s = st(c);
    expect(s.evidence.map((e) => [e.ref, e.stale])).toEqual([['review-1', true], ['unbound-1', false]]);
    expect(s.jobs[0]).toMatchObject({ jobId: 'j1', stale: true });
    expect(explainMissing(s, { version: '5.3.0' })).toContain('review: bound to superseded candidate c1, current is c2');
  });
});

describe('unchanged input yields and new evidence resumes', () => {
  // V5-02 #361
  it('while a gating job runs the next step stays await-job, and its failure turns the next step into bounded recovery', async () => {
    const c = await planned();
    await startJob(A(c, { jobId: 'j1', kind: 'test', hostId: 'bq-1', blocks: 'M2' }));
    const first = nextStep(st(c));
    expect(first).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'j1', kind: 'test', hostId: 'bq-1', blocks: 'M2' }] });
    expect(nextStep(st(c))).toEqual(first);
    await endJob(A(c, { jobId: 'j1', outcome: 'failure', ref: 'exit 1' }));
    expect(nextStep(st(c))).toEqual({ kind: 'recover-job', job: { jobId: 'j1', kind: 'test', key: '', status: 'failure' }, strategy: 'retry' });
  });

  // V5-02 #131
  it('a milestone that precedes the one a running job gates is offered as ready independent work', async () => {
    const c = await planned();
    await startJob(A(c, { jobId: 'j1', kind: 'test', blocks: 'M2' }));
    expect(nextStep(st(c)).ready).toEqual({ milestone: 'M1', action: 'Start M1: build' });
    const d = await planned([{ id: 'M1', title: 'build' }, { id: 'M2', title: 'verify', after: ['M1'] }]);
    await startJob(A(d, { jobId: 'j1', kind: 'test', blocks: 'M1' }));
    expect(nextStep(st(d))).not.toHaveProperty('ready');
  });

  // V5-02 #57
  it('a job whose deadline passed without an end is reconciled by host id before any retry is allowed', async () => {
    const c = await planned();
    const t0 = Date.now();
    await startJob(A(c, { jobId: 'j1', kind: 'test', hostId: 'bq-9', deadlineMs: 1000, now: t0 }));
    const later = t0 + 5000;
    const s = st(c, later);
    expect(s.jobs[0]).toMatchObject({ status: 'timeout', derived: 'deadline-passed' });
    expect(nextStep(s)).toEqual({ kind: 'reconcile-job', job: { jobId: 'j1', kind: 'test', key: '', status: 'timeout', hostId: 'bq-9' } });
    expect(await startJob(A(c, { jobId: 'j2', kind: 'test', now: later }))).toEqual({ ok: false, reason: 'unreconciled-timeout' });
  });
});

describe('exact prerequisite hand-off', () => {
  // V5-02 #139
  it('a global blocker hands the next caller its exact cause and prerequisite and clearing it resumes the milestone', async () => {
    const c = await planned();
    await setPlanBlocker(A(c, { id: 'B1', cause: 'npm token missing', prerequisite: 'owner runs npm login' }));
    const n = nextStep(st(c));
    expect(n.kind).toBe('blocked');
    expect(n.blockers).toEqual([expect.objectContaining({ id: 'B1', cause: 'npm token missing', prerequisite: 'owner runs npm login' })]);
    await clearPlanBlocker(A(c, { id: 'B1' }));
    expect(nextStep(st(c))).toEqual({ kind: 'milestone', milestone: 'M1', action: 'Start M1: build' });
  });

  // V5-02 #131
  it('a blocker parked on one milestone leaves the other milestone as the next step', async () => {
    const c = await planned();
    await setPlanBlocker(A(c, { id: 'B1', cause: 'fixture missing', prerequisite: 'add fixture', milestone: 'M1' }));
    expect(nextStep(st(c))).toEqual({ kind: 'milestone', milestone: 'M2', action: 'Start M2: verify' });
  });
});

describe('release proof controls closure', () => {
  // V5-02 #401 #462
  it('a registry version without a verified release record is published-unverified and only post-publish verification closes it', async () => {
    const c = await planned();
    expect(publishDecision(st(c), { version: '5.3.0', registryVersion: '5.3.0' })).toEqual({ decision: 'published-unverified', missing: ['post-publish-verify'] });
    await recordRelease(A(c, { version: '5.3.0', gitHead: 'abc' }));
    expect(publishDecision(st(c), { version: '5.3.0' })).toEqual({ decision: 'published-unverified', missing: ['post-publish-verify'] });
    await recordRelease(A(c, { version: '5.3.0', verifiedRef: 'npm view 5.3.0' }));
    expect(publishDecision(st(c), { version: '5.3.0' })).toEqual({ decision: 'already-published', missing: [] });
    expect(st(c).releases).toHaveLength(1);
    expect(st(c).releases[0]).toMatchObject({ version: '5.3.0', gitHead: 'abc', candidate: 'c1', verifiedRef: 'npm view 5.3.0' });
  });

  // V5-02 #401
  it('a failed job that ended before a later verified release no longer drives recovery', async () => {
    const c = await planned([{ id: 'M1', title: 'ship', status: 'done' }]);
    await startJob(A(c, { jobId: 'j1', kind: 'release-verify', candidate: '' }));
    await endJob(A(c, { jobId: 'j1', outcome: 'failure' }));
    expect(nextStep(st(c)).kind).toBe('recover-job');
    await new Promise((r) => setTimeout(r, 5));
    await recordRelease(A(c, { version: '5.3.0', verifiedRef: 'npm view 5.3.0' }));
    expect(nextStep(st(c))).toEqual({ kind: 'complete' });
  });
});
