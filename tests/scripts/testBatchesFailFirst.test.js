// @test-size small
import { describe, it, expect } from 'vitest';
import { buildInventory, planBatches, verifyPlan, updateHistory, parseArgs, parseFocus, priorityTiers, aggregate, failFirstSummary } from '../../template_project/.claude/ukit/index/test-batches.mjs';

const mk = (names) => buildInventory({ files: names, tests: names.map((f) => ({ id: `${f}::t`, file: f })) });
const names = ['tests/a/1.py', 'tests/a/2.py', 'tests/b/1.py', 'tests/b/2.py', 'tests/c/1.py', 'tests/c/2.py'];
const hist = (failed) => ({ files: Object.fromEntries(failed.map((f) => [f, { failed: true }])) });

describe('test-batches fail-first planning', () => {
  it('moves the batch with a last-failed file to the front and puts it first in the batch', () => {
    const inv = mk(names);
    const batches = planBatches(inv, { batchFiles: 2, history: hist(['tests/c/2.py']) });
    expect(batches[0].files[0]).toBe('tests/c/2.py');
    expect(batches.map((b) => b.index)).toEqual(batches.map((_, i) => i + 1));
    expect(verifyPlan(inv, batches)).toEqual({ missing: [], duplicated: [], extra: [] });
  });

  it('places area-mates right after failed files, before other files', () => {
    const batches = planBatches(mk(names), { batchFiles: 6, history: hist(['tests/b/2.py']) });
    expect(batches[0].files.slice(0, 2)).toEqual(['tests/b/2.py', 'tests/b/1.py']);
  });

  it('orders batches failed, then area-mate, then rest', () => {
    const batches = planBatches(mk(names), { batchFiles: 1, history: hist(['tests/c/1.py']) });
    expect(batches.map((b) => b.files[0]).slice(0, 2)).toEqual(['tests/c/1.py', 'tests/c/2.py']);
    expect(batches.length).toBe(names.length);
  });

  it('without failure history the plan is unchanged', () => {
    const inv = mk(names);
    expect(planBatches(inv, { batchFiles: 2, history: hist([]) })).toEqual(planBatches(inv, { batchFiles: 2 }));
  });

  it('ignores stale failed flags for files not in the inventory', () => {
    const inv = mk(names);
    expect(planBatches(inv, { batchFiles: 2, history: hist(['tests/zzz/9.py']) })).toEqual(planBatches(inv, { batchFiles: 2 }));
  });

  it('keeps exact coverage with failures spread across areas', () => {
    const inv = mk(names);
    const batches = planBatches(inv, { batchFiles: 2, history: hist(['tests/a/1.py', 'tests/c/2.py']) });
    expect(verifyPlan(inv, batches)).toEqual({ missing: [], duplicated: [], extra: [] });
    expect(batches.flatMap((b) => b.files).length).toBe(names.length);
  });
});

describe('updateHistory failed flag', () => {
  const batch = (over) => ({ index: 1, complete: true, files: ['tests/a/1.py', 'tests/a/2.py'], results: [], fileErrors: [], ...over });
  it('sets failed from a failed result and clears it from a clean complete batch', () => {
    const h1 = updateHistory({ files: {} }, [batch({ results: [{ id: 'tests/a/1.py::t', outcome: 'failed' }, { id: 'tests/a/2.py::t', outcome: 'passed' }] })]);
    expect(h1.files['tests/a/1.py'].failed).toBe(true);
    expect(h1.files['tests/a/2.py']?.failed).toBeUndefined(); // a clean file gets no history entry (history keeps only real measurements)
    const h2 = updateHistory(h1, [batch({ results: [{ id: 'tests/a/1.py::t', outcome: 'passed' }] })]);
    expect(h2.files['tests/a/1.py'].failed).toBe(false);
  });
  it('treats error outcomes and file errors as failed', () => {
    const h = updateHistory({ files: {} }, [batch({ results: [{ id: 'tests/a/1.py::t', outcome: 'error' }], fileErrors: [{ file: 'tests/a/2.py', message: 'boom' }] })]);
    expect(h.files['tests/a/1.py'].failed).toBe(true);
    expect(h.files['tests/a/2.py'].failed).toBe(true);
  });
  it('records vitest/jest failures (ids are `file > suite > test`) via the result file', () => {
    const b = { index: 1, complete: true, files: ['tests/a.test.js', 'tests/b.test.js'], fileErrors: [],
      results: [{ id: 'tests/a.test.js > suite > t', file: 'tests/a.test.js', outcome: 'failed' }, { id: 'tests/b.test.js > s > t', file: 'tests/b.test.js', outcome: 'passed' }] };
    const h = updateHistory({ files: {} }, [b]);
    expect(h.files['tests/a.test.js'].failed).toBe(true);
    expect(h.files['tests/b.test.js']?.failed).toBeUndefined();
  });
  it('keeps the previous flag when the batch is incomplete', () => {
    const prev = { files: { 'tests/a/1.py': { failed: true }, 'tests/a/2.py': { failed: false } } };
    const h = updateHistory(prev, [batch({ complete: false, results: [{ id: 'tests/a/1.py::t', outcome: 'passed' }] })]);
    expect(h.files['tests/a/1.py'].failed).toBe(true);
    expect(h.files['tests/a/2.py'].failed).toBe(false);
  });
});

