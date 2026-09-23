// laneBBounds.test.js — TASK-055 regression tests for BUG-C21-07..11 (lane B).
//
// One bug <-> one describe: each seeds the mechanism (wedged fake git, oversized
// cache dirs) against temp dirs and asserts the documented bound now holds.

import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import * as outputCompression from '../../template_project/.claude/ukit/runtime/output-compression.mjs';
import * as coreOutput from '../../src/core/output/index.js';
import * as hookTelemetry from '../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';
import * as execLedger from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import * as ompBridge from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tmpDirs = [];

function mkTmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-laneb-${prefix}-`));
  tmpDirs.push(dir);
  return dir;
}

function seedFiles(dir, count, { mtimeMs = Date.now(), ext = '.txt', size = 8 } = {}) {
  for (let i = 0; i < count; i += 1) {
    const file = path.join(dir, `f-${String(i).padStart(4, '0')}${ext}`);
    fs.writeFileSync(file, 'x'.repeat(size));
    fs.utimesSync(file, new Date(mtimeMs), new Date(mtimeMs));
  }
}

afterEach(() => {
  while (tmpDirs.length) {
    try { fs.rmSync(tmpDirs.pop(), { recursive: true, force: true }); } catch { /* best effort */ }
  }
});

// --- BUG-C21-08: provision-worktree git spawnSync calls carry a timeout ------
describe('BUG-C21-08 provision-worktree git timeout', () => {
  it('a wedged git returns inside the bounded call budget with an error surfaced', () => {
    const root = mkTmp('git');
    const fakeBin = path.join(root, 'bin');
    fs.mkdirSync(fakeBin);
    const fakeGit = path.join(fakeBin, 'git');
    fs.writeFileSync(fakeGit, '#!/bin/sh\nsleep 30\n', { mode: 0o755 });

    const mainRoot = path.join(root, 'main');
    const wtPath = path.join(root, 'wt');
    fs.mkdirSync(path.join(mainRoot, 'node_modules'), { recursive: true });
    fs.mkdirSync(path.join(mainRoot, '.claude'), { recursive: true });
    fs.mkdirSync(wtPath, { recursive: true });

    const script = path.join(repoRoot, 'template_project/.claude/ukit/index/provision-worktree.mjs');
    const res = spawnSync(process.execPath, [script, wtPath, '--main-root', mainRoot], {
      encoding: 'utf8',
      timeout: 15000, // outer guard: pre-fix the script would hang forever
      env: {
        ...process.env,
        PATH: `${fakeBin}${path.delimiter}${process.env.PATH}`,
        UKIT_PROVISION_GIT_TIMEOUT_MS: '300',
      },
    });
    // The script must exit on its own (never killed by the outer guard) and must
    // surface the git failure instead of silently guessing tracked files.
    expect(res.error).toBeUndefined();
    expect(res.status).not.toBe(0);
    expect(`${res.stderr}${res.stdout}`).toMatch(/git|timed|ETIMEDOUT/i);
  });
});

// --- BUG-C21-07: tee/ preserved-output dir is bounded ------------------------
describe('BUG-C21-07 tee cache bound', () => {
  for (const [label, mod] of [
    ['template_project/.claude/ukit/runtime/output-compression.mjs', outputCompression],
    ['src/core/output/index.js', coreOutput],
  ]) {
    it(`${label} exports a bounded tee sweeper`, () => {
      expect(typeof mod.maybeSweepTeeCache).toBe('function');
      expect(typeof mod.sweepTeeCache).toBe('function');
    });

    it(`${label}: seeded dir over cap is bounded back under the cap`, async () => {
      const dir = mkTmp('tee');
      const old = Date.now() - 10 * 24 * 60 * 60 * 1000;
      seedFiles(dir, 30, { mtimeMs: old });
      const report = await mod.maybeSweepTeeCache(dir, {
        probability: 1,
        maxFiles: 10,
        maxEntries: 64,
        maxRemovals: 64,
      });
      expect(report.sampled).toBe(true);
      expect(fs.readdirSync(dir).length).toBeLessThanOrEqual(10);
    });

    it(`${label}: fresh files survive an age-based sweep`, async () => {
      const dir = mkTmp('tee-fresh');
      seedFiles(dir, 5);
      await mod.sweepTeeCache(dir, { maxFiles: 500, maxAgeMs: 60 * 1000, maxEntries: 64 });
      expect(fs.readdirSync(dir).length).toBe(5);
    });

    it(`${label}: sampled sweep is bounded — scans at most maxEntries`, async () => {
      const dir = mkTmp('tee-scan');
      const old = Date.now() - 10 * 24 * 60 * 60 * 1000;
      seedFiles(dir, 500, { mtimeMs: old });
      const report = await mod.sweepTeeCache(dir, { maxFiles: 0, maxEntries: 8, maxRemovals: 8 });
      expect(report.scanned).toBeLessThanOrEqual(8);
      expect(report.removed).toBeLessThanOrEqual(8);
    });
  }
});

// --- BUG-C21-09: hook-errors jsonl byte cap + bounded dir sweep --------------
describe('BUG-C21-09 hook-errors diagnostics bound', () => {
  it('exports the diagnostic writer and a dir sweeper', () => {
    expect(typeof ompBridge.recordHookErrorDiagnostic).toBe('function');
    expect(typeof ompBridge.sweepHookErrorsDir).toBe('function');
  });

  it('per-session jsonl is byte-capped: oversized file rotates, newest row kept', async () => {
    const root = mkTmp('errors');
    const dir = path.join(root, '.ukit', 'storage', 'cache', 'hook-errors');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'sess.jsonl');
    fs.writeFileSync(file, `${'y'.repeat(600 * 1024)}\n`);

    await ompBridge.recordHookErrorDiagnostic(root, 'sess', { error: 'chain transport failed' }, { maxBytes: 512 * 1024 });
    const size = fs.statSync(file).size;
    expect(size).toBeLessThanOrEqual(512 * 1024);
    const tail = fs.readFileSync(file, 'utf8');
    expect(tail).toContain('chain transport failed');
  });

  it('directory sweep bounds session-file count, keeping fresh files', async () => {
    const dir = mkTmp('errors-dir');
    const old = Date.now() - 10 * 24 * 60 * 60 * 1000;
    seedFiles(dir, 30, { mtimeMs: old, ext: '.jsonl' });
    fs.writeFileSync(path.join(dir, 'fresh.jsonl'), '{}\n');
    const report = await ompBridge.sweepHookErrorsDir(dir, { maxFiles: 10, maxEntries: 64 });
    expect(report.removed).toBeGreaterThan(0);
    const names = fs.readdirSync(dir);
    expect(names.length).toBeLessThanOrEqual(11);
    expect(names).toContain('fresh.jsonl');
  });
});

// --- BUG-C21-10: hook-latency session files are count/age bounded ------------
describe('BUG-C21-10 hook-latency dir bound', () => {
  it('exports a bounded telemetry dir sweeper', () => {
    expect(typeof hookTelemetry.sweepTelemetryDir).toBe('function');
    expect(typeof hookTelemetry.maybeSweepTelemetryDir).toBe('function');
  });

  it('seeded dir over cap is bounded; fresh session files survive', () => {
    const dir = mkTmp('latency');
    const old = Date.now() - 10 * 24 * 60 * 60 * 1000;
    seedFiles(dir, 30, { mtimeMs: old, ext: '.jsonl' });
    fs.writeFileSync(path.join(dir, 'live.jsonl'), '{}\n');
    const report = hookTelemetry.sweepTelemetryDir(dir, {
      maxFiles: 10,
      maxAgeMs: 24 * 60 * 60 * 1000,
      maxEntries: 64,
    });
    expect(report.removed).toBeGreaterThan(0);
    const names = fs.readdirSync(dir);
    expect(names.length).toBeLessThanOrEqual(11);
    expect(names).toContain('live.jsonl');
  });
});

// --- BUG-C21-11: exec-ledger session files are bounded -----------------------
describe('BUG-C21-11 exec-ledger dir bound', () => {
  it('exports a bounded ledger dir sweeper', () => {
    expect(typeof execLedger.sweepExecLedgerDir).toBe('function');
    expect(typeof execLedger.maybeSweepExecLedgerDir).toBe('function');
  });

  it('seeded dir over cap is bounded; fresh ledgers and journals survive', async () => {
    const dir = mkTmp('ledger');
    const old = Date.now() - 60 * 24 * 60 * 60 * 1000;
    seedFiles(dir, 30, { mtimeMs: old, ext: '.json' });
    fs.writeFileSync(path.join(dir, 'live.json'), '{}\n');
    fs.writeFileSync(path.join(dir, 'live.json.journal'), '{}\n');
    const report = await execLedger.sweepExecLedgerDir(dir, {
      maxFiles: 10,
      maxAgeMs: 24 * 60 * 60 * 1000,
      maxEntries: 64,
    });
    expect(report.removed).toBeGreaterThan(0);
    const names = fs.readdirSync(dir);
    expect(names.length).toBeLessThanOrEqual(12);
    expect(names).toContain('live.json');
    expect(names).toContain('live.json.journal');
  });
});
