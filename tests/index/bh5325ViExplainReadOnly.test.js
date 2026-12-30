// @test-size small
// "Giải thích src/a.js", "Xem src/a.js có gì", "Tóm tắt src/a.js" ask for an answer, like "Explain src/a.js". The read-only
// word list held only English verbs, so these were CODE_IMPLEMENTATION and the Stop gate asked for verification evidence of
// an explanation. A Vietnamese read verb leading the ask counts only when no change or run word appears anywhere.
import { describe, expect, it } from 'vitest';
import { classifyTaskSemantics } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const kind = (promptText) => classifyTaskSemantics({ promptText }).taskKind;

describe('Vietnamese explain/read/summarize asks are read-only', () => {
  it.each([
    'Giải thích src/a.js',
    'Giải thích file src/a.js giúp mình',
    'Hãy giải thích hàm sum',
    'Xem src/a.js có gì',
    'Tóm tắt src/a.js',
    'Giải thích vì sao test fail',
    'Explain src/a.js',
  ])('%s', (text) => {
    expect(kind(text)).toBe('READ_ONLY');
  });
});

describe('a change or run anywhere keeps the order', () => {
  it.each([
    'Xem src/a.js rồi sửa lỗi',
    'Đọc src/a.js rồi thêm hàm b',
    'Giải thích và sửa src/a.js',
    'Xem rồi xóa file cũ',
    'Tạo trang xem đơn hàng',
    'Thêm nút xem chi tiết',
    'Đổi src/a.js thành 2 rồi giải thích',
    'Xem rồi thay a bằng 2',
    'Xem src/a.js rồi chuyển hàm sang src/b.js',
    'Xem rồi đặt a = 2',
    'Xem rồi nâng cấp react',
    'Xem src/a.js rồi tối ưu hàm sum',
    'Xem log rồi chạy lại test',
    'Đọc file README rồi giải thích cách cài',
    'doc-only completion contract',
  ])('%s', (text) => {
    expect(kind(text)).not.toBe('READ_ONLY');
  });
});
