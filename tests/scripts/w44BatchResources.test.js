import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  aggregate, buildInventory, planBatches, verifyPlan, rssGrowthWarnings, updateHistory, parseTimeRss, timeWrapper,
  runWithReuseGate, classifyFailure, EXIT,
} from '../../template_project/.claude/ukit/index/test-batches.mjs';
import { acquireLease } from '../../template_project/.claude/ukit/index/uve-resources.mjs';

// Suite resource behaviour of the batch runner: sequential resource-aware batches, no duplicated subprocesses,
// peak RSS and drift observation, equal case scope across plans, platform RSS units and shared worker budgets.
const MB = 1048576;
const inv = (files, cases = null) => buildInventory(cases
  ? { files, tests: files.flatMap((f) => Array.from({ length: cases }, (_, i) => ({ file: f, id: `${f} > c${i}` }))) }
  : { files });
const covered = (batches) => batches.flatMap((b) => b.files).sort();

describe('sequential resource-aware batches', () => {
  // V5-13 #144
  it('a file with a known heavy isolated peak runs alone while light files share bounded batches', () => {
    const files = ['tests/a.test.js', 'tests/b.test.js', 'tests/heavy.test.js', 'tests/c.test.js'];
    const history = { files: { 'tests/heavy.test.js': { isolatedPeakMb: 1200 } } };
    const batches = planBatches(inv(files), { history, batchFiles: 10 });
    const heavy = batches.find((b) => b.files.includes('tests/heavy.test.js'));
    expect(heavy.files).toEqual(['tests/heavy.test.js']);
    expect(heavy.solo).toBe(true);
    expect(batches.filter((b) => b !== heavy).flatMap((b) => b.files).sort()).toEqual(['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js']);
    expect(batches.map((b) => b.index)).toEqual(batches.map((_, i) => i + 1));
  });

  // V5-13 #144
  it('known per-file peaks that would exceed the batch memory target are split into separate sequential batches', () => {
    const files = ['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js'];
    const history = { files: Object.fromEntries(files.map((f) => [f, { isolatedPeakMb: 600 }])) };
    const batches = planBatches(inv(files), { history, batchFiles: 10, targetBatchMb: 1536 });
    expect(batches.length).toBe(2);
    for (const b of batches) expect(b.files.length * 600).toBeLessThanOrEqual(1536);
  });

  // V5-13 #144
  it('the per-batch case budget closes a batch before it holds more cases than the category allows', () => {
    const files = ['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js'];
    const batches = planBatches(inv(files, 40), { batchFiles: 10 });
    expect(batches.map((b) => b.cases)).toEqual([80, 40]);
  });

  // V5-13 #342
  // V5-13 #457
  it('different batch sizes, workers and fail-first ordering execute exactly the same required file scope', () => {
    const files = Array.from({ length: 23 }, (_, i) => `tests/m${i % 3}/f${i}.test.js`);
    const base = inv(files, 3);
    const variants = [
      planBatches(base, { batchFiles: 1 }),
      planBatches(base, { batchFiles: 10 }),
      planBatches(base, { batchFiles: 7, workers: 3 }),
      planBatches(base, { batchFiles: 5, history: { files: { [files[9]]: { failed: true } } } }),
    ];
    for (const b of variants) {
      expect(covered(b)).toEqual([...files].sort());
      expect(verifyPlan(base, b)).toEqual({ missing: [], duplicated: [], extra: [] });
    }
    expect(variants[3][0].files).toContain(files[9]);
  });
});

describe('no duplicated subprocess or fixture work', () => {
  const ctx = { persistentWorkers: true };
  const adapter = { name: 'vitest', reuseArgs: () => [] };
  const res = (o = {}) => ({ index: 1, files: ['a'], complete: true, fileErrors: [], silentFiles: [], results: [{ id: 'a > x', outcome: 'passed' }], peakRss: 100 * MB, ...o });

  // V5-13 #146
  it('a clean reused-worker batch is spawned once, never re-run in a fresh process', async () => {
    const calls = [];
    const worker = { actions: 0, dirty: false, fallbacks: [], reusedBatches: 0 };
    const out = await runWithReuseGate(ctx, adapter, { index: 1, files: ['a'], reuse: true }, worker, { runBatch: async (c) => { calls.push(c.reuse); return res(); } });
    expect(calls).toEqual([true]);
    expect(out.complete).toBe(true);
    expect(worker.fallbacks).toEqual([]);
  });

  // V5-13 #146
  it('only an unclean reused batch gets exactly one fresh confirmation run, and a cleaner fresh run retires the worker', async () => {
    const calls = [];
    const worker = { actions: 0, dirty: false, fallbacks: [], reusedBatches: 0 };
    const runBatch = async (c) => { calls.push(c.reuse); return c.reuse ? res({ results: [{ id: 'a > x', outcome: 'failed' }] }) : res(); };
    const out = await runWithReuseGate(ctx, adapter, { index: 4, files: ['a'], reuse: true }, worker, { runBatch });
    expect(calls).toEqual([true, false]);
    expect(out.results[0].outcome).toBe('passed');
    expect(worker.dirty).toBe(true);
    expect(worker.fallbacks[0]).toMatchObject({ index: 4, reusedFailures: 1, freshFailures: 0 });
  });

  // V5-13 #146
  it('a plan that would run one file twice is reported as duplicated', () => {
    const base = inv(['tests/a.test.js', 'tests/b.test.js']);
    const twice = [{ index: 1, files: ['tests/a.test.js', 'tests/b.test.js'] }, { index: 2, files: ['tests/a.test.js'] }];
    expect(verifyPlan(base, twice).duplicated).toEqual(['tests/a.test.js']);
  });
});

