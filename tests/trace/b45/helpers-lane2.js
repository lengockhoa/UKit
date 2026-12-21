// Batch 45 lane 2 shared helper — TEST lane (V5-12 x20, single workstream), class=test: every row's
// gap names "no direct test yet" (batch 23 re-triage family) — closure = THIS lane's tests are the
// missing asserting tests. Each driving it() drives a REAL entry point (scripts/bench/
// speed-compare.mjs baselineRecord/comparisonRecord/proofParity/speedClaim gates,
// .claude/ukit/index/test-batches.mjs workers + recommendation/waiting gates,
// .claude/ukit/index/post-edit-verify.mjs cold/warm drives, real `ukit install` over temp
// dirs/HOMEs, real InstallJournal checkpoints, real node --test fixture runs) and asserts every
// operative clause of the master sentence. NO registry/publish dependence anywhere.
//
// Machinery mirrors tests/trace/b44/helpers-lane2.js (proven b44 grammar), adapted to this lane's
// 20 rows and the b45 pool plan ("Lane 2" table). SELF-CONTAINED: imports nothing from any other
// batch or lane's helper. Runner: plain node test runner (node --test), so the tests import
// node:test / node:assert — NOT vitest. Conventions:
//   - SINGLE-workstream grammar (V5-12 only): SENTENCES is keyed 'NNN' (the 3-digit row id); the
//     driving test is it(title('NNN', SENTENCES['NNN'], drive)) — title byte-checks the sentence
//     against SENTENCES[key] and throws on drift; rowTitle(item) is the same builder for the
//     mixed-keyed contract and is exported for symmetry with the b44 helpers;
//   - SHAS is the textSha16 table copied from /Volumes/KHOA_EXTENAL/ukit-release-tmp/b45/lane2-rows.json;
//     module load hard-asserts sha16(SENTENCES[key]) === SHAS[key] and the LIVE ledger row's textSha
//     for all 20 keys (a drifted table must throw before any test runs);
//   - class=test rows produce NO per-row evidence artifacts (a normal test closure, not a bench) —
//     the assertion IS the closure;
//   - temp project roots / homes are tracked and torn down after each test; the per-process drives
//     (installed-consumer template, version-run samples) are memoized once per test-file process
//     and cleaned up via cleanupProcessScoped().
//
// Read-only vs the ledger: this lane only READS docs/release/v5-trace/**. The row status flip is a
// separate later stage run by the orchestrator. These tests never edit docs/release/v5-trace/**,
// scripts/**, src/** or .claude/** — they only add tests under tests/trace/b45/.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// The lane's real entry points, imported so the tests drive the REAL implementations.
import {
  UNKNOWN, CACHE_STATES, validateWorkload, baselineRecord, variability, capacityChanges,
  fairComparison, compareRuns, reproduce, partitionByWorkload, crossCheckClock, comparisonRow,
  reconcileInventories, compareVerifierRuns, proofParity, chooseApproach, optimizationGate,
  speedClaim, resourceRecord, captureResource, resourceClaim, repeatedWorkRecord,
  repeatedWorkClaim, comparisonRecord,
} from '../../../scripts/bench/speed-compare.mjs';
import { verifyPostEdit } from '../../../.claude/ukit/index/post-edit-verify.mjs';
import {
  buildInventory, planBatches, verifyPlan, buildAffinity, priorityTiers, failFirstSummary,
  oversizedFiles, availableMemoryMb, waitForMemory, benchReuseDecision, reuseDeclaration,
  REUSE_MIN_SPEEDUP_RATIO, resolveBudgets, BUDGETS, DEFAULTS, EXIT,
} from '../../../.claude/ukit/index/test-batches.mjs';
import {
  mergeManagedTemplate, recordFor, sectionHashes, renamesFor, MANAGED_RENAMES,
} from '../../../src/core/managedTemplateMerge.js';
import {
  JOURNAL_SCHEMA_VERSION, journalPathFor, readJournal, describeInterruption,
  recordGlobalRollback, InstallJournal,
} from '../../../src/core/installJournal.js';

