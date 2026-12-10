// V5-04 W5-4: replay-safe slot accounting, ack loss, pending cancellation, recovered occupancy, takeover attribution,
// and the shared heavy budget (subagents + the primary agent's own heavy shells).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup as baseSetup } from './_wp3-helpers.js';
import { dispatchStart, dispatchEnd, dispatchAsync, stopGoal, resumeGoal, goalStatus, jobStart, jobEnd, _foldFullForTest } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { readPlan, setCandidate, setPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readEvents, missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { scheduleReport } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';

afterEach(cleanRoots);
const setup = async (k) => { const c = await baseSetup(k); await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, objective: 'schedule workers', milestones: [{ id: 'm1' }] }); return c; };
const T0 = Date.now();
const start = (c, id, more = {}) => dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: id, description: `work ${id}`, now: T0, ...more });
const end = (c, id, more = {}) => dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: id, ...more });
const running = (c) => (goalStatus(c.projectRoot, c.missionId, c.sessionKey)?.dispatches || []).filter((d) => d.status === 'running');
const kinds = (c, kind, id) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind && (!id || e.data?.toolUseId === id));
const planJob = (c, id) => readPlan(c.projectRoot, c.missionId)?.jobs.find((j) => j.jobId === `dispatch-${id}`);

describe('replay-safe slot accounting', () => {
  // V5-04 #61
  it('a replayed start of the same tool use id records one dispatch and occupies one slot', async () => {
    const c = await setup();
    await start(c, 'a1', { cap: 2 });
    await start(c, 'a1', { cap: 2 });
    await start(c, 'a1', { cap: 2 });
    expect(kinds(c, 'dispatch', 'a1')).toHaveLength(1);
    expect(running(c).map((d) => d.toolUseId)).toEqual(['a1']);
    const b = await start(c, 'b1', { cap: 2 });
    expect(b.overCap).toBeUndefined();
  });

  // V5-04 #280
  it('a double end frees one slot only: intended vs observed counts match after replayed ends', async () => {
    const c = await setup();
    for (const id of ['a', 'b', 'c']) await start(c, id, { cap: 3 });
    const r1 = await end(c, 'a');
    const r2 = await end(c, 'a');
    expect(r1.duplicate).toBe(false);
    expect(r2.duplicate).toBe(true);
    expect(kinds(c, 'dispatch.end', 'a')).toHaveLength(1);
    expect(running(c)).toHaveLength(2);
    // one slot free: exactly one new start is admitted, the next is over cap
    expect((await start(c, 'd', { cap: 3 })).overCap).toBeUndefined();
    const e = await start(c, 'e', { cap: 3 });
    expect(e).toMatchObject({ overCap: true, running: 3, cap: 3 });
  });

  // V5-04 #279
  it('discriminates a partial implementation: a replayed start of a running id at the cap is neither denied nor counted twice', async () => {
    const c = await setup();
    await start(c, 'x1', { cap: 1 });
    const replay = await start(c, 'x1', { cap: 1 });
    expect(replay.overCap).toBeUndefined();
    expect(kinds(c, 'dispatch.end', 'x1')).toHaveLength(0);
    expect(running(c)).toHaveLength(1);
    const other = await start(c, 'x2', { cap: 1 });
    expect(other).toMatchObject({ overCap: true, running: 1 });
  });

  // V5-04 #264
  it('ack loss after host acceptance: the later ack for the same child marks it background without a second dispatch', async () => {
    const c = await setup();
    await start(c, 'child', { cap: 2 });
    // the PreToolUse fired again (retry after a lost ack) and then the async ack arrives
    await start(c, 'child', { cap: 2 });
    const ack = await dispatchAsync({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'child', sessionKey: c.sessionKey });
    expect(ack).toMatchObject({ ok: true, async: true, jobStarted: true });
    const again = await dispatchAsync({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'child', sessionKey: c.sessionKey });
    expect(again.skipped).toBe('background-launch-ack');
    expect(kinds(c, 'dispatch', 'child')).toHaveLength(1);
    expect(readPlan(c.projectRoot, c.missionId).jobs.filter((j) => j.jobId === 'dispatch-child')).toHaveLength(1);
  });

  // V5-04 #65
  it('reconciles a lost ack against host activity: a non-forced end after the async ack keeps the slot until the notification', async () => {
    const c = await setup();
    await start(c, 'bg', { cap: 1 });
    await dispatchAsync({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'bg', sessionKey: c.sessionKey });
    const ack = await end(c, 'bg');
    expect(ack.skipped).toBe('background-launch-ack');
    expect(running(c)).toHaveLength(1);
    expect((await start(c, 'next', { cap: 1 })).overCap).toBe(true);
    await end(c, 'bg', { force: true });
    expect(running(c)).toHaveLength(0);
    expect(planJob(c, 'bg').status).toBe('success');
  });
});

