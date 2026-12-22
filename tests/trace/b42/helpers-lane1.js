// Batch 42 lane 1 shared helper — Trustworthy memory recorded evidence artifacts (V5-17, class=report).
//
// Machinery mirrors tests/trace/b41/helpers-lane1.js (proven b41 grammar, same report-lane contract),
// adapted to this lane's 20 rows and the b42 pool plan ("Lane 1" table). SELF-CONTAINED: imports
// nothing from b37..b41 or any other lane's helper. Runner: plain node test runner (node --test), so
// the tests import node:test / node:assert — NOT vitest. Conventions:
//   - SENTENCES is keyed by the 3-digit row id (single-workstream lane grammar: it(title('NNN', …)));
//     title(id, sentence, drive) byte-checks the sentence against SENTENCES[id] and throws on drift;
//   - SHAS is the textSha16 table copied from /Volumes/KHOA_EXTENAL/ukit-release-tmp/b42/lane1-rows.json;
//     module load hard-asserts sha16(SENTENCES[id]) === SHAS[id] for all 20 keys (a drifted table must
//     throw before any test runs);
//   - every row first pins its identity (assertSentence + expectRowIdentity against the LIVE ledger
//     docs/release/v5-trace/V5-17.json, read-only) then drives the real entry points the plan names —
//     src/cli/commands/memory.js through the real bin/ukit child process in a real installed consumer,
//     src/core/memory/{store,storeV2,projectIdentity,memoryFreshness,memoryCheck}.js in-process over
//     temp stores, .claude/ukit/runtime/memory-{recall,validity}.mjs, scripts/bench/memory-corpus.mjs +
//     memory-bench.mjs (real measured runs), the real update-safety machinery, and the real mission
//     journal (template_project/.claude/ukit/runtime/mission/plan.mjs) over a temp store;
//   - class=report closure: every row WRITES its recorded evidence artifact into the worktree
//     docs/release/evidence/ tree (writeEvidence) named v5-batch42-lane1-V5-17-<id>.json with content
//     produced by the real drive of THIS run, then reads it back (readEvidence: exists + parses) and
//     asserts every clause of the master sentence on that recorded content;
//   - temp project roots are tracked and torn down after each test; the heavy per-process drives
//     (ukit install template, corpus+bench) are memoized once per test-file process and cleaned up
//     via cleanupProcessScoped().
//
// Read-only vs the ledger: this lane only READS docs/release/v5-trace/**. The row status flip is a
// separate later stage run by the orchestrator. These tests never edit docs/release/v5-trace/**,
// scripts/** or src/** — they only add their own recorded evidence artifacts under docs/release/evidence/.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { addRecord, getRecord, loadRecords, queryRecords, stats as v2Stats, updateRecord } from '../../../src/core/memory/storeV2.js';
import { needsMigration, runMigration } from '../../../src/core/memory/migrate.js';
import { resolveProjectIdentity } from '../../../src/core/memory/projectIdentity.js';
import { diagnoseRecall, formatRecallDiagnosis } from '../../../src/core/memory/recallDiagnose.js';
import { search, getContextInjection } from '../../../src/core/memory/retrieval.js';
import { forgetMemoryItem } from '../../../src/core/memory/store.js';
import { runMemoryCheck } from '../../../src/core/memory/memoryCheckRun.js';
import { redactWritePayload } from '../../../src/core/memory/writeGuard.js';
import { eligible } from '../../../src/core/memory/policy.js';
import { preflightUpdate, createUpdateSnapshot, restoreUpdateSnapshot } from '../../../src/core/updateSafety.js';
import { addEvidence, recordDecision, readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import {
  rankDocs, recallForHook, loadMarkdownDocs, normalizeMemorySources, RECALL_ENGINE_VERSION,
} from '../../../.claude/ukit/runtime/memory-recall.mjs';
import { captureAnchors, withValidity } from '../../../.claude/ukit/runtime/memory-validity.mjs';
import { evidenceOut } from '../evidenceOut.mjs';

export {
  addRecord, getRecord, loadRecords, queryRecords, v2Stats, updateRecord,
  needsMigration, runMigration, resolveProjectIdentity,
  diagnoseRecall, formatRecallDiagnosis, search, getContextInjection,
  forgetMemoryItem, runMemoryCheck, redactWritePayload, eligible,
  preflightUpdate, createUpdateSnapshot, restoreUpdateSnapshot,
  rankDocs, recallForHook, loadMarkdownDocs, normalizeMemorySources, RECALL_ENGINE_VERSION,
  captureAnchors, withValidity,
};
// Canonical mission journal APIs, re-exported so rows record real task-record entries in the real store.
export const addEvidenceOf = addEvidence;
export { recordDecision, readPlan };

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const WS = 'V5-17';
export const BIN = path.join(ROOT, 'bin', 'ukit');
export const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

// [GENERATED byte-exact from pool-plan-b42.md lane 1 table + lane1-rows.json + V5-17 ledger]
export const SENTENCES = {
  "394": "Verify actual caller resolution and artifact version before treating preserved authorized knowledge and current retrieval after migration as installed-consumer evidence.",
  "395": "Link preserved authorized knowledge and current retrieval after migration to the exact requirement it can establish and retain any genuine remaining dependency.",
  "397": "Record any genuinely inapplicable case for upgrade and backward compatibility with its actual scope condition.",
  "398": "Retain command, evidence owner, and exact resulting status for persistent memory formats and normal ukit update in the existing task record.",
  "399": "Reconcile receipt, actual result, and requested scope before finalizing upgrade and backward compatibility.",
  "411": "Distinguish supported live observation from controlled replay when reporting actionable retrieval diagnosis without raw sensitive disclosure.",
  "412": "Compare any reported time or resource effect for privacy and diagnosis against an equivalent representative workload.",
  "413": "Make the boundaries of platform, mode, configuration, and policy coverage explicit for actionable retrieval diagnosis without raw sensitive disclosure.",
  "414": "Record the expected observation for privacy and diagnosis before inspecting its output.",
  "416": "Verify that the chosen implementation of privacy and diagnosis respects concrete project, owner, and operation limits.",
  "417": "Verify actual caller resolution and artifact version before treating actionable retrieval diagnosis without raw sensitive disclosure as installed-consumer evidence.",
  "418": "Link actionable retrieval diagnosis without raw sensitive disclosure to the exact requirement it can establish and retain any genuine remaining dependency.",
  "420": "Record any genuinely inapplicable case for privacy and diagnosis with its actual scope condition.",
  "421": "[Verify Integrated validation and report] Prove trustworthy current memory proves preserved scope and lower overhead where claimed at the actual support level claimed by this workstream.",
  "428": "Capture actual candidate, host or environment, inputs, and terminal result when they affect trustworthy current memory proves preserved scope and lower overhead where claimed.",
  "429": "Verify real user retrieval and measured workload uses the actual accepted master revision and compatible source or artifact scope where relevant.",
  "430": "Confirm affected dependents are verified before accepting trustworthy current memory proves preserved scope and lower overhead where claimed on the integrated result.",
  "431": "Use a discriminating condition that would fail if integrated validation and report were only partially implemented.",
  "432": "Compare the intended and observed operation counts or side effects for integrated validation and report where duplication is a meaningful risk.",
  "433": "Verify that logs, plans, or unsupported predictions are not used in place of trustworthy current memory proves preserved scope and lower overhead where claimed.",
};

// textSha16 from the batch 42 lane1-rows.json — asserted at module load and against the live ledger row.
export const SHAS = {
  "394": "aa2f65bb036465c5",
  "395": "8910a892b6515bd6",
  "397": "ff20d80e11d7833f",
  "398": "05c6d30c06a571f2",
  "399": "400e186f80901471",
  "411": "dad77ef562b10098",
  "412": "9bcb5c1c48f34c94",
  "413": "c01ad575dae8cd34",
  "414": "8efdd4cc26760d85",
  "416": "3ca4a2a7a99699a5",
  "417": "479d92cdcf91b919",
  "418": "86948545b6c777a1",
  "420": "489fcd367ce554b7",
  "421": "78b4c9fd3fd2332b",
  "428": "2421006698b57b46",
  "429": "90fe543e00a21d5b",
  "430": "37c3eb146afefed9",
  "431": "26d57db73308aad0",
  "432": "ec8d4069a78d6f83",
  "433": "a680f6e7dc3b1507",
};

// Exact `gap` text of the live ledger row per row (byte-checked; flip-safe: `done` accepted).
export const GAP = {
  "394": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"installed-consumer evidence citing resolved caller and artifact version\"",
  "395": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"evidence record linking the proof to the requirement and remaining dependencies\"",
  "397": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task-record entry with the stated content\"",
  "398": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task-record entries with command, evidence owner and status\"",
  "399": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task record reconciling receipt, result and scope\"",
  "411": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"evidence report with live vs replay/fixture labels\"",
  "412": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"comparison record (baseline vs candidate / intended vs observed) at equivalent workload\"",
  "413": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"report section stating platform/mode/config/policy coverage\"",
  "414": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task-record entry with the stated content\"",
  "416": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"verification record checking the limits\"",
  "417": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"installed-consumer evidence citing resolved caller and artifact version\"",
  "418": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"evidence record linking the proof to the requirement and remaining dependencies\"",
  "420": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task-record entry with the stated content\"",
  "421": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"Verification evidence (test/run output) proving trustworthy current memory proves preserved scope and lower overhead where claimed for Integrated validation and report, stated at the support level actually claimed.\"",
  "428": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"captured evidence record with candidate, environment, inputs and result\"",
  "429": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"verification record citing the accepted master revision and candidate scope\"",
  "430": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"dependent test results on the integrated candidate\"",
  "431": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"test that fails when the feature is only partially implemented\"",
  "432": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"comparison record (baseline vs candidate / intended vs observed) at equivalent workload\"",
  "433": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"observed-run evidence (not logs or plans) backing the claim\"",
};

export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);
export const sha256File = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

