// @test-size small
// Vietnamese explain / release / rename-split / "mất N giây" prompts get the same playbook as their English pair.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolvePlaybookId } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';

const builtinDir = fileURLToPath(new URL('../../template_user/playbooks', import.meta.url));
let home;
beforeAll(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-vi-playbook-')); });
afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

const playbook = async (promptText, executionMode = 'local-fix') => (await resolvePlaybookId({
  promptText, executionMode, projectRoot: home, homeDir: home, builtinDir,
})).playbookId;

describe('Vietnamese prompts pick the playbook of their English pair', () => {
  it.each([
    ['Giải thích cách hoạt động của middleware xác thực', 'investigation'],
    ['Giải thích vì sao hàm tính tổng bị lỗi', 'investigation'],
    ['giai thich ham nay lam gi', 'investigation'],
    ['Phát hành bản 2.0.1 lên npm', 'release'],
    ['Bump version rồi phát hành lên npm', 'release'],
    ['Đổi tên hàm getUser thành fetchUser trong toàn bộ dự án, không đổi hành vi', 'refactor'],
    ['Tách file payment.js thành các file nhỏ hơn', 'refactor'],
    ['Đổi tên cột email thành email_address trong bảng users', 'migration'],
    ['Tối ưu tốc độ load trang chủ, hiện tại mất 4 giây', 'performance'],
    ['API /orders chạy mất 3 giây, làm nhanh hơn', 'performance'],
  ])('%s -> %s', async (prompt, expected) => {
    expect(await playbook(prompt)).toBe(expected);
  });
});

describe('the same words in other roles keep their route', () => {
  it.each([
    ['Thêm phần giải thích vào README', 'small-feature'],
    ['Sửa lỗi đăng nhập rồi giải thích nguyên nhân', 'bug-fix'],
    ['Thêm nút phát hành vào trang admin', 'small-feature'],
    ['Sửa lỗi login, đừng phát hành', 'bug-fix'],
    ['Thêm chức năng đổi tên file', 'small-feature'],
    ['Sửa lỗi đổi tên file không lưu được', 'bug-fix'],
    ['Thêm bộ đếm ngược 10 giây trước khi gửi lại OTP', 'small-feature'],
  ])('%s -> %s', async (prompt, expected) => {
    expect(await playbook(prompt)).toBe(expected);
  });

  it('a duration that is a setting is not a performance ask', async () => {
    expect(await playbook('Đặt thời gian hết hạn token là 30 phút')).not.toBe('performance');
  });
});
