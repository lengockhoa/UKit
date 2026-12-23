// UVE rows about disk and I/O pressure as an input of the worker count.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ioStalledPct, decideSlots, machineProfile, acquireLease, IO_STALLED_LIMIT_PCT } from '../../../template_project/.claude/ukit/index/uve-resources.mjs';

const text = (some, full = '0.00') => `some avg10=${some} avg60=1.00 avg300=2.00 total=99\nfull avg10=${full} avg60=0.00 avg300=0.00 total=1\n`;

describe('disk and I/O pressure', () => {
  it('UVE:267 the pressure is read where the system reports it and unknown elsewhere', () => {
    const asked = [];
    const readFile = (f) => { asked.push(f); return text('61.25', '7.00'); };
    expect(ioStalledPct({ platform: 'linux', readFile })).toBe(61.25);
    expect(asked).toEqual(['/proc/pressure/io']);
    expect(ioStalledPct({ platform: 'darwin', readFile })).toBeNull();
    expect(ioStalledPct({ platform: 'linux', readFile: () => { throw new Error('ENOENT'); } })).toBeNull();
    expect(ioStalledPct({ platform: 'linux', readFile: () => 'garbage' })).toBeNull();
  });

  it('UVE:267 a stalled disk halves the workers of a run and says so, a calm or unknown one does not', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'l1-io-'));
    try {
      const env = { HOME: home };
      const lease = (io) => {
        const profile = machineProfile({
          env, platform: 'linux', cache: false, host: 'h', cpus: Array(8).fill({ model: 'm' }), availableParallelism: 8, totalmem: 64 * 1024 ** 3, freemem: 32 * 1024 ** 3, freeDiskMb: 1e6,
          readFile: (f) => { if (f === '/proc/pressure/io' && io) return io; throw new Error('ENOENT'); },
        });
        const l = acquireLease({ env, requested: 8, profile: { ...profile, availableMemMb: 32768, budget: 8, logicalCores: 8 }, loadavg: () => [0, 0, 0], installHandlers: false });
        l.release();
        return [l.slots, l.reason];
      };
      expect(lease(text('80.00'))).toEqual([4, 'I/O stalled 80 % of the last 10 s']);
      expect(lease(text('5.00', '80.00'))).toEqual([8, 'alone']);
      expect(lease(null)).toEqual([8, 'alone']);
    } finally { fs.rmSync(home, { recursive: true, force: true }); }
  });

  it('UVE:267 a stalled disk never takes the last worker nor the promised minimum', () => {
    const ioStalled = IO_STALLED_LIMIT_PCT;
    expect(decideSlots({ requested: 1, budget: 8, ioStalled }).slots).toBe(1);
    expect(decideSlots({ requested: 8, budget: 8, min: 6, ioStalled }).slots).toBe(6);
  });

  it.runIf(fs.existsSync('/proc/pressure/io'))('UVE:267 this Linux system answers with a percentage', () => {
    const v = ioStalledPct();
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThanOrEqual(100);
  });
});
