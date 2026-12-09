// V5-08: session-level controller lease for the mission scheduler (generation-fenced takeover).
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { acquireController, renewController, releaseController, controllerStatus, guardController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { dispatchStart, closeGoal, goalStatus, jobStart } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';

afterEach(cleanRoots);
const T0 = 1_800_000_000_000;
const TTL = 60_000;
const base = (c, sessionKey) => ({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey });
const start = async () => {
  const c = await setup('A');
  await runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: 'A', hook_event_name: 'UserPromptSubmit', prompt: 'Run the full test suite and fix failures.' } });
  return c;
};

describe('controller lease', () => {
  it('is opt-in: with no lease every session dispatches as before', async () => {
    const c = await start();
    expect(await guardController({ ...base(c, 'B') })).toEqual({ ok: true, enforced: false });
    expect((await dispatchStart({ ...base(c, 'B'), toolUseId: 't1', description: 'x' })).ok).toBe(true);
  });
  it('second session is refused while the lease is active, holder renews, generation stays', async () => {
    const c = await start();
    expect(await acquireController({ ...base(c, 'A'), ttlMs: TTL, now: T0 })).toMatchObject({ ok: true, generation: 1 });
    expect(await acquireController({ ...base(c, 'B'), ttlMs: TTL, now: T0 + 1000 })).toMatchObject({ ok: false, reason: 'controller-held', holder: { owner: 'A', generation: 1 } });
    expect(await renewController({ ...base(c, 'A'), now: T0 + 30_000 })).toMatchObject({ ok: true, generation: 1, refreshed: true });
    expect(await renewController({ ...base(c, 'B'), now: T0 + 30_000 })).toMatchObject({ ok: false, reason: 'not-holder' });
    // renewed at +30s, so +80s is still inside the TTL window
    expect((await acquireController({ ...base(c, 'B'), ttlMs: TTL, now: T0 + 80_000 })).reason).toBe('controller-held');
  });
  it('takeover after expiry bumps the generation and fences the stale controller', async () => {
    const c = await start();
    await acquireController({ ...base(c, 'A'), ttlMs: TTL, now: T0 });
    const took = await acquireController({ ...base(c, 'B'), ttlMs: TTL, now: T0 + TTL + 1 });
    expect(took).toMatchObject({ ok: true, generation: 2, tookOver: true });
    expect(await acquireController({ ...base(c, 'A'), ttlMs: TTL, generation: 1, now: T0 + TTL + 2 })).toMatchObject({ ok: false, reason: 'controller-held' });
    expect(await releaseController({ ...base(c, 'A'), generation: 1 })).toMatchObject({ ok: false, reason: 'not-holder' });
    expect(controllerStatus(c.projectRoot, c.missionId, { now: T0 + TTL + 2 })).toMatchObject({ owner: 'B', generation: 2, active: true });
  });
  it('same session re-acquiring with a superseded generation is fenced', async () => {
    const c = await start();
    await acquireController({ ...base(c, 'A'), ttlMs: TTL, now: T0 });
    await acquireController({ ...base(c, 'B'), ttlMs: TTL, now: T0 + TTL + 1 });
    await acquireController({ ...base(c, 'A'), ttlMs: TTL, now: T0 + 2 * TTL + 5 }); // A takes back at generation 3
    expect(await acquireController({ ...base(c, 'A'), ttlMs: TTL, generation: 1, now: T0 + 2 * TTL + 6 })).toMatchObject({ ok: false, reason: 'stale-generation' });
  });
  it('release keeps the counter so the next grant continues the generation', async () => {
    const c = await start();
    await acquireController({ ...base(c, 'A'), ttlMs: TTL, now: T0 });
    expect(await releaseController({ ...base(c, 'A'), generation: 1 })).toMatchObject({ ok: true, released: true });
    expect(await acquireController({ ...base(c, 'B'), ttlMs: TTL, now: T0 + 10 })).toMatchObject({ ok: true, generation: 2 });
  });
});

describe('controller fence on scheduler writes', () => {
  it('dispatch, job start and close by a non-controller session are refused; the holder proceeds', async () => {
    const c = await start();
    await acquireController({ ...base(c, 'A'), ttlMs: 10 * 60_000 });
    const d = await dispatchStart({ ...base(c, 'A'), toolUseId: 't1', description: 'x' });
    expect(d.ok).toBe(true);
    const refused = await dispatchStart({ ...base(c, 'B'), toolUseId: 't2', description: 'y' });
    expect(refused).toMatchObject({ ok: false, reason: 'controller-held', controllerHeld: true });
    expect(goalStatus(c.projectRoot, c.missionId, 'B')).toBeNull();
    expect(await jobStart({ ...base(c, 'B'), taskId: 'j1', command: 'x' })).toMatchObject({ ok: false, reason: 'controller-held' });
    expect(await closeGoal({ ...base(c, 'B') })).toMatchObject({ ok: false, reason: 'controller-held' });
    expect(await closeGoal({ ...base(c, 'A') })).toMatchObject({ ok: true, closed: true });
  });
  it('a stale controller (generation superseded) cannot dispatch', async () => {
    const c = await start();
    await acquireController({ ...base(c, 'A'), ttlMs: TTL, now: T0 });
    await acquireController({ ...base(c, 'B'), ttlMs: TTL, now: T0 + TTL + 1 });
    const r = await dispatchStart({ ...base(c, 'A'), toolUseId: 't9', description: 'z', controllerGeneration: 1, now: T0 + TTL + 2 });
    expect(r).toMatchObject({ ok: false, reason: 'controller-held' });
  });
});
