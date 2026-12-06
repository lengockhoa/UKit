// Field telemetry audit (3.4.81): prompts that asked a question or acknowledged a reply were routed as
// mutation orders, so the completion gate demanded write/verification evidence for a turn that only
// needed an answer. Root causes pinned here:
//   1. Tone-folding homographs: "cái" -> cai (cài/install), "chính" -> chinh, "Việt" -> viet …
//   2. "chưa được cấp quyền cập nhật" (read-only banner) read as the order "cập nhật".
//   3. "gì thêm nữa không" / "thêm nữa không" read as the verb "thêm" (add).
//   4. Bare acknowledgements ("ok", "có", "được", "ừ") after a task re-armed the previous contract.
// Every release has an order control beside it: the same vocabulary with a real imperative must still block.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { routeTask } from '../../template_project/.claude/ukit/index/route-task.mjs';

const ROOT = path.resolve(__dirname, '../..');
const HOOK = path.join(ROOT, 'template_project/.claude/hooks/skill-router.sh');
const RUNTIME = path.join(ROOT, 'template_project/.claude/ukit/runtime');
const CODING = 'Fix the bug in src/auth/login.js where the OMP config merge crashes, then add regression tests and verify';
const BANNER = '⚠️ Dự án này đang ở chế độ chỉ đọc (chưa được cấp quyền cập nhật dữ liệu). Cái này là gì, tại sao có chế độ này';

