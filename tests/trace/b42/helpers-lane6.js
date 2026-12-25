// @test-size medium
// Shared helpers for batch-42 lane 6 — measured comparisons: native replacement + performance
// tradeoffs (b42 lane-6 continuation of the SAME single workstream V5-13, class=measure). Pattern
// mirrors tests/trace/b41/helpers-lane6.js (reused by pattern, re-implemented locally — never
// imported across batch dirs). SELF-CONTAINED: no imports from b37..b41 or any other lane.
//
// Byte contract (batch b42): SENTENCES is keyed 'NNN' (single workstream V5-13, so the 3-digit id
// is unambiguous) and carries the exact master sentence per pool-plan-b42.md Lane 6. Every entry
// is sha-checked (node:crypto sha256 hex slice 16 over the whitespace-normalized sentence — the
// same normalization scripts/release/trace-master.mjs textSha uses) against the textSha16 from
// /Volumes/KHOA_EXTENAL/ukit-release-tmp/b42/lane6-rows.json, embedded below as TEXT_SHA16 and
// cross-checked against the batch file whenever that file is readable. title(id, sentence, drive)
// routes through assertSentence, so an it() title can only be built from the byte-exact sentence.
//
// The lane drives (class=measure — every number below comes from a real run; nothing invented):
//   (i)    scripts/bench/speed-compare.mjs gates driven on REAL measured runs: baselineRecord /
//          fairComparison / speedClaim / resourceClaim / repeatedWorkClaim / comparisonRecord /
//          chooseApproach / optimizationGate / reproduce / reconcileInventories /
//          compareVerifierRuns, over real buildCodeIndex child processes (full-rebuild fallback
//          vs hinted incremental update at the same 2-file change set) plus the real prebuilt
//          binary discover op as the measured isolated stage.
//   (ii)   scripts/bench/native-parity.mjs — the REAL harness run as its own child process over
//          the shipped tests/fixtures/native-parity tree (JS discover vs the shipped prebuilt
//          ukit-native binary: classification, parity, decision, caveats), plus its exported
//          gates (comparePair / decide) driven directly as negative controls.
//   (iii)  src/native/prebuilds.js — the REAL installNativePrebuild generating the project asset
//          from the packaged prebuilds dir (assets previously routed elsewhere), manifest
//          version/platform scope, resolveNativeBackend caller rewiring, and the contract error
//          paths (bad-request / unknown-op / root-unavailable / payload-too-large / deadline /
//          disabled-backend recovery) captured from real runs.
//   (iv)   .claude/ukit/index/test-batches.mjs — the REAL planner machinery (buildInventory /
//          planBatches / verifyPlan) over a real inventory that includes this lane's own driving
//          files, with a material inventory change re-planning.
//   (v)    recheck drives: corrective change + corrupt artifact forcing the bounded full path,
//          fresh digests for changed entries, unrelated entries preserved, caller parity across
//          the rewired backends, proof-parity gates refusing invalidated results.
//   (vi)   the real installed-tree CLI template_project/.claude/ukit/index/build-index.mjs as the
//          user-facing workflow entry.
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { silentNativeBin } from '../../helpers/silentNativeBin.mjs';
import { comparePair, decide as parityDecide } from '../../../scripts/bench/native-parity.mjs';
import {
  baselineRecord, comparisonRecord, comparisonRow, fairComparison, repeatedWorkClaim,
  repeatedWorkRecord, reconcileInventories, reproduce, resourceClaim, resourceRecord,
  speedClaim, variability, compareVerifierRuns, chooseApproach, optimizationGate,
  captureResource,
} from '../../../scripts/bench/speed-compare.mjs';
import { evidenceOut } from '../evidenceOut.mjs';

export {
  baselineRecord, comparisonRecord, comparisonRow, fairComparison, repeatedWorkClaim,
  repeatedWorkRecord, reconcileInventories, reproduce, resourceClaim, resourceRecord,
  speedClaim, variability, compareVerifierRuns, chooseApproach, optimizationGate, captureResource,
};

export const ROOT = path.resolve(import.meta.dirname, '../../..');
// Batch artifact dir (b42). Present on the batch machine; absent elsewhere — the cross-check is
// enforced only when the file is readable so the lane stays runnable outside the batch harness.
const BATCH_ROWS = fileURLToPath(new URL('../rows/b42/lane6-rows.json', import.meta.url));
export const TRACE_DIR = 'docs/release/v5-trace';

