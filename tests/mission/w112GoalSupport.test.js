// @test-size medium
// V5-02: the goal records which support level carries it (native vs UKit continuation) per host mode.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { dispatchStart, goalStatus, goalSupport, GOAL_ADAPTER_VERSION, NATIVE_GOAL_LIMITS } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const start = (c, o = {}) => dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: 't1', ...o });

describe('goal support level', () => {
  // V5-02 #85
  it('falls back to the UKit continuation when no native operation is reported', () => {
    expect(goalSupport('claude', null)).toMatchObject({ mode: 'ukit-continuation', fallbackReason: 'native-goal-not-probed' });
  });
  // V5-02 #85
  it('detects an unavailable or unverified native path before falling back', () => {
    expect(goalSupport('codex', { available: false, verified: true, operation: 'goal.create' })).toMatchObject({ mode: 'ukit-continuation', fallbackReason: 'native-unavailable' });
    expect(goalSupport('codex', { available: true, verified: false, operation: 'goal.create' })).toMatchObject({ mode: 'ukit-continuation', fallbackReason: 'native-unverified' });
    expect(goalSupport('codex', { available: true, verified: true })).toMatchObject({ mode: 'ukit-continuation', fallbackReason: 'native-unverified' });
  });
  // V5-02 #85
  it('uses the native path only when it is available and verified', () => {
    const s = goalSupport('omp', { available: true, verified: true, operation: 'goal.create', version: '2.1' });
    expect(s).toMatchObject({ mode: 'native', operation: 'goal.create', nativeVersion: '2.1', continuationOwner: 'host-native-goal', limits: NATIVE_GOAL_LIMITS });
    expect(s.fallbackReason).toBeUndefined();
  });
  // V5-02 #92
  it.each(['claude', 'codex', 'omp'])('records the support mode per exercised host mode: %s', async (engine) => {
    const c = await setup();
    const r = await start(c, { engine });
    expect(r.activated).toBe(true);
    const ev = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'goal.activate');
    expect(ev.data.support).toMatchObject({ host: engine, mode: 'ukit-continuation' });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).support.host).toBe(engine);
  });
  // V5-02 #92
  it('records a verified native activation distinctly from the continuation', async () => {
    const c = await setup();
    await start(c, { engine: 'claude', nativeGoal: { available: true, verified: true, operation: 'goal.create', version: '1.0' } });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).support).toMatchObject({ mode: 'native', operation: 'goal.create' });
  });
  // V5-02 #283
  it('exercises the fallback on a host whose native operation is absent', async () => {
    const c = await setup();
    await start(c, { engine: 'codex', nativeGoal: { available: false, operation: 'goal.create' } });
    const s = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(s.support).toMatchObject({ host: 'codex', mode: 'ukit-continuation', fallbackReason: 'native-unavailable' });
    expect(s.dispatches).toHaveLength(1);
  });
  // V5-02 #287
  it('records adapter version, actual operation, goal binding and lifecycle limits', async () => {
    const c = await setup();
    const r = await start(c, { engine: 'omp' });
    const ev = readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'goal.activate');
    expect(ev.data.goalId).toBe(r.goalId);
    expect(ev.data.support).toMatchObject({ adapterVersion: GOAL_ADAPTER_VERSION, operation: 'dispatchStart' });
    expect(ev.data.support.limits.length).toBeGreaterThan(0);
    expect(ev.data.support.limits).toContain('native-goal-state-not-probed');
  });
  // V5-02 #287
  it('a later dispatch keeps the activation support record unchanged', async () => {
    const c = await setup();
    await start(c, { engine: 'claude', toolUseId: 'a' });
    await start(c, { engine: 'claude', toolUseId: 'b', nativeGoal: { available: true, verified: true, operation: 'x' } });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).support.mode).toBe('ukit-continuation');
  });
});
