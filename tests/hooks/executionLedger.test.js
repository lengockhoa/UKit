import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  evaluateCompletion,
  readExecutionLedger,
  recordExecutionReceipt,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const ORDINARY_STATE = {
  requestKey: 'req-ordinary',
  routingContext: { lastExplicitUserPromptText: 'fix this task' },
  routeSummary: {
    executionMode: 'local-fix',
    executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
  },
};

// --- F-15: an explicitly-approved broad suite satisfies routed verification evidence ----
//
// A user-approved broad run (`yarn test` when the routed plan named a targeted vitest
// file) records scope='broad', but evidenceSatisfied used to demand
// targetedVerificationSucceeded whenever routedCommands exist — Stop kept bouncing after
// a passing, explicitly-approved full suite. The gate must honor the same
// explicit-broad-request prompt signal verification-guard.sh uses to let the command run.

const F15_ROUTED_VERIFY_STATE = {
  requestKey: 'req-f15',
  routingContext: { lastExplicitUserPromptText: 'fix the diff plan bug' },
  routeSummary: {
    executionMode: 'local-fix',
    executionContract: { completionEvidence: ['verification-evidence'] },
    preferredOrder: ['yarn vitest run tests/core/diffPlan.test.js'],
  },
};

const F15_BROAD_PASS_LEDGER = {
  requestKey: 'req-f15',
  verificationAttempted: true,
  verificationSucceeded: true,
  targetedVerificationSucceeded: false,
  receipts: [
    { ts: 1, kind: 'verification', success: true, command: 'yarn test', scope: 'broad' },
  ],
};

describe('explicitly-approved broad verification satisfies the routed gate (F-15)', () => {
  it('a passing broad suite satisfies verification-evidence when the user asked for the full suite', () => {
    const state = {
      ...F15_ROUTED_VERIFY_STATE,
      routingContext: { lastExplicitUserPromptText: 'fix it and run the full test suite' },
    };

    const result = evaluateCompletion({ state, ledger: F15_BROAD_PASS_LEDGER });

    expect(result.missingEvidence).toEqual([]);
    expect(result.continue).toBe(false);
  });

  it('a passing broad suite stays unsatisfied without an explicit broad request', () => {
    const result = evaluateCompletion({ state: F15_ROUTED_VERIFY_STATE, ledger: F15_BROAD_PASS_LEDGER });

    expect(result.missingEvidence).toContain('verification-evidence');
  });

  it('a targeted pass still satisfies verification-evidence as before', () => {
    const ledger = {
      ...F15_BROAD_PASS_LEDGER,
      targetedVerificationSucceeded: true,
      receipts: [
        {
          ts: 1,
          kind: 'verification',
          success: true,
          command: 'yarn vitest run tests/core/diffPlan.test.js',
          scope: 'targeted',
        },
      ],
    };

    const result = evaluateCompletion({ state: F15_ROUTED_VERIFY_STATE, ledger });

    expect(result.missingEvidence).toEqual([]);
  });
});

// --- TASK-C85-016 (BL-016), case 7: +3 per-pair receipt fields -----------------
// Outcome records gain `implementer`, `reviewer`, `reviewVerdict` — additive and
// nullable so old ledgers stay valid. The minted outcome descriptor carries the
// keys always (null by default); payload-supplied pair identities propagate to
// the emitted `outcome.observed` record for implementer–reviewer tracking.
import { buildOutcomeObservedRecord } from '../../template_project/.claude/ukit/runtime/observability-emit.mjs';