describe('pending cancellation and recovered occupancy', () => {
  // V5-04 #66
  it('a stop-requested child keeps its slot while it may still execute and ends cancelled with its real outcome', async () => {
    const c = await setup();
    await start(c, 's1', { cap: 2, background: true });
    await start(c, 's2', { cap: 2, background: true });
    const st = await stopGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(st.running.map((x) => x.toolUseId).sort()).toEqual(['s1', 's2']);
    const r = running(c);
    expect(r).toHaveLength(2);
    expect(r.every((d) => d.stopRequested === true)).toBe(true);
    await end(c, 's1', { force: true, status: 'completed' });
    expect(planJob(c, 's1')).toMatchObject({ status: 'cancelled', reported: 'success' });
    expect(running(c).map((d) => d.toolUseId)).toEqual(['s2']);
  });

  // V5-04 #267
  it('recovered occupancy from a cold rebuild equals the authoritative event fold', async () => {
    const c = await setup();
    for (const id of ['r1', 'r2', 'r3', 'r4']) await start(c, id, { cap: 8, background: id !== 'r4' });
    await end(c, 'r4');
    await end(c, 'r1', { force: true });
    const warm = running(c).map((d) => d.toolUseId).sort();
    fs.rmSync(path.join(missionDir(c.projectRoot, c.missionId), 'goal-fold.json'), { force: true });
    const cold = running(c).map((d) => d.toolUseId).sort();
    const truth = _foldFullForTest(readEvents(c.projectRoot, c.missionId), c.sessionKey).dispatches.filter((d) => d.status === 'running').map((d) => d.toolUseId).sort();
    expect(warm).toEqual(['r2', 'r3']);
    expect(cold).toEqual(truth);
    expect(cold).toEqual(warm);
  });

  // V5-04 #275
  it('after the resume path (cache dropped) the cap still counts the same running children', async () => {
    const c = await setup();
    await start(c, 'p1', { cap: 2, background: true });
    await start(c, 'p2', { cap: 2, background: true });
    fs.rmSync(path.join(missionDir(c.projectRoot, c.missionId), 'goal-fold.json'), { force: true });
    const r = await start(c, 'p3', { cap: 2 });
    expect(r).toMatchObject({ overCap: true, running: 2 });
    expect(kinds(c, 'dispatch.end', 'p3')[0].data.reason).toBe('over-cap');
  });

  // V5-04 #407
  it('a valid resume after STOP launches no duplicate job: replayed start of a live id adds no plan job', async () => {
    const c = await setup();
    await start(c, 'k1', { background: true });
    await stopGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    await resumeGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    await start(c, 'k2', { background: true });
    await start(c, 'k2', { background: true });
    const jobs = readPlan(c.projectRoot, c.missionId).jobs;
    expect(jobs.filter((j) => j.jobId === 'dispatch-k2')).toHaveLength(1);
    expect(jobs.find((j) => j.jobId === 'dispatch-k1').status).toBe('cancelled');
  });

  // V5-04 #405
  it('an acknowledged worker is recovered across a controlled reconnect: its notification still ends it once', async () => {
    const c = await setup();
    await start(c, 'w1', { cap: 1 });
    await dispatchAsync({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'w1', sessionKey: c.sessionKey });
    fs.rmSync(path.join(missionDir(c.projectRoot, c.missionId), 'goal-fold.json'), { force: true });
    expect(running(c).map((d) => [d.toolUseId, d.background])).toEqual([['w1', true]]);
    expect((await end(c, 'w1', { force: true })).duplicate).toBe(false);
    expect((await end(c, 'w1', { force: true })).duplicate).toBe(true);
    expect(planJob(c, 'w1').status).toBe('success');
  });
});

