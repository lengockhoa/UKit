// V5-04: concurrent dispatch starts race for the last slot; accounting is per mission; goalId survives tier/role change.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { dispatchStart, dispatchEnd } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { ensureMission, readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const start = (c, id, o = {}) => dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: id, background: false, ...o });
const evs = (c, kind) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === kind);
const openIds = (c) => {
  const ended = new Set(evs(c, 'dispatch.end').filter((e) => e.sessionKey === c.sessionKey).map((e) => e.data.toolUseId));
  return evs(c, 'dispatch').filter((e) => e.sessionKey === c.sessionKey).map((e) => e.data.toolUseId).filter((i) => !ended.has(i));
};
// Admitted = ok and not over cap. Under heavy load a racer may instead be refused when the mission lock deadline passes
// ({ ok: false, reason 'busy' or 'lock' }); it never ran and holds no slot, so it is neither admitted nor an over-cap record.
const expectAdmitted = (rs, n) => {
  const msg = JSON.stringify(rs);
  expect(rs.filter((r) => r.ok && !r.overCap), msg).toHaveLength(n);
  for (const r of rs.filter((x) => !x.ok)) expect(['busy', 'lock'], msg).toContain(r.reason);
};

describe('last-slot race', () => {
  for (const cap of [1, 3]) {
    it(`cap ${cap}: ${cap + 1} racers at cap-1 running admit exactly ${cap - (cap - 1)} more`, async () => {
      const c = await setup();
      for (let i = 0; i < cap - 1; i++) await start(c, `pre${i}`, { cap });
      const rs = await Promise.all(['a', 'b', 'c', 'd'].map((id) => start(c, id, { cap })));
      expect(rs.every((r) => r.ok)).toBe(true);
      expect(rs.filter((r) => !r.overCap)).toHaveLength(1);
      expect(rs.filter((r) => r.overCap)).toHaveLength(3);
      expect(openIds(c)).toHaveLength(cap);
      const denied = evs(c, 'dispatch.end').filter((e) => e.data.reason === 'over-cap');
      expect(denied).toHaveLength(3);
    });
  }
  it('racing from empty at cap 2 admits exactly 2', async () => {
    const c = await setup();
    const rs = await Promise.all(Array.from({ length: 6 }, (_, i) => start(c, `r${i}`, { cap: 2 })));
    expectAdmitted(rs, 2);
    expect(openIds(c)).toHaveLength(2);
  });
  it('a loser holds no slot: after one ends, a retry is admitted', async () => {
    const c = await setup();
    await start(c, 'x', { cap: 1 });
    const lose = await start(c, 'y', { cap: 1 });
    expect(lose.overCap).toBe(true);
    await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, toolUseId: 'x', status: 'completed' });
    expect((await start(c, 'z', { cap: 1 })).overCap).toBeUndefined();
  });
});

describe('separate accounting', () => {
  it('two sessions (tasks) of one repo mission do not share slots', async () => {
    const a = await setup('sA');
    const { missionId } = ensureMission({ projectRoot: a.projectRoot, sessionKey: 'sB' });
    const b = { projectRoot: a.projectRoot, missionId, sessionKey: 'sB' };
    expect(b.missionId).toBe(a.missionId); // one mission per repo; tasks are separated by session
    await start(a, 'a1', { cap: 1 });
    expect((await start(a, 'a2', { cap: 1 })).overCap).toBe(true);
    const rb = await start(b, 'b1', { cap: 1 });
    expect(rb.overCap).toBeUndefined();
    expect(rb.goalId).not.toBe((await start(a, 'a3', { cap: 5 })).goalId);
    expect(openIds(b)).toEqual(['b1']);
  });
  it('concurrent racing in two sessions admits cap in each', async () => {
    const a = await setup('sA');
    const { missionId } = ensureMission({ projectRoot: a.projectRoot, sessionKey: 'sB' });
    const b = { projectRoot: a.projectRoot, missionId, sessionKey: 'sB' };
    const rs = await Promise.all([...[1, 2, 3].map((i) => start(a, `a${i}`, { cap: 2 })), ...[1, 2, 3].map((i) => start(b, `b${i}`, { cap: 2 }))]);
    expectAdmitted(rs, 4);
    expect(openIds(a)).toHaveLength(2);
    expect(openIds(b)).toHaveLength(2);
  });
});

describe('goalId continuity', () => {
  it('same task keeps goalId across tier escalation and role change', async () => {
    const c = await setup();
    const t = { taskId: 'T-1', taskRevision: 1, cap: 8 };
    const r1 = await start(c, 'e1', { ...t, tier: 'lite', subagentType: 'tiny-fix' });
    const r2 = await start(c, 'e2', { ...t, tier: 'code', escalatedFrom: 'lite', requestedTier: 'lite', subagentType: 'tiny-fix' });
    const r3 = await start(c, 'e3', { ...t, tier: 'smart', escalatedFrom: 'code', subagentType: 'code-reviewer', lane: 'review' });
    expect(r1.goalId).toBeTruthy();
    expect(r2.goalId).toBe(r1.goalId);
    expect(r3.goalId).toBe(r1.goalId);
    const ds = evs(c, 'dispatch').map((e) => e.data);
    expect(new Set(ds.map((d) => d.goalId)).size).toBe(1);
    expect(ds.map((d) => d.tier)).toEqual(['lite', 'code', 'smart']);
    expect(ds[2]).toMatchObject({ escalatedFrom: 'code', subagentType: 'code-reviewer', taskId: 'T-1' });
  });
  it('concurrent escalation starts share one goalId', async () => {
    const c = await setup();
    const rs = await Promise.all(['lite', 'code', 'smart'].map((tier, i) => start(c, `p${i}`, { tier, taskId: 'T-2', taskRevision: 1, cap: 8 })));
    expect(new Set(rs.map((r) => r.goalId)).size).toBe(1);
    expect(evs(c, 'goal.activate')).toHaveLength(1);
  });
});
