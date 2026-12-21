// Batch 40 lane 1 shared helper — Rust/native recorded evidence artifacts (V5-16, class=report).
//
// Machinery copied from tests/trace/b39/helpers-lane1.js (b39 lane 1, same workstream), adapted to
// this lane's 20 rows and the b40 pool plan
// (/Volumes/KHOA_EXTENAL/ukit-release-tmp/b40/pool-plan-b40.md, "Lane 1" table). SELF-CONTAINED:
// imports nothing from b37/b38/b39 or any other lane's helper. Conventions:
//   - one shared helper per lane; every row gets its own driving it() whose title byte-contains
//     `[V5-16:<id>]` and the exact master sentence from the pool-plan lane table;
//   - each test FIRST asserts the ledger row identity: docs/release/v5-trace/V5-16.json row
//     `textSha` equals sha256(master sentence) first 16 hex, then drives the real entry points the
//     plan names — the real scripts/bench/native-rust-trace.mjs drive (real cargo fixtures,
//     packaging + profiling legs), the real prebuilt packaging selector (src/native/prebuilds.js),
//     npm pack → installed copy, real cargo check/test matrix on fixture crates, the shipped
//     test-batches harness machinery (workers + captureResource) and the shipped native-parity bench;
//   - partial rows also byte-check the ledger `gap` text against a hard-coded directive
//     (flip-safe: `done` rows are accepted, anything else hard-errors);
//   - temp project roots are tracked and torn down; heavy child drives (native-rust-trace, npm pack,
//     native-parity) are memoized once per test-file process.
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

// Master sentences exactly as in the batch 40 pool plan lane 1 table (byte-exact, pipe/backtick-free).
export const SENTENCES = {
  "189": "Retain explicit requirement and scope references while changing runtime packaging selector and operator recovery.",
  "191": "Retain distinct source, host, or artifact provenance for evidence produced by runtime packaging selector and operator recovery.",
  "221": "[Implement Integrated native delivery] Establish the current implementation and expected effect of installed UKit, Cargo workflow, and exact release candidate.",
  "255": "Confirm affected dependents are verified before accepting correct standalone, workspace, and mixed-language project ownership on the integrated result.",
  "292": "Treat an effect claimed for managed Skills and Playbooks as open until the actual authoritative result can be observed.",
  "299": "Capture actual candidate, host or environment, inputs, and terminal result when they affect installed Rust path selects actual actionable support.",
  "300": "Verify Rust language guidance and deterministic inspection uses the actual accepted master revision and compatible source or artifact scope where relevant.",
  "328": "Record any genuinely inapplicable case for native boundary and parity with its actual scope condition.",
  "329": "Retain command, evidence owner, and exact resulting status for existing native topology, prebuilt CLI, and Node-API in the existing task record.",
  "330": "Reconcile receipt, actual result, and requested scope before finalizing native boundary and parity.",
  "331": "Capture justified eligible boundary with behavior parity and real consumer support with a direct reference to the actual observed operation.",
  "332": "Inspect real case selection and result scope before calling native boundary and parity verified.",
  "337": "Reevaluate justified eligible boundary with behavior parity and real consumer support if material inputs change before final integration.",
  "338": "Treat an effect claimed for native boundary and parity as open until the actual authoritative result can be observed.",
  "341": "[Verify Canonical transition and cleanup] Prove one validated live implementation and no superseded active fallback at the actual support level claimed by this workstream.",
  "347": "Record A27 outputs, changed caller, measured effect, and cleanup proof.",
  "348": "Verify actual caller resolution and artifact version before treating one validated live implementation and no superseded active fallback as installed-consumer evidence.",
  "349": "Link one validated live implementation and no superseded active fallback to the exact requirement it can establish and retain any genuine remaining dependency.",
  "352": "Retain command, evidence owner, and exact resulting status for real caller rewiring and managed retirement in the existing task record.",
  "353": "Reconcile receipt, actual result, and requested scope before finalizing canonical transition and cleanup.",
};

// textSha16 from the batch 40 lane1-rows.json — asserted against the live ledger row below.
export const PLAN_SHA = {
  "189": "e90d94a0c0ac084a",
  "191": "9a811da694685e06",
  "221": "72802964ebbbaf84",
  "255": "2ab9b0e290dada6d",
  "292": "b02a717603cee0f4",
  "299": "713d90bcdf8e777b",
  "300": "eedf0ef6e011c7a8",
  "328": "daf07e5d5ac09790",
  "329": "43be6d07a9bea8f7",
  "330": "9c7e3909b6d5fb17",
  "331": "76c55e44519349b3",
  "332": "945a52e885e66f00",
  "337": "96f2580ef76861f8",
  "338": "e9db47e9cb1ca8fb",
  "341": "0f07a6c63b3563e1",
  "347": "24d5903b410a1cc4",
  "348": "84ecef62cd76b426",
  "349": "dc61a5b6c9e6ba87",
  "352": "37ddfc948c7c544b",
  "353": "75da1369f14ebae4",
};

