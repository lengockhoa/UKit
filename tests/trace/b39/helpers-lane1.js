// Batch 39 lane 1 shared helper — Rust/native recorded evidence artifacts (V5-16, class=report).
//
// Machinery copied from tests/trace/b38/helpers-lane1.js (b38 lane 1, same workstream), adapted to
// this lane's 20 rows and the b39 pool plan
// (/Volumes/KHOA_EXTENAL/ukit-release-tmp/b39/pool-plan-b39.md, "Lane 1" table). SELF-CONTAINED:
// imports nothing from b37/b38 or any other lane's helper. Conventions:
//   - one shared helper per lane; every row gets its own driving it() whose title byte-contains
//     `[V5-16:<id>]` and the exact master sentence from the pool-plan lane table;
//   - each test FIRST asserts the ledger row identity: docs/release/v5-trace/V5-16.json row
//     `textSha` equals sha256(master sentence) first 16 hex, then drives the real entry points the
//     plan names — the real prebuilt packaging selector (src/native/prebuilds.js), npm pack →
//     installed copy, real cargo fixtures/metadata/check matrix, the shipped test-batches harness
//     machinery and its captureResource scheduling record, the shipped native-parity bench;
//   - partial rows also byte-check the ledger `gap` text against a hard-coded directive
//     (flip-safe: `done` rows are accepted, anything else hard-errors);
//   - temp project roots are tracked and torn down; heavy child drives (npm pack, native-parity)
//     are memoized once per test-file process.
//
// Read-only vs the ledger: this lane only READS docs/release/**; the row status flip is a
// separate later stage run by the orchestrator. These tests never edit docs/**, scripts/** or src/**.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { prebuildKeyFor, installNativePrebuild, NATIVE_TARGETS, findTarget, binaryNameFor } from '../../../src/native/prebuilds.js';
import {
  addEvidence, recordDecision, readPlan, setPlan, setPlanBlocker, updateMilestone,
} from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { captureResource } from '../../../scripts/bench/speed-compare.mjs';
import { collect as intelCollect } from '../../../template_project/.claude/ukit/index/project-intel.mjs';
import { deriveVerificationPlan, deriveCargoCommands } from '../../../template_project/.claude/ukit/index/verification-plan.mjs';
import {
  buildInventory, planBatches, verifyPlan, loadProjectConfig, resolveBudgets, classifyFile,
} from '../../../.claude/ukit/index/test-batches.mjs';

export {
  installNativePrebuild, prebuildKeyFor, NATIVE_TARGETS, findTarget, binaryNameFor,
  captureResource, buildInventory, planBatches, verifyPlan, loadProjectConfig, resolveBudgets, classifyFile,
  intelCollect, deriveVerificationPlan, deriveCargoCommands,
};
// Canonical mission plan APIs, re-exported so rows record real evidence/decisions in the real store.
export const addEvidenceOf = addEvidence;
export { recordDecision, readPlan, setPlan, setPlanBlocker, updateMilestone };

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const WS = 'V5-16';

