import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as outputCompression from '../../template_project/.claude/ukit/runtime/output-compression.mjs';
import * as hookTelemetry from '../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';
import * as execLedger from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import * as ompBridge from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

// TASK-066 — BUG-C22-10/11/12/13: sampled sweeps capped their scan at
// maxEntries=128 < maxFiles, so `overflow` computed from the scanned sample was
// always 0 and the count-cap eviction branch was dead code. The fix computes
// the eligible-file count from the full bounded listing; these tests seed a
// fresh backlog LARGER than maxEntries and assert the count cap evicts entries
// that are NOT old enough for the age cutoff (deterministic trigger, not the
// probabilistic gate).

const tmpDirs = [];
function mkTmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-c22-${prefix}-`));
  tmpDirs.push(dir);
  return dir;
}
function seedFiles(dir, count, { mtimeMs = Date.now(), ext = '.txt' } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; i < count; i += 1) {
    const file = path.join(dir, `f${String(i).padStart(4, '0')}${ext}`);
    fs.writeFileSync(file, 'x');
    fs.utimesSync(file, new Date(mtimeMs), new Date(mtimeMs));
  }
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const NOW = Date.now();

describe('BUG-C22-10 tee sweep count cap reachable', () => {
  it('fresh backlog beyond maxFiles is count-evicted even though it exceeds the scan cap', async () => {
    const dir = mkTmp('tee');
    // 150 files, all fresh (age cutoff can never remove them), scan cap 8.
    seedFiles(dir, 150, { mtimeMs: NOW });
    const report = await outputCompression.sweepTeeCache(dir, {
      now: () => NOW,
      maxAgeMs: 7 * 24 * 60 * 60 * 1000,
      maxFiles: 100,
      maxEntries: 8,
      maxRemovals: 64,
    });
    expect(report.removed).toBeGreaterThan(0);
    expect(fs.readdirSync(dir).length).toBe(150 - report.removed);
  });

  it('dir under the count cap evicts nothing fresh', async () => {
    const dir = mkTmp('tee-under');
    seedFiles(dir, 10, { mtimeMs: NOW });
    const report = await outputCompression.sweepTeeCache(dir, {
      now: () => NOW,
      maxFiles: 100,
      maxEntries: 8,
      maxRemovals: 64,
    });
    expect(report.removed).toBe(0);
    expect(fs.readdirSync(dir).length).toBe(10);
  });
});

describe('BUG-C22-11 telemetry sweep count cap reachable', () => {
  it('fresh .jsonl backlog beyond maxFiles is count-evicted', () => {
    const dir = mkTmp('telemetry');
    seedFiles(dir, 150, { mtimeMs: NOW, ext: '.jsonl' });
    const report = hookTelemetry.sweepTelemetryDir(dir, {
      now: () => NOW,
      maxAgeMs: 14 * 24 * 60 * 60 * 1000,
      maxFiles: 100,
      maxEntries: 8,
      maxRemovals: 64,
    });
    expect(report.removed).toBeGreaterThan(0);
    expect(fs.readdirSync(dir).length).toBe(150 - report.removed);
  });
});

describe('BUG-C22-12 exec-ledger sweep count cap reachable', () => {
  it('evictable-aged backlog beyond maxFiles is count-evicted', async () => {
    const dir = mkTmp('ledger');
    // 2d old: past LEDGER_COUNT_CAP_MIN_AGE_MS (24h) but under the 30d stale
    // cutoff, so ONLY the count-cap branch can remove them.
    const evictableAge = NOW - 2 * 24 * 60 * 60 * 1000;
    seedFiles(dir, 150, { mtimeMs: evictableAge, ext: '.json' });
    const report = await execLedger.sweepExecLedgerDir(dir, {
      now: () => NOW,
      maxAgeMs: 30 * 24 * 60 * 60 * 1000,
      maxFiles: 100,
      maxEntries: 8,
      maxRemovals: 64,
    });
    expect(report.removed).toBeGreaterThan(0);
    expect(fs.readdirSync(dir).length).toBe(150 - report.removed);
  });

  it('receipt-protected files are never count-evicted', async () => {
    const dir = mkTmp('ledger-protected');
    const evictableAge = NOW - 2 * 24 * 60 * 60 * 1000;
    seedFiles(dir, 150, { mtimeMs: evictableAge, ext: '.json' });
    for (const name of ['a.journal', 'b.quarantine', 'gate-crash-counter.json']) {
      const file = path.join(dir, name);
      fs.writeFileSync(file, '{}');
      fs.utimesSync(file, new Date(evictableAge), new Date(evictableAge));
    }
    await execLedger.sweepExecLedgerDir(dir, {
      now: () => NOW,
      maxAgeMs: 30 * 24 * 60 * 60 * 1000,
      maxFiles: 100,
      maxEntries: 8,
      maxRemovals: 64,
    });
    const names = fs.readdirSync(dir);
    expect(names).toContain('a.journal');
    expect(names).toContain('b.quarantine');
    expect(names).toContain('gate-crash-counter.json');
  });
});

describe('BUG-C22-13 omp bridge hook-errors sweep count cap reachable', () => {
  it('fresh .jsonl backlog beyond maxFiles is count-evicted', async () => {
    const dir = mkTmp('hook-errors');
    seedFiles(dir, 150, { mtimeMs: NOW, ext: '.jsonl' });
    const report = await ompBridge.sweepHookErrorsDir(dir, {
      now: () => NOW,
      maxAgeMs: 14 * 24 * 60 * 60 * 1000,
      maxFiles: 100,
      maxEntries: 8,
      maxRemovals: 64,
    });
    expect(report.removed).toBeGreaterThan(0);
    expect(fs.readdirSync(dir).length).toBe(150 - report.removed);
  });
});