describe('focus, dev-area tiers and arg parsing', () => {
  it('parses repeatable --focus and --fail-fast', () => {
    const a = parseArgs(['run', '--focus', 'tests/a', '--focus', 'tests/b/', '--fail-fast']);
    expect(a.focus).toEqual(['tests/a', 'tests/b/']);
    expect(a.failFast).toBe(true);
    expect(parseArgs(['run']).failFast).toBe(false);
    expect(parseArgs(['run', '--focus']).errors.length).toBe(1);
  });
  it('parses UKIT_TEST_FOCUS style comma lists', () => {
    expect(parseFocus('tests/a, ./tests/b')).toEqual(['tests/a', 'tests/b']);
  });
  it('ranks failed < new < focus < dev < module-mate < rest', () => {
    const f = ['tests/a/1.py', 'tests/n/1.py', 'tests/b/1.py', 'tests/c/widget_test.py', 'tests/c/zz.py', 'tests/d/1.py'];
    const t = priorityTiers(f, { history: hist(['tests/a/1.py']), newFiles: new Set(['tests/n/1.py']), focus: ['tests/b'], devChanged: new Set(['src/widget.py']) });
    expect(f.map((x) => t.get(x))).toEqual([0, 1, 2, 3, 4, 5]);
  });
  it('no git (empty new/changed sets) leaves the new-test tier empty', () => {
    const t = priorityTiers(names, { newFiles: new Set(), devChanged: new Set() });
    expect([...t.values()].every((x) => x === 5)).toBe(true);
  });
  it('a new file outranks a changed one and its module stays contiguous', () => {
    const batches = planBatches(mk(names), { batchFiles: 6, newFiles: new Set(['tests/c/2.py']), devChanged: new Set(['tests/a/1.py']) });
    expect(batches[0].files.slice(0, 4)).toEqual(['tests/c/2.py', 'tests/c/1.py', 'tests/a/1.py', 'tests/a/2.py']);
  });
  it('focus batches go to the front and coverage stays exact', () => {
    const inv = mk(names);
    const batches = planBatches(inv, { batchFiles: 1, focus: ['tests/c/2.py'] });
    expect(batches[0].files).toEqual(['tests/c/2.py']);
    expect(batches[1].files).toEqual(['tests/c/1.py']); // module-mate follows
    expect(verifyPlan(inv, batches)).toEqual({ missing: [], duplicated: [], extra: [] });
  });
  it('a changed test file is dev tier', () => {
    const batches = planBatches(mk(names), { batchFiles: 1, devChanged: new Set(['tests/b/2.py']) });
    expect(batches[0].files).toEqual(['tests/b/2.py']);
  });
});

describe('failFirstSummary', () => {
  it('counts prioritized files and areas, null when nothing is prioritized', () => {
    const tiers = new Map([['t/a/1.py', 0], ['t/a/2.py', 4], ['t/b/1.py', 1], ['t/c/1.py', 5]]);
    expect(failFirstSummary([], tiers)).toBe('fail-first: 3 file(s) in 2 area(s) moved to the front');
    expect(failFirstSummary([], new Map([['t/c/1.py', 5]]))).toBeNull();
  });
});

describe('--fail-fast verdict', () => {
  const inv = mk(['t/a.py', 't/b.py']);
  const batches = [{ index: 1, files: ['t/a.py'] }, { index: 2, files: ['t/b.py'] }];
  const done = { index: 1, complete: true, files: ['t/a.py'], results: [{ id: 't/a.py::t', outcome: 'failed' }], fileErrors: [], silentFiles: [] };
  const run = (failFast) => aggregate({ inventory: inv, batches, batchResults: [done], framework: 'pytest', failFast });
  it('is FAIL (never PASS/INCOMPLETE) and lists unrun files', () => {
    const s = run(true);
    expect(s.verdict).toBe('FAIL');
    expect(s.failFast.notRunFiles).toEqual(['t/b.py']);
    expect(s.failFast.notRunBatches).toEqual([2]);
  });
  it('without fail-fast a partial run stays INCOMPLETE', () => {
    expect(run(false).verdict).toBe('INCOMPLETE');
  });
});
