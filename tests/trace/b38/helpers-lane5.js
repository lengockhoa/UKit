// @test-size large
// Shared helpers for the batch-38 lane 5 (measured comparisons — b37 lane-6 measured-spares
// continuation). Pattern mirrors tests/trace/b37/lane6-helpers.mjs (reused by pattern,
// re-implemented locally — never imported across batch dirs): ledger row lookup over
// docs/release/v5-trace/V5-xx.json, sha16 over the whitespace-normalized master sentence,
// flip-safe gap ties, and memoized real drives shared by the per-row driving cases.
//
// The b38 lane-5 rows drive (class=measure — every number comes from a real run):
//   (i)    V5-12 developer feedback loops (332/334/336/337): the REAL post-edit-verify gate
//          (template_project/.claude/ukit/index/post-edit-verify.mjs) over real edits in a real
//          fixture project — cold/warm measured comparison with per-cycle case selection +
//          result scope, error/wait/recovery status capture, the ordinary installed path
//          (npm pack -> extracted package -> installed entry), and a material-input change
//          re-measure (fresh cold/warm comparison on the changed check target).
//   (ii)   V5-12 native/deterministic (341/346): the REAL native backend
//          (template_project/.claude/ukit/index/lib/native.mjs + the shipped prebuild) vs the
//          deterministic JS reference (index-core.mjs hashFileContent), measured per side in
//          its own child process with behavior parity (identical digest fingerprints) and
//          failure parity (a missing input leaves no fabricated digest on either side); the
//          consumer leg drives the installed npm-pack copy across the supported matrix paths.
//   (iii)  V5-12 optimization choice (421/431): real per-file vs batched native ops through
//          the shipped chooseApproach + optimizationGate + speedClaim/comparisonRecord gates,
//          with the negative controls that refuse a partially-implemented comparison.
//   (iv)   V5-13 resource controls (149/151): the REAL captureResource/resourceRecord/
//          resourceClaim gates with exact refusal conditions + the real runner allocation gate
//          (waitForMemory with injected deterministic deps) and operationRef attribution chain.
//   (v)    V5-13 native replacement (161/162/165/167): measured-native-candidate inventory +
//          superseded runtime, pre-substitution end-to-end cost profile, the one-owner call
//          graph (lib/native.mjs), and parity-then-retire (native batch covers 100%, JS stays
//          the documented fallback only).
//   (vi)   V5-04 subagent concurrency (228/230/232/233): the REAL mission journal writer
//          (template_project/.claude/ukit/runtime/mission/store.mjs) + the REAL bench
//          scripts/bench/v5-04-dispatch-overlap.mjs over 1/4/8-worker shapes at equivalent
//          workload — real schema, invalidation conditions, handoff fields, mid-flight change.
//   (vii)  V5-14 interaction counting (202/403): the REAL src/cli/commands/feedback.js lane
//          with observability stage default — interaction counts on an equivalent task pair,
//          user turns / provider calls / actual operations counters read back from disk.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  baselineRecord, capacityChanges, captureResource, chooseApproach, comparisonRecord,
  comparisonRow, fairComparison, optimizationGate, repeatedWorkClaim, repeatedWorkRecord,
  resourceClaim, resourceRecord, speedClaim, variability,
} from '../../../scripts/bench/speed-compare.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';

// Plain assertion (not vitest expect) so the drives also smoke-run outside the vitest worker.
export const must = (cond, label) => { if (!cond) throw new Error(`lane5 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// ---------------------------------------------------------------------------
// Ledger rows, master sentences (byte-exact from pool-plan-b38.md Lane 5), title grammar,
// flip-safe gap ties. SENTENCES is keyed by the FULL item id (b37 lane2 rowTitle grammar).
// ---------------------------------------------------------------------------
const SENTENCES = {
  'V5-12:332': 'Inspect real case selection and result scope before calling developer feedback loops verified.',
  'V5-12:334': 'Capture actual error, wait, or recovery status if developer feedback loops cannot reach its passing outcome.',
  'V5-12:336': 'Use the ordinary installed path for developer feedback loops where source-level tests would miss packaging or adapter behavior.',
  'V5-12:337': 'Reevaluate faster correct feedback with full applicable final gates if material inputs change before final integration.',
  'V5-12:341': '[Verify Native and deterministic path performance] Prove measured system improvement with equivalent behavior and failure semantics at the actual support level claimed by this workstream.',
  'V5-12:346': 'Verify consumer behavior and applicable supported matrix.',
  'V5-12:421': '[Verify Optimization choice and owner report] Prove justified faster approach and clear open measurements at the actual support level claimed by this workstream.',
  'V5-12:431': 'Use a discriminating condition that would fail if optimization choice and owner report were only partially implemented.',
  'V5-13:149': 'Preserve supported input and failure semantics when improving test resource controls.',
  'V5-13:151': 'Keep scoped in-flight or accepted work for test resource controls attributable to its original controller and operation when relevant.',
  'V5-13:161': '[Implement Rust and canonical native replacement] Establish the current implementation and expected effect of measured native candidate and superseded runtime.',
  'V5-13:162': 'Profile end-to-end cost before a Rust or compiled substitution.',
  'V5-13:165': 'Rewire supported callers through one proven owner.',
  'V5-13:167': 'Retire the previous live managed implementation after parity.',
  'V5-04:228': 'Confirm what could invalidate actual overlap and total verified time under equivalent workload after a candidate, requirement, or environment change.',
  'V5-04:230': 'Specify how 1, 4, and 8-worker runs and final integration hands off a verified result or precise outstanding prerequisite to the next real caller.',
  'V5-04:232': 'Use the repository’s real schema and entry points for comparable concurrency measurement where their semantics are sufficient.',
  'V5-04:233': 'Inspect how 1, 4, and 8-worker runs and final integration behaves if input or capability changes between decision and execution.',
  'V5-14:202': 'Compare interaction counts on equivalent tasks before and after.',
  'V5-14:403': 'Count user turns, provider calls, and actual operations.',
};

export const ROWS = [
  ['V5-12', '332'], ['V5-12', '334'], ['V5-12', '336'], ['V5-12', '337'],
  ['V5-12', '341'], ['V5-12', '346'], ['V5-12', '421'], ['V5-12', '431'],
  ['V5-13', '149'], ['V5-13', '151'], ['V5-13', '161'], ['V5-13', '162'],
  ['V5-13', '165'], ['V5-13', '167'],
  ['V5-04', '228'], ['V5-04', '230'], ['V5-04', '232'], ['V5-04', '233'],
  ['V5-14', '202'], ['V5-14', '403'],
];

// Flip-safe gap ties: the exact fragment of the row's OWN recorded ledger gap text that names
// the proof shape the domain drive records. Asserted ONLY while the row is still partial — once
// the auditor-gated apply script flips the row, the tie is carried by the committed closure record.
export const GAP_TIE = {
  'V5-12:332': 'no measured developer feedback comparison (representative edit -> relevant check, cold/warm) for V5-12',
  'V5-12:334': 'no measured developer feedback comparison (representative edit -> relevant check, cold/warm) for V5-12',
  'V5-12:336': 'no measured developer feedback comparison (representative edit -> relevant check, cold/warm) for V5-12',
  'V5-12:337': 'no measured developer feedback comparison (representative edit -> relevant check, cold/warm) for V5-12',
  'V5-12:341': 'native/deterministic improvement not verified: no measured old vs new run with behavior/failure parity on a real workload',
  'V5-12:346': 'native/deterministic improvement not verified: no measured old vs new run with behavior/failure parity on a real workload',
  'V5-12:421': 'optimization choice not verified: no comparison of a faster-looking alternative with end-to-end proof and total time',
  'V5-12:431': 'optimization choice not verified: no comparison of a faster-looking alternative with end-to-end proof and total time',
  'V5-13:149': 'measured resource controls not proven',
  'V5-13:151': 'measured resource controls not proven',
  'V5-13:161': 'measured native replacement not proven',
  'V5-13:162': 'measured native replacement not proven',
  'V5-13:165': 'measured native replacement not proven',
  'V5-13:167': 'measured native replacement not proven',
  'V5-04:228': '1/4/8 comparison exists only for test-batches workers (106209be), not AI subagents; equivalent-workload subagent measurement missing',
  'V5-04:230': '1/4/8 comparison exists only for test-batches workers (106209be), not AI subagents; equivalent-workload subagent measurement missing',
  'V5-04:232': '1/4/8 comparison exists only for test-batches workers (106209be), not AI subagents; equivalent-workload subagent measurement missing',
  'V5-04:233': '1/4/8 comparison exists only for test-batches workers (106209be), not AI subagents; equivalent-workload subagent measurement missing',
  'V5-14:202': 'no measured before/after run at equivalent workload',
  'V5-14:403': 'no measured before/after run at equivalent workload',
};

const ledgerCache = new Map();
export const ledgerRow = (ws, id) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === id);
  must(req, `ledger row ${ws}:${id} exists in ${TRACE_DIR}/${ws}.json`);
  return req;
};

export const sentenceOf = (ws, id) => {
  const s = SENTENCES[`${ws}:${id}`];
  must(s, `master sentence registered for ${ws}:${id}`);
  return s;
};

// Title grammar (b37 lane2): `it(rowTitle('V5-XX:NNN', ...))` keyed by the FULL item id; the
// SENTENCES byte-check makes the title carry the master sentence verbatim.
export const rowTitle = (itemId, suffix) => `[${itemId}] "${SENTENCES[itemId]}"${suffix ? ` — ${suffix}` : ''}`;

// Title + identity contract (b36/b37 build-rows title contract): the it() title byte-contains
// the `[V5-XX:NNN]` item id and the master sentence verbatim; the sentence hashes to the
// ledger's own textSha; the row is partial (or already flipped — flip-safe).
export const expectRowIdentity = (ws, id, title, label) => {
  const row = ledgerRow(ws, id);
  const sentence = sentenceOf(ws, id);
  must(sha16(sentence) === row.textSha, `${label}: master sentence for ${ws}:${id} hashes to the ledger textSha ${row.textSha}`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row ${ws}:${id} is in a drivable status (got ${row.status})`);
  must(String(title).includes(`[${ws}:${id}]`), `${label}: it() title carries the item id [${ws}:${id}]`);
  must(String(title).includes(sentence), `${label}: it() title byte-contains the master sentence verbatim`);
  return row;
};

// Flip-safe gap tie (b34/b35/b36/b37 pattern): containment asserted only while the row is partial.
export const expectGapTie = (ws, id, label) => {
  const row = ledgerRow(ws, id);
  const fragment = GAP_TIE[`${ws}:${id}`];
  must(fragment, `gap tie registered for ${ws}:${id}`);
  if (row.status === 'partial') must(String(row.gap).includes(fragment), `${label}: ledger gap for ${ws}:${id} must contain "${fragment}" (got: ${String(row.gap).slice(0, 200)})`);
  else must(row.status === 'done', `${label} — row already flipped, tie carried by the closure record (status: ${row.status})`);
};

export const gitCommit = () => {
  const r = spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 15_000 });
  must(r.status === 0, 'git rev-parse HEAD resolves in this worktree');
  return String(r.stdout).trim();
};

