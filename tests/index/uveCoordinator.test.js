import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { acquireSlot, reclaimStale, cancelQueued, pickNext, ownerGone } from '../../template_project/.claude/ukit/index/uve-slots.mjs';

let dir; let env;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-coord-')); env = { UKIT_UVE_SLOTS_DIR: dir }; });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
const okMem = () => ({ availableMb: 100000, source: 'test', pressure: 'normal' });
const opts = (o = {}) => ({ env, cap: 1, pollMs: 5, installHandlers: false, memory: okMem, ...o });
const host = os.hostname();

describe('lease records and stale reclaim', () => {
  it('lease record carries the full field set', async () => {
    const a = await acquireSlot(opts({ project: '/p', projectId: 'pid-1', priority: 'release', memEstimateMb: 700, kind: 'mem', exclusiveResources: ['port:5432'] }));
    const info = JSON.parse(fs.readFileSync(a.file, 'utf8'));
    expect(info).toMatchObject({ pid: process.pid, host, projectId: 'pid-1', priority: 'release', memEstimateMb: 700, kind: 'mem', exclusiveResources: ['port:5432'] });
    expect(info.queuedAt).toBeTypeOf('number');
    expect(info.startedAt).toBeTruthy();
    a.release();
  });

  it('reclaims a live pid whose start time differs (pid reuse)', () => {
    const file = path.join(dir, 'slot-0.slot');
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid, procStart: 'OLD', host, token: 't' }));
    expect(reclaimStale(dir, host, () => 'NEW')).toBe(1);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('keeps a live pid with matching start time and one with unobservable start', () => {
    const file = path.join(dir, 'slot-0.slot');
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid, procStart: 'SAME', host, token: 't' }));
    expect(reclaimStale(dir, host, () => 'SAME')).toBe(0);
    expect(reclaimStale(dir, host, () => null)).toBe(0);
    expect(ownerGone({ pid: process.pid, host: 'other', procStart: 'x' }, { host, startOf: () => 'y' })).toBe(false);
  });

  it('abrupt kill (dead owner) leaves no permanent lock', async () => {
    fs.writeFileSync(path.join(dir, 'slot-0.slot'), JSON.stringify({ pid: 2 ** 22 + 12345, host, token: 'dead' }));
    const a = await acquireSlot(opts({ timeoutMs: 500 }));
    expect(a.ok).toBe(true);
    a.release();
  });
});

describe('fair admission', () => {
  const q = (ticket, priority, queuedAt) => ({ ticket, priority, queuedAt });
  it('FIFO within the same priority', () => {
    expect(pickNext([q('b', 'normal', 2), q('a', 'normal', 1)]).ticket).toBe('a');
  });
  it('release/urgent jump ahead; urgent beats release', () => {
    expect(pickNext([q('a', 'normal', 1), q('r', 'release', 5), q('u', 'urgent', 9)]).ticket).toBe('u');
  });
  it('aging: after maxBoosts consecutive boosts the oldest waiter wins', () => {
    const queue = [q('old', 'normal', 1), q('u', 'urgent', 9)];
    expect(pickNext(queue, { maxBoosts: 2, consecutiveBoosts: 1 }).ticket).toBe('u');
    expect(pickNext(queue, { maxBoosts: 2, consecutiveBoosts: 2 }).ticket).toBe('old');
  });

  it('starvation-free: a normal waiter is admitted within maxBoosts+1 grants despite a stream of urgent arrivals', () => {
    const maxBoosts = 3; let boosts = 0; let t = 0;
    const queue = [q('victim', 'normal', t++)];
    let grants = 0; let served = null;
    while (!served && grants < 50) {
      queue.push(q(`u${grants}`, 'urgent', t++)); // a fresh urgent arrives before every grant
      const next = pickNext(queue, { maxBoosts, consecutiveBoosts: boosts });
      const oldest = [...queue].sort((x, y) => x.queuedAt - y.queuedAt)[0];
      boosts = next.ticket !== oldest.ticket ? boosts + 1 : 0;
      queue.splice(queue.indexOf(next), 1);
      grants += 1;
      if (next.ticket === 'victim') served = grants;
    }
    expect(served).toBeLessThanOrEqual(maxBoosts + 1);
  });

  it('end-to-end with injected clock: waiters are admitted in priority/FIFO order', async () => {
    let clock = 1000;
    const now = () => clock;
    const sleep = async () => { clock += 10; await new Promise((r) => setImmediate(r)); };
    const holder = await acquireSlot(opts({ now, sleep }));
    const order = [];
    const spawn = (name, priority) => acquireSlot(opts({ now, sleep, priority, timeoutMs: 100000 })).then((h) => { order.push(name); h.release(); });
    const p1 = spawn('n1', 'normal'); clock += 1;
    const p2 = spawn('n2', 'normal'); clock += 1;
    const p3 = spawn('rel', 'release'); clock += 1;
    await new Promise((r) => setTimeout(r, 20));
    holder.release();
    await Promise.all([p1, p2, p3]);
    expect(order).toEqual(['rel', 'n1', 'n2']);
  });
});

