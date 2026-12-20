// Batch 38 lane 1 shared helper — Rust/native recorded evidence artifacts (V5-16).
//
// Conventions copied from tests/trace/b37/lane1-helpers.mjs (batch 37 lane 1), adapted to this
// lane's single workstream V5-16 and the b38 pool plan
// (/Volumes/KHOA_EXTENAL/ukit-release-tmp/b38/pool-plan-b38.md, "Lane 1" table):
//   - one shared helper module per lane (SELF-CONTAINED — imports nothing from other lanes or
//     b37); every row gets its own driving it() whose title byte-contains `[V5-16:<id>]` and the
//     exact master sentence from the pool-plan lane table;
//   - each test FIRST asserts the ledger row identity: docs/release/v5-trace/V5-16.json row
//     `textSha` equals sha256(master sentence) first 16 hex (whitespace-normalized), then drives
//     the real entry points named in the pool-plan design column — real cargo fixtures, the real
//     shipped bench/trace scripts, the real route/skill catalog, the real prebuild installer;
//   - partial rows also byte-check the ledger `gap` text against a hard-coded directive
//     (flip-safe: `done` rows are accepted, anything else hard-errors);
//   - temp project roots + isolated HOMEs are tracked and torn down; heavy child drives
//     (native-rust-trace, native-parity) are memoized once per test-file process.
//
// Read-only vs the ledger: this lane only READS docs/release/**; the row status flip is a
// separate later stage run by the orchestrator. These tests never edit docs/**, scripts/** or src/**.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { prebuildKeyFor, installNativePrebuild, NATIVE_TARGETS } from '../../../src/native/prebuilds.js';
import { addEvidence, recordDecision, readPlan, setPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

export { installNativePrebuild, NATIVE_TARGETS, prebuildKeyFor };
// Canonical mission plan APIs, re-exported so rows record real evidence/decisions in the real store.
export const addEvidenceOf = addEvidence;
export { recordDecision, readPlan, setPlan };

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const WS = 'V5-16';

// Master sentences exactly as in the batch 38 pool plan lane 1 table (byte-exact, pipe/backtick-free).
export const SENTENCES = {
  '021': '[Baseline and production entry points] Trace standalone, workspace, and mixed-language Rust entry points and profile one real bottleneck before selecting any native replacement.',
  '041': '[Implement Real project and workspace discovery] Establish the current implementation and expected effect of Cargo metadata, manifests, and normal UKit detection.',
  '061': '[Implement Focused developer checks and final gates] Establish the current implementation and expected effect of target, feature, profile, and relevant dependent verification.',
  '069': 'Retain distinct source, host, or artifact provenance for evidence produced by target, feature, profile, and relevant dependent verification.',
  '073': 'Verify which component owns the persistent or externally visible effect along target, feature, profile, and relevant dependent verification.',
  '081': '[Implement Managed Skills and Playbooks] Establish the current implementation and expected effect of Rust language guidance and deterministic inspection.',
  '091': 'Record the actual trigger, input representation, return value, and side effects that affect managed Skills and Playbooks.',
  '098': 'Retain explicit requirement and scope references while changing Rust language guidance and deterministic inspection.',
  '100': 'Retain distinct source, host, or artifact provenance for evidence produced by Rust language guidance and deterministic inspection.',
  '101': '[Implement End-to-end hotspot profiling] Establish the current implementation and expected effect of real parsing, indexing, discovery, validation, and runner workloads.',
  '114': 'Identify the canonical evidence producer for end-to-end hotspot profiling and keep diagnostic observations linked to that producer.',
  '115': 'Keep enough exact evidence for another authorized session to continue end-to-end hotspot profiling from current state.',
  '121': '[Implement Native boundary and parity] Establish the current implementation and expected effect of existing native topology, prebuilt CLI, and Node-API.',
  '128': 'Retain explicit requirement and scope references while changing existing native topology, prebuilt CLI, and Node-API.',
  '130': 'Retain distinct source, host, or artifact provenance for evidence produced by existing native topology, prebuilt CLI, and Node-API.',
  '134': 'Verify which component owns the persistent or externally visible effect along existing native topology, prebuilt CLI, and Node-API.',
  '141': '[Implement Canonical transition and cleanup] Establish the current implementation and expected effect of real caller rewiring and managed retirement.',
  '152': 'Record the actual trigger, input representation, return value, and side effects that affect canonical transition and cleanup.',
  '153': 'Establish one validated live implementation and no superseded active fallback as observable proof for this workstream on the candidate it affects.',
  '155': 'Use a credible measured comparison when selecting a new primitive for real caller rewiring and managed retirement.',
};

// textSha16 from the batch 38 lane1-rows.json — asserted against the live ledger row below.
export const PLAN_SHA = {
  '021': 'a6423b96a94d10eb', '041': '7eabea88a6a92e16', '061': '1881513d027dea00', '069': 'ac186d9e030e911a',
  '073': '8fca0302c2637799', '081': '136d142e8bb19720', '091': '122236d0027f31a1', '098': 'ebee88e960f03558',
  '100': '9f582af210dbe8b2', '101': '51239d6b6012bad1', '114': '12364350ab44cf80', '115': '232e84191fd34270',
  '121': 'ce355a0e276b1f2f', '128': '6e60d1f3025cd552', '130': '294e0e90dcd5ed6f', '134': '7e71012f4c61b9af',
  '141': '9e1900aad971189d', '152': '80de0f75b72d8d06', '153': '16b64fc8295b60fd', '155': '402b4e86a3b25be2',
};

// Exact `gap` text of the live ledger row per partial row (byte-checked below; copied verbatim
// from docs/release/v5-trace/V5-16.json at b38 build time — every lane-1 gap is the full
// "Batch 23 re-triage (artifact, not n/a)" artifact demand, none truncated).
export const GAP = {
  "021": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Recorded trace/profile baseline."',
  "041": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "A recorded baseline describing the current implementation and the expected effect for Real project and workspace discovery (Cargo metadata, manifests, and normal UKit detection), linked to the workstream\'s evidence."',
  "061": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "A recorded baseline describing the current implementation and the expected effect for Focused developer checks and final gates (target, feature, profile, and relevant dependent verification), linked to the workstream\'s evidence."',
  "069": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Evidence records with source/host/artifact provenance fields."',
  "073": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "A recorded owner-component mapping for the persistent/externally visible effects of target, feature, profile, and relevant dependent verification, backed by code references or tests."',
  "081": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "A recorded baseline describing the current implementation and the expected effect for Managed Skills and Playbooks (Rust language guidance and deterministic inspection), linked to the workstream\'s evidence."',
  "091": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Persisted record with the named fields."',
  "098": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Requirement references attached to the change/evidence."',
  "100": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Evidence records with source/host/artifact provenance fields."',
  "101": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "A recorded baseline describing the current implementation and the expected effect for End-to-end hotspot profiling (real parsing, indexing, discovery, validation, and runner workloads), linked to the workstream\'s evidence."',
  "114": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Evidence records linked to their canonical producer."',
  "115": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Persisted state/evidence enabling resume from another session."',
  "121": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "A recorded baseline describing the current implementation and the expected effect for Native boundary and parity (existing native topology, prebuilt CLI, and Node-API), linked to the workstream\'s evidence."',
  "128": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Requirement references attached to the change/evidence."',
  "130": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Evidence records with source/host/artifact provenance fields."',
  "134": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "A recorded owner-component mapping for the persistent/externally visible effects of existing native topology, prebuilt CLI, and Node-API, backed by code references or tests."',
  "141": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "A recorded baseline describing the current implementation and the expected effect for Canonical transition and cleanup (real caller rewiring and managed retirement), linked to the workstream\'s evidence."',
  "152": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Persisted record with the named fields."',
  "153": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Measured/verified proof record on the candidate."',
  "155": 'Batch 23 re-triage (artifact, not n/a): no recorded evidence artifact yet — needs "Recorded benchmark comparison."',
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
  if (!row) throw new Error(`[b38 lane1] ${WS} ledger has no row ${id}`);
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
    throw new Error(`[b38 lane1] ${WS}:${id} has unexpected ledger status ${row.status}`);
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
  const home = mkTmp('b38home-');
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
export function cargoMetadata(root) {
  const r = runCargo(['metadata', '--format-version', '1', '--no-deps'], { cwd: root });
  if (r.status !== 0) throw new Error(`cargo metadata failed: ${r.stderr.slice(0, 400)}`);
  return JSON.parse(r.stdout);
}

// The real route-task CLI (shipped catalog + fixture skill files), with an isolated HOME so no
// dev-machine router state leaks into the fixture record.
export function runRouteTask(prompt, root, { sessionId = 's1' } = {}) {
  const home = mkHome();
  const r = runNode([path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs'),
    prompt, '--root', root, '--session-id', sessionId], { cwd: root, env: { HOME: home, USERPROFILE: home }, timeout: 120000 });
  if (r.status !== 0) throw new Error(`route-task exited ${r.status}: ${(r.stderr || r.stdout).slice(0, 400)}`);
  return { ...r, home };
}

export const routeStateOf = (root, sessionId = 's1') =>
  JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'cache', 'route-state', `${sessionId}.json`), 'utf8'));
