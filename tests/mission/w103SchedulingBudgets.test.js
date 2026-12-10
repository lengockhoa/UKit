// @test-size medium
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { dispatchStart, dispatchEnd } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { scheduleEvidence } from '../../template_project/.claude/ukit/runtime/mission/schedule.mjs';

afterEach(cleanRoots);
const T0 = 1_800_000_000_000;
const go = (c, id, more = {}) => dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, engine: 'codex', toolUseId: id, description: id, now: T0, ...more });
const stop = (c, id) => dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: id, status: 'completed' });

describe('V5-04 scheduling budgets and evidence', () => {
  // V5-04 #2
  it('admits up to the task-wide cap, denies the next worker, and re-admits once one ends', async () => {
    const c = await setup();
    for (let i = 0; i < 8; i++) expect((await go(c, `w${i}`, { cap: 8 })).overCap).toBeUndefined();
    const ninth = await go(c, 'w8', { cap: 8 });
    expect(ninth).toMatchObject({ overCap: true, running: 8, cap: 8, jobStarted: false });
    await stop(c, 'w0');
    expect((await go(c, 'w9', { cap: 8 })).overCap).toBeUndefined();
  });

  // V5-04 #2
  it('heavy work is budgeted separately: a second heavy job is denied while light work is still admitted', async () => {
    const c = await setup();
    expect((await go(c, 'h1', { heavy: 'build', heavyCap: 1, cap: 8 })).heavyDenied).toBeUndefined();
    const h2 = await go(c, 'h2', { heavy: 'build', heavyCap: 1, cap: 8 });
    expect(h2).toMatchObject({ heavyDenied: true, heavyRunning: 1, heavyCap: 1, owner: 'h1', jobReason: 'heavy-cap' });
    const light = await go(c, 'l1', { cap: 8 });
    expect(light.heavyDenied).toBeUndefined();
    expect(light.overCap).toBeUndefined();
  });

  // V5-04 #387
  it('with independent light work present the heavy budget still holds and releases when the owner ends', async () => {
    const c = await setup();
    await go(c, 'l1', { cap: 8 });
    await go(c, 'h1', { heavy: 'test-suite', heavyCap: 1, cap: 8 });
    await go(c, 'l2', { cap: 8 });
    expect((await go(c, 'h2', { heavy: 'test-suite', heavyCap: 1, cap: 8 })).heavyDenied).toBe(true);
    await stop(c, 'h1');
    expect((await go(c, 'h3', { heavy: 'test-suite', heavyCap: 1, cap: 8 })).heavyDenied).toBeUndefined();
  });

  // V5-04 #2
  it('writes are isolated: two workers declaring the same file are serialized, different files overlap', async () => {
    const c = await setup();
    await go(c, 'a', { files: ['src/x.js'] });
    expect(await go(c, 'b', { files: ['src/x.js'] })).toMatchObject({ fileConflict: true, owner: 'a', file: 'src/x.js' });
    expect((await go(c, 'c', { files: ['src/y.js'] })).fileConflict).toBeUndefined();
  });

  // V5-04 #247
  it('the evidence report records host, caps in force and the actual peak concurrency', async () => {
    const c = await setup();
    for (let i = 0; i < 3; i++) await go(c, `p${i}`, { cap: 5, heavyCap: 1, now: T0 + i });
    await stop(c, 'p0');
    await go(c, 'p3', { cap: 5, heavyCap: 1, now: T0 + 10 });
    const ev = scheduleEvidence(c);
    expect(ev.dispatchRows.every((r) => r.host === 'codex')).toBe(true);
    expect(ev.caps).toEqual({ dispatchCap: 5, heavyJobCap: 1 });
    expect(ev.peak.concurrency).toBe(3);
  });

  // V5-04 #247
  it('a dispatch without a recorded host is reported UNKNOWN rather than guessed', async () => {
    const c = await setup();
    await go(c, 'n1', { engine: null });
    const ev = scheduleEvidence(c);
    expect(ev.dispatchRows[0].host).toBe('UNKNOWN');
    expect(ev.unknown.some((u) => u.startsWith('host'))).toBe(true);
  });

  // V5-04 #214
  it('a stale running dispatch older than the stale window does not count against the cap', async () => {
    const c = await setup();
    await go(c, 's0', { cap: 1, now: T0 });
    expect((await go(c, 's1', { cap: 1, now: T0 + 1000 })).overCap).toBe(true);
    expect((await go(c, 's2', { cap: 1, now: T0 + 7 * 3600 * 1000 })).overCap).toBeUndefined();
  });
});
