// @test-size medium
// Wave 8 (N=3) V5-08: authentic host job recovery. A background job launched through the real hook or CLI entry point
// reaches exactly one correctly attributed end result, also when its end arrives after a resume under a new session id.
import { spawn } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { goalStatus, jobStart, jobEnd, jobLiveness, reconcileJobs } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { setPlan, setCandidate, readPlan, nextStep, renderPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const NONE = { code: 0, stdout: '', stderr: '' };
const hook = (c, sid, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: sid, ...payload } });
const prompt = (c, sid, text) => hook(c, sid, { hook_event_name: 'UserPromptSubmit', prompt: text });
const bg = (c, sid, taskId, command = 'yarn test') => hook(c, sid, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: `tu-${taskId}`, tool_input: { command, run_in_background: true }, tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: taskId } });
const notify = (c, sid, taskId, status) => prompt(c, sid, `<task-notification> <task-id>${taskId}</task-id> <status>${status}</status> <summary>x</summary> </task-notification>`);
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const planJob = (c, id) => readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === id);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const cli = async (c, sessionKey, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey }); return { out: lines.join('\n'), code: process.exitCode }; };
const fake = (table) => (pid) => table[pid] || { exists: false, start: null };
const START = 'Mon Dec  9 10:00:00 2026';

async function withGoal({ plan = true } = {}) {
  const c = await setup('s1');
  if (plan) {
    await setPlan({ ...lib(c), objective: 'green suite', milestones: [{ id: 'M1', title: 'fix failures' }] });
    await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
  }
  await prompt(c, 's1', 'Run the full test suite and fix failures.');
  await hook(c, 's1', { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'toolu_a', tool_input: { description: 'x', subagent_type: 'g' } });
  return c;
}

describe('end delivered after a resume under a new session id (product fix)', () => {
  // V5-08 #275
  it('the job launched by the previous session is ended by the notification the resumed session receives', async () => {
    const c = await withGoal();
    await bg(c, 's1', 'bq1');
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('await-job');
    expect(await notify(c, 's2', 'bq1', 'completed')).toEqual(NONE);
    expect(goalStatus(c.projectRoot, c.missionId, 's1').jobs[0]).toMatchObject({ taskId: 'bq1', status: 'completed' });
    expect(planJob(c, 'bash-bq1')).toMatchObject({ status: 'success', ref: 'bq1' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'milestone', milestone: 'M1' });
  });

  // V5-08 #261
  it('the cross-session end is attributed to the launching session and goal, and names the session that delivered it', async () => {
    const c = await withGoal();
    await bg(c, 's1', 'bq1');
    const goalId = goalStatus(c.projectRoot, c.missionId, 's1').goalId;
    await notify(c, 's2', 'bq1', 'failed');
    const end = kinds(c, 'goal.job.end');
    expect(end).toHaveLength(1);
    expect(end[0]).toMatchObject({ sessionKey: 's1', data: { goalId, taskId: 'bq1', status: 'failed', endedBy: 's2' } });
    expect(kinds(c, 'job.end').map((e) => e.data.outcome)).toEqual(['failure']);
  });

  // V5-08 #488
  it('the resumed session restore shows the open job before the end and no open job after it', async () => {
    const c = await withGoal();
    await bg(c, 's1', 'bq1');
    const before = (await renderRestore({ ...lib(c), sessionKey: 's2', git: {} })).text;
    expect(before).toContain('- open job bq1');
    expect(before).toContain('[from a previous session]');
    await notify(c, 's2', 'bq1', 'completed');
    const after = (await renderRestore({ ...lib(c), sessionKey: 's2', git: {} })).text;
    expect(after).not.toContain('- open job bq1');
    expect(after).toContain('0 open job(s)');
  });

  // V5-08 #276
  it('a replayed end from either session after the cross-session end is a duplicate and adds no event', async () => {
    const c = await withGoal();
    await bg(c, 's1', 'bq1');
    await notify(c, 's2', 'bq1', 'completed');
    expect(await jobEnd({ ...lib(c), sessionKey: 's2', taskId: 'bq1', status: 'failed' })).toEqual({ ok: true, duplicate: true });
    await notify(c, 's1', 'bq1', 'failed');
    expect(kinds(c, 'goal.job.end')).toHaveLength(1);
    expect(kinds(c, 'job.end')).toHaveLength(1);
    expect(planJob(c, 'bash-bq1').status).toBe('success');
  });

  // V5-08 #74
  it('preserved behaviour: an end for a task id no session launched is still a silent no-op', async () => {
    const c = await withGoal();
    expect(await jobEnd({ ...lib(c), sessionKey: 's2', taskId: 'nobody', status: 'completed' })).toEqual({ ok: true, skipped: 'unknown-job' });
    expect(kinds(c, 'goal.job.end')).toHaveLength(0);
  });

  // V5-08 #272
  it('an owner STOP recorded by the launching session still turns a cross-session end into cancelled with the reported result', async () => {
    const c = await withGoal();
    await bg(c, 's1', 'bq1');
    await prompt(c, 's1', 'STOP');
    expect(goalStatus(c.projectRoot, c.missionId, 's1').jobs[0].stopRequested).toBe(true);
    await notify(c, 's2', 'bq1', 'completed');
    expect(kinds(c, 'job.end')[0].data).toMatchObject({ outcome: 'cancelled', reported: 'success' });
  });

  // V5-08 #79
  it('the omp terminal notice delivered to a new session ends the job the old session launched', async () => {
    const c = await withGoal();
    await hook(c, 's1', { hook_event_name: 'PostToolUse', ukit_harness: 'omp', tool_name: 'Bash', tool_use_id: 'o1', tool_input: { command: 'yarn test' }, tool_output: { output: 'x', details: { async: { state: 'running', jobId: 'bg_1' } } }, tool_response: { output: 'x', details: { async: { state: 'running', jobId: 'bg_1' } } } });
    expect(goalStatus(c.projectRoot, c.missionId, 's1').jobs[0]).toMatchObject({ taskId: 'bg_1', status: 'running' });
    await hook(c, 's2', { hook_event_name: 'Notification', ukit_harness: 'omp', ukit_omp_jobs: [{ jobId: 'bg_1', type: 'bash', status: 'completed' }] });
    expect(planJob(c, 'bash-bg_1').status).toBe('success');
  });

  // V5-08 #270
  it('the Codex CLI job end from a new session reports the real status and settles the old session job', async () => {
    const c = await withGoal();
    expect((await cli(c, 's1', 'job', 'start', 'cx1', 'yarn', 'test')).out).toContain('job cx1 started on goal');
    const r = await cli(c, 's2', 'job', 'end', 'cx1', 'killed');
    expect(r.out).toContain('job cx1 killed.');
    expect(planJob(c, 'bash-cx1').status).toBe('cancelled');
  });
});