// Exact `gap` text of the live ledger row per partial row (byte-checked below; copied verbatim
// from docs/release/v5-trace/V5-16.json at b40 build time — every lane-1 gap is the full
// "Batch 23 re-triage (artifact, not n/a)" artifact demand, none truncated).
export const GAP = {
  "189": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"Requirement references attached to the change/evidence.\"",
  "191": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"Evidence records with source/host/artifact provenance fields.\"",
  "221": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"A recorded baseline describing the current implementation and the expected effect for Integrated native delivery (installed UKit, Cargo workflow, and exact release candidate), linked to the workstream's evidence.\"",
  "255": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"dependent test results on the integrated candidate\"",
  "292": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task record showing the claim open until an authoritative observed result is attached\"",
  "299": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"captured evidence record with candidate, environment, inputs and result\"",
  "300": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"verification record citing the accepted master revision and candidate scope\"",
  "328": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task-record entry with the stated content\"",
  "329": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task-record entries with command, evidence owner and status\"",
  "330": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task record reconciling receipt, result and scope\"",
  "331": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"captured evidence record with candidate, environment, inputs and result\"",
  "332": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"verification record listing selected cases and result scope\"",
  "337": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"updated verification record after material input change\"",
  "338": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task record showing the claim open until an authoritative observed result is attached\"",
  "341": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"Verification evidence (test/run output) proving one validated live implementation and no superseded active fallback for Canonical transition and cleanup, stated at the support level actually claimed.\"",
  "347": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task-record entry with the listed fields (commits/environment/timing) for the candidate\"",
  "348": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"installed-consumer evidence citing resolved caller and artifact version\"",
  "349": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"evidence record linking the proof to the requirement and remaining dependencies\"",
  "352": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task-record entries with command, evidence owner and status\"",
  "353": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task record reconciling receipt, result and scope\"",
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
  if (!row) throw new Error(`[b40 lane1] ${WS} ledger has no row ${id}`);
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
    throw new Error(`[b40 lane1] ${WS}:${id} has unexpected ledger status ${row.status}`);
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
  const home = mkTmp('b40home-');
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
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'b40parity-')); // process-scoped, untracked
  const out = path.join(outDir, 'native-parity-baseline.json');
  const r = runNode([path.join(ROOT, 'scripts', 'bench', 'native-parity.mjs'), '--runs', '2', '--out', out], { cwd: ROOT, timeout: 600000 });
  if (r.status !== 0) throw new Error(`native-parity exited ${r.status}: ${(r.stderr || r.stdout).slice(0, 600)}`);
  if (!fs.existsSync(out)) throw new Error(`native-parity wrote no artifact at ${out}`);
  parityCache = { artifact: JSON.parse(fs.readFileSync(out, 'utf8')), artifactPath: out };
  return parityCache;
}

/**
 * scripts/bench/native-rust-trace.mjs — the lane's primary named surface. Real cargo fixtures
 * (standalone / workspace / mixed) built AND tested with cargo, entry-point discovery, JS vs
 * native index builds, CPU-profiling legs and the derived decision. Run with --skip-bench so the
 * file stays within its audit budget: the bench legs are covered separately by runParityOnce and
 * the shipped bench scripts; --skip-bench is the trace script's own supported mode and its
 * artifact still records UNKNOWN for anything not measured (cold-cache runs), which is exactly
 * the recorded-evidence discipline this lane closes. Memoized once per test-file process.
 */
let traceCache = null;
export function runTraceOnce() {
  if (traceCache) return traceCache;
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'b40trace-')); // process-scoped, untracked
  const out = path.join(outDir, 'native-rust-trace.json');
  const r = runNode([path.join(ROOT, 'scripts', 'bench', 'native-rust-trace.mjs'), '--out', out, '--skip-bench', '--runs', '3'],
    { cwd: ROOT, timeout: 900000 });
  if (r.status !== 0) throw new Error(`native-rust-trace exited ${r.status}: ${(r.stderr || r.stdout).slice(0, 600)}`);
  if (!fs.existsSync(out)) throw new Error(`native-rust-trace wrote no artifact at ${out}`);
  traceCache = { artifact: JSON.parse(fs.readFileSync(out, 'utf8')), artifactPath: out };
  return traceCache;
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b40pkg-')); // process-scoped, untracked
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

// provenance: the worktree commit this drive really ran on (read-only git query).
let commitCache = null;
export function worktreeCommit() {
  if (!commitCache) {
    const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 15000 });
    commitCache = r.status === 0 ? String(r.stdout).trim() : 'b40-lane1-worktree-unknown-commit';
  }
  return commitCache;
}
