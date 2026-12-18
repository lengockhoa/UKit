// @test-size medium
// b28 lane E: STOP-fence propagation riders (b27 retarget) — every case drives the REAL owner STOP through the normal
// capture entry point (`ukit mission capture "stop"` -> captureStep -> journal STOP + goal.stop + checkpoint) and then
// exercises scheduler/background operations (V5-09:271), failure injections (272), diagnostics (270-pilot + 293),
// late results and reconciliation under STOP (294/295) and the supported resume path (275) through the mission CLI.
// 7 cases.
import { spawn } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, events, missionOf, writeJson, WORK } from '../b25/_e-helpers.js';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readPlan, standingOwnerStop } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';

const kids = [];
afterEach(() => { for (const k of kids.splice(0)) k.kill(); cleanRoots(); process.exitCode = 0; });

const spawnIdle = () => { const k = spawn(process.execPath, ['-e', 'setTimeout(()=>{},30000)'], { stdio: 'ignore' }); kids.push(k); return k; };
const killAndWait = async (k) => { k.kill(); await new Promise((r) => k.on('exit', r)); };

async function withGoal() {
  const root = mkRoot();
  const cli = cliAs(root, 's1');
  expect((await cli('capture', WORK)).out).toContain('prompt captured');
  expect((await cli('dispatch', 'start', 'd0', 'implement the export feature')).code).toBe(0);
  expect((await cli('plan', 'set', writeJson(root, 'plan.json', { objective: 'export', milestones: [{ id: 'M1', title: 'build' }] }))).code).toBe(0);
  return { root, cli, mid: missionOf(root) };
}
// the real owner STOP through the normal capture entry point (never a synthetic flag)
async function withStop(extra = []) {
  const c = await withGoal();
  for (const cmd of extra) await c.cli(...cmd);
  const stop = await c.cli('capture', 'stop');
  expect(stop.out).toContain('[owner STOP] state saved');
  expect(events(c.root, 'goal.stop')).toHaveLength(1);
  return c;
}
const planJob = (c, id) => readPlan(c.root, c.mid).jobs.find((j) => j.jobId === id);

describe('b28 E: scheduler, review and background operations under a REAL owner STOP', () => {
  it('[e-09-271] a new dispatch and a new plan job are refused while STOP stands, the refusal is journaled with its reason, and schedule-report still reads the stop-closed records', async () => {
    const c = await withStop([['dispatch', 'start', 'rev1', 'review the diff', '--background']]);
    expect(goalStatus(c.root, c.mid, 's1').dispatches.find((d) => d.toolUseId === 'rev1').stopRequested).toBe(true);
    // a new background dispatch is refused at the same CLI boundary, with the reason in the user-facing output
    const d1 = await c.cli('dispatch', 'start', 'd1', 'more work', '--background');
    expect(d1.code).toBe(1);
    expect(d1.out).toContain('dispatch d1 REFUSED');
    expect(d1.out).toContain('Owner STOP');
    const d1end = events(c.root, 'dispatch.end').find((e) => e.data.toolUseId === 'd1');
    expect(d1end?.data).toMatchObject({ toolUseId: 'd1', reason: 'owner-stop' });
    // a new plan job is refused too (Codex path, no PreToolUse gate)
    const pj = await c.cli('plan', 'job', 'start', 'pj1', 'test');
    expect(pj.code).toBe(1);
    expect(pj.out).toContain('owner STOP is in effect');
    expect(readPlan(c.root, c.mid).jobs.find((j) => j.jobId === 'pj1')).toBeUndefined();
    // pre-STOP records are untouched and remain readable in the normal workflow diagnostic
    expect(goalStatus(c.root, c.mid, 's1').dispatches.find((d) => d.toolUseId === 'd0').status).toBe('running');
    const rep = (await c.cli('schedule-report', '--evidence')).out;
    expect(rep).toMatch(/d1 lane=\S+ .*outcome=denied \(owner-stop\)/);
    expect(rep).toMatch(/rev1 lane=\S+ tier=\S+ /);
  });

  it('[e-09-272] under STOP the in-flight job still accepts its real outcome (unknown status refused), a kill is recorded cancelled, and a late completed cannot revive it; no new job attaches', async () => {
    const c = await withStop([['job', 'start', 'k1', 'sleep', '60']]);
    // failure injection: an invalid end status is refused and leaves the job exactly as it was
    const bad = await c.cli('job', 'end', 'k1', 'finished');
    expect(bad.code).toBe(1);
    expect(bad.out).toContain('unknown status finished');
    expect(goalStatus(c.root, c.mid, 's1').jobs.find((j) => j.taskId === 'k1').status).toBe('running');
    // the kill is recorded; the plan job is cancelled, never completed
    expect((await c.cli('job', 'end', 'k1', 'killed')).out).toContain('job k1 killed');
    expect(goalStatus(c.root, c.mid, 's1').jobs.find((j) => j.taskId === 'k1').status).toBe('killed');
    expect(planJob(c, 'bash-k1').status).toBe('cancelled');
    expect(events(c.root, 'goal.job.end').filter((e) => e.data.taskId === 'k1').map((e) => e.data.status)).toEqual(['killed']);
    // a late `completed` notification cannot turn the kill into a completion
    expect((await c.cli('job', 'end', 'k1', 'completed')).out).toContain('already ended');
    expect(planJob(c, 'bash-k1').status).toBe('cancelled');
    // no NEW work attaches under the fence
    expect((await c.cli('job', 'start', 'k2', 'sleep', '60')).out).toContain('not attached (goal-stopped');
    expect(readPlan(c.root, c.mid).jobs.find((j) => j.jobId === 'bash-k2')).toBeUndefined();
  });

  it('[e-09-293] job status is the user-facing diagnostic under STOP: a live job is named STILL ALIVE after owner STOP with the kill command, an ended one is not, and a late dispatch result is recorded without authority to continue', async () => {
    if (process.platform === 'win32') return;
    const c = await withStop([
      ['dispatch', 'start', 'rev1', 'review the diff', '--background'],
      ['job', 'start', 'live1', 'node', 'idle', '--pid', 'LIVEPID'],
      ['job', 'start', 'end1', 'node', 'idle', '--pid', 'ENDPID'],
      ['job', 'end', 'end1', 'completed'],
    ].map((cmd) => cmd.map((w) => (w === 'LIVEPID' || w === 'ENDPID' ? String(spawnIdle().pid) : w))));
    const lines = (await c.cli('job', 'status')).out.split('\n');
    expect(lines.join('\n')).toMatch(/job live1 running pid=\d+ liveness=alive STILL ALIVE after owner STOP - kill it, then `job end <id> killed`/);
    expect(lines.join('\n')).toMatch(/job end1 completed pid=\d+ liveness=ended/);
    expect(lines.join('\n')).not.toMatch(/end1.*STILL ALIVE/);
    // the late genuine result of the stop-requested dispatch is recorded as evidence (kept next to the stopped disposition)
    const g1 = goalStatus(c.root, c.mid, 's1');
    expect((await c.cli('dispatch', 'end', 'rev1', 'completed')).out).toContain('dispatch rev1 completed');
    const pj = planJob(c, 'dispatch-rev1');
    expect(pj).toMatchObject({ status: 'cancelled', reported: 'success' });
    expect(goalStatus(c.root, c.mid, 's1').stopped).not.toBeNull();
  });
});