export {
  UNKNOWN, CACHE_STATES, validateWorkload, baselineRecord, variability, capacityChanges,
  fairComparison, compareRuns, reproduce, partitionByWorkload, crossCheckClock, comparisonRow,
  reconcileInventories, compareVerifierRuns, proofParity, chooseApproach, optimizationGate,
  speedClaim, resourceRecord, captureResource, resourceClaim, repeatedWorkRecord,
  repeatedWorkClaim, comparisonRecord,
  verifyPostEdit,
  buildInventory, planBatches, verifyPlan, buildAffinity, priorityTiers, failFirstSummary,
  oversizedFiles, availableMemoryMb, waitForMemory, benchReuseDecision, reuseDeclaration,
  REUSE_MIN_SPEEDUP_RATIO, resolveBudgets, BUDGETS, DEFAULTS, EXIT,
  mergeManagedTemplate, recordFor, sectionHashes, renamesFor, MANAGED_RENAMES,
  JOURNAL_SCHEMA_VERSION, journalPathFor, readJournal, describeInterruption, recordGlobalRollback,
  InstallJournal,
};

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const BATCH = 'b45';
export const LANE = 2;
export const WORKSTREAM = 'V5-12';
export const BIN = path.join(ROOT, 'bin', 'ukit');
export const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
export const POST_EDIT = path.join(ROOT, '.claude', 'ukit', 'index', 'post-edit-verify.mjs');
export const TEST_BATCHES = path.join(ROOT, '.claude', 'ukit', 'index', 'test-batches.mjs');
export const SPEED_COMPARE = path.join(ROOT, 'scripts', 'bench', 'speed-compare.mjs');
export const TEMPLATE_CLAUDE_MD = path.join(ROOT, 'template_project', 'CLAUDE.md');
export const TEMPLATE_AGENTS_MD = path.join(ROOT, 'template_project', 'AGENTS.md');
export const PLAYBOOK_FEATURE = path.join(ROOT, 'template_user', 'playbooks', 'feature-implementation.md');

export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);
export const sha256Hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
export const hrNs = () => Number(process.hrtime.bigint());
export const hrMs = (startNs) => Math.round((hrNs() - startNs) / 1e6);

// [GENERATED byte-exact from pool-plan-b45.md lane 2 table + lane2-rows.json + live ledger V5-12.json]
export const SENTENCES = {
  '051': 'Reassess the chosen change for baseline identity if it expands affected callers, supported behavior, or owner authority.',
  '059': 'Keep legitimate custom settings and ownership protections effective along released comparator, real caller, and exact workloads.',
  '068': 'Keep the owner of representative workflow and critical path responsible for canonical state and permit other roles to contribute scoped evidence.',
  '099': 'Keep the owner of concurrency 1, 4, and 8 responsible for canonical state and permit other roles to contribute scoped evidence.',
  '108': 'Specify how heavy runner, fixtures, and measured resources hands off a verified result or precise outstanding prerequisite to the next real caller.',
  '109': 'Follow heavy runner, fixtures, and measured resources from the package or installed entry point to the caller that actually owns the operation.',
  '111': 'Inspect how heavy runner, fixtures, and measured resources behaves if input or capability changes between decision and execution.',
  '112': 'Reassess the chosen change for test-suite and memory feedback if it expands affected callers, supported behavior, or owner authority.',
  '117': 'Check whether earlier data, stored settings, or generated copies depend on the current behavior of heavy runner, fixtures, and measured resources.',
  '129': 'Keep the owner of developer feedback loops responsible for canonical state and permit other roles to contribute scoped evidence.',
  '132': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps developer feedback loops.',
  '150': 'Keep legitimate custom settings and ownership protections effective along profiled code boundary and real workload.',
  '160': 'Keep the owner of native and deterministic path performance responsible for canonical state and permit other roles to contribute scoped evidence.',
  '169': 'Specify how recommendation, waiting, and evidence reconciliation hands off a verified result or precise outstanding prerequisite to the next real caller.',
  '170': 'Follow recommendation, waiting, and evidence reconciliation from the package or installed entry point to the caller that actually owns the operation.',
  '171': 'Use the repository’s real schema and entry points for owner turns and no-progress work where their semantics are sufficient.',
  '172': 'Inspect how recommendation, waiting, and evidence reconciliation behaves if input or capability changes between decision and execution.',
  '173': 'Reassess the chosen change for owner turns and no-progress work if it expands affected callers, supported behavior, or owner authority.',
  '174': 'Scope owner turns and no-progress work to the smallest actual code or configuration change that fulfills its acceptance contract.',
  '177': 'Define the real ready condition for owner turns and no-progress work using observable policy, source, and execution state.',
};

