import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileAffinity, buildAffinity, planBatches, buildInventory, verifyPlan, runWithReuseGate, isolationPolicy } from '../../template_project/.claude/ukit/index/test-batches.mjs';

let dir;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tb-aff-'));
  const w = (f, t) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); };
  w('vitest.config.js', 'export default {}');
  w('tests/helpers.js', 'export const h = 1;');
  w('tests/a.test.js', "import { h } from './helpers.js';\nit('a', () => {});");
  w('tests/b.test.js', "import { h } from './helpers.js';\nit('b', () => {});");
  w('tests/c.test.js', "it('c', () => {});");
  w('tests/d.test.js', "import { h } from './helpers.js';\nprocess.chdir('/');\nit('d', () => {});");
  w('tests/e.test.js', "it('e', () => {});");
});
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const FILES = ['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js', 'tests/d.test.js', 'tests/e.test.js'];
const inv = () => buildInventory({ files: FILES, tests: null });

describe('fileAffinity', () => {
  it('groups files by shared helper imports and detects global-state risk', () => {
    const a = fileAffinity(dir, 'tests/a.test.js');
    expect(a.helpers).toEqual(['tests/helpers.js']);
    expect(a.scope).toBe('.');
    expect(fileAffinity(dir, 'tests/b.test.js').key).toBe(a.key);
    expect(fileAffinity(dir, 'tests/c.test.js').key).not.toBe(a.key);
    expect(fileAffinity(dir, 'tests/d.test.js').risky).toBe(true);
    expect(a.risky).toBe(false);
  });
});

describe('planBatches with affinity', () => {
  const plan = (opts) => planBatches(inv(), { batchFiles: 10, affinity: buildAffinity(dir, FILES), ...opts });

  it('co-schedules shared-fixture files, is deterministic and coverage-complete', () => {
    const p1 = plan({});
    const p2 = planBatches(inv(), { batchFiles: 10, affinity: buildAffinity(dir, [...FILES].reverse()) });
    expect(p1.map((b) => b.files)).toEqual(p2.map((b) => b.files));
    const together = p1.find((b) => b.files.includes('tests/a.test.js'));
    expect(together.files).toContain('tests/b.test.js');
    expect(together.files).not.toContain('tests/c.test.js');
    const check = verifyPlan(inv(), p1);
    expect([check.missing, check.duplicated, check.extra]).toEqual([[], [], []]);
    expect(p1.flatMap((b) => b.files).sort()).toEqual([...FILES].sort());
  });

  it('keeps risky files out of shared batches and isolated when persistent', () => {
    const p = plan({ persistent: true });
    const d = p.find((b) => b.files.includes('tests/d.test.js'));
    expect(d.files).toEqual(['tests/d.test.js']);
    expect(d.reuse).toBeUndefined();
    expect(p.filter((b) => b.reuse).length).toBeGreaterThan(0);
  });

  it('without affinity the plan is unchanged and has no reuse flags', () => {
    const p = planBatches(inv(), { batchFiles: 10 });
    expect(p).toHaveLength(1);
    expect(p[0].reuse).toBeUndefined();
  });
});

describe('runWithReuseGate', () => {
  const adapter = { name: 'vitest', reuseArgs: ['x'] };
  const fresh = () => ({ actions: 0, dirty: false, fallbacks: [], reusedBatches: 0 });
  const ok = () => ({ index: 1, files: ['f'], complete: true, fileErrors: [], silentFiles: [], results: [{ outcome: 'passed' }], peakRss: null });
  const bad = () => ({ ...ok(), results: [{ outcome: 'failed' }] });
  const mk = (seq) => { const calls = []; return { calls, runBatch: async (c) => { calls.push(c.reuse === true); return seq[calls.length - 1](); } }; };
  const batch = { index: 1, files: ['f'], reuse: true };

  it('uses the reused result when clean', async () => {
    const worker = fresh();
    const d = mk([ok]);
    const r = await runWithReuseGate({ persistentWorkers: true }, adapter, batch, worker, d);
    expect(d.calls).toEqual([true]);
    expect(r.complete).toBe(true);
    expect(worker.dirty).toBe(false);
  });

  it('recycles on contamination: fresh rerun is authoritative and worker is retired', async () => {
    const worker = fresh();
    const d = mk([bad, ok, ok]);
    const r = await runWithReuseGate({ persistentWorkers: true }, adapter, batch, worker, d);
    expect(d.calls).toEqual([true, false]);
    expect(r.results[0].outcome).toBe('passed');
    expect(worker.dirty).toBe(true);
    await runWithReuseGate({ persistentWorkers: true }, adapter, { ...batch, index: 2 }, worker, d);
    expect(d.calls).toEqual([true, false, false]); // retired worker: later batches run fresh
  });

  it('a genuine failure stays a failure (fresh confirms) and does not retire the worker', async () => {
    const worker = fresh();
    const d = mk([bad, bad]);
    const r = await runWithReuseGate({ persistentWorkers: true }, adapter, batch, worker, d);
    expect(r.results[0].outcome).toBe('failed');
    expect(worker.dirty).toBe(false);
  });

  it('flag off or unmarked batch runs a single fresh process', async () => {
    const d = mk([ok, ok]);
    await runWithReuseGate({ persistentWorkers: false }, adapter, batch, fresh(), d);
    await runWithReuseGate({ persistentWorkers: true }, adapter, { index: 1, files: ['f'] }, fresh(), d);
    expect(d.calls).toEqual([false, false]);
  });

  it('policy: default fresh, opt-in persistent only for adapters with reuseArgs', () => {
    expect(isolationPolicy('vitest').mode).toBe('fresh-process-batch');
    expect(isolationPolicy('vitest', { persistent: true }).mode).toBe('persistent-reuse');
    expect(isolationPolicy('pytest', { persistent: true }).mode).toBe('fresh-process-batch');
  });
});
