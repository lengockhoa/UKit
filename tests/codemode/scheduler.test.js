// Code Mode scheduler: cross-process slots (two simulated owners), stale reclaim, deadline/cancel, child sweeping. ~18 cases.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as S from '../../template_project/.claude/ukit/codemode/scheduler.mjs';

let root; let slotDir; const held = [];
const DEAD = { pid: 2_147_483_000, start: null }; // no such process
const acquire = (o = {}) => S.acquireSlot({ projectRoot: root, executionId: 'e', slotDir, limit: 2, owner: { pid: process.pid, start: null }, ...o });
const take = async (o) => { const s = await acquire(o); held.push(s); return s; };
const slotFiles = () => fs.readdirSync(slotDir).filter((n) => /^slot-\d+\.json$/.test(n));
beforeEach(() => { root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cm-sch-'))); slotDir = path.join(root, 'slots'); fs.mkdirSync(slotDir); });
afterEach(() => { for (const s of held.splice(0)) s.release(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

describe('slots', () => {
  it('honours the limit across two simulated owners', async () => {
    const a = await take({ owner: { pid: process.pid, start: null }, executionId: 'a' });
    const b = await take({ owner: { pid: process.ppid, start: null }, executionId: 'b' });
    expect(new Set([a.slot, b.slot]).size).toBe(2);
    expect(slotFiles()).toHaveLength(2);
    await expect(acquire({ deadlineAt: Date.now() + 120, executionId: 'c' })).rejects.toMatchObject({ code: 'timeout' });
    expect(slotFiles()).toHaveLength(2);
  });
  it('never exceeds the limit under a burst of waiters', async () => {
    const results = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => acquire({ limit: 3, executionId: `w${i}`, deadlineAt: Date.now() + 150 })));
    const won = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
    held.push(...won);
    expect(won).toHaveLength(3); expect(slotFiles()).toHaveLength(3);
    expect(results.filter((r) => r.status === 'rejected').every((r) => r.reason.code === 'timeout')).toBe(true);
  });
  it('a waiter proceeds as soon as a slot is released (no polling delay beyond the backoff)', async () => {
    const a = await take({ limit: 1 });
    const waiting = acquire({ limit: 1, executionId: 'next', deadlineAt: Date.now() + 5000 });
    setTimeout(() => a.release(), 50);
    const b = await waiting; held.push(b);
    expect(slotFiles()).toHaveLength(1);
  });
  it('is FIFO within a process: a waiter is never starved by later arrivals on a 1-slot host', async () => {
    const order = [];
    const first = await take({ limit: 1, executionId: 'first' });
    const waiters = ['a', 'b', 'c', 'd'].map((id) => acquire({ limit: 1, executionId: id, deadlineAt: Date.now() + 5000 }).then(async (s) => { order.push(id); await new Promise((r) => setTimeout(r, 15)); s.release(); }));
    await new Promise((r) => setTimeout(r, 40)); // all four are queued behind `first`
    first.release();
    // late arrivals keep churning the slot while the queued four drain
    const late = Array.from({ length: 6 }, (_, i) => acquire({ limit: 1, executionId: `late${i}`, deadlineAt: Date.now() + 5000 }).then(async (s) => { order.push(`late${i}`); await new Promise((r) => setTimeout(r, 15)); s.release(); }));
    await Promise.all([...waiters, ...late]);
    expect(order.slice(0, 4)).toEqual(['a', 'b', 'c', 'd']);
    expect(slotFiles()).toHaveLength(0);
  });
  it('macOS never creates an fs.watch (libuv FSEvents leaks CF objects per watcher); a contended waiter still gets the slot', async () => {
    const watch = vi.spyOn(fs, 'watch');
    try {
      const first = await take({ limit: 1, executionId: 'first' });
      const waiter = acquire({ limit: 1, executionId: 'w', deadlineAt: Date.now() + 5000 });
      await new Promise((r) => setTimeout(r, 120));
      first.release();
      held.push(await waiter);
      expect(S.WATCH_DIR).toBe(process.platform !== 'darwin');
      if (process.platform === 'darwin') expect(watch).not.toHaveBeenCalled();
    } finally { watch.mockRestore(); }
  });
  it('release is idempotent and only removes its own slot', async () => {
    const a = await take({ limit: 1 }); a.release(); a.release();
    expect(slotFiles()).toHaveLength(0);
    const b = await take({ limit: 1 }); a.release();
    expect(slotFiles()).toHaveLength(1); b.release();
  });
  it('a dead owner\'s slot is reclaimed', async () => {
    fs.writeFileSync(path.join(slotDir, 'slot-0.json'), JSON.stringify({ owner: DEAD, token: 'x' }));
    const s = await take({ limit: 1, deadlineAt: Date.now() + 1000 });
    expect(s.slot).toBe(0);
    expect(JSON.parse(fs.readFileSync(path.join(slotDir, 'slot-0.json'), 'utf8')).owner.pid).toBe(process.pid);
  });
  it('a live owner\'s slot is never reclaimed', async () => {
    fs.writeFileSync(path.join(slotDir, 'slot-0.json'), JSON.stringify({ owner: { pid: process.pid, start: null }, token: 'x' }));
    await expect(acquire({ limit: 1, deadlineAt: Date.now() + 120 })).rejects.toMatchObject({ code: 'timeout' });
    expect(JSON.parse(fs.readFileSync(path.join(slotDir, 'slot-0.json'), 'utf8')).token).toBe('x');
  });
  it('a reused pid (start time mismatch) is treated as a dead owner', async () => {
    fs.writeFileSync(path.join(slotDir, 'slot-0.json'), JSON.stringify({ owner: { pid: process.pid, start: 'Thu Jan  1 00:00:00 1970' }, token: 'x' }));
    const probe = () => ({ exists: true, start: 'Fri Jan  2 00:00:00 2099' });
    const s = await take({ limit: 1, probe, deadlineAt: Date.now() + 1000 });
    expect(s.slot).toBe(0);
  });
  it('an unverifiable owner (probe cannot tell) is left alone', async () => {
    fs.writeFileSync(path.join(slotDir, 'slot-0.json'), JSON.stringify({ owner: { pid: process.pid, start: 'Thu Jan  1 00:00:00 1970' }, token: 'x' }));
    const probe = () => ({ exists: null, start: null });
    await expect(acquire({ limit: 1, probe, deadlineAt: Date.now() + 120 })).rejects.toMatchObject({ code: 'timeout' });
  });
  it('a freshly created empty slot file (mid-write) is not reclaimed', async () => {
    fs.writeFileSync(path.join(slotDir, 'slot-0.json'), '');
    await expect(acquire({ limit: 1, deadlineAt: Date.now() + 120 })).rejects.toMatchObject({ code: 'timeout' });
  });
  it('a long-dead empty slot file is reclaimed', async () => {
    const f = path.join(slotDir, 'slot-0.json'); fs.writeFileSync(f, '');
    const old = new Date(Date.now() - 60_000); fs.utimesSync(f, old, old);
    expect((await take({ limit: 1, deadlineAt: Date.now() + 1000 })).slot).toBe(0);
  });
  it('rejects with timeout at the deadline and with cancelled on abort, without leaking a slot', async () => {
    await take({ limit: 1 });
    await expect(acquire({ limit: 1, deadlineAt: Date.now() - 1 })).rejects.toMatchObject({ code: 'timeout', category: 'timeout' });
    const ac = new AbortController(); const p = acquire({ limit: 1, signal: ac.signal, deadlineAt: Date.now() + 5000 });
    setTimeout(() => ac.abort(), 30);
    await expect(p).rejects.toMatchObject({ code: 'cancelled' });
    expect(slotFiles()).toHaveLength(1);
  });
  it('an already-aborted signal rejects immediately', async () => {
    const ac = new AbortController(); ac.abort();
    await expect(acquire({ signal: ac.signal })).rejects.toMatchObject({ code: 'cancelled' });
  });
});

describe('adaptive limit', () => {
  it('is min(maxConcurrent, cpus/2, memory) and never below 1', () => {
    const G = 1024 ** 3;
    expect(S.adaptiveLimit({ maxConcurrent: 4, cpus: 16, freemem: 64 * G, loadavg: 0 })).toBe(4);
    expect(S.adaptiveLimit({ maxConcurrent: 4, cpus: 4, freemem: 64 * G, loadavg: 0 })).toBe(2);
    expect(S.adaptiveLimit({ maxConcurrent: 4, cpus: 16, freemem: G, loadavg: 0 })).toBe(4);
    expect(S.adaptiveLimit({ maxConcurrent: 16, cpus: 64, freemem: G, loadavg: 0 })).toBe(4);
    expect(S.adaptiveLimit({ maxConcurrent: 4, cpus: 1, freemem: 1, loadavg: 0 })).toBe(1);
  });
});

describe('child registry and orphan sweep', () => {
  const reg = (pid, extra = {}) => S.registerChild({ projectRoot: root, executionId: 'cx-1', pid, identity: (p) => ({ pid: p, start: 'S1', status: 'verified' }), parent: { pid: DEAD.pid, start: null }, ...extra });
  const exited = (c) => (c.exitCode !== null || c.signalCode ? Promise.resolve() : new Promise((res) => c.once('exit', res)));
  const spawnIdle = () => spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { stdio: 'ignore' });

  it('kills a live child whose server is dead and whose identity matches, and only that one', async () => {
    const c = spawnIdle(); const other = spawnIdle();
    try {
      reg(c.pid); // `other` is never registered
      const probe = () => ({ exists: true, start: 'S1' });
      const r = await S.sweepOrphans({ projectRoot: root, probe });
      expect(r.killed).toBe(1);
      await exited(c);
      // Windows has no signals: a killed process reports an exit code (often 1) and signalCode null.
      if (process.platform === 'win32') expect(c.exitCode !== null || c.signalCode !== null).toBe(true); else expect(c.signalCode).toBe('SIGKILL');
      expect(other.exitCode).toBeNull(); expect(other.signalCode).toBeNull();
    } finally { c.kill('SIGKILL'); other.kill('SIGKILL'); }
  });
  it('leaves children alone while their server is alive', async () => {
    const c = spawnIdle();
    try {
      reg(c.pid, { parent: { pid: process.pid, start: null } });
      const r = await S.sweepOrphans({ projectRoot: root, probe: () => ({ exists: true, start: 'S1' }) });
      expect(r).toMatchObject({ killed: 0, skipped: 1 });
      expect(c.exitCode).toBeNull();
    } finally { c.kill('SIGKILL'); }
  });
  it('does not kill a pid whose start identity no longer matches (reuse) and drops the record', async () => {
    const c = spawnIdle();
    try {
      reg(c.pid);
      const r = await S.sweepOrphans({ projectRoot: root, probe: () => ({ exists: true, start: 'OTHER' }) });
      expect(r).toMatchObject({ killed: 0, gone: 1 });
      expect(c.exitCode).toBeNull();
      expect(fs.readdirSync(path.join(root, '.ukit/storage/codemode/children'))).toHaveLength(0);
    } finally { c.kill('SIGKILL'); }
  });
  it('without a verified start it requires the command marker', async () => {
    const c = spawnIdle();
    try {
      reg(c.pid, { identity: () => ({ start: null }), match: 'ukit-native' });
      const r = await S.sweepOrphans({ projectRoot: root, command: () => 'node something-else' });
      expect(r).toMatchObject({ killed: 0, gone: 1 }); expect(c.exitCode).toBeNull();
    } finally { c.kill('SIGKILL'); }
  });
  it('removes records of children that are already gone; unregister drops a record', async () => {
    reg(DEAD.pid); reg(DEAD.pid - 1);
    expect(S.unregisterChild({ projectRoot: root, executionId: 'cx-1', pid: DEAD.pid - 1 })).toBe(true);
    const r = await S.sweepOrphans({ projectRoot: root, probe: () => ({ exists: false, start: null }) });
    expect(r).toMatchObject({ killed: 0, gone: 1 });
  });
  it('rejects a non-positive pid and survives an absent registry', async () => {
    expect(reg(0)).toBe(false); expect(reg(-4)).toBe(false);
    expect(await S.sweepOrphans({ projectRoot: path.join(root, 'nothing') })).toMatchObject({ scanned: 0, killed: 0 });
  });
});
