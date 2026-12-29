// @test-size small
// "nút sao chép" (a copy button) is not an order to clone something.
import { describe, expect, it } from 'vitest';
import { deriveRouteOrchestrationSignals } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';

describe('clone intent in Vietnamese', () => {
  it.each(['thêm nút sao chép cạnh API key', 'them nut sao chep', 'thêm chức năng sao chép link',
    'thêm biểu tượng sao chép', 'nút "sao chép" không chạy', 'thêm nút để sao chép link', 'lỗi khi sao chép vào clipboard'])('a copy control is not a clone: %s', (promptText) => {
    expect(deriveRouteOrchestrationSignals({ promptText }).cloneIntent).toBeFalsy();
  });
  it.each(['sao chép trang đăng nhập cho admin', 'nhân bản module orders',
    'dùng lệnh sao chép trang này sang trang kia', 'sao chép chức năng lọc từ trang đơn hàng', 'sao chép nút login sang trang chủ'])('a clone order still is: %s', (promptText) => {
    expect(deriveRouteOrchestrationSignals({ promptText }).cloneIntent).toBe(true);
  });
});
