// @test-size medium
// V5-02 wave-5: stopping the root with live work, queued work after reconnect, controller-fenced resume and
// reconciliation of existing jobs before any new reservation.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { dispatchStart, dispatchEnd, jobStart, jobEnd, goalStatus, stopGoal, resumeGoal, reconcileJobs } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { acquireController, releaseController, controllerStatus } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { setPlan, setCandidate, startJob, endJob, readPlan, nextStep } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const T0 = 1_800_000_000_000;
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });
const agent = (c, id) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true } });
const bg = (c, id, taskId) => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: id, tool_input: { command: 'yarn test', run_in_background: true }, tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: taskId } });
const notifyJob = (c, taskId, status) => say(c, `<task-notification> <task-id>${taskId}</task-id> <status>${status}</status> <summary>x</summary> </task-notification>`);
const ctxOf = (r) => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : '');
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const status = (c, s = c.sessionKey) => goalStatus(c.projectRoot, c.missionId, s);
const START = 'Mon Dec  9 10:00:00 2026';
const gone = () => ({ exists: false, start: null });
const alive = () => ({ exists: true, start: START });

async function planned() {
  const c = await setup('s1');
  await setPlan({ ...lib(c), objective: 'export', milestones: [{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'docs' }] });
  await setCandidate({ ...lib(c), id: 'c1', version: '1.0.0' });
  await say(c, 'Add a CSV export to the reports page.');
  // the first real Agent dispatch activates the Goal; it finished in the foreground
  await dispatchStart({ ...lib(c), sessionKey: 's1', toolUseId: 'w0', description: 'scout' });
  await dispatchEnd({ ...lib(c), sessionKey: 's1', toolUseId: 'w0', status: 'completed' });
  return c;
}

describe('stop the root while a worker and a test job are active', () => {
  // V5-02 #382
  it('owner STOP names the running worker and the background test job and marks both stop-requested', async () => {
    const c = await planned();
    await agent(c, 'w1');
    await bg(c, 'tb1', 'bq1');
    const out = ctxOf(await say(c, 'stop'));
    expect(out).toContain('[owner STOP]');
    expect(out).toContain('w1');
    expect(out).toMatch(/Background shells still running[^.]*job bq1/);
    const g = status(c);
    expect(g.stopped).toBeTruthy();
    expect(g.dispatches.find((d) => d.toolUseId === 'w1').stopRequested).toBe(true);
    expect(g.jobs.find((j) => j.taskId === 'bq1').stopRequested).toBe(true);
    expect(kinds(c, 'goal.stop')[0].data.running).toEqual(['w1']);
  });
  // V5-02 #382
  it('after the stop no new worker, job or plan reservation starts', async () => {
    const c = await planned();
    await agent(c, 'w1');
    await bg(c, 'tb1', 'bq1');
    await say(c, 'stop');
    const before = kinds(c, 'job.start').length;
    await agent(c, 'w2');
    await bg(c, 'tb2', 'bq2');
    expect(await startJob({ ...lib(c), jobId: 'suite', kind: 'test' })).toEqual({ ok: false, reason: 'owner-stop' });
    expect(kinds(c, 'job.start').length).toBe(before);
    expect(kinds(c, 'goal.job')).toHaveLength(1);
    expect(kinds(c, 'dispatch.end').find((e) => e.data.toolUseId === 'w2').data.reason).toBe('owner-stop');
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('stopped');
  });
  // V5-02 #382 #183
  it('a job whose process is provably gone is settled as cancelled at stop time; a live one stays named', async () => {
    const c = await planned();
    await jobStart({ ...lib(c), sessionKey: 's1', engine: 'codex', taskId: 'dead1', command: 'yarn test', pid: 4242, probe: alive });
    const r = await stopGoal({ ...lib(c), sessionKey: 's1', probe: gone });
    expect(r.jobs).toEqual([]);
    expect(readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'bash-dead1').status).toBe('cancelled');
    const c2 = await planned();
    await jobStart({ ...lib(c2), sessionKey: 's1', engine: 'codex', taskId: 'live1', command: 'yarn test', pid: 4243, probe: alive });
    const r2 = await stopGoal({ ...lib(c2), sessionKey: 's1', probe: alive });
    expect(r2.jobs).toEqual([{ taskId: 'live1', pid: 4243, liveness: 'alive' }]);
    expect(readPlan(c2.projectRoot, c2.missionId).jobs.find((j) => j.jobId === 'bash-live1').status).toBe('running');
  });
  // V5-02 #183
  it('an owned job that later reports success after the stop is recorded as cancelled with the reported outcome kept', async () => {
    const c = await planned();
    await bg(c, 'tb1', 'bq1');
    await say(c, 'stop');
    await notifyJob(c, 'bq1', 'completed');
    const end = kinds(c, 'job.end').find((e) => e.data.jobId === 'bash-bq1');
    expect(end.data).toMatchObject({ outcome: 'cancelled', reported: 'success' });
    expect(readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'bash-bq1').status).toBe('cancelled');
  });
});

