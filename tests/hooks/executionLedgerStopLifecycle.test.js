import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  evaluateCompletion,
  readExecutionLedger,
  recordExecutionReceipt,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Stop-level lifecycle of the verification-loop blocker, driven by REAL receipts
// (recordExecutionReceipt) and the REAL Stop evaluator (evaluateCompletion):
//   a. UNPROVEN (masked exit 0) is neither a verified failure nor a PASS.
//   b. An exhausted retry budget ends the run visibly — no recovery loop, no write demand.
//   c. A valid PASS of the same command on the same task resolves its own blocker.
//   d. A PASS recorded under another task never resolves / satisfies this task.
//   e. A superseded failure stops producing recovery text once a valid PASS replaced it.

const SESSION = 'sess-stop-lifecycle';
const CMD = 'yarn vitest run tests/foo.test.js';

const stateFor = (taskInstanceId) => ({
  sessionId: SESSION,
  requestKey: `req-${taskInstanceId}`,
  taskInstanceId,
  routingContext: { lastExplicitUserPromptText: `fix the bug (${taskInstanceId})` },
  routeSummary: {
    executionMode: 'local-fix',
    executionContract: {
      taskKind: 'CODE_IMPLEMENTATION',
      completionEvidence: ['write-evidence', 'verification-evidence'],
    },
  },
});

describe('verification-loop blocker lifecycle at the Stop level', () => {
  let root;
  let state;
  const seed = (taskId) => {
    state = stateFor(taskId);
    fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(state));
  };
  const payload = (tool, input, output) => ({
    hook_event_name: 'PostToolUse', tool_name: tool, session_id: SESSION, tool_input: input, tool_output: output,
  });
  const edit = (file = 'src/a.js') => recordExecutionReceipt({
    projectRoot: root, harness: 'claude-code', payload: payload('Edit', { file_path: file }, { output: 'done' }),
  });
  const run = (command, exitCode) => recordExecutionReceipt({
    projectRoot: root, harness: 'claude-code',
    payload: payload('Bash', { command }, { output: exitCode === 0 ? 'pass' : 'failed', exitCode }),
  });
  const stop = async () => evaluateCompletion({ state, ledger: await readExecutionLedger(root, { session_id: SESSION }) });

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-stop-lifecycle-'));
    fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
    seed('task-A');
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('a. UNPROVEN runs are not failures, not a PASS, and never mint a blocker', async () => {
    await edit();
    for (let i = 0; i < 3; i += 1) await run(`${CMD} 2>&1 | tail -20`, 0);
    const ledger = await readExecutionLedger(root, { session_id: SESSION });
    expect(ledger.blocker ?? null).toBeNull();
    expect(ledger.verificationFailed).toBe(false);
    expect(ledger.verificationSucceeded).toBeFalsy();
    expect(ledger.failedVerificationStreak ?? null).toBeNull();

    const result = await stop();
    expect(result.complete).not.toBe(true);
    expect(result.continue).toBe(true);
    expect(result.missingEvidence).toContain('verification-evidence');
    expect(result.reason).toMatch(/unproven/i);
    expect(result.reason).not.toMatch(/fix the failure/i);
  });

  it('b. exhausted retry budget ends the run visibly: no recovery loop, no write demand', async () => {
    await edit();
    await run(`${CMD} 2>&1`, 1);
    await run(`${CMD} 2>&1`, 1);
    for (let i = 0; i < 3; i += 1) {
      const result = await stop();
      expect(result).toMatchObject({ continue: false, complete: false, outcome: 'blocked', notify: true });
      expect(result.missingEvidence).toEqual([]);
      expect(result.reason).toContain('UKit stopped automatic recovery');
      expect(result.reason).toContain(`verification "${CMD}" failed 2 times`);
    }
  });

  it('c. a valid PASS of the same command on the same task resolves its own blocker', async () => {
    await edit();
    await run(CMD, 1);
    await run(CMD, 1);
    expect((await stop()).outcome).toBe('blocked');

    await run(CMD, 0);
    const ledger = await readExecutionLedger(root, { session_id: SESSION });
    expect(ledger.blocker ?? null).toBeNull();
    const result = await stop();
    expect(result.reason ?? '').not.toContain('UKit stopped automatic recovery');
    expect(result.outcome).not.toBe('blocked');
    expect(result.missingEvidence ?? []).not.toContain('verification-evidence');
  });

  it('c2. a PASS of a DIFFERENT command does not resolve the blocker', async () => {
    await edit();
    await run(CMD, 1);
    await run(CMD, 1);
    await run('yarn vitest run tests/other.test.js', 0);
    const ledger = await readExecutionLedger(root, { session_id: SESSION });
    expect(ledger.blocker?.kind).toBe('verification-loop');
    expect((await stop()).outcome).toBe('blocked');
  });

  it('c3. an UNPROVEN rerun does not resolve the blocker either', async () => {
    await edit();
    await run(CMD, 1);
    await run(CMD, 1);
    await run(`${CMD} | tail`, 0);
    const ledger = await readExecutionLedger(root, { session_id: SESSION });
    expect(ledger.blocker?.kind).toBe('verification-loop');
    expect((await stop()).outcome).toBe('blocked');
  });

  it('d. a PASS recorded under another task never resolves or satisfies this task', async () => {
    await edit();
    await run(CMD, 1);
    await run(CMD, 1);
    const stateA = state;

    seed('task-B');
    await edit('src/b.js');
    await run(CMD, 0);

    const ledger = await readExecutionLedger(root, { session_id: SESSION });
    expect(ledger.taskInstanceId).toBe('task-B');
    const resultForA = evaluateCompletion({ state: stateA, ledger });
    expect(resultForA.complete).not.toBe(true);
    expect(resultForA.missingEvidence.length).toBeGreaterThan(0);
  });

  it('e. a failure superseded by a valid PASS no longer produces recovery text', async () => {
    await edit();
    await run(CMD, 1);
    const failing = await stop();
    expect(failing.continue).toBe(true);
    expect(failing.reason).toMatch(/failed verification/i);

    await run(CMD, 0);
    const result = await stop();
    expect(result.reason ?? '').not.toMatch(/failed verification|fix the failure/i);
    expect(result.missingEvidence ?? []).not.toContain('verification-evidence');
  });
});

describe('recovery text for an UNPROVEN verdict that is no longer current', () => {
  it('names the masked pipe, not a stale-head re-run, and never "fix the failure"', () => {
    const cwd = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-unproven-stale-'));
    try {
      const state = stateFor('task-U');
      const ledger = {
        taskInstanceId: 'task-U', requestKey: state.requestKey, sessionId: SESSION,
        writeSucceeded: true, sourceSucceeded: true, verificationAttempted: true, verificationFailed: false,
        verdict: { kind: 'unproven', headSha: 'deadbeefdeadbeef', dirtyFp: 'old-fingerprint' },
        receipts: [{ kind: 'verification', success: false, exitStatusUnproven: true, command: `${CMD} 2>&1 | tail` }],
      };
      const result = evaluateCompletion({ state, ledger, cwd });
      expect(result.continue).toBe(true);
      expect(result.reason).toMatch(/unproven/i);
      expect(result.reason).not.toMatch(/stale/i);
      expect(result.reason).not.toMatch(/fix the failure/i);
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });
});
