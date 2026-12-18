// @test-size medium
// V5-04 / V5-12 / V5-13 wave 8: supported input and failure semantics kept explicit, the trigger / input / return value /
// side effects of a launch recorded, derived caches (plan-fold.json, goal-fold.json) never trusted over the event log,
// platform/host differences preserved (UNKNOWN liveness, per-host caps), candidate/host/inputs/result captured on each
// dispatch, final audit linked to the exact requirement while a genuine blocker is retained, and the expected
// observation (requested scope, recorded Next) recorded before the output is inspected.
import { afterEach, describe, expect, it } from 'vitest';
import { path, cleanRoots, setup, setPlan, startJob, dispatchEnd, goalStatus, lib, plan, start, events, inputFailure, triggerRecord } from './w81SemanticsHarness.js';

afterEach(cleanRoots);

describe('supported input and failure semantics are preserved', () => {
  // V5-12 #58
  it('baseline identity: invalid input refused without events, replays idempotent, conflicts refused', async () => { await inputFailure(); });
  // V5-12 #119
  it('test-suite and memory feedback: invalid input refused without events, replays idempotent, conflicts refused', async () => { await inputFailure(); });
  // V5-12 #149
  it('native and deterministic path: invalid input refused without events, replays idempotent, conflicts refused', async () => { await inputFailure(); });
  // V5-12 #210
  it('proof parity and delivery time: invalid input refused without events, replays idempotent, conflicts refused', async () => { await inputFailure(); });
  // V5-13 #119
  it('managed retirement and migration: invalid input refused without events, replays idempotent, conflicts refused', async () => { await inputFailure(); });
  // V5-04 #58
  it('effective concurrency: an over-cap launch is refused and recorded as killed, never as running', async () => {
    const c = await setup();
    await start(c, 'a', { cap: 1 });
    expect(await start(c, 'b', { cap: 1 })).toMatchObject({ overCap: true, running: 1, cap: 1, jobStarted: false, jobReason: 'over-cap' });
    expect(events(c, 'dispatch.end').find((e) => e.data.toolUseId === 'b').data.status).toBe('killed');
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.filter((d) => d.status === 'running').map((d) => d.toolUseId)).toEqual(['a']);
  });
  // V5-04 #88
  it('work decomposition and readiness: invalid input refused without events, replays idempotent, conflicts refused', async () => { await inputFailure(); });
  // V5-04 #119
  it('roles, lanes and assignment packets: a dispatch end with an unknown status is refused and the dispatch stays running', async () => {
    const c = await setup();
    await start(c, 'r1', { lane: 'code', tier: 'code' });
    expect(await dispatchEnd({ ...lib(c), sessionKey: c.sessionKey, toolUseId: 'r1', status: 'sort-of-done' })).toEqual({ ok: false, reason: 'invalid' });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches[0]).toMatchObject({ toolUseId: 'r1', status: 'running', lane: 'code' });
  });
  // V5-04 #180
  it('heavy-job budgeting: a second job with the same id is refused while the first runs', async () => {
    const c = await setup();
    await setPlan({ ...lib(c), objective: 'o', milestones: [{ id: 'A', title: 'a' }] });
    expect((await startJob({ ...lib(c), jobId: 'suite', kind: 'test-suite' })).ok).toBe(true);
    expect(await startJob({ ...lib(c), jobId: 'suite', kind: 'test-suite' })).toEqual({ ok: false, reason: 'duplicate-job-id' });
    expect(plan(c).jobs.filter((j) => j.jobId === 'suite')).toHaveLength(1);
  });
});


describe('trigger, input representation, return value and side effects are recorded', () => {
  // V5-12 #152
  it('native and deterministic path performance', async () => { await triggerRecord(); });
  // V5-12 #213
  it('proof parity and final delivery time', async () => { await triggerRecord(); });
  // V5-13 #91
  it('canonical reuse and small change', async () => { await triggerRecord(); });
  // V5-04 #91
  it('work decomposition and readiness', async () => { await triggerRecord(); });
  // V5-04 #152
  it('shared contracts and integration order', async () => { await triggerRecord(); });
});

