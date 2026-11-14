import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  evaluateCompletion,
  incrementContinuation,
  readExecutionLedger,
  recordExecutionReceipt,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// TASK-026 vibecode liveness circuit breaker. H18: vibecode bypasses MAX_CONTINUATIONS,
// and continuation counts 0,1,5,6,7,20,100 ALL returned continue=true — an evidence-free
// Stop loop had no absolute escape. The breaker lets vibecode keep running ONLY while
// verifiable progress occurs; the no-progress test points (0/6/20/100) below are the
// regression contract from the task's Test Cases table.
const VIBECODE_NO_PROGRESS_CAP = 20;

const VIBECODE_STATE = {
  requestKey: 'req-vibe',
  routingContext: { lastExplicitUserPromptText: 'run this task end to end' },
  routeSummary: {
    autonomyLevel: 'vibecode',
    executionMode: 'local-fix',
    executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
  },
};

const ORDINARY_STATE = {
  requestKey: 'req-ordinary',
  routingContext: { lastExplicitUserPromptText: 'fix this task' },
  routeSummary: {
    executionMode: 'local-fix',
    executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
  },
};

// --- compatibility: ordinary autonomy keeps the existing MAX_CONTINUATIONS=6 behavior -------

describe('ordinary autonomy keeps the existing cap behavior (TASK-026 compatibility)', () => {
  it('continuation 0 keeps recovering without a final notice', () => {
    const result = evaluateCompletion({ state: ORDINARY_STATE, ledger: { continuationCount: 0 } });

    expect(result.continue).toBe(true);
    expect(result.finalNotice).toBeFalsy();
    expect(result.capped).toBeFalsy();
  });

  it('continuation 6 emits exactly the one final notice', () => {
    const result = evaluateCompletion({ state: ORDINARY_STATE, ledger: { continuationCount: 6 } });

    expect(result.continue).toBe(true);
    expect(result.finalNotice).toBe(true);
    expect(result.notify).toBe(true);
    expect(result.reason).toContain('write-evidence');
  });

  it('continuation 6 after the notice releases capped and loud', () => {
    const result = evaluateCompletion({
      state: ORDINARY_STATE,
      ledger: { continuationCount: 6, notified: true },
    });

    expect(result.continue).toBe(false);
    expect(result.capped).toBe(true);
    expect(result.notify).toBe(true);
    expect(result.missingEvidence).toContain('write-evidence');
  });

  it('a stale migrated ledger at continuation 100 stays capped for ordinary routes', () => {
    const result = evaluateCompletion({
      state: ORDINARY_STATE,
      ledger: { continuationCount: 100, notified: true },
    });

    expect(result.continue).toBe(false);
    expect(result.capped).toBe(true);
  });
});

// --- regression: vibecode no progress through the cap → final notice then loud release ------

describe('vibecode liveness circuit breaker (TASK-026)', () => {
  it('continuation 0: an evidence-free vibecode run still continues (autonomy preserved)', () => {
    const result = evaluateCompletion({ state: VIBECODE_STATE, ledger: {} });

    expect(result.continue).toBe(true);
    expect(result.finalNotice).toBeFalsy();
    expect(result.capped).toBeFalsy();
    expect(result.noProgressCount).toBe(0);
  });

  it('continuation 6: vibecode still continues past the ordinary cap while under the breaker', () => {
    const result = evaluateCompletion({
      state: VIBECODE_STATE,
      ledger: { continuationCount: 6, noProgressCount: 6 },
    });

    expect(result.continue).toBe(true);
    expect(result.finalNotice).toBeFalsy();
    expect(result.capped).toBeFalsy();
  });

  it(`continuation ${VIBECODE_NO_PROGRESS_CAP}: no progress through the cap gets the single final notice`, () => {
    const result = evaluateCompletion({
      state: VIBECODE_STATE,
      ledger: { continuationCount: VIBECODE_NO_PROGRESS_CAP, noProgressCount: VIBECODE_NO_PROGRESS_CAP },
    });

    expect(result.continue).toBe(true);
    expect(result.finalNotice).toBe(true);
    expect(result.capped).toBe(true);
    expect(result.notify).toBe(true);
    expect(result.noProgressCount).toBe(VIBECODE_NO_PROGRESS_CAP);
    // Never fabricates completion: the notice still names the missing evidence.
    expect(result.reason).toContain('write-evidence');
    expect(result.reason).toContain('no new verifiable progress');
  });

  it('past the final notice the breaker releases loud and capped, still naming missing evidence', () => {
    const result = evaluateCompletion({
      state: VIBECODE_STATE,
      ledger: {
        continuationCount: VIBECODE_NO_PROGRESS_CAP + 1,
        noProgressCount: VIBECODE_NO_PROGRESS_CAP,
        notified: true,
      },
    });

    expect(result.continue).toBe(false);
    expect(result.capped).toBe(true);
    expect(result.notify).toBe(true);
    expect(result.finalNotice).toBeFalsy();
    expect(result.missingEvidence).toContain('write-evidence');
    expect(result.reason).toContain('no new verifiable progress');
  });

  it('continuation 100: a huge no-progress streak stays released — the escape is absolute', () => {
    const result = evaluateCompletion({
      state: VIBECODE_STATE,
      ledger: { continuationCount: 100, noProgressCount: 100, notified: true },
    });

    expect(result.continue).toBe(false);
    expect(result.capped).toBe(true);
    expect(result.notify).toBe(true);
  });

  it('continuation 100 with verifiable progress at every step keeps vibecode running', () => {
    const result = evaluateCompletion({
      state: VIBECODE_STATE,
      ledger: { continuationCount: 100, noProgressCount: 0 },
    });

    expect(result.continue).toBe(true);
    expect(result.finalNotice).toBeFalsy();
    expect(result.capped).toBeFalsy();
    expect(result.noProgressCount).toBe(0);
  });

  it('a visible blocker still releases before the breaker is consulted', () => {
    const result = evaluateCompletion({
      state: VIBECODE_STATE,
      ledger: {
        noProgressCount: 100,
        notified: true,
        blocker: { kind: 'verification-loop', visible: true, detail: 'verification looped' },
      },
    });

    expect(result.continue).toBe(false);
    expect(result.reason).toContain('verification looped');
  });

  it('a genuinely new prompt starts the breaker fresh (breaker is per-route, not per-session)', () => {
    const result = evaluateCompletion({
      state: { ...VIBECODE_STATE, requestKey: 'req-vibe-2', routingContext: { lastExplicitUserPromptText: 'a different task' } },
      ledger: {
        requestKey: 'req-vibe-1',
        routingContext: undefined,
        promptKey: 'prompt-deadbeefdeadbeefdead',
        continuationCount: 50,
        noProgressCount: 50,
        notified: true,
      },
    });

    expect(result.continue).toBe(true);
    expect(result.capped).toBeFalsy();
  });
});

