// @test-size small
// Stop gate handback detection (v5 addition to the restored v3.9 Stop gate).
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectHandback, evaluateHandback, lastAssistantText } from '../../template_project/.claude/ukit/runtime/stop-handback.mjs';

const dirs = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const transcript = (text) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-hb-')); dirs.push(d);
  const f = path.join(d, 't.jsonl');
  fs.writeFileSync(f, [
    JSON.stringify({ type: 'user', message: { role: 'user', content: 'do it' } }),
    JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } }),
  ].join('\n') + '\n');
  return f;
};

describe('detectHandback positives', () => {
  it.each([
    'Đã sửa xong. Bạn chạy yarn test rồi báo lại nhé.',
    'Xong phần code, chạy giúp mình lệnh này.',
    'Sửa xong rồi, bạn dán log lỗi lên đây.',
    'Gửi tôi kết quả khi chạy xong.',
    'Please run the migration and tell me.',
    'Then paste the output here.',
    'You need to run yarn build first.',
    'Let me know the output.',
  ])('%s', (t) => { expect(detectHandback(t)).toBeTruthy(); });
});

describe('detectHandback negatives and owner-only exemptions', () => {
  it.each([
    '',
    'Đã chạy yarn test: 120 pass. Hoàn tất.',
    'I ran the tests and all pass.',
    'Bạn cần cung cấp mật khẩu database để mình tiếp tục. Bạn chạy lệnh đăng nhập.',
    'Please run the deploy after you approve the production write.',
    'Which option do you prefer? Please run nothing until you decide (your call).',
    'Permission denied by the hook. Please run it yourself.',
    'Please provide the API key; then you can run it.',
  ])('%s', (t) => { expect(detectHandback(t)).toBeNull(); });

  it('only the closing 1200 chars count', () => {
    expect(detectHandback(`Please run it. ${'x '.repeat(900)}Done, all verified.`)).toBeNull();
  });
});

const IMPL = { routeSummary: { executionContract: { taskKind: 'CODE_IMPLEMENTATION' } }, routingContext: { mutationOrder: true } };
describe('evaluateHandback gating', () => {
  const msg = 'Please run yarn test and paste the output.';
  it('blocks on a first, non-reentrant main-agent stop', async () => {
    const r = await evaluateHandback({ payload: { last_assistant_message: msg }, merged: {}, routeState: IMPL });
    expect(r?.reason).toMatch(/hands steps back/);
  });
  it('reads the last assistant message from transcript_path', async () => {
    const payload = { transcript_path: transcript(msg) };
    expect(await lastAssistantText(payload)).toContain('Please run');
    expect(await evaluateHandback({ payload, merged: {}, routeState: IMPL })).toBeTruthy();
  });
  it.each([
    ['stop_hook_active (loop cap: one block per turn)', { payload: { last_assistant_message: msg, stop_hook_active: true }, merged: {} }],
    ['explicit reentrant flag', { payload: { last_assistant_message: msg }, merged: {}, reentrant: true }],
    ['subagent stop (agent_id)', { payload: { last_assistant_message: msg, agent_id: 'a1' }, merged: {} }],
    ['subagent stop (agent_type)', { payload: { last_assistant_message: msg, agent_type: 'x' }, merged: {} }],
    ['already blocked by another policy', { payload: { last_assistant_message: msg }, merged: { decision: 'block' } }],
    ['waiting on a background job', { payload: { last_assistant_message: msg }, merged: { waitingOn: 'job' } }],
    ['quota pause', { payload: { last_assistant_message: msg }, merged: { quotaPause: true } }],
    ['read-only/question turn (no-mutation)', { payload: { last_assistant_message: msg }, merged: { gateRelease: 'no-mutation' } }],
    ['planning-only turn', { payload: { last_assistant_message: msg }, merged: { gateRelease: 'planning-only' } }],
    ['no message and no transcript', { payload: {}, merged: {} }],
    ['unreadable transcript fails open', { payload: { transcript_path: '/nonexistent/x.jsonl' }, merged: {} }],
  ])('releases: %s', async (_n, args) => { expect(await evaluateHandback({ routeState: IMPL, ...args })).toBeNull(); });

  it.each([
    ['no routed task', null],
    ['question/informational route (no contract)', { routeSummary: { executionMode: 'informational' }, routingContext: { executionMode: 'informational' } }],
    ['READ_ONLY contract', { routeSummary: { executionContract: { taskKind: 'READ_ONLY' } } }],
    ['explain prompt (mutationOrder false)', { routeSummary: { executionContract: { taskKind: 'CODE_IMPLEMENTATION' } }, routingContext: { mutationOrder: false } }],
    ['plan-only prompt', { routeSummary: { executionContract: { taskKind: 'CODE_IMPLEMENTATION' } }, routingContext: { planOnly: true } }],
    ['silent no-routable-contract release', { ...IMPL, gate: 1 }, { gateRelease: 'no-routable-contract' }],
  ])('releases a hand-back on %s', async (_n, routeState, merged = {}) => {
    const payload = { last_assistant_message: 'Bạn chạy `yarn build` là được.' };
    expect(await evaluateHandback({ payload, merged, routeState })).toBeNull();
  });
  it('still blocks an implementation turn ending with a doable hand-back', async () => {
    const r = await evaluateHandback({ payload: { last_assistant_message: 'Đã sửa xong. Bạn chạy `yarn build` là được.' }, merged: {}, routeState: IMPL });
    expect(r?.reason).toMatch(/hands steps back/);
  });
});
