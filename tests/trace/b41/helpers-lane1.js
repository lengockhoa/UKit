// Batch 41 lane 1 shared helper — Rust/native recorded evidence artifacts (V5-16, class=report).
//
// Machinery copied from tests/trace/b40/helpers-lane1.js (proven b40 lane 1, same workstream), adapted to
// this lane's 20 rows and the b41 pool plan ("Lane 1" table). SELF-CONTAINED: imports nothing from
// b37/b38/b39/b40 or any other lane's helper. Runner: these files run under the plain node test runner
// (node --test), so the tests import node:test / node:assert — NOT vitest (vitest's test API throws
// outside its own runner, verified by tests/trace/b41-probe/). Conventions:
//   - one shared helper per lane; every row gets its own driving it() whose title byte-contains
//     `[V5-16:<id>]` and the exact master sentence from the pool-plan lane table;
//   - SENTENCES is keyed by the 3-digit row id (single-workstream lane grammar: it(title('NNN', …)));
//     title(id, sentence, drive) byte-checks sentence against SENTENCES[id] and throws on drift;
//   - each test FIRST calls assertSentence (byte-guard: string equality + sha16 vs the lane-rows
//     textSha16) and expectRowIdentity (live ledger row identity + flip-safe gap tie), then drives the
//     real entry points the plan names — the real scripts/bench/native-rust-trace.mjs drive (real cargo
//     fixtures, packaging + profiling legs), the real prebuilt packaging selector (src/native/prebuilds.js),
//     npm pack → installed copy, real cargo check/test matrix on fixture crates, the shipped native-parity
//     bench and the real mission store;
//   - class=report closure: every row WRITES its recorded evidence artifact into the worktree
//     docs/release/evidence/ tree (writeEvidence) with content produced by the real drive of THIS run,
//     then reads it back (readEvidence: exists + parses) and asserts every clause of the master sentence
//     on that recorded content;
//   - partial rows also byte-check the ledger `gap` text against a hard-coded directive
//     (flip-safe: `done` rows are accepted, anything else hard-errors);
//   - temp project roots are tracked and torn down; heavy child drives (native-rust-trace, npm pack,
//     native-parity) are memoized once per test-file process.
//
// Read-only vs the ledger: this lane only READS docs/release/v5-trace/**; the row status flip is a
// separate later stage run by the orchestrator. These tests never edit docs/release/v5-trace/**,
// scripts/** or src/** — they only add their own recorded evidence artifacts under docs/release/evidence/.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { prebuildKeyFor, installNativePrebuild, NATIVE_TARGETS, findTarget, binaryNameFor } from '../../../src/native/prebuilds.js';
import { addEvidence, recordDecision, readPlan, setPlan, setPlanBlocker, updateMilestone } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { captureResource, resourceClaim } from '../../../scripts/bench/speed-compare.mjs';
import { deriveVerificationPlan, deriveCargoCommands } from '../../../template_project/.claude/ukit/index/verification-plan.mjs';
import {
  buildInventory, planBatches, verifyPlan, loadProjectConfig, resolveBudgets, classifyFile,
} from '../../../.claude/ukit/index/test-batches.mjs';
import { evidenceOut } from '../evidenceOut.mjs';

export {
  installNativePrebuild, prebuildKeyFor, NATIVE_TARGETS, findTarget, binaryNameFor,
  captureResource, resourceClaim, buildInventory, planBatches, verifyPlan, loadProjectConfig,
  resolveBudgets, classifyFile, deriveVerificationPlan, deriveCargoCommands,
};
// Canonical mission plan APIs, re-exported so rows record real evidence/decisions in the real store.
export const addEvidenceOf = addEvidence;
export { recordDecision, readPlan, setPlan, setPlanBlocker, updateMilestone };

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const WS = 'V5-16';

