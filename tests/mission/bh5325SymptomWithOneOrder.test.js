// @test-size small
// "Fix the crash when the user clicks save with an empty title" is one order: "with an empty title" says when the crash
// happens. The "with a/an" and "với" of such a condition were read as a second deliverable, so a fixed and tested bug
// was asked for more work at Stop.
import { describe, expect, it } from 'vitest';
import { joinsSeveralOrders, restsOnOneOrder } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';

describe('the condition of a defect is part of the one order', () => {
  it.each([
    'Fix the crash when the user clicks save with an empty title',
    'Sửa lỗi app bị crash khi bấm lưu với tiêu đề rỗng',
    'The import fails with an error on large files, fix it',
    'Fix the checkout crash with an empty cart',
  ])('%s', (order) => {
    expect(joinsSeveralOrders([order])).toBe(false);
    expect(restsOnOneOrder([order])).toBe(true);
  });
});

describe('a second deliverable after "with" stays a second order', () => {
  it.each([
    'Fix the total in src/a.js with a test for src/b.js.',
    'Add a retry helper with a test page.',
    'Create a CLI with a web page',
    'Tạo trang login với trang logout',
    'Fix a in src/price.js so it is 2, while adding a logout button',
  ])('%s', (order) => {
    expect(joinsSeveralOrders([order])).toBe(true);
  });
});
