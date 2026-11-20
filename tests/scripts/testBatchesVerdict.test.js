import { describe, it, expect } from 'vitest';
import {
  aggregate, buildInventory, planBatches, rssGrowthWarnings, waitForMemory, analyzeSeries, EXIT,
} from '../../template_project/.claude/ukit/index/test-batches.mjs';

const MB = 1048576;
const inv = buildInventory({
  files: ['a.py', 'b.py', 'c.py'],
  tests: [{ id: 'a.py::t1', file: 'a.py' }, { id: 'a.py::t2', file: 'a.py' }, { id: 'b.py::t', file: 'b.py' }, { id: 'c.py::t', file: 'c.py' }],
});
const batches = planBatches(inv, { batchFiles: 1 });
const ok = (index, files, results, extra = {}) => ({ index, files, complete: true, results, fileErrors: [], peakRss: 100 * MB, ...extra });
const r = (id, outcome) => ({ id, file: id.split('::')[0], outcome });

describe('test-batches verdict', () => {
  it('PASS only when every inventory id is reported and nothing failed', () => {
    const s = aggregate({ inventory: inv, batches, batchResults: [
      ok(1, ['a.py'], [r('a.py::t1', 'passed'), r('a.py::t2', 'skipped')]),
      ok(2, ['b.py'], [r('b.py::t', 'xfailed')]),
      ok(3, ['c.py'], [r('c.py::t', 'passed')]),
    ] });
    expect(s.verdict).toBe('PASS');
    expect(s.exitCode).toBe(EXIT.PASS);
    expect(s.counts).toMatchObject({ passed: 2, skipped: 1, xfailed: 1 });
  });

  it('collects failures and setup errors from every batch, not just the last', () => {
    const s = aggregate({ inventory: inv, batches, batchResults: [
      ok(1, ['a.py'], [r('a.py::t1', 'failed'), r('a.py::t2', 'passed')]),
      ok(2, ['b.py'], [r('b.py::t', 'error')]),
      ok(3, ['c.py'], [r('c.py::t', 'passed')]),
    ] });
    expect(s.verdict).toBe('FAIL');
    expect(s.failedIds).toEqual(['a.py::t1', 'b.py::t']);
  });

  it('a crashed batch makes the run INCOMPLETE even if the last batch passed', () => {
    const s = aggregate({ inventory: inv, batches, batchResults: [
      ok(1, ['a.py'], [r('a.py::t1', 'passed')]),
      { ...ok(2, ['b.py'], []), complete: false, error: 'signal SIGKILL' },
      ok(3, ['c.py'], [r('c.py::t', 'passed')]),
    ] });
    expect(s.verdict).toBe('INCOMPLETE');
    expect(s.unaccounted).toEqual(['a.py::t2', 'b.py::t']);
    expect(s.batches.incomplete).toEqual([2]);
  });

  it('batches never started (memory deferral) are INCOMPLETE, never green', () => {
    const s = aggregate({ inventory: inv, batches, deferred: 'low memory', batchResults: [ok(1, ['a.py'], [r('a.py::t1', 'passed'), r('a.py::t2', 'passed')])] });
    expect(s.verdict).toBe('INCOMPLETE');
    expect(s.batches.notRun).toEqual([2, 3]);
  });

  it('a changed guarded path is UNSAFE and outranks a pass', () => {
    const all = [ok(1, ['a.py'], [r('a.py::t1', 'passed'), r('a.py::t2', 'passed')]), ok(2, ['b.py'], [r('b.py::t', 'passed')]), ok(3, ['c.py'], [r('c.py::t', 'passed')])];
    const s = aggregate({ inventory: inv, batches, batchResults: all, guard: { roots: ['data'], changed: ['data/auth.db modified'] } });
    expect(s.verdict).toBe('UNSAFE');
    expect(s.exitCode).toBe(EXIT.UNSAFE);
  });

  it('heavy batches are flagged without changing a passing verdict; multi-file peaks are not pinned on one file', () => {
    const inv2 = buildInventory({ files: ['a.py', 'b.py'], tests: [{ id: 'a.py::t', file: 'a.py' }, { id: 'b.py::t', file: 'b.py' }] });
    const b2 = planBatches(inv2, { batchFiles: 2 });
    const s = aggregate({ inventory: inv2, batches: b2, heavyMb: 1024, batchResults: [ok(1, ['a.py', 'b.py'], [r('a.py::t', 'passed'), r('b.py::t', 'passed')], { peakRss: 2400 * MB })] });
    expect(s.verdict).toBe('PASS');
    expect(s.maxBatchRssMb).toBe(2400);
    expect(s.heavy[0]).toMatchObject({ batch: 1, files: ['a.py', 'b.py'] });
    expect(s.heavy[0].file).toBeUndefined();
  });

  it('file-level inventories (jest) require every file in a completed batch', () => {
    const fl = buildInventory({ files: ['x.test.js', 'y.test.js'], tests: null });
    const fb = planBatches(fl, { batchFiles: 1 });
    const s = aggregate({ inventory: fl, batches: fb, batchResults: [ok(1, ['x.test.js'], [r('x.test.js > t', 'passed')]), { ...ok(2, ['y.test.js'], []), complete: false }] });
    expect(s.verdict).toBe('INCOMPLETE');
    expect(s.unaccountedFiles).toEqual(['y.test.js']);
  });

  it('a file-level framework error (import crash) fails the run', () => {
    const fl = buildInventory({ files: ['x.test.js'], tests: null });
    const s = aggregate({ inventory: fl, batches: planBatches(fl), batchResults: [{ ...ok(1, ['x.test.js'], []), fileErrors: [{ file: 'x.test.js', message: 'boom' }] }] });
    expect(s.verdict).toBe('FAIL');
  });
});

describe('test-batches resource signals', () => {
  it('warns on batch-peak drift only for a real sustained rise', () => {
    const mk = (mbs) => mbs.map((m, i) => ({ index: i + 1, peakRss: m * MB }));
    expect(rssGrowthWarnings(mk([300, 310, 305, 300]))).toEqual([]);
    expect(rssGrowthWarnings(mk([300, 320, 900, 1200]))[0].kind).toBe('batch-peak-drift');
  });

  it('bounded memory wait: resumes when memory recovers, gives up (no infinite loop) otherwise', async () => {
    let t = 0;
    const clock = { now: () => t, sleep: async (ms) => { t += ms; } };
    const seq = [100, 100, 900];
    expect((await waitForMemory({ criticalFreeMb: 500, maxWaitMs: 60_000, pollMs: 1000, probe: () => seq.shift(), ...clock })).ok).toBe(true);
    t = 0;
    const res = await waitForMemory({ criticalFreeMb: 500, maxWaitMs: 5000, pollMs: 1000, probe: () => 10, ...clock });
    expect(res.ok).toBe(false);
    expect(res.waitedMs).toBe(5000);
    expect((await waitForMemory({ criticalFreeMb: 500, maxWaitMs: 0, pollMs: 1, probe: () => null, ...clock })).ok).toBe(true);
  });

  it('separates warm-up from continued in-process growth', () => {
    const flat = [100, 140, 150, 150, 150, 150, 150, 150].map((m) => m * MB);
    const leak = [100, 140, 180, 220, 260, 300, 340, 380].map((m) => m * MB);
    expect(analyzeSeries(flat).verdict).toBe('warmup-then-flat');
    expect(analyzeSeries(leak).verdict).toBe('likely-unbounded-growth');
    expect(analyzeSeries([1, 2]).verdict).toBe('insufficient-samples');
  });
});
