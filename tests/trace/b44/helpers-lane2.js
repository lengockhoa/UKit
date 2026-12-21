// Batch 44 lane 2 shared helper — TEST mixed lane (V5-13 x12 + V5-11 x8), class=test: the row gap
// names "No test asserts: ..." — closure = THIS lane's tests are the missing asserting tests. Each
// driving it() drives a REAL entry point (scripts/bench/speed-compare.mjs comparisonRecord /
// chooseApproach / optimizationGate gates, .claude/ukit/index/post-edit-verify.mjs,
// .claude/ukit/index/test-batches.mjs inventory/plan/affinity, real installed-consumer flows over a
// temp HOME, real updater/journal/retirement cores) and asserts every operative clause of the master
// sentence. NO registry/publish dependence: the only npm touch is a LOCAL `npm pack` of this
// worktree (no network) and injected spawnSync seams for the npm boundaries.
//
// Machinery mirrors tests/trace/b43/helpers-lane2.js (proven b43 grammar, mixed-lane contract),
// adapted to this lane's 20 rows and the b44 pool plan ("Lane 2" table). SELF-CONTAINED: imports
// nothing from b37..b43 or any other lane's helper. Runner: plain node test runner (node --test),
// so the tests import node:test / node:assert — NOT vitest. Conventions:
//   - MIXED-lane grammar: SENTENCES is keyed by the FULL item id ('V5-XX:NNN'); the driving test is
//     it(rowTitle(item, sentence, drive)) — rowTitle byte-checks the sentence against SENTENCES[item]
//     and throws on drift; title(key, ...) is the same builder for single-keyed lanes;
//   - SHAS is the textSha16 table copied from /Volumes/KHOA_EXTENAL/ukit-release-tmp/b44/lane2-rows.json;
//     module load hard-asserts sha16(SENTENCES[item]) === SHAS[item] and the LIVE ledger row's textSha
//     for all 20 keys (a drifted table must throw before any test runs);
//   - class=test rows produce NO per-row evidence artifacts (this is a normal test closure, not a
//     bench) — the assertion IS the closure;
//   - temp project roots / homes are tracked and torn down after each test; heavy per-process drives
//     (consumer install, npm pack) are memoized once per test-file process and cleaned up via
//     cleanupProcessScoped().
//
// Read-only vs the ledger: this lane only READS docs/release/v5-trace/**. The row status flip is a
// separate later stage run by the orchestrator. These tests never edit docs/release/v5-trace/**,
// scripts/**, src/** or .claude/** — they only add tests under tests/trace/b44/.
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
  buildInventory, planBatches, verifyPlan, buildAffinity, fileAffinity, priorityTiers,
  changedStems, oversizedFiles,
} from '../../../.claude/ukit/index/test-batches.mjs';
import {
  UKIT_PACKAGE_NAME, hasUkitInstalled, resolveGlobalUkitBin, readInstalledGlobalVersion,
  runInstallAfterUpdate, updateUkit, verifyInstalledPackage, isPublishedVersion,
} from '../../../src/core/update.js';
import {
  preflightUpdate, createUpdateSnapshot, restoreUpdateSnapshot, SNAPSHOT_KEEP,
} from '../../../src/core/updateSafety.js';
import {
  JOURNAL_SCHEMA_VERSION, journalPathFor, readJournal, describeInterruption,
  recordGlobalRollback, InstallJournal,
} from '../../../src/core/installJournal.js';
import {
  mergeManagedTemplate, recordFor, sectionHashes, renamesFor, MANAGED_RENAMES,
} from '../../../src/core/managedTemplateMerge.js';
import {
  retireLegacyStopHooks, formatStopRetirementReport, stripRetiredStopHooks, isRetiredUkitStopHook,
} from '../../../src/core/retireLegacyStopHooks.js';

