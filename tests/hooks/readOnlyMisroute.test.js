import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// C100 P1 — a READ_ONLY smoke prompt was stamped mutationOrder:true because the descriptive
// clause "hooks vừa được cài đặt" left the verb "cài" as a surviving imperative, so the
// completion gate demanded write/verification evidence for a task that forbids edits.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'skill-router.sh');
const CATALOG = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');

const SMOKE_PROMPT = `UKIT C100 — LIVE SMOKE TEST

Đây là một nhiệm vụ READ_ONLY, chỉ xác minh bản C100 hooks vừa được cài đặt.

Hãy kiểm tra:
- Installed Stop Hook đã dùng loop-breaker mới.
- Handoff C100 vẫn PAUSED.

Chỉ đọc, không sửa file.
Không chạy full suite.
Không resume handoff.
Không push, merge hoặc publish.

Trả lời ngắn gọn kết quả PASS/FAIL.`;

let tmp;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-readonly-'));
  fs.mkdirSync(path.join(tmp, '.claude', 'skills'), { recursive: true });
  fs.mkdirSync(path.join(tmp, '.claude', 'ukit', 'index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(tmp, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function route(prompt, sessionId = 'sess-a') {
  execFileSync(HOOK, [], {
    cwd: tmp,
    env: { ...process.env, CLAUDE_PROJECT_DIR: tmp },
    input: JSON.stringify({ session_id: sessionId, prompt }),
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const state = JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
  return state.routingContext;
}

const MUTATING_STATE = (routingContext) => ({
  requestKey: 'req-1',
  routingContext,
  routeSummary: {
    executionMode: 'local-fix',
    executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
  },
});

describe('router stamps READ_ONLY prompts as non-mutating', () => {
  it('stamps the live smoke prompt mutationOrder:false (descriptive "vừa được cài đặt" is not an order)', () => {
    expect(route(SMOKE_PROMPT).mutationOrder).toBe(false);
  });

  it.each([
    'bản hooks đã cài đặt có khớp commit không? chỉ đọc',
    'Chỉ xác minh các file vừa được sửa, không sửa gì thêm',
    'hooks da cai dat, chi kiem tra',
  ])('stamps descriptive past-state clause mutationOrder:false: %s', (prompt) => {
    expect(route(prompt).mutationOrder).toBe(false);
  });

  it.each([
    'hãy cài đặt hooks',
    'hooks đã cài đặt. Hãy cài đặt lại hooks',
    'verify vừa được cài đặt xong, hãy xóa file .env',
    'hooks cần được cài đặt',
    'bản hooks vừa cài đặt, sửa lỗi login luôn',
  ])('keeps a real order mutating (no bypass): %s', (prompt) => {
    expect(route(prompt).mutationOrder).toBe(true);
  });

  it.each([
    'Do not implement, fix, or refactor anything. Just plan.',
    'Do NOT implement, fix, refactor or edit source files.',
    'Không được implement, sửa, refactor hay chỉnh source.',
    'KHÔNG implement, KHÔNG fix, KHÔNG refactor, KHÔNG sửa source',
    'Rules:\n- do NOT implement\n- do NOT fix\n- do NOT edit code',
    'Tuyệt đối không implement, fix hay sửa code.',
  ])('a negated verb LIST is not an order (handoff-create rules text): %s', (prompt) => {
    expect(route(prompt).mutationOrder).toBe(false);
  });

  it.each([
    'Do not implement, fix, or refactor — and then fix the login bug',
    'Do not implement the dashboard. Fix the login bug.',
    'Do not touch tests, and fix the login bug',
  ])('a negated list never hides a later real order: %s', (prompt) => {
    expect(route(prompt).mutationOrder).toBe(true);
  });

  it('a new session/prompt does not inherit the previous prompt mode', () => {
    expect(route('implement the export feature', 'sess-1').mutationOrder).toBe(true);
    expect(route(SMOKE_PROMPT, 'sess-2').mutationOrder).toBe(false);
    expect(route('fix the login bug now', 'sess-3').mutationOrder).toBe(true);
  });
});

describe('completion gate evidence contract by trusted mode', () => {
  it('READ_ONLY (mutationOrder:false) with no writes: stop released first time', () => {
    const r = evaluateCompletion({ state: MUTATING_STATE({ mutationOrder: false }), ledger: {} });
    expect(r.continue).toBe(false);
    expect(r.gateRelease).toBe('no-mutation-order');
  });

  it('REPORT_ONLY (planOnly:true) with no writes: stop released first time', () => {
    const r = evaluateCompletion({ state: MUTATING_STATE({ mutationOrder: true, planOnly: true }), ledger: {} });
    expect(r.continue).toBe(false);
    expect(r.gateRelease).toBe('no-mutation-order');
  });

  it('IMPLEMENTATION missing evidence: blocked', () => {
    const r = evaluateCompletion({ state: MUTATING_STATE({ mutationOrder: true }), ledger: {} });
    expect(r.continue).toBe(true);
    expect(r.missingEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
  });

  it('unknown mode (no stamp) is never treated as READ_ONLY', () => {
    for (const rc of [{}, { mutationOrder: null, planOnly: null }]) {
      const r = evaluateCompletion({ state: MUTATING_STATE(rc), ledger: {} });
      expect(r.continue).toBe(true);
      expect(r.gateRelease).toBeUndefined();
    }
  });

  it('a read-only stamp does not excuse an actual edit attempt', () => {
    const r = evaluateCompletion({
      state: MUTATING_STATE({ mutationOrder: false }),
      ledger: { writeAttempted: true },
    });
    expect(r.gateRelease).toBeUndefined();
  });

  it('IMPLEMENTATION with write + verification receipts: allowed', () => {
    const ledger = {
      writeAttempted: true,
      writeSucceeded: true,
      verificationAttempted: true,
      verificationSucceeded: true,
      verificationFailed: false,
      receipts: [
        { ts: 1, kind: 'write', success: true, toolName: 'Edit', file: path.join(tmp, 'a.js') },
        { ts: 2, kind: 'verification', success: true, toolName: 'Bash', command: 'yarn test' },
      ],
    };
    const r = evaluateCompletion({ state: MUTATING_STATE({ mutationOrder: true }), ledger });
    expect(r.continue).toBe(false);
    expect(r.missingEvidence ?? []).toEqual([]);
  });
});
