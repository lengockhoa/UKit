import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, it, expect } from 'vitest';
import { buildInventory, planBatches, verifyPlan, parseArgs, renderSummary, aggregate, updateHistory } from '../../template_project/.claude/ukit/index/test-batches.mjs';
import { ADAPTERS, parseJestLikeReport } from '../../template_project/.claude/ukit/index/test-batches-adapters.mjs';

const inv = (n) => buildInventory({ files: Array.from({ length: n }, (_, i) => `tests/unit/f${String(i).padStart(3, '0')}.test.js`), tests: null });
const ctx = (workers) => ({ root: '/nonexistent', extra: [], tmpDir: '/tmp', ...(workers ? { workers } : {}) });

const RUNNER = fileURLToPath(new URL('../../template_project/.claude/ukit/index/test-batches.mjs', import.meta.url));
const made = [];
afterEach(() => { while (made.length) fs.rmSync(made.pop(), { recursive: true, force: true }); });
/** A project whose vitest is of the given version and, like the real one, stops at an option it does not know. */
function withVitest(version) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-vitest-major-')); made.push(root);
  const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), text); };
  put('package.json', '{"name":"p","version":"1.0.0","devDependencies":{"vitest":"*"},"scripts":{"test":"vitest run"}}');
  put('a.test.js', ''); put('b.test.js', '');
  put('node_modules/vitest/package.json', JSON.stringify({ name: 'vitest', version }));
  put('node_modules/vitest/vitest.mjs', `import fs from 'node:fs'; import path from 'node:path';
const a = process.argv.slice(2); const files = ['a.test.js', 'b.test.js'].map((f) => path.resolve(f));
if (a[0] === '--version') { console.log('vitest/${version}'); process.exit(0); }
const out = (n) => a.find((x) => x.startsWith(n + '='))?.slice(n.length + 1);
if (a[0] === 'list') { fs.writeFileSync(out('--json'), JSON.stringify(files.map((file) => (a.includes('--filesOnly') ? { file } : { file, name: 'ok' })))); process.exit(0); }
const gone = a.find((x) => /^--(${Number(version.split('.')[0]) >= 4 ? 'minWorkers|poolOptions' : 'no-such'})/.test(x));
if (gone) { console.error('CACError: Unknown option \`' + gone.split('=')[0] + '\`'); process.exit(1); }
fs.writeFileSync('args.json', JSON.stringify(a));
fs.writeFileSync(out('--outputFile'), JSON.stringify({ testResults: files.filter((f) => a.some((x) => path.resolve(x) === f)).map((name) => ({ name, status: 'passed', assertionResults: [{ fullName: 'ok', title: 'ok', ancestorTitles: [], status: 'passed', duration: 1 }] })) }));
`);
  return { root, run: (...more) => { const r = spawnSync(process.execPath, [RUNNER, 'run', '--json', '--root', root, '--workers', '2', ...more], { cwd: root, encoding: 'utf8', timeout: 60_000 }); try { return JSON.parse(r.stdout); } catch { throw new Error(r.stdout + r.stderr); } } };
}

describe('test-batches workers', () => {
  it('vitest 4 lost --minWorkers and --poolOptions: a run with two workers starts there, and older versions keep them', () => {
    for (const [version, min] of [['4.1.12', false], ['3.2.0', true]]) {
      const p = withVitest(version); expect(p.run().verdict, version).toBe('PASS');
      const args = JSON.parse(fs.readFileSync(path.join(p.root, 'args.json'), 'utf8'));
      expect(args).toContain('--maxWorkers=2'); expect(args.includes('--minWorkers=1'), version).toBe(min);
      const reuse = ADAPTERS.vitest.batchCommand({ ...ctx(2), root: p.root, reuse: true }, ['a.test.js'], 'r.json').args;
      if (min) expect(reuse).toEqual(expect.arrayContaining(ADAPTERS.vitest.reuseArgs));
      else { expect(reuse).toEqual(expect.arrayContaining(['--no-file-parallelism', '--pool=forks', '--no-isolate'])); expect(reuse.join(' ')).not.toMatch(/poolOptions|Workers/); }
    }
  }, 60_000);

  it('a runner that refuses to start is reported with its own words', () => {
    const p = withVitest('4.1.12'); const f = path.join(p.root, 'node_modules/vitest/vitest.mjs');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('minWorkers|', 'maxWorkers|'));
    const r = p.run(); expect(r.verdict).toBe('INCOMPLETE');
    expect(r.infraFailures[0].error).toBe('no JSON report written; the runner said: CACError: Unknown option `--maxWorkers`');
  }, 60_000);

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
