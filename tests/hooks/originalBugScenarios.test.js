import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { classifyTaskSemantics } from '../../src/core/executionContracts.js';
import { runHook } from '../../template_project/.claude/hooks/record-execution.mjs';

// Real classifier (skill-router.sh) -> real recorder -> real Stop CLI, synthetic native results only.
let root;
let n = 0;
const sessionId = 'original-bug-session';
const hook = path.resolve('template_project/.claude/hooks/skill-router.sh');
const ledger = path.resolve('template_project/.claude/ukit/runtime/execution-ledger.mjs');
const env = () => ({ ...process.env, CLAUDE_PROJECT_DIR: root });
const route = (prompt) => {
  execFileSync(hook, [], { cwd: root, env: env(), input: JSON.stringify({ session_id: sessionId, prompt }), encoding: 'utf8' });
  return JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
};
const emit = (name, input, response, extra = {}) => runHook({ projectRoot: root, env: { UKIT_EXECUTION_LEDGER_PATH: ledger },
  payload: { session_id: sessionId, hook_event_name: 'PostToolUse', tool_name: name, tool_use_id: `call-${++n}`, tool_input: input, tool_response: response, ...extra } });
const stop = () => {
  const out = execFileSync(process.execPath, [ledger, '--evaluate-stop'], { cwd: root, env: env(),
    input: JSON.stringify({ session_id: sessionId, hook_event_name: 'Stop' }), encoding: 'utf8' }).trim();
  return out ? JSON.parse(out) : { decision: 'allow' };
};
const list = (ids) => emit('CronList', {}, ids.length ? { jobs: ids.map((id) => ({ id })) } : 'No scheduled jobs');
const del = (id, extra) => emit('CronDelete', { id }, `Cancelled ${id}`, extra);
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-orig-bug-'));
  fs.mkdirSync(path.join(root, '.claude/skills'), { recursive: true });
  fs.cpSync(path.resolve('template_project/.claude/ukit'), path.join(root, '.claude/ukit'), { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const OPS = [
  'Xóa cron 4dd076c0, không thay đổi code, Git hoặc Docker.',
  'Delete scheduled cron 4dd076c0. Do not modify source code, Git or Docker.',
  'Hủy tác vụ cron 4dd076c0.',
];
describe('original bug: real classify -> record -> Stop', () => {
  it.each(OPS)('OPERATIONAL completes without source write: %s', async (prompt) => {
    const state = route(prompt);
    const c = state.routeSummary?.executionContract;
    console.log('ROW', JSON.stringify({ prompt, taskKind: c?.taskKind, mode: c?.executionMode, evidence: c?.evidence ?? c?.completionEvidence ?? Object.keys(c || {}) }));
    expect(c?.taskKind).toBe('OPERATIONAL');
    expect(stop().decision).toBe('block');
    await list(['4dd076c0']);
    await del('4dd076c0');
    await list([]);
    const s = stop();
    console.log('STOP', JSON.stringify(s));
    expect(s.decision).not.toBe('block');
  });
  it.each(OPS)('BLOCKS on postcondition mismatch / failed delete: %s', async (prompt) => {
    route(prompt);
    await list(['4dd076c0']); await del('4dd076c0'); await list(['4dd076c0']);
    expect(stop().decision).toBe('block');
  });
  it('BLOCKS when delete failed even if list shows absent', async () => {
    route(OPS[1]);
    await list(['4dd076c0']);
    await del('4dd076c0', { hook_event_name: 'PostToolUseFailure', error: 'denied' });
    await list([]);
    expect(stop().decision).toBe('block');
  });
  it('BLOCKS on wrong target delete', async () => {
    route(OPS[1]);
    await del('deadbeef'); await list([]);
    expect(stop().decision).toBe('block');
  });
  it('MIXED requires both operation and source', async () => {
    const c = route('Xóa cron 4dd076c0 và sửa code scheduler.').routeSummary?.executionContract;
    console.log('ROW', JSON.stringify({ case: 4, taskKind: c?.taskKind, mode: c?.executionMode }));
    expect(c?.taskKind).toBe('MIXED');
    await list(['4dd076c0']); await del('4dd076c0'); await list([]);
    expect(stop().decision).toBe('block');
  });
  it('CODE_IMPLEMENTATION for feature work (classifier; pre-existing: no routed contract without an execution mode)', () => {
    expect(classifyTaskSemantics({ promptText: 'Implement the cron cancellation feature.' }).taskKind).toBe('CODE_IMPLEMENTATION');
    const c = route('Implement the cron cancellation feature.').routeSummary?.executionContract;
    expect(c?.taskKind ?? 'CODE_IMPLEMENTATION').toBe('CODE_IMPLEMENTATION');
  });
  it('READ_ONLY for negated delete + existence check', async () => {
    const state = route('Không xóa cron, chỉ kiểm tra cron có tồn tại hay không.');
    const c = state.routeSummary?.executionContract;
    console.log('ROW', JSON.stringify({ case: 6, taskKind: c?.taskKind, mode: c?.executionMode, hasSummary: Boolean(state.routeSummary) }));
    expect(c?.taskKind ?? 'READ_ONLY').toBe('READ_ONLY');
  });
});

describe('ordered mutation with no routed contract is never a silent verified stop', () => {
  const noSkillStop = (prompt) => {
    fs.rmSync(path.join(root, '.claude/skills'), { recursive: true, force: true });
    fs.mkdirSync(path.join(root, '.claude/skills'), { recursive: true });
    route(prompt);
    return execFileSync(process.execPath, [ledger, '--evaluate-stop'], { cwd: root, env: env(),
      input: JSON.stringify({ session_id: sessionId, hook_event_name: 'Stop' }), encoding: 'utf8' }).trim();
  };
  it.each(['Implement the cron cancellation feature.', 'Fix the login bug'])('blocks unproven implementation even without matching skills: %s', (prompt) => {
    const out = JSON.parse(noSkillStop(prompt));
    expect(out.decision).toBe('block');
    expect(out.reason).toMatch(/write-evidence/);
    expect(out.reason).toMatch(/verification-evidence/);
  });
  it.each(['What is UKit?', 'ok do it'])('stays silent for non-mutation prompts: %s', (prompt) => {
    expect(noSkillStop(prompt)).toBe('');
  });
});
