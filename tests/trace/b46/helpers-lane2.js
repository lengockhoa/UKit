// Batch 46 lane 2 shared helper — TEST single-workstream lane (V5-02 x20), class=test: each row's
// ledger gap names "Batch 23 re-triage (product, not n/a): no direct test yet — needs <…>" —
// closure = THIS lane's tests are the missing asserting tests. Each driving it() drives a REAL
// entry point (.claude/ukit/runtime/mission/{goal,controller,checkpoint,evidence}.mjs,
// .claude/ukit/runtime/dispatch-record.mjs + plan-dispatch.mjs, src/cli/commands/mission.js via
// real bin/ukit child drives over temp project roots + temp HOMEs) and asserts every operative
// clause of the master sentence on the real run output. NO registry/publish dependence: nothing
// here touches npm or the network.
//
// Machinery mirrors tests/trace/b45/helpers-lane1.js (proven b45 grammar), adapted to this lane's
// 20 rows and the b46 pool plan ("Lane 2" table). SELF-CONTAINED: imports nothing from b37..b45 or
// any other lane's helper. Runner: plain node test runner (node --test), so the tests import
// node:test / node:assert — NOT vitest. Conventions:
//   - SINGLE-workstream grammar: SENTENCES is keyed by the 3-digit row id ('NNN'); the driving test
//     is it(title('NNN', sentence, drive)) — title byte-checks the sentence against SENTENCES[key]
//     and throws on drift;
//   - SHAS is the textSha16 table copied from /Volumes/KHOA_EXTENAL/ukit-release-tmp/b46/lane2-rows.json;
//     module load hard-asserts sha16(SENTENCES[key]) === SHAS[key] and the LIVE ledger row's textSha
//     for all 20 keys (a drifted table must throw before any test runs);
//   - class=test rows produce NO per-row evidence artifacts (this is a normal test closure, not a
//     bench) — the assertion IS the closure;
//   - temp project roots / homes are tracked and torn down after each test.
//
// Read-only vs the ledger: this lane only READS docs/release/v5-trace/**. The row status flip is a
// separate later stage run by the orchestrator. These tests never edit docs/release/v5-trace/**,
// scripts/**, src/** or .claude/** — they only add tests under tests/trace/b46/.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// The lane's real entry points, imported so the tests drive the REAL implementations.
import {
  dispatchStart, dispatchEnd, dispatchAsync, jobStart, jobEnd, jobLiveness, reconcileJobs,
  goalStatus, recordGoalWork, stopGoal, resumeGoal, closeGoal, staleDispatches,
  resolveEffectiveCap, MAX_SUBAGENTS, STALE_RUNNING_MS, _foldFullForTest,
} from '../../../.claude/ukit/runtime/mission/goal.mjs';
import {
  acquireController, guardController, renewController, releaseController, controllerStatus,
  checkControlClaim, CONTROLLER_TTL_MS, samePath,
} from '../../../.claude/ukit/runtime/mission/controller.mjs';
import { writeCheckpoint, latestCheckpoint, buildBuckets, KEEP_CHECKPOINTS } from '../../../.claude/ukit/runtime/mission/checkpoint.mjs';
import {
  candidateOf, bindFiles, producerOf, engineOf, producerLabel, evidenceStale, staleFiles, hashFile,
} from '../../../.claude/ukit/runtime/mission/evidence.mjs';
import {
  buildDispatchRecord, buildObservedRecord, appendDispatchRecord, readDispatchRecords,
  dispatchRecordPath, dispatchRecordFromAuditEntry,
} from '../../../.claude/ukit/runtime/dispatch-record.mjs';
import { dispatchSubtask, completeSubtask, subtaskBudgetAdvice, subtaskIdFromInput } from '../../../.claude/ukit/runtime/plan-dispatch.mjs';
import { writeResumableRun, readResumableRun, resumableRunPath, RESUMABLE_RUN_SCHEMA_VERSION } from '../../../.claude/ukit/runtime/resumable-run.mjs';
import {
  setPlan, updateMilestone, setCandidate, addEvidence, recordDecision, decisionValidity,
  startJob, endJob, readPlan, nextStep, setPlanBlocker, clearPlanBlocker, setNext,
} from '../../../.claude/ukit/runtime/mission/plan.mjs';
import {
  ensureMission, missionRoot, missionDir, readActive, readEvents, readEventsOfKinds,
  readKeyedEvents, appendEvent,
} from '../../../.claude/ukit/runtime/mission/store.mjs';
import { runMemory } from '../../../src/cli/commands/memory.js';
import { addRecord } from '../../../src/core/memory/storeV2.js';
import { resolveProjectIdentity } from '../../../src/core/memory/projectIdentity.js';

