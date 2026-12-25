// Batch 41 lane 7 shared helper — measured comparisons (class=measure) for the two mixed-lane
// workstreams: V5-02 auto-Goal activation at first dispatch (13 rows) + V5-03 Auto Decision
// application (7 rows).
//
// Machinery follows tests/trace/b41/helpers-lane1.js (same batch conventions) and the b40 lane-6
// measured-comparison grammar. SELF-CONTAINED: imports nothing from any other lane's helper.
// Runner: these files run under the plain node test runner (node --test), so the tests import
// node:test / node:assert — NOT vitest (vitest's test API throws outside its own runner, verified
// by tests/trace/b41-probe/). Conventions:
//   - SENTENCES is keyed by the FULL item id ('V5-02:222' / 'V5-03:071') — this is a MIXED lane
//     over two workstreams, so every table (SENTENCES, TEXT_SHA16, ROWS) is keyed the same way;
//   - rowTitle(item, sentence, drive) byte-checks the sentence against SENTENCES[item] and throws
//     on drift; assertSentence(item, sentence) is the per-row byte-guard (string equality + sha16
//     vs the batch lane7-rows.json textSha16 table, embedded below and optionally cross-checked
//     against the live rows file when it is present on this machine);
//   - every row drives a REAL surface in its own process: memoized child drivers (one JSON line +
//     process.resourceUsage() on stdout) run the real mission goal runtime, the real decision
//     accept/registry/lease/runtimeDecide modules and the real comparator gates from
//     scripts/bench/speed-compare.mjs, then the tests assert every clause of the master sentence
//     on the measured/recorded output;
//   - resource usage is captured per measured side (a process-lifetime maxRSS cannot be split
//     between two sides of one process), so each compared side runs in its own child process;
//   - temp project roots are tracked and torn down; no test sleeps — lifecycle timing uses the
//     recorded event timestamps and performance.now() spans, never a real wait.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  baselineRecord, fairComparison, compareRuns, speedClaim, comparisonRecord,
  captureResource, resourceClaim, repeatedWorkRecord, repeatedWorkClaim,
  chooseApproach, variability, partitionByWorkload, crossCheckClock, capacityChanges,
  reproduce, reconcileInventories, resourceRecord, comparisonRow, validateWorkload, UNKNOWN,
} from '../../../scripts/bench/speed-compare.mjs';
import { evidenceOut } from '../evidenceOut.mjs';

export {
  baselineRecord, fairComparison, compareRuns, speedClaim, comparisonRecord,
  captureResource, resourceClaim, repeatedWorkRecord, repeatedWorkClaim,
  chooseApproach, variability, partitionByWorkload, crossCheckClock, capacityChanges,
  reproduce, reconcileInventories, resourceRecord, comparisonRow, validateWorkload, UNKNOWN,
};

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const WS_GOAL = 'V5-02';
export const WS_DECISION = 'V5-03';

// The real driven surfaces (absolute paths built repo-relative; passed to children via env).
export const SURFACES = {
  goal: path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'mission', 'goal.mjs'),
  store: path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'mission', 'store.mjs'),
  journal: path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'mission', 'journal.mjs'),
  plan: path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'mission', 'plan.mjs'),
  cliMission: path.join(ROOT, 'src', 'cli', 'commands', 'mission.js'),
  accept: path.join(ROOT, 'src', 'decision', 'accept.js'),
  registry: path.join(ROOT, 'src', 'decision', 'registry.js'),
  runtimeDecide: path.join(ROOT, 'src', 'decision', 'runtimeDecide.js'),
  lease: path.join(ROOT, 'src', 'decision', 'lease.js'),
  speedCompare: path.join(ROOT, 'scripts', 'bench', 'speed-compare.mjs'),
};

// ---------------------------------------------------------------------------
// Master sentences — byte-exact from the batch 41 pool plan lane 7 table, keyed FULL item id.
// ---------------------------------------------------------------------------
export const SENTENCES = {
  'V5-02:222': 'Compare the current and candidate paths using equivalent actual obligations and workload.',
  'V5-02:225': 'Preserve supported manual owner Goal and advisor routes within their actual contracts.',
  'V5-02:227': 'Record only claimed host and mode coverage at the level actually observed.',
  'V5-02:228': 'Confirm what could invalidate comparable delivery time with authentic lifecycle evidence after a candidate, requirement, or environment change.',
  'V5-02:229': 'Treat mismatched source identity or candidate scope at end-to-end production dispatch and recovery trace as a condition to reconcile before using the result.',
  'V5-02:230': 'Specify how end-to-end production dispatch and recovery trace hands off a verified result or precise outstanding prerequisite to the next real caller.',
  'V5-02:231': 'Follow end-to-end production dispatch and recovery trace from the package or installed entry point to the caller that actually owns the operation.',
  'V5-02:232': 'Use the repository’s real schema and entry points for installed verification and efficiency where their semantics are sufficient.',
  'V5-02:233': 'Inspect how end-to-end production dispatch and recovery trace behaves if input or capability changes between decision and execution.',
  'V5-02:234': 'Reassess the chosen change for installed verification and efficiency if it expands affected callers, supported behavior, or owner authority.',
  'V5-02:235': 'Scope installed verification and efficiency to the smallest actual code or configuration change that fulfills its acceptance contract.',
  'V5-02:236': 'Identify the canonical evidence producer for installed verification and efficiency and keep diagnostic observations linked to that producer.',
  'V5-02:237': 'Keep enough exact evidence for another authorized session to continue installed verification and efficiency from current state.',
  'V5-03:071': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps authority precedence.',
  'V5-03:094': 'Use a credible measured comparison when selecting a new primitive for scoped decision request and actual available options.',
  'V5-03:132': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps intake and Playbook.',
  'V5-03:155': 'Use a credible measured comparison when selecting a new primitive for ready queue and configured worker routing.',
  'V5-03:193': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps prompt and permission behavior.',
  'V5-03:216': 'Use a credible measured comparison when selecting a new primitive for stale decision validation and existing recovery paths.',
  'V5-03:431': 'Use a discriminating condition that would fail if scope and integrated measurement were only partially implemented.',
};

// textSha16 from the batch 41 lane7-rows.json (embedded so the byte-guard is self-contained).
export const TEXT_SHA16 = {
  'V5-02:222': '51327b1c01e95b70',
  'V5-02:225': 'ce0dd957deaf94c5',
  'V5-02:227': 'e68a5bacc1436493',
  'V5-02:228': 'ad47104acd6454ad',
  'V5-02:229': 'a3305558d76dc126',
  'V5-02:230': 'bdfa569e4457cb7a',
  'V5-02:231': '5eab59ce99f15c53',
  'V5-02:232': '0dbde77284603a2b',
  'V5-02:233': '054b7de075db7e32',
  'V5-02:234': '85695965fcb6f85b',
  'V5-02:235': '5606ed93cfccb552',
  'V5-02:236': '6be5439de0ada5dd',
  'V5-02:237': '0ab02cdfbd8e5b86',
  'V5-03:071': 'e1593162719ce7e5',
  'V5-03:094': 'be510411bc2c4cb1',
  'V5-03:132': 'f8825f626e933163',
  'V5-03:155': '5dcf934d08ce39c0',
  'V5-03:193': '94704c07eab2b91c',
  'V5-03:216': '961e2d5a5ebb4ada',
  'V5-03:431': '8d83214ba57ad658',
};

export const ROWS = Object.keys(SENTENCES);
if (ROWS.length !== 20) throw new Error(`[b41 lane7] SENTENCES must hold exactly 20 entries (got ${ROWS.length})`);
if (Object.keys(TEXT_SHA16).length !== 20) throw new Error('[b41 lane7] TEXT_SHA16 must hold exactly 20 entries');
for (const id of ROWS) if (!TEXT_SHA16[id]) throw new Error(`[b41 lane7] no TEXT_SHA16 entry for '${id}'`);

// The lane's sha16: first 16 hex of sha256 over the whitespace-normalized sentence (the batch
// rows table was built with this normalization — verified byte-exact for all 20 rows).
export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');

// Byte-guard at module load: the helper's own sentences must match the lane-rows sha16 table.
for (const [id, sha] of Object.entries(TEXT_SHA16)) {
  if (sha16(SENTENCES[id]) !== sha) {
    throw new Error(`[b41 lane7] SENTENCES['${id}'] sha16 ${sha16(SENTENCES[id])} != lane7-rows textSha16 ${sha}`);
  }
}

// Optional live cross-check against the batch rows file when it exists on this machine
// (read-only; the batch artifacts live outside the repo). Never throws when absent.
const ROWS_FILE = fileURLToPath(new URL('../rows/b41/lane7-rows.json', import.meta.url));
let liveRowsChecked = false;
export function checkLiveRowsFile() {
  if (liveRowsChecked) return { checked: liveRowsChecked, file: ROWS_FILE };
  if (fs.existsSync(ROWS_FILE)) {
    const rows = JSON.parse(fs.readFileSync(ROWS_FILE, 'utf8'));
    if (!Array.isArray(rows) || rows.length !== 20) throw new Error(`[b41 lane7] live rows file has ${rows.length} rows, expected 20`);
    for (const r of rows) {
      if (r.textSha !== TEXT_SHA16[r.item]) {
        throw new Error(`[b41 lane7] live rows file ${r.item} textSha ${r.textSha} != embedded ${TEXT_SHA16[r.item]}`);
      }
      if (sha16(SENTENCES[r.item]) !== r.textSha) {
        throw new Error(`[b41 lane7] live rows file ${r.item}: sha16(sentence) != textSha`);
      }
    }
    liveRowsChecked = true;
  }
  return { checked: liveRowsChecked, file: ROWS_FILE };
}

/**
 * Byte-guard required by (a) of every row: the passed sentence must equal SENTENCES[item]
 * exactly, and sha16(SENTENCES[item]) must equal the lane-rows textSha16. Throws (never warns).
 */
export function assertSentence(item, sentence) {
  if (SENTENCES[item] === undefined) throw new Error(`[b41 lane7] no SENTENCES entry for '${item}' (table has ${Object.keys(SENTENCES).length} entries)`);
  if (sentence !== SENTENCES[item]) {
    throw new Error(`[b41 lane7] sentence drift for '${item}': passed ${JSON.stringify(sentence)} != SENTENCES ${JSON.stringify(SENTENCES[item])}`);
  }
  if (sha16(SENTENCES[item]) !== TEXT_SHA16[item]) {
    throw new Error(`[b41 lane7] sha16(SENTENCES['${item}']) ${sha16(SENTENCES[item])} != lane7-rows textSha16 ${TEXT_SHA16[item]}`);
  }
  checkLiveRowsFile();
  return SENTENCES[item];
}

// it() title for one row: `[V5-02:222] <exact master sentence> — <drive description>`.
export const rowTitle = (item, sentence, drive) => `[${item}] ${assertSentence(item, sentence)} — ${drive}`;

// ---------------------------------------------------------------- provenance (real, memoized)

let commitCache = null;
export function worktreeCommit() {
  if (!commitCache) {
    const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 15000 });
    commitCache = r.status === 0 ? String(r.stdout).trim() : 'b41-lane7-worktree-unknown-commit';
  }
  return commitCache;
}

let hostCache = null;
/** Host record (stable within one test-file process so compared records share it). */
export function HOST() {
  if (!hostCache) hostCache = { platform: os.platform(), arch: os.arch(), cpus: os.cpus().length, node: process.version };
  return hostCache;
}

