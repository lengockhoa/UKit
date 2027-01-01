// Round-7: negated cues, problem-anchored investigation, Unicode word edges, and why/evaluation/plan cues.
import { describe, expect, it } from 'vitest';
import { deepThinkingCue } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';

describe('deep cue: no cue for bans, plain investigation and code-like words', () => {
  it.each([
    'Explore src/. Do not change files, run tests, or propose fixes.',
    "Don't evaluate or assess anything; just list the files",
    'Investigate how `formatPrice` in src/contract.js is used; read-only, report findings and change nothing.',
    'Rename mismatch() to diff() in src/cmp.js',
    'Add a random ID generator in src/id.js',
    'Show the source of the config loader',
    'Add a sometimes-visible banner',
    'Add a setTimeout so the request does not time out',
    'Implement the proposal in docs/plan.md',
    "Don't touch tests; fix the null check in src/parse.js",
    "Don't investigate; fix the null check in src/parse.js",
    'Do not propose alternatives; implement pagination in src/users.js',
    'Do not change files, run tests, or propose fixes. Summarize the README',
    'Do not change the public API. Implement pagination in src/users.js',
  ])('%s -> no cue', (text) => {
    expect(deepThinkingCue(text)).toBe('');
  });
});

describe('deep cue: diagnosis, judgment and Vietnamese', () => {
  it.each([
    'Why login fails',
    'Explain why the login fails after 30 minutes',
    'Vì sao test thất bại trên CI?',
    'Look into the 500 errors on checkout',
    'Login sessions expire too early for some users, find out what is going on',
    'Investigate the crash in the worker',
    'Is Redis or Postgres better for this queue?',
    'Which date library fits best here?',
    'Đánh giá có nên chuyển sang Prisma không',
    'Lập kế hoạch chuyển đổi dữ liệu',
    'Thiết kế lại module thanh toán',
    'Đôi khi đăng nhập bị lỗi',
    "The numbers don't add up between the report and the DB — investigate",
    'The bug only happens on Windows and we have no idea why',
    "Don't change anything, just tell me why checkout returns 500 sometimes",
    "Don't edit files, investigate why the checkout fails",
    "Don't change anything, run the profiler, or investigate why the API is slow",
    "Don't change anything, run the profiler, or investigate the crash",
    "Don't change anything, evaluate whether we should move to Postgres",
    'Do not touch prod, diagnose the intermittent 500s',
    "Don't write code, assess the tradeoffs of Redis vs Postgres for the queue",
    'Never edit src/, design the caching layer',
    'Do not fix anything, analyze why logins fail randomly',
    "Don't fix it yet, find out why the login fails",
    'Do not implement yet, evaluate whether we should move to Postgres',
    "Don't make changes - explain why requests hang under load",
  ])('%s -> cue', (text) => {
    expect(deepThinkingCue(text)).not.toBe('');
  });
});
