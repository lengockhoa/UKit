// @test-size medium
// V5-04 slot accounting: replay, lost acknowledgement, nested launches, stale slots and unrelated sessions.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../mission/_wp3-helpers.js';
import { dispatchStart, dispatchEnd, goalStatus, STALE_RUNNING_MS } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { ensureMission, readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const start = (c, id, o = {}) => dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: id, background: false, ...o });
const end = (c, id, o = {}) => dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: id, status: 'completed', ...o });
const running = (c, sessionKey = c.sessionKey) => (goalStatus(c.projectRoot, c.missionId, sessionKey)?.dispatches || []).filter((d) => d.status === 'running').map((d) => d.toolUseId).sort();
const count = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind).length;

describe('reservations reconcile with active launches', () => {
  // V5-04 #261
  it('a replayed start for a running id reserves no second slot and is never over-cap', async () => {
    const c = await setup();
    await start(c, 'a', { cap: 2 });
    const again = await start(c, 'a', { cap: 2 });
    expect(again.overCap).toBeUndefined();
    expect(count(c, 'dispatch')).toBe(1);
    expect((await start(c, 'b', { cap: 2 })).overCap).toBeUndefined();
    expect((await start(c, 'c', { cap: 2 })).overCap).toBe(true);
    expect(running(c)).toEqual(['a', 'b']);
  });

  // V5-04 #261
  it('a duplicated end acknowledgement frees exactly one slot', async () => {
    const c = await setup();
    await start(c, 'a', { cap: 2 });
    await start(c, 'b', { cap: 2 });
    await end(c, 'a');
    const dup = await end(c, 'a');
    expect(dup.duplicate).toBe(true);
    expect(count(c, 'dispatch.end')).toBe(1);
    expect(running(c)).toEqual(['b']);
    expect((await start(c, 'c', { cap: 2 })).overCap).toBeUndefined();
    expect((await start(c, 'd', { cap: 2 })).overCap).toBe(true);
  });

  // V5-04 #261
  it('an end for an id that never started frees nothing and is reported unknown', async () => {
    const c = await setup();
    await start(c, 'a', { cap: 1 });
    const r = await end(c, 'ghost');
    expect(r).toMatchObject({ ok: false, reason: 'unknown-dispatch' });
    expect((await start(c, 'b', { cap: 1 })).overCap).toBe(true);
    expect(running(c)).toEqual(['a']);
  });

  // V5-04 #261
  it('nested launches count in the same aggregate as top-level ones and free their slot on end', async () => {
    const c = await setup();
    await start(c, 'top', { cap: 3 });
    await start(c, 'n1', { cap: 3, parentAgent: 'top' });
    await start(c, 'n2', { cap: 3, parentAgent: 'top' });
    expect((await start(c, 'n3', { cap: 3, parentAgent: 'n1' })).overCap).toBe(true);
    await end(c, 'n1');
    expect((await start(c, 'n4', { cap: 3, parentAgent: 'top' })).overCap).toBeUndefined();
    expect(running(c)).toEqual(['n2', 'n4', 'top']);
  });

  // V5-04 #261
  it('a lost acknowledgement leaves the slot held until it is recorded, then reconciles', async () => {
    const c = await setup();
    await start(c, 'a', { cap: 1 });
    expect((await start(c, 'b', { cap: 1 })).overCap).toBe(true);
    expect(running(c)).toEqual(['a']);
    await end(c, 'a', { status: 'failed' });
    expect(running(c)).toEqual([]);
    expect((await start(c, 'c', { cap: 1 })).overCap).toBeUndefined();
  });
});

describe('stale scheduling cannot overcount, restart or affect unrelated work', () => {
  // V5-04 #214
  it('a slot older than the stale window is not counted, so it cannot block new admission', async () => {
    const c = await setup();
    const t0 = 1_000_000;
    await start(c, 'old', { cap: 1, now: t0 });
    expect((await start(c, 'blocked', { cap: 1, now: t0 + 1000 })).overCap).toBe(true);
    const r = await start(c, 'fresh', { cap: 1, now: t0 + STALE_RUNNING_MS + 1 });
    expect(r.overCap).toBeUndefined();
  });

  // V5-04 #214
  it('a replayed start does not restart the original slot: its startedAt is unchanged', async () => {
    const c = await setup();
    await start(c, 'a', { cap: 2, now: 5000 });
    await start(c, 'a', { cap: 2, now: 9000 });
    const d = goalStatus(c.projectRoot, c.missionId, c.sessionKey).dispatches.find((x) => x.toolUseId === 'a');
    expect(d.startedAt).toBe(5000);
    expect(count(c, 'dispatch')).toBe(1);
  });

  // V5-04 #214
  it('an over-cap denial and a stale replay never touch another session running work', async () => {
    const a = await setup('sA');
    const { missionId } = ensureMission({ projectRoot: a.projectRoot, sessionKey: 'sB' });
    const b = { projectRoot: a.projectRoot, missionId, sessionKey: 'sB' };
    await start(b, 'b1', { cap: 1 });
    await start(a, 'a1', { cap: 1 });
    expect((await start(a, 'a2', { cap: 1 })).overCap).toBe(true);
    await end(a, 'a1');
    expect(running(b, 'sB')).toEqual(['b1']);
    expect(running(a)).toEqual([]);
  });

  // V5-04 #214
  it('a denied start is closed at once as over-cap and holds no slot afterwards', async () => {
    const c = await setup();
    await start(c, 'a', { cap: 1 });
    await start(c, 'b', { cap: 1 });
    const ends = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch.end');
    expect(ends.map((e) => [e.data.toolUseId, e.data.reason])).toEqual([['b', 'over-cap']]);
    await end(c, 'a');
    expect((await start(c, 'c', { cap: 1 })).overCap).toBeUndefined();
  });
});