// Byte-guard at module load: the helper's own sentences must match the lane-rows sha16 table.
for (const [id, sha] of Object.entries(SHAS)) {
  if (sha16(SENTENCES[id]) !== sha) {
    throw new Error(`[b42 lane1] SENTENCES['${id}'] sha16 ${sha16(SENTENCES[id])} != lane-rows textSha16 ${sha}`);
  }
}

let ledgerCache = null;
function ledger() {
  if (!ledgerCache) ledgerCache = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'release', 'v5-trace', `${WS}.json`), 'utf8'));
  return ledgerCache;
}

// Live ledger row for one workstream item (ids are the 3-digit strings inside V5-17.json).
export function ledgerRow(id) {
  const row = ledger().requirements.find((r) => String(r.id) === String(id));
  if (!row) throw new Error(`[b42 lane1] ${WS} ledger has no row ${id}`);
  return row;
}

/**
 * Byte-guard required by every row: the passed sentence must equal SENTENCES[id] exactly,
 * and the helper's sentence must match the lane-rows textSha16. Throws (never soft-warns).
 */
export function assertSentence(id, sentence) {
  if (SENTENCES[id] === undefined) throw new Error(`[b42 lane1] no SENTENCES entry for '${id}' (table has ${Object.keys(SENTENCES).length} entries)`);
  if (sentence !== SENTENCES[id]) {
    throw new Error(`[b42 lane1] sentence drift for '${id}': passed ${JSON.stringify(sentence)} != SENTENCES ${JSON.stringify(SENTENCES[id])}`);
  }
  if (sha16(SENTENCES[id]) !== SHAS[id]) {
    throw new Error(`[b42 lane1] sha16(SENTENCES['${id}']) ${sha16(SENTENCES[id])} != lane-rows textSha16 ${SHAS[id]}`);
  }
  return SENTENCES[id];
}

