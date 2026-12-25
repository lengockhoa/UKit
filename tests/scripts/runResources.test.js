import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import { seconds, summarize, tree } from '../../scripts/bench/run-resources.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-run-resources-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('run-resources measures a command with everything it starts', () => {
  it('reads both forms of processor time', () => {
    expect([seconds('0:01.50'), seconds('12:03'), seconds('1:00:00'), seconds('2-01:00:00')]).toEqual([1.5, 723, 3600, 176400]);
  });

  it('follows children of children and leaves other processes out', () => {
    const rows = tree(' 10 1 100 0:01\n 30 20 300 0:03\n 20 10 200 0:02\n 99 1 900 0:09\n', 10);
    expect(rows.map((r) => r.pid).sort()).toEqual([10, 20, 30]);
  });

  it('adds the processor time of every process and takes each peak on its own', () => {
    const samples = [{ atMs: 1, processes: 2, rssMb: 500, diskMb: 0 }, { atMs: 2, processes: 9, rssMb: 100, diskMb: 7 }];
    expect(summarize(samples, new Map([[1, 4], [2, 6]]), 5000)).toMatchObject({ peakRssMb: 500, peakRssAtMs: 1, peakProcesses: 9, peakDiskMb: 7, cpuSeconds: 10, averageCores: 2, processesSeen: 2 });
  });

  it.skipIf(process.platform === 'win32')('sees the memory of a grandchild and hands on the exit code', () => {
    const out = path.join(dir, 'r.json');
    // Linux `ps` drops the fraction of a second, so the child works until it has used 2.5 s of processor time itself, however busy the machine is.
    const inner = "const b=Buffer.alloc(150*1048576,1);while(process.cpuUsage().user<2.5e6);process.exit(b[0]?3:0)";
    const outer = `const r=require('child_process').spawnSync(process.execPath,['-e',${JSON.stringify(inner)}]);process.exit(r.status)`;
    const r = spawnSync(process.execPath, ['scripts/bench/run-resources.mjs', '--out', out, '--dir', dir, '--every', '100', '--', process.execPath, '-e', outer], { cwd: path.resolve(import.meta.dirname, '../..'), encoding: 'utf8', timeout: 60_000 });
    expect(r.status, r.stderr).toBe(3);
    const record = JSON.parse(fs.readFileSync(out, 'utf8'));
    expect(record.exit).toBe(3); expect(record.summary.peakProcesses).toBeGreaterThanOrEqual(2); expect(record.summary.peakRssMb).toBeGreaterThan(150); expect(record.summary.cpuSeconds).toBeGreaterThanOrEqual(1);
  });
});