// Master sentences exactly as in the batch 39 pool plan lane 1 table (byte-exact, pipe/backtick-free).
export const SENTENCES = {
  '159': 'Retain explicit requirement and scope references while changing real caller rewiring and managed retirement.',
  '175': 'Identify the canonical evidence producer for prebuilt npm matrix and keep diagnostic observations linked to that producer.',
  '176': 'Keep enough exact evidence for another authorized session to continue prebuilt npm matrix from current state.',
  '181': '[Implement Missing target and failure diagnosis] Establish the current implementation and expected effect of runtime packaging selector and operator recovery.',
  '195': 'Verify which component owns the persistent or externally visible effect along runtime packaging selector and operator recovery.',
  '201': '[Implement Test performance engineering] Establish the current implementation and expected effect of deterministic native tests, harness, and measured resource scheduling.',
  '213': 'Record the actual trigger, input representation, return value, and side effects that affect test performance engineering.',
  '220': 'Retain explicit requirement and scope references while changing deterministic native tests, harness, and measured resource scheduling.',
  '241': '[Verify Real project and workspace discovery] Prove correct standalone, workspace, and mixed-language project ownership at the actual support level claimed by this workstream.',
  '253': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect correct standalone, workspace, and mixed-language project ownership.',
  '258': 'Verify that logs, plans, or unsupported predictions are not used in place of correct standalone, workspace, and mixed-language project ownership.',
  '259': 'Distinguish supported live observation from controlled replay when reporting correct standalone, workspace, and mixed-language project ownership.',
  '261': '[Verify Focused developer checks and final gates] Prove quick correct Cargo feedback and applicable integrated coverage at the actual support level claimed by this workstream.',
  '269': 'Treat an effect claimed for focused developer checks and final gates as open until the actual authoritative result can be observed.',
  '276': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect quick correct Cargo feedback and applicable integrated coverage.',
  '277': 'Verify target, feature, profile, and relevant dependent verification uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  '289': 'Recheck accepted proof for Rust language guidance and deterministic inspection after a corrective change instead of reusing a result invalidated by that change.',
  '296': 'Keep a missing authentic observation for managed Skills and Playbooks visible with an exact prerequisite rather than recording a pass.',
  '301': '[Verify End-to-end hotspot profiling] Prove measured bottleneck beyond isolated microbenchmark at the actual support level claimed by this workstream.',
  '321': '[Verify Native boundary and parity] Prove justified eligible boundary with behavior parity and real consumer support at the actual support level claimed by this workstream.',
};

// textSha16 from the batch 39 lane1-rows.json — asserted against the live ledger row below.
export const PLAN_SHA = {
  '159': 'f27f4183d241ebef', '175': '522865fcc736c62c', '176': '980851eb0ccb38f3', '181': '5e64b382e066360c',
  '195': '2bb4ab1634b68ca7', '201': '293c40bdf4b1ae5f', '213': '0916b83707a0ebf5', '220': '7934de283344a95c',
  '241': '3d1a9ca56b42bb7b', '253': '5b7778a1ec5460cd', '258': '61cf9e907a6b0ac2', '259': 'd9f7557c26f71aed',
  '261': 'a8b03a220b81fddf', '269': 'c974b3a6f6a2590e', '276': '37eb7ac0c12688e0', '277': '318d5a6804c2cf89',
  '289': '148059c0b6ab2c53', '296': '41fc34ca714f5ff4', '301': 'd417ad5b3ac145ff', '321': 'de38a0c630529f43',
};

// Exact `gap` text of the live ledger row per partial row (byte-checked below; copied verbatim
// from docs/release/v5-trace/V5-16.json at b39 build time — every lane-1 gap is the full
// "Batch 23 re-triage (artifact, not n/a)" artifact demand, none truncated).
export const GAP = {
  '159': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Requirement references attached to the change/evidence."',
  '175': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Evidence records linked to their canonical producer."',
  '176': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Persisted state/evidence enabling resume from another session."',
  '181': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "A recorded baseline describing the current implementation and the expected effect for Missing target and failure diagnosis (runtime packaging selector and operator recovery), linked to the workstream\'s evidence."',
  '195': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "A recorded owner-component mapping for the persistent/externally visible effects of runtime packaging selector and operator recovery, backed by code references or tests."',
  '201': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "A recorded baseline describing the current implementation and the expected effect for Test performance engineering (deterministic native tests, harness, and measured resource scheduling), linked to the workstream\'s evidence."',
  '213': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "recorded trace of trigger/input/return/side effects in the task evidence"',
  '220': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "commits/task record linking each change to its requirement ID and scope"',
  '241': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Verification evidence (test/run output) proving correct standalone, workspace, and mixed-language project ownership for Real project and workspace discovery, stated at the support level actually claimed."',
  '253': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "captured evidence record with candidate, environment, inputs and result"',
  '258': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "observed-run evidence (not logs or plans) backing the claim"',
  '259': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "evidence report with live vs replay/fixture labels"',
  '261': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Verification evidence (test/run output) proving quick correct Cargo feedback and applicable integrated coverage for Focused developer checks and final gates, stated at the support level actually claimed."',
  '269': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "task record showing the claim open until an authoritative observed result is attached"',
  '276': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "captured evidence record with candidate, environment, inputs and result"',
  '277': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "verification record citing the accepted master revision and candidate scope"',
  '289': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "re-run verification logs after the corrective change"',
  '296': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "task record entry listing the missing observation and its prerequisite"',
  '301': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Verification evidence (test/run output) proving measured bottleneck beyond isolated microbenchmark for End-to-end hotspot profiling, stated at the support level actually claimed."',
  '321': 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Verification evidence (test/run output) proving justified eligible boundary with behavior parity and real consumer support for Native boundary and parity, stated at the support level actually claimed."',
};

