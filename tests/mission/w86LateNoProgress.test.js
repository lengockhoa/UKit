// @test-size medium
// Wave 8 (N=6) V5-09: late results and observed effects while a task is stopped, and no-progress recovery
// (bounded, attributable, never repeating unproductive work on unchanged conditions).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { jobStart, jobEnd, jobLiveness, reconcileJobs, goalStatus, stopGoal } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import {
  setPlan, setCandidate, startJob, endJob, recordRelease, setPlanBlocker, updateMilestone, suspend,
  readPlan, nextStep, publishDecision, renderPlan, jobRecovery,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
const plan = (c) => readPlan(c.projectRoot, c.missionId);
const job = (c, id) => plan(c).jobs.find((j) => j.jobId === id);
const starts = (c) => kinds(c, 'job.start').filter((e) => !e.data.jobId.startsWith('dispatch-'));
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const hook = (c, payload, sid = c.sessionKey) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: sid, ...payload } });
const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });
const agent = (c, id) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true } });
const status = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey);
const cli = async (c, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return { out: lines.join('\n'), code: process.exitCode }; };
const START = 'Mon Dec  9 10:00:00 2026';
const alive = () => ({ exists: true, start: START });
const gone = () => ({ exists: false, start: null });

async function planned(gates) {
  const c = await setup('s1');
  await setPlan({ ...A(c), objective: 'export', milestones: [{ id: 'M1', title: 'impl' }, { id: 'M2', title: 'docs' }], ...(gates ? { releaseGates: gates } : {}) });
  await setCandidate({ ...A(c), id: 'c1', version: '1.0.0' });
  await say(c, 'Add a CSV export to the reports page.');
  await agent(c, 'w0');
  await hook(c, { hook_event_name: 'UserPromptSubmit', prompt: '<task-notification><tool-use-id>w0</tool-use-id><status>completed</status></task-notification>' });
  return c;
}

