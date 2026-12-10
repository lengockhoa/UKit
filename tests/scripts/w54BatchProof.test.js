// @test-size medium
// V5-04 W5-4: sequential batching and aggregate proof through the real runner: inventory and gate semantics, a
// controlled failure in a later batch, expected skips against true executed membership, genuine per-batch exits,
// grouping kept for aggregation, and an interrupted batch that never reads green and recovers on a fresh rerun.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { EXIT, makeContext, parseArgs, runSuite, runBatch } from '../../template_project/.claude/ukit/index/test-batches.mjs';

const CLI = path.resolve('template_project/.claude/ukit/index/test-batches.mjs');
const NM = path.resolve('node_modules');
const roots = [];
afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });

function project(files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w54-bp-')));
  roots.push(root);
  const all = { 'package.json': '{"name":"fx","type":"module"}\n', 'vitest.config.js': 'export default {};\n', ...files };
  for (const [rel, c] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), c);
  }
  fs.symlinkSync(NM, path.join(root, 'node_modules'));
  return root;
}
const cli = (root, ...args) => {
  const res = spawnSync(process.execPath, [CLI, ...args, '--framework', 'vitest', '--root', root, '--json'], { cwd: root, encoding: 'utf8', timeout: 180000 });
  return { status: res.status, summary: JSON.parse(res.stdout) };
};
const T = (body) => `import { it, expect } from 'vitest';\n${body}\n`;
const PASS2 = T("it('one', () => expect(1).toBe(1));\nit('two', () => expect(2).toBe(2));");
// 2026-12-10 fixture text only: the inline skip below is the controlled skip case under test.
const SKIP = T("it('kept', () => expect(1).toBe(1));\nit.skip('expected skip', () => expect(1).toBe(2));");
const FAIL = T("it('controlled failure', () => expect(1).toBe(2));");

describe('inventory and gate semantics', () => {
  // V5-04 #182
  it('plan inventories every file and case with its batch grouping, and runs nothing', () => {
    const root = project({ 'tests/a.test.js': PASS2, 'tests/b.test.js': SKIP });
    const { status, summary } = cli(root, 'plan', '--batch-files', '1');
    expect(status).toBe(EXIT.PASS);
    expect(summary.verdict).toBe('PLANNED');
    // the runner listing holds executable cases only: 2 + 1 (the it.skip case is not listed)
    expect(summary).toMatchObject({ files: 2, tests: 3 });
    expect(summary.batches.map((b) => b.files)).toEqual([['tests/a.test.js'], ['tests/b.test.js']]);
    expect(fs.existsSync(path.join(root, '.ukit', 'storage', 'test-batches', 'history.json'))).toBe(false);
  });

  // V5-04 #383
  it('a controlled failure in the second of two batches makes the aggregate FAIL with exit 1 though batch one passed', () => {
    const root = project({ 'tests/a.test.js': PASS2, 'tests/b.test.js': FAIL });
    const { status, summary } = cli(root, 'run', '--batch-files', '1');
    expect(status).toBe(EXIT.FAIL);
    expect(summary.verdict).toBe('FAIL');
    expect(summary.batches).toMatchObject({ planned: 2, completed: 2, notRun: [] });
    expect(summary.failedIds).toEqual(['tests/b.test.js > controlled failure']);
    expect(summary.fileResults['tests/a.test.js']).toMatchObject({ passed: 2, failed: 0, batchExit: 0 });
  });

  // V5-04 #384
  it('an expected skip is accounted while the executed membership equals the inventory exactly', () => {
    const root = project({ 'tests/a.test.js': PASS2, 'tests/b.test.js': SKIP });
    const { status, summary } = cli(root, 'run', '--batch-files', '1');
    expect(status).toBe(EXIT.PASS);
    expect(summary.counts).toMatchObject({ passed: 3, skipped: 1, failed: 0 });
    expect(summary.inventory).toMatchObject({ files: 2, tests: 3, idLevel: true });
    // executed membership = 3 listed cases + the 1 expected skip the runner reported; nothing listed went unreported
    expect(summary.reported).toBe(4);
    expect(summary.failedIds).toEqual([]);
    expect(summary.unaccounted).toEqual([]);
    expect(Object.keys(summary.fileResults).sort()).toEqual(['tests/a.test.js', 'tests/b.test.js']);
  });

  // V5-04 #185
  it('each batch carries its own genuine process exit and only exit 0 batches give pass evidence', () => {
    const root = project({ 'tests/a.test.js': PASS2, 'tests/b.test.js': FAIL });
    const { summary } = cli(root, 'run', '--batch-files', '1');
    expect(summary.fileResults['tests/a.test.js'].batchExit).toBe(0);
    expect(summary.fileResults['tests/b.test.js'].batchExit).toBe(1);
    const detail = Object.fromEntries(summary.batchDetail.map((b) => [b.index, b.complete]));
    expect(detail).toEqual({ 1: true, 2: true });
    const batchJson = JSON.parse(fs.readFileSync(path.join(root, summary.runDir, 'batch-002', 'batch.json'), 'utf8'));
    expect(batchJson).toMatchObject({ exitCode: 1, complete: true, resultCount: 1 });
  });
});