export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);
export const sha256File = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');
export const sha256Bytes = (b) => createHash('sha256').update(b).digest('hex');

let ledgerCache = null;
function ledger() {
  if (!ledgerCache) ledgerCache = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'release', 'v5-trace', `${WS}.json`), 'utf8'));
  return ledgerCache;
}

// Live ledger row for one workstream item (ids are the 3-digit strings inside V5-16.json).
export function ledgerRow(id) {
  const row = ledger().requirements.find((r) => String(r.id) === String(id));
  if (!row) throw new Error(`[b39 lane1] ${WS} ledger has no row ${id}`);
  return row;
}

/**
 * (a) of every row: the ledger row's textSha equals sha256(master sentence) first 16 hex.
 * Also cross-checks the lane-rows sha so a drift on either side fails loudly, and asserts the
 * it() title carries the id prefix + the exact master sentence (b of every row).
 * Flip-safe gap pin (c): a `partial` row must still contain its hard-coded ledger directive;
 * a `done` row is accepted as closed; any other status hard-errors.
 */
export function expectRowIdentity(expect, id, titleText) {
  const row = ledgerRow(id);
  expect(row.textSha).toBe(sha16(SENTENCES[id]));
  expect(row.textSha).toBe(PLAN_SHA[id]);
  expect(sha16(SENTENCES[id])).toBe(PLAN_SHA[id]);
  if (titleText !== undefined) {
    expect(titleText).toContain(`[${WS}:${id}]`);
    expect(titleText).toContain(SENTENCES[id]);
  }
  if (row.status === 'partial') {
    expect(row.gap, `ledger gap for ${id} must still carry the directive fragment`).toContain(GAP[id]);
  } else if (row.status !== 'done') {
    throw new Error(`[b39 lane1] ${WS}:${id} has unexpected ledger status ${row.status}`);
  }
  return row;
}

// it() title for one row: `[V5-16:<id>] <exact master sentence> — <drive description>`.
export const title = (id, drive) => `[${WS}:${id}] ${SENTENCES[id]} — ${drive}`;

// ---------------------------------------------------------------- temp roots / homes

const tracked = [];
export function trackDir(d) { tracked.push(d); return d; }
export function mkTmp(tag) { return trackDir(fs.mkdtempSync(path.join(os.tmpdir(), tag))); }
export function mkHome() {
  const home = mkTmp('b39home-');
  fs.mkdirSync(path.join(home, 'Documents'), { recursive: true });
  return home;
}
export function teardownSharedDrives() {
  while (tracked.length) {
    try { fs.rmSync(tracked.pop(), { recursive: true, force: true }); } catch { /* already gone */ }
  }
}

// ---------------------------------------------------------------- mission store seeding

export const MID = 'M-1';

// Minimal real mission store: the active.json the runtime itself reads. The mission plan APIs
// (setPlan/recordDecision/readPlan) then write their own canonical files from real events.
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

