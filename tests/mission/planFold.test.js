// The cached plan fold (plan-fold.json) must equal a full fold of the event log; `now`-derived fields stay read-time.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { readPlan, foldPlan, _planFoldFile } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { appendEvent, readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterAll(cleanRoots);
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const file = (c) => _planFoldFile(c.projectRoot, c.missionId);
const strip = (s) => { if (!s) return s; const { ownerStop, ...rest } = s; return JSON.parse(JSON.stringify(rest)); };
const full = (c, now) => strip(foldPlan(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind !== 'prompt.noise'), { now }));
const cached = (c, now) => strip(readPlan(c.projectRoot, c.missionId, { now }));

async function emit(c, kind, data, k) { await appendEvent(c.projectRoot, c.missionId, { kind, dedupeKey: `e${k}`, data }); }

async function randomPlan(c, seed, n, onStep) {
  const r = rng(seed); const pick = (a) => a[Math.floor(r() * a.length)];
  const ms = ['m1', 'm2', 'm3'];
  for (let i = 0; i < n; i += 1) {
    const t = r(); const k = i + 1;
    if (i === 0 || t < 0.04) await emit(c, 'plan.set', { objective: `obj${k}`, scope: 's', milestones: ms.map((id) => ({ id, title: id, status: 'pending' })) }, k);
    else if (t < 0.2) await emit(c, 'milestone.update', { id: pick(ms), status: pick(['in_progress', 'done', 'partial']), note: `n${k}`, evidenceRefs: [`r${k}`] }, k);
    else if (t < 0.3) await emit(c, 'candidate.set', { id: `c${Math.floor(r() * 3)}`, version: '1', ref: 'x' }, k);
    else if (t < 0.45) await emit(c, 'evidence.add', { kind: 'test', ref: `e${k}`, ok: r() < 0.8, candidate: r() < 0.5 ? null : 'c1' }, k);
    else if (t < 0.6) await emit(c, 'job.start', { jobId: `j${Math.floor(r() * 5)}`, kind: 'build', candidate: 'c1', deadlineAt: r() < 0.5 ? 5000 : 9e12 }, k);
    else if (t < 0.7) await emit(c, 'job.end', { jobId: `j${Math.floor(r() * 5)}`, outcome: pick(['success', 'failure']) }, k);
    else if (t < 0.75) await emit(c, 'release.record', { version: `1.${Math.floor(r() * 3)}`, tag: 'latest', verifiedRef: r() < 0.5 ? 'v' : '' }, k);
    else if (t < 0.8) await emit(c, 'mutation.intent', { id: `mu${Math.floor(r() * 4)}`, action: 'publish', target: 't' }, k);
    else if (t < 0.85) await emit(c, 'mutation.receipt', { id: `mu${Math.floor(r() * 4)}`, outcome: 'success' }, k);
    else if (t < 0.88) await emit(c, 'decision.record', { id: `d${Math.floor(r() * 3)}`, decision: 'x' }, k);
    else if (t < 0.92) await emit(c, 'next.set', { action: `a${k}`, verified: r() < 0.5 ? `v${k}` : '' }, k);
    else if (t < 0.95) await emit(c, 'planblocker.set', { id: `b${Math.floor(r() * 3)}`, cause: 'c', prerequisite: 'p' }, k);
    else if (t < 0.97) await emit(c, 'planblocker.clear', { id: `b${Math.floor(r() * 3)}` }, k);
    else if (t < 0.985) await emit(c, 'plan.suspend', { reason: 'r' }, k);
    else await emit(c, 'prompt.noise', { n: k }, k);
    await onStep?.(i);
  }
}