export {
  UNKNOWN, CACHE_STATES, validateWorkload, baselineRecord, variability, capacityChanges,
  fairComparison, compareRuns, reproduce, partitionByWorkload, crossCheckClock, comparisonRow,
  reconcileInventories, compareVerifierRuns, proofParity, chooseApproach, optimizationGate,
  speedClaim, resourceRecord, captureResource, resourceClaim, repeatedWorkRecord,
  repeatedWorkClaim, comparisonRecord,
  verifyPostEdit,
  buildInventory, planBatches, verifyPlan, buildAffinity, fileAffinity, priorityTiers,
  changedStems, oversizedFiles,
  UKIT_PACKAGE_NAME, hasUkitInstalled, resolveGlobalUkitBin, readInstalledGlobalVersion,
  runInstallAfterUpdate, updateUkit, verifyInstalledPackage, isPublishedVersion,
  preflightUpdate, createUpdateSnapshot, restoreUpdateSnapshot, SNAPSHOT_KEEP,
  JOURNAL_SCHEMA_VERSION, journalPathFor, readJournal, describeInterruption, recordGlobalRollback,
  InstallJournal,
  mergeManagedTemplate, recordFor, sectionHashes, renamesFor, MANAGED_RENAMES,
  retireLegacyStopHooks, formatStopRetirementReport, stripRetiredStopHooks, isRetiredUkitStopHook,
};

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const BATCH = 'b44';
export const LANE = 2;
export const BIN = path.join(ROOT, 'bin', 'ukit');
export const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
export const POST_EDIT = path.join(ROOT, '.claude', 'ukit', 'index', 'post-edit-verify.mjs');
export const TEMPLATE_CLAUDE_MD = path.join(ROOT, 'template_project', 'CLAUDE.md');

export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);
export const sha256Hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
export const hrNs = () => Number(process.hrtime.bigint());
export const hrMs = (startNs) => Math.round((hrNs() - startNs) / 1e6);

// [GENERATED byte-exact from pool-plan-b44.md lane 2 table + lane2-rows.json + live ledgers]
export const SENTENCES = {
  'V5-13:024': 'Resolve the accepted master text and supporting acceptance conditions for V5-13 from the current task.',
  'V5-13:046': 'Record existing compatibility behavior and known legacy migration requirements.',
  'V5-13:050': 'Inspect how commands, runtime, hooks, adapters, generated assets, and tests behaves if input or capability changes between decision and execution.',
  'V5-13:051': 'Reassess the chosen change for caller and ownership inventory if it expands affected callers, supported behavior, or owner authority.',
  'V5-13:065': 'Reuse existing characterization and integration proof where credible.',
  'V5-13:068': 'Keep the owner of characterize behavior and parity responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-13:071': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps characterize behavior and parity.',
  'V5-13:082': 'Prefer the existing suitable canonical owner over new abstraction.',
  'V5-13:094': 'Use a credible measured comparison when selecting a new primitive for retained implementation and normal caller rewiring.',
  'V5-13:099': 'Keep the owner of canonical reuse and small change responsible for canonical state and permit other roles to contribute scoped evidence.',
  'V5-13:101': '[Implement Managed retirement and migration] Establish the current implementation and expected effect of updater, managed provenance, and superseded live paths.',
  'V5-13:108': 'Specify how updater, managed provenance, and superseded live paths hands off a verified result or precise outstanding prerequisite to the next real caller.',
  'V5-11:021': '[Baseline and production entry points] Identify the real supported predecessor packages, updater, npm candidate chain, runtime paths, and actual release authorization boundary.',
  'V5-11:024': 'Resolve the accepted master text and supporting acceptance conditions for V5-11 from the current task.',
  'V5-11:041': '[Implement Supported upgrade graph] Establish the current implementation and expected effect of actual installed packages, manifests, and updater.',
  'V5-11:047': 'Bound claims to actual eligible predecessor and consumer combinations.',
  'V5-11:049': 'Use the repository’s real schema and entry points for supported upgrade graph where their semantics are sufficient.',
  'V5-11:051': 'Reassess the chosen change for supported upgrade graph if it expands affected callers, supported behavior, or owner authority.',
  'V5-11:052': 'Scope supported upgrade graph to the smallest actual code or configuration change that fulfills its acceptance contract.',
  'V5-11:081': '[Implement Journal and interruption recovery] Establish the current implementation and expected effect of transaction checkpoints, idempotence, and rollback.',
};

