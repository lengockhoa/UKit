import { describe, expect, it } from 'vitest';
import { isRunAllRequest } from '../../template_project/.claude/ukit/runtime/handoff-intent.mjs';

describe('run-all intent', () => {
  it.each([
    'why did all tasks fail?',
    'What is the status of all tasks?',
    'how many of all the tasks are blocked?',
    'tại sao chạy hết task lại lỗi?',
  ])('a question about tasks is not a request to run them: %s', (text) => {
    expect(isRunAllRequest(text)).toBe(false);
  });

  it.each(['chạy hết các task còn lại', 'làm hết đi'])('decomposed Vietnamese matches like precomposed: %s', (text) => {
    expect(isRunAllRequest(text.normalize('NFD'))).toBe(true);
  });
});
