// @test-size small
// The .env state of a folder is shared by all tests under it: one hasher reads it once, however many tests there are.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildPlan } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, nativeProvesAll, universeOf } from '../../helpers/uveFixture.mjs';

const made = [];
afterEach(() => { vi.restoreAllMocks(); for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

// folder reads of one plan over `count` tests of one folder
function reads(count) {
  const tests = Object.fromEntries(Array.from({ length: count }, (_, i) => [`tests/t${i}.test.js`, `// test ${i}\n`]));
  const p = makeProject({ 'src/other.js': 'export const other = 1;\n', ...tests });
  made.push(p.root);
  const index = p.index();
  const universe = universeOf(p.root);
  const spy = vi.spyOn(fs, 'readdirSync');
  const plan = buildPlan({ root: p.root, universe, changed: ['src/other.js'], index, lastEnv: null, impact: nativeProvesAll(universe) });
  const seen = spy.mock.calls.filter(([dir]) => [p.root, path.join(p.root, 'tests')].includes(path.resolve(String(dir)))).length;
  spy.mockRestore();
  return { seen, rows: universe.map((f) => plan.files[f].status) };
}

describe('UVE .env folder reads', () => {
  it('does not grow with the number of tests in a folder', () => {
    const one = reads(2);
    const many = reads(12);
    expect(many.rows).toEqual(Array(12).fill('unaffected'));
    expect(many.seen).toBe(one.seen);
  });
});