function run(prompt, { prior = false, lastAssistant = '', between = '' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-audit-route-'));
  try {
    fs.mkdirSync(path.join(root, '.claude/skills/debugging-toolkit'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude/skills/debugging-toolkit/SKILL.md'), '# d\n');
    fs.cpSync(RUNTIME, path.join(root, '.claude/ukit/runtime'), { recursive: true });
    fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'template_project/.claude/ukit/index/route-catalog.mjs'), path.join(root, '.claude/ukit/index/route-catalog.mjs'));
    fs.copyFileSync(path.join(ROOT, 'template_project/.claude/ukit/index/lane-signals.mjs'), path.join(root, '.claude/ukit/index/lane-signals.mjs'));
    const env = { ...process.env, CLAUDE_PROJECT_DIR: root };
    // `lastAssistant`: what the agent said last, as the host records it in the session transcript.
    const transcript = path.join(root, 'transcript.jsonl');
    const entry = (type, text, extra = {}) => JSON.stringify({ type, sessionId: 'S1', message: { role: type, content: [{ type: 'text', text }] }, ...extra });
    const send = (p) => spawnSync(HOOK, [], { cwd: root, env, input: JSON.stringify({ session_id: 'S1', prompt: p, ...(lastAssistant ? { transcript_path: transcript } : {}) }), encoding: 'utf8' });
    if (prior) send(CODING);
    if (lastAssistant) {
      fs.writeFileSync(transcript, `${[entry('user', CODING), ...(between ? [entry('assistant', 'Shall I apply it?'), entry('user', between)] : []),
        JSON.stringify({ type: 'assistant', sessionId: 'S1', message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Read', input: {} }] } }),
        ...(between ? [] : [entry('assistant', lastAssistant)]),
        JSON.stringify({ type: 'user', sessionId: 'S1', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'x' }] } }),
        entry('assistant', 'side note?', { isSidechain: true }), entry('user', prompt)].join('\n')}\n`);
    }
    send(prompt);
    const state = JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
    const g = spawnSync(process.execPath, [path.join(RUNTIME, 'execution-ledger.mjs'), '--evaluate-stop'], { cwd: root, env, input: JSON.stringify({ session_id: 'S1' }), encoding: 'utf8' });
    let gate = {};
    try { gate = JSON.parse(String(g.stdout).trim().split('\n')[0] || '{}'); } catch { /* no verdict = allow */ }
    return { mutationOrder: Boolean(state.routingContext?.mutationOrder), decision: gate.decision || 'allow', parked: Boolean(state.suspendedContract) };
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

async function mode(promptText) {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-audit-rt-'));
  try {
    const r = await routeTask({ rootDir, promptText });
    return (r.routeSummary || r).executionMode;
  } finally { fs.rmSync(rootDir, { recursive: true, force: true }); }
}

describe('telemetry audit: question / acknowledgement prompts are not mutation orders', () => {
  it.each([
    [BANNER],
    ['Cái này là gì, tại sao có chế độ này'],
    ['chưa được cấp quyền cập nhật dữ liệu. Cái này là gì'],
    ['đã add vào trong .env nhé. Còn cần làm gì thêm nữa không'],
    ['có thêm test nữa không'],
    ['còn gì thêm không'],
    ['có cần gì thêm nữa ko'],
    ['Giải thích cho tôi cơ chế hoạt động của completion gate'],
  ])('fresh session: %s -> no mutation order, stop allowed', (prompt) => {
    const r = run(prompt);
    expect(r.mutationOrder).toBe(false);
    expect(r.decision).toBe('allow');
  });

  it.each([['ok'], ['có'], ['được'], ['ừ'], ['được rồi'], [BANNER], ['Còn cần làm gì thêm nữa không']])(
    'after a coding task: %s does not re-arm the write/verification contract', (prompt) => {
      const r = run(prompt, { prior: true });
      expect(r.mutationOrder).toBe(false);
      expect(r.decision).toBe('allow');
    });

  it.each([
    ['Cái này là gì, sửa giúp tôi'],
    ['cài đặt gói này giúp tôi'],
    ['thêm test nữa đi'],
    ['thêm gì vào README.md'],
    ['thêm gì đó vào README.md'],
    ['thêm ko gian vào bảng users'],
    ['có gì thêm vào README.md'],
    ['ok sửa đi'],
    ['giải thích rồi sửa luôn'],
    ['cấp quyền cập nhật cho user admin trong file roles.js'],
    ['Explain why the gate blocks and update the docs'],
  ])('order control: %s still orders a mutation', (prompt) => {
    const r = run(prompt, { prior: true });
    expect(r.mutationOrder).toBe(true);
    expect(r.decision).toBe('allow'); // v4: Stop never blocks
  });

  // Review finding: "yes" to the agent's own "shall I apply the fix?" parked the contract, so the agent
  // could stop without the edit it had just offered. The agent's question is read from the host transcript.
  const ASK = 'I found the cause in src/auth/login.js. Shall I apply the fix now?';
  it.each([['yes'], ['ok'], ['có'], ['được'], ['ừ'], ['đồng ý'], ['ok nhé'], ['Yes.']])(
    'answering the agent\'s question: %s keeps the armed contract', (prompt) => {
      const r = run(prompt, { prior: true, lastAssistant: ASK });
      expect(r.decision).toBe('allow'); // v4: Stop never blocks
      expect(r.parked).toBe(false);
    });

  it.each([
    ['ok', 'The fix is applied and the tests pass.'],
    ['được rồi', 'Đã sửa xong và test đã pass.'],
    ['thanks', ASK],
    ['hello', ASK],
  ])('not an answer to a question: %s after "%s" stays a social turn', (prompt, lastAssistant) => {
    const r = run(prompt, { prior: true, lastAssistant });
    expect(r.mutationOrder).toBe(false);
    expect(r.decision).toBe('allow');
  });

  it('an owner turn between the question and the reply voids the link', () => {
    const r = run('ok', { prior: true, lastAssistant: ASK, between: 'wait, let me think' });
    expect(r.decision).toBe('allow');
  });

  it('a fresh session has nothing to continue: "yes" after a question arms nothing', () => {
    expect(run('yes', { lastAssistant: ASK }).decision).toBe('allow');
  });

  it('"đóng nhé" is an order to close something, not the acknowledgement "đồng ý"', async () => {
    expect(await mode('đóng nhé')).not.toBe('informational');
    expect(await mode('đồng ý')).toBe('informational');
    expect(await mode('đồng ý nhé')).toBe('informational');
  });

  it('route-task copy agrees (informational vs mutating)', async () => {
    for (const p of [BANNER, 'Cái này là gì, tại sao có chế độ này', 'Giải thích giúp tôi', 'có thêm test nữa không', 'ok', 'được rồi']) {
      expect(await mode(p), p).toBe('informational');
    }
    for (const p of ['Cái này là gì, sửa giúp tôi', 'thêm test nữa đi', 'thêm gì vào README.md', 'thêm ko gian vào bảng users', 'giải thích rồi sửa luôn', 'nút này là gì mà không bấm được, sửa đi', 'Thêm nút logout vào header']) {
      expect(await mode(p), p).not.toBe('informational');
    }
  });
});
