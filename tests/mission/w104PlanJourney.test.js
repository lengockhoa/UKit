// @test-size medium
// Wave 10 (N=4) V5-10 closure journey on the real mission plan store: parallel branches, controller attribution of in-flight
// work, release/review gates and the carry-forward of candidate proof. Isolated temp mission, no network.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { setPlan, setCandidate, addEvidence, startJob, endJob, readPlan, nextStep, publishDecision, grantRelease, recordRelease, updateMilestone, guardCommand, renderPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';

afterEach(cleanRoots);
const ms = (...ids) => ids.map((id) => (typeof id === 'string' ? { id, title: `T ${id}` } : { title: `T ${id.id}`, ...id }));

describe('parallel assignments only where dependencies allow overlap', () => {
  // V5-10 #14
  it('offers an independent milestone while a job runs, but never one that depends on the waiting milestone', async () => {
    const c = await setup('par'); const p = { projectRoot: c.projectRoot, missionId: c.missionId };
    await setPlan({ ...p, objective: 'o', milestones: ms('m1', { id: 'm2', after: ['m1'] }, { id: 'm3', after: ['m1'] }, { id: 'm4', after: ['m2'] }) });
    await updateMilestone({ ...p, id: 'm1', status: 'done' });
    // job gates m2: m3 declares only the done m1; m4 depends on the waiting m2
    await startJob({ ...p, jobId: 'j1', kind: 'test', blocks: 'm2' });
    const n = nextStep(readPlan(c.projectRoot, c.missionId));
    expect(n.kind).toBe('await-job');
    expect(n.ready?.milestone).not.toBe('m4');
    expect(n.ready?.milestone).toBe('m3');
  });

  // V5-10 #14
  it('a job that does not name the milestone it gates blocks every assignment', async () => {
    const c = await setup('par2'); const p = { projectRoot: c.projectRoot, missionId: c.missionId };
    await setPlan({ ...p, objective: 'o', milestones: ms('m1', 'm2') });
    await startJob({ ...p, jobId: 'j1', kind: 'test' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).ready).toBeUndefined();
  });

  // V5-10 #14
  it('the resource budget refuses a duplicate identity but lets independent keys overlap', async () => {
    const c = await setup('par3'); const p = { projectRoot: c.projectRoot, missionId: c.missionId };
    await setPlan({ ...p, objective: 'o', milestones: ms('m1') });
    expect((await startJob({ ...p, jobId: 'a', kind: 'test', key: 'unit' })).ok).toBe(true);
    expect(await startJob({ ...p, jobId: 'b', kind: 'test', key: 'unit' })).toMatchObject({ ok: false, reason: 'already-running' });
    expect((await startJob({ ...p, jobId: 'c', kind: 'test', key: 'e2e' })).ok).toBe(true);
    expect(readPlan(c.projectRoot, c.missionId).jobs.filter((j) => j.status === 'running')).toHaveLength(2);
  });
});

describe('in-flight work stays attributable to its original controller', () => {
  // V5-10 #151
  it('a job keeps the session and generation that started it after takeover and a candidate change', async () => {
    const c = await setup('ctl'); const p = { projectRoot: c.projectRoot, missionId: c.missionId };
    await setPlan({ ...p, objective: 'o', milestones: ms('m1') });
    await setCandidate({ ...p, id: 'cand-1' });
    const a = await acquireController({ ...p, sessionKey: 'sess-A' });
    expect(a.generation).toBe(1);
    await startJob({ ...p, jobId: 'jA', kind: 'review', sessionKey: 'sess-A' });
    const b = await acquireController({ ...p, sessionKey: 'sess-B', now: Date.now() + 3600e3 });
    expect(b).toMatchObject({ ok: true, generation: 2, tookOver: true });
    await setCandidate({ ...p, id: 'cand-2' });
    const job = readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'jA');
    expect(job.by).toEqual({ session: 'sess-A', generation: 1 });
    expect(job.stale).toBe(true);
  });

  // V5-10 #151
  it('evidence of the earlier controller stays distinguishable from the current controller', async () => {
    const c = await setup('ctl2'); const p = { projectRoot: c.projectRoot, missionId: c.missionId };
    await setPlan({ ...p, objective: 'o', milestones: ms('m1') });
    await acquireController({ ...p, sessionKey: 'sess-A' });
    await addEvidence({ ...p, kind: 'test', ref: 'r1', candidate: '', sessionKey: 'sess-A' });
    await acquireController({ ...p, sessionKey: 'sess-B', now: Date.now() + 3600e3 });
    await addEvidence({ ...p, kind: 'test', ref: 'r2', candidate: '', sessionKey: 'sess-B' });
    const ev = readPlan(c.projectRoot, c.missionId).evidence;
    expect(ev.find((e) => e.ref === 'r1').by).toEqual({ session: 'sess-A', generation: 1 });
    expect(ev.find((e) => e.ref === 'r2').by).toEqual({ session: 'sess-B', generation: 2 });
  });
});