describe.concurrent('cached plan fold equals full fold', () => {
  it.each([1, 2, 3, 4, 5, 6])('randomized sequence, seed %i, checked while advancing', async (seed) => {
    const c = await setup('sA');
    await randomPlan(c, seed, 120, async (i) => { if (i % 6 === 0) expect(cached(c, 1e6)).toEqual(full(c, 1e6)); });
    expect(cached(c, 1e6)).toEqual(full(c, 1e6));
    expect(fs.existsSync(file(c))).toBe(true);
  });

  it('no plan -> null, and cache does not invent one', async () => {
    const c = await setup('sA');
    await emit(c, 'prompt.noise', { n: 1 }, 1);
    expect(readPlan(c.projectRoot, c.missionId)).toBeNull();
    expect(readPlan(c.projectRoot, c.missionId)).toBeNull();
  });

  it('appends after the cache are picked up', async () => {
    const c = await setup('sA');
    await randomPlan(c, 11, 40);
    cached(c, 1e6);
    await emit(c, 'next.set', { action: 'after-cache' }, 9001);
    expect(readPlan(c.projectRoot, c.missionId).next.action).toBe('after-cache');
    expect(cached(c, 1e6)).toEqual(full(c, 1e6));
  });

  it('corrupt cache falls back to the full fold', async () => {
    const c = await setup('sA');
    await randomPlan(c, 12, 40);
    cached(c, 1e6);
    for (const junk of ['{not json', '[]', '{"v":1,"seq":"x"}', '{"v":1,"seq":3,"anchorId":"zz","state":{"milestones":1}}']) {
      fs.writeFileSync(file(c), junk);
      expect(cached(c, 1e6)).toEqual(full(c, 1e6));
    }
  });

  it('version mismatch is ignored', async () => {
    const c = await setup('sA');
    await randomPlan(c, 13, 40);
    cached(c, 1e6);
    const snap = JSON.parse(fs.readFileSync(file(c), 'utf8'));
    fs.writeFileSync(file(c), JSON.stringify({ ...snap, v: 999, state: { ...snap.state, objective: 'POISON' } }));
    expect(cached(c, 1e6)).toEqual(full(c, 1e6));
  });

  it('seq regression / wrong anchor rebuilds', async () => {
    const c = await setup('sA');
    await randomPlan(c, 14, 40);
    cached(c, 1e6);
    const snap = JSON.parse(fs.readFileSync(file(c), 'utf8'));
    fs.writeFileSync(file(c), JSON.stringify({ ...snap, seq: snap.seq + 1000, state: { ...snap.state, objective: 'POISON' } }));
    expect(cached(c, 1e6)).toEqual(full(c, 1e6));
    fs.writeFileSync(file(c), JSON.stringify({ ...snap, anchorId: 'other', state: { ...snap.state, objective: 'POISON' } }));
    expect(cached(c, 1e6)).toEqual(full(c, 1e6));
  });

  it('a segment missed by an unlocked read (seq gap after the anchor) is not trusted and is not cached', async () => {
    const c = await setup('sA');
    await randomPlan(c, 21, 30);
    cached(c, 1e6);
    const snap = JSON.parse(fs.readFileSync(file(c), 'utf8'));
    await emit(c, 'next.set', { action: 'in-missed-segment' }, 9101);
    await emit(c, 'next.set', { action: 'later' }, 9102);
    // Simulate the race: the event right after the anchor lives in a segment the reader never saw.
    const dir = path.dirname(file(c));
    const live = path.join(dir, 'events.jsonl');
    const lines = fs.readFileSync(live, 'utf8').split('\n').filter(Boolean);
    const kept = lines.filter((l) => JSON.parse(l).seq !== snap.seq + 1);
    fs.writeFileSync(live, `${kept.join('\n')}\n`);
    const r = readPlan(c.projectRoot, c.missionId, { now: 1e6 });
    expect(r.next.action).toBe('later');
    // the gap forced a cold rebuild: the cache now anchors at the newest event, never at a partial tail
    expect(JSON.parse(fs.readFileSync(file(c), 'utf8')).seq).toBe(Math.max(...kept.map((l) => JSON.parse(l).seq)));
    expect(cached(c, 1e6)).toEqual(full(c, 1e6));
  });
  it('a rotation between listing and reading leaves the cache unwritten', async () => {
    const c = await setup('sA');
    await randomPlan(c, 22, 20);
    cached(c, 1e6);
    const before = fs.readFileSync(file(c), 'utf8');
    await emit(c, 'next.set', { action: 'x' }, 9201);
    const dir = path.dirname(file(c));
    const realReaddir = fs.readdirSync;
    let calls = 0;
    // First segment listing (sigBefore) sees no rotated segment; afterwards one appears.
    fs.readdirSync = (d, ...rest) => {
      const out = realReaddir.call(fs, d, ...rest);
      if (d === dir && (calls += 1) > 1) return [...out, 'events.0001.jsonl'];
      return out;
    };
    const realStat = fs.statSync;
    fs.statSync = (f, ...rest) => (String(f).endsWith('events.0001.jsonl') && !fs.existsSync(f) ? { size: 1 } : realStat.call(fs, f, ...rest));
    try { expect(readPlan(c.projectRoot, c.missionId, { now: 1e6 }).next.action).toBe('x'); } finally { fs.readdirSync = realReaddir; fs.statSync = realStat; }
    expect(fs.readFileSync(file(c), 'utf8')).toBe(before);
  });
  it('now-dependent derivations are computed at read time, not cached', async () => {
    const c = await setup('sA');
    await emit(c, 'plan.set', { objective: 'o', milestones: [{ id: 'm1', title: 'm1', status: 'pending' }] }, 1);
    await emit(c, 'job.start', { jobId: 'j1', kind: 'build', deadlineAt: 1000 }, 2);
    const early = readPlan(c.projectRoot, c.missionId, { now: 500 });
    const late = readPlan(c.projectRoot, c.missionId, { now: 2000 });
    const early2 = readPlan(c.projectRoot, c.missionId, { now: 500 });
    expect(early.jobs[0].status).toBe('running');
    expect(late.jobs[0].status).toBe('timeout');
    expect(early2.jobs[0].status).toBe('running');
    expect(JSON.parse(fs.readFileSync(file(c), 'utf8')).state.jobs[0].status).toBe('running');
  });
});
