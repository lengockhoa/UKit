import { describe, it, expect } from 'vitest';
import { buildInventory, planBatches, verifyPlan, parseArgs, renderSummary, aggregate, updateHistory } from '../../template_project/.claude/ukit/index/test-batches.mjs';
import { ADAPTERS, parseJestLikeReport } from '../../template_project/.claude/ukit/index/test-batches-adapters.mjs';

const inv = (n) => buildInventory({ files: Array.from({ length: n }, (_, i) => `tests/unit/f${String(i).padStart(3, '0')}.test.js`), tests: null });
const ctx = (workers) => ({ root: '/nonexistent', extra: [], tmpDir: '/tmp', ...(workers ? { workers } : {}) });

describe('test-batches workers', () => {
  it('vitest adapter: workers 1 keeps --no-file-parallelism, workers 3 uses maxWorkers', () => {
    const a1 = ADAPTERS.vitest.batchCommand(ctx(1), ['a.js'], 'r.json').args;
    expect(a1).toContain('--no-file-parallelism');
    expect(a1.some((x) => x.startsWith('--maxWorkers'))).toBe(false);
    expect(ADAPTERS.vitest.batchCommand(ctx(), ['a.js'], 'r.json').args).toContain('--no-file-parallelism');
    const a3 = ADAPTERS.vitest.batchCommand(ctx(3), ['a.js'], 'r.json').args;
    expect(a3).not.toContain('--no-file-parallelism');
    expect(a3).toContain('--maxWorkers=3');
    expect(a3).toContain('--minWorkers=1');
  });

  it('jest adapter: runInBand only when serial', () => {
    expect(ADAPTERS.jest.batchCommand(ctx(1), ['a.js'], 'r.json').args).toContain('--runInBand');
    const a3 = ADAPTERS.jest.batchCommand(ctx(3), ['a.js'], 'r.json').args;
    expect(a3).not.toContain('--runInBand');
    expect(a3).toContain('--maxWorkers=3');
  });

  it('parseArgs reads --workers and rejects bad values', () => {
    expect(parseArgs(['run', '--workers', '3']).workers).toBe(3);
    expect(parseArgs(['run']).workers).toBe(null);
    expect(parseArgs(['run', '--workers', '0']).errors.length).toBe(1);
  });

  it('scales files per batch and keeps workers=1 plan unchanged', () => {
    const i = inv(60);
    const serial = planBatches(i, { batchFiles: 10 });
    const par = planBatches(i, { batchFiles: 10, workers: 3 });
    expect(Math.max(...serial.map((b) => b.files.length))).toBe(10);
    expect(Math.max(...par.map((b) => b.files.length))).toBe(30);
    expect(serial.every((b) => b.workers === undefined)).toBe(true);
  });

  it.each([1, 3])('invariant: every file in exactly one batch (workers=%i)', (w) => {
    const i = inv(95);
    const history = { files: { 'tests/unit/f003.test.js': { isolatedPeakMb: 900, ms: 5000 }, 'tests/unit/f010.test.js': { isolatedPeakMb: 100, ms: 90000 }, 'tests/unit/f020.test.js': { isolatedPeakMb: 100, ms: 10 } } };
    expect(verifyPlan(i, planBatches(i, { batchFiles: 10, workers: w, history }))).toEqual({ missing: [], duplicated: [], extra: [] });
  });

  it('memory fallback: predicted top-N RSS above target splits batch', () => {
    const i = inv(6);
    const files = {};
    for (const f of i.files) files[f] = { isolatedPeakMb: 500, ms: 1000 };
    const plan = planBatches(i, { batchFiles: 10, workers: 3, history: { files }, targetBatchMb: 1536 });
    // three 500 MB files fit (1500 <= 1536); a fourth would make the top-3 sum equal 1500 still, so the cap is files not memory
    expect(plan.every((b) => b.files.length <= 30)).toBe(true);
    const heavy = {};
    for (const f of i.files) heavy[f] = { isolatedPeakMb: 700, ms: 1000 };
    const p2 = planBatches(i, { batchFiles: 10, workers: 3, history: { files: heavy }, targetBatchMb: 1536 });
    expect(p2.every((b) => b.files.length <= 2)).toBe(true);
    expect(verifyPlan(i, p2).missing).toEqual([]);
  });

  it('heavy files stay isolated and serial', () => {
    const i = inv(5);
    const plan = planBatches(i, { batchFiles: 10, workers: 3, history: { files: { [i.files[2]]: { isolatedPeakMb: 1200, ms: 100000 } } } });
    const solo = plan.find((b) => b.files.includes(i.files[2]));
    expect(solo.files).toEqual([i.files[2]]);
    expect(solo.solo).toBe(true);
    expect(solo.workers).toBe(1);
  });

  it('duration packing: long files share a batch (run concurrently), short files fill later batches', () => {
    const i = inv(8);
    const ms = [100, 90, 80, 70, 5, 5, 5, 5];
    const files = {};
    i.files.forEach((f, k) => { files[f] = { ms: ms[k] * 1000 }; });
    const plan = planBatches(i, { batchFiles: 10, workers: 3, history: { files } });
    expect(plan[0].files).toEqual([i.files[0], i.files[1], i.files[2]]);
    // Sequential cost = sum over batches of max(longest, sum/W): far below running each long file alone.
    const cost = plan.reduce((n, b) => { const xs = b.files.map((f) => files[f].ms); return n + Math.max(Math.max(...xs), xs.reduce((a, x) => a + x, 0) / 3); }, 0);
    expect(cost).toBeLessThan(200000);
    expect(verifyPlan(i, plan)).toEqual({ missing: [], duplicated: [], extra: [] });
  });

  it('summary records and prints workers', () => {
    const i = inv(1);
    const batches = [{ index: 1, files: i.files }];
    const s = aggregate({ inventory: i, batches, batchResults: [{ index: 1, files: i.files, complete: true, results: [], fileErrors: [] }], framework: 'vitest', workers: 3 });
    expect(s.workers).toBe(3);
    expect(renderSummary(s)).toContain('workers 3');
    expect(aggregate({ inventory: i, batches, batchResults: [], framework: 'vitest' }).workers).toBe(1);
  });

  it('case budget scales per worker so parallel batches are not capped at one worker share', () => {
    const files = Array.from({ length: 30 }, (_, i) => `tests/unit/c${i}.test.js`);
    const i = buildInventory({ files, tests: files.flatMap((f) => Array.from({ length: 20 }, (_, k) => ({ id: `${f} > t${k}`, file: f }))) });
    const serial = planBatches(i, { batchFiles: 10, workers: 1 });
    const par = planBatches(i, { batchFiles: 10, workers: 3 });
    expect(Math.max(...serial.map((b) => b.cases))).toBeLessThanOrEqual(100);
    expect(Math.max(...par.map((b) => b.cases))).toBeLessThanOrEqual(300);
    expect(par.length).toBeLessThan(serial.length);
    for (const plan of [serial, par]) {
      const v = verifyPlan(i, plan);
      expect([v.missing, v.duplicated, v.extra]).toEqual([[], [], []]);
    }
  });

  it('records per-file ms from multi-file reports into history (memory still single-file only)', () => {
    const rep = parseJestLikeReport('/r', ['a.test.js', 'b.test.js'], { testResults: [
      { name: '/r/a.test.js', startTime: 1000, endTime: 4000, assertionResults: [] },
      { name: '/r/b.test.js', startTime: 1000, endTime: 1500, assertionResults: [] },
    ] });
    expect(rep.fileMs).toEqual({ 'a.test.js': 3000, 'b.test.js': 500 });
    const h = updateHistory({ files: {} }, [{ complete: true, files: ['a.test.js', 'b.test.js'], fileMs: rep.fileMs, peakRss: 9e8 }]);
    expect(h.files['a.test.js'].ms).toBe(3000);
    expect(h.files['a.test.js'].isolatedPeakMb).toBeUndefined();
    const h2 = updateHistory(h, [{ complete: false, files: ['a.test.js'], fileMs: { 'a.test.js': 1 }, peakRss: 1 }]);
    expect(h2.files['a.test.js'].ms).toBe(3000);
  });
});
