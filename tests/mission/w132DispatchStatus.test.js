// @test-size medium
// V5-01 w13 lane 2: goal handoff through the normal dispatcher on every engine, case selection and result scope of a
// dispatch, and the actual error / wait / recovery status when a dispatch cannot reach its passing outcome.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { MASTER, send, dispatch, gs } from './w132ReevaluationHarness.js';
import { dispatchStart, dispatchEnd, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const start = (c, o = {}) => dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, ...o });
const ends = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch.end').map((e) => [e.data.toolUseId, e.data.status, e.data.reason]);
const denied = (r) => r.verdict?.permissionDecision === 'deny';

describe('goal handoff through the normal dispatcher', () => {
  // V5-01 #350
  it.each(['claude', 'codex', 'omp'])('the dispatcher hands the same goal to a worker on engine %s and records the host that carried it', async (engine) => {
    const c = await setup();
    await send(c, MASTER);
    const r = await start(c, { engine, toolUseId: `w-${engine}`, description: 'build export', taskId: 'T-1' });
    expect(r).toMatchObject({ ok: true, activated: true });
    const s = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(s.goalId).toBe(r.goalId);
    expect(s.support).toMatchObject({ host: engine, mode: 'ukit-continuation' });
    expect(s.dispatches).toHaveLength(1);
    expect(s.dispatches[0]).toMatchObject({ toolUseId: `w-${engine}`, goalId: r.goalId });
  });
  // V5-01 #350
  it('a native-goal capability variation is recorded as native while a second worker joins the same goal without reactivation', async () => {
    const c = await setup();
    const a = await start(c, { engine: 'claude', toolUseId: 'n1', nativeGoal: { available: true, verified: true, operation: 'goal.create', version: '3' } });
    const b = await start(c, { engine: 'claude', toolUseId: 'n2' });
    expect(a.activated).toBe(true);
    expect(b).toMatchObject({ ok: true, activated: false, goalId: a.goalId });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).support).toMatchObject({ mode: 'native', operation: 'goal.create' });
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'goal.activate')).toHaveLength(1);
  });
});

describe('case selection and result scope', () => {
  // V5-01 #355
  it('the dispatch records the selected task and the worker sees only that case: the other requirement never enters its context', async () => {
    const c = await setup();
    await send(c, MASTER);
    const r = await dispatch(c, 'sel', { task_id: 'T-2' });
    const ctx = r.verdict.additionalContext;
    expect(gs(c).dispatches[0]).toMatchObject({ toolUseId: 'sel', taskId: 'T-2' });
    expect(ctx).toContain('audit log viewer');
    expect(ctx).not.toContain('CSV export');
  });
});

describe('error, wait and recovery status of a dispatch that cannot pass', () => {
  // V5-01 #357
  it('over-cap records a denied dispatch with its reason and the running/cap numbers, holding no slot, and recovers once a slot frees', async () => {
    const c = await setup();
    expect((await start(c, { toolUseId: 'a', cap: 1, background: true })).ok).toBe(true);
    const over = await start(c, { toolUseId: 'b', cap: 1 });
    expect(over).toMatchObject({ overCap: true, running: 1, cap: 1, jobStarted: false, jobReason: 'over-cap' });
    expect(ends(c)).toEqual([['b', 'killed', 'over-cap']]);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).openJobs.map((j) => j.toolUseId)).toEqual(['a']);
    await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'a', status: 'completed', sessionKey: c.sessionKey, force: true });
    const retry = await start(c, { toolUseId: 'b2', cap: 1 });
    expect(retry.overCap).toBeUndefined();
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.find((d) => d.toolUseId === 'b2').status).toBe('running');
  });
  // V5-01 #357
  it('a file conflict names the owning dispatch and file in the deny reason and clears when the owner ends', async () => {
    const c = await setup();
    await send(c, MASTER);
    await dispatch(c, 'own', { task_id: 'T-1', files: ['src/export.js'] });
    const clash = await dispatch(c, 'late', { task_id: 'T-2', files: ['src/export.js'] });
    expect(denied(clash)).toBe(true);
    expect(clash.verdict.permissionDecisionReason).toContain('src/export.js');
    expect(clash.verdict.permissionDecisionReason).toContain('own');
    expect(ends(c)).toContainEqual(['late', 'killed', 'file-conflict']);
    await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'own', status: 'completed', sessionKey: c.sessionKey, force: true });
    expect(denied(await dispatch(c, 'again', { task_id: 'T-2', files: ['src/export.js'] }))).toBe(false);
  });
  // V5-01 #357
  it('an owner STOP refuses a new dispatch with an explicit reason instead of a silent skip', async () => {
    const c = await setup();
    await send(c, MASTER);
    await send(c, 'stop');
    const r = await dispatch(c, 'x', { task_id: 'T-1' });
    expect(denied(r)).toBe(true);
    expect(r.verdict.permissionDecisionReason).toMatch(/Owner STOP/);
    expect(ends(c)).toContainEqual(['x', 'killed', 'owner-stop']);
    expect(gs(c).openJobs).toEqual([]);
  });
});