// --- progress: the breaker bookkeeping on the real (locked, fail-closed) ledger --------------

describe('vibecode breaker progress bookkeeping on the real ledger', () => {
  const SESSION = 'sess-breaker';
  const PAYLOAD = { session_id: SESSION };
  let root;

  const seedRouteState = () => fs.writeFileSync(
    path.join(root, '.claude', 'ukit', 'skill-router-state.json'),
    JSON.stringify({ ...VIBECODE_STATE, sessionId: SESSION }),
  );
  const ledgerFile = () => path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger', `${SESSION}.json`);
  const readLedger = () => JSON.parse(fs.readFileSync(ledgerFile(), 'utf8'));
  const recordEdit = (file) => recordExecutionReceipt({
    projectRoot: root,
    payload: {
      hook_event_name: 'PostToolUse',
      tool_name: 'Edit',
      session_id: SESSION,
      tool_input: { file_path: file },
      tool_output: { output: 'done' },
    },
    harness: 'claude-code',
  });
  const recordTest = (command, exitCode = 0) => recordExecutionReceipt({
    projectRoot: root,
    payload: {
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      session_id: SESSION,
      tool_input: { command },
      tool_output: { output: exitCode === 0 ? 'pass' : 'failed', exitCode },
    },
    harness: 'claude-code',
  });
  const recordRead = (file) => recordExecutionReceipt({
    projectRoot: root,
    payload: {
      hook_event_name: 'PostToolUse',
      tool_name: 'Read',
      session_id: SESSION,
      tool_input: { file_path: file },
      tool_output: { output: 'read' },
    },
    harness: 'claude-code',
  });
  const bumpContinuation = async () => {
    const ledger = await readExecutionLedger(root, PAYLOAD);
    return incrementContinuation(root, PAYLOAD, ledger, VIBECODE_STATE.requestKey, null);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-breaker-'));
    fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
    seedRouteState();
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('the first continuation starts the breaker at zero (not counted as no-progress)', async () => {
    await recordEdit('src/a.js');
    await bumpContinuation();

    const ledger = readLedger();
    expect(ledger.noProgressCount).toBe(0);
    expect(ledger.lastProgressDigest).toBeTruthy();
  });

  it('replaying the SAME evidence does not reset the breaker — the digest is unchanged', async () => {
    // Bank one write and one verification, then replay exactly that evidence.
    await recordEdit('src/a.js');
    await recordTest('yarn vitest run tests/a.test.js');
    await bumpContinuation(); // banks the digest over {src/a.js} + {yarn vitest tests/a}
    await recordEdit('src/a.js'); // identical write replayed
    await recordTest('yarn vitest run tests/a.test.js'); // identical verification replayed
    await bumpContinuation();

    expect(readLedger().noProgressCount).toBe(1);

    // A third continuation over still-replayed evidence keeps climbing toward the cap.
    await recordEdit('src/a.js');
    await bumpContinuation();
    expect(readLedger().noProgressCount).toBe(2);
  });

  it('genuinely new write evidence resets the no-progress counter for the current route', async () => {
    await recordEdit('src/a.js');
    await bumpContinuation(); // digest D1
    await recordEdit('src/a.js');
    await bumpContinuation(); // replay → noProgress 1
    expect(readLedger().noProgressCount).toBe(1);

    await recordEdit('src/b.js'); // NEW route-owned write evidence
    await bumpContinuation();

    const ledger = readLedger();
    expect(ledger.noProgressCount).toBe(0);
    expect(ledger.continuationCount).toBe(3); // the budget itself keeps counting
  });

  it('genuinely new successful test evidence resets the no-progress counter', async () => {
    await recordEdit('src/a.js');
    await bumpContinuation();
    await recordEdit('src/a.js');
    await bumpContinuation();
    expect(readLedger().noProgressCount).toBe(1);

    await recordTest('yarn vitest run tests/b.test.js'); // NEW successful verification
    await bumpContinuation();

    expect(readLedger().noProgressCount).toBe(0);
  });

  it('a FAILED verification is not progress and does not reset the breaker', async () => {
    await recordEdit('src/a.js');
    await bumpContinuation();
    await recordEdit('src/a.js');
    await bumpContinuation();
    expect(readLedger().noProgressCount).toBe(1);

    await recordTest('yarn vitest run tests/b.test.js', 1);
    await bumpContinuation();

    expect(readLedger().noProgressCount).toBe(2);
  });

  it('a read-only receipt is not verifiable progress and does not reset the breaker', async () => {
    await recordEdit('src/a.js');
    await bumpContinuation();
    await recordEdit('src/a.js');
    await bumpContinuation();

    await recordRead('src/never-before-seen.js');
    await bumpContinuation();

    // An endless read loop must NOT be an infinite liveness escape.
    expect(readLedger().noProgressCount).toBe(2);
  });

  // FIX ROUND 1 (critical): the digest used to be computed over the sliding MAX_RECEIPTS
  // window, so REPLAYED evidence re-entered the set as older receipts evicted and moved the
  // digest with zero new progress. A stuck vibecode loop rewriting >MAX_RECEIPTS distinct
  // targets in rotation therefore pinned noProgressCount at 0 forever and the breaker never
  // fired. Evidence is now banked monotonically (never evicted), so a pure rotation of
  // ALREADY-seen targets is a replay and the streak keeps climbing to the cap.
  it('rewriting more than MAX_RECEIPTS distinct targets in rotation is replay, not progress', async () => {
    const targets = Array.from({ length: 26 }, (_, i) => `src/rotate-${i}.js`); // > MAX_RECEIPTS (24)
    for (const file of targets) await recordEdit(file);
    await bumpContinuation(); // banks all 26 targets; digest D1
    expect(readLedger().noProgressCount).toBe(0);

    // Round 2 replays the SAME targets in an order that evicts earlier ones from any
    // recency-bounded window. No new target ever appears.
    for (const file of targets.slice().reverse()) await recordEdit(file);
    await bumpContinuation();
    expect(readLedger().noProgressCount).toBe(1);

    for (const file of targets) await recordEdit(file);
    await bumpContinuation();
    expect(readLedger().noProgressCount).toBe(2);
  }, 15_000); // 78 real receipt writes: baseline 1.78s, patched 1.72s isolated; full-suite I/O exceeded the 5s default.

  it('read-only churn that evicts the write window is not progress either', async () => {
    for (let i = 0; i < 26; i += 1) await recordEdit(`src/churn-${i}.js`);
    await bumpContinuation(); // digest D1 over 26 writes
    expect(readLedger().noProgressCount).toBe(0);

    // 24+ Reads are excluded from the digest by design, but they still evict the write
    // receipts from a recency-bounded window — which used to move the digest anyway.
    for (let i = 0; i < 26; i += 1) await recordRead(`src/churn-${i}.js`);
    await bumpContinuation();
    expect(readLedger().noProgressCount).toBe(1);

    await recordRead('src/churn-0.js');
    await bumpContinuation();
    expect(readLedger().noProgressCount).toBe(2);
  });

  it('the breaker fires on the real ledger under a rotating replay loop', async () => {
    const targets = Array.from({ length: 26 }, (_, i) => `src/replay-${i}.js`);
    for (const file of targets) await recordEdit(file);
    await bumpContinuation(); // warm-up: banks the digest (the first continuation never counts)
    expect(readLedger().noProgressCount).toBe(0);

    let count = 0;
    for (let round = 0; round < 40; round += 1) {
      // A stuck loop: rewrite a rotating batch of ALREADY-banked targets, then take the
      // continuation the gate grants.
      for (let i = 0; i < 5; i += 1) {
        await recordEdit(targets[(round * 5 + i) % targets.length]);
      }
      await bumpContinuation();
      count = readLedger().noProgressCount;
    }

    expect(count).toBe(40);
    expect(count).toBeGreaterThanOrEqual(20); // reaches (past) the breaker cap
    // ~250 ledger CLI spawns: ~2.7s alone, so the default 5s budget flakes under a parallel
    // full-suite run. The work is fixed, not a hang — give this one test explicit headroom.
  }, 30_000);
});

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
