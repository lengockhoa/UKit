// "Answer only and change nothing: which file ...?" is a question. The Stop gate must not demand fix evidence for it.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { declaredReadOnly } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const T = path.resolve('template_project/.claude');
const QUESTION = 'One question, answer only and change nothing: which file and function decide how the odd cents of a refund are assigned, and to which share do they go?';
let tmp;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ans-'));
  fs.mkdirSync(path.join(tmp, '.claude/ukit/index'), { recursive: true });
  for (const f of ['route-catalog.mjs', 'lane-signals.mjs', 'publication-intent.mjs']) fs.copyFileSync(path.join(T, 'ukit/index', f), path.join(tmp, '.claude/ukit/index', f));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));
const env = () => ({ ...process.env, CLAUDE_PROJECT_DIR: tmp });
function stopAfter(prompt) {
  execFileSync(path.join(T, 'hooks/skill-router.sh'), [], { cwd: tmp, env: env(), input: JSON.stringify({ session_id: 'S', prompt }), stdio: 'pipe' });
  const f = path.join(tmp, '.claude/ukit/skill-router-state.json');
  const state = JSON.parse(fs.readFileSync(f, 'utf8'));
  // The mutating lane the live run was routed to (local-fix); the gate reconciles it from the prompt.
  state.routeSummary = { ...(state.routeSummary || {}), executionMode: 'local-fix', executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] } };
  fs.writeFileSync(f, JSON.stringify(state));
  const r = spawnSync(process.execPath, [path.join(T, 'ukit/runtime/execution-ledger.mjs'), '--evaluate-stop'], { cwd: tmp, env: env(), encoding: 'utf8', input: JSON.stringify({ hook_event_name: 'Stop', session_id: 'S' }) });
  return { order: state.routingContext?.mutationOrder, out: r.stdout };
}

describe('answer-only prompts', () => {
  it('a question marked answer-only ends without a fix-evidence block', () => {
    const r = stopAfter(QUESTION);
    expect(r.order).toBe(false);
    expect(r.out).not.toContain('"decision":"block"');
  });
  it('a real change order still owes write and verification evidence', () => {
    const r = stopAfter('Fix src/a.js. Answer only with the diff.');
    expect(r.order).toBe(true);
    expect(r.out).toContain('"decision":"block"');
  });
  it('a prompt that bans every change ends without a fix-evidence block', () => {
    const r = stopAfter('Launch three Explore subagents: one reports what src/a.js exports. Then give me the three answers. Change no file.');
    expect(r.order).toBe(false);
    expect(r.out).not.toContain('"decision":"block"');
  });
  it.each(['Read src/a.js and explain it. Do not change any file.', 'Which file holds the total? Change no code.', 'Tìm hiểu src/a.js. Không thay đổi file nào.'])('no write asked: %s', (p) => expect(declaredReadOnly(p)).toBe(true));
  it.each(['Fix src/a.js. Change no other file.', 'Do not change any file, except src/a.js: fix the sum there', 'Do not change any files until the test fails, then fix src/a.js', 'Rename the flag. Touch nothing under test/.', 'Change no file yet. Then fix src/a.js.'])('a limited ban keeps the order: %s', (p) => expect(declaredReadOnly(p)).toBe(false));
  it.each([QUESTION, 'Answer only: which file owns refunds?', 'Chỉ trả lời: file nào xử lý hoàn tiền?'])('read-only: %s', (p) => expect(declaredReadOnly(p)).toBe(true));
  it.each(['Answer only after you fix the bug', 'Answer only: is it broken? Then fix src/b.js', 'Answer only, but update the README',
    'Fix the bug and change nothing else', 'Chỉ trả lời câu hỏi rồi sửa src/a.js'])('still an order: %s', (p) => expect(declaredReadOnly(p)).toBe(false));
});
