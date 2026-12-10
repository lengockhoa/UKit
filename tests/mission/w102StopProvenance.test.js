// @test-size medium
// Wave 10 (N=2) V5-09: STOP fence entry, provenance of background/review evidence, mismatch reconciliation.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import {
  setPlan, setCandidate, addEvidence, startJob, endJob, intendMutation, readPlan, reconcile,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { readActive, readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });
async function base() {
  const c = await setup('s1');
  await setPlan({ ...A(c), objective: 'o', milestones: [{ id: 'M1', title: 'impl' }] });
  await setCandidate({ ...A(c), id: 'c1', version: '1.0.0' });
  return c;
}

describe('provenance of scheduler, review and background results', () => {
  // V5-09 #69
  it('evidence and jobs keep the producing session and controller generation as distinct provenance', async () => {
    const c = await base();
    await addEvidence({ ...A(c), kind: 'test', ref: 'vitest', sessionKey: 's2' });
    await acquireController({ ...A(c), sessionKey: 's1' });
    await addEvidence({ ...A(c), kind: 'review', ref: 'APPROVED', sessionKey: 's1' });
    await startJob({ ...A(c), jobId: 'bg1', kind: 'verify', sessionKey: 's1' });
    const st = plan(c);
    const rev = st.evidence.find((e) => e.kind === 'review');
    const tst = st.evidence.find((e) => e.kind === 'test');
    expect(rev.by.session).toBe('s1');
    expect(typeof rev.by.generation).toBe('number');
    expect(tst.by.session).toBe('s2');
    expect(tst.by.generation).toBeUndefined();
    expect(st.jobs.find((j) => j.jobId === 'bg1').by.session).toBe('s1');
  });

  // V5-09 #77
  it('a result for another candidate than the job ran on is recorded as failure with both ids, never success', async () => {
    const c = await base();
    await startJob({ ...A(c), jobId: 'j1', kind: 'review' });
    const r = await endJob({ ...A(c), jobId: 'j1', outcome: 'success', candidate: 'c2' });
    expect(r.outcome).toBe('failure');
    expect(r.candidateMismatch).toEqual({ requested: 'c1', executed: 'c2' });
    const j = plan(c).jobs.find((x) => x.jobId === 'j1');
    expect(j.status).toBe('failure');
  });

  // V5-09 #77
  it('reconcile names a changed candidate and requires rerunning verification before reuse', async () => {
    const c = await base();
    const out = reconcile(plan(c), { candidate: 'c9' });
    expect(out.mismatches.join(' ')).toMatch(/candidate changed \(c1 -> c9\)/);
    expect(out.actions.join(' ')).toMatch(/rerun required verification/);
  });

  // V5-09 #77
  it('a job result with a different executed scope is a failure carrying both scopes', async () => {
    const c = await base();
    await startJob({ ...A(c), jobId: 'j2', kind: 'verify', scope: 'tests/a' });
    const r = await endJob({ ...A(c), jobId: 'j2', outcome: 'success', scope: 'tests/b' });
    expect(r.outcome).toBe('failure');
    expect(r.scopeMismatch).toEqual({ requested: 'tests/a', executed: 'tests/b' });
  });

  // V5-09 #78
  it('a conflicting late delivery is kept as a job conflict and the recorded outcome stands', async () => {
    const c = await base();
    await startJob({ ...A(c), jobId: 'j3', kind: 'verify' });
    await endJob({ ...A(c), jobId: 'j3', outcome: 'failure', ref: 'first' });
    const r = await endJob({ ...A(c), jobId: 'j3', outcome: 'success', ref: 'late' });
    expect(r.conflict).toEqual({ recorded: 'failure', received: 'success', ref: 'late' });
    expect(readEvents(c.projectRoot, c.missionId).some((e) => e.kind === 'job.conflict')).toBe(true);
    expect(plan(c).jobs.find((x) => x.jobId === 'j3').status).toBe('failure');
  });
});

describe('STOP fence on background operations', () => {
  // V5-09 #91
  it('after STOP a new job and mutation intent are refused with owner-stop while the standing STOP is on the plan', async () => {
    const c = await base();
    await startJob({ ...A(c), jobId: 'run1', kind: 'verify' });
    await say(c, 'stop everything now');
    c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
    expect((await startJob({ ...A(c), jobId: 'run2', kind: 'verify' })).reason).toBe('owner-stop');
    expect((await intendMutation({ ...A(c), id: 'm1', action: 'git push' })).reason).toBe('owner-stop');
    expect(plan(c).ownerStop).toBeTruthy();
  });
});