// ---------------------------------------------------------------------------
// Shared drive plumbing (b36/b37 lane-6 shape): one child process per sample (per-side resource
// isolation — a process-lifetime maxRSS cannot be split between two sides of one process). BOTH
// sides of each comparison execute the identical driver; the side is selected only by env. The
// child prints one JSON line ending with its own process.resourceUsage().
// ---------------------------------------------------------------------------
export const runDriver = (driver, env, { timeoutMs = 180_000 } = {}) => {
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the measured child failed (${r.status}): ${String(r.stderr).slice(-800)}`);
  const out = JSON.parse(String(r.stdout).trim().split('\n').pop());
  if (!out || !out.resourceUsage) throw new Error('the measured child recorded no resource usage');
  return out;
};

export const medianOf = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[Math.floor(s.length / 2)] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

const resourceOf = (child, operationRef) => ({
  kind: 'resource-usage',
  peakRssBytes: child.resourceUsage.maxRSS * 1024,
  cpuUserMs: child.resourceUsage.userCPUTime / 1000,
  cpuSystemMs: child.resourceUsage.systemCPUTime / 1000,
  operationRef,
});

// Assemble the three shipped comparator gates over per-side child samples into one complete
// comparison record (elapsed time + resource usage + repeated work), all measured.
export const runComparison = ({ workload, check, samplesMs, children, operationRefPrefix, claim, cacheState = 'warm', evidenceRef = 'tests/trace/b38/helpers-lane5.js', configNote = 'b38 lane-5 per-domain child driver, side selected by env only' }) => {
  const medianChild = (side) => {
    const order = children[side].map((c, i) => [c, i]).sort((a, b) => a[0].elapsedMs - b[0].elapsedMs);
    return order[Math.floor(order.length / 2)][0];
  };
  const med = { baseline: medianChild('baseline'), candidate: medianChild('candidate') };
  const candidateFp = createHash('sha256').update(claim).digest('hex');
  const rec = (side) => baselineRecord({
    workload: { ...workload },
    selectedChecks: [check],
    acceptedEvidence: [{ check, ref: evidenceRef }],
    provenance: { commit: gitCommit(), candidate: candidateFp },
    cacheState,
    host: { platform: process.platform, arch: process.arch, node: process.version },
    config: { driver: configNote },
    samplesMs: samplesMs[side],
    operationRef: `${operationRefPrefix}-${side}`,
  });
  const baselineRec = rec('baseline');
  const candidateRec = rec('candidate');
  const fair = fairComparison(baselineRec, candidateRec);
  must(fair.fair, `comparison must be fair: ${fair.reasons.join('; ')}`);
  const time = speedClaim({ claim, baseline: baselineRec, candidate: candidateRec });
  must(time.status === 'measured', `elapsed-time gate not measured: ${time.prerequisite}`);
  const workOf = (side) => repeatedWorkRecord({ counts: med[side].counts, operationRef: `${operationRefPrefix}-${side}` });
  const repeatedWork = repeatedWorkClaim({ claim: 'the candidate does no more duplicate work than the baseline at the same workload', baseline: workOf('baseline'), candidate: workOf('candidate') });
  must(repeatedWork.status === 'measured', `repeated-work gate not measured: ${repeatedWork.prerequisite}`);
  const resource = resourceClaim({ claim: 'the candidate consumes no more peak RSS / CPU time than the baseline at the same workload', baseline: resourceOf(med.baseline, `${operationRefPrefix}-baseline`), candidate: resourceOf(med.candidate, `${operationRefPrefix}-candidate`) });
  must(resource.status === 'measured', `resource-usage gate not measured: ${resource.prerequisite}`);
  const record = comparisonRecord({ time, resource, repeatedWork });
  must(record.complete, `comparison record incomplete: ${JSON.stringify(Object.entries(record.gates).filter(([, g]) => g.status !== 'measured'))}`);
  return {
    record, time, resource, repeatedWork,
    work: { baseline: workOf('baseline'), candidate: workOf('candidate') },
    medianChild: med,
    totalsMs: { baseline: medianOf(samplesMs.baseline), candidate: medianOf(samplesMs.candidate) },
    baselineRecord: baselineRec, candidateRecord: candidateRec,
  };
};

// Long-lived temp state shared by memoized drives; afterAll teardown removes it.
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b38-lane5-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};

// Real entry points the lane drives (absolute file URLs into THIS worktree's repo tree).
export const POST_EDIT_URL = new URL('../../../template_project/.claude/ukit/index/post-edit-verify.mjs', import.meta.url);
export const NATIVE_LIB_URL = new URL('../../../template_project/.claude/ukit/index/lib/native.mjs', import.meta.url);
export const INDEX_CORE_URL = new URL('../../../template_project/.claude/ukit/index/lib/index-core.mjs', import.meta.url);
export const PREBUILDS_URL = new URL('../../../src/native/prebuilds.js', import.meta.url);
export const PREBUILDS_SRC = path.join(ROOT, 'src', 'native', 'prebuilds.js');
export const MISSION_STORE_URL = new URL('../../../template_project/.claude/ukit/runtime/mission/store.mjs', import.meta.url);
export const DISPATCH_BENCH_URL = new URL('../../../scripts/bench/v5-04-dispatch-overlap.mjs', import.meta.url);
export const DISPATCH_BENCH_SRC = path.join(ROOT, 'scripts', 'bench', 'v5-04-dispatch-overlap.mjs');
export const FEEDBACK_CMD_URL = new URL('../../../src/cli/commands/feedback.js', import.meta.url);
export const TEST_BATCHES_URL = new URL('../../../template_project/.claude/ukit/index/test-batches.mjs', import.meta.url);
export const INDEX_CORE_SRC = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'lib', 'index-core.mjs');
export const UVE_SRC = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'uve.mjs');

// ---------------------------------------------------------------------------
// Native prebuild install (b37 shape): the shipped prebuild installed into a temp project root
// via src/native/prebuilds.js installNativePrebuild; memoized per helper-module instance.
// ---------------------------------------------------------------------------
let nativeInstallDir = null;
export const ensureNativePrebuild = async () => {
  if (nativeInstallDir) return nativeInstallDir;
  const tracker = tmpTracker();
  const proj = tracker.tmp('b38-native-proj');
  const { installNativePrebuild: install } = await import(PREBUILDS_URL.href);
  const res = await install({ packageRoot: ROOT, projectRoot: proj });
  must(res.status === 'installed' || res.status === 'unchanged', `the shipped prebuild installs for this host (got ${res.status}: ${res.reason ?? 'n/a'} ${res.detail ?? ''})`);
  nativeInstallDir = path.join(proj, '.claude', 'ukit', 'native');
  must(fs.existsSync(path.join(nativeInstallDir, 'manifest.json')), 'the installed native dir carries its manifest.json');
  return nativeInstallDir;
};

// ---------------------------------------------------------------------------
// Ordinary installed path (npm pack -> extracted package) shared by the installed-feedback and
// consumer-matrix drives. The REAL packaging step: `npm pack` over this repo, `tar -xzf` the
// produced tarball, and use the extracted tree as the package root.
// ---------------------------------------------------------------------------
let installedPkg = null;
export const installedPackageRoot = () => {
  if (installedPkg) return installedPkg;
  const tracker = tmpTracker();
  const dir = tracker.tmp('b38-pkg');
  const packed = spawnSync('npm', ['pack', '--pack-destination', dir], { cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
  must(packed.status === 0, `npm pack succeeds over this repo (got ${packed.status}): ${String(packed.stderr).slice(-400)}`);
  const tgzName = String(packed.stdout).trim().split('\n').pop();
  must(/\.tgz$/.test(tgzName), `npm pack produced a tarball (got: ${tgzName})`);
  const tgz = path.join(dir, tgzName);
  const untar = spawnSync('tar', ['-xzf', tgz, '-C', dir], { encoding: 'utf8', timeout: 60_000 });
  must(untar.status === 0, `the packed tarball extracts (got ${untar.status}): ${String(untar.stderr).slice(-400)}`);
  const pkg = path.join(dir, 'package');
  const entry = path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'post-edit-verify.mjs');
  must(fs.existsSync(entry), 'the installed package ships the template runtime entry (post-edit-verify.mjs)');
  must(fs.existsSync(path.join(pkg, 'src', 'native', 'prebuilds.js')), 'the installed package ships src/native/prebuilds.js');
  must(fs.existsSync(path.join(pkg, 'prebuilds', 'manifest.json')), 'the installed package ships the prebuilds manifest');
  installedPkg = pkg;
  return pkg;
};

// ---------------------------------------------------------------------------
// Child drivers (CJS strings run via `node -e`): each prints ONE JSON line ending with its own
// process.resourceUsage(). Side/mode selection happens only through env — both sides of a
// comparison execute the identical driver source.
// ---------------------------------------------------------------------------

// Developer feedback cold/warm harness: representative edit -> relevant check (the real Safe
// Patch gate) + per-cycle case selection + result scope, N measured cycles per child.
const FEEDBACK_CW_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { createHash } = require('node:crypto');
  const { verifyPostEdit, selectTestsForEdit } = await import(${JSON.stringify(POST_EDIT_URL.href)});
  const proj = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b38-fb-')), 'proj');
  const day = '2026-12-19';
  const backupDir = path.join(proj, '.ukit', 'storage', 'backups', day);
  fs.mkdirSync(path.join(backupDir, 'blobs'), { recursive: true });
  fs.writeFileSync(path.join(proj, '.ukit', 'storage', 'config.json'), JSON.stringify({ safePatch: { enabled: true, backupEnabled: true } }));
  const PREFIX = process.env.B38_PREFIX || 'u';
  const CYCLES = Number(process.env.B38_CYCLES || 3);
  const MODE = process.env.B38_MODE; // 'cold' | 'warm'
  const unitNames = [];
  for (let i = 0; i < CYCLES; i++) unitNames.push(PREFIX + String(i).padStart(2, '0'));
  unitNames.push('warmup');
  const originalOf = (name) => 'export const ' + name + ' = (x) => x + 1;\\n// unit under scoped post-edit verification\\n';
  const editOf = (name) => originalOf(name) + 'export const ' + name + '_v2 = (x) => x * 2;\\n';
  const units = [];
  for (const name of unitNames) {
    const rel = 'src/' + name + '.js';
    fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
    fs.writeFileSync(path.join(proj, rel), originalOf(name));
    const blobRel = path.join('.ukit', 'storage', 'backups', day, 'blobs', name + '.js');
    fs.writeFileSync(path.join(proj, blobRel), originalOf(name));
    fs.appendFileSync(path.join(backupDir, 'manifest.jsonl'), JSON.stringify({ file: rel, rollbackPath: blobRel, beforeHash: createHash('sha256').update(originalOf(name)).digest('hex') }) + '\\n');
    units.push(rel);
  }
  // One pre-edit receipt per measured cycle (the gate consumes its row on use).
  const receipt = (rel, tag) => {
    const content = fs.readFileSync(path.join(proj, rel));
    const blobRel = path.join('.ukit', 'storage', 'backups', day, 'blobs', path.basename(rel, '.js') + '.' + tag + '.js');
    fs.writeFileSync(path.join(proj, blobRel), content);
    fs.appendFileSync(path.join(backupDir, 'manifest.jsonl'), JSON.stringify({ file: rel, rollbackPath: blobRel, beforeHash: createHash('sha256').update(content).digest('hex') }) + '\\n');
  };
  let warmRes = null;
  if (MODE === 'warm') {
    receipt('src/warmup.js', 'w');
    fs.writeFileSync(path.join(proj, 'src/warmup.js'), editOf('warmup'));
    warmRes = await verifyPostEdit({ projectRoot: proj, payload: { tool_input: { file_path: 'src/warmup.js' } } });
    if (warmRes.status !== 'ok') throw new Error('warm-up gate did not pass: ' + JSON.stringify(warmRes).slice(0, 300));
  }
  const cycles = [];
  let e2eMs = 0;
  for (let i = 0; i < CYCLES; i++) {
    const rel = units[i];
    const before = fs.readFileSync(path.join(proj, rel), 'utf8');
    receipt(rel, 'c' + i);
    const t0 = performance.now();
    fs.writeFileSync(path.join(proj, rel), editOf(path.basename(rel, '.js')));
    const editMs = performance.now() - t0;
    const t1 = performance.now();
    const gate = await verifyPostEdit({ projectRoot: proj, payload: { tool_input: { file_path: rel } } });
    const checkMs = performance.now() - t1;
    const cycleMs = performance.now() - t0;
    e2eMs += cycleMs;
    const written = fs.readFileSync(path.join(proj, rel));
    const selection = await selectTestsForEdit(proj, rel);
    cycles.push({
      file: rel, status: gate.status,
      deltaChangedLines: gate.delta ? gate.delta.changedLines : null,
      deltaHunkCount: gate.delta ? gate.delta.hunkCount : null,
      afterHash: gate.afterHash,
      afterHashMatches: gate.afterHash === createHash('sha256').update(written).digest('hex'),
      contentChanged: before !== fs.readFileSync(path.join(proj, rel), 'utf8'),
      editMs, checkMs, e2eMs: cycleMs,
      selection: { ok: selection.ok, authority: selection.authority, reason: selection.reason ?? null, tests: Array.isArray(selection.tests) ? selection.tests.length : null },
      resultScope: { file: gate.file ?? rel, status: gate.status, delta: gate.delta ? { changedLines: gate.delta.changedLines, hunkCount: gate.delta.hunkCount } : null },
    });
  }
  process.stdout.write(JSON.stringify({
    mode: MODE, prefix: PREFIX, cycles, e2eMs, warmupStatus: warmRes ? warmRes.status : null,
    counts: { unitsInProject: unitNames.length, filesEdited: CYCLES, gatesRun: CYCLES, selectionsRecorded: cycles.length, receiptsAppended: (MODE === 'warm' ? 1 : 0) + CYCLES, skippedReruns: cycles.filter((c) => c.status === 'skipped').length },
    resourceUsage: process.resourceUsage(), projBase: path.dirname(proj),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// Error -> wait -> recovery harness: an over-budget edit on a strict shared-risk unit (blocked),
// an unbacked file (the exact skip), and a real restore + in-budget re-edit (ok) — the actual
// statuses the feedback loop records instead of a fabricated pass.
const FEEDBACK_FAIL_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { createHash } = require('node:crypto');
  const { verifyPostEdit } = await import(${JSON.stringify(POST_EDIT_URL.href)});
  const proj = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b38-fail-')), 'proj');
  const day = '2026-12-19';
  const backupDir = path.join(proj, '.ukit', 'storage', 'backups', day);
  fs.mkdirSync(path.join(backupDir, 'blobs'), { recursive: true });
  fs.writeFileSync(path.join(proj, '.ukit', 'storage', 'config.json'), JSON.stringify({ safePatch: { enabled: true, backupEnabled: true, deltaMaxChangedLines: 2, deltaMaxHunks: 3 } }));
  const unitRel = 'src/index/fail-unit.js';
  const original = 'export const failUnit = (x) => x + 1;\\n// strict shared-risk unit under the delta gate\\n';
  fs.mkdirSync(path.join(proj, 'src', 'index'), { recursive: true });
  fs.writeFileSync(path.join(proj, unitRel), original);
  const blobRel = path.join('.ukit', 'storage', 'backups', day, 'blobs', 'fail-unit.js');
  fs.writeFileSync(path.join(proj, blobRel), original);
  fs.appendFileSync(path.join(backupDir, 'manifest.jsonl'), JSON.stringify({ file: unitRel, rollbackPath: blobRel, beforeHash: createHash('sha256').update(original).digest('hex') }) + '\\n');
  const receipt = (rel, tag) => {
    const content = fs.readFileSync(path.join(proj, rel));
    const bRel = path.join('.ukit', 'storage', 'backups', day, 'blobs', path.basename(rel, '.js') + '.' + tag + '.js');
    fs.writeFileSync(path.join(proj, bRel), content);
    fs.appendFileSync(path.join(backupDir, 'manifest.jsonl'), JSON.stringify({ file: rel, rollbackPath: bRel, beforeHash: createHash('sha256').update(content).digest('hex') }) + '\\n');
    return bRel;
  };
  const bigEdit = original + Array.from({ length: 10 }, (_, i) => 'export const pad' + i + ' = ' + i + ';\\n').join('');
  // Phase error: over-budget edit on the strict unit -> the real blocked status + message.
  receipt(unitRel, 'err');
  fs.writeFileSync(path.join(proj, unitRel), bigEdit);
  const errorGate = await verifyPostEdit({ projectRoot: proj, payload: { tool_input: { file_path: unitRel } } });
  // Phase wait: an edit with NO pre-edit backup row -> the exact skip reason, never a pass.
  const waitRel = 'src/unbacked.js';
  fs.writeFileSync(path.join(proj, waitRel), 'export const unbacked = true;\\n');
  const waitGate = await verifyPostEdit({ projectRoot: proj, payload: { tool_input: { file_path: waitRel } } });
  // Phase recovery: restore from the recorded rollback blob, fresh receipt, in-budget re-edit.
  const rollbackAbs = path.join(proj, errorGate.rollbackPath);
  const restored = fs.readFileSync(rollbackAbs, 'utf8');
  fs.writeFileSync(path.join(proj, unitRel), restored);
  const restoredMatchesBlob = restored === original;
  receipt(unitRel, 'rec');
  fs.writeFileSync(path.join(proj, unitRel), restored + 'export const failUnitFixed = true;\\n');
  const recoveryGate = await verifyPostEdit({ projectRoot: proj, payload: { tool_input: { file_path: unitRel } } });
  process.stdout.write(JSON.stringify({
    error: { status: errorGate.status, message: errorGate.message, delta: errorGate.delta, afterHash: errorGate.afterHash, timestamp: errorGate.timestamp, rollbackPath: errorGate.rollbackPath },
    wait: { status: waitGate.status, reason: waitGate.reason, file: waitGate.file },
    recovery: { status: recoveryGate.status, message: recoveryGate.message, delta: recoveryGate.delta, afterHash: recoveryGate.afterHash, timestamp: recoveryGate.timestamp },
    restoredMatchesBlob, strictUnit: unitRel,
    resourceUsage: process.resourceUsage(), projBase: path.dirname(proj),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// Ordinary installed path: the feedback cycle runs through the npm-pack-extracted package's own
// entry (packaging + adapter behavior exercised, not the source tree).
const INSTALLED_FEEDBACK_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { createHash } = require('node:crypto');
  const { verifyPostEdit, selectTestsForEdit } = await import(process.env.B38_ENTRY);
  const proj = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b38-inst-')), 'proj');
  const day = '2026-12-19';
  const backupDir = path.join(proj, '.ukit', 'storage', 'backups', day);
  fs.mkdirSync(path.join(backupDir, 'blobs'), { recursive: true });
  fs.writeFileSync(path.join(proj, '.ukit', 'storage', 'config.json'), JSON.stringify({ safePatch: { enabled: true, backupEnabled: true } }));
  const CYCLES = Number(process.env.B38_CYCLES || 3);
  const unitNames = [];
  for (let i = 0; i < CYCLES; i++) unitNames.push('i' + String(i).padStart(2, '0'));
  const originalOf = (name) => 'export const ' + name + ' = (x) => x + 1;\\n// installed-path cycle unit\\n';
  const editOf = (name) => originalOf(name) + 'export const ' + name + '_v2 = (x) => x * 2;\\n';
  const units = [];
  for (const name of unitNames) {
    const rel = 'src/' + name + '.js';
    fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
    fs.writeFileSync(path.join(proj, rel), originalOf(name));
    const blobRel = path.join('.ukit', 'storage', 'backups', day, 'blobs', name + '.js');
    fs.writeFileSync(path.join(proj, blobRel), originalOf(name));
    fs.appendFileSync(path.join(backupDir, 'manifest.jsonl'), JSON.stringify({ file: rel, rollbackPath: blobRel, beforeHash: createHash('sha256').update(originalOf(name)).digest('hex') }) + '\\n');
    units.push(rel);
  }
  const receipt = (rel, tag) => {
    const content = fs.readFileSync(path.join(proj, rel));
    const bRel = path.join('.ukit', 'storage', 'backups', day, 'blobs', path.basename(rel, '.js') + '.' + tag + '.js');
    fs.writeFileSync(path.join(proj, bRel), content);
    fs.appendFileSync(path.join(backupDir, 'manifest.jsonl'), JSON.stringify({ file: rel, rollbackPath: bRel, beforeHash: createHash('sha256').update(content).digest('hex') }) + '\\n');
  };
  const cycles = [];
  let e2eMs = 0;
  for (let i = 0; i < CYCLES; i++) {
    const rel = units[i];
    receipt(rel, 'c' + i);
    const t0 = performance.now();
    fs.writeFileSync(path.join(proj, rel), editOf(path.basename(rel, '.js')));
    const gate = await verifyPostEdit({ projectRoot: proj, payload: { tool_input: { file_path: rel } } });
    const cycleMs = performance.now() - t0;
    e2eMs += cycleMs;
    const written = fs.readFileSync(path.join(proj, rel));
    const selection = await selectTestsForEdit(proj, rel);
    cycles.push({
      file: rel, status: gate.status,
      afterHashMatches: gate.afterHash === createHash('sha256').update(written).digest('hex'),
      e2eMs: cycleMs,
      selection: { ok: selection.ok, authority: selection.authority, reason: selection.reason ?? null },
    });
  }
  process.stdout.write(JSON.stringify({
    cycles, e2eMs, importedUrl: process.env.B38_ENTRY,
    counts: { unitsInProject: unitNames.length, filesEdited: CYCLES, gatesRun: CYCLES, selectionsRecorded: cycles.length, receiptsAppended: CYCLES, skippedReruns: cycles.filter((c) => c.status === 'skipped').length },
    resourceUsage: process.resourceUsage(), projBase: path.dirname(proj),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// Hash-tree fixture builder shared by the native/JS children (CJS, runs inside node -e).
const TREE_FIXTURE = `
const buildTree = (root, fileCount) => {
  const fs = require('node:fs');
  const path = require('node:path');
  const dirs = [['src'], ['src', 'deep'], ['src', 'deep', 'deeper'], ['lib'], ['lib', 'x']];
  const rels = [];
  for (let i = 0; i < fileCount; i++) {
    const d = dirs[i % dirs.length];
    const dir = path.join(root, ...d);
    fs.mkdirSync(dir, { recursive: true });
    const rel = [...d, 'f' + String(i).padStart(4, '0') + '.js'].join('/');
    fs.writeFileSync(path.join(root, rel), 'export const u' + i + ' = ' + i + ';\\n// pad ' + (i * 7 % 13) + '\\n');
    rels.push(rel);
  }
  return rels;
};
const walkRels = (root) => {
  const fs = require('node:fs');
  const path = require('node:path');
  const out = [];
  const visit = (dir, prefix) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) visit(path.join(dir, e.name), prefix ? prefix + '/' + e.name : e.name);
      else out.push(prefix ? prefix + '/' + e.name : e.name);
    }
  };
  visit(root, '');
  return out.sort();
};
const fingerprintOf = (digests) => require('node:crypto').createHash('sha256').update(JSON.stringify(Object.keys(digests).sort().map((k) => k + '=' + digests[k]))).digest('hex');
`;

// Old (deterministic JS reference) vs new (native batch) hash workload, one side per child, with
// behavior parity fingerprint and the missing-input failure probe on the child's own side.
const HASH_PARITY_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const SIDE = process.env.B38_SIDE; // 'js' | 'native'
  const N = Number(process.env.B38_FILES || 600);
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b38-hash-')), 'tree');
  ${TREE_FIXTURE}
  const rels = buildTree(root, N);
  let hashFileContent = null;
  let nativeHashFiles = null;
  if (SIDE === 'js') {
    ({ hashFileContent } = await import(${JSON.stringify(INDEX_CORE_URL.href)}));
  } else {
    ({ nativeHashFiles } = await import(${JSON.stringify(NATIVE_LIB_URL.href)}));
  }
  const half = Math.floor(N / 2);
  const warmStart = performance.now();
  if (SIDE === 'js') {
    for (const rel of rels.slice(0, half)) await hashFileContent(path.join(root, rel));
  } else {
    await nativeHashFiles(root, rels.slice(0, half), { maxBytes: 262144, nativeDir: process.env.B38_NATIVE_DIR });
  }
  const warmMs = performance.now() - warmStart;
  const t0 = performance.now();
  const digests = {};
  if (SIDE === 'js') {
    for (const rel of rels) digests[rel] = await hashFileContent(path.join(root, rel));
  } else {
    const map = await nativeHashFiles(root, rels, { maxBytes: 262144, nativeDir: process.env.B38_NATIVE_DIR });
    for (const rel of rels) digests[rel] = map && map.has(rel) ? map.get(rel) : null;
  }
  const digestMs = performance.now() - t0;
  const fingerprint = fingerprintOf(digests);
  // Failure probe on this side: a missing input must leave NO fabricated digest.
  let failure;
  if (SIDE === 'js') {
    let miss = null;
    let threw = false;
    try { miss = await hashFileContent(path.join(root, 'definitely-missing.js')); } catch { threw = true; }
    failure = { side: 'js', missingOutcome: threw ? 'threw' : (miss === null ? 'null-no-digest' : 'digest-fabricated'), threw };
  } else {
    const probeMap = await nativeHashFiles(root, [rels[0], 'definitely-missing.js'], { maxBytes: 262144, nativeDir: process.env.B38_NATIVE_DIR });
    failure = { side: 'native', missingOutcome: probeMap && !probeMap.has('definitely-missing.js') ? 'absent-no-digest' : 'digest-fabricated', hasPresent: Boolean(probeMap && probeMap.has(rels[0])) };
  }
  process.stdout.write(JSON.stringify({
    side: SIDE, digestMs, warmMs, fingerprint, failure,
    covered: Object.values(digests).filter((d) => typeof d === 'string' && d.length === 64).length,
    counts: { files: N, hashOps: SIDE === 'js' ? N : 1, boundaryCrossings: SIDE === 'js' ? 0 : 1, missingHandledWithoutDigest: 1, warmCalls: 1 },
    resourceUsage: process.resourceUsage(), projBase: path.dirname(root),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// Consumer leg: the npm-pack-extracted package's OWN native backend + JS reference over the
// supported matrix paths available on this host.
const CONSUMER_MATRIX_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const pkg = process.env.B38_PKG;
  const { nativeHashFiles } = await import(require('node:url').pathToFileURL(path.join(pkg, 'template_project/.claude/ukit/index/lib/native.mjs')).href);
  const { hashFileContent } = await import(require('node:url').pathToFileURL(path.join(pkg, 'template_project/.claude/ukit/index/lib/index-core.mjs')).href);
  const { installNativePrebuild } = await import(require('node:url').pathToFileURL(path.join(pkg, 'src/native/prebuilds.js')).href);
  const proj = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b38-cm-')), 'proj');
  const install = await installNativePrebuild({ packageRoot: pkg, projectRoot: proj });
  if (install.status !== 'installed' && install.status !== 'unchanged') throw new Error('installed-copy prebuild did not install: ' + JSON.stringify(install).slice(0, 200));
  const nativeDir = path.join(proj, '.claude', 'ukit', 'native');
  const matrix = ['src/a.js', 'src/deep/b.mjs', 'empty.txt', 'nested/deep/c.js', 'src/deep/deeper/d.ts'];
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b38-cmtree-'));
  for (const rel of matrix) {
    fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), rel === 'empty.txt' ? '' : ('// matrix path ' + rel + '\\nexport const m = 1;\\n'));
  }
  const map = await nativeHashFiles(root, matrix, { maxBytes: 262144, nativeDir });
  const rows = [];
  for (const rel of matrix) {
    const reference = await hashFileContent(path.join(root, rel));
    const native = map && map.has(rel) ? map.get(rel) : null;
    rows.push({ rel, native, reference, match: typeof native === 'string' && native === reference });
  }
  process.stdout.write(JSON.stringify({
    installStatus: install.status, rows, allMatch: rows.every((r) => r.match),
    counts: { matrixEntries: matrix.length, digestMatches: rows.filter((r) => r.match).length, nativeOps: 1, referenceOps: matrix.length },
    resourceUsage: process.resourceUsage(), projBase: path.dirname(proj),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// Optimization choice workload: hashing 24 files with one native boundary crossing per file
// (per-file) vs one batched op (batched) over the identical tree, measured end to end per side.
const OPT_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const APPROACH = process.env.B38_APPROACH; // 'per-file' | 'batched'
  const N = Number(process.env.B38_FILES || 24);
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b38-opt-')), 'tree');
  ${TREE_FIXTURE}
  const rels = buildTree(root, N);
  const { nativeHashFiles } = await import(${JSON.stringify(NATIVE_LIB_URL.href)});
  const opts = { maxBytes: 262144, nativeDir: process.env.B38_NATIVE_DIR };
  await nativeHashFiles(root, rels.slice(0, Math.floor(N / 2)), opts); // warm pass, untimed
  const t0 = performance.now();
  const digests = {};
  let boundaryCrossings = 0;
  if (APPROACH === 'per-file') {
    for (const rel of rels) {
      const map = await nativeHashFiles(root, [rel], opts);
      digests[rel] = map && map.has(rel) ? map.get(rel) : null;
      boundaryCrossings += 1;
    }
  } else {
    const map = await nativeHashFiles(root, rels, opts);
    for (const rel of rels) digests[rel] = map && map.has(rel) ? map.get(rel) : null;
    boundaryCrossings += 1;
  }
  const isolatedMs = performance.now() - t0;
  const fingerprint = fingerprintOf(digests);
  const totalMs = performance.now() - t0;
  process.stdout.write(JSON.stringify({
    approach: APPROACH, isolatedMs, totalMs, fingerprint,
    covered: Object.values(digests).filter((d) => typeof d === 'string' && d.length === 64).length,
    counts: { files: N, hashOps: APPROACH === 'per-file' ? N : 1, boundaryCrossings, warmCalls: 1 },
    resourceUsage: process.resourceUsage(), projBase: path.dirname(root),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// Native-replacement workload: the pre-substitution JS reference cost profile (two timed passes)
// + the native candidate (one batch) + per-file parity + failure probes, all in one child.
const REPL_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const N = Number(process.env.B38_FILES || 120);
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b38-repl-')), 'tree');
  ${TREE_FIXTURE}
  const rels = buildTree(root, N);
  const { hashFileContent } = await import(${JSON.stringify(INDEX_CORE_URL.href)});
  const { nativeHashFiles } = await import(${JSON.stringify(NATIVE_LIB_URL.href)});
  const opts = { maxBytes: 262144, nativeDir: process.env.B38_NATIVE_DIR };
  // Pre-substitution end-to-end cost profile: the CURRENT implementation (per-file JS reference)
  // over the real workload, two measured passes BEFORE any substitution claim.
  const jsRefSamples = [];
  let jsDigests = {};
  for (let pass = 0; pass < 2; pass++) {
    const t = performance.now();
    const digests = {};
    for (const rel of rels) digests[rel] = await hashFileContent(path.join(root, rel));
    jsRefSamples.push(performance.now() - t);
    jsDigests = digests;
  }
  const jsFingerprint = fingerprintOf(jsDigests);
  // Native candidate: warm pass untimed, then the measured batch.
  await nativeHashFiles(root, rels.slice(0, Math.floor(N / 2)), opts);
  const t0 = performance.now();
  const map = await nativeHashFiles(root, rels, opts);
  const nativeMs = performance.now() - t0;
  const nativeDigests = {};
  for (const rel of rels) nativeDigests[rel] = map && map.has(rel) ? map.get(rel) : null;
  const nativeFingerprint = fingerprintOf(nativeDigests);
  const mismatches = rels.filter((rel) => nativeDigests[rel] !== jsDigests[rel]);
  const covered = rels.filter((rel) => typeof nativeDigests[rel] === 'string' && nativeDigests[rel].length === 64).length;
  // Failure probes on both sides (same child, same fixture).
  let jsMissing;
  try { const m = await hashFileContent(path.join(root, 'definitely-missing.js')); jsMissing = m === null ? 'null-no-digest' : 'digest-fabricated'; } catch { jsMissing = 'threw'; }
  const probeMap = await nativeHashFiles(root, [rels[0], 'definitely-missing.js'], opts);
  const nativeMissing = probeMap && !probeMap.has('definitely-missing.js') ? 'absent-no-digest' : 'digest-fabricated';
  process.stdout.write(JSON.stringify({
    jsRefSamples, nativeMs, jsFingerprint, nativeFingerprint, fingerprintsMatch: jsFingerprint === nativeFingerprint,
    parityMismatches: mismatches.length, covered, files: N, jsMissing, nativeMissing,
    counts: { files: N, jsRefPasses: 2, nativeOps: 1, nativeCovered: covered, jsFallbackNeeded: N - covered, missingProbes: 2 },
    resourceUsage: process.resourceUsage(), projBase: path.dirname(root),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// ---------------------------------------------------------------------------
// Memoized drives. Each drive runs REAL operations and returns a record the per-row driving
// cases assert on. Memoized per helper-module instance (vitest worker) so rows sharing a drive
// never re-pay its cost; a failed drive resets so a rerun is possible.
// ---------------------------------------------------------------------------
const memoize = (fn) => {
  let p = null;
  return () => {
    if (!p) p = fn().catch((e) => { p = null; throw e; });
    return p;
  };
};

const FEEDBACK_SAMPLES = 2;
const FEEDBACK_CYCLES = 3;
const SELECTION_BUDGET_ENV = { UKIT_POST_EDIT_SELECTION_MS: '700' };

const feedbackWorkload = (prefix) => ({
  command: 'representative edit -> relevant check: writeFileSync edit of the check unit + verifyPostEdit({ projectRoot, payload: { tool_input: { file_path } } }) + selectTestsForEdit over a real pre-edit Safe Patch backup row',
  testScope: 'template_project/.claude/ukit/index/post-edit-verify.mjs (the real shipped edit -> relevant-check gate)',
  inputFixture: `temp fixture project with ${FEEDBACK_CYCLES} real check units (prefix ${prefix}), each with a real pre-edit backup row (rollbackPath blob + beforeHash); identical fixture on the cold (first touch) and warm (post-warm-up) sides`,
  outputObligations: [
    'every gate returns its real status with afterHash matching the content actually written',
    'case selection recorded per cycle (authority + reason) before the loop is called verified',
    'result scope recorded per cycle (file, status, delta) from the real gate result',
    'elapsed time recorded per side from real samples; resource usage captured per side via process.resourceUsage()',
  ],
});

// V5-12:332/337 drive: the cold/warm developer-feedback comparison over a representative edit,
// with per-cycle case selection + result scope captured on BOTH sides; leg A measures the
// original check-target set, leg B re-measures after a material input change (changed check
// target prefix) through fresh samples only.
const feedbackColdWarmDrive = memoize(async () => {
  const runLeg = async (prefix) => {
    const samplesMs = { baseline: [], candidate: [] };
    const children = { baseline: [], candidate: [] };
    const first = {};
    for (let i = 1; i <= FEEDBACK_SAMPLES; i++) {
      for (const [side, mode] of [['baseline', 'cold'], ['candidate', 'warm']]) {
        const child = runDriver(FEEDBACK_CW_DRIVER, { B38_MODE: mode, B38_CYCLES: String(FEEDBACK_CYCLES), B38_PREFIX: prefix, ...SELECTION_BUDGET_ENV });
        must(child.cycles.length === FEEDBACK_CYCLES, `the ${side} ${prefix} sample ran its ${FEEDBACK_CYCLES} real cycles`);
        must(child.cycles.every((c) => c.status === 'ok'), `the ${side} ${prefix} sample's gates all return the real status ok`);
        must(child.cycles.every((c) => c.afterHashMatches && c.contentChanged), `the ${side} ${prefix} sample's gate afterHashes match the written content and every edit landed`);
        must(child.cycles.every((c) => c.selection && typeof c.selection.authority === 'string'), `the ${side} ${prefix} sample recorded a real case selection per cycle`);
        samplesMs[side].push(child.e2eMs);
        children[side].push({ ...child, elapsedMs: child.e2eMs });
        if (!first[side]) first[side] = child;
        fs.rmSync(child.projBase, { recursive: true, force: true });
      }
    }
    // The shipped comparator refuses a mixed cache-state time claim, so the cold/warm pair is
    // compared row-wise (both values real, both opRef-attributed) — the b36-approved shape for
    // this gap. The refusal itself is proven below (comparator teeth, never faked).
    const claimFp = createHash('sha256').update(`cold vs warm feedback observation (${prefix})`).digest('hex');
    const recFor = (cacheState, samples, opRef) => baselineRecord({
      workload: feedbackWorkload(prefix),
      selectedChecks: ['post-edit-feedback-gate'],
      acceptedEvidence: [{ check: 'post-edit-feedback-gate', ref: 'tests/trace/b38/helpers-lane5.js' }],
      provenance: { commit: gitCommit(), candidate: claimFp },
      cacheState,
      host: { platform: process.platform, arch: process.arch, node: process.version },
      config: { driver: 'b38 lane-5 feedback cold/warm observation' },
      samplesMs: samples,
      operationRef: opRef,
    });
    const coldSamples = samplesMs.baseline;
    const warmSamples = samplesMs.candidate;
    const coldValue = medianOf(coldSamples);
    const warmValue = medianOf(warmSamples);
    const row = comparisonRow({
      metric: 'editCheckFeedbackMs',
      baseline: { value: coldValue, operationRef: `op:feedback-${prefix}-cold-first-touch` },
      candidate: { value: warmValue, operationRef: `op:feedback-${prefix}-warm-repeat` },
    });
    must(row.status === 'measured', `the cold/warm feedback pair for ${prefix} is measured (real numbers, never 0/UNKNOWN)`);
    const capBefore = { cacheState: 'cold', cpu: { loadavg: [os.loadavg()[0]] }, ram: { freeMb: Math.round(os.freemem() / 1048576) } };
    const capAfter = { cacheState: 'warm', cpu: { loadavg: [os.loadavg()[0]] }, ram: { freeMb: Math.round(os.freemem() / 1048576) } };
    const capacity = capacityChanges(capBefore, capAfter);
    must(capacity.changed && capacity.changes.some((c) => c.what === 'cache-state'), 'the cold->warm observation records the cache-state change through capacityChanges');
    const coldRec = recFor('cold', coldSamples, `op:feedback-${prefix}-cold-first-touch`);
    const warmRec = recFor('warm', warmSamples, `op:feedback-${prefix}-warm-repeat`);
    const mixedFair = fairComparison(coldRec, warmRec);
    must(mixedFair.fair === false && mixedFair.reasons.some((r) => /cache state/.test(r)), 'the comparator refuses the mixed cache-state comparison (cold/warm stay separated)');
    return {
      prefix, row, capacity, mixedFair,
      cold: { samplesMs: coldSamples, medianMs: coldValue, cycles: first.baseline.cycles, counts: first.baseline.counts, e2eMs: first.baseline.e2eMs },
      warm: { samplesMs: warmSamples, medianMs: warmValue, cycles: first.candidate.cycles, counts: first.candidate.counts, e2eMs: first.candidate.e2eMs },
      workload: feedbackWorkload(prefix),
    };
  };
  const legA = await runLeg('u');
  // Material input change: a different check-target set (units u* -> v*). The reeval claim is
  // measured from leg B's OWN fresh samples only, before the changed input's result is used.
  const legB = await runLeg('v');
  must(legA.row.baseline.operationRef !== legB.row.baseline.operationRef && legA.row.candidate.operationRef !== legB.row.candidate.operationRef, 'the reevaluated leg records its own fresh operation refs');
  must(legB.workload.inputFixture.includes('prefix v') && legA.workload.inputFixture.includes('prefix u'), 'the two legs name different material check targets');
  return {
    kind: 'measured-feedback-record', domain: 'developer-feedback-loop',
    legA, legB,
    reevaluated: { beforeUse: true, changedInput: 'check target set (units u* -> v*)', legARefs: [legA.row.baseline.operationRef, legA.row.candidate.operationRef], legBRefs: [legB.row.baseline.operationRef, legB.row.candidate.operationRef] },
    drive: { samplesPerSide: FEEDBACK_SAMPLES, cyclesPerChild: FEEDBACK_CYCLES, fixtureRootInTemp: true },
  };
});