describe('BL-016 per-pair receipt fields on outcome records (case 7)', () => {
  const SESSION = 'sess-bl016';
  let root;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-bl016-'));
    fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
    fs.writeFileSync(
      path.join(root, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify({ ...ORDINARY_STATE, sessionId: SESSION }),
    );
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  const recordEdit = (extraPayload = {}) => recordExecutionReceipt({
    projectRoot: root,
    payload: {
      hook_event_name: 'PostToolUse',
      tool_name: 'Edit',
      session_id: SESSION,
      tool_input: { file_path: 'src/a.js' },
      tool_output: { output: 'done' },
      ...extraPayload,
    },
    harness: 'claude-code',
  });

  it('the minted outcome descriptor always carries the three keys, null by default', async () => {
    const result = await recordEdit();

    expect(result.value?.outcome).toBeTruthy();
    expect(result.value.outcome).toHaveProperty('implementer', null);
    expect(result.value.outcome).toHaveProperty('reviewer', null);
    expect(result.value.outcome).toHaveProperty('reviewVerdict', null);
  });

  it('payload pair identities propagate through to the emitted outcome record', async () => {
    const result = await recordEdit({
      implementer: 'unic-code',
      reviewer: 'claude-opus-4-6',
      reviewVerdict: 'APPROVED-WITH-MINOR',
    });

    expect(result.value?.outcome?.implementer).toBe('unic-code');
    expect(result.value?.outcome?.reviewer).toBe('claude-opus-4-6');
    expect(result.value?.outcome?.reviewVerdict).toBe('APPROVED-WITH-MINOR');

    const record = buildOutcomeObservedRecord({
      outcome: result.value.outcome,
      projectRoot: root,
      payload: { session_id: SESSION },
    });
    expect(record.payload.implementer).toBe('unic-code');
    expect(record.payload.reviewer).toBe('claude-opus-4-6');
    expect(record.payload.reviewVerdict).toBe('APPROVED-WITH-MINOR');
  });

  it('old descriptors without the keys still emit — nullable, additive', () => {
    const record = buildOutcomeObservedRecord({
      outcome: { verdict: 'VERIFIED', source: 'legacy' },
      projectRoot: root,
      payload: { session_id: SESSION },
    });

    expect(record.payload.implementer).toBeNull();
    expect(record.payload.reviewer).toBeNull();
    expect(record.payload.reviewVerdict).toBeNull();
    expect(record.payload.verdict).toBe('VERIFIED');
  });
});

// Micro-fix #5: `npx vitest run … | tail` exits with `tail`'s status, so a failing runner
// reads as exit 0 and was journaled as a passing verification. Without `pipefail` (or
// PIPESTATUS) the exit status of a piped verification command is unproven.
describe('piped verification exit status is unproven without pipefail (micro-fix #5)', () => {
  const SESSION = 'sess-pipefail';
  let root;
  const ledgerFile = () => path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger', `${SESSION}.json`);
  const record = async (command, exitCode = 0) => {
    await recordExecutionReceipt({
      projectRoot: root,
      payload: {
        hook_event_name: 'PostToolUse',
        tool_name: 'Bash',
        session_id: SESSION,
        tool_input: { command },
        tool_output: { output: 'tail output', exitCode },
      },
      harness: 'claude-code',
    });
    const ledger = JSON.parse(fs.readFileSync(ledgerFile(), 'utf8'));
    return { ledger, receipt: ledger.receipts.find((r) => r.kind === 'verification') };
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-pipefail-'));
    fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('root cause: a pipeline reports its LAST command status unless pipefail is set', () => {
    const plain = spawnSync('bash', ['-c', 'sh -c "exit 1" | tail -1']);
    const strict = spawnSync('bash', ['-c', 'set -o pipefail; sh -c "exit 1" | tail -1']);
    expect(plain.status).toBe(0);
    expect(strict.status).toBe(1);
  });

  it('RED: runner failure masked by `| tail` (exit 0) is NOT journaled as a passing verification', async () => {
    const { ledger, receipt } = await record('npx vitest run tests/foo.test.js 2>&1 | tail -20', 0);
    expect(receipt.success).toBe(false);
    expect(receipt.exitStatusUnproven).toBe(true);
    // UNPROVEN is its own verdict kind — the runner may have passed or failed.
    expect(receipt.verdict.kind).toBe('unproven');
    expect(ledger.verificationSucceeded).toBeFalsy();
    expect(ledger.verificationFailed).toBe(false);
  });

  it.each([
    'yarn test | grep -E "FAIL|Tests"',
    'npx vitest run 2>&1 | tee out.log | tail -5',
    'echo go && npx vitest run | tail',
  ])('masked pipeline is unproven: %s', async (command) => {
    const { receipt } = await record(command, 0);
    expect(receipt.success).toBe(false);
  });

  it.each([
    'set -o pipefail; npx vitest run tests/foo.test.js 2>&1 | tail -20',
    'set -eo pipefail && yarn test | tail',
    'npx vitest run | tail; exit ${PIPESTATUS[0]}',
  ])('pipefail/PIPESTATUS keeps the exit code authoritative: %s', async (command) => {
    const { receipt } = await record(command, 0);
    expect(receipt.success).toBe(true);
    expect(receipt.exitStatusUnproven).toBeUndefined();
  });

  it('unpiped verification and verification as the LAST pipe stage are unaffected', async () => {
    expect((await record('npx vitest run tests/foo.test.js', 0)).receipt.success).toBe(true);
    expect((await record('echo x | npx vitest run --stdin', 0)).receipt.success).toBe(true);
  });

  it('a non-verification pipeline (grep/tail/read) is untouched', async () => {
    await recordExecutionReceipt({
      projectRoot: root,
      payload: { hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: SESSION,
        tool_input: { command: 'git log --oneline | tail -5' }, tool_output: { output: 'x', exitCode: 0 } },
      harness: 'claude-code',
    });
    const ledger = fs.existsSync(ledgerFile()) ? JSON.parse(fs.readFileSync(ledgerFile(), 'utf8')) : { receipts: [] };
    expect(ledger.receipts.some((r) => r.kind === 'verification')).toBe(false);
  });

  it('a genuinely non-zero piped exit stays failed', async () => {
    const { receipt } = await record('npx vitest run | tail', 1);
    expect(receipt.success).toBe(false);
  });

  it.each([
    ['yarn vitest run tests/foo.test.js 2>&1', 'yarn vitest run tests/foo.test.js'],
    ['yarn vitest run tests/foo.test.js 2>/dev/null', 'yarn vitest run tests/foo.test.js'],
    ['yarn vitest run tests/foo.test.js > out.log 2>&1', 'yarn vitest run tests/foo.test.js'],
    ['yarn vitest run tests/foo.test.js 3', 'yarn vitest run tests/foo.test.js 3'],
  ])('loop fingerprint never keeps a redirection fd as an argument: %s', async (command, fingerprint) => {
    await record(command, 1);
    const ledger = JSON.parse(fs.readFileSync(ledgerFile(), 'utf8'));
    expect(ledger.failedVerificationStreak.fingerprint).toBe(fingerprint);
  });
});

describe('host timeout marker on Bash receipts', () => {
  const SESSION = 'sess-timeout';
  let root;
  const record = (extra) => recordExecutionReceipt({
    projectRoot: root,
    payload: {
      tool_name: 'Bash',
      session_id: SESSION,
      tool_input: { command: 'yarn vitest run tests/core/x.test.js' },
      ...extra,
    },
    harness: 'claude-code',
  });
  const receipts = () => JSON.parse(fs.readFileSync(
    path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger', `${SESSION}.json`), 'utf8')).receipts;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-timeout-'));
    fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('records timedOut from the host PostToolUseFailure error text', async () => {
    await record({ hook_event_name: 'PostToolUseFailure', error: 'Exit code 143\nCommand timed out after 30s' });
    const [r] = receipts();
    expect(r.timedOut).toBe(true);
    expect(r.success).toBe(false);
  });

  it('does not mark timedOut for other failures or for command text', async () => {
    await record({ hook_event_name: 'PostToolUseFailure', error: 'Exit code 137' });
    await record({ hook_event_name: 'PostToolUse', tool_response: { stdout: 'Command timed out after 30s', exitCode: 1 } });
    expect(receipts().every((r) => r.timedOut === undefined)).toBe(true);
  });
});