// textSha16 from the batch 45 lane2-rows.json — asserted at module load and against the live ledger row.
export const SHAS = {
  '051': '2eb411edafde7743',
  '059': '68cd05c318b93ae7',
  '068': 'c719b0d5f0b527a4',
  '099': 'b3e7893cdb46c7e5',
  '108': '9f0af10153b7e4cf',
  '109': 'd9737bf2410644f8',
  '111': '6a8f1aa5742feaf0',
  '112': '0f2b31be68c68feb',
  '117': 'c5694ad38e802924',
  '129': '51e7f0de48697ce7',
  '132': '6b76cfd43d9a13fd',
  '150': '14011165117efddc',
  '160': '18af2739847b4008',
  '169': '6bf5e2c6ef5f9feb',
  '170': '6f282a5a50cc6355',
  '171': '30531d74beed3483',
  '172': '8a6b8cec4178c8ef',
  '173': 'cb261212a68c03cc',
  '174': '607685ec213c22c3',
  '177': '22f8bbb3c718baf7',
};

// Flip-safe gap ties: every lane row's own recorded ledger gap begins with the no-direct-test
// directive this lane closes. Asserted only while the row is still partial; a flipped row reads done.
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
  throw new Error('[b45 lane2] SENTENCES/SHAS/GAP must each hold exactly the 20 lane rows');
}
for (const key of Object.keys(SHAS)) {
  if (!/^\d{3}$/.test(key)) throw new Error(`[b45 lane2] key '${key}' is not the single-workstream 'NNN' grammar`);
  const sentence = SENTENCES[key];
  if (typeof sentence !== 'string') throw new Error(`[b45 lane2] no SENTENCES entry keyed '${key}'`);
  const actual = sha16(sentence);
  if (actual !== SHAS[key]) throw new Error(`[b45 lane2] sha16(SENTENCES['${key}']) = ${actual} but lane2-rows.json textSha16 = ${SHAS[key]}`);
  const row = ledgerRow(key);
  if (row.textSha !== SHAS[key]) throw new Error(`[b45 lane2] ledger V5-12:${key} textSha ${row.textSha} != pooled textSha16 ${SHAS[key]}`);
  if (!GAP[key]) throw new Error(`[b45 lane2] no GAP tie registered for '${key}'`);
}

/** Live ledger row for one lane row id ('NNN') in the single workstream V5-12 — read-only. */
export function ledgerRow(key) {
  const row = ledgerFor(WORKSTREAM).requirements.find((r) => String(r.id) === String(key));
  if (!row) throw new Error(`[b45 lane2] ledger ${WORKSTREAM} has no row ${key}`);
  return row;
}

/**
 * Byte-guard required by every row: the passed sentence must equal SENTENCES[key] exactly, and the
 * helper's sentence must match the lane-rows textSha16. Throws (never soft-warns).
 */