const readJsonlTolerant = (file) => (fs.existsSync(file)
  ? fs.readFileSync(file, 'utf8').split('\n').map((l) => {
    const s = l.trim();
    if (!s) return null;
    try { return JSON.parse(s); } catch { return null; }
  }).filter(Boolean)
  : []);

export function readMissionEvents(root, missionId = MID) {
  return readJsonlTolerant(eventsFileOf(root, missionId));
}

export function walkFiles(dir, rel = '') {
  let out = [];
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const rp = `${rel}${e.name}`;
    if (e.isDirectory()) out = out.concat(walkFiles(path.join(dir, e.name), `${rp}/`));
    else out.push(rp);
  }
  return out;
}

// Byte snapshot of a whole directory tree: relative path -> sha256. Proves a drive really
// changed persisted bytes (side effects) or left a read-only surface untouched.
export function snapshotHashes(dirs) {
  const snap = {};
  for (const d of dirs) {
    for (const rel of walkFiles(d)) snap[`${d}::${rel}`] = sha256File(path.join(d, rel));
  }
  return snap;
}

// Fingerprint of one fixture tree: sorted relPath -> sha256 of its bytes. The exact-evidence
// identity another authorized session re-derives to resume from current state.
export function treeFingerprint(root) {
  const rels = walkFiles(root).sort();
  return {
    fileCount: rels.length,
    files: Object.fromEntries(rels.map((rel) => [rel, sha256File(path.join(root, rel))])),
    treeSha256: sha256Bytes(JSON.stringify(rels.map((rel) => [rel, sha256File(path.join(root, rel))]))),
  };
}

// ---------------------------------------------------------------- fixture builders (real cargo trees)

const lib = (fn) => `pub fn ${fn}() -> u32 { 1 }\n#[cfg(test)]\nmod tests { #[test] fn works() { assert_eq!(super::${fn}(), 1); } }\n`;

const put = (root, rel, body) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), body);
};
export { put };

/** Real cargo workspace: two member crates, one dependent on the other (real Cargo.lock after build). */
export function buildWorkspaceFixture(root) {
  put(root, 'Cargo.toml', '[workspace]\nmembers = ["crates/core-lib", "crates/cli-app"]\nresolver = "2"\n');
  put(root, 'crates/core-lib/Cargo.toml', '[package]\nname = "core-lib"\nversion = "0.1.0"\nedition = "2021"\n');
  put(root, 'crates/core-lib/src/lib.rs', 'pub mod parser;\n');
  put(root, 'crates/core-lib/src/parser.rs', lib('parse'));
  put(root, 'crates/cli-app/Cargo.toml', '[package]\nname = "cli-app"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\ncore-lib = { path = "../core-lib" }\n');
  put(root, 'crates/cli-app/src/main.rs', 'fn main() { println!("{}", core_lib::parser::parse()); }\n');
  put(root, 'crates/cli-app/src/args.rs', lib('args'));
  return root;
}

/** Standalone crate with lib + bin + integration test. */
export function buildStandaloneFixture(root) {
  put(root, 'Cargo.toml', '[package]\nname = "solo"\nversion = "0.1.0"\nedition = "2021"\n');
  put(root, 'src/lib.rs', 'pub mod parser;\n' + lib('top'));
  put(root, 'src/parser.rs', lib('parse'));
  put(root, 'src/main.rs', 'fn main() { println!("{}", solo::parser::parse()); }\n');
  put(root, 'tests/api.rs', '#[test]\nfn api() { assert_eq!(solo::parser::parse(), 1); }\n');
  return root;
}

/** Mixed-language repo: package.json + JS sources + a nested cargo crate under native/. */
export function buildMixedFixture(root) {
  put(root, 'package.json', JSON.stringify({ name: 'mixed-demo', version: '1.0.0', main: 'src/index.js', scripts: { test: 'vitest run' } }, null, 2));
  put(root, 'src/index.js', 'export const answer = 42;\n');
  put(root, 'native/Cargo.toml', '[package]\nname = "fastcore"\nversion = "0.1.0"\nedition = "2021"\n');
  put(root, 'native/src/lib.rs', 'pub mod hash;\n');
  put(root, 'native/src/hash.rs', lib('h'));
  return root;
}