describe('late results while the task stays stopped', () => {
  // V5-09 #281
  // V5-09 #92
  it('a worker result arriving after STOP is recorded as cancelled history and the task stays stopped', async () => {
    const c = await planned();
    await agent(c, 'w1');
    await say(c, 'stop');
    await hook(c, { hook_event_name: 'UserPromptSubmit', prompt: '<task-notification><tool-use-id>w1</tool-use-id><status>completed</status></task-notification>' });
    const st = plan(c);
    expect(st.jobs.find((j) => j.jobId === 'dispatch-w1')).toMatchObject({ status: 'cancelled', reported: 'success' });
    expect(nextStep(st).kind).toBe('stopped');
    expect(publishDecision(st, { version: '1.0.0' }).decision).toBe('stopped');
    const r = await closureCheck({ ...A(c), sessionKey: 's1' });
    expect(r.verdict).toBe('not-closable');
    expect(r.ownerStop).toBeTruthy();
  });

  // V5-09 #88
  it('late results keep their supported input and failure semantics: unknown statuses are rejected and a late failure stays a failure report', async () => {
    const c = await planned();
    await jobStart({ ...A(c), sessionKey: 's1', engine: 'codex', taskId: 'bq1', command: 'yarn test' });
    expect(await jobEnd({ ...A(c), sessionKey: 's1', taskId: 'bq1', status: 'exploded' })).toEqual({ ok: false, reason: 'invalid' });
    expect(await endJob({ ...A(c), jobId: 'bash-bq1', outcome: 'maybe' })).toEqual({ ok: false, reason: 'invalid' });
    await say(c, 'stop');
    await jobEnd({ ...A(c), sessionKey: 's1', taskId: 'bq1', status: 'failed' });
    expect(plan(c).jobs.find((j) => j.jobId === 'bash-bq1')).toMatchObject({ status: 'cancelled', reported: 'failure' });
    expect(await jobEnd({ ...A(c), sessionKey: 's1', taskId: 'bq1', status: 'completed' })).toEqual({ ok: true, duplicate: true });
    expect(kinds(c, 'goal.job.end')).toHaveLength(1);
  });

  // V5-09 #90
  // V5-09 #151
  it('a late background result stays attributed to the goal, host task and plan job that launched it', async () => {
    const c = await planned();
    const goalId = status(c).goalId;
    await jobStart({ ...A(c), sessionKey: 's1', engine: 'codex', taskId: 'bq2', command: 'yarn test:unit' });
    await say(c, 'stop');
    await jobEnd({ ...A(c), sessionKey: 's1', taskId: 'bq2', status: 'completed' });
    const j = plan(c).jobs.find((x) => x.jobId === 'bash-bq2');
    expect(j).toMatchObject({ owner: goalId, hostId: 'bq2', key: 'bq2', ref: 'bq2', status: 'cancelled' });
    expect(kinds(c, 'goal.job.end')[0]).toMatchObject({ sessionKey: 's1', data: { goalId, taskId: 'bq2', status: 'completed' } });
  });

  // V5-09 #93
  // V5-09 #291
  it('a late result bound to a superseded candidate is stale history and cannot drive recovery on the current candidate', async () => {
    const c = await planned();
    await startJob({ ...A(c), jobId: 'rv', kind: 'review' });
    await setCandidate({ ...A(c), id: 'c2', version: '1.0.1' });
    await endJob({ ...A(c), jobId: 'rv', outcome: 'failure', ref: 'late review' });
    const st = plan(c);
    expect(st.jobs.find((j) => j.jobId === 'rv')).toMatchObject({ status: 'failure', candidate: 'c1', stale: true });
    expect(nextStep(st)).toEqual({ kind: 'milestone', milestone: 'M1', action: 'Start M1: impl' });
    const r = await endJob({ ...A(c), jobId: 'rv2', outcome: 'success' });
    expect(r.ok).toBe(true); // an unknown job id end is an event, but it never becomes a job
    expect(plan(c).jobs.some((j) => j.jobId === 'rv2')).toBe(false);
  });

  // V5-09 #95
  // V5-09 #156
  // V5-09 #296
  it('a process the adapter cannot observe stays running with liveness unknown and is never settled as dead or passed', async () => {
    const c = await planned();
    await jobStart({ ...A(c), sessionKey: 's1', engine: 'codex', taskId: 'nopid', command: 'yarn build' });
    const rows = await reconcileJobs({ ...A(c), sessionKey: 's1' });
    expect(rows).toEqual([expect.objectContaining({ taskId: 'nopid', status: 'running', liveness: 'unknown', settled: false })]);
    expect(plan(c).jobs.find((j) => j.jobId === 'bash-nopid').status).toBe('running');
    const r = await closureCheck({ ...A(c), sessionKey: 's1' });
    expect(r.items).toContain('open job nopid');
    const out = (await cli(c, 'job', 'status')).out;
    expect(out).toContain('job nopid running pid=none liveness=unknown');
  });

  // V5-09 #288
  it('after STOP a still-alive job is reported as still alive with its pid, and a gone one is settled as killed', async () => {
    const c = await planned();
    await jobStart({ ...A(c), sessionKey: 's1', engine: 'codex', taskId: 'live', command: 'yarn e2e', pid: 5151, probe: alive });
    const s = await stopGoal({ ...A(c), sessionKey: 's1', probe: alive });
    expect(s.jobs).toEqual([{ taskId: 'live', pid: 5151, liveness: 'alive' }]);
    expect(jobLiveness({ ...A(c), sessionKey: 's1', probe: alive })[0]).toMatchObject({ stillAlive: true, stopRequested: true });
    await reconcileJobs({ ...A(c), sessionKey: 's1', probe: gone });
    expect(status(c).jobs.find((j) => j.taskId === 'live').status).toBe('failed');
    expect(plan(c).jobs.find((j) => j.jobId === 'bash-live')).toMatchObject({ status: 'cancelled', reported: 'failure' });
  });

  // V5-09 #292
  it('a claimed effect stays open while no authoritative result exists: a silent job past its deadline is a timeout to reconcile, not a success', async () => {
    const c = await planned();
    await startJob({ ...A(c), jobId: 'pub-check', kind: 'registry', hostId: 'h9', deadlineMs: 1000, now: Date.now() - 60_000 });
    const st = plan(c);
    expect(st.jobs.find((j) => j.jobId === 'pub-check')).toMatchObject({ status: 'timeout', derived: 'deadline-passed' });
    expect(nextStep(st)).toMatchObject({ kind: 'reconcile-job', job: { jobId: 'pub-check', hostId: 'h9' } });
    expect(renderPlan(st)).toContain('check host task h9 (registry) before any retry');
  });

  // V5-09 #96
  // V5-09 #353
  it('validation happens at endJob before any downstream effect: a success on another scope is recorded as a failure and feeds recovery', async () => {
    const c = await planned(['tests']);
    await startJob({ ...A(c), jobId: 't1', kind: 'tests', scope: 'tests/export' });
    const r = await endJob({ ...A(c), jobId: 't1', outcome: 'success', scope: 'tests/other' });
    expect(r).toMatchObject({ outcome: 'failure', scopeMismatch: { requested: 'tests/export', executed: 'tests/other' } });
    const st = plan(c);
    expect(st.jobs.find((j) => j.jobId === 't1').status).toBe('failure');
    expect(nextStep(st)).toMatchObject({ kind: 'recover-job', strategy: 'retry', job: { jobId: 't1' } });
    expect(publishDecision(st, { version: '1.0.0' }).decision).toBe('not-eligible');
  });

  // V5-09 #355
  it('a success that reports no executed scope for a scoped job is kept but its executed scope is marked unknown', async () => {
    const c = await planned();
    await startJob({ ...A(c), jobId: 't2', kind: 'tests', scope: 'tests/export' });
    await endJob({ ...A(c), jobId: 't2', outcome: 'success' });
    expect(job(c, 't2')).toMatchObject({ status: 'success', executedScope: 'unknown' });
    await startJob({ ...A(c), jobId: 't3', kind: 'tests', key: 'b', scope: 'tests/export' });
    await endJob({ ...A(c), jobId: 't3', outcome: 'success', scope: 'tests/export' });
    expect(job(c, 't3')).toMatchObject({ status: 'success', executedScope: 'tests/export' });
  });
});

