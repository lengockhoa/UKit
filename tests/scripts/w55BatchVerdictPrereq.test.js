// V5-12 (faster verified completion): the batched suite runner never records a pass for a missing observation, names
// the exact prerequisite, keeps expected skips and aggregate outcome honest, and adds no duplicate work.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  aggregate, buildInventory, planBatches, verifyPlan, runSuite, runWithReuseGate, isolationPolicy, parseArgs, makeContext, EXIT,
} from '../../template_project/.claude/ukit/index/test-batches.mjs';

const MB = 1048576;
const roots = [];
afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });
const inv = buildInventory({
  files: ['a.py', 'b.py', 'c.py'],
  tests: [{ id: 'a.py::t1', file: 'a.py' }, { id: 'a.py::t2', file: 'a.py' }, { id: 'b.py::t', file: 'b.py' }, { id: 'c.py::t', file: 'c.py' }],
});
const batches = planBatches(inv, { batchFiles: 1 });
const ok = (index, files, results, extra = {}) => ({ index, files, complete: true, results, fileErrors: [], peakRss: 100 * MB, ...extra });
const r = (id, outcome) => ({ id, file: id.split('::')[0], outcome });
const allPass = () => [
  ok(1, ['a.py'], [r('a.py::t1', 'passed'), r('a.py::t2', 'skipped')]),
  ok(2, ['b.py'], [r('b.py::t', 'passed')]),
  ok(3, ['c.py'], [r('c.py::t', 'passed')]),
];

describe('V5-12 missing observations stay visible with an exact prerequisite', () => {
  // V5-12 #319
  // V5-12 #296
  // V5-12 #250
  it('a batch deferred for low memory makes the run INCOMPLETE with the exact condition to rerun', () => {
    const deferred = 'available memory 120 MB stayed below 200 MB for 120 s before batch 2; remaining batches not started — free memory and rerun';
    const s = aggregate({ inventory: inv, batches, batchResults: [allPass()[0]], deferred });
    expect(s.verdict).toBe('INCOMPLETE');
    expect(s.exitCode).toBe(EXIT.INCOMPLETE);
    expect(s.batches.notRun).toEqual([2, 3]);
    expect(s.deferred).toBe(deferred);
  });

  // V5-12 #273
  // V5-12 #258
  it('cases the runner never reported are listed as unaccounted and block a pass', () => {
    const s = aggregate({ inventory: inv, batches, batchResults: [allPass()[0], allPass()[1], ok(3, ['c.py'], [])] });
    expect(s.verdict).toBe('INCOMPLETE');
    expect(s.unaccounted).toEqual(['c.py::t']);
  });

  // V5-12 #287
  it('a single-file batch killed for memory is reported with the actual missing condition, never dropped', () => {
    const s = aggregate({ inventory: inv, batches, batchResults: [allPass()[0], allPass()[1], { ...ok(3, ['c.py'], []), complete: false, failureKind: 'killed-resource-exhaustion-suspected', error: 'signal SIGKILL' }] });
    expect(s.verdict).toBe('INCOMPLETE');
    expect(s.infraFailures).toHaveLength(1);
    expect(s.infraFailures[0]).toMatchObject({ batch: 3, files: ['c.py'], kind: 'killed-resource-exhaustion-suspected' });
    expect(s.infraFailures[0].note).toMatch(/smaller batches cannot fix this; the file itself needs \(or leaks\) that memory/);
  });

  // V5-12 #258
  it('an empty inventory is not a pass: nothing ran', () => {
    const empty = buildInventory({ files: [], tests: [] });
    const s = aggregate({ inventory: empty, batches: [], batchResults: [] });
    expect(s.verdict).toBe('INCOMPLETE');
    expect(s.warnings.join(' ')).toMatch(/nothing ran, so this is not a pass/);
  });

  // V5-12 #459
  // V5-12 #116
  it('a real run that is deferred for memory starts no batch and stores the reason in its summary', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w55-bv-'));
    roots.push(root);
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"fx","type":"module"}\n');
    fs.writeFileSync(path.join(root, 'vitest.config.js'), 'export default {};\n');
    fs.mkdirSync(path.join(root, 'tests'));
    fs.writeFileSync(path.join(root, 'tests', 'a.test.js'), "import { it, expect } from 'vitest';\nit('one', () => expect(1).toBe(1));\n");
    fs.symlinkSync(path.resolve('node_modules'), path.join(root, 'node_modules'));
    const ctx = makeContext(parseArgs(['run', '--framework', 'vitest', '--root', root, '--critical-free-mb', '200']), root);
    const ran = [];
    const s = await runSuite(ctx, 'vitest', {
      slots: false, leaseWorkers: () => null,
      waitForMemory: async () => ({ ok: false, waitedMs: 120_000, freeMb: 90 }),
      runBatch: async (c, a, b) => { ran.push(b.index); return ok(b.index, b.files, []); },
    });
    expect(ran).toEqual([]);
    expect(s.verdict).toBe('INCOMPLETE');
    expect(s.deferred).toBe('available memory 90 MB stayed below 200 MB for 120 s before batch 1; remaining batches not started — free memory and rerun');
    const stored = JSON.parse(fs.readFileSync(path.join(ctx.runDir, 'summary.json'), 'utf8'));
    expect(stored.deferred).toBe(s.deferred);
    expect(JSON.parse(fs.readFileSync(path.join(ctx.runDir, 'manifest.json'), 'utf8')).files.map((x) => x.split('/').slice(-2).join('/'))).toEqual(['tests/a.test.js']);
  }, 60_000);
});

