// TASK-005 (C84, FR-005 / BL-007) — `outcome.observed` terminal emitters.
//
// TM §2 measured exactly ONE outcome.observed record across 3,934 records /
// 199 boots: no terminal work path emitted it. The emitters wired this task —
// record-execution.mjs completion receipts, execution-ledger.mjs finalizers
// (resumable-run + --evaluate-stop), stop-coordinator.mjs evaluator verdicts —
// must land ≥3 records for a normal session, each carrying the ARCH
// OutcomeRecord fields plus `enforcement` (enforced|advisory) and the
// TASK-003 session-boot `request_key` join id.
//
// Fixtures copy the real hook + runtime modules into a scratch project so the
// ledger's default import resolution and the emit module's sibling lookup
// resolve exactly as they do in an installed project.

import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { copyModuleClosureSync } from '../../scripts/install/module-dependency-closure.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE_HOOKS = path.join(REPO_ROOT, 'template_project', '.claude', 'hooks');
const TEMPLATE_RUNTIME = path.join(REPO_ROOT, 'template_project', '.claude', 'ukit', 'runtime');

const HOOK_FILES = ['record-execution.mjs'];
const RUNTIME_FILES = [
  'execution-ledger.mjs',
  'observability-emit.mjs',
  'sensitive-value-scanner.mjs',
  'async-lock.mjs',
  'token-utils.mjs', 'cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs',
  'task-watchdog.mjs',
  'stop-coordinator.mjs',
  'handoff-task-scope.mjs',
];

const tmpRoots = [];
afterEach(() => {
  while (tmpRoots.length) fs.rmSync(tmpRoots.pop(), { recursive: true, force: true });
});

function fixtureProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-outcome-emit-'));
  tmpRoots.push(root);
  const hooksDir = path.join(root, '.claude', 'hooks');
  const runtimeDir = path.join(root, '.claude', 'ukit', 'runtime');
  fs.mkdirSync(hooksDir, { recursive: true });
  fs.mkdirSync(runtimeDir, { recursive: true });
  for (const name of HOOK_FILES) {
    fs.copyFileSync(path.join(TEMPLATE_HOOKS, name), path.join(hooksDir, name));
  }
  for (const name of RUNTIME_FILES) {
    copyModuleClosureSync(path.join(TEMPLATE_RUNTIME, name), path.join(runtimeDir, name));
  }
  return root;
}

function outcomeRecords(root) {
  const file = path.join(root, '.ukit', 'storage', 'observability', 'segments', 'active.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line))
    .filter((record) => record.semantic_name === 'outcome.observed');
}

function writeRouteState(root, state) {
  const dir = path.join(root, '.claude', 'ukit');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'skill-router-state.json'), JSON.stringify(state));
}

const ROUTED_STATE = {
  requestKey: 'req-task005',
  fingerprint: 'routefp-v3-deadbeef',
  sessionId: 'sess-t005',
  routingContext: { lastExplicitUserPromptText: 'fix the flaky test' },
  routeSummary: {
    executionMode: 'local-fix',
    executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
  },
};

const editPayload = (sessionId = 'sess-t005') => ({
  hook_event_name: 'PostToolUse',
  session_id: sessionId,
  tool_name: 'Edit',
  tool_use_id: `tu-edit-${sessionId}`,
  tool_input: { file_path: 'src/a.js' },
  tool_output: { output: 'done' },
});

const verifyPayload = (sessionId = 'sess-t005') => ({
  hook_event_name: 'PostToolUse',
  session_id: sessionId,
  tool_name: 'Bash',
  tool_use_id: `tu-bash-${sessionId}`,
  tool_input: { command: 'yarn test' },
  tool_output: { output: 'pass', exitCode: 0 },
});

async function recordReceipt(root, payload, env = {}) {
  const hook = await import(pathToFileURL(path.join(root, '.claude', 'hooks', 'record-execution.mjs')).href);
  return hook.runHook({
    payload,
    payloadText: JSON.stringify(payload),
    projectRoot: root,
    env,
    deadlineMs: 3000,
    signal: new AbortController().signal,
  });
}

