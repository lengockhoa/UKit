// @test-size small
// Requests that only mention stopping stay requests.
import { describe, expect, it } from 'vitest';
import { classifyOwnerControl } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

describe('requests that mention stopping', () => {
  it.each(['stop the server', 'ok stop the server', 'wait, stop the container', 'stop it from crashing', 'stop that warning in the logs',
    'fix the stop button', "don't stop", 'ok', 'wait', 'thôi', 'dừng container đã chạy', 'đừng làm nữa phần A, làm phần B',
    'đừng làm nữa, chuyển sang phần B', 'đừng làm thế', 'stop it, then fix the login bug', 'Stop it. Then add the test',
    'dừng đã, sửa cái này trước',
    'stop it. Use tabs instead', 'ok stop. Try the other approach', 'cancel that. Do the other one', 'stop it?',
    'đừng làm nữa. Quay lại phần login', 'thôi dừng. Chuyển sang lỗi login'])('is not a stop: %s', (prompt) => {
    expect(classifyOwnerControl(prompt).kind).toBe(null);
  });
});