/**
 * Row identity against the LIVE ledger (read-only): the ledger row's textSha equals
 * sha16(master sentence) first 16 hex and the lane-rows sha. Flip-safe gap pin: a `partial`
 * row must still carry its hard-coded ledger directive; a `done` row is accepted as closed;
 * any other status hard-errors.
 */
export function expectRowIdentity(id) {
  assertSentence(id, SENTENCES[id]);
  const row = ledgerRow(id);
  if (row.textSha !== sha16(SENTENCES[id])) {
    throw new Error(`[b42 lane1] ledger ${WS}:${id} textSha ${row.textSha} != sha16(sentence) ${sha16(SENTENCES[id])}`);
  }
  if (row.textSha !== SHAS[id]) {
    throw new Error(`[b42 lane1] ledger ${WS}:${id} textSha ${row.textSha} != lane-rows textSha16 ${SHAS[id]}`);
  }
  if (row.status === 'partial') {
    if (!String(row.gap ?? '').includes(GAP[id])) {
      throw new Error(`[b42 lane1] ledger gap for ${id} must still carry the directive fragment (status ${row.status})`);
    }
  } else if (row.status !== 'done') {
    throw new Error(`[b42 lane1] ${WS}:${id} has unexpected ledger status ${row.status}`);
  }
  return row;
}