// Master sentences exactly as in the batch 41 pool plan lane 1 table (byte-exact, pipe/backtick-free).
export const SENTENCES = {
  "354": "Capture one validated live implementation and no superseded active fallback with a direct reference to the actual observed operation.",
  "357": "Capture actual error, wait, or recovery status if canonical transition and cleanup cannot reach its passing outcome.",
  "358": "Recheck accepted proof for real caller rewiring and managed retirement after a corrective change instead of reusing a result invalidated by that change.",
  "360": "Reevaluate one validated live implementation and no superseded active fallback if material inputs change before final integration.",
  "361": "[Verify Prebuilt npm matrix] Prove correct prebuilt artifact selected through normal npm consumption at the actual support level claimed by this workstream.",
  "368": "Record the expected observation for prebuilt npm matrix before inspecting its output.",
  "369": "Include preserved relevant behavior in the verification of prebuilt npm matrix.",
  "370": "Verify that the chosen implementation of prebuilt npm matrix respects concrete project, owner, and operation limits.",
  "372": "Link correct prebuilt artifact selected through normal npm consumption to the exact requirement it can establish and retain any genuine remaining dependency.",
  "374": "Record any genuinely inapplicable case for prebuilt npm matrix with its actual scope condition.",
  "375": "Retain command, evidence owner, and exact resulting status for Windows, macOS, Linux, and supported runtime distinctions in the existing task record.",
  "376": "Reconcile receipt, actual result, and requested scope before finalizing prebuilt npm matrix.",
  "377": "Capture correct prebuilt artifact selected through normal npm consumption with a direct reference to the actual observed operation.",
  "378": "Inspect real case selection and result scope before calling prebuilt npm matrix verified.",
  "388": "Distinguish supported live observation from controlled replay when reporting truthful support error with no silent wrong-platform path.",
  "389": "Compare any reported time or resource effect for missing target and failure diagnosis against an equivalent representative workload.",
  "391": "Record the expected observation for missing target and failure diagnosis before inspecting its output.",
  "393": "Verify that the chosen implementation of missing target and failure diagnosis respects concrete project, owner, and operation limits.",
  "395": "Link truthful support error with no silent wrong-platform path to the exact requirement it can establish and retain any genuine remaining dependency.",
  "397": "Record any genuinely inapplicable case for missing target and failure diagnosis with its actual scope condition.",
};

// textSha16 from the batch 41 lane1-rows.json — asserted against the live ledger row below.
export const PLAN_SHA = {
  "354": "12f9a2b3e2c622a4",
  "357": "a72b640348439173",
  "358": "304b54ff1350eb0a",
  "360": "bf5a20023dd8d836",
  "361": "7e05b8782093e670",
  "368": "0b1a3eef5e6292eb",
  "369": "c8e227b68c4af8bd",
  "370": "61ee26fdedd7c0db",
  "372": "13f75acb79761700",
  "374": "d9d210af04dab7c5",
  "375": "27ff5af7471c6322",
  "376": "cfdd30c60db6689f",
  "377": "1ebf0419006092cd",
  "378": "57fc433d71645403",
  "388": "622417280b96d0e2",
  "389": "0a73fb48bea304cf",
  "391": "61be038800e8435d",
  "393": "0dd4d98383bf88fb",
  "395": "24eb0cd8fac9cc20",
  "397": "45cc584a552e9611",
};

// Exact `gap` text of the live ledger row per partial row (byte-checked below; copied verbatim
// from docs/release/v5-trace/V5-16.json at b41 build time — every lane-1 gap is the full
// "Batch 23 re-triage (artifact, not n/a)" artifact demand, none truncated).
export const GAP = {
  "354": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"captured evidence record with candidate, environment, inputs and result\"",
  "357": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"captured evidence record with candidate, environment, inputs and result\"",
  "358": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"re-run verification logs after the corrective change\"",
  "360": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"updated verification record after material input change\"",
  "361": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"Verification evidence (test/run output) proving correct prebuilt artifact selected through normal npm consumption for Prebuilt npm matrix, stated at the support level actually claimed.\"",
  "368": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task-record entry with the stated content\"",
  "369": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"verification results covering preserved/compatibility behaviour\"",
  "370": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"verification record checking the limits\"",
  "372": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"evidence record linking the proof to the requirement and remaining dependencies\"",
  "374": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task-record entry with the stated content\"",
  "375": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task-record entries with command, evidence owner and status\"",
  "376": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task record reconciling receipt, result and scope\"",
  "377": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"captured evidence record with candidate, environment, inputs and result\"",
  "378": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"verification record listing selected cases and result scope\"",
  "388": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"evidence report with live vs replay/fixture labels\"",
  "389": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"comparison record (baseline vs candidate / intended vs observed) at equivalent workload\"",
  "391": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task-record entry with the stated content\"",
  "393": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"verification record checking the limits\"",
  "395": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"evidence record linking the proof to the requirement and remaining dependencies\"",
  "397": "Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs \"task-record entry with the stated content\"",
};