describe('controller attribution and takeover', () => {
  // V5-04 #60
  it('in-flight work stays attributed to the controller generation that admitted it after a takeover', async () => {
    const c = await setup('A');
    const a = await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'A', ttlMs: 1000, now: T0 });
    await start(c, 'a-work', { now: T0 + 10, controllerGeneration: a.generation });
    const b = await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'B', ttlMs: 1000, now: T0 + 5000 });
    expect(b).toMatchObject({ ok: true, generation: 2, tookOver: true });
    const ev = kinds(c, 'dispatch', 'a-work')[0];
    expect(ev.sessionKey).toBe('A');
    expect(ev.data.controllerGeneration).toBe(1);
  });

  // V5-04 #67
  it('after takeover a stale controller generation cannot acquire a slot and records nothing', async () => {
    const c = await setup('A');
    await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'A', ttlMs: 1000, now: T0 });
    await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'B', ttlMs: 1000, now: T0 + 5000 });
    const r = await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'A', toolUseId: 'late', controllerGeneration: 1, now: T0 + 5001 });
    expect(r).toMatchObject({ ok: false, controllerHeld: true });
    expect(kinds(c, 'dispatch', 'late')).toHaveLength(0);
  });

  // V5-04 #63
  it('the slot record binds goal, session, controller generation, plan candidate and task revision', async () => {
    const c = await setup('A');
    await setCandidate({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'cand-abc123' });
    const g = await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'A', now: T0 });
    const r = await start(c, 'bound', { controllerGeneration: g.generation, taskId: 'T-1', taskRevision: 3 });
    const d = kinds(c, 'dispatch', 'bound')[0];
    expect(d.sessionKey).toBe('A');
    expect(d.data).toMatchObject({ goalId: r.goalId, controllerGeneration: 1, candidate: 'cand-abc123', taskId: 'T-1', taskRevision: 3 });
  });

  // V5-04 #409
  it('counts operations under STOP, failure and takeover: one end each, no duplicate start, denied starts hold no slot', async () => {
    const c = await setup('A');
    await start(c, 'f1', { cap: 2 });
    await end(c, 'f1', { status: 'failed' });
    await end(c, 'f1', { status: 'failed' });
    await start(c, 'f2', { cap: 2, background: true });
    await stopGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'A' });
    await end(c, 'f2', { force: true });
    await end(c, 'f2', { force: true });
    await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'B', now: T0 });
    await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'A', toolUseId: 'f3', now: T0 + 1 });
    expect(kinds(c, 'dispatch').length).toBe(2);
    expect(kinds(c, 'dispatch.end').length).toBe(2);
    expect(running(c)).toHaveLength(0);
    expect(readPlan(c.projectRoot, c.missionId).jobs.filter((j) => j.jobId === 'dispatch-f2').map((j) => j.status)).toEqual(['cancelled']);
  });
});

describe('heavy budget covers children and the primary agent', () => {
  // V5-04 #162
  it('a heavy background shell of the primary agent occupies the heavy budget so a heavy child is denied', async () => {
    const c = await setup();
    await start(c, 'seed');
    await end(c, 'seed');
    const j = await jobStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, taskId: 'bsh1', command: 'node .claude/ukit/index/test-batches.mjs run' });
    expect(j.ok).toBe(true);
    const r = await start(c, 'heavy-child', { heavy: 'test-suite', heavyCap: 1 });
    expect(r).toMatchObject({ heavyDenied: true, heavyRunning: 1, owner: 'job:bsh1' });
    await jobEnd({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, taskId: 'bsh1' });
    expect((await start(c, 'heavy-child2', { heavy: 'test-suite', heavyCap: 1 })).heavyDenied).toBeUndefined();
  });

  // V5-04 #377
  it('free worker capacity does not admit an ineligible heavy job and the denial names the observed owner', async () => {
    const c = await setup();
    await start(c, 'h1', { heavy: 'build', heavyCap: 1, cap: 8 });
    const r = await start(c, 'h2', { heavy: 'test-suite', heavyCap: 1, cap: 8 });
    expect(r).toMatchObject({ heavyDenied: true, owner: 'h1' });
    expect(r.overCap).toBeUndefined();
    expect(kinds(c, 'dispatch.end', 'h2')[0].data).toMatchObject({ reason: 'heavy-cap', owner: 'h1' });
    expect((await start(c, 'light', { cap: 8 })).ok).toBe(true);
  });

  // V5-04 #367
  it('slot and heavy counts are independent: a non-heavy primary shell does not consume heavy budget, heavy denial frees the slot', async () => {
    const c = await setup();
    await start(c, 'seed', { cap: 2 });
    await jobStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, taskId: 'lint', command: 'npx eslint src/a.js' });
    const h = await start(c, 'heavy', { heavy: 'build', heavyCap: 1, cap: 2 });
    expect(h.heavyDenied).toBeUndefined();
    const h2 = await start(c, 'heavy2', { heavy: 'build', heavyCap: 1, cap: 3 });
    expect(h2.heavyDenied).toBe(true);
    expect(running(c).map((d) => d.toolUseId).sort()).toEqual(['heavy', 'seed']);
    const rep = scheduleReport({ projectRoot: c.projectRoot, missionId: c.missionId });
    expect(rep.denied.byReason['heavy-cap']).toBe(1);
  });

  // V5-04 #214
  it('a stale running heavy dispatch neither overcounts the heavy budget nor the worker cap', async () => {
    const c = await setup();
    const old = T0 - 7 * 3600 * 1000;
    await start(c, 'old-heavy', { heavy: 'build', heavyCap: 1, cap: 1, now: old });
    const r = await start(c, 'fresh', { heavy: 'build', heavyCap: 1, cap: 1 });
    expect(r.heavyDenied).toBeUndefined();
    expect(r.overCap).toBeUndefined();
    expect(kinds(c, 'dispatch.end', 'fresh')).toHaveLength(0);
  });
});
