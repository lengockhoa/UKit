// @test-size small
// Plain owner STOP wordings stop; requests that only mention stopping stay requests.
import { describe, expect, it } from 'vitest';
import { classifyOwnerControl, ordersPublication, publicationScope } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

describe('owner STOP wordings', () => {
  it.each(['ok stop', 'Ok, stop.', 'wait, stop', 'no, stop', 'stop it', 'stop that', 'please stop it now', 'thôi dừng',
    'thôi, dừng lại đi', 'dừng đã', 'ngừng lại đã', 'dừng tay', 'đừng làm nữa', 'dung lam nua', 'ok dừng lại',
    'hold on, stop', 'đừng làm nữa em', 'dừng lại đi em'])('stops: %s', (prompt) => {
    expect(classifyOwnerControl(prompt).kind).toBe('stop');
  });

  it.each(['stop the server', 'ok stop the server', 'wait, stop the container', 'stop it from crashing', 'stop that warning in the logs',
    'fix the stop button', "don't stop", 'ok', 'wait', 'thôi', 'dừng container đã chạy', 'đừng làm nữa phần A, làm phần B',
    'đừng làm nữa, chuyển sang phần B', 'đừng làm thế', 'stop it, then fix the login bug', 'Stop it. Then add the test',
    'dừng đã, sửa cái này trước',
    'stop it. Use tabs instead', 'ok stop. Try the other approach', 'cancel that. Do the other one', 'stop it?',
    'đừng làm nữa. Quay lại phần login', 'thôi dừng. Chuyển sang lỗi login'])('is not a stop: %s', (prompt) => {
    expect(classifyOwnerControl(prompt).kind).toBe(null);
  });
});

describe('"do not ask again" next to a publish order', () => {
  it.each(['đừng hỏi nữa, publish đi', 'đừng hỏi lại, cứ publish bản mới', 'đừng hỏi gì cả, publish bản mới'])('orders the publish: %s', (prompt) => {
    expect(ordersPublication(prompt)).toBe(true);
    expect(publicationScope(prompt).prohibited).toBe(false);
  });
  it('keeps a real ban behind it', () => {
    expect(publicationScope('đừng hỏi nữa, đừng publish').prohibited).toBe(true);
  });
});