export function assertSentence(key, sentence) {
  if (SENTENCES[key] === undefined) throw new Error(`[b45 lane2] no SENTENCES entry for '${key}' (table has ${Object.keys(SENTENCES).length} entries)`);
  if (sentence !== SENTENCES[key]) {
    throw new Error(`[b45 lane2] sentence drift for '${key}': passed ${JSON.stringify(sentence)} != SENTENCES ${JSON.stringify(SENTENCES[key])}`);
  }
  if (sha16(SENTENCES[key]) !== SHAS[key]) {
    throw new Error(`[b45 lane2] sha16(SENTENCES['${key}']) ${sha16(SENTENCES[key])} != lane-rows textSha16 ${SHAS[key]}`);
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
    throw new Error(`[b45 lane2] ledger V5-12:${key} textSha ${row.textSha} != sha16(sentence) ${sha16(SENTENCES[key])}`);
  }
  if (row.textSha !== SHAS[key]) {
    throw new Error(`[b45 lane2] ledger V5-12:${key} textSha ${row.textSha} != lane-rows textSha16 ${SHAS[key]}`);
  }
  if (row.status === 'partial') {
    if (!String(row.gap ?? '').includes(GAP[key])) {
      throw new Error(`[b45 lane2] ledger gap for V5-12:${key} must still carry the directive fragment (status ${row.status})`);
    }
  } else if (row.status !== 'done') {
    throw new Error(`[b45 lane2] V5-12:${key} has unexpected ledger status ${row.status}`);
  }
  return row;
}

// it() title for one row: `[V5-b45-lane2:<NNN>] <exact master sentence> — <drive description>`.
// The sentence argument is byte-checked first (title drift = loud failure, not a silent rename).
export const title = (key, sentence, drive) => `[V5-b45-lane2:${key}] ${assertSentence(key, sentence)} — ${drive}`;
export const rowTitle = (item, sentence, drive) => title(item, sentence, drive);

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

// Recursive relPath -> sha16(content) map (canonical-state / narrow-change proofs).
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
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd, env: { ...process.env, HOME: home, ...env }, encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024, input: '',
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// provenance: the worktree commit this drive really ran on (read-only git query).
let commitCache = null;
export function worktreeCommit() {
  if (!commitCache) {
    const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 15000 });
    commitCache = r.status === 0 ? String(r.stdout).trim() : 'b45-lane2-worktree-unknown-commit';
  }
  return commitCache;
}

// ---------------------------------------------------------------- Safe Patch decision-time backup (real pre-edit manifest rows)

/**
 * Arm a real decision-time backup for `rel`: the decision-time blob under the consumer's backup
 * area plus a pre-edit row in the real manifest.jsonl the Safe Patch gate consumes. This is the
 * same manifest shape the real hook writes; the gate must find and diff against it.
 */
export function armPreEditBackup(root, rel, decisionBlob, { date = '20261221', ts = '2026-12-21T00:00:00.000Z' } = {}) {
  const manifestDir = path.join(root, '.ukit', 'storage', 'backups', date);
  fs.mkdirSync(path.dirname(path.join(manifestDir, rel)), { recursive: true });
  fs.writeFileSync(path.join(manifestDir, rel), decisionBlob);
  const manifest = path.join(manifestDir, 'manifest.jsonl');
  fs.appendFileSync(manifest, `${JSON.stringify({
    event: 'pre-edit', file: rel, rollbackPath: path.relative(root, path.join(manifestDir, rel)), timestamp: ts,
  })}\n`);
  return { manifestDir, manifest };
}

// ---------------------------------------------------------------- installed consumer (memoized once per test-file process)

let consumerTemplateCache = null;
let consumerNonce = 0;
const processScopedDirs = [];

/**
 * The installed-consumer template: a real `ukit install --tools=none` into a temp project with a
 * temp HOME — the ordinary installed outcome (install.json ledger, runtime config, runtime
 * mirrors). Memoized once per test-file process.
 */