describe('grouping, interruption and recovery', () => {
  const ctxFor = (root, extra = []) => makeContext(parseArgs(['run', '--framework', 'vitest', '--batch-files', '1', ...extra]), root);
  const freshMem = async () => ({ ok: true, waitedMs: 0 });

  // V5-04 #184
  it('the run manifest keeps each batch grouping and the summary aggregates per batch without merging them', async () => {
    const root = project({ 'tests/a.test.js': PASS2, 'tests/b.test.js': SKIP, 'tests/c.test.js': PASS2 });
    const ctx = ctxFor(root);
    const out = await runSuite(ctx, 'vitest', { slots: false, waitForMemory: freshMem });
    const manifest = JSON.parse(fs.readFileSync(path.join(ctx.runDir, 'manifest.json'), 'utf8'));
    expect(manifest.batches.map((b) => b.files.length)).toEqual([1, 1, 1]);
    expect(manifest.batches.flatMap((b) => b.files).sort()).toEqual(['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js']);
    expect(out.batchDetail.map((b) => b.index)).toEqual(manifest.batches.map((b) => b.index));
    expect(manifest.batches.map((b) => b.cases)).toEqual(manifest.batches.map((b) => (b.files[0] === 'tests/b.test.js' ? 1 : 2)));
    const skipBatch = manifest.batches.find((b) => b.files[0] === 'tests/b.test.js').index;
    expect(out.counts.skipped).toBe(1);
    expect(out.batchDetail.find((b) => b.index === skipBatch).reported).toBe(2);
    expect(out.verdict).toBe('PASS');
  });

  // V5-04 #385
  it('an interrupted batch keeps the run INCOMPLETE with exit 2; a fresh rerun of the same plan recovers PASS', async () => {
    const root = project({ 'tests/a.test.js': PASS2, 'tests/b.test.js': PASS2 });
    const interrupt = async (ctx, adapter, batch) => {
      if (batch.index !== 2) return runBatch(ctx, adapter, batch);
      return { index: batch.index, files: batch.files, cases: batch.cases, complete: false, failureKind: 'killed-signal', error: 'signal SIGTERM', exitCode: null, signal: 'SIGTERM', results: [], fileErrors: [], silentFiles: batch.files, durationMs: 1, peakRss: null };
    };
    const broken = await runSuite(ctxFor(root), 'vitest', { slots: false, waitForMemory: freshMem, runBatch: interrupt });
    expect(broken).toMatchObject({ verdict: 'INCOMPLETE', exitCode: EXIT.INCOMPLETE });
    expect(broken.infraFailures).toHaveLength(1);
    expect(broken.infraFailures[0]).toMatchObject({ batch: 2, files: ['tests/b.test.js'], kind: 'killed-signal', error: 'signal SIGTERM' });
    expect(broken.fileResults['tests/a.test.js']).toMatchObject({ passed: 2, batchComplete: true });
    const again = await runSuite(ctxFor(root), 'vitest', { slots: false, waitForMemory: freshMem });
    expect(again).toMatchObject({ verdict: 'PASS', exitCode: EXIT.PASS });
  });

  // V5-04 #198
  it('constrained RAM before a batch defers the rest: never a pass, the remaining batches are named as not run', async () => {
    const root = project({ 'tests/a.test.js': PASS2, 'tests/b.test.js': PASS2 });
    let n = 0;
    const lowAfterFirst = async () => (n++ === 0 ? { ok: true, waitedMs: 0 } : { ok: false, waitedMs: 120000, freeMb: 50 });
    const out = await runSuite(ctxFor(root), 'vitest', { slots: false, waitForMemory: lowAfterFirst });
    expect(out.verdict).toBe('INCOMPLETE');
    expect(out.batches.notRun).toEqual([2]);
    expect(out.deferred).toMatch(/available memory 50 MB stayed below .* before batch 2; remaining batches not started/);
  });
});
