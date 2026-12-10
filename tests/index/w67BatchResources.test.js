// @test-size small
import { describe, it, expect } from 'vitest';
import { decideSlots, tmpFreeDiskMb, machineProfile, acquireLease } from '../../template_project/.claude/ukit/index/uve-resources.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

describe('worker slots follow CPU, RAM, disk and contention (V5-15)', () => {
  // V5-15 #126
  it('CPU: the request is capped by the CPU budget', () => {
    expect(decideSlots({ requested: 16, budget: 4 }).slots).toBe(4);
  });
  // V5-15 #126
  it('RAM: low available memory lowers the slots', () => {
    expect(decideSlots({ requested: 8, budget: 8, availableMemMb: 1024, perWorkerMb: 512 })).toMatchObject({ slots: 2 });
  });
  // V5-15 #126
  it('disk: low free scratch space lowers the slots and names disk as the reason', () => {
    const d = decideSlots({ requested: 8, budget: 8, availableDiskMb: 600, perWorkerDiskMb: 256 });
    expect(d.slots).toBe(2);
    expect(d.reason).toMatch(/^disk 600 MB/);
    expect(decideSlots({ requested: 8, budget: 8, availableDiskMb: 10 }).slots).toBe(1);
    expect(decideSlots({ requested: 8, budget: 8 }).slots).toBe(8);
  });
  // V5-15 #126
  it('contention: other lease holders and a loaded host reduce slots', () => {
    expect(decideSlots({ requested: 8, budget: 8, held: 4, holders: 1 }).slots).toBe(4);
    expect(decideSlots({ requested: 8, budget: 8, load1: 40, logicalCores: 8 })).toMatchObject({ slots: 1 });
  });
  // V5-15 #126
  it('free disk is read from the temp volume and unreadable disk means no limit', () => {
    expect(tmpFreeDiskMb('/x', () => ({ bavail: 1024, bsize: 1048576 }))).toBe(1024);
    expect(tmpFreeDiskMb('/x', () => { throw new Error('no'); })).toBeNull();
    expect(Number.isFinite(tmpFreeDiskMb())).toBe(true);
  });
  // V5-15 #126
  it('a machine profile carries live disk and the lease honours it', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'w67-res-'));
    try {
      const env = { HOME: home };
      const profile = machineProfile({ env, platform: 'win32', cache: false, host: 'h', cpus: [{ model: 'm' }], availableParallelism: 8, totalmem: 64 * 1024 ** 3, freemem: 32 * 1024 ** 3, freeDiskMb: 300 });
      expect(profile.availableDiskMb).toBe(300);
      const l = acquireLease({ env, requested: 8, profile: { ...profile, budget: 8, logicalCores: 8 }, loadavg: () => [0, 0, 0], installHandlers: false });
      expect(l.slots).toBe(1);
      expect(l.reason).toMatch(/disk 300 MB/);
      l.release();
    } finally { fs.rmSync(home, { recursive: true, force: true }); }
  });
});