/** Crate whose code is gated behind a declared cargo feature (for the feature/profile checks). */
export function buildFeatureFixture(root) {
  put(root, 'Cargo.toml', '[package]\nname = "featd"\nversion = "0.1.0"\nedition = "2021"\n\n[features]\nextended = []\n');
  put(root, 'src/lib.rs', 'pub fn base() -> u32 { 1 }\n\n#[cfg(feature = "extended")]\npub fn extended() -> u32 { 2 }\n\n#[cfg(test)]\nmod tests {\n  #[test] fn base_works() { assert_eq!(super::base(), 1); }\n  #[cfg(feature = "extended")]\n  #[test] fn extended_works() { assert_eq!(super::extended(), 2); }\n}\n');
  return root;
}

/** JS tree with enough comment-heavy real content that the parse/strip lanes do measurable work. */
export function buildJsWorkloadFixture(root, modules = 120) {
  const commentBlock = (i) => {
    const lines = [];
    for (let c = 0; c < 14; c += 1) lines.push(`// module ${i} note ${c}: the quick parser skips this prose while hashing the lane content.`);
    return `${lines.join('\n')}\n`;
  };
  for (let i = 0; i < modules; i += 1) {
    const body = [
      commentBlock(i),
      `/* block doc ${i}: string-aware strip must remove this too */`,
      `export const tag${i} = 'm${i}';`,
      `export function compute${i}(a) { return a * ${i + 1} + tag${i}.length; }`,
      `export function helper${i}(xs) { return xs.map((x) => compute${i}(x)).filter((v) => v > 0).join(','); }`,
      `export class Sink${i} { constructor() { this.n = ${i}; } add(v) { this.n += compute${i}(v); return this.n; } }`,
    ].join('\n');
    put(root, `src/mod${String(i).padStart(3, '0')}.js`, `${body}\n`);
  }
  put(root, 'package.json', JSON.stringify({ name: 'js-workload', version: '1.0.0', private: true }, null, 2));
  return root;
}

export { lib };