export {
  dispatchStart, dispatchEnd, dispatchAsync, jobStart, jobEnd, jobLiveness, reconcileJobs,
  goalStatus, recordGoalWork, stopGoal, resumeGoal, closeGoal, staleDispatches,
  resolveEffectiveCap, MAX_SUBAGENTS, STALE_RUNNING_MS, _foldFullForTest,
  acquireController, guardController, renewController, releaseController, controllerStatus,
  checkControlClaim, CONTROLLER_TTL_MS, samePath,
  writeCheckpoint, latestCheckpoint, buildBuckets, KEEP_CHECKPOINTS,
  candidateOf, bindFiles, producerOf, engineOf, producerLabel, evidenceStale, staleFiles, hashFile,
  buildDispatchRecord, buildObservedRecord, appendDispatchRecord, readDispatchRecords,
  dispatchRecordPath, dispatchRecordFromAuditEntry,
  dispatchSubtask, completeSubtask, subtaskBudgetAdvice, subtaskIdFromInput,
  writeResumableRun, readResumableRun, resumableRunPath, RESUMABLE_RUN_SCHEMA_VERSION,
  setPlan, updateMilestone, setCandidate, addEvidence, recordDecision, decisionValidity,
  startJob, endJob, readPlan, nextStep, setPlanBlocker, clearPlanBlocker, setNext,
  ensureMission, missionRoot, missionDir, readActive, readEvents, readEventsOfKinds,
  readKeyedEvents, appendEvent,
  runMemory, addRecord, resolveProjectIdentity,
};

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const BATCH = 'b46';
export const LANE = 2;
export const BIN = path.join(ROOT, 'bin', 'ukit');
export const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
export const sha1Hex = (s) => createHash('sha1').update(String(s), 'utf8').digest('hex');

export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);
export const hrNs = () => Number(process.hrtime.bigint());
export const hrMs = (startNs) => Math.round((hrNs() - startNs) / 1e6);
export const median = (xs) => { const v = [...xs].sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };

// [GENERATED byte-exact from pool-plan-b46.md lane 2 table + lane2-rows.json + live ledger V5-02]
export const SENTENCES = {
  '041': '[Implement Eligibility and normal entry] Establish the current implementation and expected effect of task admission and owner-side dispatch.',
  '061': '[Implement Atomic first dispatch] Establish the current implementation and expected effect of task ownership, Goal binding, and operation reservation.',
  '068': 'Keep the owner of atomic first dispatch responsible for canonical state and permit other roles to contribute scoped evidence.',
  '070': 'Identify dependencies that must be resolved before task ownership, Goal binding, and operation reservation can safely perform the intended effect.',
  '071': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps atomic first dispatch.',
  '073': 'Verify which component owns the persistent or externally visible effect along task ownership, Goal binding, and operation reservation.',
  '078': 'Specify how task ownership, Goal binding, and operation reservation hands off a verified result or precise outstanding prerequisite to the next real caller.',
  '079': 'Follow task ownership, Goal binding, and operation reservation from the package or installed entry point to the caller that actually owns the operation.',
  '080': 'Use the repository’s real schema and entry points for atomic first dispatch where their semantics are sufficient.',
  '088': 'Preserve supported input and failure semantics when improving native Goal capability.',
  '089': 'Keep legitimate custom settings and ownership protections effective along installed host adapters and Goal or hook APIs.',
  '090': 'Keep scoped in-flight or accepted work for native Goal capability attributable to its original controller and operation when relevant.',
  '093': 'Bind decisions for native Goal capability to current task, requirement, and candidate where their validity depends on those inputs.',
  '096': 'Resolve exactly where required validation for native Goal capability should happen before a downstream effect.',
  '097': 'Reuse findings from unchanged evidence when they already establish the real behavior of installed host adapters and Goal or hook APIs.',
  '099': 'Keep the owner of native Goal capability responsible for canonical state and permit other roles to contribute scoped evidence.',
  '100': 'Retain distinct source, host, or artifact provenance for evidence produced by installed host adapters and Goal or hook APIs.',
  '121': '[Implement Nested work inheritance] Establish the current implementation and expected effect of worker, background test, and reviewer assignments.',
  '141': '[Implement Actual job continuation] Establish the current implementation and expected effect of supported notification, status, and exit proof.',
  '161': '[Implement Progress-aware lifecycle] Establish the current implementation and expected effect of ready, waiting, blocked, and terminal states.',
};