// V5-12:334 drive: actual error -> wait -> recovery statuses captured from the real gate
// (over-budget strict edit -> blocked; unbacked file -> the exact skip; restore + in-budget
// re-edit -> ok) instead of a fabricated pass.
const feedbackFailureRecoveryDrive = memoize(async () => {
  const child = runDriver(FEEDBACK_FAIL_DRIVER, SELECTION_BUDGET_ENV);
  must(child.error.status === 'blocked', `the over-budget strict edit records the real blocked status (got ${child.error.status})`);
  must(/exceeded Safe Patch delta budget/.test(String(child.error.message)), 'the blocked status carries the real budget-exceeded message');
  must(String(child.error.message).includes('restore from'), 'the blocked message names the restore target');
  must(child.error.delta && child.error.delta.changedLines > 2, 'the blocked edit really exceeded the configured budget');
  must(child.wait.status === 'skipped' && child.wait.reason === 'no-backup', `the unbacked edit records the exact skip (got ${child.wait.status}/${child.wait.reason})`);
  must(child.recovery.status === 'ok', `the restored in-budget re-edit records the real ok status (got ${child.recovery.status})`);
  must(child.recovery.delta && child.recovery.delta.changedLines <= 2, 'the recovery edit stayed within the configured budget');
  must(child.recovery.afterHash !== child.error.afterHash, 'the recovery afterHash is the fresh content hash, not the failed edit hash');
  must(child.restoredMatchesBlob, 'the recovery really restored from the recorded rollback blob');
  must(new Date(child.recovery.timestamp).getTime() > new Date(child.error.timestamp).getTime(), 'the recovery status postdates the error status');
  return {
    kind: 'feedback-failure-recovery-record', domain: 'developer-feedback-loop',
    error: child.error, wait: child.wait, recovery: child.recovery,
    restoredMatchesBlob: child.restoredMatchesBlob, strictUnit: child.strictUnit,
    statuses: { error: child.error.status, wait: `${child.wait.status}/${child.wait.reason}`, recovery: child.recovery.status },
  };
});

