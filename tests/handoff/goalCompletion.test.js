#!/usr/bin/env node
/**
 * Goal completion semantics — live remainder: GC-01, GC-08a/b, GC-12, GC-13.
 *
 * node:test handoff suite (`tests/handoff/**` is intentionally excluded from
 * the Vitest glob; run with `yarn test:handoff` or `node --test <file>`).
 *
 * UKit v4 retired the Stop subsystem (stop-coordinator.mjs: deriveGoalStatus, the handoff-cursor stop gate,
 * quota pause, stall streaks). Their GC-02..GC-07, GC-09..GC-11, GC-14..GC-16 cases were removed with it.
 * Still covered here:
 *   - run-all intent phrases: text evidence only (GC-01, GC-12, GC-13).
 *   - per-task execution claims: a resumed run cannot execute a task twice (GC-08).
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

const INTENT = path.join(TEMPLATE_RUNTIME, 'handoff-intent.mjs');
const RESUMABLE = path.join(TEMPLATE_RUNTIME, 'resumable-run.mjs');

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

test('GC-13 test-run phrasing is not a backlog run-all; goal-level phrasing still is', async () => {
  const { isRunAllRequest } = await importIntent();
  for (const text of ['Run all the tests', 'run all unit tests', 'run all the specs', 'Do not run all tasks', 'Chỉ tạo plan, không chạy hết task']) {
    assert.equal(isRunAllRequest(text), false, `must NOT match: ${JSON.stringify(text)}`);
  }
  for (const text of ['Chạy hết pending tasks', 'run all pending tasks']) {
    assert.equal(isRunAllRequest(text), true, `should match: ${JSON.stringify(text)}`);
  }
});

