import { describe, expect, it } from 'vitest';

import { findNearDuplicate } from '../../template_project/.claude/ukit/runtime/memory-check.mjs';
import { tokenize } from '../../template_project/.claude/ukit/runtime/memory-recall.mjs';

const near = (a, b) => findNearDuplicate(b, [{ id: 'x', text: a }], tokenize);

describe('bh24 near-duplicate: one-character names are different facts', () => {
  it.each([
    ['Phòng A mở cửa lúc 8 giờ sáng', 'Phòng B mở cửa lúc 8 giờ sáng'],
    ['Phòng A mở cửa lúc 8 giờ sáng', 'Phòng A mở cửa lúc 9 giờ sáng'],
    ['Warehouse night staff on floor 1 always close the loading gate', 'Warehouse night staff on floor 2 always close the loading gate'],
  ])('keeps both: %s / %s', (a, b) => {
    expect(near(a, b)).toBeNull();
  });

  it.each([
    ['Phòng A mở cửa lúc 8 giờ sáng', 'Phòng A mở cửa lúc 8 giờ sáng.'],
    ['Warehouse night staff on floor 1 always close the loading gate', 'Warehouse night staff on floor 1. always close the loading gate'],
    ['Warehouse night staff always close the loading gate', '1. Warehouse night staff always close the loading gate'],
    ['A night guard must always close the loading gate', 'The night guard must always close the loading gate'],
    ['Phòng họp mở cửa lúc 8 giờ sáng', 'Phòng họp mở cửa lúc 08 giờ sáng'],
    ['Phòng A mở cửa lúc 8 giờ sáng', 'Phòng a mở cửa lúc 8 giờ sáng'],
  ])('still refuses a restatement: %s / %s', (a, b) => {
    expect(near(a, b)).toMatchObject({ id: 'x' });
  });
});

describe('bh24 near-duplicate: a note that says something else is not a restatement', () => {
  const en = 'The billing worker retries failed invoice exports against the reporting database';
  const vn = 'Dịch vụ thanh toán xuất hoá đơn sang kho báo cáo của phòng kế toán';

  it.each([
    [`${en} and it should retry`, `${en} and it should not retry`],
    [`${vn} được gửi lại`, `${vn} không được gửi lại`],
    [`${vn} đã gửi lại`, `${vn} chưa gửi lại`],
    [`${en} before the nightly ledger close`, `${en} after the nightly ledger close`],
    [`${en} every 30 seconds`, `${en} every 45 seconds`],
    [`${en} at most 10 times`, `${en} at most 100 times`],
    [`${en} with factor 1.05 applied`, `${en} with factor 1.5 applied`],
    [`${en} with factor 1,05 applied`, `${en} with factor 1,5 applied`],
    [`${en} through the native C bindings`, `${en} through the native C# bindings`],
  ])('keeps both: %s / %s', (a, b) => {
    expect(near(a, b)).toBeNull();
    expect(near(b, a)).toBeNull();
  });

  it.each([
    [`${en} and it should not retry`, `${en} and it shouldn't retry`],
    [`${en} and it should not retry`, `${en} and it should never retry`],
    [`${en} with factor 1.5 applied`, `1. ${en} with factor 1.5 applied`],
    [`${en} through the native C# bindings`, `${en} through the native C# bindings!`],
    [`${en} before the nightly ledger close`, `${en} Before the nightly ledger close.`],
  ])('still refuses a restatement: %s / %s', (a, b) => {
    expect(near(a, b)).toMatchObject({ id: 'x' });
  });
});