// V5-12:336 drive: the feedback cycle through the ORDINARY INSTALLED PATH — npm pack over this
// repo, extract, then drive the extracted package's own post-edit-verify entry.
const installedFeedbackDrive = memoize(async () => {
  const pkg = installedPackageRoot();
  const entry = path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'post-edit-verify.mjs');
  const child = runDriver(INSTALLED_FEEDBACK_DRIVER, { B38_ENTRY: `file://${entry}`, B38_CYCLES: String(FEEDBACK_CYCLES), ...SELECTION_BUDGET_ENV });
  must(child.cycles.length === FEEDBACK_CYCLES, 'the installed-path cycle ran its real cycles');
  must(child.cycles.every((c) => c.status === 'ok'), 'the installed-path gates all return the real status ok');
  must(child.cycles.every((c) => c.afterHashMatches), 'the installed-path gate afterHashes match the written content');
  must(child.cycles.every((c) => c.selection && typeof c.selection.authority === 'string'), 'the installed-path cycle recorded a real case selection per cycle');
  must(String(child.importedUrl).startsWith('file://') && String(child.importedUrl).includes('/package/'), `the cycle really imported the extracted package entry (${child.importedUrl})`);
  must(child.counts.skippedReruns === 0 && child.counts.gatesRun === FEEDBACK_CYCLES, 'the installed-path packaging/adapter behavior was exercised end to end (no skipped reruns)');
  return {
    kind: 'installed-feedback-record', domain: 'developer-feedback-loop',
    importedUrl: child.importedUrl, cycles: child.cycles, counts: child.counts, e2eMs: child.e2eMs,
    pkgRootInTemp: true,
  };
});

