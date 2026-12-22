// @test-size medium
// b42 Lane 2 shared helper — Rust/native recorded evidence artifacts (V5-16, class=report).
// Continuation of the V5-16 native workstream: rows 398-433 (20 rows, single workstream,
// SENTENCES keyed by the 3-digit ledger row id). Machinery follows the proven b41 lane helper
// logic, re-implemented self-contained here (b41 files are never edited):
//   - one SENTENCES table byte-pinned to the pooled plan table (Lane 2 driving-design column),
//   - a module-load sha TRIPLE guard: sha16(sentence) == lane2-rows.json textSha == live ledger
//     textSha for all 20 rows — any drift throws before a single test runs,
//   - the driving-test title grammar `[V5-16:<id>] <master sentence> — <drive description>`,
//   - flip-safe gap ties: a partial row's live ledger gap must still carry the recorded fragment,
//   - class=report closure: every row WRITES its recorded evidence artifact into the worktree
//     docs/release/evidence/ tree (v5-batch42-lane2-V5-16-<NNN>.json) with content produced by
//     THIS run's real drive, then reads it back from disk (exists + parses + provenance) and
//     asserts every operative clause of its master sentence against the recorded content.
// Real entry points the drives hit: scripts/bench/native-rust-trace.mjs (real cargo fixtures,
// packaging + profiling legs), scripts/bench/native-parity.mjs, scripts/native/bench-hash.mjs,
// src/native/prebuilds.js, template_project/.claude/ukit/index/lib/native.mjs (loader),
// template_project/.claude/ukit/index/build-index.mjs, .claude/ukit/index/test-batches.mjs,
// scripts/bench/speed-compare.mjs (captureResource/resourceClaim), npm pack -> installed copy,
// and the real mission store for task records (seeded under TEMP project roots only).
// Read-only vs the ledger: this lane only READS docs/release/v5-trace/** — the status flip is a
// separate orchestrator stage. No git, no npm publish, no repo runtime state writes.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  installNativePrebuild, prebuildKeyFor, NATIVE_TARGETS, findTarget, binaryNameFor, NATIVE_PROTOCOL,
} from '../../../src/native/prebuilds.js';
import {
  resolveNativeBackend, resetNativeBackendCache, getNativeCapabilities, nativeHashFiles,
} from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { addEvidence, recordDecision } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { captureResource, resourceClaim } from '../../../scripts/bench/speed-compare.mjs';
import { buildInventory, planBatches, verifyPlan } from '../../../.claude/ukit/index/test-batches.mjs';
import { evidenceOut } from '../evidenceOut.mjs';

export {
  installNativePrebuild, prebuildKeyFor, NATIVE_TARGETS, findTarget, binaryNameFor, NATIVE_PROTOCOL,
  resolveNativeBackend, resetNativeBackendCache, getNativeCapabilities, nativeHashFiles,
  captureResource, resourceClaim, buildInventory, planBatches, verifyPlan, recordDecision,
};
export const addEvidenceOf = addEvidence;

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const WS = 'V5-16';
export const BATCH = 'b42';
export const LANE = 2;
export const MID = 'M-1';
export const HOST_EXE = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
export const EVIDENCE_DIR = path.join(ROOT, 'docs', 'release', 'evidence');

export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);
export const sha256File = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

