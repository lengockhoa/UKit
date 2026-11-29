// Generic owner-only confirmation (pending-confirmation.mjs): one pending proposal per session, answered in plain
// words. Unit + gate-level cases; own mkdtemp per test, removed in afterEach.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve('.');
const MOD = path.join(ROOT, 'template_project/.claude/ukit/runtime/pending-confirmation.mjs');
const pc = await import(pathToFileURL(MOD).href);
const gate = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/hooks/sol-review-gate.mjs')).href);

let tmp; let SID; let n = 0;
beforeEach(() => {
  SID = `conf-${process.pid}-${++n}`;
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-confirm-')));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const route = (task, engine = 'claude') => {
  const d = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${SID}.json`), JSON.stringify({ sessionId: SID, engine, taskInstanceId: task }));
};
const propose = (extra = {}) => pc.proposeConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', summary: 'tạo bucket S3 mới', impact: 'phát sinh chi phí', ...extra });
const prompt = (text, extra = {}, env = {}) => gate.runHook({ projectRoot: tmp, env: { CLAUDE_PROJECT_DIR: tmp, ...env }, payload: { hook_event_name: 'UserPromptSubmit', session_id: SID, prompt: text, ...extra } });

describe('classifyConfirmationReply', () => {
  it.each(['Có', 'OK', 'ok nhé', 'đồng ý', 'cứ làm theo đề xuất', 'Được', 'yes'])('yes: %s', (t) => {
    expect(pc.classifyConfirmationReply(t)).toBe('yes');
  });
  it.each(['Không', 'thôi', 'không cần', 'bỏ qua', 'no'])('no: %s', (t) => {
    expect(pc.classifyConfirmationReply(t)).toBe('no');
  });
  it.each(['có không?', 'ok thôi', 'stop', 'dừng lại', 'ok nhưng đổi tên bucket thành logs', '', 'có '.repeat(12)])('ambiguous/null: %s', (t) => {
    expect(pc.classifyConfirmationReply(t)).toBeNull();
  });
});

describe('resolveConfirmation', () => {
  it('Có confirms exactly once (duplicate reply finds nothing pending)', () => {
    const p = propose();
    expect(pc.renderProposal(p)).toMatch(/“Có” \(Đề xuất\).*“Không”.*\[ukit-confirm C-/);
    expect(pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', reply: 'Có' }).status).toBe('confirmed');
    expect(pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', reply: 'Có' }).status).toBe('none');
  });
  it('Không declines; ambiguous text keeps it pending', () => {
    propose();
    expect(pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, reply: 'đổi sang GCS được không?' }).status).toBe('ambiguous');
    expect(pc.readPendingConfirmation(tmp, SID)).toBeTruthy();
    expect(pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, reply: 'Không' }).status).toBe('declined');
    expect(pc.readPendingConfirmation(tmp, SID)).toBeNull();
  });
  it('a different live task never consumes the proposal (stays pending)', () => {
    propose();
    expect(pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T2', reply: 'Có' }).status).toBe('wrong-task');
    expect(pc.readPendingConfirmation(tmp, SID)).toBeTruthy();
  });
  it('an expired proposal is reported and never executed', () => {
    const now = Date.now();
    propose({ ttlMs: 1000, now });
    const r = pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', reply: 'Có', now: now + 5000 });
    expect(r.status).toBe('expired');
    expect(pc.resolveConfirmation({ projectRoot: tmp, sessionId: SID, taskInstanceId: 'T1', reply: 'Có', now: now + 6000 }).status).toBe('none');
  });
  it('another session never sees this session proposal', () => {
    propose();
    expect(pc.resolveConfirmation({ projectRoot: tmp, sessionId: `${SID}-other`, reply: 'Có' }).status).toBe('none');
  });
});

describe('plain-words answers through the UserPromptSubmit gate', () => {
  it('Có on the same task resolves it and tells the agent to continue the same task', async () => {
    route('T1'); propose();
    const r = await prompt('Có');
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/Owner xác nhận đề xuất "tạo bucket S3 mới".*tiếp tục cùng task/);
    expect(r.stdout).not.toMatch(/hookSpecificOutput/); // plain text: skill-router still runs
    expect((await prompt('Có')).stdout).toBe(''); // duplicate: nothing pending
  });
  it('Không declines without asking again', async () => {
    route('T1'); propose();
    expect((await prompt('thôi')).stdout).toMatch(/từ chối.*không hỏi lại/);
  });
  it('owner STOP cancels the pending proposal', async () => {
    route('T1'); propose();
    expect((await prompt('dừng lại')).stdout).toBe('');
    expect(pc.readPendingConfirmation(tmp, SID)).toBeNull();
    expect(JSON.parse(fs.readFileSync(pc.confirmationFile(tmp, SID), 'utf8')).status).toBe('cancelled');
  });
  it('omp: the same taskInstanceId resolves on the omp-stamped route', async () => {
    route('T1', 'omp'); propose();
    expect((await prompt('ok', { ukit_harness: 'omp' }, { UKIT_HARNESS: 'omp' })).stdout).toMatch(/Owner xác nhận/);
  });
  it('a system-injected prompt never answers for the owner', async () => {
    route('T1'); propose();
    expect((await prompt('Có', { ukit_prompt_origin: 'system' })).stdout).toBe('');
    expect(pc.readPendingConfirmation(tmp, SID)).toBeTruthy();
  });
});

describe('CLI', () => {
  it('registers only generic proposals (Sol review never creates one)', () => {
    const run = (args) => spawnSync(process.execPath, [MOD, ...args, '--root', tmp, '--session', SID], { encoding: 'utf8', env: { ...process.env, CLAUDE_CODE_SESSION_ID: '', CLAUDE_SESSION_ID: '', OMP_SESSION_ID: '', CODEX_SESSION_ID: '' } });
    const bad = run(['propose', '--summary', 'x', '--kind', 'sol-review-attach']);
    expect(bad.status).toBe(2);
    const ok = run(['propose', '--summary', 'xoá dữ liệu staging', '--impact', 'mất dữ liệu']);
    expect(ok.status).toBe(0);
    expect(JSON.parse(ok.stdout)).toMatchObject({ status: 'pending', options: ['Có (Đề xuất)', 'Không'] });
  });
});