// textSha16 from the batch 44 lane2-rows.json — asserted at module load and against the live ledger row.
export const SHAS = {
  'V5-13:024': '7c5302ebe54c2a9b',
  'V5-13:046': '50da57a86542b263',
  'V5-13:050': '9840f7282ed40b83',
  'V5-13:051': '6905680dab8ecb4b',
  'V5-13:065': '179b2b23455ed79a',
  'V5-13:068': '5d8dfe1379d8742f',
  'V5-13:071': '16f07e52f31c2f3a',
  'V5-13:082': 'bde11ca4161e26ba',
  'V5-13:094': 'db555730e6f4d52d',
  'V5-13:099': '3e8045b169e2db01',
  'V5-13:101': 'da1cf695e9a83132',
  'V5-13:108': 'bc0b74fdafb48049',
  'V5-11:021': '7233cbfbf2bf9de0',
  'V5-11:024': 'e180f380deeb4ac0',
  'V5-11:041': '4cc3a255b96d6c31',
  'V5-11:047': 'afb79cf5ca2a38a0',
  'V5-11:049': '1b210ed5330f287d',
  'V5-11:051': '50d202b05a3184c0',
  'V5-11:052': '1d1202a922acb0cc',
  'V5-11:081': 'de9a25b95a61f7ae',
};

// Flip-safe gap ties: every lane row's own recorded ledger gap begins with the no-test-asserts
// directive this lane closes. Asserted only while the row is still partial; a flipped row reads done.
export const GAP = Object.fromEntries(Object.keys(SHAS).map((item) => [item, 'No test asserts']));

// MODULE-LOAD SHA TRIPLE GUARD — throws before any test runs on any drift (helper table vs
// lane-rows sha16 vs the LIVE ledger row's own textSha).
const workstreams = [...new Set(Object.keys(SHAS).map((item) => item.split(':')[0]))];
const ledgerCache = new Map();
function ledgerFor(ws) {
  if (!ledgerCache.has(ws)) {
    ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'release', 'v5-trace', `${ws}.json`), 'utf8')));
  }
  return ledgerCache.get(ws);
}
if (Object.keys(SENTENCES).length !== 20 || Object.keys(SHAS).length !== 20 || Object.keys(GAP).length !== 20) {
  throw new Error('[b44 lane2] SENTENCES/SHAS/GAP must each hold exactly the 20 lane rows');
}
if (workstreams.sort().join(',') !== 'V5-11,V5-13') {
  throw new Error(`[b44 lane2] unexpected workstream mix: ${workstreams.join(',')}`);
}
for (const [item, sha] of Object.entries(SHAS)) {
  const sentence = SENTENCES[item];
  if (typeof sentence !== 'string') throw new Error(`[b44 lane2] no SENTENCES entry keyed '${item}'`);
  const actual = sha16(sentence);
  if (actual !== sha) throw new Error(`[b44 lane2] sha16(SENTENCES['${item}']) = ${actual} but lane2-rows.json textSha16 = ${sha}`);
  const row = ledgerRow(item);
  if (row.textSha !== sha) throw new Error(`[b44 lane2] ledger ${item} textSha ${row.textSha} != pooled textSha16 ${sha}`);
  if (!GAP[item]) throw new Error(`[b44 lane2] no GAP tie registered for '${item}'`);
}

/** Live ledger row for one mixed-lane item ('V5-XX:NNN') — read-only. */
export function ledgerRow(item) {
  const [ws, id] = String(item).split(':');
  const row = ledgerFor(ws).requirements.find((r) => String(r.id) === String(id));
  if (!row) throw new Error(`[b44 lane2] ledger ${ws} has no row ${id}`);
  return row;
}

/**
 * Byte-guard required by every row: the passed sentence must equal SENTENCES[item] exactly, and the
 * helper's sentence must match the lane-rows textSha16. Throws (never soft-warns).
 */
export function assertSentence(item, sentence) {
  if (SENTENCES[item] === undefined) throw new Error(`[b44 lane2] no SENTENCES entry for '${item}' (table has ${Object.keys(SENTENCES).length} entries)`);
  if (sentence !== SENTENCES[item]) {
    throw new Error(`[b44 lane2] sentence drift for '${item}': passed ${JSON.stringify(sentence)} != SENTENCES ${JSON.stringify(SENTENCES[item])}`);
  }
  if (sha16(SENTENCES[item]) !== SHAS[item]) {
    throw new Error(`[b44 lane2] sha16(SENTENCES['${item}']) ${sha16(SENTENCES[item])} != lane-rows textSha16 ${SHAS[item]}`);
  }
  return SENTENCES[item];
}

/**
 * Row identity against the LIVE ledger (read-only): the ledger row's textSha equals
 * sha16(master sentence) first 16 hex and the lane-rows sha. Flip-safe gap pin: a `partial` row must
 * still carry its hard-coded ledger directive; a `done` row is accepted as closed; any other status
 * hard-errors.
 */