// Real repos are git repos; project-intel and the index discovery list files through git.
export function gitInit(root) {
  const sh = (args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  sh(['init', '-q']);
  sh(['add', '-A']);
  return root;
}

// ---------------------------------------------------------------- child-process drives

export function runNode(args, { cwd, env = {}, timeout = 120000, input } = {}) {
  const r = spawnSync('node', args, {
    cwd, env: { ...process.env, ...env }, encoding: 'utf8', timeout, maxBuffer: 256 * 1024 * 1024, input,
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

export function runCargo(args, { cwd, timeout = 300000 } = {}) {
  const r = spawnSync('cargo', args, { cwd, encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

/** Real cargo metadata (the discovery entry point the shipped rust guidance names). */
export function cargoMetadata(root, manifestPath) {
  const args = ['metadata', '--format-version', '1', '--no-deps'];
  if (manifestPath) args.push('--manifest-path', manifestPath);
  const r = runCargo(args, { cwd: root });
  if (r.status !== 0) throw new Error(`cargo metadata failed: ${r.stderr.slice(0, 400)}`);
  return JSON.parse(r.stdout);
}

// ---------------------------------------------------------------- heavy memoized drives

let nativeBinCache = null;
/**
 * The real prebuilt ukit-native binary for this host (prebuilds/<key>/ukit-native), resolved
 * with the shipped key builder (src/native/prebuilds.js prebuildKeyFor — libc-aware on linux).
 */
export function nativeBin() {
  if (nativeBinCache !== null) return nativeBinCache;
  const exe = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
  const key = prebuildKeyFor();
  const bin = key ? path.join(ROOT, 'prebuilds', key, exe) : null;
  nativeBinCache = bin && fs.existsSync(bin) ? bin : null;
  return nativeBinCache;
}

/**
 * scripts/bench/native-parity.mjs over the shipped parity fixture (native discover vs the JS
 * discoverProjectFiles path). Heavy: memoized once per test-file process; artifact dir
 * untracked (later rows in the same file must still read the memoized artifact).
 */
let parityCache = null;
export function runParityOnce() {
  if (parityCache) return parityCache;
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'b39parity-')); // process-scoped, untracked
  const out = path.join(outDir, 'native-parity-baseline.json');
  const r = runNode([path.join(ROOT, 'scripts', 'bench', 'native-parity.mjs'), '--runs', '2', '--out', out], { cwd: ROOT, timeout: 600000 });
  if (r.status !== 0) throw new Error(`native-parity exited ${r.status}: ${(r.stderr || r.stdout).slice(0, 600)}`);
  if (!fs.existsSync(out)) throw new Error(`native-parity wrote no artifact at ${out}`);
  parityCache = { artifact: JSON.parse(fs.readFileSync(out, 'utf8')), artifactPath: out };
  return parityCache;
}

/**
 * The ordinary installed package path for the prebuilt npm matrix rows: the REAL packaging step —
 * `npm pack` over this repo, `tar -xzf` the produced tarball, and use the extracted tree as the
 * package root. Memoized once per test-file process; the tmpdir is intentionally NOT registered
 * with teardownSharedDrives (a later row must still read the memoized package).
 */
let installedPkgCache = null;
export function installedPackageRoot() {
  if (installedPkgCache) return installedPkgCache;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b39pkg-')); // process-scoped, untracked
  const packed = spawnSync('npm', ['pack', '--pack-destination', dir], { cwd: ROOT, encoding: 'utf8', timeout: 180000, maxBuffer: 16 * 1024 * 1024 });
  if (packed.status !== 0) throw new Error(`npm pack failed (exit ${packed.status}): ${String(packed.stderr).slice(-400)}`);
  const tgzName = String(packed.stdout).trim().split('\n').pop();
  if (!/\.tgz$/.test(tgzName)) throw new Error(`npm pack produced no tarball (got: ${tgzName})`);
  const untar = spawnSync('tar', ['-xzf', path.join(dir, tgzName), '-C', dir], { encoding: 'utf8', timeout: 120000 });
  if (untar.status !== 0) throw new Error(`tar -xzf failed (exit ${untar.status}): ${String(untar.stderr).slice(-400)}`);
  const pkg = path.join(dir, 'package');
  for (const rel of ['src/native/prebuilds.js', 'prebuilds/manifest.json', 'prebuilds/SHA256SUMS']) {
    if (!fs.existsSync(path.join(pkg, rel))) throw new Error(`the packed package does not ship ${rel}`);
  }
  installedPkgCache = pkg;
  return installedPkgCache;
}

// ---------------------------------------------------------------- the real profiling leg

// The classification of scripts/bench/native-rust-trace.mjs §3 (its profile() machinery),
// applied to a --cpu-prof drive of the real index build so the recorded observations are the
// same measurements the shipped profiler produces.
const REFERENCE_FN_TO_OP = { stripCommentsStringAware: 'strip', discoverProjectFiles: 'discover', scanContentLane: 'grep' };

function classifyFrame(cf, repo) {
  const fn = cf.functionName || '';
  if (/^\((idle|garbage collector|program|root)\)$/.test(fn)) return 'runtime-idle-gc';
  if (/^node:(fs|internal\/fs)/.test(cf.url) || /^(read|readFile|readFileSync|readdir|readdirSync|stat|statSync|lstatSync|openSync|closeSync|spawnSync)$/.test(fn)) return 'fs-io';
  if (/crypto|hash/.test(cf.url) || /^(discoverProjectFiles|stripCommentsStringAware|scanContentLane|hashFileStreamed)$/.test(fn)) return 'native-op-js-path';
  void repo;
  return 'js-cpu';
}

/**
 * CPU-profile one real `build-index.mjs --root <fixture>` child (the trace script's profiling
 * leg shape) and return { cpuprofilePath, totalSampledMs, categoryShare, topBusyFrame,
 * topFrames, nativeOpInclusiveMs, symbols, imports, fileCount }.
 */
export function profileIndexBuild(fixtureRoot, profDir, { env = {} } = {}) {
  fs.mkdirSync(profDir, { recursive: true });
  const r = runNode(['--cpu-prof', '--cpu-prof-dir', profDir, path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'build-index.mjs'), '--root', fixtureRoot],
    { cwd: fixtureRoot, env: { UKIT_NATIVE: '0', ...env }, timeout: 300000 });
  if (r.status !== 0) throw new Error(`profiled index build exited ${r.status}: ${(r.stderr || r.stdout).slice(0, 400)}`);
  const profFile = fs.readdirSync(profDir).find((n) => n.endsWith('.cpuprofile'));
  if (!profFile) throw new Error('no .cpuprofile artifact written by the profiling leg');
  const profPath = path.join(profDir, profFile);
  const p = JSON.parse(fs.readFileSync(profPath, 'utf8'));
  const byId = new Map(p.nodes.map((n) => [n.id, n]));
  const self = new Map();
  p.samples.forEach((id, i) => {
    const cf = byId.get(id).callFrame;
    const key = `${cf.functionName || '(anonymous)'} ${cf.url ? path.relative(ROOT, cf.url.replace(/^file:\/\//, '')) || cf.url : ''}:${cf.lineNumber + 1}`;
    const cat = classifyFrame(cf, ROOT);
    const cur = self.get(key) ?? { ms: 0, category: cat };
    cur.ms += p.timeDeltas[i] / 1000;
    self.set(key, cur);
  });
  const children = new Map(p.nodes.map((n) => [n.id, n.children ?? []]));
  const selfById = new Map();
  p.samples.forEach((id, i) => selfById.set(id, (selfById.get(id) ?? 0) + p.timeDeltas[i] / 1000));
  const incl = (id) => (selfById.get(id) ?? 0) + (children.get(id) ?? []).reduce((a, c) => a + incl(c), 0);
  const nativeOpInclusiveMs = {};
  for (const n of p.nodes) {
    const op = REFERENCE_FN_TO_OP[n.callFrame.functionName];
    if (op) nativeOpInclusiveMs[op] = +((nativeOpInclusiveMs[op] ?? 0) + incl(n.id)).toFixed(1);
  }
  const total = [...self.values()].reduce((a, v) => a + v.ms, 0);
  const cats = {};
  for (const v of self.values()) cats[v.category] = (cats[v.category] ?? 0) + v.ms;
  const frames = [...self].map(([frame, v]) => ({ frame, selfMs: +v.ms.toFixed(1), category: v.category })).sort((a, b) => b.selfMs - a.selfMs);
  const busy = frames.filter((x) => x.category !== 'runtime-idle-gc');
  const stat = (out, k) => Number((new RegExp(`^${k}: (\\d+)`, 'm').exec(out) || [])[1] ?? NaN);
  return {
    cpuprofilePath: profPath,
    totalSampledMs: +total.toFixed(1),
    categoryShare: Object.fromEntries(Object.entries(cats).map(([k, v]) => [k, +(v / total).toFixed(3)])),
    topFrames: frames.slice(0, 12),
    topBusyFrame: busy[0] ?? null,
    nativeOpInclusiveMs,
    symbols: stat(r.stdout, 'symbols'),
    imports: stat(r.stdout, 'imports'),
    fileCount: walkFiles(fixtureRoot).filter((rel) => rel.endsWith('.js')).length,
    buildStdout: r.stdout,
  };
}

// provenance: the worktree commit this drive really ran on (read-only git query).
let commitCache = null;
export function worktreeCommit() {
  if (!commitCache) {
    const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 15000 });
    commitCache = r.status === 0 ? String(r.stdout).trim() : 'b39-lane1-worktree-unknown-commit';
  }
  return commitCache;
}