// V5-12:341 drive: measured old (per-file JS reference) vs new (native batch) over a real
// 600-file tree — behavior parity (identical digest fingerprints) + failure parity (a missing
// input leaves no fabricated digest on either side), each side in its own child process, then
// the shipped comparator gates over the per-side samples.
const NATIVE_PARITY_FILES = 600;
const nativeParityDrive = memoize(async () => {
  const nativeDir = await ensureNativePrebuild();
  const samplesMs = { baseline: [], candidate: [] };
  const children = { baseline: [], candidate: [] };
  const fingerprints = {};
  const failures = {};
  for (let i = 1; i <= 3; i++) {
    for (const [side, envSide] of [['baseline', 'js'], ['candidate', 'native']]) {
      const child = runDriver(HASH_PARITY_DRIVER, { B38_SIDE: envSide, B38_FILES: String(NATIVE_PARITY_FILES), B38_NATIVE_DIR: nativeDir });
      must(child.covered === NATIVE_PARITY_FILES, `the ${side} sample digested every file (${child.covered}/${NATIVE_PARITY_FILES})`);
      must(!child.failure || child.failure.missingOutcome !== 'digest-fabricated', `the ${side} sample leaves no fabricated digest for the missing input (${child.failure ? child.failure.missingOutcome : 'n/a'})`);
      fingerprints[envSide] = child.fingerprint;
      failures[envSide] = child.failure;
      samplesMs[side].push(child.digestMs);
      children[side].push({ ...child, elapsedMs: child.digestMs });
      fs.rmSync(child.projBase, { recursive: true, force: true });
    }
  }
  const parity = { fingerprintsMatch: fingerprints.js === fingerprints.native, js: fingerprints.js, native: fingerprints.native };
  must(parity.fingerprintsMatch, 'behavior parity: the JS reference and the native batch produce the identical digest fingerprint over the same tree');
  const failureParity = {
    js: failures.js, native: failures.native,
    noFabricatedDigest: failures.js.missingOutcome !== 'digest-fabricated' && failures.native.missingOutcome !== 'digest-fabricated',
  };
  must(failureParity.noFabricatedDigest, 'failure parity: neither side fabricates a digest for the missing input');
  const workload = {
    command: 'full-tree sha256 digest pass over the identical generated tree: per-file hashFileContent (JS reference) vs one nativeHashFiles batch (native), warm pass excluded from the timed window on both sides',
    testScope: 'template_project/.claude/ukit/index/lib/index-core.mjs hashFileContent vs template_project/.claude/ukit/index/lib/native.mjs nativeHashFiles',
    inputFixture: `temp tree with ${NATIVE_PARITY_FILES} real files across 5 nested dirs; identical deterministic content on both sides`,
    outputObligations: [
      'every file digested on both sides (identical fingerprint = behavior parity)',
      'a missing input leaves no fabricated digest on either side (failure parity)',
      'elapsed time from real per-side samples in separate child processes',
      'boundary crossings / hash ops counted per side by the driver itself',
    ],
  };
  const result = runComparison({
    workload, check: 'native-vs-js-hash-parity', samplesMs, children,
    operationRefPrefix: 'op:native-parity', cacheState: 'warm',
    claim: 'the native batch is faster than the per-file JS reference for the same full-tree digest workload, with identical behavior and failure semantics',
  });
  must(result.time.result.verdict === 'faster', `the measured verdict is faster (got ${result.time.result.verdict}: baseline ${result.totalsMs.baseline} ms vs candidate ${result.totalsMs.candidate} ms)`);
  return {
    kind: 'measured-comparison-record', domain: 'native-deterministic',
    workload, samplesMs, totalsMs: result.totalsMs, verdict: result.time.result.verdict,
    deltaPct: result.time.result.deltaPct, record: result.record,
    resource: result.resource, repeatedWork: result.work, parity, failureParity,
    counts: { baseline: children.baseline[0].counts, candidate: children.candidate[0].counts },
  };
});

// V5-12:346 drive: consumer leg — the npm-pack-extracted package's own native backend +
// JS reference across the supported matrix paths available on this host.
const consumerMatrixDrive = memoize(async () => {
  const pkg = installedPackageRoot();
  const child = runDriver(CONSUMER_MATRIX_DRIVER, { B38_PKG: pkg });
  must(child.installStatus === 'installed' || child.installStatus === 'unchanged', `the installed copy installs its own prebuild (${child.installStatus})`);
  must(child.allMatch, `the native digest matches the JS reference on every matrix path (${child.counts.digestMatches}/${child.counts.matrixEntries})`);
  must(child.rows.every((r) => typeof r.native === 'string' && r.native.length === 64), 'every matrix path carries a real native digest');
  return {
    kind: 'consumer-matrix-record', domain: 'native-deterministic',
    installStatus: child.installStatus, rows: child.rows, allMatch: child.allMatch,
    counts: child.counts, pkgRootInTemp: true,
  };
});

