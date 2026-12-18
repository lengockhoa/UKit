// @test-size medium
// V5-18 / V5-19 wave 12 (agent 2): approved independent work keeps going while a dependency, reviewer or authorization is
// pending; parallel assignments honour dependencies, write scopes and resource budgets; in-flight work stays attributable.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { acquireController, releaseController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { setPlan, startJob, endJob, nextStep, readPlan, setPlanBlocker, updateMilestone } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { dispatchStart, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { scheduleReport } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const step = (c) => nextStep(readPlan(c.projectRoot, c.missionId));
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, payload: { session_id: c.sessionKey, ...payload } });
const pre = (c, id, input = {}) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', run_in_background: true, ...input } });
const reasonOf = (r) => (r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason : null);
const MS = [{ id: 'docs', title: 'write the docs' }, { id: 'code', title: 'write the code' }, { id: 'ship', title: 'ship it', after: ['code'] }];

describe('approved independent work continues while one specific thing is pending', () => {
  // V5-18 #13
  it('a pending dependency job gates only its own milestone: the independent milestone is offered, the dependent one is not', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship 1.0.0', milestones: MS });
    expect((await startJob({ ...lib(c), jobId: 'dep1', kind: 'full-suite', blocks: 'code', deadlineMs: 60000 })).ok).toBe(true);
    const n = step(c);
    expect(n.kind).toBe('await-job');
    expect(n.jobs.map((j) => j.blocks)).toEqual(['code']);
    expect(n.ready).toMatchObject({ milestone: 'docs' });
    expect(n.ready.milestone).not.toBe('ship');
  });

  // V5-18 #13
  it('a pending reviewer job on one milestone does not idle the other independent milestone', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'docs', title: 'write the docs' }, { id: 'code', title: 'write the code' }] });
    expect((await startJob({ ...lib(c), jobId: 'rev1', kind: 'review', blocks: 'code', deadlineMs: 60000 })).ok).toBe(true);
    const n = step(c);
    expect(n).toMatchObject({ kind: 'await-job', jobs: [{ jobId: 'rev1', kind: 'review', blocks: 'code' }] });
    expect(n.ready).toMatchObject({ milestone: 'docs', action: 'Start docs: write the docs' });
    // once the reviewer returns, the reviewed milestone is no longer waiting
    await endJob({ ...lib(c), jobId: 'rev1', outcome: 'success' });
    expect(step(c).kind).not.toBe('await-job');
  });

  // V5-18 #13
  it('a milestone waiting on an authorization blocker is parked and the next step is the other approved milestone', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'publish', title: 'publish to npm' }, { id: 'docs', title: 'write the docs' }] });
    expect((await setPlanBlocker({ ...lib(c), id: 'auth1', cause: 'publish needs owner authorization', prerequisite: 'owner grants publish', milestone: 'publish' })).ok).toBe(true);
    expect(step(c)).toMatchObject({ kind: 'milestone', milestone: 'docs' });
    // a blocker with no milestone is global and stops everything instead
    await setPlanBlocker({ ...lib(c), id: 'auth2', cause: 'owner STOP pending', prerequisite: 'owner reply' });
    expect(step(c).kind).toBe('blocked');
  });
});

describe('parallel assignments only overlap where dependencies, write scopes and budgets allow', () => {
  // V5-19 #14
  it('a dependent milestone waits for its dependency while an independent one is offered to run in parallel', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'ship', milestones: MS });
    await startJob({ ...lib(c), jobId: 'b1', kind: 'full-suite', blocks: 'code', deadlineMs: 60000 });
    expect(step(c).ready).toMatchObject({ milestone: 'docs' });
    await endJob({ ...lib(c), jobId: 'b1', outcome: 'success' });
    await updateMilestone({ ...lib(c), id: 'code', status: 'done' });
    await updateMilestone({ ...lib(c), id: 'docs', status: 'done' });
    // only now that its dependency is done is the dependent milestone eligible
    expect(step(c)).toMatchObject({ kind: 'milestone', milestone: 'ship' });
  });

  // V5-19 #14
  it('write scopes: disjoint files overlap, a shared file is refused naming the owner and the report counts one denial', async () => {
    const c = await setup();
    expect((await pre(c, 'w1', { files: ['src/a.js'] })).stdout).toBe('');
    expect((await pre(c, 'w2', { files: ['src/b.js'] })).stdout).toBe('');
    expect(reasonOf(await pre(c, 'w3', { files: ['src/a.js'] }))).toMatch(/src\/a\.js is being written by running dispatch w1/);
    expect(scheduleReport(c)).toMatchObject({ admitted: 2, peakConcurrency: 2, fileConflicts: { denied: 1 } });
  });

  // V5-19 #14
  it('resource budget: a second heavy job is refused at the heavy cap while light work still overlaps the first', async () => {
    const c = await setup();
    expect((await pre(c, 'h1', { description: 'run yarn build' })).stdout).toBe('');
    expect(reasonOf(await pre(c, 'h2', { description: 'run yarn build' }))).toMatch(/heavyJobCap 1/);
    expect((await pre(c, 'n1', { description: 'map the module' })).stdout).toBe('');
    expect(scheduleReport(c).peakConcurrency).toBe(2);
  });
});

describe('in-flight work keeps its original controller and operation', () => {
  // V5-18 #60
  it('a dispatch and its job keep the admitting generation and operation id after the controller lease moves to another session', async () => {
    const c = await setup();
    const a = await acquireController({ ...lib(c), sessionKey: 'sess-A', ttlMs: 60000 });
    expect(a.generation).toBe(1);
    const d = await dispatchStart({ ...lib(c), sessionKey: 'sess-A', engine: 'claude', toolUseId: 'op-1', description: 'build', background: true, controllerGeneration: 1 });
    expect(d).toMatchObject({ ok: true, jobStarted: true });
    expect((await releaseController({ ...lib(c), sessionKey: 'sess-A' })).ok).toBe(true);
    const b = await acquireController({ ...lib(c), sessionKey: 'sess-B', ttlMs: 60000 });
    expect(b.generation).toBe(2);
    const evs = readEvents(c.projectRoot, c.missionId);
    const disp = evs.find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'op-1');
    expect(disp.data).toMatchObject({ goalId: d.goalId, toolUseId: 'op-1' });
    expect(disp.data.controllerGeneration).toBe(1);
    expect(disp.sessionKey).toBe('sess-A');
    const job = evs.find((e) => e.kind === 'job.start');
    expect(job.data).toMatchObject({ key: 'op-1', owner: d.goalId });
    // the still-open work is read back under the producing session, unchanged by the new controller
    expect(goalStatus(c.projectRoot, c.missionId, 'sess-A').openJobs.map((j) => j.toolUseId)).toEqual(['op-1']);
  });
});