/** Config record; extras differentiate only what the row actually varies. */
export function CONFIG(extra = null) {
  const base = { lane: 'b41-lane7', runner: 'node-test', engine: 'node' };
  return extra ? { ...base, ...extra } : base;
}

let fingerprintCache = null;
/** sha256 fingerprint of the exact driven surface files (provenance.candidate for the gates). */
export function drivenFingerprint() {
  if (!fingerprintCache) {
    const h = createHash('sha256');
    for (const [name, p] of Object.entries(SURFACES)) {
      h.update(`${name}:${path.relative(ROOT, p)}:`);
      h.update(fs.readFileSync(p));
      h.update('\n');
    }
    fingerprintCache = h.digest('hex');
  }
  return fingerprintCache;
}

/** A provenance record for baselineRecord(): real commit + real sha256 candidate fingerprint. */
export function PROVENANCE() {
  return { commit: worktreeCommit(), candidate: drivenFingerprint() };
}

// ---------------------------------------------------------------- workload records (equivalent per comparison)

export const WL_GOAL_COLD = {
  command: 'dispatchStart (auto-Goal activation at the first agent dispatch) over the real mission goal runtime in a fresh temp project',
  testScope: 'template_project/.claude/ukit/runtime/mission/goal.mjs dispatchStart/goalStatus/recordGoalWork/jobStart',
  inputFixture: 'fresh temp project root + temp HOME; ensureMission(s1); one recorded owner work-order prompt; fixed toolUseId/description/background sequence',
  outputObligations: [
    'the first dispatch returns ok with activated=true and binds the goal to the owner prompt id',
    'a second dispatch joins the same goal without a second activation',
    'goalStatus exposes the goal, its dispatches and open jobs from the canonical event log',
  ],
};

export const WL_GOAL_RECOVERY = {
  command: 'end-to-end dispatch lifecycle through the real mission goal runtime: background dispatch, verified-result end, precise refusals (heavy-cap, route-blocked, file-conflict), foreign-session refusal, async ack, owner STOP + stop/resume',
  testScope: 'template_project/.claude/ukit/runtime/mission/goal.mjs + store.mjs + journal.mjs + src/cli/commands/mission.js status',
  inputFixture: 'fresh temp project root + temp HOME; one mission; fixed toolUseId sequence and one owner STOP prompt',
  outputObligations: [
    'every dispatch decision is recorded on the canonical events log with its end reason',
    'foreign and unknown dispatch ends are refused with the owner session named',
    'owner STOP fences new starts until an explicit owner resume',
  ],
};

export const WL_DECISION = {
  command: 're-serve the accepted route.intent-kind.v1 decision K times: fresh decideAcceptance + scripted gateway transport per iteration vs lease-held accepted bundle re-served under a decision lease',
  testScope: 'src/decision/accept.js decideAcceptance + src/decision/lease.js (template_project/.claude/ukit/runtime/decision-lease.mjs)',
  inputFixture: 'scripted client transport (no network); owner shortlist candidates [mutation, delivery, review]; calibrated 0.9-confidence answer; fixed K',
  outputObligations: [
    'every re-serve records a typed accept receipt with the real threshold and eligibility source',
    'the lease path performs zero gateway calls while the lease holds',
    'authority precedence (guard, owner preference, calibration) is identical on both paths',
  ],
};

export const WL_DECIDER = {
  command: 'decide runtime.stall_action.v1 K times through createRuntimeDecider: shipped composed registry vs isolated registry built over the shipped RUNTIME_DECISIONS catalog',
  testScope: 'src/decision/runtimeDecide.js createRuntimeDecider + src/decision/registry.js createDecisionRegistry',
  inputFixture: 'scripted client transport (no network); one registered key; fixed state packet fields; fixed K',
  outputObligations: [
    'every decide returns a model answer only for a registered key with a valid candidate value',
    'the state packet stays the minimal scoped request shape',
    'fallbacks stay conservative typed codes, never a thrown error',
  ],
};

export const WL_NODE = {
  command: 'decide runtime.node_classify.v1 K times for the routed worker: node-declared candidate list (ready queue) vs catalog-declared candidate list',
  testScope: 'src/decision/runtimeDecide.js buildQuestion (node question block override) + src/decision/registry.js',
  inputFixture: 'scripted client transport (no network); one registered key; fixed node/plan ids; fixed K',
  outputObligations: [
    'the asked question carries exactly the bounded candidate list of the selected source',
    'the model answer is data only and is routed back as an outcome',
    'escalation stays the deterministic recovery path for every failure mode',
  ],
};

export const WL_STALE = {
  command: 'stale decision validation K times: cache-epoch close (new epoch + preflight) vs lease invalidation (lease voided, re-decide)',
  testScope: 'src/decision/lease.js createCacheEpoch/applyEpochChange + createLease/invalidateLease',
  inputFixture: 'pure decision-lease records; one cache-sensitive field per change; fixed K',
  outputObligations: [
    'a cache-sensitive change without preservation proof closes the epoch and requires preflight',
    'an invalidated lease can never be consumed again',
    'the invalidation code trail names why the stale decision died',
  ],
};

export const WL_THRESHOLD = {
  command: 'apply the accepted route.intent-kind.v1 decision K times at confidenceThreshold 0.8 vs 0.95 (configuration impact on auto-apply)',
  testScope: 'src/decision/accept.js decideAcceptance + resolveAcceptPolicy configuration',
  inputFixture: 'scripted client transport (no network); calibrated 0.9-confidence answer; owner shortlist candidates; fixed K',
  outputObligations: [
    'the applied receipt names the real configured threshold',
    'a refusal records its precise typed reason, never a silent apply',
    'authority precedence is unchanged by the threshold configuration',
  ],
};

const sameWorkload = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------------------------------------------------------------- temp roots / homes

const tracked = [];
export function trackDir(d) { tracked.push(d); return d; }
export function mkTmp(tag) { return trackDir(fs.mkdtempSync(path.join(os.tmpdir(), tag))); }
export function teardownLane7Drives() {
  while (tracked.length) {
    try { fs.rmSync(tracked.pop(), { recursive: true, force: true }); } catch { /* already gone */ }
  }
}

// ---------------------------------------------------------------- recorded artifacts

export const ARTIFACT_DIR = path.join(ROOT, 'tests', 'trace', 'b41', 'artifacts');

/** Write one drive's recorded artifact (real content produced by this run's children). */
export function writeArtifact(name, obj) {
  const p = evidenceOut(path.join(ARTIFACT_DIR, name));
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  fs.writeFileSync(p, `${JSON.stringify(obj, null, 2)}\n`);
  return p;
}

// ---------------------------------------------------------------- child-process driver plumbing

/**
 * Run one child driver: `node -e <source>` with the given env. The child prints exactly one JSON
 * line ending with its process.resourceUsage(); the parent parses the LAST stdout line as JSON
 * and refuses anything without resourceUsage (proves the child really ran its own process).
 */