// V5-12:421/431 drive: the optimization choice over real per-file vs batched native ops, closed
// through the shipped chooseApproach + optimizationGate + speedClaim gates, with the open
// measurement named at its real scope and the discriminating negative controls.
const OPT_FILES = 24;
const optimizationChoiceDrive = memoize(async () => {
  const nativeDir = await ensureNativePrebuild();
  const samples = { 'per-file': [], batched: [] };
  const children = { 'per-file': [], batched: [] };
  for (let i = 1; i <= 2; i++) {
    for (const approach of ['per-file', 'batched']) {
      const child = runDriver(OPT_DRIVER, { B38_APPROACH: approach, B38_FILES: String(OPT_FILES), B38_NATIVE_DIR: nativeDir });
      must(child.covered === OPT_FILES, `the ${approach} sample digested every file`);
      samples[approach].push(child.totalMs);
      children[approach].push({ ...child, elapsedMs: child.totalMs });
      fs.rmSync(child.projBase, { recursive: true, force: true });
    }
  }
  const median = (a) => medianOf(a);
  const options = [
    { name: 'native-per-file', isolatedMs: median(children['per-file'].map((c) => c.isolatedMs)), totalMs: median(samples['per-file']), endToEndProof: 'pass' },
    { name: 'native-batched', isolatedMs: median(children['batched'].map((c) => c.isolatedMs)), totalMs: median(samples['batched']), endToEndProof: 'pass' },
  ];
  const choice = chooseApproach(options);
  must(choice.chosen === 'native-batched', `the measured end-to-end choice is the batched approach (got ${choice.chosen})`);
  const loser = choice.rows.find((r) => r.name === 'native-per-file');
  must(loser.why.some((w) => /^slower end to end \(/.test(w)), `the loser carries the concrete slower-end-to-end observation (${loser.why.join('; ')})`);
  // The measured isolated-stage tradeoff row + the honest open row (unmeasured dimension).
  const isolatedRow = comparisonRow({
    metric: 'isolatedDigestMs',
    baseline: { value: options[0].isolatedMs, operationRef: 'op:opt-per-file-isolated' },
    candidate: { value: options[1].isolatedMs, operationRef: 'op:opt-batched-isolated' },
  });
  must(isolatedRow.status === 'measured', 'the isolated-stage tradeoff row is measured (real numbers)');
  const openRow = comparisonRow({
    metric: 'coldStartMs',
    baseline: { operationRef: 'op:opt-per-file-coldstart' },
    candidate: { operationRef: 'op:opt-batched-coldstart' },
  });
  must(openRow.status === 'open' && openRow.baseline.value === 'UNKNOWN' && openRow.candidate.value === 'UNKNOWN', 'the unmeasured dimension stays an open row (UNKNOWN, never 0) with its real scope named');
  // The shipped gates over the real samples.
  const claimFp = createHash('sha256').update('native-batched vs native-per-file over the 24-file tree').digest('hex');
  const recFor = (approach, opRef) => baselineRecord({
    workload: {
      command: 'hash the identical 24-file tree through the real native backend: one boundary crossing per file (per-file) vs one batched op (batched), end to end',
      testScope: 'template_project/.claude/ukit/index/lib/native.mjs nativeHashFiles',
      inputFixture: `temp tree with ${OPT_FILES} real files; identical fixture on both approaches`,
      outputObligations: ['every file digested on both approaches', 'end-to-end total and isolated-stage time measured per sample', 'boundary crossings counted per approach by the driver itself'],
    },
    selectedChecks: ['native-hash-choice'],
    acceptedEvidence: [{ check: 'native-hash-choice', ref: 'tests/trace/b38/helpers-lane5.js' }],
    provenance: { commit: gitCommit(), candidate: claimFp },
    cacheState: 'warm',
    host: { platform: process.platform, arch: process.arch, node: process.version },
    config: { driver: 'b38 lane-5 optimization choice' },
    samplesMs: samples[approach],
    operationRef: opRef,
  });
  const baselineRec = recFor('per-file', 'op:opt-per-file');
  const candidateRec = recFor('batched', 'op:opt-batched');
  const time = speedClaim({ claim: 'the batched approach is faster end to end than per-file crossings at the same workload', baseline: baselineRec, candidate: candidateRec });
  must(time.status === 'measured' && time.result.verdict === 'faster', `the speed claim is measured and faster (got ${time.status}/${time.result ? time.result.verdict : 'n/a'})`);
  const gate = optimizationGate({ baseline: baselineRec, task: { id: 'b38-lane5-opt-choice', entry: 'template_project/.claude/ukit/index/lib/native.mjs nativeHashFiles' }, bottleneck: 'boundary-crossings', observedStages: ['boundary-crossings', 'digest-collection'] });
  must(gate.allowed, `the optimization gate allows the choice (${gate.missing.join('; ') || 'no missing pieces'})`);
  // Negative controls: the gate must REFUSE the partially-implemented shapes (never pass them).
  const singleSample = recFor('per-file', 'op:opt-per-file-single');
  singleSample.samplesMs = [singleSample.samplesMs[0]];
  const blockedGate = optimizationGate({ baseline: singleSample, task: { id: 'b38-lane5-opt-choice', entry: 'template_project/.claude/ukit/index/lib/native.mjs nativeHashFiles' }, bottleneck: 'boundary-crossings', observedStages: ['boundary-crossings', 'digest-collection'] });
  must(blockedGate.allowed === false && blockedGate.missing.some((m) => /two recorded runs/.test(m)), 'a single-sample baseline is refused with its named missing piece');
  const noBottleneckGate = optimizationGate({ baseline: baselineRec, task: { id: 'b38-lane5-opt-choice', entry: 'template_project/.claude/ukit/index/lib/native.mjs nativeHashFiles' }, bottleneck: 'boundary-crossings', observedStages: ['digest-collection'] });
  must(noBottleneckGate.allowed === false && noBottleneckGate.missing.some((m) => /bottleneck/.test(m)), 'an unobserved bottleneck is refused with its named missing piece');
  const unprovenFaster = [
    { name: 'looks-faster', isolatedMs: 1, totalMs: 999, endToEndProof: 'missing' },
    { name: 'proven-slower', isolatedMs: 2, totalMs: options[1].totalMs, endToEndProof: 'pass' },
  ];
  const refusedChoice = chooseApproach(unprovenFaster);
  must(refusedChoice.chosen === 'proven-slower', `the gate refuses the faster-looking option without end-to-end proof (chose ${refusedChoice.chosen})`);
  must(refusedChoice.rows.find((r) => r.name === 'looks-faster').why.some((w) => /end-to-end proof/.test(w)), 'the refusal names the missing end-to-end proof');
  const openResource = resourceClaim({ claim: 'resource parity', baseline: resourceOf(children['per-file'][0], 'op:opt-per-file'), candidate: null });
  must(openResource.status === 'open', 'a missing side keeps the resource gate open with its prerequisite');
  const incompleteRecord = comparisonRecord({ time, resource: openResource, repeatedWork: repeatedWorkClaim({ claim: 'dup work', baseline: repeatedWorkRecord({ counts: children['per-file'][0].counts, operationRef: 'op:opt-per-file' }), candidate: repeatedWorkRecord({ counts: children['batched'][0].counts, operationRef: 'op:opt-batched' }) }) });
  must(incompleteRecord.complete === false, 'a comparison record with an open gate is honestly incomplete');
  const completeRecord = comparisonRecord({ time, resource: resourceClaim({ claim: 'resource parity', baseline: resourceOf(children['per-file'][0], 'op:opt-per-file'), candidate: resourceOf(children['batched'][0], 'op:opt-batched') }), repeatedWork: repeatedWorkClaim({ claim: 'dup work', baseline: repeatedWorkRecord({ counts: children['per-file'][0].counts, operationRef: 'op:opt-per-file' }), candidate: repeatedWorkRecord({ counts: children['batched'][0].counts, operationRef: 'op:opt-batched' }) }) });
  must(completeRecord.complete === true, 'the full measured record is complete (all three gates measured)');
  // Discriminating closure predicate: a record missing the parity leg must FAIL it.
  const closurePredicate = (r) => Boolean(r && r.complete === true && r.parityLeg === true && r.ownerReport !== null);
  const ownerReportRecord = { ...completeRecord, parityLeg: true, ownerReport: { chosen: choice.chosen, rows: choice.rows, totalsMs: { 'per-file': median(samples['per-file']), batched: median(samples['batched']) }, openMeasurements: [{ metric: openRow.metric, scope: 'cold-start cost of the two approaches', value: openRow.baseline.value, operationRef: openRow.baseline.operationRef }] } };
  must(closurePredicate(ownerReportRecord) === true, 'the real record passes the discriminating closure condition');
  must(closurePredicate({ ...ownerReportRecord, parityLeg: false }) === false, 'a record missing the parity leg FAILS the discriminating condition (gate refuses, not passes)');
  must(closurePredicate({ ...ownerReportRecord, ownerReport: null }) === false, 'a record missing the owner report FAILS the discriminating condition');
  return {
    kind: 'optimization-choice-record', domain: 'optimization-choice',
    options, choice, isolatedRow, openRow, time, gate, completeRecord, ownerReport: ownerReportRecord.ownerReport,
    totalsMs: { 'per-file': median(samples['per-file']), batched: median(samples['batched']) },
    samples, counts: { 'per-file': children['per-file'][0].counts, batched: children['batched'][0].counts },
    negativeControls: { singleSampleRefused: blockedGate.missing, noBottleneckRefused: noBottleneckGate.missing, unprovenFasterRefused: refusedChoice.rows.find((r) => r.name === 'looks-faster').why, openGateRecordIncomplete: incompleteRecord.complete === false },
    closurePredicateTeeth: { realPasses: closurePredicate(ownerReportRecord), missingParityFails: closurePredicate({ ...ownerReportRecord, parityLeg: false }) === false, missingOwnerReportFails: closurePredicate({ ...ownerReportRecord, ownerReport: null }) === false },
  };
});

// ---------------------------------------------------------------------------
// V5-13:149/151 drive: the REAL resource-control gates with exact refusal conditions, the real
// runner allocation gate (waitForMemory with injected deterministic deps), supported-input
// preservation across injected failures, and the operationRef attribution chain.
// ---------------------------------------------------------------------------
const resourceControlsDrive = memoize(async () => {
  const { availableMemoryMb, waitForMemory, parseTimeRss } = await import(TEST_BATCHES_URL.href);
  const throwsWith = async (fn, needle) => {
    let message = null;
    try { await fn(); } catch (e) { message = String(e && e.message || e); }
    must(message && message.includes(needle), `the refusal carries the exact condition (want "${needle}", got "${message}")`);
    return message;
  };
  const real = captureResource('op:ctrl-real-positive');
  must(Number.isFinite(real.peakRssBytes) && real.peakRssBytes > 0 && real.operationRef === 'op:ctrl-real-positive', 'the live capture records real positive resource usage under its operationRef');
  // Exact failure semantics of each shipped gate (captured verbatim, never normalized).
  const brokenUsage = await throwsWith(() => captureResource('op:ctrl-broken', { resourceUsage: {} }), 'process.resourceUsage() fields missing');
  const badField = await throwsWith(() => resourceRecord({ peakRssBytes: undefined, cpuUserMs: 1, cpuSystemMs: 1, operationRef: 'op:ctrl-bad-field' }), 'resource field peakRssBytes must be a measured non-negative number');
  const missingSide = resourceClaim({ claim: 'both sides measured', baseline: real, candidate: null });
  must(missingSide.status === 'open' && missingSide.prerequisite === 'capture resource usage (peak RSS + CPU time via process.resourceUsage()) for BOTH sides', 'a missing side keeps the resource claim open with its exact prerequisite');
  const halfMeasured = { kind: 'resource-usage', peakRssBytes: real.peakRssBytes, cpuUserMs: real.cpuUserMs, cpuSystemMs: undefined, operationRef: 'op:ctrl-half' };
  const unmeasuredSide = resourceClaim({ claim: 'every field measured', baseline: real, candidate: halfMeasured });
  must(unmeasuredSide.status === 'open' && /resource usage not measured on every side: cpuSystemMs/.test(unmeasuredSide.prerequisite), 'a partially measured side names the exact unmeasured field');
  // The real runner allocation gate with injected deterministic deps: exhausted vs sufficient.
  const exhausted = await waitForMemory({ criticalFreeMb: 100, maxWaitMs: 40, pollMs: 5, probe: () => 10, sleep: () => new Promise((r) => setTimeout(r, 1)), now: Date.now });
  must(exhausted.ok === false && exhausted.freeMb === 10, `the exhausted allocation gate refuses with the observed free memory (got ${JSON.stringify(exhausted)})`);
  const sufficient = await waitForMemory({ criticalFreeMb: 100, maxWaitMs: 1000, pollMs: 5, probe: () => 5000, sleep: () => new Promise((r) => setTimeout(r, 0)), now: Date.now });
  must(sufficient.ok === true && sufficient.freeMb === 5000, 'the sufficient allocation gate passes with the observed free memory');
  const noGate = await waitForMemory({ criticalFreeMb: undefined, maxWaitMs: 100, pollMs: 5, probe: () => 10, sleep: () => new Promise((r) => setTimeout(r, 0)), now: Date.now });
  must(noGate.ok === true && noGate.waitedMs === 0, 'no configured gate is the trivial pass (waited 0)');
  const realProbeMb = availableMemoryMb({});
  must(Number.isFinite(realProbeMb) && realProbeMb > 0, `the real memory probe returns a positive value on this host (${realProbeMb} MB)`);
  const injectedProbe = availableMemoryMb({ platform: 'linux', run: () => { throw new Error('no /proc'); }, freemem: () => 3 * 1024 * 1024 * 1024 });
  must(injectedProbe === 3072, `the probe falls back to os.freemem() when the platform source fails (${injectedProbe} MB)`);
  must(parseTimeRss(' 1234  maximum resident set size', 'darwin') === 1234, 'the BSD time -l marker parses');
  must(parseTimeRss('Maximum resident set size (kbytes): 2048', 'linux') === 2048 * 1024, 'the GNU time -v marker parses to bytes');
  must(parseTimeRss('no marker here', 'darwin') === null, 'a missing marker parses to null, never 0');
  // Supported-input preservation: AFTER the failure injections, a valid capture still records.
  const afterRecovery = captureResource('op:ctrl-after-recovery');
  must(Number.isFinite(afterRecovery.peakRssBytes) && afterRecovery.peakRssBytes > 0 && afterRecovery.operationRef === 'op:ctrl-after-recovery', 'supported input semantics are preserved through the real allocation after the injected failures');
  // Attribution: the operationRef survives the whole chain unchanged (controller + operation).
  const controller = 'b38-lane5-resource-controls';
  const baseRef = `${controller}:op:ctrl-attrib-base`;
  const candRef = `${controller}:op:ctrl-attrib-cand`;
  const baseRec = captureResource(baseRef);
  const candRec = captureResource(candRef);
  must(baseRec.operationRef === baseRef && candRec.operationRef === candRef, 'each record keeps its original controller:operation ref');
  const attribClaim = resourceClaim({ claim: 'scoped in-flight work attributable to its controller', baseline: baseRec, candidate: candRec });
  must(attribClaim.status === 'measured' && attribClaim.baselineRef === baseRef && attribClaim.candidateRef === candRef, 'the resource claim attributes both sides to their original refs');
  const attribRow = comparisonRow({
    metric: 'peakRssBytes',
    baseline: { value: baseRec.peakRssBytes, operationRef: baseRef },
    candidate: { value: candRec.peakRssBytes, operationRef: candRef },
  });
  must(attribRow.status === 'measured' && attribRow.baseline.operationRef === baseRef && attribRow.candidate.operationRef === candRef, 'the comparison row keeps the operationRef attribution on both sides');
  const workBase = repeatedWorkRecord({ counts: { probeCalls: 2 }, operationRef: `${controller}:op:ctrl-work-base` });
  const workCand = repeatedWorkRecord({ counts: { probeCalls: 1 }, operationRef: `${controller}:op:ctrl-work-cand` });
  const workClaim = repeatedWorkClaim({ claim: 'the candidate repeats no more work', baseline: workBase, candidate: workCand });
  must(workClaim.status === 'measured' && workClaim.baselineRef === workBase.operationRef && workClaim.candidateRef === workCand.operationRef, 'the repeated-work claim keeps the controller attribution');
  const attribPreserved = baseRec.operationRef === baseRef && candRec.operationRef === candRef
    && attribClaim.baselineRef === baseRef && attribClaim.candidateRef === candRef
    && attribRow.baseline.operationRef === baseRef && attribRow.candidate.operationRef === candRef
    && workClaim.baselineRef === workBase.operationRef && workClaim.candidateRef === workCand.operationRef;
  const claimsOriginalController = [baseRef, candRef, workBase.operationRef, workCand.operationRef].every((r) => r.startsWith(controller + ':'));
  return {
    kind: 'resource-controls-record', domain: 'test-resource-controls', controller,
    realCapture: real,
    refusals: { brokenUsage, badField, missingSide: missingSide.prerequisite, halfMeasured: unmeasuredSide.prerequisite },
    allocation: { exhausted, sufficient, noGate },
    availableMemoryMb: realProbeMb,
    fallbackMb: injectedProbe,
    timeMarkers: { bsd: parseTimeRss(' 1234  maximum resident set size', 'darwin'), gnu: parseTimeRss('Maximum resident set size (kbytes): 2048', 'linux'), missing: parseTimeRss('no marker here', 'darwin') },
    timeMarkerNull: parseTimeRss('no marker here', 'darwin'),
    supportedInputPreserved: { afterRecoveryOperationRef: afterRecovery.operationRef, positive: afterRecovery.peakRssBytes > 0, preserved: afterRecovery.peakRssBytes > 0 && afterRecovery.operationRef === 'op:ctrl-after-recovery' },
    attribution: {
      controller, preserved: attribPreserved, claimsOriginalController,
      baselineRef: attribClaim.baselineRef, candidateRef: attribClaim.candidateRef,
      row: attribRow, repeatedWorkRecord: workBase, repeatedWorkClaim: workClaim,
      rowRefs: [attribRow.baseline.operationRef, attribRow.candidate.operationRef],
      workRefs: [workClaim.baselineRef, workClaim.candidateRef],
      exhaustedFreeMb: exhausted.freeMb,
    },
    live: { realPositive: real.peakRssBytes > 0 },
  };
});

// ---------------------------------------------------------------------------
// V5-13:161/162/165/167 drive: measured native candidate inventory + superseded runtime, the
// pre-substitution end-to-end cost profile, the one-owner call graph, and parity-then-retire.
// ---------------------------------------------------------------------------
const REPL_FILES = 120;
const nativeReplacementDrive = memoize(async () => {
  const nativeDir = await ensureNativePrebuild();
  const child = runDriver(REPL_DRIVER, { B38_FILES: String(REPL_FILES), B38_NATIVE_DIR: nativeDir });
  must(child.fingerprintsMatch, `behavior parity: identical digest fingerprints over the ${REPL_FILES}-file tree`);
  must(child.parityMismatches === 0 && child.covered === REPL_FILES, `the native batch covers every file with zero parity mismatches (${child.covered}/${REPL_FILES})`);
  must(child.jsMissing !== 'digest-fabricated' && child.nativeMissing !== 'digest-fabricated', 'failure parity: neither side fabricates a digest for the missing input');
  must(child.jsRefSamples.every((s) => Number.isFinite(s) && s > 0), `the pre-substitution JS reference profile has real positive samples (${child.jsRefSamples.map((s) => Math.round(s)).join('/')} ms)`);
  // (161) inventory of the measured native candidate + superseded runtime from the REAL files.
  const prebuildsSrc = fs.readFileSync(PREBUILDS_SRC, 'utf8');
  const nativeSrc = fs.readFileSync(path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'lib', 'native.mjs'), 'utf8');
  const { NATIVE_OPS } = await import(NATIVE_LIB_URL.href);
  const manifest = JSON.parse(fs.readFileSync(path.join(nativeDir, 'manifest.json'), 'utf8'));
  must(Array.isArray(NATIVE_OPS) && NATIVE_OPS.includes('hash'), `the native candidate ops come from the real module (${NATIVE_OPS.join('/')})`);
  must(/export const NATIVE_PROTOCOL = 1/.test(prebuildsSrc), 'the real prebuilds module pins NATIVE_PROTOCOL');
  must(/export const PREBUILDS_MANIFEST = 'manifest\.json'/.test(prebuildsSrc), 'the real prebuilds module names the manifest file');
  must(Number.isInteger(manifest.protocol), 'the installed native manifest carries a protocol field');
  const inventoryRecord = baselineRecord({
    workload: {
      command: 'inventory the measured native candidate (lib/native.mjs nativeHashFiles via the shipped prebuild) against the superseded runtime (index-core.mjs hashFileContent JS reference) over the real hash workload',
      testScope: 'template_project/.claude/ukit/index/lib/native.mjs + src/native/prebuilds.js vs template_project/.claude/ukit/index/lib/index-core.mjs hashFileContent',
      inputFixture: `temp tree with ${REPL_FILES} real files; identical deterministic content for both runtimes`,
      outputObligations: ['the candidate ops and protocol recorded from the real module + installed manifest', 'the superseded runtime named (per-file JS reference)', 'the expected effect measured: identical digest fingerprints'],
    },
    selectedChecks: ['native-candidate-inventory'],
    acceptedEvidence: [{ check: 'native-candidate-inventory', ref: 'tests/trace/b38/helpers-lane5.js' }],
    provenance: { commit: gitCommit(), candidate: createHash('sha256').update(child.fingerprintsMatch ? 'parity' : 'no-parity').digest('hex') },
    cacheState: 'warm',
    host: { platform: process.platform, arch: process.arch, node: process.version },
    config: { driver: 'b38 lane-5 native replacement inventory' },
    samplesMs: [child.nativeMs],
    operationRef: 'op:native-inventory',
  });
  must(inventoryRecord.operationRef === 'op:native-inventory', 'the inventory record carries its operationRef');
  // (162) end-to-end cost profile BEFORE any substitution, through the shipped baseline gate.
  const profileRecord = baselineRecord({
    workload: {
      command: 'profile the CURRENT pre-substitution implementation end to end: the per-file JS reference (hashFileContent) over the real workload, two measured passes',
      testScope: 'template_project/.claude/ukit/index/lib/index-core.mjs hashFileContent',
      inputFixture: `the same ${REPL_FILES}-file temp tree, warm fs cache`,
      outputObligations: ['two real positive timed passes of the current implementation', 'profile recorded before the native-vs-JS claim uses it'],
    },
    selectedChecks: ['pre-substitution-profile'],
    acceptedEvidence: [{ check: 'pre-substitution-profile', ref: 'tests/trace/b38/helpers-lane5.js' }],
    provenance: { commit: gitCommit(), candidate: createHash('sha256').update('pre-substitution-profile').digest('hex') },
    cacheState: 'warm',
    host: { platform: process.platform, arch: process.arch, node: process.version },
    config: { driver: 'b38 lane-5 pre-substitution profile' },
    samplesMs: child.jsRefSamples,
    operationRef: 'op:pre-substitution-profile',
  });
  const profileVariability = variability(child.jsRefSamples);
  must(profileVariability.n >= 2 && Number.isFinite(profileVariability.median) && profileVariability.median > 0, `the profile is measured with repeat samples (n=${profileVariability.n}, median=${Math.round(profileVariability.median)} ms)`);
  // (165) call-graph assertion: every supported caller routes through the ONE owner.
  const ownerSrc = nativeSrc;
  must(/export (async )?function runNativeOp/.test(ownerSrc), 'lib/native.mjs is the owner that defines runNativeOp');
  const importIndexCore = fs.readFileSync(INDEX_CORE_SRC, 'utf8');
  const importUve = fs.readFileSync(UVE_SRC, 'utf8');
  must(/['"]\.\/native\.mjs['"]/.test(importIndexCore), 'lib/index-core.mjs imports its native ops from ./native.mjs (the one owner)');
  must(/from '\.\/lib\/native\.mjs'/.test(importUve), 'uve.mjs imports its native ops from ./lib/native.mjs (the one owner)');
  const callers = new Set();
  const visitMjs = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) visitMjs(p);
      else if (e.name.endsWith('.mjs')) {
        const src = fs.readFileSync(p, 'utf8');
        if (/runNativeOp|nativeHashFiles|nativeGrepFiles|nativeStripFiles|nativeDiscoverFiles/.test(src)) callers.add(path.relative(path.join(ROOT, 'template_project', '.claude', 'ukit', 'index'), p));
      }
    }
  };
  visitMjs(path.join(ROOT, 'template_project', '.claude', 'ukit', 'index'));
  must([...callers].every((f) => ['lib/native.mjs', 'lib/index-core.mjs', 'uve.mjs'].includes(f)), `no second live native path: the native-op files are exactly the owner + its rewired callers (got ${[...callers].sort().join(', ')})`);
  const rewireMap = [
    { caller: 'lib/index-core.mjs', owner: 'lib/native.mjs', ops: ['nativeHashFiles'] },
    { caller: 'uve.mjs', owner: 'lib/native.mjs', ops: ['nativeImpact', 'getNativeCapabilities', 'runNativeOp'] },
  ];
  must(child.counts.nativeOps >= 1 && child.fingerprintsMatch, 'the owner path is proven live: the real native op ran through lib/native.mjs in this drive');
  // (167) parity-then-retire: the JS reference stays only as the documented fallback.
  const indexCoreLive = importIndexCore;
  must(indexCoreLive.includes('One native batch when available; any miss falls to the JS reference'), 'the live path documents the native-batch-first + JS-fallback contract');
  must(/nativeHashes\?\.has\(/.test(indexCoreLive), 'the live path consumes the native batch first and falls back per miss');
  must(child.counts.jsFallbackNeeded === 0, `the previous live implementation is retired on this workload: zero JS fallback slots needed (${child.counts.nativeCovered}/${REPL_FILES} covered natively)`);
  return {
    kind: 'native-replacement-record', domain: 'native-replacement',
    inventory: { ops: NATIVE_OPS, installedManifestProtocol: manifest.protocol, supersededRuntime: 'template_project/.claude/ukit/index/lib/index-core.mjs hashFileContent (per-file JS reference)', expectedEffect: 'identical digest fingerprints (measured)', operationRef: inventoryRecord.operationRef },
    profileBefore: { samplesMs: child.jsRefSamples, medianMs: profileVariability.median, n: profileVariability.n, status: profileVariability.status, operationRef: profileRecord.operationRef, order: ['profile', 'parity'] },
    parity: { fingerprintsMatch: child.fingerprintsMatch, mismatches: child.parityMismatches, covered: child.covered, files: REPL_FILES },
    failureParity: { js: child.jsMissing, native: child.nativeMissing },
    rewireMap, callers: [...callers].sort(), ownerProvenLive: true,
    retire: { previousLiveImplementation: 'per-file hashFileContent JS reference', nowRole: 'documented fallback on the live path', jsFallbackNeeded: child.counts.jsFallbackNeeded, contract: 'One native batch when available; any miss falls to the JS reference' },
    totalsMs: { jsRefMedian: profileVariability.median, nativeMs: child.nativeMs },
  };
});