// Master sentences byte-exact from the pooled plan table (pool-plan-b42.md, Lane 2), keyed 'NNN'.
export const SENTENCES = {
  '398': 'Retain command, evidence owner, and exact resulting status for runtime packaging selector and operator recovery in the existing task record.',
  '399': 'Reconcile receipt, actual result, and requested scope before finalizing missing target and failure diagnosis.',
  '401': '[Verify Test performance engineering] Prove equivalent required outcomes with lower time or resource cost at the actual support level claimed by this workstream.',
  '410': 'Verify that logs, plans, or unsupported predictions are not used in place of equivalent required outcomes with lower time or resource cost.',
  '411': 'Distinguish supported live observation from controlled replay when reporting equivalent required outcomes with lower time or resource cost.',
  '412': 'Compare any reported time or resource effect for test performance engineering against an equivalent representative workload.',
  '413': 'Make the boundaries of platform, mode, configuration, and policy coverage explicit for equivalent required outcomes with lower time or resource cost.',
  '414': 'Record the expected observation for test performance engineering before inspecting its output.',
  '415': 'Include preserved relevant behavior in the verification of test performance engineering.',
  '416': 'Verify that the chosen implementation of test performance engineering respects concrete project, owner, and operation limits.',
  '417': 'Verify actual caller resolution and artifact version before treating equivalent required outcomes with lower time or resource cost as installed-consumer evidence.',
  '418': 'Link equivalent required outcomes with lower time or resource cost to the exact requirement it can establish and retain any genuine remaining dependency.',
  '419': 'Check the behavior of deterministic native tests, harness, and measured resource scheduling for a material input or capability variation covered by its contract.',
  '420': 'Record any genuinely inapplicable case for test performance engineering with its actual scope condition.',
  '421': '[Verify Integrated native delivery] Prove supported native use and scoped verified npm proof at the actual support level claimed by this workstream.',
  '427': 'Close only on proven real workflows and intended supported consumers.',
  '428': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect supported native use and scoped verified npm proof.',
  '429': 'Verify installed UKit, Cargo workflow, and exact release candidate uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  '430': 'Confirm affected dependents are verified before accepting supported native use and scoped verified npm proof on the integrated result.',
  '433': 'Verify that logs, plans, or unsupported predictions are not used in place of supported native use and scoped verified npm proof.',
};

// textSha16 per row, copied byte-exact from lane2-rows.json.
export const SHAS = {
  '398': '5eadf95022557421',
  '399': '1e3771b5c19a8536',
  '401': '56b67d0f18277572',
  '410': 'bcf7f166d4132ca6',
  '411': '8930d32ac701d102',
  '412': 'e2f79fd25ab5cadb',
  '413': '4c3ff13d301a8ecd',
  '414': '226130f71a284cab',
  '415': 'e2039b77e3ff6d2c',
  '416': 'c7cdddba644236aa',
  '417': 'c77a07511d7244bb',
  '418': '2f53c2a7f9e981ae',
  '419': '57ac40a51a978b9a',
  '420': '0f64a623e2d20084',
  '421': '6aa501b66329e419',
  '427': '924d00ecda3117db',
  '428': '7caecb0218563edb',
  '429': 'f236255c3e101999',
  '430': '341c2d14f555dde4',
  '433': '0cd2567a7c5aabe2',
};

// Flip-safe gap ties: the fragment of each row's OWN recorded ledger gap text (Batch 23 re-triage)
// that names the proof shape this lane records. Asserted only while the row is still partial; a
// flipped row must read done.
export const GAP = {
  '398': 'task-record entries with command, evidence owner and status',
  '399': 'task record reconciling receipt, result and scope',
  '401': 'Verification evidence (test/run output) proving equivalent required outcomes with lower time or resource cost',
  '410': 'observed-run evidence (not logs or plans) backing the claim',
  '411': 'evidence report with live vs replay/fixture labels',
  '412': 'comparison record (baseline vs candidate / intended vs observed) at equivalent workload',
  '413': 'report section stating platform/mode/config/policy coverage',
  '414': 'task-record entry with the stated content',
  '415': 'verification results covering preserved/compatibility behaviour',
  '416': 'verification record checking the limits',
  '417': 'installed-consumer evidence citing resolved caller and artifact version',
  '418': 'evidence record linking the proof to the requirement and remaining dependencies',
  '419': 'test result for the material variation',
  '420': 'task-record entry with the stated content',
  '421': 'Verification evidence (test/run output) proving supported native use and scoped verified npm proof',
  '427': 'real-workflow/consumer verification evidence before closing',
  '428': 'captured evidence record with candidate, environment, inputs and result',
  '429': 'verification record citing the accepted master revision and candidate scope',
  '430': 'dependent test results on the integrated candidate',
  '433': 'observed-run evidence (not logs or plans) backing the claim',
};

