import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import * as hookTelemetry from '../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';
import * as execLedger from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import * as payloadStore from '../../template_project/.claude/ukit/runtime/hook-payload-store.mjs';
import * as ompBridge from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

// TASK-002 (BUG-2) — the head-of-readdir loop never age-pruned files past the
// first maxEntries names. Each sweep now scans a circular window starting at a
// random offset (injectable `random`), same contract as the tee sweep (FR-001).

const tmpDirs = [];
function mkTmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-window-${prefix}-`));
  tmpDirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const BIG = 100000;

function touch(dir, name, ageMs) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, 'x');
  const t = new Date(Date.now() - ageMs);
  fs.utimesSync(file, t, t);
}

// Each adapter: file extension, an age comfortably past the sweep's age window,
// and a uniform `run(dir, opts)` returning a promise of { scanned, removed }.
const SWEEPS = [
  {
    name: 'telemetry',
    ext: '.jsonl',
    expiredAge: 15 * DAY,
    run: async (dir, opts) => hookTelemetry.sweepTelemetryDir(dir, { maxFiles: BIG, ...opts }),
  },
  {
    name: 'exec-ledger',
    ext: '.json',
    expiredAge: 31 * DAY,
    run: (dir, opts) => execLedger.sweepExecLedgerDir(dir, { maxFiles: BIG, ...opts }),
  },
  {
    name: 'payload sync',
    ext: '.json',
    expiredAge: 2 * HOUR,
    run: async (dir, opts) => payloadStore.sweepStalePayloads(dir, opts),
  },
  {
    name: 'payload async',
    ext: '.json',
    expiredAge: 2 * HOUR,
    run: (dir, opts) => payloadStore.sweepStalePayloadsAsync(dir, opts),
  },
  {
    name: 'omp hook-errors',
    ext: '.jsonl',
    expiredAge: 15 * DAY,
    run: (dir, opts) => ompBridge.sweepHookErrorsDir(dir, { maxFiles: BIG, ...opts }),
  },
];

function seedFar(sweep, fresh = 200, expired = 40) {
  const dir = mkTmp(sweep.name.replace(/\s+/g, '-'));
  const expiredNames = new Set();
  for (let i = 0; i < fresh; i += 1) touch(dir, `a${String(i).padStart(3, '0')}${sweep.ext}`, 0);
  for (let i = 0; i < expired; i += 1) {
    const name = `z${String(i).padStart(3, '0')}${sweep.ext}`;
    touch(dir, name, sweep.expiredAge);
    expiredNames.add(name);
  }
  return { dir, expiredNames };
}

describe('FR-002 rotating scan window', () => {
  it.each(SWEEPS)('$name: removes an expired file that sorts after the first maxEntries names', async (sweep) => {
    const { dir, expiredNames } = seedFar(sweep);
    const before = new Set(fs.readdirSync(dir));
    const report = await sweep.run(dir, { maxEntries: 128, random: () => 0.9 });
    expect(report.removed).toBeGreaterThanOrEqual(1);
    const removedNames = [...before].filter((n) => !fs.existsSync(path.join(dir, n)));
    expect(removedNames.length).toBe(report.removed);
    for (const n of removedNames) expect(expiredNames.has(n)).toBe(true);
  });

  it.each(SWEEPS)('$name: L <= maxEntries scans all and removes only expired', async (sweep) => {
    const { dir } = seedFar(sweep, 10, 4);
    const report = await sweep.run(dir, { maxEntries: 128, random: () => 0.9 });
    expect(report.scanned).toBe(14);
    expect(report.removed).toBe(4);
    expect(fs.readdirSync(dir).length).toBe(10);
  });

  describe.each(SWEEPS)('$name: malformed random()', (sweep) => {
    it.each([NaN, 1, -1, Infinity])('random() = %s never throws and scans min(maxEntries, L)', async (value) => {
      const { dir } = seedFar(sweep);
      const report = await sweep.run(dir, { maxEntries: 128, random: () => value });
      expect(report.scanned).toBe(128);
    });
  });

  it.each(SWEEPS)('$name: non-existent dir returns removed 0 without throwing', async (sweep) => {
    const missing = path.join(os.tmpdir(), `ukit-window-missing-${process.pid}-${Date.now()}`);
    const report = await sweep.run(missing, { random: () => 0.5 });
    expect(report.removed).toBe(0);
  });
});

describe('exec-ledger protections hold under the window', () => {
  it.each([1000, 128])('maxEntries %i: never removes receipt-protected names nor files younger than 24h under count cap', async (maxEntries) => {
    const dir = mkTmp('ledger-protect');
    const fresh = new Set();
    for (let i = 0; i < 150; i += 1) {
      const name = `fresh${String(i).padStart(3, '0')}.json`;
      touch(dir, name, 2 * HOUR);
      fresh.add(name);
    }
    for (let i = 0; i < 150; i += 1) touch(dir, `old${String(i).padStart(3, '0')}.json`, 2 * DAY);
    const protectedNames = ['a.journal', 'b.quarantine', 'gate-crash-counter.json'];
    for (const n of protectedNames) touch(dir, n, 2 * DAY);

    const report = await execLedger.sweepExecLedgerDir(dir, {
      maxFiles: 100,
      maxEntries,
      random: () => 0.5,
    });
    expect(report.removed).toBeGreaterThan(0);
    for (const n of protectedNames) expect(fs.existsSync(path.join(dir, n))).toBe(true);
    for (const n of fresh) expect(fs.existsSync(path.join(dir, n))).toBe(true);
  });
});

describe('maybe* wrappers forward random to the sweep', () => {
  it('maybeSweepTelemetryDir', () => {
    const { dir, expiredNames } = seedFar(SWEEPS[0]);
    const report = hookTelemetry.maybeSweepTelemetryDir(dir, {
      probability: 1,
      random: () => 0.9,
      maxFiles: BIG,
    });
    expect(report.sampled).toBe(true);
    expect(report.removed).toBeGreaterThanOrEqual(1);
    expect(expiredNames.size).toBe(40);
  });

  it('maybeSweepExecLedgerDir', async () => {
    const { dir } = seedFar(SWEEPS[1]);
    const report = await execLedger.maybeSweepExecLedgerDir(dir, {
      probability: 1,
      random: () => 0.9,
      maxFiles: BIG,
    });
    expect(report.removed).toBeGreaterThanOrEqual(1);
  });

  it('maybeSweepStalePayloads', () => {
    const { dir } = seedFar(SWEEPS[2]);
    const report = payloadStore.maybeSweepStalePayloads(dir, { probability: 1, random: () => 0.9 });
    expect(report.removed).toBeGreaterThanOrEqual(1);
  });

  it('maybeSweepStalePayloadsAsync', async () => {
    const { dir } = seedFar(SWEEPS[3]);
    const report = await payloadStore.maybeSweepStalePayloadsAsync(dir, { probability: 1, random: () => 0.9 });
    expect(report.removed).toBeGreaterThanOrEqual(1);
  });
});
