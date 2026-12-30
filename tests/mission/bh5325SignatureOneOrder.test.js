// @test-size small
// "Add a function sum(a, b) to src/a.js that returns a + b" is one order. The comma of the argument list and the "+"
// of the expression were read as list separators, so the Stop gate asked for more work after the change and its
// passing test.
import { describe, expect, it } from 'vitest';
import { joinsSeveralOrders, restsOnOneOrder } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';

describe('code in the order is one thing', () => {
  it.each([
    'Add a function sum(a, b) to src/a.js that returns a + b',
    'Add a helper that returns a + b',
    'Add a clamp(value, min, max) helper to src/math.js',
    'Make formatDate(date, locale) accept a timezone',
    'Fix parseCsv(line, sep) so it skips empty fields',
    'Thêm hàm sum(a, b) vào src/a.js',
  ])('%s', (order) => {
    expect(joinsSeveralOrders([order])).toBe(false);
    expect(restsOnOneOrder([order])).toBe(true);
  });
});

describe('real lists stay several orders', () => {
  it.each([
    'Add x to the list, and update the README',
    'Add login + signup pages',
    'Add sum(a, b) and also add a README section',
    'Fix foo(), then deploy to staging',
  ])('%s', (order) => {
    expect(joinsSeveralOrders([order])).toBe(true);
  });
});
