// Part 2 sections 16 and 17: what a correction after a review invalidates. A real project is verified completely, a finding
// leads to one edit, and the shipped runner decides which earlier results still count. Category: e2e, 1 project.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeRepo, PRODUCT, required } from './l2-project.mjs';

const keep = ['round', 'manday', 'payroll', 'permission', 'colour', 'title'];
const FILES = Object.fromEntries(Object.entries(PRODUCT).filter(([f]) => !f.endsWith('.test.js') || keep.some((k) => f === `tests/${k}.test.js`)));

describe('UVE part 2: a correction after a review', () => {
  let p; let full; let before; let small; let wide; let after;
  beforeAll(async () => {
    p = await makeRepo(FILES);
    full = (await p.cli(['run', '--changed'])).json;
    before = (await p.cli(['plan', '--changed'])).json.plan;
    await p.edit('src/domain/manday.js', p.read('src/domain/manday.js').replace('hours / HOURS_PER_DAY', '(Number(hours) / HOURS_PER_DAY)')); // the correction
    small = (await p.cli(['plan', '--changed'])).json.plan;
    after = (await p.cli(['run', '--changed'])).json;
    await p.edit('vitest.config.js', p.read('vitest.config.js').replace('cache: false', 'cache: false, retry: 0')); // a correction no analysis can bound
    wide = (await p.cli(['plan', '--changed'])).json.plan;
  }, 600_000);
  afterAll(() => p?.cleanup());

  it('UVE-P2:L361 a correction invalidates checks that had already passed', () => {
    expect(full.verdict).toBe('PASS');
    expect(required(before)).toEqual([]);
    expect(required(small)).toEqual(expect.arrayContaining(['tests/manday.test.js', 'tests/payroll.test.js']));
  });
  it('UVE-P2:L362 only affected evidence is invalidated, and everything is when the effect cannot be bounded', () => {
    expect(required(small)).toEqual(['tests/manday.test.js', 'tests/payroll.test.js']);
    expect(required(wide)).toHaveLength(keep.length);
  });
  it('UVE-P2:L375 the plan reopens only the affected scope and the whole suite is still accounted for', () => {
    expect(after.verdict).toBe('PASS');
    expect(required(small)).toHaveLength(2);
    expect(Object.keys(small.files)).toHaveLength(keep.length);
    expect(Object.keys(after.plan.files)).toEqual(Object.keys(small.files));
  });
});