export const routeAuditOf = (root) =>
  JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'cache', 'route-audit.json'), 'utf8'));
// The audit file is `{ entries: [...] }` — entries of one route run.
export const auditEntriesOf = (root) => (routeAuditOf(root)?.entries) ?? [];

// Install the real managed skills into a fixture project root (the layout `ukit install`
// produces), so the shipped router can actually activate them — the catalog resolves each
// entry's SKILL.md against the project root.
export function installSkillFixture(root, skillIds) {
  for (const id of skillIds) {
    const src = path.join(ROOT, 'template_project', '.claude', 'skills', id);
    const dest = path.join(root, '.claude', 'skills', id);
    fs.mkdirSync(dest, { recursive: true });
    fs.copyFileSync(path.join(src, 'SKILL.md'), path.join(dest, 'SKILL.md'));
  }
  return root;
}

// ---------------------------------------------------------------- heavy memoized bench drives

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
 * scripts/bench/native-rust-trace.mjs over its three real cargo fixture shapes
 * (standalone / workspace / mixed-language). Heavy: memoized once per test-file process.
 * The artifact dir is process-scoped and intentionally NOT registered with
 * teardownSharedDrives — a later row in the same file must still be able to read the
 * memoized artifact file after an earlier row's temp roots were torn down.
 */
