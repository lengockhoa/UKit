// @test-size small
// "Fix the login bug, e.g. when the password is empty" is one order: the ", e.g. ..." tail only illustrates it. The
// abbreviation's dot ended a sentence and the comma piece "e.g. when ..." was read as a second order, so a fixed and
// tested change was asked for more work at Stop.
import { describe, expect, it } from 'vitest';
import { joinsSeveralOrders, restsOnOneOrder } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';

describe('an illustrative tail is part of the one order', () => {
  it.each([
    'Fix the login bug, e.g. when the password is empty',
    'Update src/a.js so that a is 2, e.g. for the new pricing',
    'Set a to 2 in src/a.js, i.e. the new default',
    'Bump the timeout in src/net.js to 30s, e.g. for slow networks',
    'Fix the login bug, for example when the password is empty',
    'Sửa lỗi đăng nhập, ví dụ khi mật khẩu rỗng',
  ])('%s', (order) => {
    expect(joinsSeveralOrders([order])).toBe(false);
    expect(restsOnOneOrder([order])).toBe(true);
  });
});

describe('a second change behind an example marker stays a second order', () => {
  it.each([
    'Fix login, e.g. the empty password case, and add a logout button',
    'Fix the login bug, e.g. add a logout button',
    'Fix the login bug, e.g. also update src/b.js',
    'Fix the login bug, for example: create a new page',
    'Fix login. E.g. add tests and a logout page',
  ])('%s', (order) => {
    expect(joinsSeveralOrders([order])).toBe(true);
    expect(restsOnOneOrder([order])).toBe(false);
  });
});
