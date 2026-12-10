// @test-size medium
// UVE machine coordinator under REAL processes on the host OS (runs in CI "Native gates" on Windows, macOS and Linux).
// Child node processes hold slots/leases; the parent queues, cancels, reclaims after a hard kill and reads real memory.
// No injected process readers: pid liveness and start times come from the real OS (win32: dead-pid reclaim only).
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { acquireSlot, readMemory, maxSlots, procStartTime, ownerGone } from '../../../template_project/.claude/ukit/index/uve-slots.mjs';
import { acquireLease, liveLeases } from '../../../template_project/.claude/ukit/index/uve-resources.mjs';

const SLOTS_URL = pathToFileURL(path.resolve('template_project/.claude/ukit/index/uve-slots.mjs')).href;
const RES_URL = pathToFileURL(path.resolve('template_project/.claude/ukit/index/uve-resources.mjs')).href;
const tmps = []; const kids = [];
afterEach(() => {
  while (kids.length) { const k = kids.pop(); if (k.exitCode === null && k.signalCode === null) k.kill('SIGKILL'); }
  while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true });
});
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w59-coord-'))); tmps.push(d); return d; };
const okMem = () => ({ availableMb: 100000, source: 'test', pressure: 'normal' });
const host = os.hostname();

// Child: acquire one slot (memory stubbed so the host's free RAM cannot block), print the lease, then hold it until killed.
const SLOT_CHILD = `import(${JSON.stringify(SLOTS_URL)}).then(async (m) => {
  const o = JSON.parse(process.argv[1]);
  const h = await m.acquireSlot({ ...o, pollMs: 5, timeoutMs: 20000, installHandlers: false, memory: () => ({ availableMb: 100000, source: 'test', pressure: 'normal' }) });
  process.stdout.write(JSON.stringify({ ok: h.ok, file: h.file, pid: process.pid }) + '\\n');
  const keep = setInterval(() => {}, 1000); process.on('SIGTERM', () => { clearInterval(keep); process.exit(0); });
});`;
const LEASE_CHILD = `import(${JSON.stringify(RES_URL)}).then((m) => {
  const o = JSON.parse(process.argv[1]);
  const l = m.acquireLease({ requested: o.requested, env: { UKIT_UVE_LEASES_DIR: o.dir, UKIT_UVE_RESOURCE_SLOTS: '4' }, profile: { budget: 4, logicalCores: 64, availableMemMb: 1e6 }, loadavg: () => [0], installHandlers: false });
  process.stdout.write(JSON.stringify({ slots: l.slots, file: l.file, pid: process.pid }) + '\\n');
  const keep = setInterval(() => {}, 1000); process.on('SIGTERM', () => { clearInterval(keep); process.exit(0); });
});`;
const holder = (script, arg) => new Promise((res, rej) => {
  const c = spawn(process.execPath, ['-e', script, JSON.stringify(arg)], { stdio: ['ignore', 'pipe', 'inherit'] }); kids.push(c);
  let out = ''; c.stdout.on('data', (d) => { out += d; const i = out.indexOf('\n'); if (i >= 0) res({ child: c, info: JSON.parse(out.slice(0, i)) }); });
  c.on('error', rej); c.on('exit', (code) => rej(new Error(`holder exited early ${code}`)));
});
const killHard = (c) => new Promise((res) => { c.removeAllListeners('exit'); c.once('exit', () => res()); c.kill('SIGKILL'); });
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