describe('peak RSS, accumulation and terminal status are observed across the run', () => {
  const b = (index, files, mb) => ({ index, files, complete: true, results: files.map((f) => ({ id: `${f} > t`, file: f, outcome: 'passed' })), fileErrors: [], peakRss: mb * MB });

  // V5-13 #143
  it('later batches starting from a much higher peak raise a batch-peak-drift accumulation warning; a flat run does not', () => {
    expect(rssGrowthWarnings([b(1, ['a'], 300), b(2, ['b'], 320), b(3, ['c'], 900), b(4, ['d'], 950)])[0].kind).toBe('batch-peak-drift');
    expect(rssGrowthWarnings([b(1, ['a'], 300), b(2, ['b'], 320), b(3, ['c'], 310), b(4, ['d'], 330)])).toEqual([]);
  });

  // V5-13 #143
  it('the run summary reports the maximum batch peak and attributes a heavy peak to a file only when it ran alone', () => {
    const files = ['a', 'b', 'c'];
    const batches = [{ index: 1, files: ['a', 'b'] }, { index: 2, files: ['c'] }];
    const s = aggregate({ inventory: inv(files), batches, batchResults: [b(1, ['a', 'b'], 1500), b(2, ['c'], 1100)], heavyMb: 1024 });
    expect(s.maxBatchRssMb).toBe(1500);
    expect(s.heavy).toEqual([
      expect.objectContaining({ batch: 1, files: ['a', 'b'], peakMb: 1500 }),
      { file: 'c', peakMb: 1100, attribution: 'isolated' },
    ]);
  });

  // V5-13 #40
  // V5-13 #142
  it('history keeps per-file duration runs as a baseline and isolated peak memory only from single-file batches', () => {
    const r1 = { ...b(1, ['a', 'b'], 700), fileMs: { a: 120, b: 340 } };
    const r2 = { ...b(2, ['c'], 400), fileMs: { c: 90 }, durationMs: 1500 };
    const h1 = updateHistory({ files: {} }, [r1, r2]);
    const h2 = updateHistory(h1, [{ ...r1, fileMs: { a: 130, b: 360 } }]);
    expect(h2.files.a.msRuns).toEqual([120, 130]);
    expect(h2.files.a.isolatedPeakMb).toBeUndefined();
    // `ms` is the time of the file itself, as in msRuns; the batch time with the start of the framework stands in only without a report.
    expect(h2.files.c).toMatchObject({ isolatedPeakMb: 400, ms: 90, msRuns: [90] });
    expect(updateHistory({ files: {} }, [{ ...r2, fileMs: {} }]).files.c).toMatchObject({ isolatedPeakMb: 400, ms: 1500 });
  });

  // V5-13 #446
  it('a summary records framework, version, workers, timing, verdict and exit code for the actual invocation', () => {
    const s = aggregate({ inventory: inv(['a']), batches: [{ index: 1, files: ['a'] }], batchResults: [b(1, ['a'], 100)], framework: 'vitest', version: '2.1.9', workers: 2, runId: 'run-x', startedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T00:00:05.000Z' });
    expect(s).toMatchObject({ runId: 'run-x', framework: 'vitest', frameworkVersion: '2.1.9', workers: 2, durationMs: 5000, verdict: 'PASS', exitCode: EXIT.PASS });
  });

  // V5-13 #446
  it('terminal status separates timeout, memory kill, unknown signal, missing report and crash', () => {
    expect(classifyFailure({ timedOut: true })).toBe('timeout');
    expect(classifyFailure({ signal: 'SIGKILL' })).toBe('killed-resource-exhaustion-suspected');
    expect(classifyFailure({ code: 137 })).toBe('killed-resource-exhaustion-suspected');
    expect(classifyFailure({ signal: 'unknown' })).toBe('killed-by-signal-unknown');
    expect(classifyFailure({ code: 1 }, { ok: false })).toBe('no-report');
    expect(classifyFailure({ code: 3 }, { ok: true })).toBe('runner-crash');
  });
});

describe('platform and concurrent-run differences', () => {
  // V5-13 #133
  // V5-13 #72
  it('peak RSS units follow the platform: macOS time reports bytes, GNU time reports KiB, unknown stays null', () => {
    expect(parseTimeRss('  104857600  maximum resident set size', 'darwin')).toBe(100 * MB);
    expect(parseTimeRss('  102400  maximum resident set size', 'freebsd')).toBe(100 * MB);
    expect(parseTimeRss('Maximum resident set size (kbytes): 102400', 'linux')).toBe(100 * MB);
    expect(parseTimeRss('no rss here', 'linux')).toBeNull();
    expect(timeWrapper('darwin', () => true)).toEqual({ cmd: '/usr/bin/time', flag: '-l' });
    expect(timeWrapper('linux', () => true)).toEqual({ cmd: '/usr/bin/time', flag: '-v' });
    expect(timeWrapper('win32', () => true)).toBeNull();
  });

  let home; let env;
  beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w44-lease-')); env = { HOME: home }; });
  afterEach(() => { fs.rmSync(home, { recursive: true, force: true }); });
  const lease = (o = {}) => acquireLease({ env, profile: { budget: 4, logicalCores: 8, availableMemMb: 16000 }, loadavg: () => [0, 0, 0], installHandlers: false, ...o });

  // V5-13 #346
  // V5-13 #136
  it('independent light work started while a heavy run holds the whole worker budget proceeds immediately with one worker', () => {
    const heavy = lease({ requested: 4, project: '/heavy' });
    expect(heavy.slots).toBe(4);
    const t0 = Date.now();
    const light = lease({ requested: 4, project: '/light' });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(light).toMatchObject({ slots: 1, holders: 1, held: 4 });
    light.release();
    heavy.release();
    expect(lease({ requested: 4 }).slots).toBe(4);
  });
});