// MODULE-LOAD SHA TRIPLE GUARD — throws before any test runs on any drift.
const ledgerFile = path.join(ROOT, 'docs', 'release', 'v5-trace', `${WS}.json`);
const ledgerDoc = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
const ledgerById = new Map((ledgerDoc.requirements ?? []).map((r) => [String(r.id), r]));
if (Object.keys(SENTENCES).length !== 20 || Object.keys(SHAS).length !== 20 || Object.keys(GAP).length !== 20) {
  throw new Error('[b42 lane2] SENTENCES/SHAS/GAP must each hold exactly the 20 lane rows');
}
for (const [id, sha] of Object.entries(SHAS)) {
  const sentence = SENTENCES[id];
  if (typeof sentence !== 'string') throw new Error(`[b42 lane2] no SENTENCES entry keyed '${id}'`);
  const actual = sha16(sentence);
  if (actual !== sha) throw new Error(`[b42 lane2] sha16(SENTENCES['${id}']) = ${actual} but lane2-rows.json textSha16 = ${sha}`);
  const row = ledgerById.get(id);
  if (!row) throw new Error(`[b42 lane2] ledger ${WS} has no row ${id}`);
  if (row.textSha !== sha) throw new Error(`[b42 lane2] ledger ${WS}:${id} textSha ${row.textSha} != pooled textSha16 ${sha}`);
  if (!GAP[id]) throw new Error(`[b42 lane2] no GAP tie registered for '${id}'`);
}

let ledgerCache = null;
export function ledgerRow(id) {
  if (!ledgerCache) ledgerCache = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
  const row = (ledgerCache.requirements ?? []).find((r) => String(r.id) === String(id));
  if (!row) throw new Error(`[b42 lane2] ledger ${WS} has no row ${id}`);
  return row;
}

export function assertSentence(id, sentence) {
  if (SENTENCES[id] === undefined) throw new Error(`[b42 lane2] no SENTENCES entry for '${id}' (table holds ${Object.keys(SENTENCES).length})`);
  if (sentence !== SENTENCES[id]) throw new Error(`[b42 lane2] sentence drift for '${id}': passed ${JSON.stringify(sentence)} != SENTENCES ${JSON.stringify(SENTENCES[id])}`);
  if (sha16(SENTENCES[id]) !== SHAS[id]) throw new Error(`[b42 lane2] sha16(SENTENCES['${id}']) != lane2-rows.json textSha16 ${SHAS[id]}`);
  return SENTENCES[id];
}

export function expectRowIdentity(id) {
  assertSentence(id, SENTENCES[id]);
  const row = ledgerRow(id);
  if (row.textSha !== sha16(SENTENCES[id])) throw new Error(`[b42 lane2] ledger ${WS}:${id} textSha != sha16(sentence)`);
  if (row.textSha !== SHAS[id]) throw new Error(`[b42 lane2] ledger ${WS}:${id} textSha != pooled textSha16`);
  if (row.status === 'partial') {
    if (!String(row.gap ?? '').includes(GAP[id])) throw new Error(`[b42 lane2] ledger ${WS}:${id} is partial but its gap no longer carries the recorded fragment '${GAP[id]}'`);
  } else if (row.status !== 'done') {
    throw new Error(`[b42 lane2] ${WS}:${id} has unexpected ledger status '${row.status}'`);
  }
  return row;
}

export const title = (id, sentence, drive) => `[${WS}:${id}] ${assertSentence(id, sentence)} — ${drive}`;

// ---- recorded evidence artifacts (class=report closure) ---------------------------------------------------------
// Brief-mandated artifact naming: v5-batch42-lane<N>-<rowid>.json (rowid = <WS>-<NNN>).
export const evidencePath = (id) => evidenceOut(path.join(EVIDENCE_DIR, `v5-batch42-lane${LANE}-${WS}-${id}.json`));
export function writeEvidence(id, body) {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const p = evidencePath(id);
  const envelope = {
    schemaVersion: 1,
    batch: BATCH,
    lane: LANE,
    workstream: WS,
    requirement: `${WS}:${id}`,
    sentence: SENTENCES[id],
    sentenceSha16: SHAS[id],
    commit: worktreeCommit(),
    recordedAt: new Date().toISOString(),
    ...body,
  };
  fs.writeFileSync(p, `${JSON.stringify(envelope, null, 2)}\n`);
  return p;
}
export function readEvidence(id) {
  const p = evidencePath(id);
  if (!fs.existsSync(p)) throw new Error(`[b42 lane2] recorded evidence artifact missing: ${p}`);
  let artifact;
  try {
    artifact = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    throw new Error(`[b42 lane2] recorded evidence artifact does not parse: ${p}: ${e.message}`);
  }
  if (artifact.requirement !== `${WS}:${id}`) throw new Error(`[b42 lane2] evidence artifact ${p} carries requirement ${artifact.requirement}`);
  if (artifact.sentence !== SENTENCES[id]) throw new Error(`[b42 lane2] evidence artifact ${p} does not carry the exact master sentence`);
  if (artifact.sentenceSha16 !== SHAS[id]) throw new Error(`[b42 lane2] evidence artifact ${p} does not carry the pinned sentence sha`);
  return { artifact, artifactPath: p };
}

