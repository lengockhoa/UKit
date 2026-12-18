// @test-size medium
// b27 lane E: drives `ukit mission job|dispatch|schedule-report` (real CLI entry, real mission journal in a temp project, real OS
// child processes as the injected stale/live pids). Proves job liveness status and reconcile of dead pids (V5-09:293/294/295) and
// the scheduler/background operation records and kill outcome (V5-09:270/271/272). 5 cases.
import { spawn } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, events, missionOf, writeJson, WORK } from '../b25/_e-helpers.js';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

const kids = [];
afterEach(() => { for (const k of kids.splice(0)) k.kill(); cleanRoots(); process.exitCode = 0; });

const spawnIdle = () => { const k = spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)'], { stdio: 'ignore' }); kids.push(k); return k; };
const killAndWait = async (k) => { k.kill(); await new Promise((r) => k.on('exit', r)); };
// A project with a captured owner prompt and an active goal (the first dispatch activates it), driven only through the CLI.
async function withGoal() {
  const root = mkRoot();
  const cli = cliAs(root, 's1');
  expect((await cli('capture', WORK)).out).toContain('prompt captured');
  expect((await cli('dispatch', 'start', 'd0', 'implement the export feature')).code).toBe(0);
  expect((await cli('plan', 'set', writeJson(root, 'plan.json', { objective: 'export', milestones: [{ id: 'M1', title: 'build' }] }))).code).toBe(0);
  return { root, cli, mid: missionOf(root) };
}
const planJob = (c, id) => readPlan(c.root, c.mid).jobs.find((j) => j.jobId === id);

describe('b27 E: job ownership, liveness and reconciliation through the mission CLI', () => {
  it('[e-09-294] a started job whose pid is killed is reconciled as not live: settled failed in the goal fold and the plan job, never left running', async () => {
    if (process.platform === 'win32') return;
    const c = await withGoal();
    const kid = spawnIdle();
    expect((await c.cli('job', 'start', 'h1', 'node', 'idle', '--pid', String(kid.pid))).out).toContain('job h1 started');
    expect((await c.cli('job', 'reconcile')).out).toContain(`job h1 running pid=${kid.pid} liveness=alive`);
    expect(goalStatus(c.root, c.mid, 's1').jobs.find((j) => j.taskId === 'h1').status).toBe('running');
    await killAndWait(kid);
    const out = (await c.cli('job', 'reconcile')).out;
    expect(out).toContain(`job h1 running pid=${kid.pid} liveness=dead -> settled failed`);
    expect(goalStatus(c.root, c.mid, 's1').jobs.find((j) => j.taskId === 'h1').status).toBe('failed');
    expect(planJob(c, 'bash-h1')).toMatchObject({ status: 'failure', owner: goalStatus(c.root, c.mid, 's1').goalId });
    expect((await c.cli('job', 'status')).out).toContain('job h1 failed pid=');
  });

  it('[e-09-293] job status is the diagnostic: each line names the job, its state and the pid liveness, and a job without a verified pid is unknown not alive', async () => {
    if (process.platform === 'win32') return;
    const c = await withGoal();
    expect((await c.cli('job', 'status')).out).toContain('no goal jobs');
    const kid = spawnIdle();
    await c.cli('job', 'start', 'live1', 'node', 'idle', '--pid', String(kid.pid));
    await c.cli('job', 'start', 'nopid', 'sleep', '5');
    const lines = (await c.cli('job', 'status')).out.split('\n');
    expect(lines).toContain(`[UKit] mission: job live1 running pid=${kid.pid} liveness=alive`);
    expect(lines).toContain('[UKit] mission: job nopid running pid=none liveness=unknown');
    await c.cli('job', 'end', 'live1', 'completed');
    expect((await c.cli('job', 'status')).out).toContain(`job live1 completed pid=${kid.pid} liveness=ended`);
  });

  it('[e-09-295] reconcile with an injected stale pid settles only that job: a live-pid job, an unverified job and an unrelated plan job stay running and exactly one end is journaled', async () => {
    if (process.platform === 'win32') return;
    const c = await withGoal();
    const live = spawnIdle(); const stale = spawnIdle();
    await c.cli('job', 'start', 'live', 'node', 'idle', '--pid', String(live.pid));
    await c.cli('job', 'start', 'stale', 'node', 'idle', '--pid', String(stale.pid));
    await c.cli('job', 'start', 'nopid', 'sleep', '5');
    await c.cli('plan', 'job', 'start', 'other-plan-job', 'test');
    await killAndWait(stale);
    const endsBefore = events(c.root, 'goal.job.end').length;
    const out = (await c.cli('job', 'reconcile')).out;
    expect(out).toContain('job stale running pid=');
    expect(out).toContain('liveness=dead -> settled failed');
    expect(out).not.toContain('job live running pid=' + live.pid + ' liveness=alive -> settled');
    const status = (id) => goalStatus(c.root, c.mid, 's1').jobs.find((j) => j.taskId === id).status;
    expect([status('stale'), status('live'), status('nopid')]).toEqual(['failed', 'running', 'running']);
    expect(planJob(c, 'bash-stale').status).toBe('failure');
    expect(planJob(c, 'bash-live').status).toBe('running');
    expect(planJob(c, 'other-plan-job').status).toBe('running');
    const ends = events(c.root, 'goal.job.end');
    expect(ends.length).toBe(endsBefore + 1);
    expect(ends.at(-1).data).toMatchObject({ taskId: 'stale', status: 'failed' });
  });
});

