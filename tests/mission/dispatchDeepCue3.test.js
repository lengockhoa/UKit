// Round-11: the investigation cue and the ban-list guard share diagnosis verbs and problem nouns.
import { describe, expect, it } from 'vitest';
import { deepThinkingCue } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';

describe('deep cue: diagnosis verbs on a named problem', () => {
  it.each([
    'Don\'t change anything, run the profiler, or debug the timeout in the worker',
    'Do not edit code, run tests, or analyze the regression in checkout',
    'Analyze the regression in checkout',
    'Please troubleshoot the outage',
    'Read the logs and diagnose the outage',
    'Run the profiler, then debug the timeout in the worker',
    'Hãy điều tra sự cố treo trong worker, debug giúp',
    'Do not touch prod, troubleshoot the 503s from the gateway',
    'Đừng sửa code, hãy điều tra lỗi treo trong worker',
  ])('%s -> cue', (text) => {
    expect(deepThinkingCue(text)).not.toBe('');
  });

  it.each([
    "Don't debug anything, implement pagination in src/users.js",
    'Analyze how formatPrice in src/contract.js is used; read-only',
    'Do not change files, run tests, or propose fixes. Summarize the README',
  ])('%s -> no cue', (text) => {
    expect(deepThinkingCue(text)).toBe('');
  });
});