// it() title for one row: `[V5-b42-lane1:<id>] <exact master sentence> — <drive description>`.
// The sentence argument is byte-checked first (title drift = loud failure, not a silent rename).
export const title = (id, sentence, drive) => `[V5-b42-lane1:${id}] ${assertSentence(id, sentence)} — ${drive}`;

// ---------------------------------------------------------------- recorded evidence artifacts (docs/release/evidence/)

export const EVIDENCE_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
// The brief's exact per-row artifact name: v5-batch42-lane1-V5-17-<NNN>.json.
export const evidencePath = (id) => evidenceOut(path.join(EVIDENCE_DIR, `v5-batch42-lane1-V5-17-${id}.json`));

/** Write one row's recorded evidence artifact (real content produced by this run's drive). */
export function writeEvidence(id, obj) {
  const p = evidencePath(id);
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  fs.writeFileSync(p, `${JSON.stringify(obj, null, 2)}\n`);
  return p;
}

/** Read one row's artifact back: must exist AND parse (assert-based; throws otherwise). */
export function readEvidence(id) {
  const p = evidencePath(id);
  if (!fs.existsSync(p)) throw new Error(`[b42 lane1] evidence artifact missing: ${p}`);
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    throw new Error(`[b42 lane1] evidence artifact does not parse: ${p}: ${e.message}`);
  }
  return { artifact: parsed, artifactPath: p };
}

// ---------------------------------------------------------------- temp roots / homes

const tracked = [];
export function trackDir(d) { tracked.push(d); return d; }
export function mkTmp(tag) { return trackDir(fs.mkdtempSync(path.join(os.tmpdir(), tag))); }
export function teardownSharedDrives() {
  while (tracked.length) {
    try { fs.rmSync(tracked.pop(), { recursive: true, force: true }); } catch { /* already gone */ }
  }
}

// ---------------------------------------------------------------- mission store seeding / reading

export const MID = 'M-1';

// Minimal real mission store: the active.json the runtime itself reads. The mission journal APIs
// (addEvidence/recordDecision) then write their own canonical events from real calls.
export function seedMission(root, sessions = ['s1']) {
  const m = path.join(root, '.ukit', 'storage', 'mission');
  fs.mkdirSync(path.join(m, MID), { recursive: true });
  const map = {};
  for (const s of sessions) map[s] = { missionId: MID };
  fs.writeFileSync(path.join(m, 'active.json'), JSON.stringify({ v: 1, activeMissionId: MID, sessions: map }));
  return m;
}

export const missionDirOf = (root, missionId = MID) => path.join(root, '.ukit', 'storage', 'mission', missionId);
export const eventsFileOf = (root, missionId = MID) => path.join(missionDirOf(root, missionId), 'events.jsonl');

// Events in append order, each carrying its real journal seq/ts/kind/data (tolerant parse).
export function missionEventsOf(root, missionId = MID) {
  const file = eventsFileOf(root, missionId);
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').map((l) => {
    const s = l.trim();
    if (!s) return null;
    try { return JSON.parse(s); } catch { return null; }
  }).filter(Boolean);
}

// ---------------------------------------------------------------- fs fixtures

const put = (root, rel, body) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), body);
};
export { put };
export const writeJsonAt = (root, rel, data) => put(root, rel, JSON.stringify(data, null, 2));

// ---------------------------------------------------------------- child-process drives

