import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  buildInventory, classifyFile, planBatches, verifyPlan, parseArgs, resolveBudgets, BUDGETS, parseTimeRss, toMb, timeWrapper,
} from '../../template_project/.claude/ukit/index/test-batches.mjs';
import { ADAPTERS } from '../../template_project/.claude/ukit/index/test-batches-adapters.mjs';

// Synthetic inventory: `files` test files, file i holds (i % 7) + 1 cases (parametrized ids included).
function synthetic(files) {
  const tests = [];
  for (let i = 0; i < files; i += 1) {
    const file = `tests/unit/test_${String(i).padStart(4, '0')}.py`;
    for (let c = 0; c < (i % 7) + 1; c += 1) tests.push({ id: `${file}::test_case[${c}]`, file });
  }
  return { files: [...new Set(tests.map((t) => t.file))].reverse(), tests };
}

describe('test-batches planning', () => {
  it('partitions a large suite with no omitted or duplicated file and bounded batches', () => {
    const inv = buildInventory(synthetic(790));
    const batches = planBatches(inv, { batchFiles: 10 });
    expect(verifyPlan(inv, batches)).toEqual({ missing: [], duplicated: [], extra: [] });
    expect(batches.every((b) => b.files.length <= 10)).toBe(true);
    expect(batches.every((b) => b.cases <= BUDGETS.unit.batch)).toBe(true);
    const planned = batches.reduce((n, b) => n + b.cases, 0);
    expect(planned).toBe(inv.ids.length);
  });

  it('is deterministic regardless of discovery order', () => {
    const a = synthetic(50);
    const b = { files: [...a.files].reverse(), tests: a.tests };
    expect(planBatches(buildInventory(a))).toEqual(planBatches(buildInventory(b)));
  });

  it('counts parametrized ids and drops duplicate ids into the report instead of double counting', () => {
    const inv = buildInventory({ files: ['t.py'], tests: [{ id: 't.py::a[1]', file: 't.py' }, { id: 't.py::a[2]', file: 't.py' }, { id: 't.py::a[1]', file: 't.py' }] });
    expect(inv.ids).toEqual(['t.py::a[1]', 't.py::a[2]']);
    expect(inv.caseCounts.get('t.py')).toBe(2);
    expect(inv.duplicates).toEqual(['t.py::a[1]']);
  });

  it('keeps an oversized file whole in its own batch (never splits or drops it)', () => {
    const tests = Array.from({ length: 300 }, (_, i) => ({ id: `big.py::t${i}`, file: 'big.py' }));
    tests.push({ id: 'small.py::t', file: 'small.py' });
    const batches = planBatches(buildInventory({ files: ['big.py', 'small.py'], tests }));
    expect(batches.map((b) => b.files)).toEqual([['big.py'], ['small.py']]);
  });

  it('runs e2e and measured-heavy files solo; file-level inventories still batch by file count', () => {
    const inv = buildInventory({ files: ['tests/e2e/login.spec.ts', 'a.test.js', 'b.test.js', 'c.test.js'], tests: null });
    expect(inv.ids).toBeNull();
    const history = { files: { 'b.test.js': { isolatedPeakMb: 900 } } };
    const batches = planBatches(inv, { batchFiles: 5, history });
    expect(batches.find((b) => b.files.includes('tests/e2e/login.spec.ts')).files).toHaveLength(1);
    expect(batches.find((b) => b.files.includes('b.test.js')).solo).toBe(true);
    expect(verifyPlan(inv, batches).missing).toEqual([]);
  });

  it('classifies by path and honours project category overrides', () => {
    expect(classifyFile('tests/api/test_users.py')).toBe('app-heavy');
    expect(classifyFile('tests/integration/test_db.py')).toBe('integration');
    expect(classifyFile('tests/e2e/checkout.spec.ts')).toBe('e2e');
    expect(classifyFile('tests/test_math.py')).toBe('unit');
    expect(classifyFile('tests/svc/test_x.py', { categories: { 'app-heavy': ['tests/svc/'] } })).toBe('app-heavy');
    expect(resolveBudgets({ budgets: { unit: { file: 55 } } }).unit).toEqual({ file: 55, batch: 100 });
  });

  it('parses args strictly and passes framework args after --', () => {
    const a = parseArgs(['run', '--batch-size', '50', '--guard', 'data', '--', '-k', 'smoke']);
    expect(a).toMatchObject({ mode: 'run', batchCases: 50, guard: ['data'], extra: ['-k', 'smoke'], errors: [] });
    expect(parseArgs(['run', '--batch-size', '0']).errors).toHaveLength(1);
    expect(parseArgs(['detect-leaks']).errors[0]).toMatch(/--file/);
    expect(parseArgs(['--framework', 'mocha']).errors[0]).toMatch(/pytest, vitest, jest/);
  });

  it.skipIf(process.platform === 'win32')('takes pytest cases from the collection report, never from what the collected code prints', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-collect-'));
    const python = path.join(dir, 'python'); // stands in for `python -m pytest --collect-only`
    const collected = (report) => fs.writeFileSync(python, `#!${process.execPath}\nconsole.log('b.py::printed_by_a_module\\n\\n9 tests collected in 0.01s');\n${report ? `require('fs').writeFileSync(process.env.UKIT_COLLECT_REPORT, ${JSON.stringify(JSON.stringify(report))});` : ''}\n`, { mode: 0o755 });
    try {
      collected({ version: '8.0.0', plugins: [], files: ['a.py', 'empty.py'], tests: [{ id: 'a.py::t[1]' }, { id: 'a.py::t[2]' }] });
      const found = ADAPTERS.pytest.discover({ root: dir, python, extra: [], tmpDir: dir });
      expect(found).toMatchObject({ ok: true, version: '8.0.0', files: ['a.py', 'empty.py'] });
      expect(found.tests.map((t) => [t.id, t.file])).toEqual([['a.py::t[1]', 'a.py'], ['a.py::t[2]', 'a.py']]);
      collected(null); // stopped before the end: the printed summary does not stand in for a report
      expect(ADAPTERS.pytest.discover({ root: dir, python, extra: [], tmpDir: dir })).toMatchObject({ ok: false, error: expect.stringMatching(/collection failed/) });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('test-batches RSS units', () => {
  it('reads macOS /usr/bin/time -l as bytes and GNU time -v as KiB; unknown stays null', () => {
    expect(parseTimeRss('  1048576  maximum resident set size', 'darwin')).toBe(1048576);
    expect(parseTimeRss('\tMaximum resident set size (kbytes): 2048', 'linux')).toBe(2048 * 1024);
    expect(parseTimeRss('nothing here', 'linux')).toBeNull();
    expect(toMb(null)).toBeNull();
    expect(toMb(5 * 1048576)).toBe(5);
  });

  it('picks the platform wrapper and reports Windows as unmeasured by time', () => {
    expect(timeWrapper('darwin', () => true)).toEqual({ cmd: '/usr/bin/time', flag: '-l' });
    expect(timeWrapper('linux', () => true)).toEqual({ cmd: '/usr/bin/time', flag: '-v' });
    expect(timeWrapper('win32', () => true)).toBeNull();
    expect(timeWrapper('linux', () => false)).toBeNull();
  });
});