describe('review, checks and continuation in one task journey', () => {
  // V5-10 #224 #143
  it('the mandatory release check and review gate the publish command until both exist on the current candidate', async () => {
    const c = await setup('journey'); const p = { projectRoot: c.projectRoot, missionId: c.missionId };
    await setPlan({ ...p, objective: 'ship', milestones: ms('impl', 'verify'), releaseGates: ['release-verify', 'review'] });
    await setCandidate({ ...p, id: 'c1', version: '3.0.0' });
    const st0 = readPlan(c.projectRoot, c.missionId);
    expect(guardCommand('npm publish', { st: st0 })).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-verify', 'review'] });
    // continuation: the plan itself names the next step until work is done
    expect(nextStep(st0)).toMatchObject({ kind: 'milestone', milestone: 'impl' });
    await updateMilestone({ ...p, id: 'impl', status: 'done' });
    await startJob({ ...p, jobId: 'jv', kind: 'release-verify', blocks: 'verify' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('await-job');
    await endJob({ ...p, jobId: 'jv', outcome: 'success', ref: 'verify-out' });
    await addEvidence({ ...p, kind: 'release-verify', ref: 'verify-out' });
    expect(guardCommand('npm publish', { st: readPlan(c.projectRoot, c.missionId) })).toMatchObject({ allowed: false, missing: ['review'] });
    await addEvidence({ ...p, kind: 'review', ref: 'review-receipt' });
    await updateMilestone({ ...p, id: 'verify', status: 'done' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(guardCommand('npm publish', { st })).toMatchObject({ allowed: true, kind: 'publish' });
    expect(publishDecision(st, { version: '3.0.0' }).decision).toBe('eligible');
    expect(nextStep(st).kind).toBe('complete');
  });

  // V5-10 #143
  it('a candidate change invalidates the earlier review so the check is activated again', async () => {
    const c = await setup('journey2'); const p = { projectRoot: c.projectRoot, missionId: c.missionId };
    await setPlan({ ...p, objective: 'ship', milestones: ms('m1') });
    await setCandidate({ ...p, id: 'c1', version: '3.0.0' });
    for (const kind of ['release-verify', 'review']) await addEvidence({ ...p, kind, ref: kind });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '3.0.0' }).decision).toBe('eligible');
    await setCandidate({ ...p, id: 'c2', version: '3.0.0' });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '3.0.0' })).toMatchObject({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
  });
});

describe('an intermediate release carries the candidate and proof forward', () => {
  // V5-10 #462
  it('a verified intermediate release does not complete the parent and keeps the candidate evidence current for the next version', async () => {
    const c = await setup('carry'); const p = { projectRoot: c.projectRoot, missionId: c.missionId };
    await setPlan({ ...p, objective: 'v5', milestones: ms('a', 'b'), releaseGates: ['release-verify', 'review', 'release-grant'] });
    await updateMilestone({ ...p, id: 'a', status: 'done' });
    await setCandidate({ ...p, id: 'cand-X', version: '5.0.1' });
    for (const kind of ['release-verify', 'review']) await addEvidence({ ...p, kind, ref: kind });
    await grantRelease({ ...p, version: '5.0.1', by: 'owner' });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '5.0.1' }).decision).toBe('eligible');
    await recordRelease({ ...p, version: '5.0.1', verifiedRef: 'post-publish' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.complete).toBe(false);
    expect(nextStep(st)).toMatchObject({ kind: 'milestone', milestone: 'b' });
    expect(renderPlan(st, 2000)).toContain('intermediate unless all milestones are done');
    expect(publishDecision(st, { version: '5.0.1' }).decision).toBe('already-published');
    // proof stays bound to the same, still current candidate; only the new version needs its own grant
    expect(st.evidence.filter((e) => e.kind !== 'release-grant').every((e) => e.stale === false)).toBe(true);
    expect(publishDecision(st, { version: '5.0.2' })).toMatchObject({ decision: 'not-eligible', missing: ['release-grant'] });
  });
});