// ---- temp plumbing ---------------------------------------------------------------------------------------------
const tmpDirs = [];
export function mkTmp(prefix) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(d);
  return d;
}
export function teardownSharedDrives() {
  while (tmpDirs.length > 0) {
    const d = tmpDirs.pop();
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

export function walkFiles(dir, rel = '') {
  const out = [];
  let entries = [];
  try { entries = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walkFiles(dir, r));
    else if (e.isFile()) out.push(r);
  }
  return out;
}
export function snapshotHashes(dirs) {
  const snap = {};
  for (const dir of dirs) {
    for (const rel of walkFiles(dir)) {
      try { snap[`${dir}::${rel}`] = sha256File(path.join(dir, rel)); } catch { snap[`${dir}::${rel}`] = 'unreadable'; }
    }
  }
  return snap;
}

// ---- mission task records (real store, seeded under TEMP roots only — never repo .ukit/) ------------------------
export function seedMission(root, sessions = ['s1']) {
  const dir = path.join(root, '.ukit', 'storage', 'mission');
  fs.mkdirSync(dir, { recursive: true });
  const active = { v: 1, activeMissionId: MID, sessions: {} };
  for (const s of sessions) active.sessions[s] = { missionId: MID };
  fs.writeFileSync(path.join(dir, 'active.json'), `${JSON.stringify(active, null, 2)}\n`);
  return active;
}
export function readMissionEvents(root, missionId = MID) {
  const f = path.join(root, '.ukit', 'storage', 'mission', missionId, 'events.jsonl');
  if (!fs.existsSync(f)) return [];
  const events = [];
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    const t = line.trim();
    if (!t) continue;
    try { events.push(JSON.parse(t)); } catch { /* tolerate trailing partials */ }
  }
  return events;
}

// ---- fixture builders (same shapes the trace script builds; parseable crates, real bytes) ----------------------
export function put(root, rel, body) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
  return p;
}
const rustUnit = (fn) => `pub fn ${fn}() -> u32 { 1 }\n#[cfg(test)]\nmod tests { #[test] fn works() { assert_eq!(super::${fn}(), 1); } }\n`;
export function buildStandaloneFixture(root) {
  put(root, 'Cargo.toml', '[package]\nname = "solo"\nversion = "0.1.0"\nedition = "2021"\n');
  put(root, 'src/lib.rs', `pub mod parser;\n${rustUnit('top')}`);
  put(root, 'src/parser.rs', rustUnit('parse'));
  put(root, 'src/main.rs', 'fn main() { println!("{}", solo::parser::parse()); }\n');
  put(root, 'tests/api.rs', '#[test]\nfn api() { assert_eq!(solo::parser::parse(), 1); }\n');
  return root;
}
export function buildWorkspaceFixture(root) {
  put(root, 'Cargo.toml', '[workspace]\nmembers = ["crates/core-lib", "crates/cli-app"]\nresolver = "2"\n');
  put(root, 'crates/core-lib/Cargo.toml', '[package]\nname = "core-lib"\nversion = "0.1.0"\nedition = "2021"\n');
  put(root, 'crates/core-lib/src/lib.rs', 'pub mod parser;\n');
  put(root, 'crates/core-lib/src/parser.rs', rustUnit('parse'));
  put(root, 'crates/cli-app/Cargo.toml', '[package]\nname = "cli-app"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\ncore-lib = { path = "../core-lib" }\n');
  put(root, 'crates/cli-app/src/main.rs', 'fn main() { println!("{}", core_lib::parser::parse()); }\n');
  put(root, 'crates/cli-app/src/args.rs', rustUnit('args'));
  return root;
}
export function buildMixedFixture(root) {
  put(root, 'package.json', `${JSON.stringify({ name: 'mixed-demo', version: '1.0.0', main: 'src/index.js', scripts: { test: 'vitest run' } }, null, 2)}\n`);
  put(root, 'src/index.js', 'export const answer = 42;\nexport function greet(name) { return `hi ${name}`; }\n');
  put(root, 'src/util.ts', 'export const twice = (n: number): number => n * 2;\n');
  put(root, 'native/Cargo.toml', '[package]\nname = "fastcore"\nversion = "0.1.0"\nedition = "2021"\n');
  put(root, 'native/src/lib.rs', 'pub mod hash;\n');
  put(root, 'native/src/hash.rs', rustUnit('h'));
  return root;
}
export function gitInit(root) {
  const o = { cwd: root, encoding: 'utf8', timeout: 30000 };
  const init = spawnSync('git', ['init', '-q'], o);
  if (init.status !== 0) throw new Error(`git init failed in ${root}: ${String(init.stderr).slice(0, 200)}`);
  spawnSync('git', ['add', '-A'], o);
  // No commit: the index (git ls-files) is what the index build and bench drives read, and a
  // commit-free gitInit stays idempotent so byte snapshots taken around a drive stay stable.
  return root;
}