// textSha16 from the batch 46 lane2-rows.json — asserted at module load and against the live ledger row.
export const SHAS = {
  '041': '5b810ef6bed81480',
  '061': '71e32925d479375f',
  '068': 'c0071218ce8cb487',
  '070': '02370f47d73756e0',
  '071': 'db25bba860df71a1',
  '073': '59dfb892ec985ae7',
  '078': '303466598bf32659',
  '079': 'cd3f6ca766908c93',
  '080': 'c232c248cc12bb41',
  '088': '5f2131ad24093bc3',
  '089': '892027f9f80cefc1',
  '090': 'd10ed2704ae3cd3c',
  '093': 'fd72fcb25e907323',
  '096': '593c7bad9f5fdb4a',
  '097': 'b051fb6a2a5bb0cd',
  '099': '85651b999260b1b8',
  '100': 'd5d04c0fae6817cc',
  '121': '55d87893effd7fa5',
  '141': 'a80a04e57084b4bd',
  '161': '33335937d2a6635c',
};

// Flip-safe gap ties: every lane row's own recorded ledger gap begins with the re-triage
// no-direct-test directive this lane closes. Asserted only while the row is still partial; a
// flipped row reads done.
export const GAP = Object.fromEntries(Object.keys(SHAS).map((key) => [key, 'no direct test yet']));

// MODULE-LOAD SHA TRIPLE GUARD — throws before any test runs on any drift (helper table vs
// lane-rows sha16 vs the LIVE ledger row's own textSha).
const ledgerCache = new Map();
function ledgerFor(ws) {
  if (!ledgerCache.has(ws)) {
    ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'release', 'v5-trace', `${ws}.json`), 'utf8')));
  }
  return ledgerCache.get(ws);
}
if (Object.keys(SENTENCES).length !== 20 || Object.keys(SHAS).length !== 20 || Object.keys(GAP).length !== 20) {
  throw new Error('[b46 lane2] SENTENCES/SHAS/GAP must each hold exactly the 20 lane rows');
}
for (const [key, sha] of Object.entries(SHAS)) {
  const sentence = SENTENCES[key];
  if (typeof sentence !== 'string') throw new Error(`[b46 lane2] no SENTENCES entry keyed '${key}'`);
  const actual = sha16(sentence);
  if (actual !== sha) throw new Error(`[b46 lane2] sha16(SENTENCES['${key}']) = ${actual} but lane2-rows.json textSha16 = ${sha}`);
  const row = ledgerRow(key);
  if (row.textSha !== sha) throw new Error(`[b46 lane2] ledger V5-02:${key} textSha ${row.textSha} != pooled textSha16 ${sha}`);
  if (!GAP[key]) throw new Error(`[b46 lane2] no GAP tie registered for '${key}'`);
}

/** Live ledger row for one row id ('NNN' within the lane's single workstream V5-02) — read-only. */
export function ledgerRow(key) {
  const id = String(key).split(':').pop();
  const row = ledgerFor('V5-02').requirements.find((r) => String(r.id) === String(id));
  if (!row) throw new Error(`[b46 lane2] ledger V5-02 has no row ${id}`);
  return row;
}

