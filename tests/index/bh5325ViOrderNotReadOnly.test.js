// @test-size small
// "Tắt cờ debug trong src/a.js" and "Kiểm tra src/a.js rồi sửa lỗi" are change orders. The read words "debug" and "kiểm tra"
// made them READ_ONLY: a clause led by "kiểm tra" was dropped with its "rồi sửa", and tắt/bật/xoá/bổ sung were no change
// verbs there. A READ_ONLY order lets Stop release an edit that was never verified.
import { describe, expect, it } from 'vitest';
import { classifyTaskSemantics } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const kind = (promptText) => classifyTaskSemantics({ promptText }).taskKind;

describe('a Vietnamese change verb defeats the read words', () => {
  it.each([
    'Tắt cờ debug trong src/a.js',
    'Bật cờ debug trong src/a.js',
    'Xem src/a.js rồi bổ sung kiểm tra rỗng',
    'Kiểm tra src/a.js rồi sửa lỗi',
    'Kiểm tra src/a.js rồi thêm test',
    'Xem src/a.js rồi tắt cờ debug',
    'Xóa log debug trong src/a.js',
    'Kiểm tra lỗi rồi khắc phục',
    'Phân tích src/a.js rồi tối ưu hàm sum',
  ])('%s', (text) => {
    expect(kind(text)).not.toBe('READ_ONLY');
  });
});

describe('reads, bans and questions stay read-only', () => {
  it.each([
    'Kiểm tra src/a.js',
    'Kiểm tra xem đã thêm test chưa',
    'Debug giúp mình lỗi này, không sửa gì',
    'Kiểm tra src/a.js, đừng sửa gì',
    'Phân tích src/a.js',
    'Có nên tắt cờ debug không?',
    'Tóm tắt src/a.js',
    'Kiểm tra bật tắt dark mode có chạy không',
    'Kiểm tra src/a.js rồi báo lỗi nếu có',
  ])('%s', (text) => {
    expect(kind(text)).toBe('READ_ONLY');
  });
});
