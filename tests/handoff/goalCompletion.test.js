#!/usr/bin/env node
/**
 * Goal completion semantics (goal-level loop) — GC-01..GC-12.
 *
 * node:test handoff suite (`tests/handoff/**` is intentionally excluded from
 * the Vitest glob; run with `yarn test:handoff` or `node --test <file>`).
 *
 * Layers under test:
 *   - deriveGoalStatus: the pure RUNNING/PAUSED/BLOCKED/COMPLETED derivation
 *     over cursor + CURRENT task snapshot + ledger verdict + agent state
 *     (GC-02..GC-06, GC-10, GC-11).
 *   - the handoff-cursor stop gate: default `all(index:all-done)` on a `done`
 *     cursor with no ExitPredicate (a run-all goal cannot claim done over a
 *     backlog), INDEX ids+statuses hash in the stall signature, per-task
 *     maxAttempts release, `agents:none-running` / `verify:pass` terms.
 *   - run-all intent phrases: text evidence for the goal loop ONLY — they
 *     never turn a planning session into implementation (GC-01, GC-12).
 *   - quota/rate-limit pause: release + `Paused: yes` cursor marker, never
 *     completion (GC-07).
 *   - per-task execution claims: a resumed run cannot execute a task twice
 *     (GC-08); a stale snapshot terminates the loop (GC-09).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE_RUNTIME = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');

const COORDINATOR = path.join(TEMPLATE_RUNTIME, 'stop-coordinator.mjs');
const INTENT = path.join(TEMPLATE_RUNTIME, 'handoff-intent.mjs');
const RESUMABLE = path.join(TEMPLATE_RUNTIME, 'resumable-run.mjs');

const importCoordinator = () => import(pathToFileURL(COORDINATOR).href);
const importIntent = () => import(pathToFileURL(INTENT).href);
const importResumable = () => import(pathToFileURL(RESUMABLE).href);

// ─── sandbox helpers (fresh tmp project per test) ───────────────────────────

async function makeSandbox(t) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-goal-completion-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

async function writeRunMd(dir, fields) {
  const d = path.join(dir, 'docs', 'AI_HANDOFF');
  await fsp.mkdir(d, { recursive: true });
  const body = Object.entries({ Command: 'handoff-fullstack', ...fields })
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  await fsp.writeFile(path.join(d, 'RUN.md'), `${body}\n`, 'utf8');
}

async function writeIndexMd(dir, rows) {
  const d = path.join(dir, 'docs', 'AI_HANDOFF');
  await fsp.mkdir(d, { recursive: true });
  await fsp.writeFile(
    path.join(d, 'INDEX.md'),
    `${[
      '# Handoff Task Index',
      '',
      '|ID|Title|Priority|Size|Status|Owner|Reviewer|File|',
      '|---|---|---|---|---|---|---|---|',
      ...rows,
    ].join('\n')}\n`,
    'utf8',
  );
}

async function readRunMd(dir) {
  return fsp.readFile(path.join(dir, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8');
}

async function writeGateConfig(dir, gate) {
  const d = path.join(dir, '.ukit', 'storage');
  await fsp.mkdir(d, { recursive: true });
  await fsp.writeFile(path.join(d, 'config.json'), JSON.stringify({ handoff: { fullstack: gate } }), 'utf8');
}

function copyRuntime(dir, name) {
  const dest = path.join(dir, '.claude', 'ukit', 'runtime', name);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(path.join(TEMPLATE_RUNTIME, name), dest);
  return dest;
}

// ─── GC-01: run-all intent boundary ──────────────────────────────────────────

test('GC-01 run-all phrases match (EN + VN); single-task prompts never do', async (t) => {
  const { isRunAllRequest } = await importIntent();

  for (const text of [
    'run all remaining tasks',
    'run all',
    'finish everything',
    'complete the whole goal',
    'continue until no tasks remain',
    'execute every open task',
    'chạy hết',
    'chạy tất cả task',
    'làm hết các task còn lại',
  ]) {
    assert.equal(isRunAllRequest(text), true, `should match: ${JSON.stringify(text)}`);
  }

  for (const text of [
    'run task 3',
    'TASK-003',
    'execute TASK-003 only',
    'làm task 3 trước',
    'run the third task',
    '',
    null,
  ]) {
    assert.equal(isRunAllRequest(text), false, `must NOT match: ${JSON.stringify(text)}`);
  }
});

// ─── GC-02..GC-06, GC-11: deriveGoalStatus contract ─────────────────────────

test('GC-02 run-all over an authorized backlog: done cursor + ready tasks = RUNNING (next cycle)', async (t) => {
  const { deriveGoalStatus } = await importCoordinator();
  const goal = deriveGoalStatus({
    runCursor: { phase: 'done' },
    tasks: [
      { id: 'TASK-001', status: 'done' },
      { id: 'TASK-002', status: 'done' },
      { id: 'TASK-003', status: 'ready' },
    ],
    ledger: { verdict: 'pass' },
  });
  assert.equal(goal.status, 'RUNNING');
  assert.equal(goal.nextCycle, true);
});

test('GC-03 a pending task after cycle end means the goal continues in a next cycle', async (t) => {
  const { deriveGoalStatus } = await importCoordinator();
  const goal = deriveGoalStatus({
    runCursor: { phase: 'done' },
    tasks: [{ id: 'TASK-001', status: 'done' }, { id: 'TASK-002', status: 'pending' }],
    ledger: { verdict: 'pass' },
  });
  assert.equal(goal.status, 'RUNNING');
  assert.equal(goal.nextCycle, true);
});

test('GC-04 a review-created repair task in scope keeps the goal RUNNING', async (t) => {
  const { deriveGoalStatus } = await importCoordinator();
  const goal = deriveGoalStatus({
    runCursor: { phase: 'done' },
    tasks: [
      { id: 'TASK-001', status: 'done' },
      { id: 'TASK-001-R1', status: 'ready' },
    ],
    ledger: { verdict: 'pass' },
  });
  assert.equal(goal.status, 'RUNNING');
  assert.equal(goal.nextCycle, true);
  assert.match(goal.reasons.join(' '), /executable task\(s\) remain/);
});

test('GC-05 failed or absent verification evidence prevents COMPLETED', async (t) => {
  const { deriveGoalStatus } = await importCoordinator();
  const tasks = [
    { id: 'TASK-001', status: 'done' },
    { id: 'TASK-002', status: 'cancelled_superseded' },
    // GC-05 fixture: TASK-002-R1 is a repair row that is already `done`; the goal-completion predicate must treat it as closed, not as pending work.
    { id: 'TASK-002-R1', status: 'done' },
  ];
  const failed = deriveGoalStatus({ runCursor: { phase: 'done' }, tasks, ledger: { verdict: 'fail' } });
  assert.equal(failed.status, 'RUNNING');
  assert.match(failed.reasons.join(' '), /verification/);

  const absent = deriveGoalStatus({ runCursor: { phase: 'done' }, tasks, ledger: null });
  assert.notEqual(absent.status, 'COMPLETED');

  // The proven path: evidence passes + no agents + consistent snapshot.
  const proven = deriveGoalStatus({
    runCursor: { phase: 'done' },
    tasks,
    ledger: { verdict: 'pass' },
    agentsRunning: false,
    snapshotConsistent: true,
  });
  assert.equal(proven.status, 'COMPLETED');
});

test('GC-06 blocked tasks with no executable work anywhere = BLOCKED', async (t) => {
  const { deriveGoalStatus } = await importCoordinator();
  const blocked = deriveGoalStatus({
    runCursor: { phase: 'done' },
    tasks: [
      { id: 'TASK-001', status: 'done' },
      { id: 'TASK-002', status: 'blocked' },
    ],
    ledger: { verdict: 'pass' },
  });
  assert.equal(blocked.status, 'BLOCKED');
  assert.match(blocked.reasons.join(' '), /TASK-002/);

  // Blocked work PLUS executable work is still RUNNING (a cycle can proceed).
  const mixed = deriveGoalStatus({
    runCursor: { phase: 'done' },
    tasks: [
      { id: 'TASK-001', status: 'done' },
      { id: 'TASK-002', status: 'blocked' },
      { id: 'TASK-003', status: 'ready' },
    ],
    ledger: { verdict: 'pass' },
  });
  assert.equal(mixed.status, 'RUNNING');
  assert.equal(mixed.nextCycle, true);
});

test('GC-11 dependency inconsistency (done behind an open dependency) can never be COMPLETED', async (t) => {
  const { deriveGoalStatus } = await importCoordinator();
  const goal = deriveGoalStatus({
    runCursor: { phase: 'done' },
    tasks: [
      { id: 'TASK-001', status: 'done', dependsOn: ['TASK-002'] },
      { id: 'TASK-002', status: 'ready' },
    ],
    ledger: { verdict: 'pass' },
  });
  assert.notEqual(goal.status, 'COMPLETED');
  assert.match(goal.reasons.join(' '), /dependency-inconsistent/);
  assert.match(goal.reasons.join(' '), /TASK-001/);
});

test('GC-11b paused cursor is PAUSED; running agents or an inconsistent snapshot withhold COMPLETED', async (t) => {
  const { deriveGoalStatus } = await importCoordinator();
  const paused = deriveGoalStatus({
    runCursor: { phase: 'done', paused: true },
    tasks: [],
    ledger: { verdict: 'pass' },
  });
  assert.equal(paused.status, 'PAUSED');

  const tasks = [{ id: 'TASK-001', status: 'done' }];
  const agents = deriveGoalStatus({
    runCursor: { phase: 'done' }, tasks, ledger: { verdict: 'pass' }, agentsRunning: 2,
  });
  assert.equal(agents.status, 'RUNNING');
  const snapshot = deriveGoalStatus({
    runCursor: { phase: 'done' }, tasks, ledger: { verdict: 'pass' }, snapshotConsistent: false,
  });
  assert.equal(snapshot.status, 'RUNNING');
  assert.match(snapshot.reasons.join(' '), /snapshot/);
});

// ─── GC-02/GC-10 stop gate: default predicate over the CURRENT snapshot ─────

test('GC-02b a done cursor over an INDEX backlog is bounced with the default predicate', async (t) => {
  const dir = await makeSandbox(t);
  const { evaluateHandoffCursor } = await importCoordinator();
  await writeRunMd(dir, { Phase: 'done', Next: '-' });
  await writeIndexMd(dir, [
    '|TASK-001|a|P1|M|done|-|-|tasks/TASK-001.md|',
    '|TASK-002|b|P1|M|ready|-|-|tasks/TASK-002.md|',
  ]);

  const result = await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir });
  assert.equal(result.kind, 'block');
  assert.match(result.reason, /index:all-done/);
  assert.match(result.reason, /TASK-002/);
  assert.match(result.reason, /\(default/);
  assert.match(result.reason, /Goal status:/);
});

test('GC-02c a finalized cycle (done cursor + header-only INDEX) releases instead of failing all-done', async (t) => {
  const dir = await makeSandbox(t);
  const { evaluateHandoffCursor } = await importCoordinator();
  await writeRunMd(dir, { Phase: 'done', Next: '-' });
  await writeIndexMd(dir, []);

  assert.equal((await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir })).kind, 'none');
});

test('GC-10 a newly added task is reconciled from the CURRENT snapshot, not a cached one', async (t) => {
  const dir = await makeSandbox(t);
  const { evaluateHandoffCursor, deriveGoalStatus } = await importCoordinator();
  await writeRunMd(dir, { Phase: 'done', Next: '-' });
  await writeIndexMd(dir, ['|TASK-001|a|P1|M|done|-|-|tasks/TASK-001.md|']);

  // All done: the default predicate passes, the stop releases.
  assert.equal((await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir })).kind, 'none');

  // A task added after the done claim re-opens the goal on the next evaluation.
  await writeIndexMd(dir, [
    '|TASK-001|a|P1|M|done|-|-|tasks/TASK-001.md|',
    '|TASK-002|fresh scope|P1|M|ready|-|-|tasks/TASK-002.md|',
  ]);
  const result = await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir });
  assert.equal(result.kind, 'block');
  assert.match(result.reason, /TASK-002/);

  const goal = deriveGoalStatus({
    runCursor: { phase: 'done' },
    tasks: [
      { id: 'TASK-001', status: 'done' },
      { id: 'TASK-002', status: 'ready' },
    ],
    ledger: { verdict: 'pass' },
  });
  assert.equal(goal.status, 'RUNNING');
  assert.equal(goal.nextCycle, true);
});

// ─── GC-09: no-progress breakers (snapshot hash + maxAttempts) ───────────────

test('GC-09 an unchanged task snapshot accrues toward the stall cap; the release pauses the run; snapshot movement after an explicit resume blocks again', async (t) => {
  const dir = await makeSandbox(t);
  const { evaluateHandoffCursor } = await importCoordinator();
  await writeGateConfig(dir, { stopGateEnabled: true, stopGateMaxStalledBlocks: 2 });
  await writeRunMd(dir, { Phase: 'I3', Cursor: 'stuck', Next: 'same step' });
  await writeIndexMd(dir, ['|TASK-001|a|P1|M|ready|-|-|tasks/TASK-001.md|']);

  assert.equal((await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir })).kind, 'block'); // 1
  assert.equal((await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir })).kind, 'block'); // 2
  const third = await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir });                  // 3 > cap
  assert.equal(third.kind, 'advisory');
  assert.match(third.systemMessage, /stalled/);
  // FS-05: the liveness release is unfinished, not completed — the durable
  // `Paused: yes` marker is persisted (Phase untouched) and the gate stands down
  // (paused advisory) until an explicit resume.
  assert.match(await fsp.readFile(path.join(dir, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8'), /^Paused: yes$/m);
  const paused = await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir });
  assert.equal(paused.kind, 'advisory');
  assert.match(paused.systemMessage, /PAUSED/);

  // An explicit resume lifts the machine pause (RUN.md rewritten without the
  // marker) and the snapshot MOVED (task progressed ready → done): the streak
  // resets and the gate blocks again instead of staying released.
  await writeRunMd(dir, { Phase: 'I3', Cursor: 'stuck', Next: 'same step' });
  await writeIndexMd(dir, ['|TASK-001|a|P1|M|done|-|-|tasks/TASK-001.md|']);
  assert.equal((await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir })).kind, 'block');
});

test('GC-09b the same failing task releases after maxAttemptsPerFailure; the release pauses the run; progress after an explicit resume resets the counter', async (t) => {
  const dir = await makeSandbox(t);
  const { evaluateHandoffCursor } = await importCoordinator();
  await writeRunMd(dir, { Phase: 'I3', Cursor: 'c', Next: 'fix TASK-001' });
  await writeIndexMd(dir, ['|TASK-001|a|P1|M|in_progress|-|-|tasks/TASK-001.md|']);

  // Default maxAttemptsPerFailure = 2 (orchestration.maxAttemptsPerFailure reader).
  const failing = { completionKind: 'block' };
  assert.equal((await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir, ...failing })).kind, 'block');
  const second = await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir, ...failing });
  assert.equal(second.kind, 'advisory');
  assert.match(second.systemMessage, /TASK-001/);
  assert.match(second.systemMessage, /maxAttemptsPerFailure/);
  // FS-05: the release persists the durable unfinished marker — never a done.
  assert.match(second.systemMessage, /unfinished/);
  assert.match(await fsp.readFile(path.join(dir, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8'), /^Paused: yes$/m);

  // An explicit resume lifts the machine pause; a moved snapshot (new task
  // reconciled) resets the failure counter: blocks resume.
  await writeRunMd(dir, { Phase: 'I3', Cursor: 'c', Next: 'fix TASK-001' });
  await writeIndexMd(dir, [
    '|TASK-001|a|P1|M|in_progress|-|-|tasks/TASK-001.md|',
    '|TASK-002|b|P2|M|ready|-|-|tasks/TASK-002.md|',
  ]);
  assert.equal((await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir, ...failing })).kind, 'block');
});

// ─── GC-07: quota / rate limit → resumable PAUSED, never COMPLETED ──────────

test('GC-07a quota signatures detected (incl. 429); stream_disconnected is not one', async (t) => {
  const { detectQuotaSignal } = await importCoordinator();
  assert.equal(detectQuotaSignal('You have reached your usage limit for claude-opus.'), 'usage limit');
  assert.equal(detectQuotaSignal('Error 429: rate limit exceeded'), '429');
  assert.equal(detectQuotaSignal('credit balance is too low to continue'), 'credit balance');
  assert.equal(detectQuotaSignal('quota exhausted for this workspace'), 'quota');
  assert.equal(detectQuotaSignal('stream_disconnected while streaming — retrying'), null);
  assert.equal(detectQuotaSignal('all good here'), null);
});

test('GC-07b quota signal releases the stop, marks the cursor PAUSED, never reports completion', async (t) => {
  const dir = await makeSandbox(t);
  const { runStopCoordinator } = await importCoordinator();
  const { runCursorPaused } = await importIntent();
  for (const name of ['stop-coordinator.mjs', 'handoff-task-scope.mjs', 'task-watchdog.mjs', 'async-lock.mjs', 'handoff-intent.mjs', 'resumable-run.mjs', 'token-utils.mjs', 'sensitive-value-scanner.mjs']) {
    copyRuntime(dir, name);
  }
  await fsp.writeFile(path.join(dir, '.claude', 'ukit', 'runtime', 'execution-ledger.mjs'), '', 'utf8');
  await writeRunMd(dir, { RunId: 'quota-run', Phase: 'I3', Cursor: 'wave 2', Next: 'wave 3' });
  const { bindHandoffRun } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
  await bindHandoffRun({ projectRoot: dir, sessionId: 'sess-quota', taskInstanceId: 'quota-task', routeGeneration: 'quota-generation', runId: 'quota-run' });
  const routeDir = path.join(dir, '.ukit/storage/cache/route-state');
  await fsp.mkdir(routeDir, { recursive: true });
  await fsp.writeFile(path.join(routeDir, 'sess-quota.json'), JSON.stringify({ sessionId: 'sess-quota', taskInstanceId: 'quota-task', routeGeneration: 'quota-generation', handoffRunId: 'quota-run' }));

  const transcriptPath = path.join(dir, 'transcript.jsonl');
  await fsp.writeFile(transcriptPath, `${JSON.stringify({
    type: 'assistant',
    isApiErrorMessage: true,
    message: { role: 'assistant', content: [{ type: 'text', text: 'You have hit your usage limit, wait for the reset' }] },
  })}\n`, 'utf8');

  const { merged } = await runStopCoordinator({
    projectRoot: dir,
    payload: { hook_event_name: 'Stop', session_id: 'sess-quota', transcript_path: transcriptPath },
    rawInput: '',
    now: Date.now(),
  });

  assert.equal(merged.decision, null);
  assert.equal(merged.quotaPause, true);
  assert.equal(merged.terminalOutcome, 'WAIT_FOR_APPROVAL');
  assert.match(merged.systemMessage, /quota/);

  // The cursor is PAUSED via the shared marker; `Phase:` untouched → resumable.
  const runMd = await readRunMd(dir);
  assert.match(runMd, /^Paused: yes$/m);
  assert.match(runMd, /^Phase: I3$/m);
  assert.equal(runCursorPaused(runMd), true);
});

test('quota does not modify a cursor without ownership evidence', async (t) => {
  const dir = await makeSandbox(t);
  const { runStopCoordinator } = await importCoordinator();
  await writeRunMd(dir, { Phase: 'I3', Cursor: 'old run', Next: 'continue' });
  const before = await readRunMd(dir);
  const { merged } = await runStopCoordinator({ projectRoot: dir,
    payload: { hook_event_name: 'Stop', session_id: 'different-session', error: { message: '429 rate limit' } } });
  assert.equal(merged.terminalOutcome, 'WAIT_FOR_APPROVAL');
  assert.match(merged.systemMessage, /ownership UNKNOWN/);
  assert.equal(await readRunMd(dir), before);
});

test('GC-07d ordinary text mentioning rate limit / 429 does not pause a run', async (t) => {
  const { detectQuotaSignalInTranscript } = await importCoordinator();
  const line = JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: 'I added a rate limit middleware returning 429' } });
  assert.equal(detectQuotaSignalInTranscript(line), null);
});

test('GC-07c markRunCursorPaused is idempotent and never touches a missing RUN.md', async (t) => {
  const dir = await makeSandbox(t);
  const { markRunCursorPaused } = await importCoordinator();
  assert.equal((await markRunCursorPaused(dir)).ok, false);

  await writeRunMd(dir, { Phase: 'R2', Cursor: 'c', Next: 'n', Paused: 'no' });
  const first = await markRunCursorPaused(dir);
  assert.equal(first.ok, true);
  assert.match(await readRunMd(dir), /^Paused: yes$/m);
  assert.equal((await markRunCursorPaused(dir)).already, true);
});

// ─── GC-08: per-task claim prevents duplicate execution on resume ───────────

test('GC-08a a second claimer inside the TTL skips; same owner refreshes; expired claim is taken over', async (t) => {
  const dir = await makeSandbox(t);
  const { acquireTaskClaim, readTaskClaim, heartbeatTaskClaim, releaseTaskClaim } = await importResumable();
  const now = 1_000_000;

  const first = await acquireTaskClaim(dir, 'TASK-001', { owner: 'runner-A', now, ttlMs: 900_000 });
  assert.equal(first.ok, true);

  // Duplicate resume while the claim is live: skipped, fail-closed.
  const dup = await acquireTaskClaim(dir, 'TASK-001', { owner: 'runner-B', now: now + 1000 });
  assert.equal(dup.ok, false);
  assert.equal(dup.reason, 'active-claim');
  assert.equal(dup.claim.owner, 'runner-A');

  // Same owner re-claiming (its own resume): heartbeat refresh, still held.
  const refresh = await acquireTaskClaim(dir, 'TASK-001', { owner: 'runner-A', now: now + 2000 });
  assert.equal(refresh.ok, true);
  assert.equal(refresh.refreshed, true);
  assert.equal(refresh.claim.heartbeat, now + 2000);

  const beat = await heartbeatTaskClaim(dir, 'TASK-001', { owner: 'runner-A', now: now + 3000 });
  assert.equal(beat.ok, true);
  assert.equal((await heartbeatTaskClaim(dir, 'TASK-001', { owner: 'runner-B', now: now + 3001 })).reason, 'owner-mismatch');

  // Expired claim: another runner may take over.
  const takeover = await acquireTaskClaim(dir, 'TASK-001', { owner: 'runner-B', now: now + 900_000 + 4000 });
  assert.equal(takeover.ok, true);
  assert.equal(takeover.tookOver, true);
  assert.equal(takeover.claim.owner, 'runner-B');

  const read = await readTaskClaim(dir, 'TASK-001', { now: now + 900_000 + 5000 });
  assert.equal(read.claimed, true);
  assert.equal(read.active, true);
  assert.equal(read.claim.owner, 'runner-B');

  assert.equal((await releaseTaskClaim(dir, 'TASK-001', { owner: 'runner-A' })).reason, 'owner-mismatch');
  assert.equal((await releaseTaskClaim(dir, 'TASK-001', { owner: 'runner-B' })).released, true);
  assert.equal((await readTaskClaim(dir, 'TASK-001', { now: now + 900_000 + 6000 })).claimed, false);
});

test('GC-08b claims are backward-compatible: written C10 records are untouched by the claims registry', async (t) => {
  const dir = await makeSandbox(t);
  const mod = await importResumable();
  const now = 5_000_000;
  const record = {
    schemaVersion: mod.RESUMABLE_RUN_SCHEMA_VERSION,
    taskId: 'TASK-042',
    taskBoundary: 'b1',
    route: { routeVersion: 'v1', mode: 'route', rigor: 'standard', contractVersion: 'v1' },
    budget: { policyVersion: 'p1', consumed: 1, remaining: 9 },
    workflow: { workflowId: 'w', workflowVersion: 'v1', phase: 'implement', completedBlocks: [] },
    invariants: [], hypotheses: [], decisions: [], evidenceRefs: [],
    escalationHistory: [], unresolvedFailures: [],
    nextAction: null,
    sourceSnapshot: {},
  };
  const write = await mod.writeResumableRun(dir, record, { config: { continuity: { resumableRun: { stage: 'on' } } } });
  assert.equal(write.ok, true);

  const claim = await mod.acquireTaskClaim(dir, 'TASK-042', { owner: 'runner-A', now });
  assert.equal(claim.ok, true);

  const read = await mod.readResumableRun(dir, { taskId: 'TASK-042' });
  assert.equal(read.status, 'fresh');
  assert.equal(read.record.claim, undefined);
});

// ─── GC-03b: agents:none-running / verify:pass predicate terms ───────────────

test('GC-03b parse: both terms are valid alone and inside all(...); unknown terms stay malformed', async (t) => {
  const { parseExitPredicate } = await importCoordinator();
  assert.deepEqual(parseExitPredicate('agents:none-running'), ['agents:none-running']);
  assert.deepEqual(parseExitPredicate('all(agents:none-running, verify:pass)'), ['agents:none-running', 'verify:pass']);
  assert.equal(parseExitPredicate('agents:some-running'), null);
});

test('GC-03c agents:none-running: empty registry passes; an active claim fails; unreadable is unmet', async (t) => {
  const dir = await makeSandbox(t);
  const { evaluateHandoffCursor } = await importCoordinator();
  await writeRunMd(dir, { Phase: 'done', Next: '-', ExitPredicate: 'agents:none-running' });

  // No claims registry at all → none running → release.
  assert.equal((await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir })).kind, 'none');

  // An active claim within its TTL → term unmet → block with a clear reason.
  const { acquireTaskClaim } = await importResumable();
  await acquireTaskClaim(dir, 'TASK-001', { owner: 'runner-A', now: Date.now() });
  const blocked = await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir });
  assert.equal(blocked.kind, 'block');
  assert.match(blocked.reason, /agents:none-running/);
  assert.match(blocked.reason, /active task claim/);

  // Corrupt registry is UNKNOWN → unmet (never a pass, never a crash).
  const claimsPath = path.join(dir, '.ukit', 'storage', 'runs', 'claims.json');
  await fsp.writeFile(claimsPath, '{not json', 'utf8');
  const corrupt = await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir });
  assert.equal(corrupt.kind, 'block');
  assert.match(corrupt.reason, /unreadable/);
});

test('GC-03d verify:pass: newest verification receipt governs; no receipt or a failure is unmet', async (t) => {
  const dir = await makeSandbox(t);
  const { evaluateHandoffCursor } = await importCoordinator();
  await writeRunMd(dir, { Phase: 'done', Next: '-', ExitPredicate: 'verify:pass' });

  const noLedger = await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir });
  assert.equal(noLedger.kind, 'block');
  assert.match(noLedger.reason, /verify:pass/);

  const ledgerDir = path.join(dir, '.ukit', 'storage', 'cache', 'exec-ledger');
  await fsp.mkdir(ledgerDir, { recursive: true });
  const ledgerFile = path.join(ledgerDir, 'run-s1.json');
  await fsp.writeFile(ledgerFile, `${JSON.stringify({
    receipts: [
      { ts: 1, kind: 'write', success: true },
      { ts: 2, kind: 'verification', success: true, command: 'yarn vitest run', verdict: { kind: 'test-verified' } },
    ],
  })}\n`, 'utf8');
  assert.equal((await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir })).kind, 'none');

  // A NEWER failed verification receipt governs — the term goes unmet again.
  await fsp.writeFile(ledgerFile, `${JSON.stringify({
    receipts: [
      { ts: 1, kind: 'verification', success: true, verdict: { kind: 'test-verified' } },
      { ts: 2, kind: 'verification', success: false, command: 'yarn vitest run', verdict: { kind: 'failed' } },
    ],
  })}\n`, 'utf8');
  const failed = await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir });
  assert.equal(failed.kind, 'block');
  assert.match(failed.reason, /last verification failed/);
});

test('GC-03e verify:pass: an UNPROVEN (masked-pipe) receipt is unmet but never reported as a verified failure', async (t) => {
  const dir = await makeSandbox(t);
  const { evaluateHandoffCursor, deriveGoalStatus } = await importCoordinator();
  await writeRunMd(dir, { Phase: 'done', Next: '-', ExitPredicate: 'verify:pass' });
  const ledgerDir = path.join(dir, '.ukit', 'storage', 'cache', 'exec-ledger');
  await fsp.mkdir(ledgerDir, { recursive: true });
  await fsp.writeFile(path.join(ledgerDir, 'run-s1.json'), `${JSON.stringify({
    receipts: [
      { ts: 1, kind: 'verification', success: true, verdict: { kind: 'test-verified' } },
      { ts: 2, kind: 'verification', success: false, exitStatusUnproven: true, command: 'yarn vitest run 2>&1 | tail', verdict: { kind: 'unproven' } },
    ],
  })}\n`, 'utf8');
  const unproven = await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir });
  assert.equal(unproven.kind, 'block');
  assert.match(unproven.reason, /last verification unproven/);
  assert.doesNotMatch(unproven.reason, /last verification failed/);

  const goal = deriveGoalStatus({ runCursor: { phase: 'done' }, tasks: [{ id: 'TASK-001', status: 'done' }], ledger: { verdict: 'unproven' } });
  assert.notEqual(goal.status, 'COMPLETED');
  assert.ok(goal.reasons.some((r) => /unproven/.test(r)), goal.reasons.join('|'));
});

// ─── GC-12: handoff-create + run-all stays planning-only ─────────────────────

test('GC-12 classification stays structured: a create turn carrying run-all text classifies as create', async (t) => {
  const dir = await makeSandbox(t);
  const { classifyHandoffEntry, classifyHandoffLine, transcriptHandoffIntent } = await importIntent();

  const entry = {
    type: 'user',
    message: { role: 'user', content: '<command-name>/ukit:handoff-create</command-name>\nrun all remaining tasks and finish everything' },
  };
  assert.equal(classifyHandoffEntry(entry), 'create');
  assert.equal(classifyHandoffLine(JSON.stringify(entry)), 'create');

  const transcriptPath = path.join(dir, 'transcript.jsonl');
  await fsp.writeFile(transcriptPath, `${[
    { type: 'user', message: { role: 'user', content: '<command-name>/ukit:handoff-create</command-name>' } },
    { type: 'user', message: { role: 'user', content: 'chạy hết các task còn lại luôn' } },
  ].map((l) => JSON.stringify(l)).join('\n')}\n`, 'utf8');

  const scan = await transcriptHandoffIntent(transcriptPath);
  assert.equal(scan.known, true);
  assert.equal(scan.intent, 'create');
});

// ─── integration guard: the coordinator still emits one decision ────────────

test('GC-INT an in-flight cursor without quota signals still blocks via the handoff lane', async (t) => {
  const dir = await makeSandbox(t);
  for (const name of ['stop-coordinator.mjs', 'handoff-task-scope.mjs', 'task-watchdog.mjs', 'async-lock.mjs', 'handoff-intent.mjs', 'resumable-run.mjs', 'token-utils.mjs', 'sensitive-value-scanner.mjs']) {
    copyRuntime(dir, name);
  }
  await fsp.writeFile(path.join(dir, '.claude', 'ukit', 'runtime', 'execution-ledger.mjs'), '', 'utf8');
  copyRuntime(dir, 'handoff-provenance.mjs');
  await writeRunMd(dir, { RunId: 'int-run', Phase: 'I3', Cursor: 'wave 1 done', Next: 'wave 2 batch 1' });
  const { bindHandoffRun } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
  await bindHandoffRun({ projectRoot: dir, sessionId: 'sess-goal', taskInstanceId: 'int-task', routeGeneration: 'int-generation', runId: 'int-run' });
  const routeDir = path.join(dir, '.ukit/storage/cache/route-state');
  await fsp.mkdir(routeDir, { recursive: true });
  await fsp.writeFile(path.join(routeDir, 'sess-goal.json'), JSON.stringify({ sessionId: 'sess-goal', taskInstanceId: 'int-task', routeGeneration: 'int-generation', handoffRunId: 'int-run' }));

  const result = spawnSync(
    process.execPath,
    [path.join(dir, '.claude', 'ukit', 'runtime', 'stop-coordinator.mjs'), '--evaluate-stop'],
    {
      cwd: dir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
      input: JSON.stringify({ hook_event_name: 'Stop', session_id: 'sess-goal' }),
      encoding: 'utf8',
      timeout: 20_000,
    },
  );

  assert.equal(result.status, 0);
  const line = String(result.stdout).split('\n').map((s) => s.trim()).find(Boolean);
  const decision = JSON.parse(line);
  assert.equal(decision.decision, 'block');
  assert.equal(decision.policyOwner, 'handoff-cursor');
  assert.match(decision.reason, /wave 2 batch 1/);
  // A plain block must NOT be mislabeled as a quota pause.
  assert.doesNotMatch(String(decision.systemMessage || ''), /quota/);
});

// ─── final acceptance additions ──────────────────────────────────────────────

test('GC-13 test-run phrasing is not a backlog run-all; goal-level phrasing still is', async () => {
  const { isRunAllRequest } = await importIntent();
  for (const text of ['Run all the tests', 'run all unit tests', 'run all the specs', 'Do not run all tasks', 'Chỉ tạo plan, không chạy hết task']) {
    assert.equal(isRunAllRequest(text), false, `must NOT match: ${JSON.stringify(text)}`);
  }
  for (const text of ['Chạy hết pending tasks', 'run all pending tasks']) {
    assert.equal(isRunAllRequest(text), true, `should match: ${JSON.stringify(text)}`);
  }
});

test('GC-14 queued work from another goal (docs/TASKS.md) neither blocks nor extends a finished goal', async (t) => {
  const dir = await makeSandbox(t);
  const { evaluateHandoffCursor } = await importCoordinator();
  await writeRunMd(dir, { Phase: 'done', Next: '-' });
  await writeIndexMd(dir, ['|TASK-001|a|P1|M|done|-|-|tasks/TASK-001.md|']);
  await fsp.writeFile(path.join(dir, 'docs', 'TASKS.md'), '# Tasks\n\n- [ ] Ready for AI: unrelated feature from another goal\n', 'utf8');
  await fsp.mkdir(path.join(dir, 'docs', 'AI_HANDOFF', 'tasks'), { recursive: true });

  assert.equal((await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir })).kind, 'none');
});

test('GC-15 a completed goal stops exactly once and never restarts; a blocked task prevents completion', async () => {
  const { deriveGoalStatus } = await importCoordinator();
  const done = { runCursor: { phase: 'done' }, tasks: [{ id: 'TASK-001', status: 'done' }, { id: 'TASK-002', status: 'done' }], ledger: { verdict: 'pass' } };
  for (let i = 0; i < 3; i += 1) {
    const goal = deriveGoalStatus(done);
    assert.equal(goal.status, 'COMPLETED');
    assert.equal(goal.nextCycle, false, 'a completed goal must not schedule another cycle');
  }
  const blocked = deriveGoalStatus({ ...done, tasks: [{ id: 'TASK-001', status: 'done' }, { id: 'TASK-002', status: 'blocked' }] });
  assert.notEqual(blocked.status, 'COMPLETED');
});

test('GC-16 a finalized done cursor releases on every evaluation (no repeated wakeup)', async (t) => {
  const dir = await makeSandbox(t);
  const { evaluateHandoffCursor } = await importCoordinator();
  await writeRunMd(dir, { Phase: 'done', Next: '-' });
  await writeIndexMd(dir, ['|TASK-001|a|P1|M|done|-|-|tasks/TASK-001.md|']);
  for (let i = 0; i < 3; i += 1) {
    assert.equal((await evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir })).kind, 'none');
  }
  assert.match(await readRunMd(dir), /Phase: done/);
});