export function expectRowIdentity(item) {
  assertSentence(item, SENTENCES[item]);
  const row = ledgerRow(item);
  if (row.textSha !== sha16(SENTENCES[item])) {
    throw new Error(`[b44 lane2] ledger ${item} textSha ${row.textSha} != sha16(sentence) ${sha16(SENTENCES[item])}`);
  }
  if (row.textSha !== SHAS[item]) {
    throw new Error(`[b44 lane2] ledger ${item} textSha ${row.textSha} != lane-rows textSha16 ${SHAS[item]}`);
  }
  if (row.status === 'partial') {
    if (!String(row.gap ?? '').includes(GAP[item])) {
      throw new Error(`[b44 lane2] ledger gap for ${item} must still carry the directive fragment (status ${row.status})`);
    }
  } else if (row.status !== 'done') {
    throw new Error(`[b44 lane2] ${item} has unexpected ledger status ${row.status}`);
  }
  return row;
}

// it() title for one row: `[V5-b44-lane2:<item>] <exact master sentence> — <drive description>`.
// The sentence argument is byte-checked first (title drift = loud failure, not a silent rename).
export const title = (key, sentence, drive) => `[V5-b44-lane2:${key}] ${assertSentence(key, sentence)} — ${drive}`;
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

// Recursive relPath -> sha16(content) map (narrow-change / canonical-state proofs).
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
    commitCache = r.status === 0 ? String(r.stdout).trim() : 'b44-lane2-worktree-unknown-commit';
  }
  return commitCache;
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
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'b44l2-consumer-'));
  processScopedDirs.push(base);
  const home = path.join(base, 'home');
  fs.mkdirSync(home, { recursive: true });
  const tmpl = path.join(base, 'tmpl');
  fs.mkdirSync(tmpl, { recursive: true });
  fs.writeFileSync(path.join(tmpl, 'package.json'), JSON.stringify({ name: 'b44l2-consumer' }));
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
  const n = name ?? `b44l2-c${(consumerNonce += 1)}`;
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

// ---------------------------------------------------------------- packed candidate (memoized once per test-file process; LOCAL npm pack, no registry)

let packedCache = null;
/**
 * The candidate package: a real `npm pack` of THIS worktree (local, no registry) + tar extraction.
 * Verifies the package ships the update-graph surfaces (bin/ukit, package.json, managed template).
 */
export function packedPackageRoot() {
  if (packedCache) return packedCache;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b44l2pkg-'));
  processScopedDirs.push(dir);
  const packed = spawnSync('npm', ['pack', '--pack-destination', dir], { cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 16 * 1024 * 1024 });
  if (packed.status !== 0) throw new Error(`npm pack failed (exit ${packed.status}): ${String(packed.stderr).slice(-400)}`);
  const tgzName = String(packed.stdout).trim().split('\n').pop();
  if (!/\.tgz$/.test(tgzName)) throw new Error(`npm pack produced no tarball (got: ${tgzName})`);
  const untar = spawnSync('tar', ['-xzf', path.join(dir, tgzName), '-C', dir], { encoding: 'utf8', timeout: 120000 });
  if (untar.status !== 0) throw new Error(`tar -xzf failed (exit ${untar.status}): ${String(untar.stderr).slice(-400)}`);
  const pkg = path.join(dir, 'package');
  for (const rel of ['bin/ukit', 'package.json']) {
    if (!fs.existsSync(path.join(pkg, rel))) throw new Error(`the packed package does not ship ${rel}`);
  }
  const pkgJson = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8'));
  packedCache = { pkg, pkgJson, shipsTemplate: fs.existsSync(path.join(pkg, 'template_project', 'CLAUDE.md')), tarball: path.join(dir, tgzName) };
  return packedCache;
}

/**
 * A REAL installed-candidate consumer: `node <candidate>/bin/ukit install --tools=none` over a temp
 * project + temp HOME, where <candidate> is the packed package copy when it ships the templates,
 * else this worktree's own CLI (both are real UKit CLI drives; no registry anywhere).
 */
