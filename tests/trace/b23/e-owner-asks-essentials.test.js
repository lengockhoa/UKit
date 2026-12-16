// @test-size small
// b23 lane E: the Stop gate asks the owner ONLY for essential information / real authorization / a material preference: needless permission
// questions about doable work are blocked, genuine owner-only asks are released. Real evaluateHandback on a mutating route. 2 cases.
import { describe, expect, it } from 'vitest';
import { evaluateHandback, HANDBACK_REASON, detectHandback } from '../../../template_project/.claude/ukit/runtime/stop-handback.mjs';

const IMPL = { routeSummary: { executionContract: { taskKind: 'CODE_IMPLEMENTATION' } }, routingContext: { mutationOrder: true } };
const stopOf = (msg) => evaluateHandback({ payload: { last_assistant_message: msg }, merged: {}, routeState: IMPL });

describe('the owner is asked only for what only the owner can give', () => {
  it('[V5-09:012] needless permission questions about doable work (English and Vietnamese) are blocked with the handback reason', async () => {
    for (const q of [
      'The fix is in and tests pass. Do you want me to proceed with adding the changelog entry?',
      'Done with the refactor. Would you like me to run the full test suite?',
      'Implemented. Shall I also update the docs?',
      'Implemented. Should I add tests for it?',
      'Đã sửa xong lỗi. Bạn có muốn tôi chạy lại bộ test không?',
      'Đã cập nhật. Có cần tôi sửa thêm tài liệu không?',
    ]) expect((await stopOf(q))?.reason, q).toBe(HANDBACK_REASON);
  });

  it('[V5-09:012] essential missing information, actual authorization and a material preference still reach the owner, even when phrased as a question', async () => {
    for (const ok of [
      'Ready, but I need the database password to run the migration. Do you want me to continue once you provide the credentials?',
      'Verified. Do you want me to deploy to production? I need your approval of the production write first.',
      'Both designs work. Which option do you prefer? Do you want me to continue with A or B? Your call.',
      'Đã xong phần code. Tôi cần mật khẩu của máy chủ; bạn có muốn tôi tiếp tục sau khi có thông tin đăng nhập không?',
    ]) expect(await stopOf(ok), ok).toBeNull();
    expect(detectHandback('All verified; nothing further is needed.')).toBeNull();
  });
});
