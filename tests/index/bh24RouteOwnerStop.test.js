// @test-size small
// Plain owner STOP wordings stop; requests that only mention stopping stay requests.
import { describe, expect, it } from 'vitest';
import { classifyOwnerControl } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

describe('owner STOP wordings', () => {
  it.each(['ok stop', 'Ok, stop.', 'wait, stop', 'no, stop', 'stop it', 'stop that', 'please stop it now', 'thôi dừng',
    'thôi, dừng lại đi', 'dừng đã', 'ngừng lại đã', 'dừng tay', 'đừng làm nữa', 'dung lam nua', 'ok dừng lại',
    'hold on, stop', 'đừng làm nữa em', 'dừng lại đi em'])('stops: %s', (prompt) => {
    expect(classifyOwnerControl(prompt).kind).toBe('stop');
  });
});

describe('a stop followed by more sentences', () => {
  // A stop read by the closed lists is final: the next sentence is never read as lifting it.
  it.each(['stop. Switch to the settings page', 'dừng lại. Quay lại trang chủ', 'dừng lại. Trả lời anh trước'])(
    'keeps the stop when more work follows: %s', (prompt) => {
      expect(classifyOwnerControl(prompt).kind).toBe('stop');
    });

  it.each(['stop. I will do it myself', 'stop. continue? no', 'stop. thanks'])('stays a stop: %s', (prompt) => {
    expect(classifyOwnerControl(prompt).kind).toBe('stop');
  });
});