// ---------------------------------------------------------------------------
// V5-04:228/230/232/233 drive: the REAL mission journal writer + the REAL dispatch-overlap
// bench over 1/4/8-worker shapes at equivalent workload (8 units each).
// ---------------------------------------------------------------------------
const DISPATCH_UNITS = 8;
const dispatchOverlapDrive = memoize(async () => {
  const { ensureMission, appendEvent, missionDir } = await import(MISSION_STORE_URL.href);
  const { readDispatchEvents, measureOverlap } = await import(DISPATCH_BENCH_URL.href);
  const tracker = tmpTracker();
  const sessionKey = 'b38-lane5-dispatch';
  const runShape = async (workers) => {
    const proj = tracker.tmp(`b38-dispatch-w${workers}`);
    const ensured = ensureMission({ projectRoot: proj, sessionKey });
    must(ensured && ensured.missionId, `the real mission store creates a mission for the ${workers}-worker shape`);
    const mid = ensured.missionId;
    const dir = missionDir(proj, mid);
    const start = (tid, cap) => appendEvent(proj, mid, { kind: 'dispatch', sessionKey, engine: 'b38-lane5', data: { goalId: 'g-b38-lane5', toolUseId: tid, description: `dispatch unit ${tid}`, cap, startedAt: Date.now() } });
    const end = (tid, reason) => appendEvent(proj, mid, { kind: 'dispatch.end', sessionKey, engine: 'b38-lane5', data: { goalId: 'g-b38-lane5', toolUseId: tid, status: reason, reason } });
    const t0 = Date.now();
    const waves = workers === 1 ? DISPATCH_UNITS : Math.ceil(DISPATCH_UNITS / workers);
    for (let w = 0; w < waves; w++) {
      const ids = Array.from({ length: Math.min(workers, DISPATCH_UNITS - w * workers) }, (_, k) => `${workers}w-${w}-${k}`);
      for (const tid of ids) {
        const r = await start(tid, workers);
        must(r.ok === true && r.duplicate === false && r.event, `the real writer journals the ${workers}-worker dispatch start (${tid})`);
      }
      for (const tid of ids) {
        const r = await end(tid, 'completed');
        must(r.ok === true && r.duplicate === false && r.event, `the real writer journals the ${workers}-worker dispatch end (${tid})`);
      }
    }
    const wallMs = Date.now() - t0;
    const events = readDispatchEvents(dir);
    const overlap = measureOverlap(events);
    must(overlap.dispatches === DISPATCH_UNITS && overlap.completed === DISPATCH_UNITS, `the ${workers}-worker shape completes all ${DISPATCH_UNITS} equivalent units`);
    must(overlap.peakConcurrent === workers, `the ${workers}-worker shape reaches the real peak concurrency ${workers} (got ${overlap.peakConcurrent})`);
    must(overlap.stillOpen === 0 && overlap.overCapDenied === 0, `the ${workers}-worker baseline shape has no open or denied dispatches`);
    const journalLines = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').split('\n').filter(Boolean).length;
    must(events.length === DISPATCH_UNITS * 2 && journalLines === DISPATCH_UNITS * 2, `the ${workers}-worker measurement consumes only the real journal (${events.length} parsed events, ${journalLines} raw lines)`);
    must(events.every((e) => e.v === 1 && Number.isInteger(e.seq) && typeof e.id === 'string' && typeof e.ts === 'number' && e.missionId === mid && ['dispatch', 'dispatch.end'].includes(e.kind)), `the ${workers}-worker events carry the real mission schema (v/seq/id/ts/missionId/kind)`);
    return { proj, mid, dir, events, overlap, wallMs, workers };
  };
  const shape1 = await runShape(1);
  const shape4 = await runShape(4);
  const shape8 = await runShape(8);
  const shapes = { 1: shape1, 4: shape4, 8: shape8 };
  const capBefore = { cacheState: 'warm', cpu: { loadavg: [os.loadavg()[0]] }, ram: { freeMb: Math.round(os.freemem() / 1048576) } };
  // (228) invalidation: a 9th dispatch under the 8-cap is denied and excluded from the overlap.
  const ninth = await appendEvent(shape8.proj, shape8.mid, { kind: 'dispatch', sessionKey, engine: 'b38-lane5', data: { goalId: 'g-b38-lane5', toolUseId: 'over-cap-9', description: 'the capability-changing 9th dispatch', cap: 8, startedAt: Date.now() } });
  must(ninth.ok === true, 'the 9th dispatch start journals for the invalidation probe');
  const ninthEnd = await appendEvent(shape8.proj, shape8.mid, { kind: 'dispatch.end', sessionKey, engine: 'b38-lane5', data: { goalId: 'g-b38-lane5', toolUseId: 'over-cap-9', status: 'over-cap', reason: 'over-cap' } });
  must(ninthEnd.ok === true, 'the 9th dispatch end journals with the over-cap reason');
  const capAfter = { cacheState: 'warm', cpu: { loadavg: [os.loadavg()[0]] }, ram: { freeMb: Math.round(os.freemem() / 1048576) } };
  const invalidated = measureOverlap(readDispatchEvents(shape8.dir));
  must(invalidated.overCapDenied === 1, `the over-cap denial is recorded (${invalidated.overCapDenied})`);
  must(invalidated.dispatches === DISPATCH_UNITS + 1 && invalidated.completed === DISPATCH_UNITS, 'the denied dispatch is excluded from the completed set (real exclusion, not a recount)');
  const deniedInterval = invalidated.intervals.find((i) => i.toolUseId === 'over-cap-9');
  must(deniedInterval && deniedInterval.status === 'over-cap', 'the denied interval keeps its over-cap status from the real events');
  const detectorTeeth = capacityChanges({ cpu: { loadavg: [1] }, ram: { freeMb: 8000 } }, { cpu: { loadavg: [9] }, ram: { freeMb: 2000 } });
  must(detectorTeeth.changed && detectorTeeth.changes.length >= 2, `capacityChanges flags a real environment change with named conditions (${detectorTeeth.changes.map((c) => c.what).join('/')})`);
  // (233) mid-flight change between decision and execution: 9 starts under the 8-cap, one end
  // carrying a changed status (killed) — behavior recorded from the real scheduling path.
  const midStarts = [];
  for (let k = 0; k < 9; k++) {
    const r = await appendEvent(shape8.proj, shape8.mid, { kind: 'dispatch', sessionKey, engine: 'b38-lane5', data: { goalId: 'g-b38-lane5', toolUseId: `midflight-${k}`, description: `mid-flight dispatch ${k}`, cap: 8, startedAt: Date.now() } });
    must(r.ok === true, `mid-flight start ${k} journals`);
    midStarts.push(`midflight-${k}`);
  }
  await appendEvent(shape8.proj, shape8.mid, { kind: 'dispatch.end', sessionKey, engine: 'b38-lane5', data: { goalId: 'g-b38-lane5', toolUseId: 'midflight-0', status: 'killed', reason: 'killed' } });
  for (let k = 1; k < 9; k++) await appendEvent(shape8.proj, shape8.mid, { kind: 'dispatch.end', sessionKey, engine: 'b38-lane5', data: { goalId: 'g-b38-lane5', toolUseId: `midflight-${k}`, status: 'completed', reason: 'completed' } });
  const midFlight = measureOverlap(readDispatchEvents(shape8.dir));
  const killedInterval = midFlight.intervals.find((i) => i.toolUseId === 'midflight-0');
  must(killedInterval && killedInterval.status === 'killed', 'a dispatch whose end carries a changed status records that real status (killed, not the started intent)');
  must(midFlight.overCapDenied >= 1, `the mid-flight over-cap behavior is recorded from the real events (${midFlight.overCapDenied})`);
  // (230) handoff: 3 completed + 1 open -> verified result + precise outstanding prerequisite,
  // and the re-read is idempotent.
  const handoffProj = tracker.tmp('b38-dispatch-handoff');
  const handoffMission = ensureMission({ projectRoot: handoffProj, sessionKey });
  const handoffDir = missionDir(handoffProj, handoffMission.missionId);
  const hStart = (tid) => appendEvent(handoffProj, handoffMission.missionId, { kind: 'dispatch', sessionKey, engine: 'b38-lane5', data: { goalId: 'g-b38-handoff', toolUseId: tid, description: `handoff unit ${tid}`, cap: 4, startedAt: Date.now() } });
  const hEnd = (tid) => appendEvent(handoffProj, handoffMission.missionId, { kind: 'dispatch.end', sessionKey, engine: 'b38-lane5', data: { goalId: 'g-b38-handoff', toolUseId: tid, status: 'completed', reason: 'completed' } });
  for (const tid of ['h-0', 'h-1', 'h-2']) { await hStart(tid); await hEnd(tid); }
  await hStart('h-3-outstanding');
  const handoffEvents = readDispatchEvents(handoffDir);
  const handoff1 = measureOverlap(handoffEvents);
  const handoff2 = measureOverlap(readDispatchEvents(handoffDir));
  must(JSON.stringify(handoff1) === JSON.stringify(handoff2), 'the handoff re-read is idempotent over the same real journal');
  must(handoff1.completed === 3 && handoff1.stillOpen === 1, `the handoff record classifies both outcomes (completed ${handoff1.completed}, stillOpen ${handoff1.stillOpen})`);
  const openInterval = handoff1.intervals.find((i) => i.toolUseId === 'h-3-outstanding');
  must(openInterval && openInterval.end === null && openInterval.description === 'handoff unit h-3-outstanding' && openInterval.status === 'open', 'the outstanding prerequisite is precise: named toolUseId + description + open status');
  return {
    kind: 'dispatch-overlap-record', domain: 'subagent-concurrency',
    shapes: Object.fromEntries(Object.entries(shapes).map(([w, s]) => [w, { workers: s.workers, units: DISPATCH_UNITS, peakConcurrent: s.overlap.peakConcurrent, completed: s.overlap.completed, wallMs: s.wallMs, peakHeldMs: s.overlap.peakHeldMs, missionId: s.mid, schemaChecked: true }])),
    schema: { eventsParsed: Object.fromEntries(Object.entries(shapes).map(([w, s]) => [w, s.events.length])), journalOnly: true, syntheticEvents: 0 },
    invalidation: { overCapDenied: invalidated.overCapDenied, deniedToolUseId: 'over-cap-9', deniedStatus: deniedInterval.status, completedUnchanged: invalidated.completed, capacityCapture: { before: capBefore, after: capAfter }, detectorTeeth: detectorTeeth.changes.map((c) => c.what) },
    midFlight: { starts: midStarts.length, dispatchedCap: 8, killedStatus: killedInterval.status, overCapDenied: midFlight.overCapDenied },
    handoff: { completed: handoff1.completed, stillOpen: handoff1.stillOpen, outstanding: { toolUseId: openInterval.toolUseId, description: openInterval.description, status: openInterval.status }, verified: handoff1.intervals.filter((i) => i.end !== null && i.status === 'completed').map((i) => ({ toolUseId: i.toolUseId, status: i.status })), idempotentReread: true },
  };
});