describe('b28 E: late results and reconciliation under a REAL owner STOP', () => {
  it('[e-09-294] a stop-requested background dispatch keeps its genuine late result as cancelled+reported, and reconcile settles exactly the provably dead job while STOP stands', async () => {
    if (process.platform === 'win32') return;
    const live = spawnIdle(); const stale = spawnIdle();
    const c = await withGoal();
    await c.cli('dispatch', 'start', 'rev1', 'review the diff', '--background');
    await c.cli('job', 'start', 'live', 'node', 'idle', '--pid', String(live.pid));
    await c.cli('job', 'start', 'stale', 'node', 'idle', '--pid', String(stale.pid));
    await c.cli('job', 'start', 'nopid', 'sleep', '5');
    await c.cli('capture', 'stop');
    await killAndWait(stale);
    const g1 = goalStatus(c.root, c.mid, 's1');
    expect(g1.stopped).not.toBeNull();
    // late result arrives for the stop-requested dispatch: recorded, but the disposition stays cancelled
    expect((await c.cli('dispatch', 'end', 'rev1', 'failed')).out).toContain('dispatch rev1 failed');
    const pj = planJob(c, 'dispatch-rev1');
    expect(pj).toMatchObject({ status: 'cancelled', reported: 'failure' });
    // reconciliation settles only the provably dead job
    const endsBefore = events(c.root, 'goal.job.end').length;
    const out = (await c.cli('job', 'reconcile')).out;
    expect(out).toContain('job stale running pid=');
    expect(out).toContain('liveness=dead -> settled failed');
    expect(out).not.toContain(`job live running pid=${live.pid} liveness=alive -> settled`);
    const status = (id) => goalStatus(c.root, c.mid, 's1').jobs.find((j) => j.taskId === id).status;
    expect([status('stale'), status('live'), status('nopid')]).toEqual(['failed', 'running', 'running']);
    const ends = events(c.root, 'goal.job.end').slice(endsBefore);
    expect(ends).toHaveLength(1);
    expect(ends[0].data).toMatchObject({ taskId: 'stale', status: 'failed' });
    // the plan job was asked to stop, so its disposition is cancelled even though the goal record settled failed
    expect(planJob(c, 'bash-stale').status).toBe('cancelled');
    expect(planJob(c, 'bash-live').status).toBe('running');
  });

  it('[e-09-295] the scoped recovery under STOP touches only the stale job: a late completed for it stays cancelled-with-reported, never a success, and the other jobs are untouched', async () => {
    if (process.platform === 'win32') return;
    const stale = spawnIdle(); const other = spawnIdle();
    const c = await withGoal();
    await c.cli('job', 'start', 'stale', 'node', 'idle', '--pid', String(stale.pid));
    await c.cli('job', 'start', 'other', 'node', 'idle', '--pid', String(other.pid));
    await c.cli('capture', 'stop');
    await killAndWait(stale);
    expect((await c.cli('job', 'reconcile')).out).toContain('job stale');
    expect((await c.cli('job', 'reconcile')).out).not.toContain(`job other running pid=${other.pid} liveness=alive -> settled`);
    const g = () => goalStatus(c.root, c.mid, 's1');
    expect(g().jobs.find((j) => j.taskId === 'stale').status).toBe('failed');
    expect(g().jobs.find((j) => j.taskId === 'other').status).toBe('running');
    expect(planJob(c, 'bash-stale').status).toBe('cancelled');
    expect(planJob(c, 'bash-other').status).toBe('running');
    // late completed notification for the settled job cannot reopen or complete it
    expect((await c.cli('job', 'end', 'stale', 'completed')).out).toContain('already ended');
    expect(g().jobs.find((j) => j.taskId === 'stale').status).toBe('failed');
    expect(planJob(c, 'bash-stale').status).toBe('cancelled');
    expect(events(c.root, 'goal.job.end').filter((e) => e.data.taskId === 'stale').map((e) => e.data.status)).toEqual(['failed']);
  });

  it('[e-09-275] the supported resume path (a real owner work order) lifts the STOP, settles the stop-requested dispatch as killed and reopens the same goal for new background work', async () => {
    const c = await withStop([['dispatch', 'start', 'rev1', 'review the diff', '--background']]);
    const goalId = goalStatus(c.root, c.mid, 's1').goalId;
    const pjBefore = planJob(c, 'dispatch-rev1');
    expect(pjBefore.status).toBe('running');
    // the owner sends a work order (not a question/prohibition/ack): the STOP lifts
    const resume = await c.cli('capture', 'continue: now also implement the CSV writer in src/export.js');
    expect(resume.out).toContain('prompt captured');
    const g = goalStatus(c.root, c.mid, 's1');
    expect(g.stopped).toBeNull();
    expect(g.goalId).toBe(goalId);
    expect(events(c.root, 'goal.resume')).toHaveLength(1);
    // the stop-requested dispatch is settled killed with its plan job cancelled
    const rev1 = g.dispatches.find((d) => d.toolUseId === 'rev1');
    expect(rev1.status).not.toBe('running');
    expect((planJob(c, 'dispatch-rev1')).status).toBe('cancelled');
    // new background work starts again on the SAME goal and gets its own running plan job
    const d2 = await c.cli('dispatch', 'start', 'd2', 'write the CSV exporter', '--background');
    expect(d2.out).toContain('background job started');
    const g2 = goalStatus(c.root, c.mid, 's1');
    expect(g2.goalId).toBe(goalId);
    const pj2 = planJob(c, 'dispatch-d2');
    expect(pj2.status).toBe('running');
    expect(pj2.owner).toBe(goalId);
    expect(events(c.root, 'dispatch').find((e) => e.data.toolUseId === 'd2').data.goalId).toBe(goalId);
  });
});

