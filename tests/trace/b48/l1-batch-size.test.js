// How large a batch may be: a process start is paid per batch, a stored result is kept per file, so a larger batch saves starts and loses no reuse.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { planBatches } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { openGate, project } from './l1-kit.js';

const N = 6; const names = Array.from({ length: N }, (_, i) => `m${i}`);
const testOf = (n) => `tests/${n}.test.js`;
const body = (n) => `import { it, expect } from 'vitest';\nimport { ${n} } from '../src/${n}.js';\nit('holds', () => expect(${n}).toBe(1));\n`;
const executed = (r) => Object.entries(r.plan.files).filter(([, v]) => v.status !== 'cached').map(([f]) => f);
const SIZES = [1, 2, N];

describe('batch size against process starts and reuse', () => {
  const seen = {}; const open = [];
  beforeAll(async () => {
    const files = Object.fromEntries(names.flatMap((n) => [[`src/${n}.js`, `export const ${n} = 1;\n`], [testOf(n), body(n)]]));
    for (const size of SIZES) {
      const p = await project({ 'src/v.js': 'export const v = 1;\n', ...files }, { index: false }); open.push(p);
      await openGate(p);
      const run = async () => (await p.json(['run', '--changed', '--batch-files', String(size)])).body;
      const edit = async (list, mark) => { for (const n of list) p.write(`src/${n}.js`, `export const ${n} = 1; // ${mark}\n`); await p.refresh(); return run(); };
      seen[size] = { first: await edit(names, 'one'), second: await edit(['m2'], 'two') };
    }
  }, 280_000);
  afterAll(() => { for (const p of open) p.cleanup(); });

  it('UVE:638 a larger batch starts fewer processes for the same tests', () => {
    expect(SIZES.map((s) => seen[s].first.verdict)).toEqual(['PASS', 'PASS', 'PASS']);
    for (const s of SIZES) expect(executed(seen[s].first).sort()).toEqual(names.map(testOf));
    expect(SIZES.map((s) => seen[s].first.batchDetail.length)).toEqual([6, 3, 1]);
  });

  it('UVE:638 one changed file runs one test again whatever the batch size was: no stored result is lost to its batch', () => {
    for (const s of SIZES) {
      expect(seen[s].second.verdict, `size ${s}`).toBe('PASS');
      expect(executed(seen[s].second), `size ${s}`).toEqual([testOf('m2')]);
    }
  });

  it('UVE:638 the planner therefore fills a batch up to its limits, and stops at memory rather than at a number of files', () => {
    const inventory = { files: names.map(testOf), caseCounts: new Map(names.map((n) => [testOf(n), 1])) };
    const at = (mb) => planBatches(inventory, { history: { files: Object.fromEntries(names.map((n) => [testOf(n), { isolatedPeakMb: mb }])) }, targetBatchMb: 1000 }).map((b) => b.files.length);
    expect(planBatches(inventory, {}).map((b) => b.files.length)).toEqual([6]);
    expect(at(100)).toEqual([6]); expect(at(400)).toEqual([2, 2, 2]); expect(at(600)).toEqual([1, 1, 1, 1, 1, 1]);
  });
});