describe('queued work after reconnect', () => {
  // V5-02 #384
  it('a reconnect acknowledgement keeps the stop and leaves queued work unscheduled', async () => {
    const c = await planned();
    await agent(c, 'w1');
    await say(c, 'stop');
    const starts = kinds(c, 'job.start').length;
    await say(c, 'ok');
    expect(status(c).stopped).toBeTruthy();
    await agent(c, 'queued1');
    expect(kinds(c, 'job.start').length).toBe(starts);
    expect(kinds(c, 'goal.resume')).toHaveLength(0);
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('stopped');
  });
  // V5-02 #384
  it('a question after reconnect does not resume either', async () => {
    const c = await planned();
    await say(c, 'stop');
    await say(c, 'what is still running?');
    expect(status(c).stopped).toBeTruthy();
    expect(kinds(c, 'goal.resume')).toHaveLength(0);
  });
});

describe('explicit resume under the controller fence', () => {
  // V5-02 #386
  it('the controller holder resumes with its generation; the transition is persisted and the fence is unchanged', async () => {
    const c = await planned();
    const lease = await acquireController({ ...lib(c), sessionKey: 's1' });
    await agent(c, 'w1');
    await say(c, 'stop');
    const r = await resumeGoal({ ...lib(c), sessionKey: 's1', controllerGeneration: lease.generation });
    expect(r).toEqual({ ok: true, resumed: true });
    expect(status(c).stopped).toBeNull();
    expect(kinds(c, 'goal.resume')).toHaveLength(1);
    expect(kinds(c, 'goal.resume')[0].data.goalId).toBe(status(c).goalId);
    expect(status(c).dispatches.find((d) => d.toolUseId === 'w1').status).toBe('killed');
    expect(controllerStatus(c.projectRoot, c.missionId)).toMatchObject({ owner: 's1', generation: lease.generation, active: true });
  });
  // V5-02 #386
  it('a resume while another session holds the controller is refused and the goal stays stopped', async () => {
    const c = await planned();
    await say(c, 'stop');
    await acquireController({ ...lib(c), sessionKey: 's2' });
    const r = await resumeGoal({ ...lib(c), sessionKey: 's1' });
    expect(r).toEqual({ ok: false, resumed: false, reason: 'controller-held' });
    expect(status(c).stopped).toBeTruthy();
    expect(kinds(c, 'goal.resume')).toHaveLength(0);
    expect(controllerStatus(c.projectRoot, c.missionId)).toMatchObject({ owner: 's2', generation: 1 });
  });
  // V5-02 #386
  it('a resume with a superseded generation is refused as stale', async () => {
    const c = await planned();
    const first = await acquireController({ ...lib(c), sessionKey: 's1' });
    await releaseController({ ...lib(c), sessionKey: 's1' });
    const second = await acquireController({ ...lib(c), sessionKey: 's1' });
    expect(second.generation).toBe(first.generation + 1);
    await say(c, 'stop');
    expect(await resumeGoal({ ...lib(c), sessionKey: 's1', controllerGeneration: first.generation })).toMatchObject({ ok: false, reason: 'stale-generation' });
    expect(status(c).stopped).toBeTruthy();
    expect(await resumeGoal({ ...lib(c), sessionKey: 's1', controllerGeneration: second.generation })).toMatchObject({ ok: true, resumed: true });
  });
  // V5-02 #386
  it('an owner resume prompt in a session without the controller leaves the goal stopped', async () => {
    const c = await planned();
    await say(c, 'stop');
    await acquireController({ ...lib(c), sessionKey: 's2' });
    await say(c, 'tiếp tục với M2');
    expect(status(c).stopped).toBeTruthy();
    expect(kinds(c, 'goal.resume')).toHaveLength(0);
  });
  // V5-02 #386 #451 (S30 installed replay): the refused resume prompt lifts the journal STOP, but the goal is still
  // stopped, so the fence must keep refusing new work after the foreign lease is released, until a resume is recorded.
  it('a goal still stopped after a refused resume admits no new dispatch once the lease is released', async () => {
    const c = await planned();
    await say(c, 'stop');
    await acquireController({ ...lib(c), sessionKey: 's2' });
    await say(c, 'tiếp tục với M2');
    await releaseController({ ...lib(c), sessionKey: 's2' });
    await agent(c, 'w9');
    expect(status(c).stopped).toBeTruthy();
    expect(kinds(c, 'dispatch.end').find((e) => e.data.toolUseId === 'w9')?.data.reason).toBe('owner-stop');
    // control: a resume prompt with no foreign lease is recorded, reopens the goal and admits the next dispatch
    await say(c, 'tiếp tục làm M2 đi');
    expect(status(c).stopped).toBeNull();
    expect(kinds(c, 'goal.resume')).toHaveLength(1);
    await agent(c, 'w10');
    expect(kinds(c, 'dispatch.end').find((e) => e.data.toolUseId === 'w10')).toBeUndefined();
    expect(status(c).dispatches.find((d) => d.toolUseId === 'w10').status).toBe('running');
  });
});