describe('V5-12 aggregate outcome, expected skips and duplicates', () => {
  // V5-12 #244
  // V5-12 #304
  // V5-12 #203
  it('an expected skip is accounted and keeps PASS; the aggregate counts each outcome once', () => {
    const s = aggregate({ inventory: inv, batches, batchResults: allPass() });
    expect(s.verdict).toBe('PASS');
    expect(s.counts).toMatchObject({ passed: 3, skipped: 1, failed: 0 });
    expect(s.reported).toBe(4);
  });

  // V5-12 #265
  // V5-12 #257
  // V5-12 #409
  it('a re-reported id never double counts and never hides a failure', () => {
    const twice = [ok(1, ['a.py'], [r('a.py::t1', 'failed'), r('a.py::t1', 'passed'), r('a.py::t2', 'passed')]), allPass()[1], allPass()[2]];
    const s = aggregate({ inventory: inv, batches, batchResults: twice });
    expect(s.counts.passed).toBe(3);
    expect(s.counts.failed).toBe(1);
    expect(s.failedIds).toEqual(['a.py::t1']);
    expect(s.verdict).toBe('FAIL');
  });

  // V5-12 #284
  // V5-12 #67
  it('fail-fast stops on a failure, lists the cancelled files and is never green', () => {
    const s = aggregate({ inventory: inv, batches, batchResults: [ok(1, ['a.py'], [r('a.py::t1', 'failed'), r('a.py::t2', 'passed')])], failFast: true });
    expect(s.verdict).toBe('FAIL');
    expect(s.failFast).toEqual({ stoppedAfterBatch: 1, notRunBatches: [2, 3], notRunFiles: ['b.py', 'c.py'] });
  });

  // V5-12 #302
  // V5-12 #280
  it('the planned batches cover the same suite membership exactly once', () => {
    for (const bf of [1, 2, 3]) expect(verifyPlan(inv, planBatches(inv, { batchFiles: bf }))).toEqual({ missing: [], duplicated: [], extra: [] });
    expect(verifyPlan(inv, [{ index: 1, files: ['a.py', 'b.py'] }]).missing).toEqual(['c.py']);
  });

  // V5-12 #163
  // V5-12 #166
  it('a clean reused-worker batch runs once; an unclean one gets exactly one fresh confirmation run', async () => {
    const res = (o = {}) => ({ index: 1, files: ['a'], complete: true, fileErrors: [], silentFiles: [], results: [{ id: 'a > x', outcome: 'passed' }], peakRss: MB, ...o });
    const ctx = { persistentWorkers: true }; const adapter = { name: 'vitest', reuseArgs: () => [] };
    const calls = []; const worker = { actions: 0, dirty: false, fallbacks: [], reusedBatches: 0 };
    await runWithReuseGate(ctx, adapter, { index: 1, files: ['a'], reuse: true }, worker, { runBatch: async (c) => { calls.push(c.reuse); return res(); } });
    expect(calls).toEqual([true]);
    const calls2 = [];
    await runWithReuseGate(ctx, adapter, { index: 2, files: ['a'], reuse: true }, worker, { runBatch: async (c) => { calls2.push(c.reuse); return res({ results: [{ id: 'a > x', outcome: 'failed' }] }); } });
    expect(calls2).toEqual([true, false]);
    expect(worker.fallbacks[0].reason).toBe('reused batch not clean; fresh process confirms the same outcome');
  });

  // V5-12 #204
  it('isolation stays fresh-process unless both the adapter manifest and measured evidence allow reuse', () => {
    expect(isolationPolicy('vitest').mode).toBe('fresh-process-batch');
    expect(isolationPolicy('unknown-fw').reasons[0]).toMatch(/no capability manifest for unknown-fw/);
    expect(isolationPolicy('vitest', { evidence: { decision: { persistentReuse: false, reason: 'order dependent' } } }).reasons.join(' ')).toMatch(/bench evidence rejects reuse: order dependent/);
  });
});
