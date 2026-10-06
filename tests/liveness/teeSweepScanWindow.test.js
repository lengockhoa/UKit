import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import * as runtimeOutput from '../../template_project/.claude/ukit/runtime/output-compression.mjs';
import * as srcOutput from '../../src/core/output/index.js';

// TASK-001 — BUG-1: sweepTeeCache scanned only eligibleNames[0..maxEntries-1],
// so expired files sorting after the first maxEntries names were never
// age-pruned. The scan is now a circular window at an injectable random offset.

const DAY = 24 * 60 * 60 * 1000;
const tmpDirs = [];
function mkTmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-teewin-${prefix}-`));
  tmpDirs.push(dir);
  return dir;
}
function seed(dir, prefix, count, mtimeMs) {
  fs.mkdirSync(dir, { recursive: true });
  const names = [];
  for (let i = 0; i < count; i += 1) {
    const name = `${prefix}${String(i).padStart(4, '0')}.txt`;
    const file = path.join(dir, name);
    fs.writeFileSync(file, 'x');
    fs.utimesSync(file, new Date(mtimeMs), new Date(mtimeMs));
    names.push(name);
  }
  return names;
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const variants = [
  ['runtime', runtimeOutput],
  ['src', srcOutput],
];

describe.each(variants)('tee sweep rotating scan window (%s)', (_label, mod) => {
  it('removes expired files that sort after the first maxEntries names', async () => {
    const dir = mkTmp('far');
    const now = Date.now();
    seed(dir, 'a', 300, now);
    const expired = new Set(seed(dir, 'z', 300, now - 8 * DAY));
    const before = new Set(fs.readdirSync(dir));
    const report = await mod.sweepTeeCache(dir, { now: () => now, maxFiles: 1000, random: () => 0.75 });
    const after = new Set(fs.readdirSync(dir));
    const removedNames = [...before].filter((n) => !after.has(n));
    expect(report.removed).toBeGreaterThan(0);
    expect(removedNames.length).toBe(report.removed);
    for (const name of removedNames) expect(expired.has(name)).toBe(true);
  });

  it('scans every file when L <= maxEntries', async () => {
    const dir = mkTmp('small');
    const now = Date.now();
    seed(dir, 'a', 7, now);
    seed(dir, 'z', 3, now - 8 * DAY);
    const report = await mod.sweepTeeCache(dir);
    expect(report).toEqual({ sampled: true, scanned: 10, removed: 3 });
  });

  it('never removes in-window files under the cap even when the window wraps', async () => {
    const dir = mkTmp('wrap');
    seed(dir, 'a', 200, Date.now());
    const report = await mod.sweepTeeCache(dir, { maxEntries: 128, random: () => 0.99 });
    expect(report.removed).toBe(0);
    expect(fs.readdirSync(dir).length).toBe(200);
  });

  it.each([['NaN', NaN], ['1', 1], ['-0.5', -0.5]])('tolerates random() returning %s', async (_n, value) => {
    const dir = mkTmp('bad');
    seed(dir, 'a', 300, Date.now());
    const report = await mod.sweepTeeCache(dir, { random: () => value });
    expect(report.scanned).toBe(128);
  });

  it('count-cap eviction removes the oldest file in the scanned window', async () => {
    const dir = mkTmp('cap');
    const now = Date.now();
    fs.mkdirSync(dir, { recursive: true });
    const mtimes = new Map();
    for (let i = 0; i < 130; i += 1) {
      const name = `f${String(i).padStart(4, '0')}.txt`;
      const file = path.join(dir, name);
      // staggered, non-monotonic in name order; oldest is i === 77
      const mtime = now - 3 * DAY - ((i * 37) % 130) * 1000 * 60;
      fs.writeFileSync(file, 'x');
      fs.utimesSync(file, new Date(mtime), new Date(mtime));
      mtimes.set(name, mtime);
    }
    const oldest = [...mtimes.entries()].sort((a, b) => a[1] - b[1])[0][0];
    const before = new Set(fs.readdirSync(dir));
    const report = await mod.sweepTeeCache(dir, {
      now: () => now, maxFiles: 129, maxEntries: 130, random: () => 0.5,
    });
    const removedNames = [...before].filter((n) => !fs.existsSync(path.join(dir, n)));
    expect(report.removed).toBe(1);
    expect(removedNames).toEqual([oldest]);
  });

  it('maybeSweepTeeCache forwards random to the sweep', async () => {
    const dir = mkTmp('fwd');
    const now = Date.now();
    seed(dir, 'a', 300, now);
    const expired = new Set(seed(dir, 'z', 300, now - 8 * DAY));
    const before = new Set(fs.readdirSync(dir));
    const seq = [0, 0.75];
    let calls = 0;
    const random = () => seq[Math.min(calls++, seq.length - 1)];
    const report = await mod.maybeSweepTeeCache(dir, {
      probability: 1, random, now: () => now, maxFiles: 1000,
    });
    const removedNames = [...before].filter((n) => !fs.existsSync(path.join(dir, n)));
    expect(report.sampled).toBe(true);
    expect(removedNames.length).toBeGreaterThan(0);
    for (const name of removedNames) expect(expired.has(name)).toBe(true);
  });

  it('missing dir returns { sampled: true, scanned: 0, removed: 0 }', async () => {
    const dir = path.join(os.tmpdir(), `ukit-teewin-missing-${process.pid}-${Date.now()}`);
    expect(await mod.sweepTeeCache(dir)).toEqual({ sampled: true, scanned: 0, removed: 0 });
  });
});