async function importRuntime(root, name) {
  return import(pathToFileURL(path.join(root, '.claude', 'ukit', 'runtime', name)).href);
}

// ────────────────────────────────────────────────────────────────────────────
// Case 1 (regression): a seeded session with 3 terminal events lands ≥3
// `outcome.observed` records in active.jsonl (baseline: 0 terminal emitters).
// ────────────────────────────────────────────────────────────────────────────
describe('outcome.observed terminal emitters (FR-005)', () => {
  it('case 1 (regression): seeded 3-event session produces ≥3 outcome.observed records', async () => {
    const root = fixtureProject();
    writeRouteState(root, ROUTED_STATE);

    const writeResult = await recordReceipt(root, editPayload());
    expect(writeResult.code).toBe(0);
    const verifyResult = await recordReceipt(root, verifyPayload());
    expect(verifyResult.code).toBe(0);

    const ledger = await importRuntime(root, 'execution-ledger.mjs');
    const interrupted = await ledger.recordLedgerEvent(
      { type: 'resumable-run', run: { taskId: 'sess-t005', taskBoundary: 'b1', status: 'written', updatedAt: Date.now() } },
      { projectRoot: root, payload: { session_id: 'sess-t005' } },
    );
    expect(interrupted.committed || interrupted.journaled).toBeTruthy();

    const records = outcomeRecords(root);
    expect(records.length).toBeGreaterThanOrEqual(3);

    const verdicts = records.map((record) => record.payload?.verdict);
    expect(verdicts).toContain('VERIFIED');
    expect(verdicts).toContain('INTERRUPTED');

    // TASK-003 join contract: every record carries the session-boot request_key.
    const emit = await importRuntime(root, 'observability-emit.mjs');
    const expectedKey = emit.sessionBootRequestKey({ projectRoot: root, sessionId: 'sess-t005' });
    for (const record of records) {
      expect(record.payload.request_key).toBe(expectedKey);
      expect(record.payload.enforcement).toBe('enforced');
      expect(record.payload.outcomeId).toMatch(/^oc-/);
    }
  });

  // ──────────────────────────────────────────────────────────────────────────
  // Case 4 (edge, missing data): a terminal event with no runId/route state
  // still emits — the receipt path must never be blocked by outcome telemetry.
  // ──────────────────────────────────────────────────────────────────────────
  it('case 4 (edge): terminal event without runId/routeFingerprint emits with nulls and never blocks', async () => {
    const root = fixtureProject();
    // No route state at all: fingerprint/routeId/requestKey stay null.
    const ledger = await importRuntime(root, 'execution-ledger.mjs');

    const result = await ledger.emitTerminalOutcome({
      projectRoot: root,
      outcome: { verdict: 'VERIFIED', source: 'test-fixture' },
      payload: {},
      engine: null,
    });

    expect(result).not.toBeNull();
    const records = outcomeRecords(root);
    expect(records.length).toBe(1);
    const [record] = records;
    expect(record.payload.runId).toBeNull();
    expect(record.payload.routeId).toBeNull();
    expect(record.payload.routeFingerprint).toBeNull();
    expect(record.payload.ledgerKey).toBeNull();
    expect(record.payload.verdict).toBe('VERIFIED');
    expect(record.payload.outcomeId).toMatch(/^oc-/);
    expect(record.payload.enforcement).toBe('enforced');
    // request_key derivation tolerates a missing session id (null segment).
    expect(record.payload.request_key).toMatch(/^session-boot-[0-9a-f]{24}$/);
  });

  it('case 4b (edge): emit never throws even when the outcome payload is absent', async () => {
    const root = fixtureProject();
    const ledger = await importRuntime(root, 'execution-ledger.mjs');
    await expect(
      ledger.emitTerminalOutcome({ projectRoot: root, outcome: null, payload: {}, engine: 'codex' }),
    ).resolves.not.toThrow();
  });

  // ──────────────────────────────────────────────────────────────────────────
  // Case 5 (edge, ordering): an interrupted run emits INTERRUPTED exactly once;
  // a resume fold (same task, later updatedAt) must NOT re-emit it.
  // ──────────────────────────────────────────────────────────────────────────
  it('case 5 (edge): INTERRUPTED verdict emitted once, not re-emitted on resume fold', async () => {
    const root = fixtureProject();
    writeRouteState(root, ROUTED_STATE);
    const ledger = await importRuntime(root, 'execution-ledger.mjs');
    const payload = { session_id: 'sess-t005' };

    const first = await ledger.recordLedgerEvent(
      { type: 'resumable-run', run: { taskId: 'sess-t005', taskBoundary: 'b1', status: 'written', updatedAt: 1000 } },
      { projectRoot: root, payload },
    );
    expect(first.committed).toBe(true);

    // Resume fold: the same task pointer lands again (journaled replay /
    // route-finalize re-emit with a newer updatedAt). Emitted-once is
    // enforced by the ledger's outcomes dedupe slot, not by updatedAt alone.
    const fold = await ledger.recordLedgerEvent(
      { type: 'resumable-run', run: { taskId: 'sess-t005', taskBoundary: 'b1', status: 'written', updatedAt: 2000 } },
      { projectRoot: root, payload },
    );
    expect(fold.committed).toBe(true);

    const interrupted = outcomeRecords(root).filter((r) => r.payload?.verdict === 'INTERRUPTED');
    expect(interrupted.length).toBe(1);
    expect(interrupted[0].payload.runId).toBe('run-sess-t005');
    expect(interrupted[0].payload.verdict).toBe('INTERRUPTED');
    expect(interrupted[0].payload.enforcement).toBe('enforced');
  });

  // ──────────────────────────────────────────────────────────────────────────
  // Coordinator lane: one coordinated Stop emits exactly one outcome record
  // carrying the evaluator's terminal verdict.
  // ──────────────────────────────────────────────────────────────────────────
  it.each(['session_id', 'sessionId'])('stop-coordinator emits one outcome.observed per coordinated stop with %s', async (sessionField) => {
    const root = fixtureProject();
    writeRouteState(root, ROUTED_STATE);
    const coordinator = await importRuntime(root, 'stop-coordinator.mjs');

    const previousHarness = process.env.UKIT_HARNESS;
    const previousProjectDir = process.env.CLAUDE_PROJECT_DIR;
    // The spawned --evaluate-stop child resolves its project root from
    // CLAUDE_PROJECT_DIR — a leaked repo-level value would read the
    // worktree's state instead of this fixture's.
    process.env.UKIT_HARNESS = 'claude-code';
    delete process.env.CLAUDE_PROJECT_DIR;
    try {
      const { skip, merged } = await coordinator.runStopCoordinator({
        projectRoot: root,
        payload: { hook_event_name: 'Stop', [sessionField]: 'sess-t005' },
        rawInput: JSON.stringify({ hook_event_name: 'Stop', [sessionField]: 'sess-t005' }),
      });
      expect(skip).toBeNull();
      expect(merged).toBeTruthy();
    } finally {
      if (previousHarness === undefined) delete process.env.UKIT_HARNESS;
      else process.env.UKIT_HARNESS = previousHarness;
      if (previousProjectDir === undefined) delete process.env.CLAUDE_PROJECT_DIR;
      else process.env.CLAUDE_PROJECT_DIR = previousProjectDir;
    }

    // The --evaluate-stop child may also land its own stop-evaluate record —
    // the assertion targets the coordinator-owned emission only.
    const records = outcomeRecords(root);
    const record = records.find((r) => r.payload?.source === 'stop-coordinator');
    expect(record).toBeTruthy();
    expect(record.payload.verdict).toBe('BLOCKED');
    expect(record.payload.runId).toBe('run-sess-t005');
    const emit = await importRuntime(root, 'observability-emit.mjs');
    expect(record.payload.request_key).toBe(emit.sessionBootRequestKey({ projectRoot: root, sessionId: 'sess-t005' }));
    expect(record.payload.enforcement).toBe('enforced');
    expect(record.payload.outcomeId).toMatch(/^oc-/);
  });
});
