import { describe, expect, it } from 'vitest';
import { joinsSeveralOrders, restsOnOneOrder } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';

describe('one order with its own check', () => {
  it.each([
    'Fix the login bug and verify the fix', 'Fix X and verify the fix', 'fix the login bug and then verify the fix',
    'Fix the bug and verify it works', 'Fix the bug, then verify the fix with the tests',
  ])('"%s" is one order', (order) => {
    expect(restsOnOneOrder([order])).toBe(true);
  });
  it.each([
    'Fix the bug and verify the fix, then add a button', 'Fix the bug and verify it works, then add a button', 'Fix a and verify the fix of b',
  ])('"%s" is still several', (order) => {
    expect(restsOnOneOrder([order])).toBe(false);
  });
  it('a file-naming "must" clause is a second order beside the first', () => {
    expect(joinsSeveralOrders(['Fix src/a.js'])).toBe(false);
    expect(joinsSeveralOrders(['Fix src/a.js', 'src/b.js must export c'])).toBe(true);
  });
});
