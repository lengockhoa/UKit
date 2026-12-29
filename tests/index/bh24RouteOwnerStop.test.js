// @test-size small
// Plain owner STOP wordings stop; requests that only mention stopping stay requests.
import { describe, expect, it } from 'vitest';
import { classifyOwnerControl } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

describe('owner STOP wordings', () => {
  it.each(['ok stop', 'Ok, stop.', 'wait, stop', 'no, stop', 'stop it', 'stop that', 'please stop it now', 'thôi dừng',
    'thôi, dừng lại đi', 'dừng đã', 'ngừng lại đã', 'dừng tay', 'đừng làm nữa', 'dung lam nua', 'ok dừng lại'])('stops: %s', (prompt) => {
    expect(classifyOwnerControl(prompt).kind).toBe('stop');
  });

  it.each(['stop the server', 'ok stop the server', 'wait, stop the container', 'stop it from crashing', 'stop that warning in the logs',
    'fix the stop button', "don't stop", 'ok', 'wait', 'thôi', 'dừng container đã chạy', 'đừng làm nữa phần A, làm phần B',
    'đừng làm nữa, chuyển sang phần B', 'đừng làm thế', 'stop it, then fix the login bug', 'Stop it. Then add the test',
    'dừng đã, sửa cái này trước'])('is not a stop: %s', (prompt) => {
    expect(classifyOwnerControl(prompt).kind).toBe(null);
  });
});