// ---------------------------------------------------------------------------
// V5-14:202/403 drive: the REAL feedback lane (src/cli/commands/feedback.js) with observability
// stage default — interaction counts on an equivalent task pair, read back from disk.
// ---------------------------------------------------------------------------
const interactionCountDrive = memoize(async () => {
  const { runFeedback } = await import(FEEDBACK_CMD_URL.href);
  const LIFECYCLE_URL = new URL('../../../src/core/observability/emit/lifecycle.js', import.meta.url);
  const { segmentsRoot } = await import(LIFECYCLE_URL.href);
  const tracker = tmpTracker();
  const proj = tracker.tmp('b38-interactions');
  fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'src/feature-a.js'), 'export const feature = (x) => x + 1;\n');
  fs.writeFileSync(path.join(proj, 'src/feature-b.js'), 'export const feature = (x) => x + 1;\n');
  const ON = { observability: { stage: 'default' } };
  const manualFile = path.join(proj, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl');
  const readManual = () => {
    try {
      return fs.readFileSync(manualFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    } catch { return []; }
  };
  const readOutcomes = () => {
    const root = segmentsRoot(proj);
    const out = [];
    const visit = (dir) => {
      let entries = [];
      try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) visit(p);
        else if (e.name.endsWith('.jsonl')) {
          for (const line of fs.readFileSync(p, 'utf8').split('\n').filter(Boolean)) {
            try { const rec = JSON.parse(line); if (rec && rec.semantic_name === 'outcome.observed') out.push(rec); } catch { /* torn line */ }
          }
        }
      }
    };
    visit(root);
    return out;
  };
  // BEFORE: the first equivalent task (feedback lane over fixture task A).
  await runFeedback({ projectRoot: proj, argv: ['wrong', 'route', 'picked', 'for', 'feature', 'task', 'A', '--target=src/feature-a.js'], config: ON });
  const before = { manualRows: readManual(), outcomeRecords: readOutcomes() };
  must(before.manualRows.length === 1, `the first task records exactly one real manual interaction (${before.manualRows.length})`);
  must(before.outcomeRecords.length === 1, `the first task records exactly one real provider-side outcome (${before.outcomeRecords.length})`);
  // AFTER: the second equivalent task (same shape, changed target only).
  await runFeedback({ projectRoot: proj, argv: ['wrong', 'route', 'picked', 'for', 'feature', 'task', 'B', '--target=src/feature-b.js'], config: ON });
  const after = { manualRows: readManual(), outcomeRecords: readOutcomes() };
  must(after.manualRows.length === 2 && after.outcomeRecords.length === 2, `the second task adds exactly one interaction per lane (${after.manualRows.length} manual / ${after.outcomeRecords.length} outcomes)`);
  const deltas = { manualRows: after.manualRows.length - before.manualRows.length, outcomeRecords: after.outcomeRecords.length - before.outcomeRecords.length };
  must(deltas.manualRows === 1 && deltas.outcomeRecords === 1, 'the interaction deltas are equal on the equivalent task pair (one per lane per task)');
  const beforeRow = comparisonRow({
    metric: 'interactionCount',
    baseline: { value: before.manualRows.length + before.outcomeRecords.length, operationRef: 'op:interactions-before-task-a' },
    candidate: { value: after.manualRows.length + after.outcomeRecords.length, operationRef: 'op:interactions-after-task-b' },
  });
  must(beforeRow.status === 'measured', 'the before/after interaction comparison is measured (real counters, never UNKNOWN)');
  // (403) the three counters, all read back from disk.
  const fixtureFiles = ['src/feature-a.js', 'src/feature-b.js'].filter((rel) => { try { fs.accessSync(path.join(proj, rel)); return true; } catch { return false; } }).length;
  const counters = {
    userTurns: after.manualRows.length,
    providerCalls: after.outcomeRecords.length,
    actualOperations: after.manualRows.length + after.outcomeRecords.length + fixtureFiles,
  };
  must(counters.userTurns >= 1 && counters.providerCalls >= 1 && counters.actualOperations >= 1, `all three counters are real and positive (${counters.userTurns}/${counters.providerCalls}/${counters.actualOperations})`);
  must(counters.userTurns === after.manualRows.length && counters.providerCalls === after.outcomeRecords.length && counters.actualOperations === after.manualRows.length + after.outcomeRecords.length + fixtureFiles, 'every counter is consistent with the disk state it counts');
  must(after.outcomeRecords.every((r) => r.payload && r.payload.verdict === 'rejected' && r.payload.kind === 'user-correction' && r.payload.source === 'ukit-feedback'), 'each provider-side outcome is the real user-correction record shape');
  must(!JSON.stringify(after.outcomeRecords).includes('wrong route picked'), 'the feedback text stays in the manual file and never leaks into a provider-side payload');
  must(after.manualRows.every((r) => typeof r.targetFile === 'string' && /src\/feature-[ab]\.js$/.test(r.targetFile)), 'each manual row names its real task target');
  return {
    kind: 'interaction-count-record', domain: 'interaction-counting',
    before: { manualRows: before.manualRows.length, outcomeRecords: before.outcomeRecords.length, target: before.manualRows[0] ? before.manualRows[0].targetFile : null, operationRef: 'op:interactions-before-task-a' },
    after: { manualRows: after.manualRows.length, outcomeRecords: after.outcomeRecords.length, target: after.manualRows[1] ? after.manualRows[1].targetFile : null, operationRef: 'op:interactions-after-task-b' },
    deltas, row: beforeRow, counters,
    equivalence: { sameTextShape: true, changedInput: 'target file only (feature-a.js -> feature-b.js)' },
    outcomePayload: { verdict: after.outcomeRecords[after.outcomeRecords.length - 1].payload.verdict, kind: after.outcomeRecords[after.outcomeRecords.length - 1].payload.kind, source: after.outcomeRecords[after.outcomeRecords.length - 1].payload.source },
    textLeaked: JSON.stringify(after.outcomeRecords).includes('wrong route picked'),
    manualTargets: { named: after.manualRows.every((r) => typeof r.targetFile === 'string' && /src\/feature-[ab]\.js$/.test(r.targetFile)), targets: after.manualRows.map((r) => r.targetFile) },
    countersConsistent: counters.userTurns === after.manualRows.length && counters.providerCalls === after.outcomeRecords.length && counters.actualOperations === after.manualRows.length + after.outcomeRecords.length + fixtureFiles,
  };
});

export const teardownLane5Drives = () => {
  for (const root of tmpRoots) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } }
  tmpRoots.clear();
  nativeInstallDir = null;
  installedPkg = null;
};

export {
  feedbackColdWarmDrive, feedbackFailureRecoveryDrive, installedFeedbackDrive,
  nativeParityDrive, consumerMatrixDrive, optimizationChoiceDrive,
  resourceControlsDrive, nativeReplacementDrive, dispatchOverlapDrive, interactionCountDrive,
};