describe('no-progress recovery', () => {
  // V5-09 #341
  // V5-09 #492
  it('unchanged conditions never start the same work twice: duplicate id, already-running and exhausted attempts are refused or escalated', async () => {
    const c = await planned();
    expect(await startJob({ ...A(c), jobId: 'j1', kind: 'tests' })).toMatchObject({ ok: true, attempt: 1 });
    expect(await startJob({ ...A(c), jobId: 'j1', kind: 'tests' })).toEqual({ ok: false, reason: 'duplicate-job-id' });
    expect(await startJob({ ...A(c), jobId: 'j1b', kind: 'tests' })).toEqual({ ok: false, reason: 'already-running' });
    expect(starts(c)).toHaveLength(1);
    for (const id of ['j1', 'j2', 'j3']) {
      if (id !== 'j1') await startJob({ ...A(c), jobId: id, kind: 'tests' });
      await endJob({ ...A(c), jobId: id, outcome: 'failure', ref: 'same error' });
    }
    expect(nextStep(plan(c))).toMatchObject({ kind: 'recover-job', strategy: 'escalate' });
    const n = readEvents(c.projectRoot, c.missionId).length;
    expect(nextStep(plan(c))).toMatchObject({ strategy: 'escalate' });
    expect(readEvents(c.projectRoot, c.missionId).length).toBe(n);
  });

  // V5-09 #145
  it('with every open milestone parked on a blocker and nothing to recover, the next step is blocked rather than more work', async () => {
    const c = await planned();
    await updateMilestone({ ...A(c), id: 'M2', status: 'done' });
    await setPlanBlocker({ ...A(c), id: 'db', cause: 'test DB down', prerequisite: 'DB_URL reachable', milestone: 'M1' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'blocked', blockers: [{ id: 'db', prerequisite: 'DB_URL reachable' }] });
  });

  // V5-09 #149
  it('recovery keeps its input and failure semantics: missing kind is invalid and a custom attempt bound is honoured', async () => {
    const c = await planned();
    expect(await startJob({ ...A(c), jobId: 'x' })).toEqual({ ok: false, reason: 'invalid' });
    await setPlan({ ...A(c), objective: 'export', milestones: [{ id: 'M1', title: 'impl' }], maxJobAttempts: 1 });
    await startJob({ ...A(c), jobId: 'k1', kind: 'lint' });
    await endJob({ ...A(c), jobId: 'k1', outcome: 'failure' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'recover-job', strategy: 'reassign' });
    expect(jobRecovery({ jobs: [], maxJobAttempts: 3 }, { kind: 'lint', candidate: '', key: '' })).toBe('retry');
  });

  // V5-09 #152
  // V5-09 #354
  it('each attempt records its trigger, attempt number, host id and deadline; the recovery step names the exact failed operation', async () => {
    const c = await planned();
    const now = Date.now();
    await startJob({ ...A(c), jobId: 'a1', kind: 'tests', hostId: 'task-1', deadlineMs: 600_000, now });
    await endJob({ ...A(c), jobId: 'a1', outcome: 'failure', ref: 'exit 1 in export.test.js' });
    expect(await startJob({ ...A(c), jobId: 'a2', kind: 'tests', hostId: 'task-2' })).toMatchObject({ ok: true, attempt: 2 });
    const sd = starts(c).map((e) => e.data);
    expect(sd[0]).toMatchObject({ jobId: 'a1', hostId: 'task-1', attempt: 1, startedAt: now, deadlineAt: now + 600_000, candidate: 'c1' });
    expect(sd[1]).toMatchObject({ jobId: 'a2', attempt: 2 });
    await endJob({ ...A(c), jobId: 'a2', outcome: 'failure', ref: 'exit 1 again' });
    const st = plan(c);
    expect(nextStep(st)).toEqual({ kind: 'recover-job', job: { jobId: 'a2', kind: 'tests', key: '', status: 'failure' }, strategy: 'reassign' });
    expect(renderPlan(st)).toContain('next (recover-job): reassign tests (a2 failure)');
    expect(st.jobs.find((j) => j.jobId === 'a1').ref).toBe('exit 1 in export.test.js');
  });

  // V5-09 #351
  it('a failure that ended before a later post-publish-verified release is inapplicable to recovery and no longer drives it', async () => {
    const c = await planned();
    await startJob({ ...A(c), jobId: 'old', kind: 'smoke', candidate: '' });
    await endJob({ ...A(c), jobId: 'old', outcome: 'failure' });
    expect(nextStep(plan(c)).kind).toBe('recover-job');
    await new Promise((r) => setTimeout(r, 5));
    await recordRelease({ ...A(c), version: '1.0.0', verifiedRef: 'npm view 1.0.0' });
    expect(nextStep(plan(c))).toEqual({ kind: 'milestone', milestone: 'M1', action: 'Start M1: impl' });
  });

  // V5-09 #357
  it('an exhausted recovery yields a durable blocker; the closure report names its cause and the resume trigger', async () => {
    const c = await planned();
    for (const id of ['f1', 'f2', 'f3']) { await startJob({ ...A(c), jobId: id, kind: 'tests' }); await endJob({ ...A(c), jobId: id, outcome: 'failure' }); }
    expect(nextStep(plan(c)).strategy).toBe('escalate');
    await setPlanBlocker({ ...A(c), id: 'flaky-db', cause: 'test database unreachable', prerequisite: 'DB_URL reachable' });
    expect(nextStep(plan(c))).toMatchObject({ kind: 'blocked' });
    const r = await closureCheck({ ...A(c), sessionKey: 's1' });
    expect(r.items).toContain('plan blocker flaky-db: test database unreachable; resume when: DB_URL reachable');
  });

  // V5-09 #156
  it('a suspended plan says honestly whether a recorded job may still be alive', async () => {
    const c = await planned();
    await startJob({ ...A(c), jobId: 'bg', kind: 'tests', hostId: 'h1' });
    await suspend({ ...A(c), reason: 'host quota reached' });
    expect(renderPlan(plan(c))).toContain('SUSPENDED: host quota reached — a recorded job may still be alive (reconcile its host id)');
    await endJob({ ...A(c), jobId: 'bg', outcome: 'success' });
    await suspend({ ...A(c), reason: 'host quota reached' });
    expect(renderPlan(plan(c))).toContain('nothing is running');
  });

  // V5-09 #152
  it('a replayed result that disagrees with the recorded outcome is kept as a conflict, never applied', async () => {
    const c = await planned();
    await startJob({ ...A(c), jobId: 'q', kind: 'tests' });
    await endJob({ ...A(c), jobId: 'q', outcome: 'failure', ref: 'r1' });
    expect(await endJob({ ...A(c), jobId: 'q', outcome: 'success', ref: 'r2' })).toMatchObject({ duplicate: true, conflict: { recorded: 'failure', received: 'success' } });
    const j = job(c, 'q');
    expect(j.status).toBe('failure');
    expect(j.conflicts[0]).toMatchObject({ recorded: 'failure', received: 'success', ref: 'r2' });
  });
});

