import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import {
  evaluateCompletion, hasUnfinishedCompletion,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Request-scoped blocker handling (user-mandated regression contract):
//
// The completion gate checked `ledger.blocker` on the RAW stored ledger BEFORE
// effectiveRequestLedger() scoped it to the current request. The session ledger
// persists until the new task's first receipt re-keys it, so a blocker minted by
// a PREVIOUS task (e.g. its verification-loop escape) leaked into the new task's
// first Stop: the gate released "UKit stopped automatic recovery" without ever
// evaluating the new task's own verification debt.
//
// Contract under test:
//   1. A blocker belonging to the CURRENT request still ends the run — truthfully:
//      continue:false, complete:false, outcome:'blocked' (never a fabricated
//      complete, never another continuation loop).
//   2. A blocker belonging to an OLD request must NOT release the new task's
//      verification — the gate keeps demanding the new request's evidence.

const BLOCKER = {
  kind: 'verification-loop',
  visible: true,
  detail: 'verification "yarn test" failed 2 times in a row with no edit in between — this is a loop, not progress. Report the failing output as a concrete blocker instead of rerunning it.',
  command: 'yarn test',
  ts: 1_700_000_000_000,
};

function stateFor({ promptText, taskInstanceId, requestKey }) {
  return {
    requestKey,
    ...(taskInstanceId ? { taskInstanceId } : {}),
    routingContext: { lastExplicitUserPromptText: promptText },
    routeSummary: {
      executionMode: 'local-fix',
      executionContract: {
        taskKind: 'CODE_IMPLEMENTATION',
        completionEvidence: ['write-evidence', 'verification-evidence'],
      },
    },
  };
}

const promptKey = (text) =>
  `prompt-${crypto.createHash('sha256').update(text).digest('hex').slice(0, 20)}`;

// --- 1. current-task blocker: a truthful blocked stop ----------------------------------------

describe('current-task blocker ends the run truthfully blocked', () => {
  it('unavailable external runtime evidence stops visibly without COMPLETE or repeated recovery', () => {
    const state = stateFor({ promptText: 'Inspect the host incident', taskInstanceId: 'external-task', requestKey: 'external' });
    const ledger = { taskInstanceId: 'external-task', requestKey: 'external',
      writeSucceeded: true, verificationSucceeded: true,
      blocker: { kind: 'external-runtime', visible: true,
        detail: 'WAITING: no retained host transition evidence; local changes verified, incident remains OPEN.' } };
    for (let i = 0; i < 3; i += 1) {
      const result = evaluateCompletion({ state, ledger });
      expect(result).toMatchObject({ continue: false, complete: false, outcome: 'blocked', notify: true });
      expect(result.reason).toContain('incident remains OPEN');
    }
  });
  it('same taskInstanceId: continue:false, complete:false, outcome:"blocked", blocker detail surfaced', () => {
    const result = evaluateCompletion({
      state: stateFor({ promptText: 'fix the login bug', taskInstanceId: 'task-1', requestKey: 'req-a' }),
      ledger: {
        taskInstanceId: 'task-1',
        requestKey: 'req-a',
        promptKey: promptKey('fix the login bug'),
        blocker: BLOCKER,
      },
    });

    expect(result.continue).toBe(false);
    expect(result.complete).toBe(false);
    expect(result.outcome).toBe('blocked');
    expect(result.notify).toBe(true);
    expect(result.reason).toContain('verification "yarn test" failed 2 times');
  });

  it('same prompt identity (no taskInstanceId): the blocker still ends the run blocked', () => {
    const result = evaluateCompletion({
      state: stateFor({ promptText: 'fix the login bug', requestKey: 'req-b' }),
      ledger: {
        requestKey: 'req-b',
        promptKey: promptKey('fix the login bug'),
        blocker: { ...BLOCKER, visible: false },
      },
    });

    expect(result.continue).toBe(false);
    expect(result.complete).toBe(false);
    expect(result.outcome).toBe('blocked');
  });

  it('a current-task blocker never fabricates completion even with old satisfying flags present', () => {
    const result = evaluateCompletion({
      state: stateFor({ promptText: 'fix the login bug', taskInstanceId: 'task-1', requestKey: 'req-a' }),
      ledger: {
        taskInstanceId: 'task-1',
        requestKey: 'req-a',
        promptKey: promptKey('fix the login bug'),
        writeSucceeded: true,
        verificationSucceeded: true,
        blocker: BLOCKER,
      },
    });

    expect(result.continue).toBe(false);
    expect(result.complete).toBe(false);
    expect(result.outcome).toBe('blocked');
  });
});

// --- 2. stale blocker: must not release the new task's verification ---------------------------

describe('an old-task blocker must not release the new task verification', () => {
  it('Stop and unfinished-work detection agree despite a stale blocker', () => {
    const state = stateFor({ promptText: 'Implement retry', taskInstanceId: 'new-task', requestKey: 'new' });
    const ledger = { taskInstanceId: 'old-task', requestKey: 'old', blocker: BLOCKER };
    expect(evaluateCompletion({ state, ledger }).continue).toBe(true);
    expect(hasUnfinishedCompletion(state, ledger)).toBe(true);
  });
  it('different taskInstanceId: the gate keeps demanding the new task evidence', () => {
    const result = evaluateCompletion({
      state: stateFor({ promptText: 'now add the retry button', taskInstanceId: 'task-2', requestKey: 'req-new' }),
      ledger: {
        taskInstanceId: 'task-1',
        requestKey: 'req-old',
        promptKey: promptKey('fix the login bug'),
        writeSucceeded: true,
        verificationSucceeded: true,
        blocker: BLOCKER,
      },
    });

    expect(result.continue).toBe(true);
    expect(result.reason).toContain('verification-evidence');
    expect(result.reason).not.toContain('stopped automatic recovery');
  });

  it('different prompt identity (no taskInstanceId): same protection', () => {
    const result = evaluateCompletion({
      state: stateFor({ promptText: 'now add the retry button', requestKey: 'req-new' }),
      ledger: {
        requestKey: 'req-old',
        promptKey: promptKey('fix the login bug'),
        writeSucceeded: true,
        verificationSucceeded: true,
        blocker: BLOCKER,
      },
    });

    expect(result.continue).toBe(true);
    expect(result.reason).toContain('verification-evidence');
    expect(result.reason).not.toContain('stopped automatic recovery');
  });

  it('stale satisfied evidence from the old task must not complete the new task either', () => {
    const result = evaluateCompletion({
      state: stateFor({ promptText: 'now add the retry button', taskInstanceId: 'task-2', requestKey: 'req-new' }),
      ledger: {
        taskInstanceId: 'task-1',
        requestKey: 'req-old',
        promptKey: promptKey('fix the login bug'),
        writeSucceeded: true,
        verificationSucceeded: true,
        blocker: BLOCKER,
      },
    });

    expect(result.complete).not.toBe(true);
    expect(result.continue).toBe(true);
  });
});