export function runNode(args, { cwd, env = {}, timeout = 180000 } = {}) {
  const r = spawnSync('node', args, {
    cwd, env: { ...process.env, ...env }, encoding: 'utf8', timeout, maxBuffer: 256 * 1024 * 1024, input: '',
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// The REAL installed CLI: node <repo>/bin/ukit <args> with cwd = the consumer project, HOME = temp.
export function runUkit(args, { cwd, home, timeout = 120000 } = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd, env: { ...process.env, HOME: home }, encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024, input: '',
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// provenance: the worktree commit this drive really ran on (read-only git query).
let commitCache = null;
export function worktreeCommit() {
  if (!commitCache) {
    const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 15000 });
    commitCache = r.status === 0 ? String(r.stdout).trim() : 'b42-lane1-worktree-unknown-commit';
  }
  return commitCache;
}

// ---------------------------------------------------------------- installed consumer (memoized once per test-file process)

let consumerTemplateCache = null;
let consumerNonce = 0;
const processScopedDirs = [];

/**
 * The installed-consumer template: a real `ukit install --tools=none` into a temp project with a
 * temp HOME — the ordinary installed outcome (install.json version, runtime config, runtime
 * mirrors). Memoized once per test-file process (~4s).
 */
export function consumerTemplate() {
  if (consumerTemplateCache) return consumerTemplateCache;
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'b42l1-consumer-'));
  processScopedDirs.push(base);
  const home = path.join(base, 'home');
  fs.mkdirSync(home, { recursive: true });
  const tmpl = path.join(base, 'tmpl');
  fs.mkdirSync(tmpl, { recursive: true });
  fs.writeFileSync(path.join(tmpl, 'package.json'), JSON.stringify({ name: 'b42l1-consumer' }));
  const r = runUkit(['install', '--tools=none'], { cwd: tmpl, home, timeout: 180000 });
  if (r.status !== 0) throw new Error(`ukit install failed (${r.status}): ${(r.stderr || r.stdout).slice(-500)}`);
  for (const rel of [path.join('.claude', 'ukit', '.ukit', 'install.json'), path.join('.ukit', 'storage', 'config.json')]) {
    if (!fs.existsSync(path.join(tmpl, rel))) throw new Error(`install did not produce ${rel}`);
  }
  consumerTemplateCache = { base, home, tmpl, installStdout: r.stdout };
  return consumerTemplateCache;
}

/** A fresh pristine installed consumer: the template's installed tree copied to a new project dir.
 * `name` becomes the consumer's directory basename AND package name, so the real registry mint
 * aliases it — migrated records keep their legacy project id, and the caller's aliases must carry
 * that id for the repo-bound lanes to match (observed b42 probe: alias-matched consumer required). */