let traceCache = null;
export function runTraceOnce() {
  if (traceCache) return traceCache;
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'b38trace-')); // process-scoped, untracked
  const out = path.join(outDir, 'native-rust-trace-baseline.json');
  const r = runNode([path.join(ROOT, 'scripts', 'bench', 'native-rust-trace.mjs'), '--skip-bench', '--out', out], { cwd: ROOT, timeout: 600000 });
  if (r.status !== 0) throw new Error(`native-rust-trace exited ${r.status}: ${(r.stderr || r.stdout).slice(0, 600)}`);
  if (!fs.existsSync(out)) throw new Error(`native-rust-trace wrote no artifact at ${out}`);
  traceCache = { artifact: JSON.parse(fs.readFileSync(out, 'utf8')), artifactPath: out, stdout: r.stdout, stderr: r.stderr };
  return traceCache;
}

/**
 * scripts/bench/native-parity.mjs over the shipped parity fixture (prebuilt CLI vs the JS
 * Node path). Heavy: memoized once per test-file process; artifact dir untracked like above.
 */
let parityCache = null;
export function runParityOnce() {
  if (parityCache) return parityCache;
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'b38parity-')); // process-scoped, untracked
  const out = path.join(outDir, 'native-parity-baseline.json');
  const r = runNode([path.join(ROOT, 'scripts', 'bench', 'native-parity.mjs'), '--runs', '2', '--out', out], { cwd: ROOT, timeout: 600000 });
  if (r.status !== 0) throw new Error(`native-parity exited ${r.status}: ${(r.stderr || r.stdout).slice(0, 600)}`);
  if (!fs.existsSync(out)) throw new Error(`native-parity wrote no artifact at ${out}`);
  parityCache = { artifact: JSON.parse(fs.readFileSync(out, 'utf8')), artifactPath: out };
  return parityCache;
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
    fileCount: fs.readdirSync(path.join(fixtureRoot, 'src')).filter((n) => n.endsWith('.js')).length,
    buildStdout: r.stdout,
  };
}

// provenance: the worktree commit this drive really ran on (read-only git query).
let commitCache = null;
export function worktreeCommit() {
  if (!commitCache) {
    const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 15000 });
    commitCache = r.status === 0 ? String(r.stdout).trim() : 'b38-lane1-worktree-unknown-commit';
  }
  return commitCache;
}
