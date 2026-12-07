// V5-02: the cached goal fold (goal-fold.json) must equal a full fold of the event log.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { goalStatus, foldCached, _foldFullForTest } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { appendEvent, appendEvents, readEvents, readEventsTail, missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterAll(cleanRoots);
const file = (c) => path.join(missionDir(c.projectRoot, c.missionId), 'goal-fold.json');
const full = (c, key) => _foldFullForTest(readEvents(c.projectRoot, c.missionId), key);

// deterministic PRNG
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };

async function randomEvents(c, seed, n, onStep) {
  const r = rng(seed);
  const sessions = ['sA', 'sB', 'sC'];
  const goals = {}; let k = 0;
  for (let i = 0; i < n; i += 1) {
    const sk = sessions[Math.floor(r() * 3)]; const gid = goals[sk]; const t = r(); k += 1;
    let ev;
    if (!gid || t < 0.06) { goals[sk] = `G-${sk}-${k}`; ev = { kind: 'goal.activate', data: { goalId: goals[sk], promptId: `P-${k}` } }; }
    else if (t < 0.09) { ev = { kind: 'goal.close', data: { goalId: gid } }; goals[sk] = null; }
    else if (t < 0.12) ev = { kind: 'goal.stop', data: { goalId: gid, checkpoint: k } };
    else if (t < 0.15) ev = { kind: 'goal.resume', data: { goalId: gid } };
    else if (t < 0.4) ev = { kind: 'dispatch', data: { goalId: gid, toolUseId: `d${Math.floor(r() * 8)}`, background: r() < 0.5 } };
    else if (t < 0.55) ev = { kind: 'dispatch.end', data: { goalId: gid, toolUseId: `d${Math.floor(r() * 8)}`, status: 'completed' } };
    else if (t < 0.7) ev = { kind: 'goal.job', data: { goalId: gid, taskId: `j${Math.floor(r() * 6)}`, kind: 'bash' } };
    else if (t < 0.8) ev = { kind: 'goal.job.end', data: { goalId: gid, taskId: `j${Math.floor(r() * 6)}`, status: 'failed' } };
    else if (t < 0.9) ev = { kind: 'goal.work', data: { goalId: gid, kind: 'sol', stage: 'x', outcome: 'ok' } };
    else ev = { kind: 'prompt.noise', data: { n: k } }; // non-goal kind
    if (ev.kind === 'goal.close' && !gid) continue;
    await appendEvent(c.projectRoot, c.missionId, { ...ev, dedupeKey: `e${k}`, sessionKey: sk });
    await onStep?.(i);
  }
}

describe.concurrent('cached goal fold equals full fold', () => {
  it.each([1, 2, 3, 4, 5, 6])('randomized sequence, seed %i, checked while advancing', async (seed) => {
    const c = await setup('sA');
    await randomEvents(c, seed, 150, async (i) => {
      if (i % 7 === 0) for (const key of ['sA', 'sB', 'sC']) {
        const a = foldCached(c.projectRoot, c.missionId, key); const b = full(c, key);
        expect(a.goal).toEqual(b.goal); expect(a.dispatches).toEqual(b.dispatches); expect(a.jobs).toEqual(b.jobs);
        expect(a.work).toEqual(b.work); expect(a.workTotal).toBe(b.workTotal);
      }
    });
    for (const key of ['sA', 'sB', 'sC']) {
      const s = goalStatus(c.projectRoot, c.missionId, key); const f = full(c, key);
      if (!f.goal) { expect(s).toBeNull(); continue; }
      expect(s.goalId).toBe(f.goal.goalId); expect(s.dispatches).toEqual(f.dispatches); expect(s.jobs).toEqual(f.jobs); expect(s.work).toEqual(f.work);
    }
  });
  it('snapshot is written and advanced incrementally', async () => {
    const c = await setup('sA');
    await appendEvent(c.projectRoot, c.missionId, { kind: 'goal.activate', dedupeKey: 'a', sessionKey: 'sA', data: { goalId: 'G1' } });
    goalStatus(c.projectRoot, c.missionId, 'sA');
    const s1 = JSON.parse(fs.readFileSync(file(c), 'utf8'));
    expect(s1.seq).toBe(1);
    await appendEvent(c.projectRoot, c.missionId, { kind: 'dispatch', dedupeKey: 'd', sessionKey: 'sA', data: { goalId: 'G1', toolUseId: 't' } });
    expect(goalStatus(c.projectRoot, c.missionId, 'sA').dispatches).toHaveLength(1);
    expect(JSON.parse(fs.readFileSync(file(c), 'utf8')).seq).toBe(2);
  });
  it('corrupt, stale-version or mismatching snapshot is rebuilt', async () => {
    const c = await setup('sA');
    await appendEvent(c.projectRoot, c.missionId, { kind: 'goal.activate', dedupeKey: 'a', sessionKey: 'sA', data: { goalId: 'G1' } });
    await appendEvent(c.projectRoot, c.missionId, { kind: 'dispatch', dedupeKey: 'd', sessionKey: 'sA', data: { goalId: 'G1', toolUseId: 't' } });
    for (const bad of ['{not json', JSON.stringify({ v: 99, seq: 2, sessions: {} }), JSON.stringify({ v: 1, seq: 2, anchorId: 'wrong', sessions: { sA: { goal: null, dispatches: [], jobs: [] } } }), JSON.stringify({ v: 1, seq: 500, anchorId: 'x', sessions: {} })]) {
      fs.writeFileSync(file(c), bad);
      expect(goalStatus(c.projectRoot, c.missionId, 'sA').dispatches).toHaveLength(1);
    }
  });
  it('works across rotated segments and readEventsTail matches readEvents', async () => {
    const c = await setup('sA');
    await appendEvent(c.projectRoot, c.missionId, { kind: 'goal.activate', dedupeKey: 'a', sessionKey: 'sA', data: { goalId: 'G1' } });
    goalStatus(c.projectRoot, c.missionId, 'sA');
    const dir = missionDir(c.projectRoot, c.missionId);
    fs.renameSync(path.join(dir, 'events.jsonl'), path.join(dir, 'events.0000.jsonl')); // simulate rotation
    await appendEvents(c.projectRoot, c.missionId, Array.from({ length: 5 }, (_, i) => ({ kind: 'dispatch', dedupeKey: `d${i}`, sessionKey: 'sA', data: { goalId: 'G1', toolUseId: `t${i}` } })));
    expect(goalStatus(c.projectRoot, c.missionId, 'sA').dispatches).toHaveLength(5);
    const all = readEvents(c.projectRoot, c.missionId, 2);
    const tail = readEventsTail(c.projectRoot, c.missionId, 2);
    expect(tail.events.map((e) => e.seq)).toEqual(all.map((e) => e.seq));
    expect(tail.anchorSeq).toBe(2);
  });
  it('sessionKey null folds everything uncached', async () => {
    const c = await setup('sA');
    await appendEvent(c.projectRoot, c.missionId, { kind: 'goal.activate', dedupeKey: 'a', sessionKey: 'sA', data: { goalId: 'G1' } });
    expect(foldCached(c.projectRoot, c.missionId, null).goal.goalId).toBe('G1');
    expect(fs.existsSync(file(c))).toBe(false);
  });
});