// ---- child drives ----------------------------------------------------------------------------------------------
export function runNode(args, { cwd = ROOT, env = {}, timeout = 120000 } = {}) {
  const r = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...env } });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

let nativeBinCache = null;
export function nativeBin() {
  if (nativeBinCache !== null) return nativeBinCache;
  const key = prebuildKeyFor();
  const bin = key ? path.join(ROOT, 'prebuilds', key, HOST_EXE) : null;
  nativeBinCache = bin && fs.existsSync(bin) ? bin : null;
  if (!nativeBinCache) throw new Error(`[b42 lane2] no host prebuilt binary at prebuilds/${key}/${HOST_EXE}`);
  return nativeBinCache;
}

export function runBenchOp(op, root, runs = 3) {
  gitInit(root);
  const r = runNode([path.join(ROOT, 'scripts', 'native', `bench-${op}.mjs`), root, '--runs', String(runs)], { cwd: ROOT, env: { UKIT_NATIVE_BIN: nativeBin() }, timeout: 300000 });
  if (r.status !== 0) throw new Error(`bench-${op} exited ${r.status}: ${(r.stderr || r.stdout).slice(0, 400)}`);
  try {
    return JSON.parse(r.stdout);
  } catch {
    throw new Error(`bench-${op} printed no JSON: ${(r.stdout || r.stderr).slice(0, 300)}`);
  }
}

export function runFixtureIndexBuild(fixtureRoot, { native = false } = {}) {
  gitInit(fixtureRoot);
  const env = native ? { UKIT_NATIVE: '', UKIT_NATIVE_BIN: nativeBin() } : { UKIT_NATIVE: '0' };
  const r = runNode([path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'build-index.mjs'), '--root', fixtureRoot], { cwd: ROOT, env, timeout: 120000 });
  const stat = (k) => Number(new RegExp(`^${k}: (\\d+)`, 'm').exec(r.stdout || '')?.[1] ?? NaN);
  return { exit: r.status, symbols: stat('symbols'), imports: stat('imports'), stdout: r.stdout, stderr: r.stderr };
}

// ---- memoized heavy shared drives ------------------------------------------------------------------------------
let commitCache = null;
export function worktreeCommit() {
  if (!commitCache) {
    const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 15000 });
    commitCache = r.status === 0 ? String(r.stdout).trim() : 'b42-lane2-unknown-commit';
  }
  return commitCache;
}

const sleepSync = (ms) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

