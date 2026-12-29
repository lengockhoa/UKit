// @test-size small
// Vietnamese asks pick the same playbook as their English pairs.
import { describe, expect, it } from 'vitest';
import { resolvePlaybookId } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';

const pick = async (promptText) => (await resolvePlaybookId({ promptText, escalationTriggers: [] })).playbookId;

describe('Vietnamese playbook parity', () => {
  it.each([
    ['refactor', 'tái cấu trúc module auth'],
    ['refactor', 'cấu trúc lại module payment, không đổi hành vi'],
    ['refactor', 'tai cau truc module auth'],
    ['investigation', 'tối ưu trang dashboard đang load chậm'],
    ['investigation', 'trang dashboard load chậm quá, tối ưu đi'],
    ['performance', 'tối ưu API đang chậm, mất 5 giây'],
    ['migration', 'chuyển dữ liệu từ MongoDB sang Postgres'],
    ['migration', 'chuyen du lieu tu mongo sang postgres'],
    ['investigation', 'tại sao build bị lỗi?'],
    ['investigation', 'vì sao build fail?'],
    ['bug-fix', 'build bị lỗi, sửa đi'],
  ])('%s: %s', async (id, prompt) => {
    expect(await pick(prompt)).toBe(id);
  });

  it.each([
    ['small-feature', 'thêm nút tái cấu trúc vào toolbar'],
    ['small-feature', 'thêm nút chuyển dữ liệu'],
    ['bug-fix', 'bị lỗi khi chuyển dữ liệu từ tab A sang tab B'],
    [null, 'toi uu trang cham cong'],
    [null, 'tối ưu giao diện trang chủ'],
    [null, 'chuyển dữ liệu thành chữ hoa trước khi lưu'],
    [null, 'build a failing test for the parser'],
    ['small-feature', 'build the settings page'],
  ])('leaves other asks alone (%s): %s', async (id, prompt) => {
    expect(await pick(prompt)).toBe(id);
  });
});

describe('a work order after a why question', () => {
  it.each(['vì sao dừng? chạy hết các task còn lại đi', 'vì sao dừng? làm tiếp đi', 'vi sao lai dung? tiep tuc di'])(
    'is not an investigation: %s', async (promptText) => {
      const route = await resolvePlaybookId({ promptText });
      expect(route.playbookId).not.toBe('investigation');
    });
});
