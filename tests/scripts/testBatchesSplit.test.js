import { describe, it, expect } from 'vitest';
import {
  buildInventory, planBatches, verifyPlan, oversizedFiles, classifyFailure, parseTimeTermination, aggregate, parseArgs, BUDGETS,
} from '../../template_project/.claude/ukit/index/test-batches.mjs';
import { ADAPTERS } from '../../template_project/.claude/ukit/index/test-batches-adapters.mjs';

// Pure planning/verdict units — no processes. Real-process scenarios live in testBatchesScenarios.test.js.
const inv = (spec) => {
  const tests = [];
  for (const [file, n] of Object.entries(spec)) for (let i = 0; i < n; i += 1) tests.push({ id: `${file}::test_c[${i}]`, file });
  return buildInventory({ files: Object.keys(spec), tests });
};

describe('test-batches id-level split of oversized files', () => {
  it('is off by default: an oversized file stays one whole-file batch', () => {
    const i = inv({ 'tests/unit/test_big.py': 250, 'tests/unit/test_small.py': 5 });
    const batches = planBatches(i);
    expect(batches.some((b) => b.selectors)).toBe(false);
    expect(batches.find((b) => b.files.includes('tests/unit/test_big.py')).cases).toBe(250);
  });

  it('splits into consecutive id chunks within the batch cap; every id exactly once', () => {
    const i = inv({ 'tests/unit/test_big.py': 250, 'tests/unit/test_small.py': 5 });
    const batches = planBatches(i, { splitOversized: true });
    const parts = batches.filter((b) => b.selectors);
    expect(parts).toHaveLength(3);
    expect(parts.every((b) => b.cases <= BUDGETS.unit.batch)).toBe(true);
    expect(parts.map((b) => b.split)).toEqual([{ part: 1, of: 3 }, { part: 2, of: 3 }, { part: 3, of: 3 }]);
    expect(parts.flatMap((b) => b.selectors)).toEqual(i.ids.filter((id) => id.startsWith('tests/unit/test_big.py')));
    expect(verifyPlan(i, batches)).toEqual({ missing: [], duplicated: [], extra: [] });
  });

  it('never splits a file that is within its per-file budget, even under a small --batch-size', () => {
    const i = inv({ 'tests/unit/test_mid.py': 30 });
    const batches = planBatches(i, { splitOversized: true, batchCases: 10 });
    expect(batches.some((b) => b.selectors)).toBe(false);
    expect(batches).toHaveLength(1);
    expect(verifyPlan(i, batches)).toEqual({ missing: [], duplicated: [], extra: [] });
  });

  it('verifyPlan catches a dropped id and a file planned both whole and split', () => {
    const i = inv({ 'tests/unit/test_big.py': 250 });
    const batches = planBatches(i, { splitOversized: true });
    const lost = batches.map((b, k) => (k === 0 ? { ...b, selectors: b.selectors.slice(1) } : b));
    expect(verifyPlan(i, lost).missing).toEqual(['tests/unit/test_big.py::test_c[0]']);
    const both = [...batches, { index: 99, files: ['tests/unit/test_big.py'], cases: 250 }];
    expect(verifyPlan(i, both).duplicated).toContain('tests/unit/test_big.py');
  });

  it('only adapters that select single ids opt in; flag parses', () => {
    expect(ADAPTERS.pytest.selectsIds).toBe(true);
    expect(ADAPTERS.vitest.selectsIds).toBeUndefined();
    expect(ADAPTERS.jest.selectsIds).toBeUndefined();
    expect(parseArgs(['run', '--split-oversized']).splitOversized).toBe(true);
  });
});

describe('test-batches oversized report and failure classes', () => {
  it('reports collected (parametrize-expanded) counts over the category budget, biggest first, with exceptions', () => {
    const i = inv({ 'tests/unit/test_a.py': 41, 'tests/api/test_b.py': 30, 'tests/unit/test_ok.py': 40 });
    const out = oversizedFiles(i, BUDGETS, { exceptions: { 'tests/api/test_b.py': 'one fixture lifecycle' } });
    expect(out).toEqual([
      { file: 'tests/unit/test_a.py', category: 'unit', cases: 41, budget: 40, exception: null },
      { file: 'tests/api/test_b.py', category: 'app-heavy', cases: 30, budget: 10, exception: 'one fixture lifecycle' },
    ]);
  });

  it('separates timeout, OOM-style kill, other signals and missing reports from assertion failures', () => {
    expect(classifyFailure({ timedOut: true, signal: 'SIGKILL' })).toBe('timeout');
    expect(classifyFailure({ signal: 'SIGKILL' })).toBe('killed-resource-exhaustion-suspected');
    expect(classifyFailure({ code: 137 })).toBe('killed-resource-exhaustion-suspected');
    expect(classifyFailure({ signal: 'SIGSEGV' })).toBe('killed-SIGSEGV');
    expect(classifyFailure({ code: 0 }, { ok: false })).toBe('no-report');
    expect(classifyFailure({ error: 'ENOENT' })).toBe('spawn-error');
    expect(classifyFailure({ signal: 'unknown' })).toBe('killed-by-signal-unknown');
    expect(parseTimeTermination('Command terminated by signal 9\n')).toEqual({ signal: 'SIGKILL' });
    expect(parseTimeTermination('time: command terminated abnormally\n')).toEqual({ signal: 'unknown' });
    expect(parseTimeTermination('real 0.1\n')).toBeNull();
  });

  it('a single-file batch killed for memory is INCOMPLETE with a "batching cannot fix this" note, never PASS', () => {
    const i = inv({ 'tests/unit/test_huge.py': 2, 'tests/unit/test_ok.py': 1 });
    const batches = [{ index: 1, files: ['tests/unit/test_huge.py'] }, { index: 2, files: ['tests/unit/test_ok.py'] }];
    const s = aggregate({
      inventory: i, batches,
      batchResults: [
        { index: 1, files: ['tests/unit/test_huge.py'], complete: false, failureKind: 'killed-resource-exhaustion-suspected', error: 'exit null signal SIGKILL', results: [] },
        { index: 2, files: ['tests/unit/test_ok.py'], complete: true, results: [{ id: 'tests/unit/test_ok.py::test_c[0]', outcome: 'passed' }] },
      ],
    });
    expect(s.verdict).toBe('INCOMPLETE');
    expect(s.unaccounted).toHaveLength(2);
    expect(s.infraFailures).toHaveLength(1);
    expect(s.infraFailures[0].kind).toBe('killed-resource-exhaustion-suspected');
    expect(s.infraFailures[0].note).toMatch(/smaller batches cannot fix this/);
    expect(s.counts.failed).toBe(0);
  });
});