let traceCache = null;
// Single native-rust-trace drive per process + single-flight across the two concurrent test-file
// processes (the script mutates <repo>/.cache/index). The waiter reuses the winner's recorded
// artifact via a done marker; same commit => same provenance on re-runs.
export function runTraceOnce() {
  if (traceCache) return traceCache;
  const shared = path.join(os.tmpdir(), `b42-lane2-trace-shared-${worktreeCommit().slice(0, 12)}`);
  const lock = `${shared}.lock`;
  const out = path.join(shared, 'native-rust-trace.json');
  const done = `${out}.done`;
  fs.mkdirSync(shared, { recursive: true });
  const deadline = Date.now() + 900000;
  for (;;) {
    let fd = null;
    try { fd = fs.openSync(lock, 'wx'); } catch { fd = null; }
    if (fd !== null) {
      try {
        const r = runNode([path.join(ROOT, 'scripts', 'bench', 'native-rust-trace.mjs'), '--out', out, '--skip-bench', '--runs', '3'], { cwd: ROOT, env: {}, timeout: 900000 });
        if (r.status !== 0) throw new Error(`native-rust-trace exited ${r.status}: ${(r.stderr || r.stdout).slice(0, 600)}`);
        if (!fs.existsSync(out)) throw new Error(`native-rust-trace wrote no artifact at ${out}`);
        fs.writeFileSync(done, String(Date.now()));
        traceCache = { artifact: JSON.parse(fs.readFileSync(out, 'utf8')), artifactPath: out };
        return traceCache;
      } finally {
        try { fs.closeSync(fd); } catch { /* already closed */ }
        try { fs.rmSync(lock, { force: true }); } catch { /* gone */ }
      }
    }
    if (fs.existsSync(done)) {
      traceCache = { artifact: JSON.parse(fs.readFileSync(out, 'utf8')), artifactPath: out };
      return traceCache;
    }
    if (Date.now() > deadline) throw new Error('native-rust-trace single-flight wait exceeded 900s');
    let stat = null;
    try { stat = fs.statSync(lock); } catch { stat = null; }
    if (stat && Date.now() - stat.mtimeMs > 20 * 60 * 1000) {
      try { fs.rmSync(lock, { force: true }); } catch { /* gone */ }
    }
    sleepSync(2000);
  }
}

let parityCache = null;
export function runParityOnce() {
  if (parityCache) return parityCache;
  const dir = mkTmp('b42lane2parity-');
  const out = path.join(dir, 'native-parity.json');
  const r = runNode([path.join(ROOT, 'scripts', 'bench', 'native-parity.mjs'), '--runs', '2', '--out', out], { cwd: ROOT, env: {}, timeout: 600000 });
  if (r.status !== 0) throw new Error(`native-parity exited ${r.status}: ${(r.stderr || r.stdout).slice(0, 600)}`);
  if (!fs.existsSync(out)) throw new Error(`native-parity wrote no artifact at ${out}`);
  parityCache = { artifact: JSON.parse(fs.readFileSync(out, 'utf8')), artifactPath: out };
  return parityCache;
}

let installedPkgCache = null;
// Real npm pack over this worktree + tar extraction; verifies the package ships the native
// packaging surface. The pack dir is process-scoped (memoized, shared by every row in the file).
export function installedPackageRoot() {
  if (installedPkgCache) return installedPkgCache;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b42lane2pkg-'));
  const packed = spawnSync('npm', ['pack', '--pack-destination', dir], { cwd: ROOT, encoding: 'utf8', timeout: 180000, maxBuffer: 16 * 1024 * 1024 });
  if (packed.status !== 0) throw new Error(`npm pack failed (exit ${packed.status}): ${String(packed.stderr).slice(-400)}`);
  const tgzName = String(packed.stdout).trim().split('\n').pop();
  if (!/\.tgz$/.test(tgzName)) throw new Error(`npm pack produced no tarball (got: ${tgzName})`);
  const untar = spawnSync('tar', ['-xzf', path.join(dir, tgzName), '-C', dir], { encoding: 'utf8', timeout: 120000 });
  if (untar.status !== 0) throw new Error(`tar -xzf failed (exit ${untar.status}): ${String(untar.stderr).slice(-400)}`);
  const pkg = path.join(dir, 'package');
  for (const rel of ['src/native/prebuilds.js', 'prebuilds/manifest.json', 'prebuilds/SHA256SUMS', 'package.json']) {
    if (!fs.existsSync(path.join(pkg, rel))) throw new Error(`the packed package does not ship ${rel}`);
  }
  installedPkgCache = { pkg, tarball: path.join(dir, tgzName), tarballName: tgzName };
  return installedPkgCache;
}