/**
 * Byte-guard required by every row: the passed sentence must equal SENTENCES[key] exactly, and the
 * helper's sentence must match the lane-rows textSha16. Throws (never soft-warns).
 */
export function assertSentence(key, sentence) {
  if (SENTENCES[key] === undefined) throw new Error(`[b46 lane2] no SENTENCES entry for '${key}' (table has ${Object.keys(SENTENCES).length} entries)`);
  if (sentence !== SENTENCES[key]) {
    throw new Error(`[b46 lane2] sentence drift for '${key}': passed ${JSON.stringify(sentence)} != SENTENCES ${JSON.stringify(SENTENCES[key])}`);
  }
  if (sha16(SENTENCES[key]) !== SHAS[key]) {
    throw new Error(`[b46 lane2] sha16(SENTENCES['${key}']) ${sha16(SENTENCES[key])} != lane-rows textSha16 ${SHAS[key]}`);
  }
  return SENTENCES[key];
}

/**
 * Row identity against the LIVE ledger (read-only): the ledger row's textSha equals
 * sha16(master sentence) first 16 hex and the lane-rows sha. Flip-safe gap pin: a `partial` row must
 * still carry its hard-coded ledger directive; a `done` row is accepted as closed; any other status
 * hard-errors.
 */
export function expectRowIdentity(key) {
  assertSentence(key, SENTENCES[key]);
  const row = ledgerRow(key);
  if (row.textSha !== sha16(SENTENCES[key])) {
    throw new Error(`[b46 lane2] ledger V5-02:${key} textSha ${row.textSha} != sha16(sentence) ${sha16(SENTENCES[key])}`);
  }
  if (row.textSha !== SHAS[key]) {
    throw new Error(`[b46 lane2] ledger V5-02:${key} textSha ${row.textSha} != lane-rows textSha16 ${SHAS[key]}`);
  }
  if (row.status === 'partial') {
    if (!String(row.gap ?? '').includes(GAP[key])) {
      throw new Error(`[b46 lane2] ledger gap for V5-02:${key} must still carry the directive fragment (status ${row.status})`);
    }
  } else if (row.status !== 'done') {
    throw new Error(`[b46 lane2] V5-02:${key} has unexpected ledger status ${row.status}`);
  }
  return row;
}

// it() title for one row: `[V5-b46-lane2:V5-02:<key>] <exact master sentence> — <drive description>`.
// The sentence argument is byte-checked first (title drift = loud failure, not a silent rename).
export const title = (key, sentence, drive) => `[V5-b46-lane2:V5-02:${key}] ${assertSentence(key, sentence)} — ${drive}`;

// ---------------------------------------------------------------- temp roots / homes

const tracked = [];
export function trackDir(d) { tracked.push(d); return d; }
export function mkTmp(tag) { return trackDir(fs.mkdtempSync(path.join(os.tmpdir(), tag))); }
export function teardownSharedDrives() {
  while (tracked.length) {
    try { fs.rmSync(tracked.pop(), { recursive: true, force: true }); } catch { /* already gone */ }
  }
}

const put = (root, rel, body) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), body);
};
export { put };
export const writeJsonAt = (root, rel, data) => put(root, rel, JSON.stringify(data, null, 2));

export function snapshotTree(root, skip = []) {
  const out = {};
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (skip.some((s) => r === s || r.startsWith(`${s}/`))) continue;
      const p = path.join(dir, e.name);
      if (e.isSymbolicLink()) {
        out[r] = sha16(`link:${fs.realpathSync(p)}`);
      } else if (e.isDirectory()) walk(p, r);
      else out[r] = sha16(fs.readFileSync(p));
    }
  };
  walk(root, '');
  return out;
}
export function treeDiff(before, after) {
  const added = Object.keys(after).filter((k) => !(k in before));
  const removed = Object.keys(before).filter((k) => !(k in after));
  const changed = Object.keys(after).filter((k) => k in before && after[k] !== before[k]);
  return { added, removed, changed };
}