describe('UVE coordinator with real processes on the host OS', () => {
  // UVE #681
  it('UVE #681 a slot held by another real process blocks a second run at cap 1', async () => {
    const dir = mk(); const env = { UKIT_UVE_SLOTS_DIR: dir };
    const { child, info } = await holder(SLOT_CHILD, { env, cap: 1, project: '/other' });
    expect(info.ok).toBe(true);
    const r = await acquireSlot({ env, cap: 1, pollMs: 10, timeoutMs: 250, installHandlers: false, memory: okMem, project: '/me' });
    expect(r.ok).toBe(false); expect(r.busy).toBe(true);
    expect(r.holders.map((h) => h.pid)).toEqual([child.pid]);
  });

  // UVE #685
  it('UVE #685 a run queued behind another process is admitted once that process releases', async () => {
    const dir = mk(); const env = { UKIT_UVE_SLOTS_DIR: dir };
    const { child, info } = await holder(SLOT_CHILD, { env, cap: 1 });
    const waiting = acquireSlot({ env, cap: 1, pollMs: 10, timeoutMs: 10_000, installHandlers: false, memory: okMem });
    await new Promise((r) => setTimeout(r, 150));
    expect(fs.readdirSync(path.join(dir, 'queue')).length).toBe(1); // we are queued, not running
    fs.unlinkSync(info.file); // holder's own release path is unlink of its slot record
    const got = await waiting;
    expect(got.ok).toBe(true); expect(alive(child.pid)).toBe(true);
    got.release();
  });

  // UVE #707
  it('UVE #707 a hard-killed slot holder leaves no permanent lock', async () => {
    const dir = mk(); const env = { UKIT_UVE_SLOTS_DIR: dir };
    const { child, info } = await holder(SLOT_CHILD, { env, cap: 1 });
    const rec = JSON.parse(fs.readFileSync(info.file, 'utf8'));
    expect(rec.pid).toBe(child.pid);
    // Start-time token: observable on darwin/linux, unobservable on win32 (then only dead-pid reclaim applies).
    if (process.platform === 'win32') expect(rec.procStart).toBeNull(); else expect(rec.procStart).toBe(procStartTime(child.pid));
    expect(ownerGone(rec)).toBe(false);
    await killHard(child);
    expect(ownerGone(rec)).toBe(true);
    const t0 = Date.now();
    const got = await acquireSlot({ env, cap: 1, pollMs: 10, timeoutMs: 5000, installHandlers: false, memory: okMem });
    expect(got.ok).toBe(true); expect(Date.now() - t0).toBeLessThan(2000);
    got.release();
  });

  // UVE #694
  it('UVE #694 waiting and timing out never kills the live holder or removes its lease', async () => {
    const dir = mk(); const env = { UKIT_UVE_SLOTS_DIR: dir };
    const { child, info } = await holder(SLOT_CHILD, { env, cap: 1 });
    const r = await acquireSlot({ env, cap: 1, pollMs: 10, timeoutMs: 200, installHandlers: false, memory: okMem });
    expect(r.ok).toBe(false);
    expect(alive(child.pid)).toBe(true); expect(child.exitCode).toBeNull();
    expect(JSON.parse(fs.readFileSync(info.file, 'utf8')).pid).toBe(child.pid);
  });

  // UVE #705
  it('UVE #705 an exclusive resource held by another process blocks only that resource', async () => {
    const dir = mk(); const env = { UKIT_UVE_SLOTS_DIR: dir };
    await holder(SLOT_CHILD, { env, cap: 3, exclusiveResources: ['port:5432'] });
    const busy = await acquireSlot({ env, cap: 3, pollMs: 10, timeoutMs: 200, installHandlers: false, memory: okMem, exclusiveResources: ['port:5432'] });
    expect(busy.ok).toBe(false); expect(busy.reason).toBe('exclusive resource busy: port:5432');
    const other = await acquireSlot({ env, cap: 3, pollMs: 10, timeoutMs: 2000, installHandlers: false, memory: okMem, exclusiveResources: ['port:6379'] });
    expect(other.ok).toBe(true);
    other.release();
    expect(fs.readdirSync(dir).filter((n) => n.endsWith('.res'))).toHaveLength(1); // the holder's resource survives
  });

  // UVE #706
  it('UVE #706 cancelling queued work removes only our ticket and leaves the running holder alone', async () => {
    const dir = mk(); const env = { UKIT_UVE_SLOTS_DIR: dir };
    const { child, info } = await holder(SLOT_CHILD, { env, cap: 1 });
    const ac = new AbortController();
    const p = acquireSlot({ env, cap: 1, pollMs: 10, timeoutMs: 10_000, installHandlers: false, memory: okMem, signal: ac.signal });
    await new Promise((r) => setTimeout(r, 80)); ac.abort();
    const r = await p;
    expect(r).toMatchObject({ ok: false, cancelled: true });
    expect(fs.readdirSync(path.join(dir, 'queue'))).toEqual([]);
    expect(fs.existsSync(info.file)).toBe(true); expect(alive(child.pid)).toBe(true);
  });

  // UVE #708
  it('UVE #708 a contended run writes structured metrics with queued and execution time', async () => {
    const dir = mk(); const env = { UKIT_UVE_SLOTS_DIR: dir };
    const { info } = await holder(SLOT_CHILD, { env, cap: 1 });
    const p = acquireSlot({ env, cap: 1, pollMs: 10, timeoutMs: 10_000, installHandlers: false, memory: okMem, projectId: 'w59', kind: 'io' });
    await new Promise((r) => setTimeout(r, 120)); fs.unlinkSync(info.file);
    const got = await p; got.release();
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'metrics.jsonl'), 'utf8').trim().split('\n').pop());
    expect(m).toMatchObject({ projectId: 'w59', kind: 'io' });
    expect(m.queuedMs).toBeGreaterThanOrEqual(100); expect(m.execMs).toBeGreaterThanOrEqual(0);
    expect(m.contentionEvents.slots).toBeGreaterThanOrEqual(1); expect(m.contentionEvents.total).toBeGreaterThanOrEqual(m.contentionEvents.slots);
  });

  // UVE #689
  it('UVE #689 available memory is read live from the host OS and sizes the slot cap', () => {
    const mem = readMemory();
    const expected = { darwin: ['vm_stat', 'os.freemem'], linux: ['cgroup-v2', 'cgroup-v1', 'os.freemem'] }[process.platform] ?? ['os.freemem'];
    expect(expected).toContain(mem.source);
    expect(mem.availableMb).toBeGreaterThan(0);
    expect(mem.availableMb).toBeLessThanOrEqual(Math.ceil(os.totalmem() / 1048576));
    expect(['normal', 'warn', 'critical']).toContain(mem.pressure);
    const huge = maxSlots({ env: {}, cpus: 64, memory: () => ({ availableMb: 4096 }) });
    expect(huge).toBe(2); // 4096 MB / 2048 per slot, not the 16 the cores allow
  });

  // UVE #692
  it('UVE #692 on macOS memory and pressure come from vm_stat and kern.memorystatus_level', () => {
    const mem = readMemory();
    if (process.platform === 'darwin') {
      expect(mem.source).toBe('vm_stat');
      expect(mem.availableMb).toBeGreaterThanOrEqual(Math.floor(os.freemem() / 1048576) - 256); // counts inactive/purgeable pages too (256 MB drift between reads)
    } else {
      expect(mem.source).not.toBe('vm_stat');
    }
  });

  // UVE #685
  it('UVE #685 a worker lease held by another process limits this run to its fair share', async () => {
    const dir = mk();
    const { info } = await holder(LEASE_CHILD, { dir, requested: 3 });
    expect(info.slots).toBe(3);
    const mine = acquireLease({ requested: 4, env: { UKIT_UVE_LEASES_DIR: dir, UKIT_UVE_RESOURCE_SLOTS: '4' }, profile: { budget: 4, logicalCores: 64, availableMemMb: 1e6 }, loadavg: () => [0], installHandlers: false });
    try {
      expect(mine.holders).toBe(1); expect(mine.held).toBe(3); expect(mine.slots).toBe(1);
    } finally { mine.release(); }
  });

  // UVE #707
  it('UVE #707 a hard-killed worker lease holder is reclaimed and its slots return', async () => {
    const dir = mk();
    const { child, info } = await holder(LEASE_CHILD, { dir, requested: 4 });
    expect(liveLeases(dir, { host }).map((l) => l.pid)).toEqual([child.pid]);
    await killHard(child);
    expect(liveLeases(dir, { host })).toEqual([]);
    expect(fs.existsSync(info.file)).toBe(false);
    const mine = acquireLease({ requested: 4, env: { UKIT_UVE_LEASES_DIR: dir, UKIT_UVE_RESOURCE_SLOTS: '4' }, profile: { budget: 4, logicalCores: 64, availableMemMb: 1e6 }, loadavg: () => [0], installHandlers: false });
    try { expect(mine.slots).toBe(4); expect(mine.holders).toBe(0); } finally { mine.release(); }
  });
});
