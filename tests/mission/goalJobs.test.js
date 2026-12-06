// V5-02/08: background Bash commands and Sol calls advance the session's existing Goal.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { goalStatus, recordGoalWork, closeGoal, stopGoal, resumeGoal } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const NONE = { code: 0, stdout: '', stderr: '' };
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: c.sessionKey, ...payload } });
const prompt = (c, text) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt: text });
const agent = (c, id) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: 'x', subagent_type: 'g' } });
const bash = (c, id, input, response, event = 'PostToolUse') => hook(c, { hook_event_name: event, tool_name: 'Bash', tool_use_id: id, tool_input: { command: 'yarn test', ...input }, tool_response: response });
const bg = (c, id, taskId) => bash(c, id, { run_in_background: true }, { stdout: '', stderr: '', interrupted: false, backgroundTaskId: taskId });
const notify = (c, taskId, status) => prompt(c, `<task-notification> <task-id>${taskId}</task-id> <status>${status}</status> <summary>x</summary> </task-notification>`);
const kinds = (c, k) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === k);
const withGoal = async () => { const c = await setup(); await prompt(c, 'Run the full test suite and fix failures.'); await agent(c, 'toolu_a'); return c; };

describe('background Bash as goal job', () => {
  it('launch ack attaches a job to the existing goal and a notification ends it', async () => {
    const c = await withGoal();
    expect(await bg(c, 'tb1', 'bq1')).toEqual(NONE);
    let g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.jobs).toHaveLength(1);
    expect(g.jobs[0]).toMatchObject({ taskId: 'bq1', kind: 'bash', status: 'running', goalId: g.goalId });
    expect(g.openJobs.some((j) => j.taskId === 'bq1')).toBe(true);
    expect(kinds(c, 'job.start')[0].data).toMatchObject({ jobId: 'bash-bq1', kind: 'bash', hostId: 'bq1' });
    await notify(c, 'bq1', 'completed');
    g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.jobs[0].status).toBe('completed');
    expect(g.openJobs.some((j) => j.taskId === 'bq1')).toBe(false);
    expect(kinds(c, 'job.end')[0].data.outcome).toBe('success');
  });
  it.each([['failed', 'failure'], ['killed', 'cancelled']])('notification %s -> job outcome %s', async (status, outcome) => {
    const c = await withGoal();
    await bg(c, 'tb1', 'bq2');
    await notify(c, 'bq2', status);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).jobs[0].status).toBe(status);
    expect(kinds(c, 'job.end')[0].data.outcome).toBe(outcome);
  });
  it('never activates a goal when none exists', async () => {
    const c = await setup();
    await prompt(c, 'Run tests.');
    await bg(c, 'tb1', 'bq3');
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey)).toBeNull();
    expect(kinds(c, 'goal.activate')).toHaveLength(0);
    expect(kinds(c, 'goal.job')).toHaveLength(0);
  });
  it('foreground Bash and PreToolUse are ignored', async () => {
    const c = await withGoal();
    const before = readEvents(c.projectRoot, c.missionId).length;
    await bash(c, 't1', {}, { stdout: 'ok', exitCode: 0 });
    await bash(c, 't2', { run_in_background: true }, { backgroundTaskId: 'bq4' }, 'PreToolUse');
    await bash(c, 't3', { run_in_background: false }, { backgroundTaskId: 'bq5' });
    expect(readEvents(c.projectRoot, c.missionId).length).toBe(before);
  });
  it('background launch without a task id records nothing', async () => {
    const c = await withGoal();
    await bash(c, 't1', { run_in_background: true }, { stdout: '' });
    expect(kinds(c, 'goal.job')).toHaveLength(0);
  });
  it('text launch ack form carries the task id', async () => {
    const c = await withGoal();
    await bash(c, 't1', { run_in_background: true }, 'Command running in background with ID: bq6. Output is being written to: /tmp/x');
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).jobs[0].taskId).toBe('bq6');
  });
  it('replayed launch and duplicate notification are idempotent', async () => {
    const c = await withGoal();
    await bg(c, 'tb1', 'bq7'); await bg(c, 'tb1', 'bq7');
    await notify(c, 'bq7', 'completed'); await notify(c, 'bq7', 'failed');
    expect(kinds(c, 'goal.job')).toHaveLength(1);
    expect(kinds(c, 'goal.job.end')).toHaveLength(1);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).jobs[0].status).toBe('completed');
  });
  it('notification for an unknown task changes nothing', async () => {
    const c = await withGoal();
    await notify(c, 'nope', 'completed');
    expect(kinds(c, 'goal.job.end')).toHaveLength(0);
  });
  it('owner STOP marks the running job; resume-time end is cancelled', async () => {
    const c = await withGoal();
    await bg(c, 'tb1', 'bq8');
    await stopGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).jobs[0].stopRequested).toBe(true);
    await bg(c, 'tb2', 'bq9'); // stopped goal takes no new work
    expect(kinds(c, 'goal.job')).toHaveLength(1);
    await resumeGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    await notify(c, 'bq8', 'completed');
    expect(kinds(c, 'job.end')[0].data.outcome).toBe('cancelled');
  });
  it('a closed goal drops its jobs', async () => {
    const c = await withGoal();
    await bg(c, 'tb1', 'bq10');
    await closeGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey)).toBeNull();
  });
  it('Bash bail-out path imports nothing for a foreground call', async () => {
    const t0 = process.hrtime.bigint();
    const r = await runHook({ projectRoot: '/nonexistent/x', payload: { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'ls' } } });
    expect(r).toEqual(NONE);
    expect(Number(process.hrtime.bigint() - t0) / 1e6).toBeLessThan(50);
  });
});

describe('Sol calls as goal work', () => {
  it('appends a goal.work event with stage, outcome and counts to the active goal', async () => {
    const c = await withGoal();
    const r = await recordGoalWork({ projectRoot: c.projectRoot, sessionKey: c.sessionKey, work: { kind: 'sol', stage: 'planning', outcome: 'concerns', counts: { total: 2, risk: 1 }, ref: 'advise:c1' } });
    expect(r.ok).toBe(true);
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.workTotal).toBe(1);
    expect(g.work[0]).toMatchObject({ kind: 'sol', stage: 'planning', outcome: 'concerns', counts: { total: 2, risk: 1 }, goalId: g.goalId });
  });
  it('is skipped without a goal and never activates one', async () => {
    const c = await setup();
    const r = await recordGoalWork({ projectRoot: c.projectRoot, sessionKey: c.sessionKey, work: { kind: 'sol', stage: 'final' } });
    expect(r.skipped).toBeTruthy();
    expect(readEvents(c.projectRoot, c.missionId)).toHaveLength(0);
  });
  it('is best effort: bad input never throws', async () => {
    expect((await recordGoalWork({})).ok).toBe(false);
    expect((await recordGoalWork({ projectRoot: '/nonexistent/zz', sessionKey: 's' })).ok).not.toBe(undefined);
  });
  it('same ref is recorded once', async () => {
    const c = await withGoal();
    const w = { kind: 'sol', stage: 'final', outcome: 'APPROVED', ref: 'advise:same' };
    await recordGoalWork({ projectRoot: c.projectRoot, sessionKey: c.sessionKey, work: w });
    await recordGoalWork({ projectRoot: c.projectRoot, sessionKey: c.sessionKey, work: w });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).workTotal).toBe(1);
  });
});
