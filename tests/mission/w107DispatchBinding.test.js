// @test-size medium
// V5-01 wave 10 (agent 7): dispatch records its trigger, controller attribution, task/requirement/candidate binding,
// honest status for what the adapter cannot run, validation before the downstream effect, replay reuse and stable failure semantics.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { setPlan, setCandidate, recordDecision, readPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { dispatchStart, dispatchEnd, goalStatus, stopGoal } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';

afterEach(cleanRoots);
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const start = (c, id, more = {}) => dispatchStart({ ...lib(c), sessionKey: c.sessionKey, engine: 'claude', toolUseId: id, description: `work ${id}`, ...more });
const dispatches = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch');
const ends = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch.end');

describe('dispatch attribution and recording', () => {
  // V5-01 #151
  it('an admitted dispatch names the controller generation, goal and operation id that own it', async () => {
    const c = await setup();
    const lease = await acquireController({ ...lib(c), sessionKey: c.sessionKey, ttlMs: 60000 });
    expect(lease).toMatchObject({ ok: true, generation: 1 });
    const r = await start(c, 'op-1', { controllerGeneration: 1 });
    expect(r.ok).toBe(true);
    const d = dispatches(c)[0];
    expect(d.sessionKey).toBe(c.sessionKey);
    expect(d.data).toMatchObject({ toolUseId: 'op-1', goalId: r.goalId, controllerGeneration: 1 });
    // a stale controller generation cannot take the operation over
    const stale = await start(c, 'op-2', { controllerGeneration: 7 });
    expect(stale).toMatchObject({ ok: false, controllerHeld: true });
    expect(dispatches(c).map((e) => e.data.toolUseId)).toEqual(['op-1']);
  });

  // V5-01 #152
  it('records the trigger (host, session, background flag), the input representation and the return value with its side effect', async () => {
    const c = await setup();
    const r = await start(c, 't-1', { engine: 'codex', subagentType: 'worker', model: 'sonnet', background: true, files: ['src/a.js'] });
    expect(r).toEqual({ ok: true, goalId: expect.stringMatching(/^G-/), promptId: null, activated: true, jobStarted: true });
    const ev = dispatches(c)[0];
    expect(ev.engine).toBe('codex');
    expect(ev.data).toMatchObject({ host: 'codex', description: 'work t-1', subagentType: 'worker', model: 'sonnet', background: true, files: ['src/a.js'] });
    expect(Number.isFinite(ev.data.startedAt)).toBe(true);
    // side effect of the return value: the goal was activated and a background job slot opened
    const g = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(g.goalId).toBe(r.goalId);
    expect(g.openJobs.map((j) => j.toolUseId)).toEqual(['t-1']);
  });

  // V5-01 #154
  it('binds the dispatch and the decision to the current task revision, requirement and candidate; a candidate change marks the decision stale', async () => {
    const c = await setup();
    const g = await loadGraph(c);
    const p = await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text: 'Add export' });
    const rq = g.addRequirement({ promptId: p.prompt.promptId, text: 'Add export' });
    const t = g.addTask({ reqIds: [rq.id], title: 'export', paths: ['src/a.js'] });
    await persistGraph(g, c);
    await setPlan({ ...lib(c), objective: 'ship', milestones: [{ id: 'A', title: 'build' }] });
    await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
    await start(c, 'b1', { taskId: t.id, taskRevision: 1 });
    expect(dispatches(c)[0].data).toMatchObject({ taskId: t.id, taskRevision: 1, candidate: 'cand-1' });
    await recordDecision({ ...lib(c), id: 'D1', decision: 'use csv', taskId: t.id, reqId: rq.id });
    expect(readPlan(c.projectRoot, c.missionId).decisions[0]).toMatchObject({ id: 'D1', taskId: t.id, reqId: rq.id, candidate: 'cand-1', stale: false });
    await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.1' });
    expect(readPlan(c.projectRoot, c.missionId).decisions[0]).toMatchObject({ candidate: 'cand-1', stale: true });
  });

  // V5-01 #156
  it('keeps a clear status for work the adapter cannot run: unknown shape and blocked route are recorded, never invented', async () => {
    const c = await setup();
    const ok = await dispatchStep({ projectRoot: c.projectRoot, config: { orchestration: {} }, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'odd', session_id: c.sessionKey, tool_input: { weird: 1 } } });
    expect(ok.ok).toBe(true);
    const d = dispatches(c)[0].data;
    expect(d.subagentType).toBe('unknown-shape');
    expect(d.lane).toBeUndefined();
    const blocked = await start(c, 'rb', { routeBlocked: { preferred: 'smart', reason: 'quota', retryAt: 99 } });
    expect(blocked).toMatchObject({ routeBlocked: true, jobStarted: false, jobReason: 'route-blocked' });
    expect(ends(c).find((e) => e.data.toolUseId === 'rb').data).toMatchObject({ status: 'killed', reason: 'route-blocked' });
    expect(dispatches(c).find((e) => e.data.toolUseId === 'rb').data.routeBlocked).toEqual({ preferred: 'smart', reason: 'quota', retryAt: 99 });
  });

  // V5-01 #157
  it('validates before the downstream effect: a refused dispatch is closed at once and opens no background job', async () => {
    const c = await setup();
    await start(c, 'run-1', { cap: 1, background: true });
    const over = await start(c, 'run-2', { cap: 1, background: true });
    expect(over).toMatchObject({ overCap: true, jobStarted: false, jobReason: 'over-cap' });
    expect(ends(c).find((e) => e.data.toolUseId === 'run-2').data.reason).toBe('over-cap');
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).openJobs.map((j) => j.toolUseId)).toEqual(['run-1']);
    await stopGoal({ ...lib(c), sessionKey: c.sessionKey });
    const stopped = await recordPrompt({ ...lib(c), sessionKey: c.sessionKey, text: 'stop everything now', ownerStop: true });
    expect(stopped.ok).toBe(true);
    const after = await start(c, 'run-3', { background: true });
    expect(after).toMatchObject({ ownerStop: true, jobStarted: false, jobReason: 'owner-stop' });
  });

  // V5-01 #158
  it('replaying the same host operation reuses the recorded result: one dispatch event, no second goal, no second slot', async () => {
    const c = await setup();
    const first = await start(c, 'same');
    const again = await start(c, 'same');
    expect(first.activated).toBe(true);
    expect(again).toMatchObject({ ok: true, goalId: first.goalId, activated: false });
    expect(dispatches(c)).toHaveLength(1);
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running')).toHaveLength(1);
  });

  // V5-01 #149
  it('keeps the supported failure semantics: invalid input, unknown ids and duplicate ends answer with the same stable results', async () => {
    const c = await setup();
    expect(await dispatchStart({ projectRoot: c.projectRoot })).toEqual({ ok: false, reason: 'invalid' });
    expect(await dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId: 'ghost' })).toEqual({ ok: false, reason: 'unknown-dispatch' });
    expect(await dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId: 'x', status: 'bogus' })).toEqual({ ok: false, reason: 'invalid' });
    await start(c, 'e1');
    expect(await dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId: 'e1', status: 'completed' })).toMatchObject({ ok: true, duplicate: false });
    expect(await dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId: 'e1', status: 'completed' })).toMatchObject({ ok: true, duplicate: true });
    expect(ends(c)).toHaveLength(1);
  });
});