describe('b27 E: scheduler, review and background operations are journaled with their outcome', () => {
  it('[e-09-271] a background review dispatch and a background job each journal their start and end through the CLI, and schedule-report reads them back', async () => {
    const c = await withGoal();
    const started = (await c.cli('dispatch', 'start', 'rev1', 'review the diff', '--background', '--agent', 'code-reviewer')).out;
    expect(started).toContain('dispatch rev1 on goal');
    expect(started).toContain('background job started');
    await c.cli('job', 'start', 'bg1', 'yarn', 'test');
    const kinds = () => events(c.root).filter((e) => /^(dispatch|goal\.job)/.test(e.kind)).map((e) => `${e.kind}:${e.data.toolUseId || e.data.taskId}`);
    expect(kinds()).toEqual(expect.arrayContaining(['dispatch:rev1', 'goal.job:bg1']));
    expect((await c.cli('dispatch', 'end', 'rev1', 'completed')).out).toContain('dispatch rev1 completed');
    expect((await c.cli('job', 'end', 'bg1', 'completed')).out).toContain('job bg1 completed');
    expect(kinds()).toEqual(expect.arrayContaining(['dispatch.end:rev1', 'goal.job.end:bg1']));
    expect(events(c.root, 'goal.job.end').at(-1).data).toMatchObject({ taskId: 'bg1', status: 'completed' });
    const rep = (await c.cli('schedule-report', '--evidence')).out;
    expect(rep).toMatch(/rev1 lane=\S+ tier=\S+ .*outcome=\w+/);
    expect(rep).toContain('2 dispatch(es)');
    const g = goalStatus(c.root, c.mid, 's1');
    expect(g.dispatches.find((d) => d.toolUseId === 'rev1').status).not.toBe('running');
    expect(g.openJobs.some((j) => j.taskId === 'bg1')).toBe(false);
  });

  it('[e-09-272] a job ended as killed is cancelled, never completed; an unknown end status is refused and leaves the job running', async () => {
    const c = await withGoal();
    await c.cli('job', 'start', 'k1', 'sleep', '60');
    const bad = await c.cli('job', 'end', 'k1', 'finished');
    expect(bad.code).toBe(1);
    expect(bad.out).toContain('unknown status finished');
    expect(goalStatus(c.root, c.mid, 's1').jobs.find((j) => j.taskId === 'k1').status).toBe('running');
    expect((await c.cli('job', 'end', 'k1', 'killed')).out).toContain('job k1 killed');
    expect(goalStatus(c.root, c.mid, 's1').jobs.find((j) => j.taskId === 'k1').status).toBe('killed');
    expect(planJob(c, 'bash-k1').status).toBe('cancelled');
    expect(events(c.root, 'goal.job.end').filter((e) => e.data.taskId === 'k1').map((e) => e.data.status)).toEqual(['killed']);
    // a second end (a late `completed` notification) cannot turn the kill into a completion
    expect((await c.cli('job', 'end', 'k1', 'completed')).out).toContain('already ended');
    expect(planJob(c, 'bash-k1').status).toBe('cancelled');
  });
});