export function candidateInstallConsumer(name) {
  const packed = packedPackageRoot();
  const bin = packed.shipsTemplate ? path.join(packed.pkg, 'bin', 'ukit') : BIN;
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'b44l2-cand-'));
  processScopedDirs.push(base);
  const home = path.join(base, 'home');
  fs.mkdirSync(home, { recursive: true });
  const root = path.join(base, name ?? 'cand-consumer');
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: name ?? 'cand-consumer' }));
  const r = spawnSync(process.execPath, [bin, 'install', '--tools=none'], {
    cwd: root, env: { ...process.env, HOME: home }, encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024, input: '',
  });
  if (r.status !== 0) throw new Error(`candidate install failed (${r.status}): ${(r.stderr || r.stdout).slice(-500)}`);
  if (!fs.existsSync(installMetaPathOf(root))) throw new Error('candidate install produced no install.json ledger');
  return { root, home, bin, usedPackedBin: packed.shipsTemplate };
}

/**
 * The candidate laid out EXACTLY as `npm install -g` would place it: <globalRoot>/node_modules/
 * @ngockhoale/ukit — a real global-root layout built from the local pack (no registry).
 */
export function candidateGlobalRoot() {
  const packed = packedPackageRoot();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'b44l2-groot-'));
  processScopedDirs.push(base);
  const root = path.join(base, 'node_modules', ...UKIT_PACKAGE_NAME.split('/'));
  fs.cpSync(packed.pkg, root, { recursive: true });
  // A real `npm install -g` also leaves npm's hidden lockfile next to node_modules — the integrity
  // source verifyInstalledPackage reads. Pair it with the injected registry dist for this version.
  const globalRoot = path.join(base, 'node_modules');
  fs.writeFileSync(path.join(globalRoot, '.package-lock.json'), `${JSON.stringify({
    name: 'b44l2-global-root', lockfileVersion: 3,
    packages: { [`node_modules/${UKIT_PACKAGE_NAME}`]: { version: PKG_VERSION, integrity: `sha512-b44l2-${PKG_VERSION}` } },
  }, null, 2)}\n`);
  return { base, globalRoot, pkgDir: root, binPath: path.join(root, 'bin', 'ukit') };
}

// ---------------------------------------------------------------- injected npm boundary (registry-free drives of the updater core)

/**
 * A spawnSync seam for spawnNpm(): answers `npm root -g`, `npm view ...` and `npm install ...`
 * from injected values and RECORDS every call (argv captured for the candidate-chain assertions).
 * POSIX npm invocations pass command='npm'; the win32 cmd.exe wrapper is unwrapped for assertions.
 */
export function fakeNpm({ globalRoot = null, view = null, installStatus = 0 } = {}) {
  const calls = [];
  const fn = (command, args) => {
    let argv = [...args];
    if (command !== 'npm' && argv[0] === '/d' && typeof argv[argv.length - 1] === 'string') {
      argv = String(argv[argv.length - 1]).split(/\s+/).slice(1);
    }
    calls.push({ command, argv });
    const sub = argv[0];
    if (sub === 'root') {
      if (!globalRoot) return { status: 1, stdout: '', stderr: 'npm root failed (injected)' };
      return { status: 0, stdout: `${globalRoot}\n`, stderr: '' };
    }
    if (sub === 'view') {
      if (typeof view === 'string') {
        // A published version string: answer the two real query shapes the updater cores use —
        // `npm view <pkg>@<v> dist.integrity dist.shasum --json` (registryDist) and
        // `npm view <pkg>@<v> version` (isPublishedVersion).
        if (argv.includes('dist.integrity')) {
          return { status: 0, stdout: `${JSON.stringify({ 'dist.integrity': `sha512-b44l2-${view}`, 'dist.shasum': `shasum-b44l2-${view}` })}\n`, stderr: '' };
        }
        return { status: 0, stdout: `${view}\n`, stderr: '' };
      }
      return view ?? { status: 1, stdout: '', stderr: 'offline (injected)' };
    }
    if (sub === 'install') return { status: installStatus, stdout: '', stderr: '' };
    return { status: 0, stdout: '', stderr: '' };
  };
  fn.calls = calls;
  return fn;
}

// ---------------------------------------------------------------- real measured runs (memoized per test-file process)

let versionRunsCache = null;
/**
 * Real measured runs of the real UKit CLI entry point `ukit --version` (n samples, ms each), with
 * the correctness gate recorded: every run must print the worktree package version.
 */
export function measureVersionRuns(n = 3) {
  if (versionRunsCache && versionRunsCache.length >= n) return versionRunsCache.slice(0, n);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'b44l2-home-'));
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