// ---------------------------------------------------------------- mission drive conveniences

/** A temp project root + temp HOME pair — every mission drive runs fully inside these. */
export function missionProject(tag) {
  const root = mkTmp(`${tag}-`);
  const home = mkTmp(`${tag}-home-`);
  return { root, home };
}

/** The active mission id of a temp project (after capture/ensureMission created one). */
export function missionOf(root) {
  const active = readActive(root);
  const mid = active?.activeMissionId;
  if (!mid) throw new Error(`[b46 lane2] no active mission in ${root}`);
  return mid;
}

/** The mission event log of a temp project (real store read, seq order). */
export const eventsOf = (root, mid) => readEvents(root, mid);
export const eventsOfKind = (root, mid, kinds) => readEventsOfKinds(root, mid, kinds);

/** Write the resumable-run stage config so plan-dispatch saves are admitted (any non-'off' stage). */
export const writeResumableStageConfig = (root) => writeJsonAt(root, '.ukit/storage/config.json', {
  continuity: { resumableRun: { stage: 'on' } },
});

/**
 * A minimal VALID resumable-run record (validateResumableRun shape) carrying the decomposition
 * decision plan-dispatch.mjs dispatches/completes over. tasks entries: {id, title, deps:[]}.
 */
export function decompositionRecord(taskId, tasks) {
  return {
    schemaVersion: RESUMABLE_RUN_SCHEMA_VERSION,
    taskId,
    taskBoundary: `b46-lane2-${taskId}`,
    route: { routeVersion: '1', mode: 'delegated', rigor: 'standard', contractVersion: '1' },
    budget: { policyVersion: '1', consumed: 0, remaining: 100000 },
    workflow: { workflowId: 'b46-lane2-wf', workflowVersion: '1', phase: 'implement', completedBlocks: [] },
    invariants: [], hypotheses: [], evidenceRefs: [], escalationHistory: [], unresolvedFailures: [],
    decisions: [{ type: 'decomposition', tasks, done: [], running: [], attempts: {} }],
    nextAction: null,
    sourceSnapshot: {},
  };
}

// ---------------------------------------------------------------- child-process drives

export function runNode(args, { cwd = ROOT, env = {}, timeout = 180000, input = '' } = {}) {
  const childEnv = { ...process.env, ...env };
  // Strip the enclosing runner's child context: a nested `node --test` that inherits
  // NODE_TEST_CONTEXT routes its TAP over the runner IPC instead of stdout — fixture drives
  // (and every other spawned node child) must run standalone.
  delete childEnv.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, args, {
    cwd, env: childEnv, encoding: 'utf8', timeout, maxBuffer: 256 * 1024 * 1024, input,
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// The REAL installed CLI: node <repo>/bin/ukit <args> with cwd = the consumer project, HOME = temp.
export function runUkit(args, { cwd, home, env = {}, timeout = 120000 } = {}) {
  const childEnv = { ...process.env, HOME: home, ...env };
  delete childEnv.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd, env: childEnv, encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024, input: '',
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// Two concurrent real CLI children with the same argv shape (for the atomic-first-dispatch dedupe).
export function runUkitConcurrent(argsList, { cwd, home, timeout = 120000 } = {}) {
  const childEnv = { ...process.env, HOME: home };
  delete childEnv.NODE_TEST_CONTEXT;
  return Promise.all(argsList.map((args) => new Promise((resolve) => {
    const p = spawn(process.execPath, [BIN, ...args], { cwd, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch { /* gone */ } }, timeout);
    p.on('close', (code) => { clearTimeout(t); resolve({ status: code, stdout: out, stderr: err }); });
    p.on('error', () => { clearTimeout(t); resolve({ status: -1, stdout: out, stderr: err }); });
  })));
}

// provenance: the worktree commit this drive really ran on (read-only git query).
let commitCache = null;
export function worktreeCommit() {
  if (!commitCache) {
    const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 15000 });
    commitCache = r.status === 0 ? String(r.stdout).trim() : 'b46-lane2-worktree-unknown-commit';
  }
  return commitCache;
}