describe('controller authority and existing jobs before new reservations', () => {
  // V5-02 #62
  it('a session without controller authority cannot reserve a worker or a plan job', async () => {
    const c = await planned();
    await acquireController({ ...lib(c), sessionKey: 's1' });
    const d = await dispatchStart({ ...lib(c), sessionKey: 's2', toolUseId: 'x1', description: 'foreign', background: true });
    expect(d).toMatchObject({ ok: false, reason: 'controller-held', controllerHeld: true });
    expect(await startJob({ ...lib(c), jobId: 'j1', kind: 'test', sessionKey: 's2' })).toMatchObject({ ok: false, reason: 'controller-held' });
    expect(kinds(c, 'dispatch').filter((e) => e.sessionKey === 's2')).toHaveLength(0);
    expect(readPlan(c.projectRoot, c.missionId).jobs).toHaveLength(0);
    expect((await startJob({ ...lib(c), jobId: 'j1', kind: 'test', sessionKey: 's1' })).ok).toBe(true);
  });
  // V5-02 #62 #387
  it('the canonical plan state refuses a second reservation of the same running job', async () => {
    const c = await planned();
    expect((await startJob({ ...lib(c), jobId: 'j1', kind: 'test', key: 'export' })).ok).toBe(true);
    expect(await startJob({ ...lib(c), jobId: 'j2', kind: 'test', key: 'export' })).toEqual({ ok: false, reason: 'already-running' });
    expect(await startJob({ ...lib(c), jobId: 'j1', kind: 'lint' })).toEqual({ ok: false, reason: 'duplicate-job-id' });
  });
  // V5-02 #387
  it('a deadline-passed job is reconciled before the next attempt may start', async () => {
    const c = await planned();
    await startJob({ ...lib(c), jobId: 'v1', kind: 'test', key: 'k', hostId: 'h1', deadlineMs: 1000, now: T0 });
    expect(nextStep(readPlan(c.projectRoot, c.missionId, { now: T0 + 5000 }))).toMatchObject({ kind: 'reconcile-job', job: { jobId: 'v1' } });
    expect(await startJob({ ...lib(c), jobId: 'v2', kind: 'test', key: 'k', now: T0 + 5000 })).toMatchObject({ reason: 'unreconciled-timeout' });
    await endJob({ ...lib(c), jobId: 'v1', outcome: 'failure', ref: 'host h1 reports exit 1' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId, { now: T0 + 6000 }))).toMatchObject({ kind: 'recover-job', strategy: 'retry' });
    expect(await startJob({ ...lib(c), jobId: 'v2', kind: 'test', key: 'k', now: T0 + 6000 })).toMatchObject({ ok: true, attempt: 2 });
  });
  // V5-02 #387
  it('a recovered job whose process is gone is settled before any new dispatch is chosen', async () => {
    const c = await planned();
    await jobStart({ ...lib(c), sessionKey: 's1', engine: 'codex', taskId: 't1', command: 'yarn test', pid: 4242, probe: alive });
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('await-job');
    const settled = await reconcileJobs({ ...lib(c), sessionKey: 's1', probe: gone });
    expect(settled).toMatchObject([{ taskId: 't1', liveness: 'dead', settled: true }]);
    expect(readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'bash-t1').status).toBe('failure');
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'recover-job', job: { jobId: 'bash-t1' } });
    expect(await jobEnd({ ...lib(c), sessionKey: 's1', taskId: 't1', status: 'completed' })).toEqual({ ok: true, duplicate: true });
  });
});
