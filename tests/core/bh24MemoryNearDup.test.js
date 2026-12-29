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
