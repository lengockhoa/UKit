import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { classifyTaskSemantics as classifyInstalled, isVerificationOnlyRequest as isVerifyInstalled } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { classifyTaskSemantics as classifySrc, isVerificationOnlyRequest as isVerifySrc } from '../../src/core/executionContracts.js';

// Conditional source-fix release gate. Under a declared verification purpose, a conditional repair branch that
// orders release/publish owes release proof only once the request's OWN substantive source write lands inside the
// project. Bookkeeping, disposable setup outside the project, a no-source request, and an explicit negation keep
// their existing behaviour. Unconditional release orders are unchanged.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CONSUMER = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'p1', 'consumer-conditional-verification-prompt.txt'), 'utf8');
const CLASSIFIERS = [['installed resolver', classifyInstalled, isVerifyInstalled], ['src core', classifySrc, isVerifySrc]];
const READ_ONLY_STATE = (prompt) => ({
  routingContext: { lastExplicitUserPromptText: prompt, mutationOrder: false },
  routeSummary: {
    executionMode: 'find-cause',
    executionContract: { taskKind: 'READ_ONLY', verificationOnly: true, completionEvidence: ['verification-evidence'] },
  },
});
const VERIFIED = { verificationSucceeded: true, targetedVerificationSucceeded: true };

describe('classifier: narrowed conditional and disposable-setup erasers', () => {
  it.each(CLASSIFIERS)('%s: same-sentence setup and unconditional fix keep the order', (_name, classify, isVerify) => {
    const prompt = 'Mục tiêu: xác nhận gate. Tạo project thử nghiệm độc lập và sửa src/auth.js.';
    expect(isVerify(prompt)).toBe(false);
    expect(classify({ promptText: prompt }).taskKind).not.toBe('READ_ONLY');
  });

  it.each(CLASSIFIERS)('%s: a conditional without a defect/repair head is not erased', (_name, classify, isVerify) => {
    const prompt = 'Mục tiêu: xác nhận gate. Nếu cần restart service, xóa cron abcd1234.';
    expect(isVerify(prompt)).toBe(false);
    expect(classify({ promptText: prompt }).taskKind).not.toBe('READ_ONLY');
  });

  it.each(CLASSIFIERS)('%s: a quoted goal label does not declare the verification purpose (control)', (_name, classify, isVerify) => {
    const prompt = '"Mục tiêu: xác nhận gate." Nếu phát hiện lỗi, sửa src/auth.js.';
    expect(isVerify(prompt)).toBe(false);
    expect(classify({ promptText: prompt }).taskKind).not.toBe('READ_ONLY');
  });

  it.each(CLASSIFIERS)('%s: the exact authoritative prompt still classifies verification-only (regression guard)', (_name, classify, isVerify) => {
    expect(isVerify(CONSUMER)).toBe(true);
    expect(classify({ promptText: CONSUMER })).toEqual({ taskKind: 'READ_ONLY', verificationOnly: true });
  });
});

describe('evaluator: conditional source-fix branch owes release proof only after an owned in-project source write', () => {
  let root;
  let outside;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cond-release-'));
    outside = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cond-outside-'));
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'ukit-consumer', version: '3.4.49' }));
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });

  const sourceWrite = (file) => ({ writeAttempted: true, writeSucceeded: true, substantiveWrite: true, receipts: [{ kind: 'write', success: true, file }] });

  it('exact fixture: a real in-project source write with current verification still owes release-publication (RED)', () => {
    const ledger = { ...VERIFIED, ...sourceWrite(path.join(root, 'src', 'queue.js')) };
    const r = evaluateCompletion({ state: READ_ONLY_STATE(CONSUMER), ledger, cwd: root });
    expect(r.continue).toBe(true);
    expect(r.missingEvidence).toContain('release-publication');
  });

  it('controls: no source write, bookkeeping-only write, or disposable setup outside the project owe no release', () => {
    const cases = [
      { verificationSucceeded: true, writeAttempted: false, receipts: [] },
      { ...VERIFIED, writeAttempted: true, writeSucceeded: true, substantiveWrite: false, receipts: [{ kind: 'write', success: true, file: path.join(root, 'docs', 'WORKLOG.md') }] },
      { ...VERIFIED, ...sourceWrite(path.join(outside, 'consumer', 'src', 'a.js')) },
    ];
    for (const ledger of cases) {
      const r = evaluateCompletion({ state: READ_ONLY_STATE(CONSUMER), ledger, cwd: root });
      expect(r.missingEvidence ?? []).not.toContain('release-publication');
    }
  });

  it('control: an explicit negation inside the conditional branch does not activate the release demand', () => {
    const prompt = 'Mục tiêu: xác nhận gate. Nếu phát hiện lỗi, sửa src/queue.js và không publish.';
    const r = evaluateCompletion({ state: READ_ONLY_STATE(prompt), ledger: { ...VERIFIED, ...sourceWrite(path.join(root, 'src', 'queue.js')) }, cwd: root });
    expect(r.missingEvidence ?? []).not.toContain('release-publication');
  });

  it('control: an unconditional release order still owes release proof without a conditional branch', () => {
    const prompt = 'Implement src/queue.js and run npm publish.';
    const r = evaluateCompletion({ state: READ_ONLY_STATE(prompt), ledger: { ...VERIFIED, ...sourceWrite(path.join(root, 'src', 'queue.js')) }, cwd: root });
    expect(r.missingEvidence).toContain('release-publication');
  });

  it('a recorded release proof for the current package version satisfies the conditional demand', () => {
    const ledger = {
      ...VERIFIED,
      ...sourceWrite(path.join(root, 'src', 'queue.js')),
      taskInstanceId: 'task-owned', sessionKey: 'session-owned',
      operationBank: {
        release: {
          mutation: { success: true, sequence: 1, toolUseId: 'tu-publish', taskInstanceId: 'task-owned', sessionKey: 'session-owned',
            operation: { domain: 'release', target: 'npm-publish', scope: 'ukit-consumer', complete: true, state: 'published:ukit-consumer@3.4.49' } },
          state: { success: true, sequence: 2, toolUseId: 'tu-view', taskInstanceId: 'task-owned', sessionKey: 'session-owned',
            operation: { domain: 'release', scope: 'ukit-consumer', complete: true, state: 'published:ukit-consumer@3.4.49' } },
        },
      },
    };
    const r = evaluateCompletion({ state: READ_ONLY_STATE(CONSUMER), ledger, cwd: root });
    expect(r.missingEvidence ?? []).not.toContain('release-publication');
  });
});