export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);
export const sha256File = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');
export const sha256Bytes = (b) => createHash('sha256').update(b).digest('hex');

// Byte-guard at module load: the helper's own sentences must match the lane-rows sha16 table.
for (const [id, sha] of Object.entries(PLAN_SHA)) {
  if (sha16(SENTENCES[id]) !== sha) {
    throw new Error(`[b41 lane1] SENTENCES['${id}'] sha16 ${sha16(SENTENCES[id])} != lane-rows textSha16 ${sha}`);
  }
}

let ledgerCache = null;
function ledger() {
  if (!ledgerCache) ledgerCache = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'release', 'v5-trace', `${WS}.json`), 'utf8'));
  return ledgerCache;
}

// Live ledger row for one workstream item (ids are the 3-digit strings inside V5-16.json).
export function ledgerRow(id) {
  const row = ledger().requirements.find((r) => String(r.id) === String(id));
  if (!row) throw new Error(`[b41 lane1] ${WS} ledger has no row ${id}`);
  return row;
}

/**
 * Byte-guard required by (a) of every row: the passed sentence must equal SENTENCES[id] exactly,
 * and the helper's sentence must match the lane-rows textSha16. Throws (never soft-warns).
 */
export function assertSentence(id, sentence) {
  if (SENTENCES[id] === undefined) throw new Error(`[b41 lane1] no SENTENCES entry for '${id}' (table has ${Object.keys(SENTENCES).length} entries)`);
  if (sentence !== SENTENCES[id]) {
    throw new Error(`[b41 lane1] sentence drift for '${id}': passed ${JSON.stringify(sentence)} != SENTENCES ${JSON.stringify(SENTENCES[id])}`);
  }
  if (sha16(SENTENCES[id]) !== PLAN_SHA[id]) {
    throw new Error(`[b41 lane1] sha16(SENTENCES['${id}']) ${sha16(SENTENCES[id])} != lane-rows textSha16 ${PLAN_SHA[id]}`);
  }
  return SENTENCES[id];
}

/**
 * (a) of every row: the ledger row's textSha equals sha256(master sentence) first 16 hex.
 * Also cross-checks the lane-rows sha so a drift on either side fails loudly.
 * Flip-safe gap pin (c): a `partial` row must still contain its hard-coded ledger directive;
 * a `done` row is accepted as closed; any other status hard-errors.
 */
export function expectRowIdentity(id) {
  assertSentence(id, SENTENCES[id]);
  const row = ledgerRow(id);
  if (row.textSha !== sha16(SENTENCES[id])) {
    throw new Error(`[b41 lane1] ledger ${WS}:${id} textSha ${row.textSha} != sha16(sentence) ${sha16(SENTENCES[id])}`);
  }
  if (row.textSha !== PLAN_SHA[id]) {
    throw new Error(`[b41 lane1] ledger ${WS}:${id} textSha ${row.textSha} != lane-rows textSha16 ${PLAN_SHA[id]}`);
  }
  if (row.status === 'partial') {
    if (!String(row.gap ?? '').includes(GAP[id])) {
      throw new Error(`[b41 lane1] ledger gap for ${id} must still carry the directive fragment (status ${row.status})`);
    }
  } else if (row.status !== 'done') {
    throw new Error(`[b41 lane1] ${WS}:${id} has unexpected ledger status ${row.status}`);
  }
  return row;
}

// it() title for one row: `[V5-16:<id>] <exact master sentence> — <drive description>`.
// The sentence argument is byte-checked first (title drift = loud failure, not a silent rename).
export const title = (id, sentence, drive) => `[${WS}:${id}] ${assertSentence(id, sentence)} — ${drive}`;

// ---------------------------------------------------------------- recorded evidence artifacts (docs/release/evidence/)

export const EVIDENCE_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
export const evidencePath = (id, slug) => evidenceOut(path.join(EVIDENCE_DIR, `v5-16-lane1-b41-${id}-${slug}.json`));