describe('cancel, resources, memory refusal, metrics', () => {
  it('abort removes only the cancelled caller queue entry', async () => {
    const holder = await acquireSlot(opts());
    const other = acquireSlot(opts({ timeoutMs: 5000 }));
    const ac = new AbortController();
    const mine = acquireSlot(opts({ timeoutMs: 5000, signal: ac.signal }));
    await new Promise((r) => setTimeout(r, 30));
    expect(fs.readdirSync(path.join(dir, 'queue')).length).toBe(2);
    ac.abort();
    expect(await mine).toMatchObject({ ok: false, cancelled: true });
    expect(fs.readdirSync(path.join(dir, 'queue')).length).toBe(1);
    holder.release();
    const o = await other;
    expect(o.ok).toBe(true);
    o.release();
    expect(cancelQueued(dir, 'nope')).toBe(false);
  });

  it('exclusive resource lease blocks a second holder until release', async () => {
    const a = await acquireSlot(opts({ cap: 2, exclusiveResources: ['port:5432'] }));
    const b = await acquireSlot(opts({ cap: 2, exclusiveResources: ['port:5432'], timeoutMs: 40 }));
    expect(b).toMatchObject({ ok: false, busy: true });
    expect(b.contention.resource).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(dir, 'slot-1.slot'))).toBe(false); // failed grab rolled back
    a.release();
    expect(fs.readdirSync(dir).filter((n) => n.endsWith('.res'))).toEqual([]);
    const c = await acquireSlot(opts({ cap: 2, exclusiveResources: ['port:5432'] }));
    expect(c.ok).toBe(true);
    c.release();
  });

  it('refuses admission under memory pressure without touching other processes', async () => {
    const r = await acquireSlot(opts({ timeoutMs: 30, memory: () => ({ availableMb: 50, source: 'test', pressure: 'critical' }) }));
    expect(r).toMatchObject({ ok: false, busy: true });
    expect(r.reason).toMatch(/pressure/);
    expect(r.contention.memory).toBeGreaterThan(0);
    expect(fs.readdirSync(path.join(dir, 'queue'))).toEqual([]);
  });

  it('metrics report queuedMs, execMs and contention, appended to metrics.jsonl', async () => {
    let clock = 5000;
    const a = await acquireSlot(opts({ now: () => clock }));
    clock += 250;
    a.release();
    expect(a.metrics()).toMatchObject({ queuedMs: 0, execMs: 250 });
    expect(a.metrics().contentionEvents.total).toBe(0);
    const line = JSON.parse(fs.readFileSync(path.join(dir, 'metrics.jsonl'), 'utf8').trim());
    expect(line.execMs).toBe(250);
  });
});