export function spawnConsumer(name) {
  const t = consumerTemplate();
  const n = name ?? `b42l1-c${(consumerNonce += 1)}`;
  const root = path.join(t.base, n);
  fs.mkdirSync(root, { recursive: true });
  fs.cpSync(path.join(t.tmpl, '.claude'), path.join(root, '.claude'), { recursive: true });
  fs.cpSync(path.join(t.tmpl, '.ukit'), path.join(root, '.ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: n }));
  return { root, home: t.home, base: t.base, name: n };
}

/** Temp project with a controlled basename (the registry mint alias derives from it). */
export function mkProject(tag, name) {
  const base = mkTmp(tag);
  const root = path.join(base, name ?? 'proj');
  fs.mkdirSync(root, { recursive: true });
  return { root, base };
}

/** Process-scoped cleanup for the memoized drives (called from the test files' after() hook). */
export function cleanupProcessScoped() {
  while (processScopedDirs.length) {
    try { fs.rmSync(processScopedDirs.pop(), { recursive: true, force: true }); } catch { /* already gone */ }
  }
}

// The consumer project's identity — minted through the REAL identity lane (the same way a real
// `ukit install` registers a project, mint: true), so every CLI lane (mint: false) resolves it
// consistently from the registry afterwards.
export async function consumerProjectId(root, home) {
  const identity = await resolveProjectIdentity(root, { homeDir: home, mint: true });
  if (!identity?.projectId) throw new Error(`identity mint failed for ${root}: ${JSON.stringify(identity)}`);
  return identity;
}

// ---------------------------------------------------------------- v1 predecessor fixtures (real legacy memory)

export const LEGACY = {
  /**
   * A real v1 predecessor store: project memory file + session. `token` must be unique per row so
   * shared/concurrent stores never cross-match. Returns the exact legacy item count (requested scope).
   */
  predecessor(root, id, token) {
    const conventions = [
      `${token} invoices use the walrus rounding rule`,
      `${token} exports queue on the quokka worker`,
    ];
    const decisions = [{ what: `Use ${token} heron queue for exports`, why: 'ordering', when: 1713650000000 }];
    const patternCandidates = [
      { id: 'pc1', text: `${token} rounding can be skipped for refunds`, status: 'pending' },
      { id: 'pc2', text: `${token} rounding is disabled`, status: 'rejected' },
    ];
    writeJsonAt(root, `.ukit/storage/memory/projects/${id}.json`, {
      id, conventions, decisions, patternCandidates, updatedAt: 1713651000000,
    });
    writeJsonAt(root, '.ukit/storage/memory/sessions/s1.json', {
      id: 's1', projectId: id, taskDescription: `TASK-42 migrate ${token} rounding`, outcome: 'in progress',
      keyActions: [`added ${token} rounding helper`], startedAt: 1713650000000,
    });
    return conventions.length + decisions.length + patternCandidates.length + 1; // requested scope: 6 legacy items
  },
};

// ---------------------------------------------------------------- corpus + bench (memoized once per test-file process)

let benchCache = null;
/**
 * The REAL measured benchmark: scripts/bench/memory-corpus.mjs (deterministic seeded corpus, tier
 * small) + scripts/bench/memory-bench.mjs twice over the SAME corpus (equivalent workload) — once
 * on the inproc surface (baseline) and once on the cli surface (candidate). Real report.json files
 * with env block, correctness metrics, latency percentiles, disk footprint and the 4x10 write burst.
 * Memoized once per test-file process; the temp dir is process-scoped and cleaned by cleanupProcessScoped.
 */
export function runBenchOnce() {
  if (benchCache) return benchCache;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b42l1-bench-'));
  processScopedDirs.push(dir);
  const corpus = path.join(dir, 'corpus');
  const c = runNode([path.join(ROOT, 'scripts', 'bench', 'memory-corpus.mjs'), '--out', corpus, '--tier', 'small', '--seed', '20260925'], { cwd: ROOT, timeout: 120000 });
  if (c.status !== 0) throw new Error(`memory-corpus exited ${c.status}: ${(c.stderr || c.stdout).slice(-400)}`);
  const manifest = JSON.parse(fs.readFileSync(path.join(corpus, 'manifest.json'), 'utf8'));
  const drive = (surfaces, out) => {
    const r = runNode([path.join(ROOT, 'scripts', 'bench', 'memory-bench.mjs'), '--fixture-root', corpus, '--out', out,
      '--variants', 'lexical', '--surfaces', surfaces, '--runs', '2', '--timeout', '60000'], { cwd: ROOT, timeout: 240000 });
    if (r.status !== 0) throw new Error(`memory-bench (${surfaces}) exited ${r.status}: ${(r.stderr || r.stdout).slice(-400)}`);
    if (!fs.existsSync(out)) throw new Error(`memory-bench (${surfaces}) wrote no report at ${out}`);
    return JSON.parse(fs.readFileSync(out, 'utf8'));
  };
  const inproc = drive('inproc', path.join(dir, 'report-inproc.json'));
  const cli = drive('cli', path.join(dir, 'report-cli.json'));
  benchCache = { dir, corpus, manifest, inproc, cli };
  return benchCache;
}

// ---------------------------------------------------------------- dependent tests (memoized once per test-file process)

let dependentsCache = null;
/**
 * The REAL affected dependents of the memory runtime on this integrated candidate: the two shipped
 * consistency suites that pin the runtime mirrors the memory lanes serve — run through the
 * project's own runner (vitest run) and recorded verbatim. Memoized once per test-file process.
 */
export function runDependentsOnce() {
  if (dependentsCache) return dependentsCache;
  const files = ['tests/consistency/memoryRecallParity.test.js', 'tests/consistency/memoryFreshnessParity.test.js'];
  const r = spawnSync(path.join(ROOT, 'node_modules', '.bin', 'vitest'), ['run', ...files, '--reporter=basic'], {
    cwd: ROOT, encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024, input: '',
  });
  dependentsCache = {
    files,
    status: r.status,
    stdout: r.stdout || '',
    stderr: r.stderr || '',
    summary: `${r.stdout || ''}${r.stderr || ''}`,
  };
  return dependentsCache;
}