export function runDriver(source, env = {}, { timeout = 120000 } = {}) {
  const r = spawnSync('node', ['-e', source], {
    cwd: ROOT,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout,
    maxBuffer: 64 * 1024 * 1024,
  });
  const lines = String(r.stdout || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const last = lines[lines.length - 1];
  if (r.status !== 0 || !last) {
    throw new Error(`[b41 lane7] child driver failed (exit ${r.status}): ${(r.stderr || r.stdout || '(no output)').slice(-800)}`);
  }
  let out;
  try { out = JSON.parse(last); } catch (e) {
    throw new Error(`[b41 lane7] child driver printed no JSON line: ${String(e.message).slice(0, 200)}`);
  }
  if (!out || !out.resourceUsage || !Number.isFinite(out.resourceUsage.maxRSS)) {
    throw new Error(`[b41 lane7] child driver output missing process.resourceUsage(): ${JSON.stringify(out).slice(0, 300)}`);
  }
  if (out.roots) for (const d of Object.values(out.roots)) trackDir(d);
  return out;
}

// ---------------------------------------------------------------------------
// Child driver 1 — auto-Goal activation (drive A). One mission; cold first-dispatch activation
// (measured), join dispatch (measured), advisor route (attaches, never activates), bash job
// (attaches), dispatch ends, manual close, warm re-activation on the same mission (measured).
// Variants by env: B41_ENGINE (host coverage) and B41_NATIVE=1 (verified native goal probe).
// ---------------------------------------------------------------------------
export const GOAL_ACT_DRIVER_SRC = `(async () => {
  'use strict';
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { pathToFileURL } = require('node:url');
  const j = (o) => process.stdout.write(JSON.stringify(o) + String.fromCharCode(10));
  try {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b41-home-'));
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b41-goal-'));
    process.env.HOME = home; process.env.TEMP = home;
    const goal = await import(pathToFileURL(process.env.B41_GOAL_URL).href);
    const store = await import(pathToFileURL(process.env.B41_STORE_URL).href);
    const journal = await import(pathToFileURL(process.env.B41_JOURNAL_URL).href);
    const engine = process.env.B41_ENGINE || 'claude';
    const sample = process.env.B41_SAMPLE || 's0';
    const probeNative = process.env.B41_NATIVE === '1';
    const nativeProbe = { available: true, verified: true, operation: 'b41-native-goal-probe', state: { status: 'active' } };
    const { missionId } = store.ensureMission({ projectRoot: root, sessionKey: 's1' });
    const owner = await journal.recordPrompt({ projectRoot: root, missionId, sessionKey: 's1', text: 'Work order: measure auto-Goal activation at first dispatch (b41 lane7 sample ' + sample + ')', origin: 'user', engine });
    const wallStartMs = Date.now();
    const t0 = performance.now();
    const first = await goal.dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', engine, toolUseId: 'op-first', description: 'lane7 measured first dispatch', background: true, nativeGoal: probeNative ? nativeProbe : null });
    const activatedMs = performance.now() - t0;
    const t1 = performance.now();
    const second = await goal.dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', engine, toolUseId: 'op-second', description: 'lane7 measured join dispatch', background: false, nativeGoal: probeNative ? nativeProbe : null });
    const joinMs = performance.now() - t1;
    const advisor = await goal.recordGoalWork({ projectRoot: root, sessionKey: 's1', work: { kind: 'advisor', stage: 'advise', outcome: 'recorded', ref: 'op:b41-goalwork-' + sample } });
    const job = await goal.jobStart({ projectRoot: root, missionId, sessionKey: 's1', engine, taskId: 'bash-b41-' + sample, command: 'echo lane7-goal-job' });
    const during = goal.goalStatus(root, missionId, 's1');
    const endSecond = await goal.dispatchEnd({ projectRoot: root, missionId, toolUseId: 'op-second', status: 'completed', sessionKey: 's1', resultText: 'verified result handed to the next caller' });
    const endFirst = await goal.dispatchEnd({ projectRoot: root, missionId, toolUseId: 'op-first', status: 'completed', sessionKey: 's1', force: true, resultText: 'first dispatch completed' });
    const jobEnd = await goal.jobEnd({ projectRoot: root, missionId, sessionKey: 's1', taskId: 'bash-b41-' + sample, status: 'completed' });
    const after = goal.goalStatus(root, missionId, 's1');
    const closed = await goal.closeGoal({ projectRoot: root, missionId, sessionKey: 's1', reason: 'lane7 lifecycle close' });
    const t2 = performance.now();
    const warm = await goal.dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', engine, toolUseId: 'op-warm', description: 'lane7 measured warm re-activation', background: false, nativeGoal: probeNative ? nativeProbe : null });
    const warmActivatedMs = performance.now() - t2;
    const warmAfter = goal.goalStatus(root, missionId, 's1');
    const events = store.readEvents(root, missionId);
    const kindCount = (k) => events.filter((e) => e.kind === k).length;
    const activate = events.find((e) => e.kind === 'goal.activate');
    const support = goal.goalSupport(engine, probeNative ? nativeProbe : null);
    const supportNoProbe = goal.goalSupport(engine, null);
    j({ sample, engine, missionId,
      ownerPrompt: { promptId: owner.prompt.promptId, origin: owner.prompt.origin, ownerStop: owner.prompt.ownerStop },
      first: { ok: first.ok, goalId: first.goalId, promptId: first.promptId, activated: first.activated, jobStarted: first.jobStarted === undefined ? null : first.jobStarted, jobReason: first.jobReason || null },
      activatedMs, joinMs, wallStartMs, activateEventTs: activate ? activate.ts : null,
      second: { ok: second.ok, goalId: second.goalId, activated: second.activated },
      advisor: { ok: advisor.ok, goalId: advisor.goalId || null, skipped: advisor.skipped || null },
      job: { ok: job.ok, skipped: job.skipped || null, goalId: job.goalId || null },
      jobEnded: { ok: jobEnd.ok },
      during: { goalId: during && during.goalId, promptId: during && during.promptId, support: during && during.support, dispatches: during ? during.dispatches.length : 0, openJobs: during ? during.openJobs.length : 0, render: goal.renderGoal(during) },
      endSecond, endFirst,
      after: { dispatches: after ? after.dispatches.length : 0, openJobs: after ? after.openJobs.length : 0, workTotal: after ? after.workTotal : 0 },
      closed,
      warm: { ok: warm.ok, goalId: warm.goalId, activated: warm.activated }, warmActivatedMs,
      warmAfter: { goalId: warmAfter && warmAfter.goalId, dispatches: warmAfter ? warmAfter.dispatches.length : 0 },
      counts: { prompt: kindCount('prompt'), goalActivate: kindCount('goal.activate'), dispatch: kindCount('dispatch'), dispatchEnd: kindCount('dispatch.end'), goalClose: kindCount('goal.close'), goalWork: kindCount('goal.work'), goalJob: kindCount('goal.job') },
      distinctGoalIds: [...new Set(events.filter((e) => e.kind === 'goal.activate').map((e) => e.data.goalId))].sort(),
      activateEvent: { goalId: activate && activate.data.goalId, promptId: activate && activate.data.promptId, support: activate && activate.data.support, sessionKey: activate && activate.sessionKey, kind: activate && activate.kind },
      support, supportNoProbe,
      surface: 'template_project/.claude/ukit/runtime/mission/goal.mjs',
      resourceUsage: process.resourceUsage(),
      roots: { root, home },
    });
  } catch (e) { j({ ok: false, error: String((e && e.stack) || e) }); process.exit(1); }
})();`;

// ---------------------------------------------------------------------------
// Child driver 2 — end-to-end dispatch + recovery trace (drive B). One mission driving the full
// lifecycle: background dispatch, verified-result handoff, precise outstanding prerequisites
// (heavy-cap / route-blocked / file-conflict), foreign-session refusal, async capability ack,
// owner STOP authority (stop / fenced / resume), canonical producer checks and the real CLI
// entry point.
// ---------------------------------------------------------------------------
export const GOAL_RECOVERY_DRIVER_SRC = `(async () => {
  'use strict';
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { pathToFileURL } = require('node:url');
  const j = (o) => process.stdout.write(JSON.stringify(o) + String.fromCharCode(10));
  try {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b41-home-'));
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b41-rec-'));
    process.env.HOME = home; process.env.TEMP = home;
    const goal = await import(pathToFileURL(process.env.B41_GOAL_URL).href);
    const store = await import(pathToFileURL(process.env.B41_STORE_URL).href);
    const journal = await import(pathToFileURL(process.env.B41_JOURNAL_URL).href);
    const cli = await import(pathToFileURL(process.env.B41_CLI_URL).href);
    const { missionId } = store.ensureMission({ projectRoot: root, sessionKey: 's1' });
    const owner = await journal.recordPrompt({ projectRoot: root, missionId, sessionKey: 's1', text: 'Work order: end-to-end dispatch and recovery trace (b41 lane7)', origin: 'user', engine: 'claude' });
    const r = {};
    r.ownerPrompt = { promptId: owner.prompt.promptId, origin: owner.prompt.origin, ownerStop: owner.prompt.ownerStop };
    // background dispatch: the first dispatch activates the goal and opens a job
    const bg = await goal.dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', engine: 'claude', toolUseId: 'bg-1', description: 'background verification shell', background: true });
    const duringBg = goal.goalStatus(root, missionId, 's1');
    r.bg = { ok: bg.ok, goalId: bg.goalId, activated: bg.activated, jobStarted: bg.jobStarted === undefined ? null : bg.jobStarted };
    r.duringBg = { openJobs: duringBg ? duringBg.openJobs.map((x) => x.toolUseId || x.taskId || null) : [], dispatches: duringBg ? duringBg.dispatches.length : 0 };
    // verified result handed to the next real caller: the end record is the handoff artifact
    const endBg = await goal.dispatchEnd({ projectRoot: root, missionId, toolUseId: 'bg-1', status: 'completed', sessionKey: 's1', force: true, resultText: 'verified: lane7 recovery trace handoff' });
    const afterEnd = goal.goalStatus(root, missionId, 's1');
    r.endBg = { ok: endBg.ok, duplicate: Boolean(endBg.duplicate) };
    r.afterEnd = { openJobs: afterEnd ? afterEnd.openJobs.length : 0, bgStatus: afterEnd ? (afterEnd.dispatches.find((x) => x.toolUseId === 'bg-1') || {}).status : null };
    // precise outstanding prerequisite 1: heavy budget exhausted
    const tRecovery = performance.now();
    const heavy = await goal.dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', engine: 'claude', toolUseId: 'heavy-1', description: 'full test suite', heavy: 'full-suite', heavyCap: 0 });
    r.heavy = { ok: heavy.ok, goalId: heavy.goalId, heavyDenied: heavy.heavyDenied === true, heavyRunning: heavy.heavyRunning, heavyCap: heavy.heavyCap, jobStarted: heavy.jobStarted, jobReason: heavy.jobReason };
    // precise outstanding prerequisite 2: no eligible worker route
    const route = await goal.dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', engine: 'claude', toolUseId: 'route-1', description: 'routed dispatch', routeBlocked: { preferred: 'lite', reason: 'no eligible worker route' } });
    r.route = { ok: route.ok, routeBlocked: route.routeBlocked === true, preferred: route.routeBlocked ? route.routeBlocked.preferred : null, jobStarted: route.jobStarted, jobReason: route.jobReason };
    // mismatched source identity: a foreign session must never end another session's dispatch
    const foreign = await goal.dispatchEnd({ projectRoot: root, missionId, toolUseId: 'bg-1', status: 'completed', sessionKey: 's2' });
    r.foreign = foreign;
    const unknown = await goal.dispatchEnd({ projectRoot: root, missionId, toolUseId: 'nope-1', status: 'completed', sessionKey: 's1' });
    r.unknown = unknown;
    // capability change between decision and execution: the host acks an async launch
    const cap = await goal.dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', engine: 'claude', toolUseId: 'cap-1', description: 'sync-launched dispatch' });
    const asyncAck = await goal.dispatchAsync({ projectRoot: root, missionId, toolUseId: 'cap-1', sessionKey: 's1' });
    const asyncAgain = await goal.dispatchAsync({ projectRoot: root, missionId, toolUseId: 'cap-1', sessionKey: 's1' });
    const asyncAfterEnd = goal.goalStatus(root, missionId, 's1');
    const endCap = await goal.dispatchEnd({ projectRoot: root, missionId, toolUseId: 'cap-1', status: 'killed', sessionKey: 's1', force: true });
    const asyncSkippedAfterEnd = await goal.dispatchAsync({ projectRoot: root, missionId, toolUseId: 'cap-1', sessionKey: 's1' });
    r.async = { start: { ok: cap.ok, goalId: cap.goalId }, ack: asyncAck, again: asyncAgain, afterEnd: asyncSkippedAfterEnd, end: { ok: endCap.ok }, bgFlagAfterAck: asyncAfterEnd ? (asyncAfterEnd.dispatches.find((x) => x.toolUseId === 'cap-1') || {}).background : null };
    // candidate-scope change: a second caller claims the same file while the first owns it
    const f1 = await goal.dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', engine: 'claude', toolUseId: 'file-a', description: 'owns src/a.js', background: true, files: ['src/a.js'] });
    const f2 = await goal.dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', engine: 'claude', toolUseId: 'file-b', description: 'overlaps src/a.js', files: ['src/a.js'] });
    r.files = { first: { ok: f1.ok, goalId: f1.goalId }, second: { ok: f2.ok, fileConflict: f2.fileConflict === true, owner: f2.owner, file: f2.file, jobStarted: f2.jobStarted, jobReason: f2.jobReason } };
    // owner authority: a standing STOP refuses every new start
    const stopPrompt = await journal.recordPrompt({ projectRoot: root, missionId, sessionKey: 's1', text: 'STOP - reassess the chosen change before continuing', origin: 'user', ownerStop: true, engine: 'claude' });
    const afterStop = await goal.dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', engine: 'claude', toolUseId: 'after-stop', description: 'refused by standing STOP' });
    const stop = await goal.stopGoal({ projectRoot: root, missionId, sessionKey: 's1', checkpoint: { reason: 'owner pause', by: 'owner' } });
    const whileStopped = await goal.dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', engine: 'claude', toolUseId: 'while-stopped', description: 'refused while stopped' });
    const resume = await goal.resumeGoal({ projectRoot: root, missionId, sessionKey: 's1' });
    const lift = await journal.recordPrompt({ projectRoot: root, missionId, sessionKey: 's1', text: 'Continue: lift the stop and resume the goal', origin: 'user', engine: 'claude' });
    const advWork = await goal.recordGoalWork({ projectRoot: root, sessionKey: 's1', work: { kind: 'advisor', stage: 'advise', outcome: 'recorded', ref: 'op:b41-recovery-advisor' } });
    const afterResume = await goal.dispatchStart({ projectRoot: root, missionId, sessionKey: 's1', engine: 'claude', toolUseId: 'after-resume', description: 'after owner resume' });
    r.owner = {
      stopPrompt: { promptId: stopPrompt.prompt.promptId, ownerStop: stopPrompt.prompt.ownerStop },
      afterStop: { ok: afterStop.ok, ownerStop: afterStop.ownerStop === true, jobStarted: afterStop.jobStarted, jobReason: afterStop.jobReason },
      stop: { ok: stop.ok, goalId: stop.goalId, running: stop.running },
      whileStopped: { ok: whileStopped.ok, ownerStop: whileStopped.ownerStop === true, jobReason: whileStopped.jobReason },
      resume: { ok: resume.ok, resumed: resume.resumed },
      lift: { promptId: lift.prompt.promptId },
      advisorWork: { ok: advWork.ok, goalId: advWork.goalId || null, skipped: advWork.skipped || null },
      afterResume: { ok: afterResume.ok, goalId: afterResume.goalId, activated: afterResume.activated },
    };
    // canonical evidence while the goal is still open (the manual close comes last)
    const recoveryMs = performance.now() - tRecovery;
    const final = goal.goalStatus(root, missionId, 's1');
    const foldFile = path.join(store.missionDir(root, missionId), 'goal-fold.json');
    const foldRaw = JSON.parse(fs.readFileSync(foldFile, 'utf8'));
    // canonical producer: the cached fold equals the full fold over the canonical events log
    const goalKindList = ['goal.activate', 'goal.close', 'goal.stop', 'goal.resume', 'dispatch', 'dispatch.end', 'dispatch.async', 'goal.job', 'goal.job.end', 'goal.work'];
    const full = goal._foldFullForTest(store.readEventsOfKinds(root, missionId, goalKindList), 's1');
    // goalStatus flattens the fold view (goalId/promptId/support top-level); normalize both readers
    const normView = (v) => JSON.stringify({
      goalId: (v.goalId !== undefined ? v.goalId : (v.goal ? v.goal.goalId : null)) || null,
      promptId: (v.promptId !== undefined ? v.promptId : (v.goal ? v.goal.promptId : null)) || null,
      support: v.support !== undefined ? v.support : (v.goal ? v.goal.support : null),
      dispatches: v.dispatches, jobs: v.jobs, work: v.work, workTotal: v.workTotal,
    });
    const fullJson = normView(full);
    const finalJson = normView(final);
    const missionDirFiles = fs.readdirSync(store.missionDir(root, missionId));
    fs.rmSync(foldFile, { force: true });
    const rebuilt = goal.goalStatus(root, missionId, 's1');
    const foldRebuilt = fs.existsSync(foldFile);
    // real schema checks over the canonical files
    const events = store.readEvents(root, missionId);
    const activateEv = events.find((e) => e.kind === 'goal.activate');
    const endEvents = events.filter((e) => e.kind === 'dispatch.end');
    const endReasons = endEvents.map((e) => e.data.reason || null);
    const journalRecords = fs.readFileSync(path.join(store.missionDir(root, missionId), 'journal.jsonl'), 'utf8')
      .split(String.fromCharCode(10)).filter(Boolean).map((l) => JSON.parse(l));
    // real CLI entry point: the mission status subcommand renders the goal line for the next caller
    const lines = [];
    await cli.runMission({ projectRoot: root, argv: ['status'], sessionKey: 's1', log: (l) => lines.push(String(l)) });
    const cliOut = lines.join(String.fromCharCode(10));
    // another authorized session continues from current state: exact evidence via predecessor view
    const preds = goal.predecessorGoals(root, missionId, { exclude: 's2' });
    const eventsFileExists = fs.existsSync(path.join(store.missionDir(root, missionId), 'events.jsonl'));
    // the manual owner close is the LAST lifecycle step, so every view above saw the open goal
    const closed = await goal.closeGoal({ projectRoot: root, missionId, sessionKey: 's1', reason: 'lane7 recovery trace complete' });
    const postClose = goal.goalStatus(root, missionId, 's1');
    j({ missionId,
      recoveryMs,
      ownerPrompt: r.ownerPrompt,
      bg: r.bg, duringBg: r.duringBg, endBg: r.endBg, afterEnd: r.afterEnd,
      heavy: r.heavy, route: r.route, foreign: r.foreign, unknown: r.unknown, async: r.async, files: r.files, owner: r.owner,
      closed, postCloseIsNull: postClose === null, finalStatus: final ? { goalId: final.goalId, dispatches: final.dispatches.length, openJobs: final.openJobs.length, workTotal: final.workTotal } : null,
      schema: {
        foldVersion: foldRaw.v, foldSeq: foldRaw.seq, foldAnchorId: foldRaw.anchorId, foldSessions: Object.keys(foldRaw.sessions || {}),
        activateEvent: activateEv ? { seq: activateEv.seq, id: typeof activateEv.id === 'string' && activateEv.id.length > 0, kind: activateEv.kind, hasTs: Number.isFinite(activateEv.ts), sessionKey: activateEv.sessionKey, dedupeKey: activateEv.dedupeKey, goalId: activateEv.data.goalId, promptId: activateEv.data.promptId } : null,
        endReasons,
        missionDirFiles, eventsFileExists,
        journalRecordCount: journalRecords.length,
        journalFirst: journalRecords[0] ? { v: journalRecords[0].v, promptId: journalRecords[0].promptId, origin: journalRecords[0].origin, ownerStop: journalRecords[0].ownerStop, hasTextSha256: typeof journalRecords[0].textSha256 === 'string' && journalRecords[0].textSha256.length === 64 } : null,
      },
      canonical: { foldEqualsFullLog: fullJson === finalJson, rebuiltAfterCacheDelete: rebuilt ? rebuilt.goalId : null, rebuiltDispatches: rebuilt ? rebuilt.dispatches.length : -1, foldRebuilt, foldFileDeleted: !fs.existsSync(foldFile) },
      cli: { lineCount: lines.length, hasGoalLine: /goal G-[0-9a-f]+/.test(cliOut), hasFromPrompt: /\\(from P-/.test(cliOut), hasDispatchCount: /dispatch\\(es\\)/.test(cliOut), sample: lines.find((l) => /goal G-/.test(l)) || null },
      predecessors: preds.map((p) => ({ sessionKey: p.sessionKey, goal: { goalId: p.goal.goalId, promptId: p.goal.promptId, support: p.goal.support, dispatches: p.goal.dispatches.length, openJobs: p.goal.openJobs.length, workTotal: p.goal.workTotal, render: goal.renderGoal(p.goal) } })),
      eventCount: events.length,
      resourceUsage: process.resourceUsage(),
      roots: { root, home },
    });
  } catch (e) { j({ ok: false, error: String((e && e.stack) || e) }); process.exit(1); }
})();`;

// ---------------------------------------------------------------------------
// Child driver 3 — one measured decision side (drive C). B41_SIDE selects the side; the child
// runs 2 samples of K real iterations over the REAL decision modules, counts the work at the
// real boundaries, records the last typed receipt / captured question, and prints its own
// process.resourceUsage() so the resource gate can compare sides measured in separate processes.
// ---------------------------------------------------------------------------
export const DECISION_SIDE_DRIVER_SRC = `(async () => {
  'use strict';
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { pathToFileURL } = require('node:url');
  const j = (o) => process.stdout.write(JSON.stringify(o) + String.fromCharCode(10));
  try {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b41-home-'));
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b41-dec-'));
    process.env.HOME = home; process.env.TEMP = home;
    const acc = await import(pathToFileURL(process.env.B41_ACCEPT_URL).href);
    const regmod = await import(pathToFileURL(process.env.B41_REGISTRY_URL).href);
    const rtmod = await import(pathToFileURL(process.env.B41_RUNTIME_URL).href);
    const lease = await import(pathToFileURL(process.env.B41_LEASE_URL).href);
    const side = process.env.B41_SIDE || '';
    const K = Number(process.env.B41_K || 200);
    const SAMPLES = 2;
    const zeroCounts = () => ({ gatewayCalls: 0, decideAcceptanceCalls: 0, decideCalls: 0, leaseConsumes: 0, leaseCreates: 0, leaseInvalidations: 0, epochCreates: 0, epochChanges: 0, applied: 0, refused: 0 });
    const policyOf = (over) => acc.resolveAcceptPolicy({ decisionPlane: { accept: Object.assign({ enabled: true }, over || {}) } }, 'canary');
    const modelAnswer = (decisionKey, value, confidence, probabilities, calibration) => ({ decisionKey, kind: 'choice', value, confidence, probabilities, validationStatus: 'valid', calibration: calibration || 'calibrated' });
    const accepted = (decisionKey, answer) => ({ status: 'accepted', contractVersion: '1.0.0', observedModel: 'gpt-6-luna', checkpoint: null, batchId: 'b-batch', requestFingerprint: 'fp', latencyClass: 'fast', circuitState: 'closed', finishReason: 'stop', answers: [answer] });
    const intakeCandidates = ['mutation', 'delivery', 'review'];
    const runSide = async () => {
      const counts = zeroCounts();
      let lastReceipt = null; let lastQuestion = null; let lastDecision = null; let lastOutcome = null;
      const samplesMs = [];
      for (let s = 0; s < SAMPLES; s++) {
        // fresh per-sample state so each sample measures the same cold workload
        const st = { counts, lease: null, decider: null };
        if (side === 'lease-reuse') {
          st.lease = lease.createLease(K, 'semantic-step');
          counts.leaseCreates += 1;
        }
        if (side === 'fresh-decide' || side === 'threshold-default' || side === 'threshold-095') {
          const policy = side === 'threshold-default' ? policyOf() : side === 'threshold-095' ? policyOf({ confidenceThreshold: 0.95 }) : policyOf();
          st.request = () => { counts.gatewayCalls += 1; return accepted('route.intent-kind.v1', modelAnswer('route.intent-kind.v1', 'mutation', 0.9, { mutation: 0.9, delivery: 0.06, review: 0.04 })); };
          st.policy = policy;
        }
        if (side === 'composed-registry' || side === 'isolated-registry' || side === 'node-shortlist' || side === 'registry-shortlist') {
          const client = { requestBatch: (req) => {
            counts.gatewayCalls += 1; lastQuestion = req.questions[0];
            const key = req.questions[0].decisionKey;
            const value = key === 'runtime.stall_action.v1' ? 'continue_observe' : 'completed';
            return { status: 'ok', answers: [modelAnswer(key, value, 0.9, null)], checkpoint: null, batchId: 'b' + counts.gatewayCalls, requestFingerprint: 'fp' + counts.gatewayCalls };
          } };
          st.decider = side === 'composed-registry'
            ? rtmod.createRuntimeDecider({ client })
            : side === 'isolated-registry'
              ? rtmod.createRuntimeDecider({ client, registry: regmod.createDecisionRegistry([...rtmod.RUNTIME_DECISIONS]) })
              : rtmod.createRuntimeDecider({ client });
        }
        const t0 = performance.now();
        for (let i = 0; i < K; i++) {
          if (side === 'lease-reuse') {
            if (!lease.isLeaseActive(st.lease)) throw new Error('lease died before K re-serves');
            st.lease = lease.consumeLease(st.lease);
            counts.leaseConsumes += 1;
          } else if (side === 'fresh-decide' || side === 'threshold-default' || side === 'threshold-095') {
            counts.decideAcceptanceCalls += 1;
            const r = acc.decideAcceptance({ decisionKey: 'route.intent-kind.v1', deterministicValue: 'delivery', candidates: intakeCandidates, result: st.request(), policy: st.policy, ownerPreference: true });
            lastReceipt = r.receipt;
            if (r.applied) { counts.applied += 1; if (r.value !== 'mutation') throw new Error('applied value off the accepted answer'); }
            else { counts.refused += 1; if (!r.reason) throw new Error('refusal without a typed reason'); }
          } else if (side === 'composed-registry' || side === 'isolated-registry') {
            counts.decideCalls += 1;
            const d = await st.decider.decide({ action: 'model_decision', decisionKey: 'runtime.stall_action.v1', reason: 'stall detected', event: { eventType: 'stall' }, nodeId: 'node-1', planInstanceId: 'plan-1' });
            lastDecision = d;
          } else if (side === 'registry-shortlist') {
            counts.decideCalls += 1;
            // catalog-declared candidates: no item.candidates, the question carries the entry list
            const d = await st.decider.decide({ action: 'model_decision', decisionKey: 'runtime.node_classify.v1', reason: 'vm_node_outcome', event: { eventType: 'node_outcome' }, nodeId: 'node-2', planInstanceId: 'plan-2' });
            lastDecision = d;
          } else if (side === 'node-shortlist') {
            counts.decideCalls += 1;
            // node-declared candidates: the ready-queue node passes its own bounded outcome list
            const d = await st.decider.decide({ action: 'model_decision', decisionKey: 'runtime.node_classify.v1', reason: 'vm_node_outcome', event: { eventType: 'node_outcome' }, nodeId: 'node-2', planInstanceId: 'plan-2', instruction: 'Classify the VM node outcome.', candidates: ['completed', 'failed', 'cancelled', 'escalate'] });
            lastDecision = d;
          } else if (side === 'epoch-close') {
            const ep = lease.createCacheEpoch({ id: 'ep-' + s + ':' + i, parentId: 'ep-root', prefixFingerprint: 'pf' });
            counts.epochCreates += 1;
            const r = lease.applyEpochChange(ep, { field: 'executionLane' });
            counts.epochChanges += 1;
            if (r.changeMode !== 'new-epoch' || r.requiresPreflight !== true || !r.closedEpoch || r.closedEpoch.status !== 'closed' || r.epoch.parentId !== ep.id) throw new Error('epoch close did not close + require preflight');
          } else if (side === 'lease-invalidate') {
            const l = lease.createLease(1, 'generation');
            counts.leaseCreates += 1;
            const dead = lease.invalidateLease(l, 'new-input');
            counts.leaseInvalidations += 1;
            if (lease.isLeaseActive(dead) || dead.remaining !== 0 || dead.invalidationCodes[0] !== 'new-input') throw new Error('invalidated lease stayed usable');
            let threw = false;
            try { lease.consumeLease(dead); } catch { threw = true; }
            if (!threw) throw new Error('consume on an invalidated lease did not throw');
          } else { throw new Error('unknown side ' + side); }
          if ((side === 'composed-registry' || side === 'isolated-registry') && lastDecision && (lastDecision.decidedBy !== 'model' || lastDecision.action !== 'continue_observe')) throw new Error('unexpected decision ' + JSON.stringify(lastDecision));
          if ((side === 'registry-shortlist' || side === 'node-shortlist') && lastDecision && (lastDecision.decidedBy !== 'model' || lastDecision.action !== 'completed')) throw new Error('unexpected node decision ' + JSON.stringify(lastDecision));
        }
        samplesMs.push(performance.now() - t0);
      }
      return { counts, lastReceipt, lastQuestion, lastDecision, samplesMs };
    };
    const res = await runSide();
    j({ side, K, samples: 2,
      samplesMs: res.samplesMs,
      counts: res.counts,
      lastReceipt: res.lastReceipt,
      lastQuestion: res.lastQuestion,
      lastDecision: res.lastDecision,
      resourceUsage: process.resourceUsage(),
      roots: { root, home },
    });
  } catch (e) { j({ ok: false, side: process.env.B41_SIDE, error: String((e && e.stack) || e) }); process.exit(1); }
})();`;

// ---------------------------------------------------------------------------
// Child driver 4 — decision FACTS (drive C scenarios, one-shot): the registry catalog facts, the
// typed accept receipts for every authority/precedence case, the runtimeDecider fallback codes,
// the VM classify adapter, and the decision-lease/epoch unit contracts. No timing here — these
// are the recorded behavioral facts the measured comparisons are interpreted against.
// ---------------------------------------------------------------------------
export const DECISION_FACTS_DRIVER_SRC = `(async () => {
  'use strict';
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const { pathToFileURL } = require('node:url');
  const j = (o) => process.stdout.write(JSON.stringify(o) + String.fromCharCode(10));
  try {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b41-home-'));
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b41-facts-'));
    process.env.HOME = home; process.env.TEMP = home;
    const acc = await import(pathToFileURL(process.env.B41_ACCEPT_URL).href);
    const regmod = await import(pathToFileURL(process.env.B41_REGISTRY_URL).href);
    const rtmod = await import(pathToFileURL(process.env.B41_RUNTIME_URL).href);
    const lease = await import(pathToFileURL(process.env.B41_LEASE_URL).href);
    const out = { receipts: {}, decisions: {}, vm: {}, leaseUnits: {}, registry: {}, delegation: {} };
    // --- registry catalog facts
    const defaultReg = regmod.createDecisionRegistry(regmod.DECISION_REGISTRY);
    const validation = defaultReg.validateRegistry();
    const intent = defaultReg.getDecision('route.intent-kind.v1');
    const role = defaultReg.getDecision('route.delegation-role.v1');
    out.registry = {
      valid: validation.valid, errorCount: validation.errors.length,
      applyEntries: regmod.DECISION_REGISTRY.filter((e) => e.applyClass === 'apply').map((e) => e.decisionKey),
      advisoryMissingReason: regmod.DECISION_REGISTRY.filter((e) => e.applyClass !== 'apply' && !e.advisoryReason).map((e) => e.decisionKey),
      intent: { applyClass: intent.applyClass, ownerPreference: intent.ownerPreference, rolloutStage: intent.rolloutStage, candidatePolicy: intent.candidatePolicy, fallbackPolicy: intent.fallbackPolicy, leasePolicy: intent.leasePolicy, cacheSensitivity: intent.cacheSensitivity, hardConstraints: intent.hardConstraints },
      role: { candidatePolicy: role.candidatePolicy, applyClass: role.applyClass || null, hardConstraints: role.hardConstraints, descriptionHasShortlist: /shortlist/.test(role.description) },
      runtimeKeys: rtmod.RUNTIME_DECISIONS.map((e) => e.decisionKey),
    };
    // --- typed accept receipts (authority precedence, all on route.intent-kind.v1)
    const policyOf = (over) => acc.resolveAcceptPolicy({ decisionPlane: { accept: Object.assign({ enabled: true }, over || {}) } }, 'canary');
    const candidates = ['mutation', 'delivery', 'review'];
    const mk = (over) => Object.assign({ decisionKey: 'route.intent-kind.v1', deterministicValue: 'delivery', candidates, policy: policyOf(), ownerPreference: true }, over || {});
    const answer = (value, confidence, probabilities, calibration) => ({ decisionKey: 'route.intent-kind.v1', kind: 'choice', value, confidence, probabilities, validationStatus: 'valid', calibration: calibration || 'calibrated' });
    const resultOf = (a) => ({ status: 'accepted', contractVersion: '1.0.0', observedModel: 'gpt-6-luna', answers: [a] });
    const run = (over) => { const r = acc.decideAcceptance(mk(over)); return { applied: r.applied, value: r.value, reason: r.reason, receipt: r.receipt, choice: r.choice || null }; };
    out.receipts.modelApply = run({ result: resultOf(answer('mutation', 0.9, { mutation: 0.9, delivery: 0.06, review: 0.04 })) });
    out.receipts.guardBlocked = run({ result: resultOf(answer('mutation', 0.9, { mutation: 0.9, delivery: 0.06, review: 0.04 })), guard: (v) => v !== 'mutation' });
    out.receipts.equivalentOptions = run({ result: resultOf(answer('mutation', 0.5, { mutation: 0.5, delivery: 0.48, review: 0.02 })) });
    out.receipts.savedPreference = run({ result: resultOf(answer('mutation', 0.5, { mutation: 0.5, delivery: 0.48, review: 0.02 })), policy: policyOf({ preferences: { 'route.intent-kind.v1': 'delivery' } }) });
    out.receipts.savedPreferenceGuardBlocked = run({ result: resultOf(answer('mutation', 0.5, { mutation: 0.5, delivery: 0.48, review: 0.02 })), policy: policyOf({ preferences: { 'route.intent-kind.v1': 'delivery' } }), guard: (v) => v !== 'delivery' });
    out.receipts.nonStringPreference = run({ result: resultOf(answer('mutation', 0.5, { mutation: 0.5, delivery: 0.48, review: 0.02 })), policy: policyOf({ preferences: { 'route.intent-kind.v1': 42 } }) });
    out.receipts.uncalibrated = run({ result: resultOf(answer('mutation', 0.9, { mutation: 0.9, delivery: 0.06, review: 0.04 }, 'uncalibrated')) });
    out.receipts.offCandidate = run({ result: resultOf(answer('summarize', 0.9, { summarize: 0.9, mutation: 0.06, delivery: 0.04 })) });
    out.receipts.lowConfidence = run({ result: resultOf(answer('mutation', 0.7, { mutation: 0.7, delivery: 0.2, review: 0.1 })) });
    out.receipts.threshold095 = run({ result: resultOf(answer('mutation', 0.9, { mutation: 0.9, delivery: 0.06, review: 0.04 })), policy: policyOf({ confidenceThreshold: 0.95 }) });
    out.receipts.shadow = run({ policy: acc.resolveAcceptPolicy(null, 'off') });
    out.receipts.noBaseline = run({ deterministicValue: null });
    out.receipts.wideMargin = run({ result: resultOf(answer('mutation', 0.5, { mutation: 0.5, delivery: 0.38, review: 0.12 })), policy: policyOf({ equivalenceMargin: 0.2 }) });
    out.receipts.notAccepted = run({ result: { status: 'timeout', answers: [] } });
    out.receipts.noAnswer = run({ result: { status: 'accepted', answers: [] } });
    out.receipts.invalidAnswer = run({ result: resultOf(Object.assign(answer('mutation', 0.9, { mutation: 0.9 }), { validationStatus: 'invalid' })) });
    // delegation-role application (configured worker routing): owner shortlist from the route
    out.delegation.applyRetriever = (() => { const r = acc.decideAcceptance({ decisionKey: 'route.delegation-role.v1', deterministicValue: 'retriever', candidates: ['retriever', 'reasoner', 'reviewer'], result: resultOf({ decisionKey: 'route.delegation-role.v1', kind: 'choice', value: 'retriever', confidence: 0.9, probabilities: { retriever: 0.9, reasoner: 0.06, reviewer: 0.04 }, validationStatus: 'valid', calibration: 'calibrated' }), policy: policyOf() }); return { applied: r.applied, value: r.value, reason: r.reason, eligibility: r.receipt.eligibility || null }; })();
    out.delegation.refusedOffShortlist = (() => { const r = acc.decideAcceptance({ decisionKey: 'route.delegation-role.v1', deterministicValue: 'retriever', candidates: ['retriever', 'reasoner', 'reviewer'], result: resultOf({ decisionKey: 'route.delegation-role.v1', kind: 'choice', value: 'reviewer', confidence: 0.9, probabilities: { reviewer: 0.9 }, validationStatus: 'valid', calibration: 'calibrated' }), policy: policyOf(), excluded: ['reviewer'] }); return { applied: r.applied, reason: r.reason }; })();
    // --- runtimeDecider fallback codes + scoped request shape
    const captured = [];
    const decider = rtmod.createRuntimeDecider({ client: { requestBatch: (req) => { captured.push(req); return { status: 'ok', answers: [{ decisionKey: req.questions[0].decisionKey, kind: 'choice', value: 'continue_observe', confidence: 0.9, probabilities: { continue_observe: 0.9 }, validationStatus: 'valid', calibration: 'calibrated' }], checkpoint: 'cp-1', batchId: 'b-1', requestFingerprint: 'fp-1' }; } } });
    out.decisions.valid = await decider.decide({ action: 'model_decision', decisionKey: 'runtime.stall_action.v1', reason: 'stall detected', event: { eventType: 'stall' }, nodeId: 'node-1', planInstanceId: 'plan-1' });
    out.decisions.timeout = await rtmod.createRuntimeDecider({ client: { requestBatch: () => ({ status: 'timeout' }) } }).decide({ action: 'model_decision', decisionKey: 'runtime.stall_action.v1', reason: 'stall' });
    out.decisions.unavailable = await rtmod.createRuntimeDecider({ client: { requestBatch: () => ({ status: 'unavailable' }) } }).decide({ action: 'model_decision', decisionKey: 'runtime.stall_action.v1', reason: 'stall' });
    out.decisions.abstained = await rtmod.createRuntimeDecider({ client: { requestBatch: () => ({ status: 'abstained' }) } }).decide({ action: 'model_decision', decisionKey: 'runtime.stall_action.v1', reason: 'stall' });
    out.decisions.throwingClient = await rtmod.createRuntimeDecider({ client: { requestBatch: () => { throw new Error('transport down'); } } }).decide({ action: 'model_decision', decisionKey: 'runtime.stall_action.v1', reason: 'stall' });
    out.decisions.lowConfidence = await rtmod.createRuntimeDecider({ client: { requestBatch: () => ({ status: 'ok', answers: [{ decisionKey: 'runtime.stall_action.v1', value: 'continue_observe', confidence: 0.5, validationStatus: 'valid' }] }) } }).decide({ action: 'model_decision', decisionKey: 'runtime.stall_action.v1', reason: 'stall' });
    out.decisions.unregistered = await rtmod.createRuntimeDecider({ client: { requestBatch: () => { captured.push({ unregistered: true }); return { status: 'ok', answers: [] }; } } }).decide({ action: 'model_decision', decisionKey: 'runtime.unregistered.v1', reason: 'x' });
    out.decisions.wakeFallback = await rtmod.createRuntimeDecider({ client: { requestBatch: () => ({ status: 'timeout' }) } }).decide({ action: 'model_decision', decisionKey: 'runtime.wake_needed.v1', reason: 'ambiguous wake' });
    out.decisions.safeRetryFallback = await rtmod.createRuntimeDecider({ client: { requestBatch: () => ({ status: 'invalid' }) } }).decide({ action: 'model_decision', decisionKey: 'runtime.safe_retry.v1', reason: 'flaky' });
    const passthrough = { action: 'local_signal', decisionKey: 'runtime.stall_action.v1', value: 'continue_observe' };
    out.decisions.passthrough = await decider.decide(passthrough);
    out.decisions.nonObject = await decider.decide(null);
    out.scopedRequest = captured.length ? {
      statePacketKeys: Object.keys(captured[0].statePacket).sort(),
      statePacket: captured[0].statePacket,
      boundary: captured[0].boundary,
      question: captured[0].questions[0],
      questionCount: captured[0].questions.length,
      callsBeforeUnregistered: captured.filter((x) => !x.unregistered).length,
    } : null;
    // --- VM classify adapter
    const vm = rtmod.createVmClassifyFn({ decider });
    out.vm.route = await vm({ eventType: 'unrouted' }, { node: { question: { candidates: ['completed', 'failed', 'escalate'] } }, nodeId: 'n1', planInstanceId: 'p1' });
    const vmTimeout = rtmod.createVmClassifyFn({ decider: { decide: async () => ({ decidedBy: 'fallback', code: 'timeout', action: 'escalate' }) } });
    out.vm.fallbackTimeout = await vmTimeout({ eventType: 'unrouted' }, { node: {} });
    out.vm.malformedQuestion = await vm({ eventType: 'unrouted' }, { node: { question: { candidates: [] } } });
    out.vm.unregisteredKey = await vm({ eventType: 'unrouted' }, { node: { question: { decisionKey: 'runtime.stall_action.v1' } } });
    out.vm.unavailable = await rtmod.createVmClassifyFn({})({ eventType: 'unrouted' }, { node: {} });
    out.vm.escalateOutcome = await rtmod.createVmClassifyFn({ decider: { decide: async () => ({ decidedBy: 'model', decisionKey: 'runtime.node_route.v1', action: 'escalate' }) } })({ eventType: 'unrouted' }, { node: {} });
    out.vm.adapterFault = await rtmod.createVmClassifyFn({ decider: { decide: async () => { throw new Error('boom'); } } })({ eventType: 'unrouted' }, { node: {} });
    out.vm.customOutcome = await rtmod.createVmClassifyFn({ decider: { decide: async () => ({ decidedBy: 'model', decisionKey: 'runtime.node_route.v1', action: 'completed' }) } })({ eventType: 'unrouted' }, { node: {} });
    // --- decision lease / cache epoch unit contracts
    let boundedThrew = null;
    try { lease.createLease(3, 'generation', { choices: [1, 2, 5, 10] }); } catch (e) { boundedThrew = String(e && e.constructor && e.constructor.name || 'Error'); }
    let unitThrew = null;
    try { lease.createLease(1, 'bad-unit'); } catch (e) { unitThrew = String(e && e.constructor && e.constructor.name || 'Error'); }
    const l1 = lease.createLease(1, 'generation');
    const afterOne = lease.consumeLease(l1);
    let consumeExhaustedThrew = null;
    try { lease.consumeLease(afterOne); } catch (e) { consumeExhaustedThrew = String(e && e.constructor && e.constructor.name || 'Error'); }
    let consumeInactiveThrew = null;
    try { lease.consumeLease(lease.invalidateLease(lease.createLease(2, 'semantic-step'), 'tool-failure')); } catch (e) { consumeInactiveThrew = String(e && e.constructor && e.constructor.name || 'Error'); }
    const l2 = lease.createLease(2, 'semantic-step');
    const dead = lease.invalidateLease(l2, 'new-input');
    const deadAgain = lease.invalidateLease(dead, 'new-input');
    let unknownCodeThrew = null;
    try { lease.invalidateLease(l2, 'made-up-code'); } catch (e) { unknownCodeThrew = String(e && e.constructor && e.constructor.name || 'Error'); }
    out.leaseUnits = {
      boundedChoicesThrew: boundedThrew, badUnitThrew: unitThrew,
      consumeExhaustedThrew, consumeInactiveThrew, unknownCodeThrew,
      invalidationCodesCount: lease.LEASE_INVALIDATION_CODES.length,
      invalidate: { remaining: dead.remaining, codes: dead.invalidationCodes, idempotentSameCodes: JSON.stringify(deadAgain.invalidationCodes) === JSON.stringify(dead.invalidationCodes), activeAfter: lease.isLeaseActive(dead) },
      codesIncludePhaseBoundary: lease.LEASE_INVALIDATION_CODES.includes('phase-boundary'),
    };
    out.leaseUnits.epoch = {
      modes: [...lease.CACHE_EPOCH_MODES],
      sensitiveFields: [...lease.CACHE_SENSITIVE_FIELDS],
      preLane: lease.applyEpochChange(null, { field: 'executionLane' }),
      insensitive: (() => { const ep = lease.createCacheEpoch({ id: 'ep-a', parentId: null, prefixFingerprint: 'pf' }); const r = lease.applyEpochChange(ep, { field: 'promptFragment' }); return { changeMode: r.changeMode, requiresPreflight: r.requiresPreflight, epochStatus: r.epoch.status, closedEpoch: r.closedEpoch }; })(),
      sensitiveWithProof: (() => { const ep = lease.createCacheEpoch({ id: 'ep-b', parentId: null, prefixFingerprint: 'pf' }); const r = lease.applyEpochChange(ep, { field: 'executionModelId', verifiedNativeUpdate: true, preservationEvidenceRef: 'ev-1' }); return { changeMode: r.changeMode, requiresPreflight: r.requiresPreflight, evidence: r.epoch.preservationEvidenceRef, closedEpoch: r.closedEpoch }; })(),
      sensitiveWithoutProof: (() => { const ep = lease.createCacheEpoch({ id: 'ep-c', parentId: null, prefixFingerprint: 'pf' }); const r = lease.applyEpochChange(ep, { field: 'reasoningEffort' }); return { changeMode: r.changeMode, requiresPreflight: r.requiresPreflight, closedStatus: r.closedEpoch.status, nextParent: r.epoch.parentId, nextId: r.epoch.id }; })(),
    };
    j({ resourceUsage: process.resourceUsage(), roots: { root, home }, ...out });
  } catch (e) { j({ ok: false, error: String((e && e.stack) || e) }); process.exit(1); }
})();`;

// ---------------------------------------------------------------------------
// Memoized drives (once per test-file process).
// ---------------------------------------------------------------------------

let goalActCache = null;
/** Drive A: three identical cold samples + host/mode coverage variants. */
export function goalActivationDrive() {
  if (goalActCache) return goalActCache;
  const runOne = (sample, engine, native) => runDriver(GOAL_ACT_DRIVER_SRC, {
    B41_GOAL_URL: SURFACES.goal,
    B41_STORE_URL: SURFACES.store,
    B41_JOURNAL_URL: SURFACES.journal,
    B41_SAMPLE: sample,
    B41_ENGINE: engine,
    B41_NATIVE: native ? '1' : '0',
  }, { timeout: 120000 });
  const clockOf = (s) => crossCheckClock({ eventMs: s.activateEventTs - s.wallStartMs, wallMs: s.activatedMs });
  // A sample another program slowed between its event and its end is taken again, at most 5 times; the count is recorded.
  let s0 = runOne('s0', 'claude', false);
  let clockAttempts = 1;
  while (clockOf(s0).agree !== true && clockAttempts < 5) { clockAttempts += 1; s0 = runOne('s0', 'claude', false); }
  const s1 = runOne('s1', 'claude', false);
  const s2 = runOne('s2', 'claude', false);
  const supportCodex = runOne('support', 'codex', true);
  const supportUnknown = runOne('unknown', 'warp-terminal', false);
  const hostCapacityBefore = { cpu: { loadavg: [os.loadavg()[0]] }, ram: { freeMb: Math.round(os.freemem() / 1048576) }, cacheState: 'cold' };
  const hostCapacityAfter = { cpu: { loadavg: [os.loadavg()[0]] }, ram: { freeMb: Math.round(os.freemem() / 1048576) }, cacheState: 'warm' };
  const capacity = capacityChanges(hostCapacityBefore, hostCapacityAfter);
  const goalCheck = ['goal-activation', 'goal-event-record'];
  const evidence = [{ check: 'goal-activation', ref: 'tests/trace/b41/helpers-lane7.js' }, { check: 'goal-event-record', ref: 'tests/trace/b41/helpers-lane7.js' }];
  const coldRecord = (opRef, s) => baselineRecord({
    workload: WL_GOAL_COLD, selectedChecks: goalCheck, acceptedEvidence: evidence,
    provenance: PROVENANCE(), cacheState: 'cold', host: HOST(), config: CONFIG(),
    samplesMs: [s.activatedMs], operationRef: opRef,
  });
  const warmRecord = (opRef, s) => baselineRecord({
    workload: WL_GOAL_COLD, selectedChecks: goalCheck, acceptedEvidence: evidence,
    provenance: PROVENANCE(), cacheState: 'warm', host: HOST(), config: CONFIG(),
    samplesMs: [s.warmActivatedMs], operationRef: opRef,
  });
  const current = coldRecord('op:b41-goal-cold-0', s0);
  const candidate = coldRecord('op:b41-goal-cold-1', s1);
  const rerun = coldRecord('op:b41-goal-cold-2', s2);
  const warmSide = warmRecord('op:b41-goal-warm-0', s0);
  const comparison = compareRuns(current, candidate);
  const coldWarmFair = fairComparison(current, warmSide);
  const reproduction = reproduce(current, rerun, { tolerancePct: 25 });
  const clock = { ...clockOf(s0), attempts: clockAttempts };
  goalActCache = {
    samples: { s0, s1, s2, supportCodex, supportUnknown },
    records: { current, candidate, rerun, warmSide },
    comparison, coldWarmFair, reproduction, capacity, clock,
    variabilityCurrent: variability(current.samplesMs),
    medians: { coldMedian: variability([s0.activatedMs, s1.activatedMs]).median, warmMedian: variability([s0.warmActivatedMs, s1.warmActivatedMs]).median },
    workloadEquivalent: sameWorkload(current.workload, candidate.workload) && sameWorkload(current.workload, WL_GOAL_COLD),
  };
  return goalActCache;
}

let goalRecCache = null;
/** Drive B: two identical recovery-trace samples + the installed-copy consumer child. */
export function goalRecoveryDrive() {
  if (goalRecCache) return goalRecCache;
  const runOne = (sample) => runDriver(GOAL_RECOVERY_DRIVER_SRC, {
    B41_GOAL_URL: SURFACES.goal,
    B41_STORE_URL: SURFACES.store,
    B41_JOURNAL_URL: SURFACES.journal,
    B41_CLI_URL: SURFACES.cliMission,
    B41_SAMPLE: sample,
  }, { timeout: 120000 });
  const rec0 = runOne('rec0');
  const rec1 = runOne('rec1');
  // the installed consumer: the real packaging step, then the packed goal runtime driven in a child
  const installed = installedPackageRoot();
  const installedGoal = path.join(installed.pkg, 'template_project', '.claude', 'ukit', 'runtime', 'mission', 'goal.mjs');
  const installedStore = path.join(installed.pkg, 'template_project', '.claude', 'ukit', 'runtime', 'mission', 'store.mjs');
  const installedJournal = path.join(installed.pkg, 'template_project', '.claude', 'ukit', 'runtime', 'mission', 'journal.mjs');
  for (const p of [installedGoal, installedStore, installedJournal]) {
    if (!fs.existsSync(p)) throw new Error(`the packed package does not ship ${path.relative(installed.pkg, p)}`);
  }
  const instChild = runDriver(GOAL_ACT_DRIVER_SRC, {
    B41_GOAL_URL: installedGoal,
    B41_STORE_URL: installedStore,
    B41_JOURNAL_URL: installedJournal,
    B41_SAMPLE: 'installed',
    B41_ENGINE: 'claude',
    B41_NATIVE: '0',
  }, { timeout: 120000 });
  const goalCheck = ['goal-activation', 'goal-event-record'];
  const evidence = [{ check: 'goal-activation', ref: 'tests/trace/b41/helpers-lane7.js' }, { check: 'goal-event-record', ref: 'tests/trace/b41/helpers-lane7.js' }];
  const rec = (opRef, s) => baselineRecord({
    workload: WL_GOAL_RECOVERY, selectedChecks: goalCheck, acceptedEvidence: evidence,
    provenance: PROVENANCE(), cacheState: 'cold', host: HOST(), config: CONFIG(),
    samplesMs: [s.recoveryMs], operationRef: opRef,
  });
  const base = rec('op:b41-goal-rec-0', rec0);
  const cand = rec('op:b41-goal-rec-1', rec1);
  const resource0 = captureResource('op:b41-goal-rec-0', { resourceUsage: rec0.resourceUsage });
  const resource1 = captureResource('op:b41-goal-rec-1', { resourceUsage: rec1.resourceUsage });
  const claim0 = repeatedWorkRecord({ counts: rec0.schema.endReasons.length ? { recordedEndReasons: rec0.schema.endReasons.length, foreignRefusals: rec0.foreign.reason === 'foreign-dispatch' ? 1 : 0, preciseRefusals: rec0.schema.endReasons.filter((x) => x && x !== 'completed' && x !== 'failed').length } : { recordedEndReasons: 0 }, operationRef: 'op:b41-goal-rec-0' });
  const claim1 = repeatedWorkRecord({ counts: rec1.schema.endReasons.length ? { recordedEndReasons: rec1.schema.endReasons.length, foreignRefusals: rec1.foreign.reason === 'foreign-dispatch' ? 1 : 0, preciseRefusals: rec1.schema.endReasons.filter((x) => x && x !== 'completed' && x !== 'failed').length } : { recordedEndReasons: 0 }, operationRef: 'op:b41-goal-rec-1' });
  const speed = speedClaim({ claim: 'end-to-end recovery-trace lifecycle cost on the same mission fixture', baseline: base, candidate: cand });
  const resource = resourceClaim({ claim: 'recovery-trace lifecycle process cost (peak RSS + CPU) per side', baseline: resource0, candidate: resource1 });
  const repeatedWork = repeatedWorkClaim({ claim: 'recorded end reasons + refusal reconciliations on both samples', baseline: claim0, candidate: claim1 });
  // source-identity reconciliation: the inventory of recorded dispatch outcomes before/after
  const inventoryOf = (s) => {
    const inv = {};
    for (const r of s.schema.endReasons) {
      const key = `end:${r || 'none'}`;
      inv[key] = inv[key] || { status: 'recorded', proof: [`events:dispatch.end:${r}`] };
    }
    inv['foreign:refused'] = { status: s.foreign.reason === 'foreign-dispatch' ? 'recorded' : 'missing', proof: [`dispatchEnd:s2:${s.foreign.reason}`] };
    return inv;
  };
  const inventories = reconcileInventories(inventoryOf(rec0), inventoryOf(rec1));
  goalRecCache = {
    samples: { rec0, rec1, installed: instChild },
    installed: { pkg: installed.pkg, packMs: installed.packMs, shippedGoal: fs.existsSync(installedGoal), installedActivationMs: instChild.activatedMs, installedGoalId: instChild.first ? instChild.first.goalId : null, installedActivated: instChild.first ? instChild.first.activated : null },
    records: { base, cand },
    speed, resource, repeatedWork,
    comparison: comparisonRecord({ time: speed, resource, repeatedWork }),
    inventories,
  };
  return goalRecCache;
}

// npm pack → installed copy (memoized once per test-file process; the tmpdir is intentionally
// NOT tracked — a later row in the same file must still read the memoized package).
let installedPkgCache = null;
export function installedPackageRoot() {
  if (installedPkgCache) return installedPkgCache;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b41lane7pkg-'));
  const t0 = performance.now();
  const packed = spawnSync('npm', ['pack', '--pack-destination', dir], { cwd: ROOT, encoding: 'utf8', timeout: 180000, maxBuffer: 16 * 1024 * 1024 });
  const packMs = performance.now() - t0;
  if (packed.status !== 0) throw new Error(`npm pack failed (exit ${packed.status}): ${String(packed.stderr).slice(-400)}`);
  const tgzName = String(packed.stdout).trim().split('\n').pop();
  if (!/\.tgz$/.test(tgzName)) throw new Error(`npm pack produced no tarball (got: ${tgzName})`);
  const untar = spawnSync('tar', ['-xzf', path.join(dir, tgzName), '-C', dir], { encoding: 'utf8', timeout: 120000 });
  if (untar.status !== 0) throw new Error(`tar -xzf failed (exit ${untar.status}): ${String(untar.stderr).slice(-400)}`);
  installedPkgCache = { pkg: path.join(dir, 'package'), tarball: path.join(dir, tgzName), packMs };
  return installedPkgCache;
}

const DECISION_DRIVER_ENV = (side) => ({
  B41_ACCEPT_URL: SURFACES.accept,
  B41_REGISTRY_URL: SURFACES.registry,
  B41_RUNTIME_URL: SURFACES.runtimeDecide,
  B41_LEASE_URL: SURFACES.lease,
  B41_SIDE: side,
  B41_K: '200',
});

let decisionSidesCache = null;
/** Drive C: every measured side runs in its OWN process (resource capture is process-lifetime). */
export function decisionSidesDrive() {
  if (decisionSidesCache) return decisionSidesCache;
  const side = (name) => runDriver(DECISION_SIDE_DRIVER_SRC, DECISION_DRIVER_ENV(name), { timeout: 120000 });
  const leaseReuse = side('lease-reuse');
  const freshDecide = side('fresh-decide');
  const composedRegistry = side('composed-registry');
  const isolatedRegistry = side('isolated-registry');
  const nodeShortlist = side('node-shortlist');
  const registryShortlist = side('registry-shortlist');
  const epochClose = side('epoch-close');
  const leaseInvalidate = side('lease-invalidate');
  const thresholdDefault = side('threshold-default');
  const threshold095 = side('threshold-095');
  decisionSidesCache = {
    leaseReuse, freshDecide, composedRegistry, isolatedRegistry, nodeShortlist,
    registryShortlist, epochClose, leaseInvalidate, thresholdDefault, threshold095,
  };
  return decisionSidesCache;
}

let decisionFactsCache = null;
/** Drive C facts: one-shot behavioral scenario child (receipts, fallback codes, VM, lease units). */
export function decisionFactsDrive() {
  if (decisionFactsCache) return decisionFactsCache;
  decisionFactsCache = runDriver(DECISION_FACTS_DRIVER_SRC, {
    B41_ACCEPT_URL: SURFACES.accept,
    B41_REGISTRY_URL: SURFACES.registry,
    B41_RUNTIME_URL: SURFACES.runtimeDecide,
    B41_LEASE_URL: SURFACES.lease,
  }, { timeout: 120000 });
  return decisionFactsCache;
}

/**
 * The measured lease-vs-fresh comparison record: baseline = fresh decide per re-serve (the
 * current path), candidate = lease-held accepted bundle (the caching path). All three gates
 * (elapsed time, resource usage, repeated work) measured from per-side child processes.
 */
let leaseFreshCache = null;
export function leaseFreshComparison() {
  if (leaseFreshCache) return leaseFreshCache;
  const d = decisionSidesDrive();
  const checks = ['decision-apply-lane'];
  const evidence = [{ check: 'decision-apply-lane', ref: 'tests/trace/b41/helpers-lane7.js' }];
  const rec = (opRef, s) => baselineRecord({
    workload: WL_DECISION, selectedChecks: checks, acceptedEvidence: evidence,
    provenance: PROVENANCE(), cacheState: 'cold', host: HOST(), config: CONFIG(),
    samplesMs: s.samplesMs, operationRef: opRef,
  });
  const baseline = rec('op:b41-lane7-fresh-decide', d.freshDecide);
  const candidate = rec('op:b41-lane7-lease-reuse', d.leaseReuse);
  const time = speedClaim({ claim: 're-serve the accepted intake decision K times: lease reuse vs fresh decide', baseline, candidate });
  const resource = resourceClaim({
    claim: 're-serve loop process cost (peak RSS + CPU) per side',
    baseline: captureResource('op:b41-lane7-fresh-decide', { resourceUsage: d.freshDecide.resourceUsage }),
    candidate: captureResource('op:b41-lane7-lease-reuse', { resourceUsage: d.leaseReuse.resourceUsage }),
  });
  const repeatedWork = repeatedWorkClaim({
    claim: 'gateway + accept work per re-serve path',
    baseline: repeatedWorkRecord({ counts: d.freshDecide.counts, operationRef: 'op:b41-lane7-fresh-decide' }),
    candidate: repeatedWorkRecord({ counts: d.leaseReuse.counts, operationRef: 'op:b41-lane7-lease-reuse' }),
  });
  const fairness = fairComparison(baseline, candidate);
  const choice = chooseApproach([
    { name: 'fresh-decide', isolatedMs: variability(baseline.samplesMs).median, totalMs: variability(baseline.samplesMs).median, endToEndProof: 'pass' },
    { name: 'lease-reuse', isolatedMs: variability(candidate.samplesMs).median, totalMs: variability(candidate.samplesMs).median, endToEndProof: 'pass' },
  ]);
  const partial = comparisonRecord({ time, resource: resourceClaim({ claim: 'missing-side resource probe', baseline: null, candidate: null }), repeatedWork });
  leaseFreshCache = {
    baseline, candidate, fairness, time, resource, repeatedWork,
    record: comparisonRecord({ time, resource, repeatedWork }),
    partialRecord: partial,
    choice,
    medians: { fresh: variability(baseline.samplesMs).median, lease: variability(candidate.samplesMs).median },
  };
  return leaseFreshCache;
}

/** The measured composed-vs-isolated registry decider comparison (scoped decision request). */
let deciderRegistryCache = null;
export function deciderRegistryComparison() {
  if (deciderRegistryCache) return deciderRegistryCache;
  const d = decisionSidesDrive();
  const checks = ['decision-apply-lane'];
  const evidence = [{ check: 'decision-apply-lane', ref: 'tests/trace/b41/helpers-lane7.js' }];
  const rec = (opRef, s) => baselineRecord({
    workload: WL_DECIDER, selectedChecks: checks, acceptedEvidence: evidence,
    provenance: PROVENANCE(), cacheState: 'cold', host: HOST(), config: CONFIG(),
    samplesMs: s.samplesMs, operationRef: opRef,
  });
  const baseline = rec('op:b41-lane7-composed-registry', d.composedRegistry);
  const candidate = rec('op:b41-lane7-isolated-registry', d.isolatedRegistry);
  const time = speedClaim({ claim: 'runtime.stall_action.v1 decide loop: composed vs isolated registry', baseline, candidate });
  const resource = resourceClaim({
    claim: 'decide loop process cost per side',
    baseline: captureResource('op:b41-lane7-composed-registry', { resourceUsage: d.composedRegistry.resourceUsage }),
    candidate: captureResource('op:b41-lane7-isolated-registry', { resourceUsage: d.isolatedRegistry.resourceUsage }),
  });
  const repeatedWork = repeatedWorkClaim({
    claim: 'gateway + decide calls per decide path',
    baseline: repeatedWorkRecord({ counts: d.composedRegistry.counts, operationRef: 'op:b41-lane7-composed-registry' }),
    candidate: repeatedWorkRecord({ counts: d.isolatedRegistry.counts, operationRef: 'op:b41-lane7-isolated-registry' }),
  });
  const fairness = fairComparison(baseline, candidate);
  const choice = chooseApproach([
    { name: 'composed-registry', isolatedMs: variability(baseline.samplesMs).median, totalMs: variability(baseline.samplesMs).median, endToEndProof: 'pass' },
    { name: 'isolated-registry', isolatedMs: variability(candidate.samplesMs).median, totalMs: variability(candidate.samplesMs).median, endToEndProof: 'pass' },
  ]);
  deciderRegistryCache = {
    baseline, candidate, fairness, time, resource, repeatedWork,
    record: comparisonRecord({ time, resource, repeatedWork }),
    choice,
    medians: { composed: variability(baseline.samplesMs).median, isolated: variability(candidate.samplesMs).median },
    questions: { composed: d.composedRegistry.lastQuestion, isolated: d.isolatedRegistry.lastQuestion },
  };
  return deciderRegistryCache;
}

/** The measured node-question-block vs registry-candidate comparison (ready queue / routing). */
let nodeRegistryCache = null;
export function nodeRegistryComparison() {
  if (nodeRegistryCache) return nodeRegistryCache;
  const d = decisionSidesDrive();
  const checks = ['decision-apply-lane'];
  const evidence = [{ check: 'decision-apply-lane', ref: 'tests/trace/b41/helpers-lane7.js' }];
  const rec = (opRef, s) => baselineRecord({
    workload: WL_NODE, selectedChecks: checks, acceptedEvidence: evidence,
    provenance: PROVENANCE(), cacheState: 'cold', host: HOST(), config: CONFIG(),
    samplesMs: s.samplesMs, operationRef: opRef,
  });
  const baseline = rec('op:b41-lane7-registry-shortlist', d.registryShortlist);
  const candidate = rec('op:b41-lane7-node-shortlist', d.nodeShortlist);
  const time = speedClaim({ claim: 'runtime.node_route.v1 decide loop: registry candidates vs node question-block candidates', baseline, candidate });
  const resource = resourceClaim({
    claim: 'node routing decide loop process cost per side',
    baseline: captureResource('op:b41-lane7-registry-shortlist', { resourceUsage: d.registryShortlist.resourceUsage }),
    candidate: captureResource('op:b41-lane7-node-shortlist', { resourceUsage: d.nodeShortlist.resourceUsage }),
  });
  const repeatedWork = repeatedWorkClaim({
    claim: 'gateway + decide calls per candidate-source primitive',
    baseline: repeatedWorkRecord({ counts: d.registryShortlist.counts, operationRef: 'op:b41-lane7-registry-shortlist' }),
    candidate: repeatedWorkRecord({ counts: d.nodeShortlist.counts, operationRef: 'op:b41-lane7-node-shortlist' }),
  });
  const fairness = fairComparison(baseline, candidate);
  const choice = chooseApproach([
    { name: 'registry-shortlist', isolatedMs: variability(baseline.samplesMs).median, totalMs: variability(baseline.samplesMs).median, endToEndProof: 'pass' },
    { name: 'node-shortlist', isolatedMs: variability(candidate.samplesMs).median, totalMs: variability(candidate.samplesMs).median, endToEndProof: 'pass' },
  ]);
  const scope = partitionByWorkload(
    [rec('op:b41-lane7-node-shortlist', d.nodeShortlist), rec('op:b41-lane7-registry-shortlist', d.registryShortlist),
      baselineRecord({
        workload: { ...WL_NODE, command: 'decide runtime.node_classify.v1 K times (materially different workload: different decision key)' },
        selectedChecks: checks, acceptedEvidence: evidence, provenance: PROVENANCE(), cacheState: 'cold',
        host: HOST(), config: CONFIG(), samplesMs: d.nodeShortlist.samplesMs, operationRef: 'op:b41-lane7-other-scope',
      })],
    WL_NODE,
  );
  nodeRegistryCache = {
    baseline, candidate, fairness, time, resource, repeatedWork,
    record: comparisonRecord({ time, resource, repeatedWork }),
    choice, scope,
    medians: { registry: variability(baseline.samplesMs).median, node: variability(candidate.samplesMs).median },
    questions: { registry: d.registryShortlist.lastQuestion, node: d.nodeShortlist.lastQuestion },
  };
  return nodeRegistryCache;
}

/** The measured stale-decision-validation comparison: epoch close vs lease invalidation. */
let staleValidationCache = null;
export function staleValidationComparison() {
  if (staleValidationCache) return staleValidationCache;
  const d = decisionSidesDrive();
  const checks = ['decision-apply-lane'];
  const evidence = [{ check: 'decision-apply-lane', ref: 'tests/trace/b41/helpers-lane7.js' }];
  const rec = (opRef, s) => baselineRecord({
    workload: WL_STALE, selectedChecks: checks, acceptedEvidence: evidence,
    provenance: PROVENANCE(), cacheState: 'cold', host: HOST(), config: CONFIG(),
    samplesMs: s.samplesMs, operationRef: opRef,
  });
  const baseline = rec('op:b41-lane7-lease-invalidate', d.leaseInvalidate);
  const candidate = rec('op:b41-lane7-epoch-close', d.epochClose);
  const time = speedClaim({ claim: 'stale decision validation K times: lease invalidation vs cache-epoch close', baseline, candidate });
  const resource = resourceClaim({
    claim: 'stale validation loop process cost per side',
    baseline: captureResource('op:b41-lane7-lease-invalidate', { resourceUsage: d.leaseInvalidate.resourceUsage }),
    candidate: captureResource('op:b41-lane7-epoch-close', { resourceUsage: d.epochClose.resourceUsage }),
  });
  const repeatedWork = repeatedWorkClaim({
    claim: 'lease/epoch record work per stale-validation primitive',
    baseline: repeatedWorkRecord({ counts: d.leaseInvalidate.counts, operationRef: 'op:b41-lane7-lease-invalidate' }),
    candidate: repeatedWorkRecord({ counts: d.epochClose.counts, operationRef: 'op:b41-lane7-epoch-close' }),
  });
  const fairness = fairComparison(baseline, candidate);
  const choice = chooseApproach([
    { name: 'lease-invalidate', isolatedMs: variability(baseline.samplesMs).median, totalMs: variability(baseline.samplesMs).median, endToEndProof: 'pass' },
    { name: 'epoch-close', isolatedMs: variability(candidate.samplesMs).median, totalMs: variability(candidate.samplesMs).median, endToEndProof: 'pass' },
  ]);
  staleValidationCache = {
    baseline, candidate, fairness, time, resource, repeatedWork,
    record: comparisonRecord({ time, resource, repeatedWork }),
    choice,
    medians: { invalidate: variability(baseline.samplesMs).median, epoch: variability(candidate.samplesMs).median },
  };
  return staleValidationCache;
}

/** The measured threshold-configuration comparison (0.8 vs 0.95): config differs → gate refuses. */
let thresholdConfigCache = null;
export function thresholdConfigComparison() {
  if (thresholdConfigCache) return thresholdConfigCache;
  const d = decisionSidesDrive();
  const checks = ['decision-apply-lane'];
  const evidence = [{ check: 'decision-apply-lane', ref: 'tests/trace/b41/helpers-lane7.js' }];
  const rec = (opRef, s, threshold) => baselineRecord({
    workload: WL_THRESHOLD, selectedChecks: checks, acceptedEvidence: evidence,
    provenance: PROVENANCE(), cacheState: 'cold', host: HOST(),
    // flat key: the comparator's stable() whitelist only sees top-level config keys
    config: CONFIG({ acceptConfidenceThreshold: threshold }),
    samplesMs: s.samplesMs, operationRef: opRef,
  });
  const baseline = rec('op:b41-lane7-threshold-080', d.thresholdDefault, 0.8);
  const candidate = rec('op:b41-lane7-threshold-095', d.threshold095, 0.95);
  const fairness = fairComparison(baseline, candidate);
  const time = speedClaim({ claim: 'apply loop at configured threshold 0.95 vs 0.8', baseline, candidate });
  const resource = resourceClaim({
    claim: 'apply loop process cost per threshold',
    baseline: captureResource('op:b41-lane7-threshold-080', { resourceUsage: d.thresholdDefault.resourceUsage }),
    candidate: captureResource('op:b41-lane7-threshold-095', { resourceUsage: d.threshold095.resourceUsage }),
  });
  const repeatedWork = repeatedWorkClaim({
    claim: 'gateway + accept calls per threshold configuration',
    baseline: repeatedWorkRecord({ counts: d.thresholdDefault.counts, operationRef: 'op:b41-lane7-threshold-080' }),
    candidate: repeatedWorkRecord({ counts: d.threshold095.counts, operationRef: 'op:b41-lane7-threshold-095' }),
  });
  const choice = chooseApproach([
    { name: 'threshold-0.8', isolatedMs: variability(baseline.samplesMs).median, totalMs: variability(baseline.samplesMs).median, endToEndProof: 'pass' },
    { name: 'threshold-0.95', isolatedMs: variability(candidate.samplesMs).median, totalMs: variability(candidate.samplesMs).median, endToEndProof: 'pass' },
  ]);
  thresholdConfigCache = {
    baseline, candidate, fairness, time, resource, repeatedWork,
    choice,
    medians: { t080: variability(baseline.samplesMs).median, t095: variability(candidate.samplesMs).median },
    receipts: { t080: d.thresholdDefault.lastReceipt, t095: d.threshold095.lastReceipt },
    counts: { t080: d.thresholdDefault.counts, t095: d.threshold095.counts },
  };
  return thresholdConfigCache;
}