describe('real background processes and the evidence path', () => {
  // V5-08 #265
  it('a real process launched with its pid is alive while running and settled failed once it has exited', async () => {
    if (process.platform === 'win32') return;
    const c = await withGoal();
    const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},300)'], { stdio: 'ignore' });
    await jobStart({ ...lib(c), sessionKey: 's1', taskId: 'p1', command: 'node sleep', pid: child.pid });
    expect(jobLiveness({ ...lib(c), sessionKey: 's1' })[0]).toMatchObject({ taskId: 'p1', pid: child.pid, liveness: 'alive' });
    await new Promise((r) => child.on('exit', r));
    const out = await reconcileJobs({ ...lib(c), sessionKey: 's1' });
    expect(out[0]).toMatchObject({ taskId: 'p1', liveness: 'dead', settled: true });
    expect(planJob(c, 'bash-p1').status).toBe('failure');
  });

  // V5-08 #271
  it('the CLI job status line shows the pid and liveness of a real running process', async () => {
    if (process.platform === 'win32') return;
    const c = await withGoal();
    const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},20000)'], { stdio: 'ignore' });
    try {
      await cli(c, 's1', 'job', 'start', 'p2', 'node', 'sleep', '--pid', String(child.pid));
      expect((await cli(c, 's1', 'job', 'status')).out).toContain(`job p2 running pid=${child.pid} liveness=alive`);
    } finally { child.kill(); }
  });

  // V5-08 #72
  it('a host-only job without a pid is unknown, never settled by reconcile, and stays awaited', async () => {
    const c = await withGoal();
    await bg(c, 's1', 'bq9');
    const out = await reconcileJobs({ ...lib(c), sessionKey: 's1', probe: fake({}) });
    expect(out[0]).toMatchObject({ taskId: 'bq9', pid: null, liveness: 'unknown', settled: false });
    expect(planJob(c, 'bash-bq9').status).toBe('running');
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('await-job');
  });

  // V5-08 #277
  it('the plan job is bound to the candidate current at launch and goes stale when the candidate changes', async () => {
    const c = await withGoal();
    await bg(c, 's1', 'bq1');
    expect(planJob(c, 'bash-bq1')).toMatchObject({ candidate: 'cand-1', stale: false });
    await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.1' });
    expect(planJob(c, 'bash-bq1')).toMatchObject({ candidate: 'cand-1', stale: true });
  });

  // V5-08 #278
  it('the rendered plan names the command the running job gates and the host notification it waits for', async () => {
    const c = await withGoal();
    await bg(c, 's1', 'bq1', 'yarn vitest run tests/mission');
    const txt = renderPlan(readPlan(c.projectRoot, c.missionId), 2000);
    expect(txt).toContain('- job bash-bq1 bash running blocks: yarn vitest run tests/mission');
    expect(txt).toContain('await bash-bq1 (host notification), then validate result');
  });

  // V5-08 #61
  it('a reused pid detected by start time is settled failed through the CLI reconcile', async () => {
    const c = await withGoal();
    await jobStart({ ...lib(c), sessionKey: 's1', taskId: 'p3', command: 'x', pid: 4242, probe: fake({ 4242: { exists: true, start: START } }) });
    expect(jobLiveness({ ...lib(c), sessionKey: 's1', probe: fake({ 4242: { exists: true, start: 'Tue Dec 10 09:00:00 2026' } }) })[0].liveness).toBe('reused');
    expect((await reconcileJobs({ ...lib(c), sessionKey: 's1', probe: fake({ 4242: { exists: true, start: 'Tue Dec 10 09:00:00 2026' } }) }))[0].settled).toBe(true);
    expect(planJob(c, 'bash-p3').status).toBe('failure');
  });
});