/** Write one row's recorded evidence artifact (real content produced by this run's drive). */
export function writeEvidence(id, slug, obj) {
  const p = evidencePath(id, slug);
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  fs.writeFileSync(p, `${JSON.stringify(obj, null, 2)}\n`);
  return p;
}

/** Read one row's artifact back: must exist AND parse (assert-based; throws otherwise). */
export function readEvidence(id, slug) {
  const p = evidencePath(id, slug);
  if (!fs.existsSync(p)) throw new Error(`[b41 lane1] evidence artifact missing: ${p}`);
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    throw new Error(`[b41 lane1] evidence artifact does not parse: ${p}: ${e.message}`);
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

// ---------------------------------------------------------------- mission store seeding

export const MID = 'M-1';

// Minimal real mission store: the active.json the runtime itself reads. The mission plan APIs
// (setPlan/recordDecision/addEvidence) then write their own canonical files from real events.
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
// changed persisted bytes (side effects) or left a surface untouched (limit respected).
export function snapshotHashes(dirs) {
  const snap = {};
  for (const d of dirs) {
    for (const rel of walkFiles(d)) snap[`${d}::${rel}`] = sha256File(path.join(d, rel));
  }
  return snap;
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
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'b41parity-')); // process-scoped, untracked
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
// Synchronous sleep: Atomics.wait parks the thread without timers (safe on the main thread).
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
/**
 * Single-flight wrapper: node --test runs this lane's test files as concurrent processes, and
 * scripts/bench/native-rust-trace.mjs mutates shared repo state (it cold-caches by removing
 * .cache/index), so exactly ONE process per worktree commit may run it; the others wait for the
 * done marker and reuse the winner's artifact (same commit = same provenance).
 */
export function runTraceOnce() {
  if (traceCache) return traceCache;
  const sharedDir = path.join(os.tmpdir(), `b41-trace-shared-${worktreeCommit().slice(0, 12)}`);
  const lock = `${sharedDir}.lock`;
  const out = path.join(sharedDir, 'native-rust-trace.json');
  const done = `${out}.done`;
  fs.mkdirSync(sharedDir, { recursive: true });
  const deadline = Date.now() + 900000;
  for (;;) {
    let fd = null;
    try { fd = fs.openSync(lock, 'wx'); } catch { fd = null; }
    if (fd !== null) {
      try {
        const r = runNode([path.join(ROOT, 'scripts', 'bench', 'native-rust-trace.mjs'), '--out', out, '--skip-bench', '--runs', '3'],
          { cwd: ROOT, timeout: 900000 });
        if (r.status !== 0) throw new Error(`native-rust-trace exited ${r.status}: ${(r.stderr || r.stdout).slice(0, 600)}`);
        if (!fs.existsSync(out)) throw new Error(`native-rust-trace wrote no artifact at ${out}`);
        fs.writeFileSync(done, `${Date.now()}`);
        traceCache = { artifact: JSON.parse(fs.readFileSync(out, 'utf8')), artifactPath: out };
        return traceCache;
      } finally {
        try { fs.closeSync(fd); } catch { /* already closed */ }
        try { fs.rmSync(lock, { force: true }); } catch { /* gone */ }
      }
    }
    // Lock held elsewhere: reuse a finished artifact, or wait (stale lock > 20 min is taken over).
    if (fs.existsSync(done)) {
      traceCache = { artifact: JSON.parse(fs.readFileSync(out, 'utf8')), artifactPath: out };
      return traceCache;
    }
    if (Date.now() > deadline) throw new Error('native-rust-trace single-flight wait timed out');
    let stat = null;
    try { stat = fs.statSync(lock); } catch { stat = null; }
    if (stat && Date.now() - stat.mtimeMs > 20 * 60 * 1000) {
      try { fs.rmSync(lock, { force: true }); } catch { /* gone */ }
    }
    sleepSync(2000);
  }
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b41pkg-')); // process-scoped, untracked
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
  installedPkgCache = { pkg, tarball: path.join(dir, tgzName) };
  return installedPkgCache;
}

// provenance: the worktree commit this drive really ran on (read-only git query).
let commitCache = null;
export function worktreeCommit() {
  if (!commitCache) {
    const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 15000 });
    commitCache = r.status === 0 ? String(r.stdout).trim() : 'b41-lane1-worktree-unknown-commit';
  }
  return commitCache;
}
