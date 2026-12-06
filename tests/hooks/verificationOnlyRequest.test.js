import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { classifyTaskSemantics as classifyInstalled, applyTaskSemantics as applyInstalled } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { classifyTaskSemantics as classifySrc, applyTaskSemantics as applySrc } from '../../src/core/executionContracts.js';

// "Final E2E Acceptance Confirmation" prompt: a verification-only request ("Verify ...", "Re-run ...") whose Stop
// was blocked with "missing write-evidence ... contract=CODE_IMPLEMENTATION accepted-count=0". Two causes:
//  1. the vocabulary scans counted nouns/compounds ("Stop Coordinator fix", "re-run", "template/install",
//     "source change") and a negated list led by a non-mutation verb ("Do not retry ..., modify ...") as orders;
//  2. a docs/WORKLOG.md edit then satisfied the implementation write because the prompt merely named STATUS.md.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'skill-router.sh');
const CATALOG = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');
const FINAL_E2E = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'p1', 'final-e2e-confirmation-prompt.txt'), 'utf8');
const OBSERVED_STOP = 'UKit completion gate: missing write-evidence. Pull one bounded indexed source slice, then make the requested Edit/Write in this continuation. [task=task-1c5bc3bd18d2be98ef9b8c73072b2290 contract=CODE_IMPLEMENTATION accepted-count=0 rejected=none]';

let tmp;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-verif-only-'));
  fs.mkdirSync(path.join(tmp, '.claude', 'skills'), { recursive: true });
  fs.mkdirSync(path.join(tmp, '.claude', 'ukit', 'index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(tmp, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'lane-signals.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'lane-signals.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'publication-intent.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'publication-intent.mjs'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function route(prompt, sessionId = 'sess-verif-only') {
  execFileSync(HOOK, [], {
    cwd: tmp,
    env: { ...process.env, CLAUDE_PROJECT_DIR: tmp },
    input: JSON.stringify({ session_id: sessionId, prompt }),
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  return JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
}

describe('verification-only request (Final E2E Acceptance Confirmation fixture)', () => {
  it('observed Stop event is the write-evidence demand this fixture must not reproduce', () => {
    expect(OBSERVED_STOP).toContain('missing write-evidence');
    expect(OBSERVED_STOP).toContain('contract=CODE_IMPLEMENTATION');
  });

  it('src and installed classifiers: READ_ONLY verification-only, verification evidence only', () => {
    for (const [classify, apply] of [[classifyInstalled, applyInstalled], [classifySrc, applySrc]]) {
      const semantic = classify({ promptText: FINAL_E2E });
      expect(semantic).toEqual({ taskKind: 'READ_ONLY', verificationOnly: true });
      const contract = apply({ completionEvidence: ['write-evidence'] }, semantic);
      expect(contract.completionEvidence).toEqual(['verification-evidence']);
    }
  });

  it('real hook route: no mutation order, READ_ONLY contract with verification evidence', () => {
    const state = route(FINAL_E2E);
    expect(state.routingContext.mutationOrder).toBe(false);
    const contract = state.routeSummary.executionContract;
    expect(contract.taskKind).toBe('READ_ONLY');
    expect(contract.completionEvidence).toEqual(['verification-evidence']);
  });

  it('Stop gate demands verification, never a fabricated write', () => {
    const state = route(FINAL_E2E);
    const r = evaluateCompletion({ state, ledger: {} });
    expect(r.continue).toBe(true);
    expect(r.missingEvidence).toEqual(['verification-evidence']);
  });
});

describe('implementation / mixed / release requests keep their obligations', () => {
  it.each([
    'Verify and fix the failing tests.',
    'Verify the failing test, then fix src/auth.js.',
    'Verify the output and update docs/STATUS.md.',
    'Verify the schema. Run the migration script.',
    'Verify the change, make the tests pass.',
    'Implement ellipsize in src/text.js and run npm test to verify.',
  ])('still an implementation order: %s', (prompt) => {
    for (const classify of [classifyInstalled, classifySrc]) {
      expect(classify({ promptText: prompt }).verificationOnly).toBeUndefined();
      expect(classify({ promptText: prompt }).taskKind).not.toBe('READ_ONLY');
    }
    const state = route(prompt);
    expect(state.routingContext.mutationOrder).toBe(true);
  });

  it.each([
    'Verify the build passes, then publish to npm.',
    'Verify the release is ready and run npm publish.',
    'Confirm the service is healthy, then restart the worker.',
    'Do not modify source code, but restart the api service and verify it responds.',
    'Cancel cron abcd1234 if it exists, then verify it is absent.',
  ])('release / operation order is not a verification-only request: %s', (prompt) => {
    for (const classify of [classifyInstalled, classifySrc]) {
      const r = classify({ promptText: prompt });
      expect(r.verificationOnly).toBeUndefined();
      expect(r.taskKind).not.toBe('READ_ONLY');
    }
  });
});

describe('bookkeeping docs do not substitute for the implementation write', () => {
  const state = (prompt) => ({
    routingContext: { lastExplicitUserPromptText: prompt, mutationOrder: true },
    routeSummary: { executionMode: 'local-build', executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence'] } },
  });
  const docsOnly = (file) => ({ writeSucceeded: true, substantiveWrite: false, receipts: [{ kind: 'write', success: true, file }] });

  it('a WORKLOG edit does not satisfy write-evidence when the prompt only names STATUS.md', () => {
    const r = evaluateCompletion({ state: state('Re-run the gate, ensuring the corrected STATUS.md budget passes. Add a retry to src/queue.js.'), ledger: docsOnly('/p/docs/WORKLOG.md') });
    expect(r.continue).toBe(true);
    expect(r.missingEvidence).toContain('write-evidence');
  });

  it('the named bookkeeping file still satisfies its own request', () => {
    const r = evaluateCompletion({ state: state('Update docs/WORKLOG.md with the release notes.'), ledger: docsOnly('/p/docs/WORKLOG.md') });
    expect(r.missingEvidence ?? []).not.toContain('write-evidence');
  });

  it('a real source write satisfies write-evidence', () => {
    const r = evaluateCompletion({ state: state('Add a retry to src/queue.js.'), ledger: { writeSucceeded: true, substantiveWrite: true, receipts: [{ kind: 'write', success: true, file: '/p/src/queue.js' }] } });
    expect(r.missingEvidence ?? []).not.toContain('write-evidence');
  });
});