describe('b28 E: only a valid owner resume lifts the STOP (invalid captures never resume)', () => {
  it('[e-09-308] under a standing owner STOP a status question, a pure prohibition and a bare acknowledgement are all captured WITHOUT resuming: the goal stays stopped, no goal.resume is recorded, the STOP still stands, and no new work starts', async () => {
    const c = await withStop();
    const stopPrompt = standingOwnerStop(listPrompts(c.root, c.mid)).promptId;
    const stoppedBefore = goalStatus(c.root, c.mid, 's1').stopped;
    for (const text of ['did the export finish yet?', 'do not publish the package', 'ok thanks']) {
      expect((await c.cli('capture', text)).out).toContain('prompt captured');
      const goal = goalStatus(c.root, c.mid, 's1');
      expect(goal.stopped).toEqual(stoppedBefore); // the STOP stands: same goal, same checkpoint
      expect(events(c.root, 'goal.resume')).toHaveLength(0);
      expect(standingOwnerStop(listPrompts(c.root, c.mid))).toMatchObject({ promptId: stopPrompt });
    }
    // the fence still holds for every work entry after the invalid captures
    const d = await c.cli('dispatch', 'start', 'd1', 'more work');
    expect(d.code).toBe(1);
    expect(d.out).toContain('Owner STOP is in effect');
    const j = await c.cli('job', 'start', 'j9', 'sleep', '60');
    expect(j.out).toContain('not attached (goal-stopped');
    // the user-facing diagnostic names the standing STOP
    const rep = JSON.parse((await c.cli('close-check', '--json')).out);
    expect(rep.ownerStop).toMatchObject({ promptId: stopPrompt });
    expect(rep.status).toBe('stopped');
    expect(rep.items.join('\n')).toContain(`standing owner STOP (${stopPrompt})`);
  });
});
