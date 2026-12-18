import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { acquireSlot, releaseSlot, reclaimStale, maxSlots, slotsDir } from '../../template_project/.claude/ukit/index/uve-slots.mjs';

let dir; let env;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-slots-')); env = { UKIT_UVE_SLOTS_DIR: dir }; });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
const opts = (o = {}) => ({ env, cap: 1, pollMs: 10, installHandlers: false, ...o });

function deadPid() { const r = spawnSync(process.execPath, ['-e', '']); return r.pid; }

describe('uve-slots', () => {
  it('honours slots dir override and max slots env', () => {
    expect(slotsDir(env)).toBe(dir);
    expect(maxSlots({ env: { UKIT_UVE_MAX_SLOTS: '3' } })).toBe(3);
    expect(maxSlots({ env: {}, cpus: 2, freeMb: 99999 })).toBe(1);
    expect(maxSlots({ env: {}, cpus: 16, freeMb: 99999 })).toBe(4);
    expect(maxSlots({ env: {}, cpus: 16, freeMb: 100 })).toBe(1);
  });

  it('max slots memory term uses the admission memory reader (vm_stat/cgroup), not os.freemem', () => {
    // macOS os.freemem excludes inactive pages; an idle 24 GB machine reported ~950 MB and collapsed the cap to 1.
    expect(maxSlots({ env: {}, cpus: 10, memory: () => ({ availableMb: 9232, source: 'vm_stat', pressure: 'normal' }) })).toBe(2);
    expect(maxSlots({ env: {}, cpus: 16, memory: () => ({ availableMb: 3000, source: 'cgroup-v2', pressure: 'normal' }) })).toBe(1);
    expect(maxSlots({ env: {}, cpus: 10, freeMb: 950, memory: () => ({ availableMb: 9232 }) })).toBe(1); // explicit freeMb wins
    let probed = false;
    expect(maxSlots({ env: { UKIT_UVE_MAX_SLOTS: '3' }, memory: () => { probed = true; return { availableMb: 1 }; } })).toBe(3);
    expect(probed).toBe(false); // env override never probes memory
    expect(maxSlots({ env: {}, cpus: 10, memory: () => { throw new Error('no vm_stat'); } })).toBeGreaterThanOrEqual(1);
  });

  it('memory term never starves the only job (small container), but throttles a second one', async () => {
    // 2.5 GB cgroup: available ~1.8 GB < default 2048 MB estimate + 512 MB reserve. Observed: every coordinated run waited to timeout.
    const memory = () => ({ availableMb: 1800, source: 'cgroup-v2', pressure: 'normal' });
    const a = await acquireSlot(opts({ cap: 2, memory, timeoutMs: 300 }));
    expect(a.ok).toBe(true);
    const b = await acquireSlot(opts({ cap: 2, memory, timeoutMs: 150 }));
    expect(b).toMatchObject({ ok: false, busy: true });
    expect(b.reason).toMatch(/available 1800 MB < needed/);
    a.release();
    const crit = await acquireSlot(opts({ memory: () => ({ availableMb: 99999, source: 'vm_stat', pressure: 'critical' }), timeoutMs: 100 }));
    expect(crit).toMatchObject({ ok: false, busy: true });
    expect(crit.reason).toMatch(/critical/);
  });

  it('writes pid/startedAt/project/host/token', async () => {
    const a = await acquireSlot(opts({ project: 'p1' }));
    const info = JSON.parse(fs.readFileSync(a.file, 'utf8'));
    expect(info).toMatchObject({ pid: process.pid, project: 'p1', host: os.hostname(), token: a.token });
    expect(info.startedAt).toBeTruthy();
    expect(a.release()).toBe(true);
    expect(fs.existsSync(a.file)).toBe(false);
  });

  it('second acquirer waits with cap 1 then succeeds after release', async () => {
    const a = await acquireSlot(opts());
    let got = false;
    const bP = acquireSlot(opts({ timeoutMs: 5000 })).then((b) => { got = true; return b; });
    await new Promise((r) => setTimeout(r, 80));
    expect(got).toBe(false);
    a.release();
    const b = await bP;
    expect(b.ok).toBe(true);
    b.release();
  });

  it('reclaims a stale slot whose pid is dead on same host', async () => {
    const file = path.join(dir, 'slot-0.slot');
    fs.writeFileSync(file, JSON.stringify({ pid: deadPid(), host: os.hostname(), token: 'x', project: 'old' }));
    const a = await acquireSlot(opts({ timeoutMs: 500 }));
    expect(a.ok).toBe(true);
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).token).toBe(a.token);
    a.release();
  });

  it('never removes a live foreign pid slot', async () => {
    const file = path.join(dir, 'slot-0.slot');
    fs.writeFileSync(file, JSON.stringify({ pid: process.ppid, host: os.hostname(), token: 'live' }));
    expect(reclaimStale(dir)).toBe(0);
    const r = await acquireSlot(opts({ timeoutMs: 60 }));
    expect(r.ok).toBe(false);
    expect(fs.existsSync(file)).toBe(true);
  });

  it('does not reclaim dead pid from a different host', () => {
    const file = path.join(dir, 'slot-0.slot');
    fs.writeFileSync(file, JSON.stringify({ pid: deadPid(), host: 'other-host', token: 'x' }));
    expect(reclaimStale(dir)).toBe(0);
    expect(fs.existsSync(file)).toBe(true);
  });

  it('release with wrong token is a no-op', async () => {
    const a = await acquireSlot(opts());
    expect(releaseSlot(a.file, 'wrong')).toBe(false);
    expect(fs.existsSync(a.file)).toBe(true);
    a.release();
  });

  it('timeout returns busy result', async () => {
    const a = await acquireSlot(opts());
    const r = await acquireSlot(opts({ timeoutMs: 50 }));
    expect(r).toMatchObject({ ok: false, busy: true, cap: 1 });
    expect(r.detail).toMatch(/busy/);
    a.release();
  });

  it('cap 2 allows two concurrent holders', async () => {
    const a = await acquireSlot(opts({ cap: 2 }));
    const b = await acquireSlot(opts({ cap: 2 }));
    expect(b.ok).toBe(true);
    expect(b.file).not.toBe(a.file);
    a.release(); b.release();
  });
});
