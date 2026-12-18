// @test-size small
// The batch planner reads the declared `// @test-size` header: large files weigh more (fewer per batch, longer
// estimated duration); e2e paths stay solo. Ordering/grouping only — every file is still planned exactly once.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildInventory, planBatches, verifyPlan, readDeclaredSizes, categoryFor, classifyFile, oversizedFiles, CATEGORY_WEIGHT,
} from '../../template_project/.claude/ukit/index/test-batches.mjs';

const roots = [];
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });
const files = (n, pre = 'tests/unit/f') => Array.from({ length: n }, (_, i) => `${pre}${String(i).padStart(2, '0')}.test.js`);

describe('test-batches planner honours @test-size', () => {
  it('reads the header from each file (js and py comment forms); missing/unreadable/undeclared files are absent', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-tb-size-')); roots.push(root);
    const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
    w('a.test.js', '// @test-size large\nimport x from "y";\n');
    w('b.test.js', "import { it } from 'vitest';\n// @test-size medium\n");
    w('test_c.py', '# @test-size small\n');
    w('d.test.js', 'no header\n');
    const sizes = readDeclaredSizes(root, ['a.test.js', 'b.test.js', 'test_c.py', 'd.test.js', 'missing.test.js']);
    expect(Object.fromEntries(sizes)).toEqual({ 'a.test.js': 'large', 'b.test.js': 'medium', 'test_c.py': 'small' });
  });

  it('categoryFor(size) has the same precedence as classifyFile(text)', () => {
    for (const [file, size] of [['tests/unit/a.test.js', 'large'], ['tests/e2e/a.spec.ts', 'large'], ['tests/api/a.test.js', 'small'], ['tests/unit/a.test.js', null]]) {
      const text = size ? `// @test-size ${size}\n` : '';
      expect(categoryFor(file, {}, size)).toBe(classifyFile(file, {}, text));
    }
    expect(categoryFor('tests/svc/x.test.js', { categories: { unit: ['tests/svc/'] } }, 'large')).toBe('unit');
  });

  it('large (app-heavy) files take more batch slots than undeclared files; the plan stays complete', () => {
    const list = files(10);
    const inv = buildInventory({ files: list, tests: null });
    const plain = planBatches(inv, { batchFiles: 10 });
    expect(plain).toHaveLength(1);
    const sizes = new Map(list.map((f) => [f, 'large']));
    const weighted = planBatches(inv, { batchFiles: 10, sizes });
    expect(weighted.every((b) => b.files.length <= 10 / CATEGORY_WEIGHT['app-heavy'])).toBe(true);
    expect(weighted).toHaveLength(2);
    expect(weighted.every((b) => b.categories.includes('app-heavy'))).toBe(true);
    expect(verifyPlan(inv, weighted)).toEqual({ missing: [], duplicated: [], extra: [] });
  });

  it('applies the app-heavy case budget from the header (fewer cases per batch)', () => {
    const list = files(4);
    const tests = list.flatMap((file) => Array.from({ length: 8 }, (_, c) => ({ id: `${file}::t${c}`, file })));
    const inv = buildInventory({ files: list, tests });
    expect(planBatches(inv, { batchFiles: 10 })).toHaveLength(1); // unit: 32 cases <= 100
    const weighted = planBatches(inv, { batchFiles: 10, sizes: new Map(list.map((f) => [f, 'large'])) });
    expect(weighted.every((b) => b.cases <= 20)).toBe(true); // app-heavy batch budget
    expect(weighted.reduce((n, b) => n + b.cases, 0)).toBe(32);
  });

  it('without history, a declared-large file gets a heavier duration estimate in duration-aware packing', () => {
    const list = files(6);
    const history = { files: Object.fromEntries(list.slice(0, 5).map((f) => [f, { ms: 30_000 }])) }; // f05 has no history
    const inv = buildInventory({ files: list, tests: null });
    const plain = planBatches(inv, { batchFiles: 10, workers: 2, history });
    const weighted = planBatches(inv, { batchFiles: 10, workers: 2, history, sizes: new Map([[list[5], 'large']]) });
    const estOf = (plan) => plan.reduce((n, b) => n + (b.estMs ?? 0), 0);
    expect(estOf(weighted) - estOf(plain)).toBe(30_000 * (CATEGORY_WEIGHT['app-heavy'] - 1));
    expect(verifyPlan(inv, weighted).missing).toEqual([]);
  });

  it('oversized report uses the declared size budget', () => {
    const tests = Array.from({ length: 15 }, (_, c) => ({ id: `a.test.js::t${c}`, file: 'a.test.js' }));
    const inv = buildInventory({ files: ['a.test.js'], tests });
    expect(oversizedFiles(inv)).toEqual([]); // unit budget 40
    expect(oversizedFiles(inv, undefined, {}, new Map([['a.test.js', 'large']]))[0]).toMatchObject({ category: 'app-heavy', budget: 10 });
  });
});