export function consumerTemplate() {
  if (consumerTemplateCache) return consumerTemplateCache;
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'b45l2-consumer-'));
  processScopedDirs.push(base);
  const home = path.join(base, 'home');
  fs.mkdirSync(home, { recursive: true });
  const tmpl = path.join(base, 'tmpl');
  fs.mkdirSync(tmpl, { recursive: true });
  fs.writeFileSync(path.join(tmpl, 'package.json'), JSON.stringify({ name: 'b45l2-consumer' }));
  const r = runUkit(['install', '--tools=none'], { cwd: tmpl, home, timeout: 180000 });
  if (r.status !== 0) throw new Error(`ukit install failed (${r.status}): ${(r.stderr || r.stdout).slice(-500)}`);
  for (const rel of [path.join('.claude', 'ukit', '.ukit', 'install.json'), path.join('.ukit', 'storage', 'config.json')]) {
    if (!fs.existsSync(path.join(tmpl, rel))) throw new Error(`install did not produce ${rel}`);
  }
  consumerTemplateCache = { base, home, tmpl, installStdout: r.stdout };
  return consumerTemplateCache;
}

/** A fresh pristine installed consumer: the template's installed tree copied to a new project dir. */
export function spawnConsumer(name) {
  const t = consumerTemplate();
  const n = name ?? `b45l2-c${(consumerNonce += 1)}`;
  const root = path.join(t.base, n);
  fs.mkdirSync(root, { recursive: true });
  // Copy the WHOLE installed tree (managed root files like CLAUDE.md/AGENTS.md/docs included,
  // symlinks preserved) — a consumer mid-life has all of it, and a re-install must find it so.
  fs.cpSync(t.tmpl, root, { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: n }));
  return { root, home: t.home, base: t.base, name: n };
}

export const installMetaPathOf = (root) => path.join(root, '.claude', 'ukit', '.ukit', 'install.json');

/** Process-scoped cleanup for the memoized drives (called from the test files' after() hook). */
export function cleanupProcessScoped() {
  while (processScopedDirs.length) {
    try { fs.rmSync(processScopedDirs.pop(), { recursive: true, force: true }); } catch { /* already gone */ }
  }
}

// ---------------------------------------------------------------- real measured runs (memoized per test-file process)

let versionRunsCache = null;
/**
 * Real measured runs of the real UKit CLI entry point `ukit --version` (n samples, ms each), with
 * the correctness gate recorded: every run must print the worktree package version.
 */
export function measureVersionRuns(n = 3) {
  if (versionRunsCache && versionRunsCache.length >= n) return versionRunsCache.slice(0, n);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'b45l2-home-'));
  processScopedDirs.push(home);
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const t0 = hrNs();
    const r = spawnSync(process.execPath, [BIN, '--version'], { cwd: ROOT, encoding: 'utf8', timeout: 60000, env: { ...process.env, HOME: home }, input: '' });
    const ms = hrMs(t0);
    if (r.status !== 0) throw new Error(`ukit --version exited ${r.status}: ${(r.stderr || '').slice(-200)}`);
    // The real CLI prints `ukit <version>` (prefixed), not a bare version.
    const printed = String(r.stdout).trim();
    if (printed !== `ukit ${PKG_VERSION}`) throw new Error(`ukit --version printed ${printed} not "ukit ${PKG_VERSION}"`);
    out.push(ms);
  }
  versionRunsCache = out;
  return out.slice(0, n);
}

// Count real fs.readFileSync calls during a real operation (repeated-work measurement).
export async function countReadsDuring(fn) {
  const orig = fs.readFileSync;
  let reads = 0;
  fs.readFileSync = function counted(...args) { reads += 1; return orig.apply(fs, args); };
  try {
    const result = await fn();
    return { reads, result };
  } finally {
    fs.readFileSync = orig;
  }
}