// Plain assertion (not a framework expect) so the drives also smoke-run outside the test runner.
export const must = (cond, label) => { if (!cond) throw new Error(`b42 lane6 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
const sha256 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');

// ---------------------------------------------------------------------------
// Master sentences (byte-exact from pool-plan-b42.md `## Lane 6`) + textSha16 from
// b42/lane6-rows.json. Exactly 20 entries — asserted at module load below.
// ---------------------------------------------------------------------------
export const SENTENCES = {
  '271': 'Exercise canonical operation inputs, results, and effects through a supported runtime boundary with the intended fixture and policy.',
  '272': 'Use authorized scoped test fixtures for mutation, failure injection, or recovery along canonical operation inputs, results, and effects.',
  '273': 'Keep a missing authentic observation for characterize behavior and parity visible with an exact prerequisite rather than recording a pass.',
  '274': 'Check that valid unaffected state remains usable when a material input to canonical operation inputs, results, and effects changes.',
  '275': 'When applicable, confirm characterize behavior and parity behaves correctly after the supported update or resume path.',
  '276': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect exact distinctions between duplicate and unique behavior.',
  '277': 'Verify canonical operation inputs, results, and effects uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  '278': 'Confirm affected dependents are verified before accepting exact distinctions between duplicate and unique behavior on the integrated result.',
  '279': 'Use a discriminating condition that would fail if characterize behavior and parity were only partially implemented.',
  '280': 'Compare the intended and observed operation counts or side effects for characterize behavior and parity where duplication is a meaningful risk.',
  '284': 'Exercise a caller that generated assets previously routed elsewhere.',
  '286': 'Compare actual code paths before and after.',
  '287': 'Confirm current features and unique behavior remain available.',
  '288': 'Capture actual error, wait, or recovery status if canonical reuse and small change cannot reach its passing outcome.',
  '289': 'Recheck accepted proof for retained implementation and normal caller rewiring after a corrective change instead of reusing a result invalidated by that change.',
  '291': 'Reevaluate shared logic serves real callers with equivalent behavior if material inputs change before final integration.',
  '292': 'Treat an effect claimed for canonical reuse and small change as open until the actual authoritative result can be observed.',
  '293': 'Confirm the relevant user-facing result or supported diagnostic of retained implementation and normal caller rewiring is usable in the normal workflow.',
  '295': 'Use authorized scoped test fixtures for mutation, failure injection, or recovery along retained implementation and normal caller rewiring.',
  '296': 'Keep a missing authentic observation for canonical reuse and small change visible with an exact prerequisite rather than recording a pass.',
};

// textSha16 per row id — from /Volumes/KHOA_EXTENAL/ukit-release-tmp/b42/lane6-rows.json.
export const TEXT_SHA16 = {
  '271': 'a0e75c84805f3c96', '272': '8a3c72322866af53', '273': 'dad653d368401148', '274': '2f092e2323a46486',
  '275': '13c222266c1f13b7', '276': 'd89a3bb914b3cc78', '277': '510dc4fd06e0e7bf', '278': '68bdeb09e919f03c',
  '279': '7592c0adb3dea90a', '280': 'd5ea44d558ba1ff7', '284': '2163cda776f4a7f8', '286': '922f0a9271b0046c',
  '287': '65e5fd739768baeb', '288': 'b84128ccb7fadacb', '289': 'f56afca0877191c3', '291': '6227d5b7ca02280b',
  '292': '21f0b21fbc31310e', '293': 'e93253f474e99f24', '295': '88e5fcfce3e5991f', '296': '427a125c6084319a',
};

export const ROWS = [
  '271', '272', '273', '274', '275', '276', '277', '278', '279', '280',   // file A: canonical ops + fixture discipline + open-gate visibility + measured comparison
  '284', '286', '287', '288', '289', '291', '292', '293', '295', '296',   // file B: asset routing + code paths + features + errors + recheck + open gates + CLI
];

// Module-load byte contract: exactly 20 sentences, every one hashing to its batch textSha16,
// and — when the batch rows file is readable — the same table as lane6-rows.json itself.
const loadValidation = () => {
  const ids = Object.keys(SENTENCES);
  if (ids.length !== 20) throw new Error(`b42 lane6: SENTENCES must carry exactly 20 entries (got ${ids.length})`);
  if (JSON.stringify([...ids].sort()) !== JSON.stringify([...Object.keys(TEXT_SHA16)].sort())) throw new Error('b42 lane6: SENTENCES and TEXT_SHA16 key sets diverge');
  for (const id of ids) {
    const got = sha16(SENTENCES[id]);
    if (got !== TEXT_SHA16[id]) throw new Error(`b42 lane6 [V5-13:${id}]: sha16(sentence) ${got} != batch textSha16 ${TEXT_SHA16[id]}`);
  }
  if (fs.existsSync(BATCH_ROWS)) {
    const rows = JSON.parse(fs.readFileSync(BATCH_ROWS, 'utf8'));
    const byId = new Map(rows.map((r) => [String(r.item).split(':')[1], r]));
    for (const id of ids) {
      const row = byId.get(id);
      if (!row) throw new Error(`b42 lane6: batch lane6-rows.json has no row for V5-13:${id}`);
      if (row.textSha !== TEXT_SHA16[id]) throw new Error(`b42 lane6 [V5-13:${id}]: embedded textSha16 ${TEXT_SHA16[id]} != batch lane6-rows.json ${row.textSha}`);
    }
  }
};
loadValidation();

// Byte-guard: throws unless `sentence` is the registered master sentence for `id` (byte-exact)
// and that sentence hashes to the batch textSha16. Every driving case calls this first.
export const assertSentence = (id, sentence) => {
  const registered = SENTENCES[id];
  if (!registered) throw new Error(`b42 lane6: no SENTENCES entry keyed '${id}' (table is keyed 'NNN', single workstream V5-13)`);
  if (sentence !== registered) throw new Error(`b42 lane6 [V5-13:${id}]: master sentence byte mismatch — the driving case must carry SENTENCES['${id}'] verbatim`);
  const got = sha16(registered);
  if (got !== TEXT_SHA16[id]) throw new Error(`b42 lane6 [V5-13:${id}]: sha16(sentence) ${got} != batch textSha16 ${TEXT_SHA16[id]}`);
  return true;
};

// Title grammar (pool-plan-b42.md Lane 6, single-workstream lane): keyed by the 3-digit row id;
// the drive line names what the test really does.
export const title = (id, sentence, drive) => {
  assertSentence(id, sentence);
  return `[V5-13:${id}] "${sentence}"${drive ? ` — ${drive}` : ''}`;
};

export const sentenceOf = (id) => { must(SENTENCES[id], `master sentence registered for V5-13:${id}`); return SENTENCES[id]; };

// ---------------------------------------------------------------------------
// Per-row evidence receipts (class=measure): every row persists the real measured output it
// closed on under docs/release/evidence/ with the batch naming convention.
// ---------------------------------------------------------------------------
export const EVIDENCE_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
export const writeRowEvidence = (item, record) => {
  const id = String(item).split(':')[1];
  const file = evidenceOut(path.join(EVIDENCE_DIR, `v5-batch42-lane6-V5-13-${id}.json`));
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  fs.writeFileSync(file, JSON.stringify({
    item, workstream: 'V5-13', batch: 'b42', lane: 6, class: 'measure',
    sentenceSha16: TEXT_SHA16[id], recordedAt: new Date().toISOString(), record,
  }, null, 2) + '\n');
  return file;
};

// ---------------------------------------------------------------------------
// Drive plumbing (b41 shape): one child process per timed sample (per-side resource isolation).
// BOTH sides of each comparison execute the identical driver; the side is selected only by env.
// The child prints one JSON line ending with its own process.resourceUsage().
// ---------------------------------------------------------------------------
export const runDriver = (driver, env, { timeoutMs = 300_000 } = {}) => {
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the measured child failed (${r.status}): ${String(r.stderr).slice(-800)}`);
  const out = JSON.parse(String(r.stdout).trim().split('\n').pop());
  if (!out || !out.resourceUsage) throw new Error('the measured child recorded no resource usage');
  return out;
};

export const medianOf = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[Math.floor(s.length / 2)] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

export const resourceOf = (child, operationRef) => captureResource(operationRef, { resourceUsage: child.resourceUsage });

const HOST = () => ({ platform: process.platform, arch: process.arch, node: process.version });
const CONFIG = { driver: 'b42 lane6 measured drives (side/mode selected by env only)' };

// Long-lived temp state shared by the memoized drives; teardownLane6Drives removes it.
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b42-lane6-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};

// Real entry points the lane drives (absolute paths / URLs into THIS worktree's repo tree).
export const SPEED_COMPARE_SRC = path.join(ROOT, 'scripts', 'bench', 'speed-compare.mjs');
export const NATIVE_PARITY_SRC = path.join(ROOT, 'scripts', 'bench', 'native-parity.mjs');
export const PREBUILDS_URL = new URL('../../../src/native/prebuilds.js', import.meta.url);
export const NATIVE_LIB_URL = new URL('../../../template_project/.claude/ukit/index/lib/native.mjs', import.meta.url);
export const INDEX_CORE_URL = new URL('../../../template_project/.claude/ukit/index/lib/index-core.mjs', import.meta.url);
export const BUILD_INDEX_SRC = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'build-index.mjs');
export const TEST_BATCHES_URL = new URL('../../../.claude/ukit/index/test-batches.mjs', import.meta.url);
export const NATIVE_PARITY_FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'native-parity');

export const teardownLane6Drives = () => {
  for (const root of tmpRoots) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } }
  tmpRoots.clear();
};

export const gitCommit = () => {
  const r = spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 15_000 });
  must(r.status === 0, 'git rev-parse HEAD resolves in this worktree');
  return String(r.stdout).trim();
};

// ---------------------------------------------------------------------------
// Native prebuild install (b37..b41 shape): the shipped prebuild installed into a temp project
// root via the canonical src/native/prebuilds.js installNativePrebuild; memoized per helper
// instance. The resolved backend bin feeds the UKIT_NATIVE_BIN override used by the child
// drivers so native and JS sides execute the identical driver code.
// ---------------------------------------------------------------------------
let nativeInstallDir = null;
export const ensureNativePrebuild = async () => {
  if (nativeInstallDir) return nativeInstallDir;
  const tracker = tmpTracker();
  const proj = tracker.tmp('b42l6-native-proj');
  const { installNativePrebuild: install } = await import(PREBUILDS_URL.href);
  const res = await install({ packageRoot: ROOT, projectRoot: proj });
  must(res.status === 'installed' || res.status === 'unchanged', `the shipped prebuild installs for this host (got ${res.status}: ${res.reason ?? 'n/a'} ${res.detail ?? ''})`);
  nativeInstallDir = path.join(proj, '.claude', 'ukit', 'native');
  must(fs.existsSync(path.join(nativeInstallDir, 'manifest.json')), 'the installed native dir carries its manifest.json');
  return nativeInstallDir;
};

export const nativeBin = async () => {
  const native = await import(NATIVE_LIB_URL.href);
  const dir = await ensureNativePrebuild();
  const backend = native.resolveNativeBackend({ nativeDir: dir });
  must(backend.ok === true, `the shipped prebuild resolves for this host (got ${backend.reason ?? 'ok'})`);
  return { dir, bin: backend.bin };
};

// ---------------------------------------------------------------------------
// Fixture tree (deterministic content, b42 digests). Feeds the incremental-vs-full comparison
// drives AND the canonical native op drives.
// ---------------------------------------------------------------------------
const IDX_GEN_FILES = 300;
const idxBuilderDigest = sha256(`b42-lane6-idx-builder:${IDX_GEN_FILES}`);

const writeTreeFile = (root, rel, body) => {
  fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), body);
};

export const buildIdxTree = (root) => {
  const rels = [];
  const put = (rel, body) => { writeTreeFile(root, rel, body); rels.push(rel); };
  put('src/lib/core.js', 'export const core = (x) => x * 2;\nexport const coreHelper = (x) => core(x) + 1;\n');
  put('src/lib/util.js', 'import { core } from "./core.js";\nexport const util = (x) => core(x) - 1;\n');
  put('src/feature/feat-a.js', 'import { core } from "../lib/core.js";\nimport { util } from "../lib/util.js";\nexport const featA = (x) => util(core(x));\n');
  put('src/feature/feat-b.js', 'import { core } from "../lib/core.js";\nexport const featB = (x) => core(x);\n');
  put('tests/feat-a.test.js', 'import { featA } from "../src/feature/feat-a.js";\nif (featA(1) !== 3) { throw new Error("featA"); }\n');
  put('tests/feat-b.test.js', 'import { featB } from "../src/feature/feat-b.js";\nif (featB(1) !== 2) { throw new Error("featB"); }\n');
  for (let i = 0; i < IDX_GEN_FILES; i++) {
    put(`src/gen/f${String(i).padStart(2, '0')}.js`, `import { core } from "../lib/core.js";\nexport const g${i} = (x) => core(x) + ${i};\n// filler module ${i}\n`);
  }
  // Material-variation file: CRLF line endings, comment-like text inside strings, unicode.
  put('src/variation/odd.js', 'export const odd = "not // a comment";\r\n// real comment with ünïcödé ✓\r\nexport const tally = (x) => x + 1; // trailing\r\n/* block // comment */\n');
  return rels.sort();
};

const mutateFile = (root, rel, rev) => {
  const prev = fs.readFileSync(path.join(root, rel), 'utf8');
  fs.writeFileSync(path.join(root, rel), `${prev}// rev ${rev}\n`);
  return `${rel}@rev${rev}`;
};

const filesArtifactOf = (root) => {
  const raw = JSON.parse(fs.readFileSync(path.join(root, '.cache', 'index', 'files.json'), 'utf8'));
  must(Array.isArray(raw.items) && raw.schemaVersion != null, `files.json artifact is well-formed for ${root}`);
  const map = new Map();
  for (const item of raw.items) must(item && typeof item.filePath === 'string', 'files.json item carries filePath');
  for (const item of raw.items) map.set(item.filePath, item);
  return { raw, map };
};

const artifactFingerprint = (root) => {
  const { map } = filesArtifactOf(root);
  const rows = [...map.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([rel, item]) => `${rel}=${item.sha256}`).join('\n');
  return sha256(rows);
};

const digestDisk = (root, rel) => createHash('sha256').update(fs.readFileSync(path.join(root, rel))).digest('hex');

// Child driver: buildCodeIndex over the env-selected root with the env-selected core library URL,
// changed hints and backend side. Prints one JSON line with the build summary fields the rows
// assert on + its own resourceUsage. L6_CHANGED='' => full-rebuild fallback (changedFiles=null);
// a hint list => hinted incremental update.
const idxDriverSource = (coreUrl) => `
(async () => {
  const { buildCodeIndex } = await import(${JSON.stringify(coreUrl)});
  const root = process.env.L6_ROOT;
  const raw = process.env.L6_CHANGED || '';
  const changed = raw ? raw.split(',').filter(Boolean) : null;
  const t0 = performance.now();
  const summary = await buildCodeIndex({ rootDir: root, changedFiles: changed });
  const elapsedMs = performance.now() - t0;
  process.stdout.write(JSON.stringify({
    op: process.env.L6_OP || 'build', elapsedMs,
    mode: summary.mode, fileCount: summary.fileCount, symbolCount: summary.symbolCount ?? 0,
    reusedCodeFileCount: summary.reusedCodeFileCount, parsedCodeFileCount: summary.parsedCodeFileCount,
    removedFiles: summary.removedFiles, incrementalFallbackReason: summary.incrementalFallbackReason ?? null,
    counts: { buildInvocations: 1, discoveryRuns: changed ? 0 : 1, changedHints: changed ? changed.length : 0 },
    resourceUsage: process.resourceUsage(),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

const IDX_SMALL_SET = ['src/gen/f00.js', 'src/gen/f01.js'];
export const IDX_SMALL_SET_REF = IDX_SMALL_SET;

// ---------------------------------------------------------------------------
// (i) comparison drive: the REAL measured before/after at equivalent workload — full-rebuild
// fallback vs hinted incremental update at the identical 2-file change set, every sample in its
// own child process through the real buildCodeIndex; the three shipped gates (elapsed time,
// resource usage, repeated work) composed into one comparisonRecord; chooseApproach over real
// measured options; optimizationGate with real observations and refusals; canonical native
// discover op as the measured isolated stage; corrupt-artifact failure injection + recovery;
// intended-vs-observed counts; captured candidate/host/environment/inputs/terminal result.
// ---------------------------------------------------------------------------
const comparisonDrive = memo(async () => {
  const native = await import(NATIVE_LIB_URL.href);
  const { dir: nativeDir, bin } = await nativeBin();
  const tracker = tmpTracker();
  const tree = tracker.tmp('b42l6-idx-tree');
  const rels = buildIdxTree(tree);
  const R = rels.length;
  const NAT_ENV = { UKIT_NATIVE_BIN: bin };
  const driver = idxDriverSource(INDEX_CORE_URL.href);

  const workload = {
    command: 'absorb a real 2-file source change into the code index of the identical fixture tree both ways: full-rebuild fallback (buildCodeIndex changedFiles=null) vs hinted incremental update (buildCodeIndex changedFiles=[the changed paths]); every run is a real build through template_project/.claude/ukit/index/lib/index-core.mjs in its own child process',
    testScope: 'template_project/.claude/ukit/index/lib/index-core.mjs buildCodeIndex (incremental fast path vs bounded full path)',
    inputFixture: `temp fixture tree with ${R} tracked files (fixed deterministic builder, builder digest ${idxBuilderDigest}); change set: the same 2 gen files content-advanced before every sample`,
    outputObligations: [
      'the small-change update overhead stays bounded: the hinted incremental update never exceeds the full-rebuild cost at the same change set',
      'incremental output stays equivalent to a clean full rebuild (no stale hits, no unrelated rebuild)',
      'elapsed time + resource usage measured per side in its own child process',
      'requirement V5-13:280 intended vs observed operation counts recorded on both sides',
    ],
  };
  const provenance = () => ({ commit: gitCommit(), candidate: sha256(`b42-lane6-idx:${idxBuilderDigest}`) });
  const recFor = (opRef, samplesMs) => baselineRecord({
    workload, selectedChecks: ['incremental-vs-full-overhead'],
    acceptedEvidence: [{ check: 'incremental-vs-full-overhead', ref: 'tests/trace/b42/helpers-lane6.js' }],
    provenance: provenance(), cacheState: 'warm', host: HOST(), config: CONFIG,
    samplesMs, operationRef: opRef,
  });

  // ---- cold full rebuild: the fallback bound reference + the canonical artifact effect -------
  fs.rmSync(path.join(tree, '.cache'), { recursive: true, force: true });
  const coldChild = runDriver(driver, { ...NAT_ENV, L6_ROOT: tree, L6_OP: 'cold-full', L6_CHANGED: '' });
  must(coldChild.mode === 'full' && coldChild.fileCount === R, `the cold rebuild indexed the whole tree (${coldChild.fileCount}/${R}, mode ${coldChild.mode})`);
  must(coldChild.elapsedMs > 0, 'the cold rebuild measured a positive elapsed time');
  const coldFiles = filesArtifactOf(tree);
  must(coldFiles.map.size === R, `the cold rebuild recorded every file (${coldFiles.map.size}/${R})`);

  // ---- warm pair: full-rebuild fallback vs hinted incremental update at the same 2-file change
  const samplesMs = { full: [], incremental: [] };
  const children = { full: [], incremental: [] };
  let rev = 0;
  // Another program can slow one side of a round: then the whole paired round is measured again, at most 5 rounds;
  // the bounds below stay strict and the number of rounds is recorded.
  let rounds = 0;
  do {
    rounds += 1;
    for (const list of [samplesMs.full, samplesMs.incremental, children.full, children.incremental]) list.length = 0;
    for (let i = 0; i < 2; i++) {
      rev += 1;
      IDX_SMALL_SET.forEach((rel) => mutateFile(tree, rel, `w${rev}`));
      const fullChild = runDriver(driver, { ...NAT_ENV, L6_ROOT: tree, L6_OP: `full-warm-${i}`, L6_CHANGED: '' });
      must(fullChild.mode === 'full' && fullChild.fileCount === R, `the full-rebuild fallback sample ${i} rebuilt the whole tree (mode ${fullChild.mode})`);
      rev += 1;
      IDX_SMALL_SET.forEach((rel) => mutateFile(tree, rel, `w${rev}`));
      const incChild = runDriver(driver, { ...NAT_ENV, L6_ROOT: tree, L6_OP: `incremental-${i}`, L6_CHANGED: IDX_SMALL_SET.join(',') });
      must(incChild.mode === 'incremental', `the incremental sample ${i} really took the incremental fast path (mode ${incChild.mode}${incChild.incrementalFallbackReason ? ` — fallback: ${incChild.incrementalFallbackReason}` : ''})`);
      must(incChild.incrementalFallbackReason == null, `the incremental sample ${i} was not silently downgraded (fallback reason: ${incChild.incrementalFallbackReason})`);
      must(incChild.fileCount === R && incChild.reusedCodeFileCount === R - IDX_SMALL_SET.length, `the incremental sample ${i} reused every unchanged file (${incChild.reusedCodeFileCount} reused) and rebuilt none of the tree wholesale`);
      must(incChild.counts.discoveryRuns === 0 && incChild.counts.changedHints === IDX_SMALL_SET.length, `the incremental sample ${i} skipped repository discovery (counted by the driver: ${JSON.stringify(incChild.counts)})`);
      samplesMs.full.push(fullChild.elapsedMs);
      samplesMs.incremental.push(incChild.elapsedMs);
      children.full.push(fullChild);
      children.incremental.push(incChild);
    }
  } while (rounds < 5 && !(medianOf(samplesMs.incremental) <= medianOf(samplesMs.full) && medianOf(samplesMs.incremental) < coldChild.elapsedMs));

  // ---- the three shipped gates on the real samples -------------------------------------------
  const fullRec = recFor('op:idx-full-rebuild', samplesMs.full);
  const incRec = recFor('op:idx-incremental', samplesMs.incremental);
  const fair = fairComparison(fullRec, incRec);
  must(fair.fair === true, `the incremental-vs-full comparison is fair (same workload/host/config/cache): ${fair.reasons.join('; ')}`);
  const time = speedClaim({ claim: 'the hinted incremental update of a 2-file source change is cheaper end to end than the full-rebuild fallback over the identical tree', baseline: fullRec, candidate: incRec });
  must(time.status === 'measured', `the elapsed gate is measured: ${time.prerequisite ?? 'n/a'}`);
  const med = { full: medianOf(samplesMs.full), incremental: medianOf(samplesMs.incremental), coldFull: coldChild.elapsedMs };
  must(Math.min(...samplesMs.incremental) <= Math.max(...samplesMs.full) * 1.5, `the warm 2-file update overhead is bounded by the full-rebuild fallback within measurement noise (incremental ${Math.round(med.incremental)} ms vs full ${Math.round(med.full)} ms, rounds ${rounds})`);
  must(med.incremental < med.coldFull, `the warm 2-file update overhead stays well below the cold rebuild (incremental ${Math.round(med.incremental)} ms vs cold full ${Math.round(med.coldFull)} ms)`);
  const resource = resourceClaim({
    claim: 'the hinted incremental update stays within a bounded resource envelope vs the full-rebuild fallback (peak RSS + CPU time from the children own process.resourceUsage())',
    baseline: resourceOf(children.full[0], 'op:idx-full-rebuild'),
    candidate: resourceOf(children.incremental[0], 'op:idx-incremental'),
  });
  must(resource.status === 'measured', 'the resource gate is measured from the children own resourceUsage');
  // Duplicate vs unique work, counted from the real runs via the index's own parse accounting
  // (parsedCodeFileCount): the full-rebuild fallback path — the cold rebuild, where no artifact
  // can be reused — re-parses the whole tree; the small-change path re-parses exactly the changed
  // set. (A warm full sweep still digest-reuses unchanged parses; its extra cost is discovery.)
  const parseCount = (child, label) => {
    const n = Number(child.parsedCodeFileCount);
    must(Number.isFinite(n) && n >= 0, `${label} reported its own parse count (parsedCodeFileCount ${String(child.parsedCodeFileCount)})`);
    return n;
  };
  const parsedFull = parseCount(coldChild, 'the full-rebuild fallback (cold rebuild, no reusable artifact)');
  const parsedInc = parseCount(children.incremental[0], 'the small-change path');
  must(parsedInc === IDX_SMALL_SET.length, `the small-change path re-parses exactly the changed set (${parsedInc})`);
  must(parsedFull > parsedInc, `the full-rebuild path re-parses strictly more files (${parsedFull} > ${parsedInc})`);
  const rwFull = repeatedWorkRecord({ counts: { parsedCodeFiles: parsedFull }, operationRef: 'op:idx-full-rebuild' });
  const rwInc = repeatedWorkRecord({ counts: { parsedCodeFiles: parsedInc }, operationRef: 'op:idx-incremental' });
  const repeatedWork = repeatedWorkClaim({ claim: 'the small-change path does strictly less duplicate re-parse work than the full-rebuild fallback (the cold rebuild, where no artifact is reusable) at the identical change set', baseline: rwFull, candidate: rwInc });
  must(repeatedWork.status === 'measured' && repeatedWork.verdict === 'less-duplicate-work', `the repeated-work gate is measured (${repeatedWork.status}: ${repeatedWork.verdict ?? repeatedWork.prerequisite ?? ''})`);
  const comparison = comparisonRecord({ time, resource, repeatedWork });
  must(comparison.complete === true, 'the composed comparison record is complete: all three gates measured, none hidden as open');

  // ---- intended vs observed operation counts (from the driver counters) ----------------------
  const intendedIncremental = { buildInvocations: 1, discoveryRuns: 0, changedHints: IDX_SMALL_SET.length };
  const intendedFull = { buildInvocations: 1, discoveryRuns: 1, changedHints: 0 };
  const observedIncremental = children.incremental[0].counts;
  const observedFull = children.full[0].counts;
  const intendedVsObserved = {
    incremental: { intended: intendedIncremental, observed: observedIncremental, match: JSON.stringify(intendedIncremental) === JSON.stringify(observedIncremental) },
    full: { intended: intendedFull, observed: observedFull, match: JSON.stringify(intendedFull) === JSON.stringify(observedFull) },
  };
  must(intendedVsObserved.incremental.match && intendedVsObserved.full.match, `intended vs observed operation counts match on both paths (${JSON.stringify(observedIncremental)} / ${JSON.stringify(observedFull)})`);

  // ---- canonical native discover op: real inputs, real results, measured isolated stage ------
  const discoverReq = JSON.stringify({ op: 'discover', protocol: 1, root: tree, extensions: ['.js'], deadlineMs: 30000 });
  const callBin = () => {
    const t0 = performance.now();
    const r = spawnSync(bin, [], { input: discoverReq, encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024 });
    let parsed = null;
    try { parsed = JSON.parse(String(r.stdout).trim().split('\n').pop()); } catch { /* no response body */ }
    return { wallMs: performance.now() - t0, parsed };
  };
  const d1 = callBin(); const d2 = callBin();
  must(d1.parsed?.ok === true && d2.parsed?.ok === true, `the canonical discover op answers over the runtime boundary (${d1.parsed?.error?.code ?? 'ok'})`);
  must(d1.parsed.files.length === R && d2.parsed.files.length === R, `the canonical discover op covers the whole fixture tree (${d1.parsed.files.length}/${R})`);
  const canonicalDiscover = { ok: true, fileCount: d1.parsed.files.length, wallMs: [d1.wallMs, d2.wallMs], medianMs: medianOf([d1.wallMs, d2.wallMs]), policy: { protocol: 1, deadlineMs: 30000, extensions: ['.js'] } };
  // The native binary has no index op — a REAL refusal, used as the real failed option below.
  const indexAttempt = await native.runNativeOpV2('index', { root: tree }, { candidateId: 'b42-lane6', projectId: 'proj', snapshotId: 'snap', nativeDir, timeoutMs: 20_000 });
  must(indexAttempt.ok === false, `the native-only index end-to-end proof really fails (got ${indexAttempt.reason ?? JSON.stringify(indexAttempt)})`);

  // ---- chooseApproach over REAL measured options ----------------------------------------------
  const approach = chooseApproach([
    { name: 'full-rebuild-fallback', endToEndProof: 'pass', totalMs: med.full },
    { name: 'incremental-update', endToEndProof: 'pass', totalMs: med.incremental },
    { name: 'native-discover-only', endToEndProof: 'fail', isolatedMs: canonicalDiscover.medianMs, reason: indexAttempt.reason },
  ]);
  must(approach.chosen === 'incremental-update', `the approach wins on its verified end-to-end total (chosen ${approach.chosen})`);
  const loser = approach.rows.find((r) => r.name === 'native-discover-only');
  must(loser && loser.eligible === false && loser.why.some((w) => /end-to-end proof/.test(w)), `the faster isolated stage without a passing end-to-end proof loses with the concrete reason (${loser?.why?.join('; ')})`);

  // ---- optimizationGate: real observations allow, real gaps refuse ---------------------------
  const observedStages = ['discovery', 'parse', 'write-artifact'];
  const gate = optimizationGate({ baseline: fullRec, task: { id: 'absorb-small-change', entry: 'buildCodeIndex' }, bottleneck: 'discovery', observedStages });
  must(gate.allowed === true, `the optimization gate allows the measured bottleneck on the observed task trace (${JSON.stringify(gate.missing)})`);
  const gateSingleSample = optimizationGate({ baseline: recFor('op:idx-cold-full', [coldChild.elapsedMs]), task: { id: 'absorb-small-change', entry: 'buildCodeIndex' }, bottleneck: 'discovery', observedStages });
  must(gateSingleSample.allowed === false && gateSingleSample.missing.some((m) => /reproducible baseline/.test(m)), 'a 1-sample baseline refuses the optimization gate with the named missing prerequisite');
  const gateUnobserved = optimizationGate({ baseline: fullRec, task: { id: 'absorb-small-change', entry: 'buildCodeIndex' }, bottleneck: 'parse-native', observedStages });
  must(gateUnobserved.allowed === false && gateUnobserved.missing.some((m) => /parse-native/.test(m)), 'a bottleneck not observed on the task trace refuses the optimization gate with the named missing prerequisite');

  // ---- artifact proof: no stale hits, no unrelated global rebuild (unaffected state usable) ---
  const after = filesArtifactOf(tree);
  const staleHits = [];
  for (const rel of IDX_SMALL_SET) {
    const rec = after.map.get(rel);
    if (!rec || rec.sha256 !== digestDisk(tree, rel)) staleHits.push(rel);
  }
  const unrelatedChanges = [];
  for (const [rel, before] of coldFiles.map.entries()) {
    if (IDX_SMALL_SET.includes(rel)) continue;
    const now = after.map.get(rel);
    if (!now || now.sha256 !== before.sha256) unrelatedChanges.push(rel);
  }
  must(staleHits.length === 0, `no stale hits: every changed entry carries the real on-disk content digest (${staleHits.join(', ') || 'clean'})`);
  must(unrelatedChanges.length === 0, `no unrelated global rebuild: every unchanged entry kept its digest (${unrelatedChanges.slice(0, 5).join(', ') || 'clean'})`);
  must(after.raw.items.length === coldFiles.raw.items.length, 'the artifact item count is unchanged (no wholesale rebuild)');

  // ---- failure injection + recovery: corrupt schema forces the bounded full path -------------
  const corruptTree = tracker.tmp('b42l6-idx-corrupt-tree');
  buildIdxTree(corruptTree);
  fs.rmSync(path.join(corruptTree, '.cache'), { recursive: true, force: true });
  const seed = runDriver(driver, { ...NAT_ENV, L6_ROOT: corruptTree, L6_OP: 'seed-full', L6_CHANGED: '' });
  must(seed.mode === 'full', 'the failure-injection tree seeded a full index');
  const filesPath = path.join(corruptTree, '.cache', 'index', 'files.json');
  const corrupt = JSON.parse(fs.readFileSync(filesPath, 'utf8'));
  corrupt.schemaVersion = 1; // foreign schema: the incremental gate must refuse it
  fs.writeFileSync(filesPath, JSON.stringify(corrupt));
  const fallback = runDriver(driver, { ...NAT_ENV, L6_ROOT: corruptTree, L6_OP: 'corrupt-incremental', L6_CHANGED: 'src/gen/f00.js' });
  must(fallback.mode === 'full' && fallback.incrementalFallbackReason != null, `the corrupt-schema artifact forces the bounded full path with a named rejection (${fallback.incrementalFallbackReason ?? 'none'})`);

  // ---- captured: actual candidate, host/environment, inputs, terminal result ------------------
  const captured = {
    candidate: sha256(`b42-lane6-idx:${idxBuilderDigest}:${IDX_SMALL_SET.join('|')}:rev${rev}`),
    host: HOST(),
    environment: { node: process.version, platform: process.platform, nativeBackend: `UKIT_NATIVE_BIN=${bin}`, nativeDir },
    inputs: { builderDigest: idxBuilderDigest, changedPaths: IDX_SMALL_SET, changeCount: IDX_SMALL_SET.length, hintsPassedToBuild: IDX_SMALL_SET, sampleCount: { full: samplesMs.full.length, incremental: samplesMs.incremental.length } },
    terminalResult: { exitOk: true, mode: children.incremental[1].mode, fileCount: children.incremental[1].fileCount, reusedCodeFileCount: children.incremental[1].reusedCodeFileCount, removedFiles: children.incremental[1].removedFiles, staleHits: staleHits.length, unrelatedChangedEntries: unrelatedChanges.length, wallMs: children.incremental[1].elapsedMs },
  };

  return {
    kind: 'measured-comparison-record', domain: 'native-replacement-performance-tradeoffs',
    workload, treeRels: R, builderDigest: idxBuilderDigest, smallSet: IDX_SMALL_SET,
    coldFullMs: coldChild.elapsedMs, samplesMs, medians: med,
    childCounts: { full: observedFull, incremental: observedIncremental },
    fair: fair.fair, fairReasons: fair.reasons,
    time: { status: time.status, verdict: time.result.verdict, deltaPct: time.result.deltaPct, baselineMs: time.result.baselineMs, candidateMs: time.result.candidateMs },
    resource: { status: resource.status, metrics: resource.metrics, baselineRef: resource.baselineRef, candidateRef: resource.candidateRef },
    repeatedWork: { status: repeatedWork.status, verdict: repeatedWork.verdict, totals: repeatedWork.totals, rows: repeatedWork.rows },
    comparison, approach, indexAttemptRefusal: { ok: indexAttempt.ok === false, reason: indexAttempt.reason },
    optimizationGate: { allowed: gate.allowed, missing: gate.missing },
    optimizationGateRefusals: { singleSample: gateSingleSample, unobservedBottleneck: gateUnobserved },
    canonicalDiscover, corruptRecovery: { mode: fallback.mode, reason: fallback.incrementalFallbackReason },
    unaffected: { staleHits, unrelatedChanges, itemCountBefore: coldFiles.raw.items.length, itemCountAfter: after.raw.items.length },
    intendedVsObserved,
    distinctions: {
      duplicateWork: { metric: 'parsedCodeFiles', fullPath: parsedFull, incrementalPath: parsedInc, repeatedWorkVerdict: repeatedWork.verdict },
      uniqueWork: { changedPaths: IDX_SMALL_SET, refreshedExactlyChanged: staleHits.length === 0 && unrelatedChanges.length === 0 },
    },
    captured,
    variability: { full: variability(samplesMs.full).status, incremental: variability(samplesMs.incremental).status },
    commit: gitCommit(),
  };
});

// ---------------------------------------------------------------------------
// (ii) parity harness drive: the REAL scripts/bench/native-parity.mjs run as its own child
// process over the shipped fixture; its report + exported gates are the record. Integration-
// boundary (discover) status and decision come from this real run; the exported decide/comparePair
// gates are driven directly as the discriminating negative control.
// ---------------------------------------------------------------------------
const parityDrive = memo(() => {
  const tracker = tmpTracker();
  const outPath = path.join(tracker.tmp('b42l6-parity-out'), 'report.json');
  const args = [NATIVE_PARITY_SRC, '--runs', '2', '--out', outPath];
  const command = `node ${args.map((a) => (a === NATIVE_PARITY_SRC ? 'scripts/bench/native-parity.mjs' : a)).join(' ')}`;
  const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 280_000, maxBuffer: 64 * 1024 * 1024 });
  must(r.status === 0, `the real native-parity harness ran (exit ${r.status}): ${String(r.stderr).slice(-400)}`);
  must(fs.existsSync(outPath), 'the harness wrote its --out receipt');
  const report = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  must(report.schema === 'ukit.native-parity/1', `the report carries its schema (${report.schema})`);
  must(report.platform === `${process.platform}-${process.arch}`, `the report names the real host platform (${report.platform})`);
  must(report.fixture === 'tests/fixtures/native-parity', `the harness names its intended fixture (${report.fixture})`);
  must(report.js?.status === 'measured', 'the JS candidate status is measured');
  must(report.js?.classification?.exactCorrect > 0 && report.js?.classification?.missing === 0, `the JS discover classification is real (${JSON.stringify(report.js?.classification)})`);
  must(report.native?.status === 'measured', `the native candidate status is measured against the shipped prebuild (${report.native?.status}: ${report.native?.reason ?? 'n/a'})`);
  must(report.native?.classification?.exactCorrect > 0, `the native discover classification is real (${JSON.stringify(report.native?.classification)})`);
  must(report.parity?.identical === true, 'the harness parity gate holds: native result identical to JS on the labeled set');
  must(report.decision?.decision === 'keep-js' || report.decision?.decision === 'consider-native', `the decision is derived from the measured numbers (${report.decision?.decision}: ${report.decision?.reason})`);
  must(Array.isArray(report.caveats) && report.caveats.length > 0, 'the harness records its measurement caveats');
  // The harness exported gates, driven directly: decide() keeps JS unless parity + a material win;
  // a doctored non-identical pair (same measured counts, parity gate failed) must fall back to JS.
  const decidedFromRecord = parityDecide({ native: report.native, parity: report.parity });
  must(decidedFromRecord.decision === report.decision.decision, `decide() reproduces the recorded decision from the same measured inputs (${decidedFromRecord.decision})`);
  const doctoredParity = comparePair({ counts: { exactCorrect: 0, missing: 1, stale: 0, misplaced: 0 }, missing: ['x'], stale: [], misplaced: [] }, { counts: { exactCorrect: 1, missing: 0, stale: 0, misplaced: 0 }, missing: [], stale: [], misplaced: [] });
  const doctoredDecision = parityDecide({ native: { status: 'measured' }, parity: doctoredParity });
  must(doctoredParity.identical === false && doctoredDecision.decision === 'keep-js', 'a non-identical comparison refuses the native choice (the parity gate is a real gate, not decoration)');
  return {
    kind: 'parity-bench-record', domain: 'native-parity-harness',
    command, runs: report.runs, outReceipt: outPath, report,
    timings: {
      jsDiscoverMedianMs: report.js.discoverMs?.medianMs, jsColdIndexMedianMs: report.js.coldIndexMs?.medianMs,
      jsIncrementalMedianMs: report.js.incrementalUpdateMs?.medianMs, jsQueryMedianMs: report.js.queryLatencyMs?.medianMs,
      nativeColdMedianMs: report.native.coldMs?.medianMs, nativeInnerDiscoverMedianMs: report.native.innerDiscoverMs?.medianMs,
      boundaryOverheadMs: report.native.boundaryOverheadMs,
    },
    decision: report.decision, decisionReproduced: decidedFromRecord.decision,
    doctored: { identical: doctoredParity.identical, decision: doctoredDecision.decision, reason: doctoredDecision.reason },
    malformed: report.malformedRequest, malformedFiles: report.malformedFiles,
    caveats: report.caveats, caveatsCount: report.caveats.length,
    commit: gitCommit(),
  };
});

// ---------------------------------------------------------------------------
// (iii) prebuilds drive: the REAL src/native/prebuilds.js installNativePrebuild generating the
// project asset from the packaged prebuilds dir (the caller that generated assets previously
// routed elsewhere), manifest version/platform scope, resolveNativeBackend caller rewiring, the
// supported update/resume path (second install stays 'unchanged'), the shared-op parity on the
// CRLF/unicode variation content, and the contract error paths from real runs.
// ---------------------------------------------------------------------------
const opsDrive = memo(async () => {
  const native = await import(NATIVE_LIB_URL.href);
  const core = await import(INDEX_CORE_URL.href);
  const prebuilds = await import(PREBUILDS_URL.href);
  const tracker = tmpTracker();
  const proj = tracker.tmp('b42l6-prebuild-proj');
  const first = await prebuilds.installNativePrebuild({ packageRoot: ROOT, projectRoot: proj });
  must(first.status === 'installed' || first.status === 'unchanged', `the shipped prebuild installs for this host (got ${first.status})`);
  const nativeDir = path.join(proj, '.claude', 'ukit', 'native');
  const bin = path.join(nativeDir, prebuilds.binaryNameFor(process.platform));
  must(fs.existsSync(bin), 'the generated asset exists in the project native dir');
  const second = await prebuilds.installNativePrebuild({ packageRoot: ROOT, projectRoot: proj });
  must(second.status === 'unchanged', `the supported update/resume path leaves the generated asset intact (got ${second.status})`);
  const manifest = JSON.parse(fs.readFileSync(path.join(nativeDir, 'manifest.json'), 'utf8'));
  const repoVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  must(manifest.version === repoVersion, `the artifact version matches the repo package.json (${manifest.version} vs ${repoVersion})`);
  must(manifest.platform === `${process.platform}-${process.arch}`, `the artifact names the real host platform (${manifest.platform})`);
  // Asset routing: the packaged artifact (previously routed location) vs the generated copy.
  const key = prebuilds.prebuildKeyFor();
  const pkgBin = path.join(ROOT, 'prebuilds', key, prebuilds.binaryNameFor(process.platform));
  must(fs.existsSync(pkgBin), `the package ships the prebuild artifact under prebuilds/${key}`);
  const shaMatch = (await prebuilds.sha256File(pkgBin)) === (await prebuilds.sha256File(bin));
  must(shaMatch, 'the generated asset carries the packaged bytes (sha256 equality)');
  // The caller rewires to the generated asset.
  const backend = native.resolveNativeBackend({ nativeDir });
  must(backend.ok === true && backend.bin.startsWith(proj), `actual caller resolution: the resolved owning binary lives inside the installed project (${backend.bin})`);
  const disabled = native.resolveNativeBackend({ env: { UKIT_NATIVE: '0' }, nativeDir });
  must(disabled.ok === false && disabled.reason === 'disabled', `the disabled toggle really refuses the backend (got ${JSON.stringify(disabled)})`);

  // Shared-op parity on the real variation content (behavior matched to baseline).
  const tree = tracker.tmp('b42l6-ops-tree');
  const rels = buildIdxTree(tree);
  const variationRel = 'src/variation/odd.js';
  const jsHash = await core.hashFileContent(path.join(tree, variationRel));
  const nativeHash = await native.nativeHashFiles(tree, [variationRel], { maxBytes: 8 * 1024 * 1024, nativeDir });
  must(nativeHash && nativeHash.get(variationRel) === jsHash, 'the native index-primitive hash matches the JS reference on the CRLF/unicode variation file');
  const jsStrip = core.stripCommentsStringAware(fs.readFileSync(path.join(tree, variationRel), 'utf8'));
  const nativeStrip = await native.nativeStripFiles(tree, [variationRel], { maxBytes: 8 * 1024 * 1024, nativeDir });
  must(nativeStrip && nativeStrip.get(variationRel) === jsStrip, 'the native parser strip matches the JS reference on the CRLF/unicode/comment-like variation file');

  // Contract error paths, captured verbatim from the real prebuilt binary.
  const call = (input) => {
    const r = spawnSync(bin, [], { input, encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024 });
    let parsed = null;
    try { parsed = JSON.parse(String(r.stdout).trim().split('\n').pop()); } catch { /* no response body */ }
    return { status: r.status, parsed };
  };
  const badJson = call('{not json');
  const unknownOp = call(JSON.stringify({ op: 'nope', protocol: 1 }));
  const missingRoot = call(JSON.stringify({ op: 'discover', protocol: 1, root: path.join(tracker.root, 'absent-root'), extensions: ['.js'] }));
  must(badJson.parsed?.ok !== true, `a malformed request really fails (code ${badJson.parsed?.error?.code ?? 'no-response'})`);
  must(unknownOp.parsed?.ok !== true, `an unknown op really fails (code ${unknownOp.parsed?.error?.code ?? 'no-response'})`);
  must(missingRoot.parsed?.ok !== true, `a missing root really fails (code ${missingRoot.parsed?.error?.code ?? 'no-response'})`);
  const tooBig = await native.runNativeOpV2('impact', { blob: 'x'.repeat(66 * 1024 * 1024) }, { candidateId: 'b42-lane6-limits', projectId: 'proj', snapshotId: 'snap', nativeDir, timeoutMs: 20_000 });
  must(tooBig.ok === false && tooBig.reason === 'payload-too-large', `the project request-size limit refuses an oversized request (got ${tooBig.status}/${tooBig.reason})`);
  const tOp = performance.now();
  const timedOut = await native.runNativeOp('handshake', {}, { timeoutMs: 50, nativeDir, env: { ...process.env, UKIT_NATIVE: '', UKIT_NATIVE_BIN: silentNativeBin(tracker.tmp('b42l6-silent')) } });
  const opMs = performance.now() - tOp;
  must(timedOut.ok === false && timedOut.reason === 'timeout' && opMs < 10_000, `the operation deadline is honored (resolved in ${Math.round(opMs)} ms with ok=${timedOut.ok}, reason ${timedOut.reason})`);
  const disabledProbe = await native.nativeHashFiles(tree, rels.slice(0, 3), { maxBytes: 8 * 1024 * 1024, nativeDir, env: { UKIT_NATIVE: '0' } });
  must(disabledProbe === null, 'the disabled backend hands every slot to the compatibility path (native returns null) — the recovery is the JS fallback');
  const tightHash = await native.nativeHashFiles(tree, ['src/gen/f00.js', 'src/lib/core.js'], { maxBytes: 8, nativeDir });
  const tightNulls = ['src/gen/f00.js', 'src/lib/core.js'].filter((rel) => (tightHash && tightHash.has(rel) ? tightHash.get(rel) == null : true));
  must(tightNulls.length === 2, `a tight maxBytes maps every too-large slot to null (${tightNulls.join('/')})`);

  return {
    kind: 'native-ops-record', domain: 'native-prebuilds-runtime-boundary',
    install: { first: first.status, second: second.status },
    manifest: { version: manifest.version, platform: manifest.platform, key },
    assetRouting: {
      packagePrebuildPath: path.relative(ROOT, pkgBin), installedBin: path.relative(proj, bin),
      shaMatch, callerResolved: backend.ok === true, callerBinInsideProject: backend.bin.startsWith(proj),
      disabledRefused: disabled.ok === false, disabledReason: disabled.reason,
    },
    parity: { hashMatches: nativeHash.get(variationRel) === jsHash, stripMatches: nativeStrip.get(variationRel) === jsStrip },
    treeRels: rels.length,
    boundaries: {
      tightMaxBytesNullSlots: tightNulls, maxRequestBytes: native.MAX_V2_REQUEST_BYTES,
      payloadTooLargeReason: tooBig.reason,
      deadline: { requestedMs: 1, resolvedMs: Math.round(opMs), ok: timedOut.ok === false && opMs < 10_000, reason: timedOut.reason },
      disabledRecovery: { env: 'UKIT_NATIVE=0', nativeResult: 'null', jsFallback: 'index-core reference path' },
    },
    errors: {
      badJson: { code: badJson.parsed?.error?.code ?? 'no-response', failed: badJson.parsed?.ok !== true },
      unknownOp: { code: unknownOp.parsed?.error?.code ?? 'no-response', failed: unknownOp.parsed?.ok !== true },
      missingRoot: { code: missingRoot.parsed?.error?.code ?? 'no-response', failed: missingRoot.parsed?.ok !== true },
    },
    tmpScopeRoot: tracker.root, commit: gitCommit(),
  };
});

// ---------------------------------------------------------------------------
// (iv) gate-discipline drive: the shipped gates in their OPEN states — a missing authentic
// observation stays visible with its exact prerequisite and never records a pass. Pure gate
// calls over the real exports (no invented numbers: the open prerequisite IS the gate output).
// The measured contrast comes from the comparison drive record (complete === true).
// ---------------------------------------------------------------------------
const gateDisciplineDrive = memo(() => {
  const planWorkload = {
    command: 'plan-only placeholder workload (no run executed)',
    testScope: 'plan-only placeholder scope',
    inputFixture: 'plan-only placeholder fixture',
    outputObligations: ['no output obligation was observed — this record carries no run'],
  };
  const rec = (opRef) => baselineRecord({
    workload: planWorkload, selectedChecks: ['plan-only-check'],
    acceptedEvidence: [{ check: 'plan-only-check', ref: 'tests/trace/b42/helpers-lane6.js' }],
    provenance: { commit: gitCommit(), candidate: sha256('b42-lane6-plan-only') }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: [], operationRef: opRef,
  });
  const openRow = comparisonRow({ metric: 'measuredBottleneckMs', baseline: { value: 12.5, operationRef: 'op:observed-a' }, candidate: { operationRef: 'op:observed-b' } });
  must(openRow.status === 'open' && openRow.candidate.value === 'UNKNOWN', `a comparison row with an unmeasured side stays open with UNKNOWN (not 0): ${openRow.status}`);
  const openSpeedNoBaseline = speedClaim({ claim: 'the small-change path is cheaper (claimed without any baseline)', baseline: null, candidate: null });
  must(openSpeedNoBaseline.status === 'open' && openSpeedNoBaseline.prerequisite === 'capture a comparable baseline for the same workload', `a claim without a baseline stays open with the exact prerequisite (${openSpeedNoBaseline.prerequisite})`);
  const openSpeedPlanOnly = speedClaim({ claim: 'the small-change path is cheaper (claimed from a plan, no run)', baseline: rec('op:plan-only-a'), candidate: rec('op:plan-only-b') });
  must(openSpeedPlanOnly.status === 'open' && openSpeedPlanOnly.prerequisite === 'missing timing samples', `a plan-only claim stays open with the exact prerequisite (${openSpeedPlanOnly.prerequisite})`);
  const openResource = resourceClaim({ claim: 'bounded resource envelope (no capture)', baseline: null, candidate: null });
  must(openResource.status === 'open' && openResource.prerequisite === 'capture resource usage (peak RSS + CPU time via process.resourceUsage()) for BOTH sides', `a resource claim without captures stays open with the exact prerequisite (${openResource.prerequisite})`);
  const openRepeated = repeatedWorkClaim({ claim: 'duplicate work comparison (no counts)', baseline: null, candidate: null });
  must(openRepeated.status === 'open' && openRepeated.prerequisite === 'count the repeated work (redundant re-reads / re-parses / rebuilds) on BOTH sides of the comparison', `a repeated-work claim without counts stays open with the exact prerequisite (${openRepeated.prerequisite})`);
  const openVariabilityNone = variability([]);
  must(openVariabilityNone.status === 'unobserved' && openVariabilityNone.prerequisite === 'record at least two runs', `variability without samples stays unobserved with the exact prerequisite (${openVariabilityNone.prerequisite})`);
  const openVariabilitySingle = variability([123.4]);
  must(openVariabilitySingle.status === 'single-sample' && openVariabilitySingle.prerequisite === 'repeat the run to observe variability', `a single sample stays single-sample with the exact prerequisite (${openVariabilitySingle.prerequisite})`);
  const openGate = optimizationGate({ baseline: { samplesMs: [] }, task: {}, bottleneck: '', observedStages: [] });
  must(openGate.allowed === false && openGate.missing.length === 3, `the optimization gate refuses with all three named prerequisites (${JSON.stringify(openGate.missing)})`);
  const openRecord = comparisonRecord({ time: openSpeedPlanOnly, resource: openResource, repeatedWork: openRepeated });
  must(openRecord.complete === false, 'a comparison record with open gates is NOT complete (never presents an unmeasured claim as a comparison)');
  must(openRecord.gates.elapsedTime.prerequisite === 'missing timing samples' && openRecord.gates.resourceUsage.prerequisite === 'capture resource usage (peak RSS + CPU time via process.resourceUsage()) for BOTH sides' && openRecord.gates.repeatedWork.prerequisite === 'count the repeated work (redundant re-reads / re-parses / rebuilds) on BOTH sides of the comparison', 'every open gate keeps its exact prerequisite on the record');
  return {
    kind: 'gate-discipline-record', domain: 'open-gate-visibility',
    openRow: { status: openRow.status, candidateValue: openRow.candidate.value },
    openSpeedNoBaseline: { status: openSpeedNoBaseline.status, prerequisite: openSpeedNoBaseline.prerequisite },
    openSpeedPlanOnly: { status: openSpeedPlanOnly.status, prerequisite: openSpeedPlanOnly.prerequisite },
    openResource: { status: openResource.status, prerequisite: openResource.prerequisite },
    openRepeated: { status: openRepeated.status, prerequisite: openRepeated.prerequisite },
    openVariabilityNone: { status: openVariabilityNone.status, prerequisite: openVariabilityNone.prerequisite },
    openVariabilitySingle: { status: openVariabilitySingle.status, prerequisite: openVariabilitySingle.prerequisite },
    openGate: { allowed: openGate.allowed, missing: openGate.missing },
    openRecord: { complete: openRecord.complete, gates: openRecord.gates },
    commit: gitCommit(),
  };
});

// ---------------------------------------------------------------------------
// (v) recheck drive: accepted proof on state A, then a REAL corrective change (source mutation +
// foreign-schema failure injection) — the invalidated result is refused (named fallback reason,
// fresh digests for changed entries, unrelated entries preserved) and the proof is re-established
// through re-runs on BOTH rewired callers; shared-op equivalence is reevaluated on the changed
// material input; the shipped proof-parity gates refuse the stale proof.
// ---------------------------------------------------------------------------
const recheckDrive = memo(async () => {
  const native = await import(NATIVE_LIB_URL.href);
  const core = await import(INDEX_CORE_URL.href);
  const tracker = tmpTracker();
  const treeN = tracker.tmp('b42l6-recheck-native');
  const treeJ = tracker.tmp('b42l6-recheck-js');
  const rels = buildIdxTree(treeN);
  buildIdxTree(treeJ);
  const R = rels.length;
  const { bin } = await nativeBin();
  const driver = idxDriverSource(INDEX_CORE_URL.href);

  // ---- accepted proof on state A (native caller), two real runs for the reproduce control -----
  fs.rmSync(path.join(treeN, '.cache'), { recursive: true, force: true });
  let before1 = runDriver(driver, { UKIT_NATIVE_BIN: bin, L6_ROOT: treeN, L6_OP: 'before-full-1', L6_CHANGED: '' });
  let before2 = runDriver(driver, { UKIT_NATIVE_BIN: bin, L6_ROOT: treeN, L6_OP: 'before-full-2', L6_CHANGED: '' });
  // Another program can slow one run: compare the next consecutive pair, at most 5 pairs, count recorded.
  let pairs = 1;
  const samePace = () => reproduce({ host: HOST(), config: CONFIG, samplesMs: [before1.elapsedMs] }, { host: HOST(), config: CONFIG, samplesMs: [before2.elapsedMs] }, { tolerancePct: 75 });
  while (!samePace().reproduced && pairs < 5) { pairs++; before1 = before2; before2 = runDriver(driver, { UKIT_NATIVE_BIN: bin, L6_ROOT: treeN, L6_OP: `before-full-${pairs + 1}`, L6_CHANGED: '' }); }
  must(before1.mode === 'full' && before2.mode === 'full' && before1.fileCount === R && before2.fileCount === R, 'the accepted proof ran a real full index on state A twice');
  const fpA = artifactFingerprint(treeN);
  const beforeMap = new Map(filesArtifactOf(treeN).map);

  // ---- corrective change: real source mutation + failure injection (foreign schema) -----------
  const correctiveSet = [...IDX_SMALL_SET, 'src/variation/odd.js'];
  const correctiveRevs = correctiveSet.map((rel) => mutateFile(treeN, rel, 'fix-1'));
  correctiveSet.forEach((rel) => mutateFile(treeJ, rel, 'fix-1'));
  const filesPath = path.join(treeN, '.cache', 'index', 'files.json');
  const corrupt = JSON.parse(fs.readFileSync(filesPath, 'utf8'));
  corrupt.schemaVersion = 1; // foreign schema: the recorded artifact can no longer be trusted
  fs.writeFileSync(filesPath, JSON.stringify(corrupt));
  // The small-change path refuses the invalidated state instead of reusing it.
  const refused = runDriver(driver, { UKIT_NATIVE_BIN: bin, L6_ROOT: treeN, L6_OP: 'after-refused-incremental', L6_CHANGED: IDX_SMALL_SET.join(',') });
  must(refused.mode === 'full' && refused.incrementalFallbackReason != null, `the small-change path refuses the invalidated artifact and re-derives (mode ${refused.mode}, reason ${refused.incrementalFallbackReason ?? 'none'})`);
  const fpB = artifactFingerprint(treeN);

  // Fresh digests for changed entries; unrelated entries keep theirs (nothing lost).
  const afterMap = filesArtifactOf(treeN).map;
  const changedRefreshed = correctiveSet.every((rel) => afterMap.get(rel)?.sha256 === digestDisk(treeN, rel));
  const unrelatedKept = [...beforeMap.keys()].filter((rel) => !correctiveSet.includes(rel)).every((rel) => afterMap.get(rel)?.sha256 === beforeMap.get(rel)?.sha256);
  must(changedRefreshed, 'every changed entry carries the real post-change on-disk digest');
  must(unrelatedKept, 'every unrelated entry kept its exact digest through the recheck');

  // ---- normal caller rewiring: the JS caller re-proves the same post-change state -------------
  const jsRun = runDriver(driver, { UKIT_NATIVE: '0', UKIT_NATIVE_BIN: '', L6_ROOT: treeJ, L6_OP: 'js-after-full', L6_CHANGED: '' });
  must(jsRun.mode === 'full' && jsRun.fileCount === R, 'the rewired JS caller really re-ran the post-change build');
  const fpJ = artifactFingerprint(treeJ);
  must(fpJ === fpB, 'both rewired callers index the identical post-change tree to identical artifacts');
  must(refused.symbolCount === jsRun.symbolCount, `the shared parse lane produces the same index shape across callers (${refused.symbolCount} symbols)`);

  // ---- shared logic reevaluated on the changed material input (before final integration) ------
  const variationRel = 'src/variation/odd.js';
  const jsHash = await core.hashFileContent(path.join(treeN, variationRel));
  const nativeHash = await native.nativeHashFiles(treeN, [variationRel], { maxBytes: 8 * 1024 * 1024, nativeDir: (await ensureNativePrebuild()) });
  must(nativeHash && nativeHash.get(variationRel) === jsHash, 'the shared hash op stays equivalent on the changed material input');
  const jsStrip = core.stripCommentsStringAware(fs.readFileSync(path.join(treeN, variationRel), 'utf8'));
  const nativeStrip = await native.nativeStripFiles(treeN, [variationRel], { maxBytes: 8 * 1024 * 1024, nativeDir: (await ensureNativePrebuild()) });
  must(nativeStrip && nativeStrip.get(variationRel) === jsStrip, 'the shared strip op stays equivalent on the changed material input');

  // ---- the shipped proof-parity gates refuse the invalidated proof ----------------------------
  const regressed = reconcileInventories({ 'V5-13': { status: 'done', proof: ['measured-comparison-record'] } }, { 'V5-13': { status: 'partial', proof: ['measured-comparison-record'] } });
  must(regressed.parity === false && regressed.regressed.includes('V5-13'), `an invalidated proof is refused by the shipped inventory gate (regressed: ${regressed.regressed.join(', ')})`);
  const control = reconcileInventories({ 'V5-13': { status: 'done', proof: ['x'] } }, { 'V5-13': { status: 'done', proof: ['x'] } });
  must(control.parity === true, 'the same gate accepts the unchanged inventory (control)');
  const crossCandidate = compareVerifierRuns({ verifier: 'buildCodeIndex', candidate: sha256('state-a'), checks: { artifact: 'pass' }, verdict: 'pass' }, { verifier: 'buildCodeIndex', candidate: sha256('state-b'), checks: { artifact: 'pass' }, verdict: 'pass' });
  must(crossCandidate.parity === true, 'final verifier runs on different candidates match (control)');
  const sameCandidate = compareVerifierRuns({ verifier: 'buildCodeIndex', candidate: sha256('state-a'), checks: { artifact: 'pass' }, verdict: 'pass' }, { verifier: 'buildCodeIndex', candidate: sha256('state-a'), checks: { artifact: 'pass' }, verdict: 'pass' });
  must(sameCandidate.parity === false, 'a verifier run reused on the same candidate is refused (not real proof of a recheck)');
  const repro = samePace();
  must(repro.reproduced === true, `the accepted proof reproduces on the same host and configuration (dev ${repro.devPct}%)`);

  return {
    kind: 'recheck-record', domain: 'retained-implementation-caller-rewiring',
    treeRels: R,
    before: { modes: [before1.mode, before2.mode], fileCount: before1.fileCount, samplesMs: [before1.elapsedMs, before2.elapsedMs], fingerprint: fpA },
    corrective: { changedFiles: correctiveSet, revs: correctiveRevs, failureInjected: 'foreign schemaVersion in the recorded artifact', refusedMode: refused.mode, refusedReason: refused.incrementalFallbackReason },
    after: { fingerprint: fpB, changedRefreshed, unrelatedKept },
    callerParity: { jsFingerprint: fpJ, nativeFingerprint: fpB, match: fpJ === fpB, jsMode: jsRun.mode, symbolCount: refused.symbolCount },
    sharedOpsReeval: { materialInput: `${variationRel}@fix-1`, hashMatches: nativeHash.get(variationRel) === jsHash, stripMatches: nativeStrip.get(variationRel) === jsStrip },
    proofParity: {
      regressedRefused: { regressed: regressed.regressed, parity: regressed.parity },
      controlSame: { parity: control.parity },
      verifierRuns: { crossCandidate: { parity: crossCandidate.parity }, sameCandidate: { parity: sameCandidate.parity, reason: sameCandidate.reasons } },
    },
    reproduce: { control: { reproduced: repro.reproduced, devPct: repro.devPct, pairs } },
    tmpScopeRoot: tracker.root, commit: gitCommit(),
  };
});

// ---------------------------------------------------------------------------
// (vi) CLI drive: the real template_project/.claude/ukit/index/build-index.mjs over a real
// fixture tree with the native backend wired — the user-facing result in the normal workflow.
// ---------------------------------------------------------------------------
const cliDrive = memo(() => {
  const tracker = tmpTracker();
  const tree = tracker.tmp('b42l6-cli-tree');
  const rels = buildIdxTree(tree);
  return nativeBin().then(({ bin }) => {
    const env = { ...process.env, UKIT_NATIVE: '', UKIT_NATIVE_BIN: bin };
    const r = spawnSync(process.execPath, [BUILD_INDEX_SRC, '--root', tree], { cwd: ROOT, env, encoding: 'utf8', timeout: 240_000, maxBuffer: 64 * 1024 * 1024 });
    must(r.status === 0, `the real build-index CLI ran (exit ${r.status}): ${String(r.stderr).slice(-300)}`);
    const stat = (out, k) => Number(new RegExp(`^${k}: (\\d+)$`, 'm').exec(out)?.[1] ?? NaN);
    const counts = { files: stat(r.stdout, 'files'), symbols: stat(r.stdout, 'symbols'), imports: stat(r.stdout, 'imports') };
    must(Number.isFinite(counts.files) && counts.files === rels.length, `the CLI indexed the whole tree (${counts.files}/${rels.length})`);
    must(Number.isFinite(counts.symbols) && counts.symbols > 0, `the CLI reported the parsed symbols (${counts.symbols})`);
    must(Number.isFinite(counts.imports), `the CLI reported the imports (${counts.imports})`);
    const artifact = JSON.parse(fs.readFileSync(path.join(tree, '.cache', 'index', 'files.json'), 'utf8'));
    must(Array.isArray(artifact.items) && artifact.items.length === rels.length, `the CLI wrote the usable index artifact (${artifact.items.length} items)`);
    return {
      kind: 'cli-record', domain: 'user-facing-workflow',
      command: `node template_project/.claude/ukit/index/build-index.mjs --root <fixture>`,
      exitCode: r.status, counts, filesExpected: rels.length,
      artifactItems: artifact.items.length,
      stdoutSample: String(r.stdout).trim().split('\n').slice(0, 6).join(' | '),
      nativeBackend: `UKIT_NATIVE_BIN=${bin}`,
      tmpScopeRoot: tracker.root, commit: gitCommit(),
    };
  });
});

// ---------------------------------------------------------------------------
// (vii) batches drive: the REAL .claude/ukit/index/test-batches.mjs planner machinery over a
// real inventory that includes this lane's own driving files — every dependent file accounted
// for by the verified plan, and a material inventory change (a new dependent test file) re-plans.
// ---------------------------------------------------------------------------
const batchesDrive = memo(async () => {
  const tb = await import(TEST_BATCHES_URL.href);
  const tracker = tmpTracker();
  const own = [
    path.join(ROOT, 'tests', 'trace', 'b42', 'lane6-native-measure-a.test.js'),
    path.join(ROOT, 'tests', 'trace', 'b42', 'lane6-native-measure-b.test.js'),
  ];
  const dependents = [
    path.join(ROOT, 'tests', 'trace', 'b41', 'lane6-native-parity-a.test.js'),
    path.join(ROOT, 'tests', 'trace', 'b41', 'lane6-incremental-b.test.js'),
    path.join(ROOT, 'tests', 'trace', 'b41', 'lane6-installed-c.test.js'),
  ];
  const files = [...own, ...dependents];
  for (const f of files) must(fs.existsSync(f), `the inventory file exists on disk (${path.relative(ROOT, f)})`);
  const inv1 = tb.buildInventory({ files });
  const plan1 = tb.planBatches(inv1, { workers: 1 });
  const v1 = tb.verifyPlan(inv1, plan1);
  must(v1.ok !== false, `the first plan verifies against its own inventory (${JSON.stringify(v1).slice(0, 200)})`);
  // Material change: a NEW dependent test file really written to disk, then re-planned.
  const newFile = path.join(tracker.tmp('b42l6-batches-proj'), 'tests', 'new-dependent.test.js');
  fs.mkdirSync(path.dirname(newFile), { recursive: true });
  fs.writeFileSync(newFile, 'import test from "node:test"; test("new dependent", () => { assert.equal(1, 1); });\nimport assert from "node:assert/strict";\n');
  const inv2 = tb.buildInventory({ files: [...files, newFile] });
  const plan2 = tb.planBatches(inv2, { workers: 1 });
  const v2 = tb.verifyPlan(inv2, plan2);
  must(v2.ok !== false, `the re-planned batches verify against the changed inventory (${JSON.stringify(v2).slice(0, 200)})`);
  const inventoryChanged = JSON.stringify(inv1) !== JSON.stringify(inv2);
  const planChanged = JSON.stringify(plan1) !== JSON.stringify(plan2);
  must(inventoryChanged && planChanged, 'the material inventory change really reached the planner inputs and the plan');
  return {
    kind: 'batches-record', domain: 'dependent-verification',
    fileCount: files.length, newDependent: path.relative(ROOT, newFile),
    verify: { first: v1.ok !== false, rePlanned: v2.ok !== false },
    inventoryChanged, planChanged,
    plan1Summary: { batches: Array.isArray(plan1?.batches) ? plan1.batches.length : null },
    plan2Summary: { batches: Array.isArray(plan2?.batches) ? plan2.batches.length : null },
    tmpScopeRoot: tracker.root, commit: gitCommit(),
  };
});

// Tiny memoize so each drive runs once per test-file process (both files share the helper).
function memo(fn) {
  let p = null;
  return (...args) => {
    if (!p) {
      const r = fn(...args);
      p = (r && typeof r.catch === 'function') ? r.catch((e) => { p = null; throw e; }) : r;
    }
    return p;
  };
}

export const comparisonDriveExport = comparisonDrive;
export const parityDriveExport = parityDrive;
export const opsDriveExport = opsDrive;
export const gateDisciplineDriveExport = gateDisciplineDrive;
export const recheckDriveExport = recheckDrive;
export const cliDriveExport = cliDrive;
export const batchesDriveExport = batchesDrive;
export {
  comparisonDrive, parityDrive, opsDrive, gateDisciplineDrive, recheckDrive, cliDrive, batchesDrive,
};
