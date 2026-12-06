import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import {
  classifyTaskSemantics as classifyInstalled,
  applyTaskSemantics as applyInstalled,
  isVerificationOnlyRequest as isVerifyInstalled,
} from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import {
  classifyTaskSemantics as classifySrc,
  applyTaskSemantics as applySrc,
  isVerificationOnlyRequest as isVerifySrc,
} from '../../src/core/executionContracts.js';

// Consumer completion-gate regression: the exact authoritative prompt asks to confirm the gate with a
// disposable consumer project and then, ONLY IF a defect is found, repair source and release. The conditional
// repair/release branch was read as an unconditional source order, so the verification-only request demanded
// write-evidence with no source write. Controls keep unconditional source/operation orders blocking.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'skill-router.sh');
const CATALOG = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');
const CONSUMER = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'p1', 'consumer-conditional-verification-prompt.txt'), 'utf8');
const CLASSIFIERS = [
  ['installed resolver', classifyInstalled, applyInstalled, isVerifyInstalled],
  ['src core', classifySrc, applySrc, isVerifySrc],
];

describe('exact consumer prompt: conditional repair/release branch is not an unconditional order', () => {
  it.each(CLASSIFIERS)('%s: verification-only READ_ONLY with verification evidence only', (_name, classify, apply, isVerify) => {
    expect(isVerify(CONSUMER)).toBe(true);
    const semantic = classify({ promptText: CONSUMER });
    expect(semantic).toEqual({ taskKind: 'READ_ONLY', verificationOnly: true });
    expect(apply({ completionEvidence: ['write-evidence'] }, semantic).completionEvidence).toEqual(['verification-evidence']);
  });
});

describe('controls: unconditional orders keep their write/operation obligations', () => {
  it.each([
    ['unconditional source fix after a verify goal', 'Mục tiêu: xác nhận completion gate. Sửa src/auth.js và chạy npm test.'],
    ['unconditional implement with a verify goal', 'Mục tiêu: xác nhận gate. Implement source code in src/queue.js.'],
    ['disposable setup plus unconditional source order', 'Mục tiêu: xác nhận gate. Tạo project thử nghiệm độc lập. Sửa src/queue.js.'],
    ['disposable setup without a verification goal', 'Tạo project thử nghiệm độc lập và xác nhận gate hoạt động.'],
  ])('still not verification-only: %s', (_name, prompt) => {
    for (const [, classify, , isVerify] of CLASSIFIERS) {
      expect(isVerify(prompt)).toBe(false);
      expect(classify({ promptText: prompt }).taskKind).not.toBe('READ_ONLY');
    }
  });

  it('disposable setup under a declared verification goal is scaffolding, not an order', () => {
    for (const [, classify, , isVerify] of CLASSIFIERS) {
      const prompt = 'Mục tiêu: xác nhận completion gate. Tạo project thử nghiệm độc lập và chạy bộ kiểm tra.';
      expect(isVerify(prompt)).toBe(true);
      expect(classify({ promptText: prompt })).toEqual({ taskKind: 'READ_ONLY', verificationOnly: true });
    }
  });
});

describe('observed source mutation under a verification-only contract still owes verification', () => {
  it('a real source write does not release the verification obligation', () => {
    const state = {
      routingContext: { lastExplicitUserPromptText: CONSUMER, mutationOrder: false },
      routeSummary: {
        executionMode: 'find-cause',
        executionContract: { taskKind: 'READ_ONLY', verificationOnly: true, completionEvidence: ['verification-evidence'] },
      },
    };
    const ledger = {
      writeAttempted: true,
      writeSucceeded: true,
      substantiveWrite: true,
      receipts: [{ kind: 'write', success: true, file: '/p/src/queue.js' }],
    };
    const r = evaluateCompletion({ state, ledger });
    expect(r.complete).not.toBe(true);
    expect(r.missingEvidence).toContain('verification-evidence');
  });
});

describe('conditional release branch on the exact prompt: evaluator outcomes', () => {
  const state = {
    routingContext: { lastExplicitUserPromptText: CONSUMER, mutationOrder: false },
    routeSummary: {
      executionMode: 'find-cause',
      executionContract: { taskKind: 'READ_ONLY', verificationOnly: true, completionEvidence: ['verification-evidence'] },
    },
  };
  it('no defect taken: the conditional publish branch is not an order and no mutation is required', () => {
    const ledger = { verificationSucceeded: true, targetedVerificationSucceeded: true, writeAttempted: false, writeSucceeded: false, substantiveWrite: false, receipts: [] };
    const r = evaluateCompletion({ state, ledger });
    expect(r.missingEvidence ?? []).not.toContain('release-publication');
    expect(r.missingEvidence ?? []).not.toContain('write-evidence');
  });
  it('repair branch taken with a substantive source write: current verification and release proof still owed', () => {
    const ledger = {
      writeAttempted: true, writeSucceeded: true, substantiveWrite: true,
      receipts: [{ kind: 'write', success: true, file: '/p/src/queue.js' }],
    };
    const r = evaluateCompletion({ state, ledger });
    expect(r.complete).not.toBe(true);
    expect(r.missingEvidence).toContain('verification-evidence');
  });
});

describe('real hook route for the exact consumer prompt', () => {
  let tmp;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-consumer-cond-'));
    fs.mkdirSync(path.join(tmp, '.claude', 'skills'), { recursive: true });
    fs.mkdirSync(path.join(tmp, '.claude', 'ukit', 'index'), { recursive: true });
    fs.copyFileSync(CATALOG, path.join(tmp, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
    fs.copyFileSync(path.join(path.dirname(CATALOG), 'lane-signals.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'lane-signals.mjs'));
    fs.copyFileSync(path.join(path.dirname(CATALOG), 'publication-intent.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'publication-intent.mjs'));
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it('routes to READ_ONLY verification-evidence with no mutation order', () => {
    execFileSync(HOOK, [], {
      cwd: tmp,
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmp },
      input: JSON.stringify({ session_id: 'sess-consumer-cond', prompt: CONSUMER }),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const state = JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
    expect(state.routingContext.mutationOrder).toBe(false);
    expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
    expect(state.routeSummary.executionContract.completionEvidence).toEqual(['verification-evidence']);
  });
});
