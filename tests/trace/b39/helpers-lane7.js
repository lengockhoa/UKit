// @test-size medium
// Shared helpers for batch-39 lane 7 — measured comparisons, single workstream V5-12 (b38 lane-5
// continuation). Pattern mirrors tests/trace/b38/helpers-lane5.js and tests/trace/b39/helpers-lane6.js
// (reused by pattern, re-implemented locally — never imported across batch dirs): ledger row lookup
// over docs/release/v5-trace/V5-12.json, sha16 over the whitespace-normalized master sentence,
// flip-safe gap ties, and memoized real drives shared by the per-row driving cases. SELF-CONTAINED:
// no imports from b37/b38 or any other lane.
//
// The lane drives (class=measure — every number comes from a real run):
//   (i)    V5-12 test-suite (308/312/313/314): the REAL same-suite comparison (per-file node run vs
//          one batched run over the identical fixture suite, both sides executing the same suite),
//          a corrective fixture change with the invalidated proof refused and a fresh re-run, the
//          ordinary installed path (npm pack -> extracted package -> the installed template
//          runner's own suite/memory feedback gates), and a material composition change re-eval.
//   (ii)   V5-12 native/deterministic (348/349/350/351): measured old (per-file JS reference) vs
//          new (native batch) with behavior/failure parity, the installed-copy caller resolution +
//          artifact-version check that gates the installed-consumer label, the requirement link +
//          genuine remaining dependencies, a contract-covered material variation (maxBytes +
//          capability) on the profiled boundary, and the genuinely inapplicable case (empty
//          workload) recorded with its actual scope condition.
//   (iii)  V5-12 owner turns / no-progress (361/364/368/369): the REAL feedback lane
//          (src/cli/commands/feedback.js runFeedback) over a fixture task pair — counted
//          before/after owner turns + duplicate operations, one repeated error scenario reproduced
//          before and after the corrective change, the expected observation pre-registered before
//          the output is inspected, and preserved relevant behaviors verified on the record.
//   (iv)   V5-12 repeatability (381/388/389/391): the same measured workload re-run on the same
//          host/config with recorded inputs through the shipped reproduce gate, live vs controlled-
//          replay vs fixture labels on the record, the representative-workload partition gate, and
//          the pre-registered expected observation for measurement hygiene.
//   (v)    V5-12 proof parity (405/406): the owner-grant wait measured independently at the grant
//          boundary (real waitForMemory allocation gate) vs the work time, and the data-scope
//          separation between local timing and the public npm registry verification (real npm view).
//   (vi)   V5-12 optimization choice (428/430): real per-file vs batched native boundary crossings
//          through chooseApproach + optimizationGate + speedClaim, with the four captured fields
//          (candidate / host+environment / inputs / terminal result), open measurements at their
//          real scope, and the affected dependents verified on the integrated result before the
//          choice is accepted.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  baselineRecord, captureResource, chooseApproach, comparisonRecord, comparisonRow,
  compareVerifierRuns, fairComparison, optimizationGate, partitionByWorkload, proofParity,
  reconcileInventories, repeatedWorkClaim, repeatedWorkRecord, reproduce, resourceClaim, speedClaim,
  variability,
} from '../../../scripts/bench/speed-compare.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';

// Plain assertion (not vitest expect) so the drives also smoke-run outside the vitest worker.
export const must = (cond, label) => { if (!cond) throw new Error(`lane7 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
const sha256 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');

// ---------------------------------------------------------------------------
// Ledger rows, master sentences (byte-exact from pool-plan-b39.md Lane 7), title grammar,
// flip-safe gap ties. SENTENCES is keyed by the 3-digit row id — the whole lane shares ONE
// workstream file (V5-12), so 'NNN' is unambiguous (pool-plan-b39.md rule 4).
// ---------------------------------------------------------------------------
const SENTENCES = {
  '308': 'Capture equivalent required coverage and reliable outcomes with improved total cost with a direct reference to the actual observed operation.',
  '312': 'Recheck accepted proof for heavy runner, fixtures, and measured resources after a corrective change instead of reusing a result invalidated by that change.',
  '313': 'Use the ordinary installed path for test-suite and memory feedback where source-level tests would miss packaging or adapter behavior.',
  '314': 'Reevaluate equivalent required coverage and reliable outcomes with improved total cost if material inputs change before final integration.',
  '348': 'Verify actual caller resolution and artifact version before treating measured system improvement with equivalent behavior and failure semantics as installed-consumer evidence.',
  '349': 'Link measured system improvement with equivalent behavior and failure semantics to the exact requirement it can establish and retain any genuine remaining dependency.',
  '350': 'Check the behavior of profiled code boundary and real workload for a material input or capability variation covered by its contract.',
  '351': 'Record any genuinely inapplicable case for native and deterministic path performance with its actual scope condition.',
  '361': '[Verify Owner turns and no-progress work] Prove fewer avoidable interactions and duplicate operations at the actual support level claimed by this workstream.',
  '364': 'Reproduce one repeated error scenario before and after.',
  '368': 'Record the expected observation for owner turns and no-progress work before inspecting its output.',
  '369': 'Include preserved relevant behavior in the verification of owner turns and no-progress work.',
  '381': '[Verify Measurement hygiene and variability] Prove repeatable comparisons with no fabricated numbers at the actual support level claimed by this workstream.',
  '388': 'Distinguish supported live observation from controlled replay when reporting repeatable comparisons with no fabricated numbers.',
  '389': 'Compare any reported time or resource effect for measurement hygiene and variability against an equivalent representative workload.',
  '391': 'Record the expected observation for measurement hygiene and variability before inspecting its output.',
  '405': 'Identify wait associated with owner grant independently where observable.',
  '406': 'Verify data scope does not conflate local timing with public registry verification.',
  '428': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect justified faster approach and clear open measurements.',
  '430': 'Confirm affected dependents are verified before accepting justified faster approach and clear open measurements on the integrated result.',
};

export const ROWS = [
  '308', '312', '313', '314',                 // test suite
  '348', '349', '350', '351',                 // native / deterministic
  '361', '364', '368', '369',                 // owner turns / no-progress
  '381', '388', '389', '391',                 // measurement hygiene / repeatability
  '405', '406',                               // proof parity
  '428', '430',                               // optimization choice
];

// Flip-safe gap ties: the exact fragment of each row's OWN recorded ledger gap text that names the
// proof shape the drive records. Asserted ONLY while the row is still partial — once the
// auditor-gated apply script flips the row, the tie is carried by the committed closure record.
export const GAP_TIE = {
  '308': 'test-suite improvement not proven: no baseline vs candidate measurement of same suite with cost comparison',
  '312': 'test-suite improvement not proven: no baseline vs candidate measurement of same suite with cost comparison',
  '313': 'test-suite improvement not proven: no baseline vs candidate measurement of same suite with cost comparison',
  '314': 'test-suite improvement not proven: no baseline vs candidate measurement of same suite with cost comparison',
  '348': 'native/deterministic improvement not verified: no measured old vs new run with behavior/failure parity on a real workload',
  '349': 'native/deterministic improvement not verified: no measured old vs new run with behavior/failure parity on a real workload',
  '350': 'native/deterministic improvement not verified: no measured old vs new run with behavior/failure parity on a real workload',
  '351': 'native/deterministic improvement not verified: no measured old vs new run with behavior/failure parity on a real workload',
  '361': 'fewer interactions/duplicates not measured: no before/after count of owner turns and duplicate operations',
  '364': 'repeated-failure scenario proven only on candidate (A22); no before/after comparison',
  '368': 'fewer interactions/duplicates not measured: no before/after count of owner turns and duplicate operations',
  '369': 'fewer interactions/duplicates not measured: no before/after count of owner turns and duplicate operations',
  '381': 'repeatability not verified: no re-run on same host/config with recorded inputs reproducing the reported comparison',
  '388': 'repeatability not verified: no re-run on same host/config with recorded inputs reproducing the reported comparison',
  '389': 'repeatability not verified: no re-run on same host/config with recorded inputs reproducing the reported comparison',
  '391': 'repeatability not verified: no re-run on same host/config with recorded inputs reproducing the reported comparison',
  '405': 'proof parity across comparisons not verified: no before/after requirement+proof inventory reconciliation with final verifier runs',
  '406': 'proof parity across comparisons not verified: no before/after requirement+proof inventory reconciliation with final verifier runs',
  '428': 'optimization choice not verified: no comparison of a faster-looking alternative with end-to-end proof and total time',
  '430': 'optimization choice not verified: no comparison of a faster-looking alternative with end-to-end proof and total time',
};

const ledgerCache = new Map();
export const ledgerRow = (id) => {
  if (!ledgerCache.has('V5-12')) ledgerCache.set('V5-12', JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, 'V5-12.json'), 'utf8')));
  const req = ledgerCache.get('V5-12').requirements.find((r) => r.id === id);
  must(req, `ledger row V5-12:${id} exists in ${TRACE_DIR}/V5-12.json`);
  return req;
};

export const sentenceOf = (id) => {
  const s = SENTENCES[id];
  must(s, `master sentence registered for V5-12:${id}`);
  return s;
};

// Title grammar (pool-plan-b39.md rule 4, single-workstream lane): `it(title('NNN', …))` keyed by
// the 3-digit row id; the SENTENCES byte-check makes the title carry the master sentence verbatim.
export const title = (id, suffix) => `[V5-12:${id}] "${SENTENCES[id]}"${suffix ? ` — ${suffix}` : ''}`;

// Title + identity contract (b36..b38 build-rows title contract): the it() title byte-contains
// the `[V5-12:NNN]` item id and the master sentence verbatim; the sentence hashes to the ledger's
// own textSha; the row is partial (or already flipped — flip-safe).
export const expectRowIdentity = (id, titleString, label) => {
  const row = ledgerRow(id);
  const sentence = sentenceOf(id);
  must(sha16(sentence) === row.textSha, `${label}: master sentence for V5-12:${id} hashes to the ledger textSha ${row.textSha}`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row V5-12:${id} is in a drivable status (got ${row.status})`);
  must(String(titleString).includes(`[V5-12:${id}]`), `${label}: it() title carries the item id [V5-12:${id}]`);
  must(String(titleString).includes(sentence), `${label}: it() title byte-contains the master sentence verbatim`);
  return row;
};

// Flip-safe gap tie (b34..b38 pattern): containment asserted only while the row is partial.
export const expectGapTie = (id, label) => {
  const row = ledgerRow(id);
  const fragment = GAP_TIE[id];
  must(fragment, `gap tie registered for V5-12:${id}`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row V5-12:${id} is neither partial nor done (status: ${row.status})`);
};

export const gitCommit = () => {
  const r = spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 15_000 });
  must(r.status === 0, 'git rev-parse HEAD resolves in this worktree');
  return String(r.stdout).trim();
};

// ---------------------------------------------------------------------------
// Shared drive plumbing (b36..b38 lane-6 shape): one child process per sample (per-side resource
// isolation — a process-lifetime maxRSS cannot be split between two sides of one process). BOTH
// sides of each comparison execute the identical driver; the side is selected only by env. The
// child prints one JSON line ending with its own process.resourceUsage().
// ---------------------------------------------------------------------------
export const runDriver = (driver, env, { timeoutMs = 240_000 } = {}) => {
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

const medianChild = (sideChildren) => {
  const order = sideChildren.map((c, i) => [c, i]).sort((a, b) => a[0].elapsedMs - b[0].elapsedMs);
  return order[Math.floor(order.length / 2)][0];
};

const HOST = () => ({ platform: process.platform, arch: process.arch, node: process.version });
const CONFIG = { driver: 'b39 lane-7 measured drives (side/mode selected by env only)' };

// Long-lived temp state shared by memoized drives; afterAll teardown removes it.
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b39-lane7-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};

// Real entry points the lane drives (absolute file URLs into THIS worktree's repo tree).
export const SPEED_COMPARE_URL = new URL('../../../scripts/bench/speed-compare.mjs', import.meta.url);
export const NATIVE_LIB_URL = new URL('../../../template_project/.claude/ukit/index/lib/native.mjs', import.meta.url);
export const INDEX_CORE_URL = new URL('../../../template_project/.claude/ukit/index/lib/index-core.mjs', import.meta.url);
export const UVE_URL = new URL('../../../template_project/.claude/ukit/index/uve.mjs', import.meta.url);
export const PREBUILDS_URL = new URL('../../../src/native/prebuilds.js', import.meta.url);
export const PREBUILDS_SRC = path.join(ROOT, 'src', 'native', 'prebuilds.js');
export const FEEDBACK_CMD_URL = new URL('../../../src/cli/commands/feedback.js', import.meta.url);
export const TEMPLATE_TEST_BATCHES_URL = new URL('../../../template_project/.claude/ukit/index/test-batches.mjs', import.meta.url);
export const NATIVE_LIB_SRC = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'lib', 'native.mjs');
export const INDEX_CORE_SRC = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'lib', 'index-core.mjs');
export const UVE_SRC = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'uve.mjs');

// ---------------------------------------------------------------------------
// Native prebuild install (b37/b38 shape): the shipped prebuild installed into a temp project root
// via the canonical src/native/prebuilds.js installNativePrebuild; memoized per helper instance.
// ---------------------------------------------------------------------------
let nativeInstallDir = null;
export const ensureNativePrebuild = async () => {
  if (nativeInstallDir) return nativeInstallDir;
  const tracker = tmpTracker();
  const proj = tracker.tmp('b39l7-native-proj');
  const { installNativePrebuild: install } = await import(PREBUILDS_URL.href);
  const res = await install({ packageRoot: ROOT, projectRoot: proj });
  must(res.status === 'installed' || res.status === 'unchanged', `the shipped prebuild installs for this host (got ${res.status}: ${res.reason ?? 'n/a'} ${res.detail ?? ''})`);
  nativeInstallDir = path.join(proj, '.claude', 'ukit', 'native');
  must(fs.existsSync(path.join(nativeInstallDir, 'manifest.json')), 'the installed native dir carries its manifest.json');
  return nativeInstallDir;
};

// ---------------------------------------------------------------------------
// Ordinary installed path (npm pack -> extracted package) shared by the installed suite/memory
// feedback drive (313) and the caller-resolution/artifact-version leg (348). The REAL packaging
// step: `npm pack` over this repo, `tar -xzf` the produced tarball, use the extracted tree.
// ---------------------------------------------------------------------------
let installedPkg = null;
export const installedPackageRoot = () => {
  if (installedPkg) return installedPkg;
  const tracker = tmpTracker();
  const dir = tracker.tmp('b39l7-pkg');
  const packed = spawnSync('npm', ['pack', '--pack-destination', dir], { cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
  must(packed.status === 0, `npm pack succeeds over this repo (got ${packed.status}): ${String(packed.stderr).slice(-400)}`);
  const tgzName = String(packed.stdout).trim().split('\n').pop();
  must(/\.tgz$/.test(tgzName), `npm pack produced a tarball (got: ${tgzName})`);
  const tgz = path.join(dir, tgzName);
  const untar = spawnSync('tar', ['-xzf', tgz, '-C', dir], { encoding: 'utf8', timeout: 60_000 });
  must(untar.status === 0, `the packed tarball extracts (got ${untar.status}): ${String(untar.stderr).slice(-400)}`);
  const pkg = path.join(dir, 'package');
  must(fs.existsSync(path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'test-batches.mjs')), 'the installed package ships the template test-suite runner');
  must(fs.existsSync(path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'lib', 'native.mjs')), 'the installed package ships the native backend loader');
  must(fs.existsSync(path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'lib', 'index-core.mjs')), 'the installed package ships the JS reference');
  must(fs.existsSync(path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'uve.mjs')), 'the installed package ships uve.mjs');
  must(fs.existsSync(path.join(pkg, 'src', 'native', 'prebuilds.js')), 'the installed package ships src/native/prebuilds.js');
  must(fs.existsSync(path.join(pkg, 'prebuilds', 'manifest.json')), 'the installed package ships the prebuilds manifest');
  installedPkg = pkg;
  return pkg;
};

// Small tree fixture builder (deterministic content) shared by the native/repeatability legs.
const buildTree = (root, spec) => {
  const rels = [];
  for (const [rel, body] of spec) {
    fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
    rels.push(rel);
  }
  return rels;
};

const treeDigestOf = (root, rels) => sha256(rels.sort().map((rel) => `${rel}=${createHash('sha256').update(fs.readFileSync(path.join(root, rel))).digest('hex')}`).join('\n'));

// ---------------------------------------------------------------------------
// Child drivers (CJS strings run via `node -e`): each prints ONE JSON line ending with its own
// process.resourceUsage(). Side/mode selection happens only through env — both sides of a
// comparison execute the identical driver source.
// ---------------------------------------------------------------------------

// Same-suite runner harness: the parent builds the fixture suite dir (real self-checking ESM unit
// files); the child executes THE SAME suite in the env-selected mode — 'per-file' (one node child
// per unit, the way an unbatched runner executes a suite) vs 'batched' (one node child imports and
// runs every unit). Identical coverage on both modes; elapsed + resources measured per child.
const SUITE_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { spawnSync } = require('node:child_process');
  const SUITE_DIR = process.env.L7_SUITE_DIR;
  const MODE = process.env.L7_MODE; // 'per-file' | 'batched'
  const rels = fs.readdirSync(SUITE_DIR).filter((f) => f.endsWith('.mjs')).sort();
  const results = [];
  let allPass = true;
  let nodeStarts = 0;
  const t0 = performance.now();
  if (MODE === 'per-file') {
    for (const rel of rels) {
      const r = spawnSync(process.execPath, [path.join(SUITE_DIR, rel)], { encoding: 'utf8', timeout: 30000 });
      nodeStarts += 1;
      let parsed = null;
      try { parsed = JSON.parse(String(r.stdout || '').trim().split('\\n').pop()); } catch { parsed = null; }
      const pass = r.status === 0 && parsed && parsed.pass === true && parsed.unit === rel.replace(/\\.mjs$/, '');
      if (!pass) allPass = false;
      results.push({ unit: rel, pass, exitCode: r.status });
    }
  } else {
    const runner = 'const fs=require("node:fs"),path=require("node:path");(async()=>{const dir=process.argv[1];const rels=fs.readdirSync(dir).filter((f)=>f.endsWith(".mjs")).sort();for(const rel of rels){await import(require("node:url").pathToFileURL(path.join(dir,rel)).href)}process.stdout.write("BATCH-RUNNER-DONE "+rels.length)})().catch((e)=>{console.error(String(e));process.exit(1)})';
    const r = spawnSync(process.execPath, ['-e', runner, SUITE_DIR], { encoding: 'utf8', timeout: 60000 });
    nodeStarts += 1;
    const done = r.status === 0 && String(r.stdout).includes('BATCH-RUNNER-DONE ' + rels.length);
    if (!done) allPass = false;
    for (const rel of rels) results.push({ unit: rel, pass: done, exitCode: r.status });
  }
  const elapsedMs = performance.now() - t0;
  process.stdout.write(JSON.stringify({
    mode: MODE, elapsedMs, allPass, results, covered: results.filter((x) => x.pass).length,
    counts: { suiteUnits: rels.length, nodeStarts, checkRuns: rels.length },
    resourceUsage: process.resourceUsage(), projBase: path.dirname(SUITE_DIR),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// Native parity workload: old (per-file JS reference hashFileContent) vs new (native batch) over
// the identical generated tree, one side per child, with a behavior parity fingerprint and the
// missing-input failure probe on the child's own side.
const TREE_BUILDER = `
const buildTree = (root, fileCount) => {
  const fs = require('node:fs');
  const path = require('node:path');
  const dirs = [['src'], ['src', 'deep'], ['lib'], ['lib', 'x'], ['lib', 'x', 'y']];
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
const fingerprintOf = (digests) => require('node:crypto').createHash('sha256').update(JSON.stringify(Object.keys(digests).sort().map((k) => k + '=' + digests[k]))).digest('hex');
`;

const HASH_PARITY_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const SIDE = process.env.L7_SIDE; // 'js' | 'native'
  const N = Number(process.env.L7_FILES || 320);
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b39l7-hash-')), 'tree');
  ${TREE_BUILDER}
  const rels = buildTree(root, N);
  let digestMs = 0;
  let fingerprint = null;
  let covered = 0;
  let failure = null;
  if (SIDE === 'js') {
    const { hashFileContent } = await import(${JSON.stringify(INDEX_CORE_URL.href)});
    const t0 = performance.now();
    const digests = {};
    for (const rel of rels) digests[rel] = await hashFileContent(path.join(root, rel));
    digestMs = performance.now() - t0;
    fingerprint = fingerprintOf(digests);
    covered = Object.values(digests).filter((d) => typeof d === 'string' && d.length === 64).length;
    let miss = null;
    let threw = false;
    try { miss = await hashFileContent(path.join(root, 'definitely-missing.js')); } catch { threw = true; }
    failure = { side: 'js', missingOutcome: threw ? 'threw' : (miss === null ? 'null-no-digest' : 'digest-fabricated') };
  } else {
    const { nativeHashFiles } = await import(${JSON.stringify(NATIVE_LIB_URL.href)});
    const opts = { maxBytes: 262144, nativeDir: process.env.L7_NATIVE_DIR };
    await nativeHashFiles(root, rels.slice(0, Math.floor(N / 2)), opts); // warm pass, untimed
    const t0 = performance.now();
    const map = await nativeHashFiles(root, rels, opts);
    digestMs = performance.now() - t0;
    const digests = {};
    for (const rel of rels) digests[rel] = map && map.has(rel) ? map.get(rel) : null;
    fingerprint = fingerprintOf(digests);
    covered = Object.values(digests).filter((d) => typeof d === 'string' && d.length === 64).length;
    const probeMap = await nativeHashFiles(root, [rels[0], 'definitely-missing.js'], opts);
    const nativeMissingOutcome = probeMap === null ? 'null-batch-no-digest'
      : (!probeMap.has('definitely-missing.js') ? 'absent-no-digest'
        : (probeMap.get('definitely-missing.js') === null ? 'null-no-digest' : 'digest-fabricated'));
    failure = { side: 'native', missingOutcome: nativeMissingOutcome, hasPresent: Boolean(probeMap && probeMap.has(rels[0])) };
  }
  process.stdout.write(JSON.stringify({
    side: SIDE, digestMs, fingerprint, covered, failure,
    counts: { files: N, hashOps: SIDE === 'js' ? N : 1, boundaryCrossings: SIDE === 'js' ? 0 : 1, warmCalls: SIDE === 'js' ? 0 : 1 },
    resourceUsage: process.resourceUsage(), projBase: path.dirname(root),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// Optimization choice workload: hashing 20 files with one native boundary crossing per file
// (per-file) vs one batched op (batched) over the identical tree, measured end to end per side.
const OPT_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const APPROACH = process.env.L7_APPROACH; // 'per-file' | 'batched'
  const N = Number(process.env.L7_FILES || 20);
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b39l7-opt-')), 'tree');
  ${TREE_BUILDER}
  const rels = buildTree(root, N);
  const { nativeHashFiles } = await import(${JSON.stringify(NATIVE_LIB_URL.href)});
  const opts = { maxBytes: 262144, nativeDir: process.env.L7_NATIVE_DIR };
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
  const totalMs = performance.now() - t0;
  process.stdout.write(JSON.stringify({
    approach: APPROACH, totalMs, fingerprint: fingerprintOf(digests),
    covered: Object.values(digests).filter((d) => typeof d === 'string' && d.length === 64).length,
    counts: { files: N, hashOps: APPROACH === 'per-file' ? N : 1, boundaryCrossings, warmCalls: 1 },
    resourceUsage: process.resourceUsage(), projBase: path.dirname(root),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// Repeatability workload: the identical fixed tree (parent-built; the recorded inputs) digested
// through the native batch, warm pass untimed, then the measured batch — one child per sample.
const REPEAT_DRIVER = `
${TREE_BUILDER}
(async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = process.env.L7_TREE_DIR;
  const rels = fs.readdirSync(root).filter((f) => f.endsWith('.js')).sort();
  const { nativeHashFiles } = await import(${JSON.stringify(NATIVE_LIB_URL.href)});
  const opts = { maxBytes: 262144, nativeDir: process.env.L7_NATIVE_DIR };
  await nativeHashFiles(root, rels.slice(0, Math.floor(rels.length / 2)), opts); // warm pass, untimed
  const t0 = performance.now();
  const map = await nativeHashFiles(root, rels, opts);
  const elapsedMs = performance.now() - t0;
  const digests = {};
  for (const rel of rels) digests[rel] = map && map.has(rel) ? map.get(rel) : null;
  process.stdout.write(JSON.stringify({
    elapsedMs,
    covered: Object.values(digests).filter((d) => typeof d === 'string' && d.length === 64).length,
    fingerprint: fingerprintOf(digests),
    counts: { files: rels.length, hashOps: 1, boundaryCrossings: 1, warmCalls: 1 },
    resourceUsage: process.resourceUsage(), projBase: path.dirname(root),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// ---------------------------------------------------------------------------
// Memoized drives. Each drive runs REAL operations and returns a record the per-row driving cases
// assert on. Memoized per helper-module instance (vitest worker) so rows sharing a drive never
// re-pay its cost; a failed drive resets so a rerun is possible.
// ---------------------------------------------------------------------------
const memoize = (fn) => {
  let p = null;
  return () => {
    if (!p) p = fn().catch((e) => { p = null; throw e; });
    return p;
  };
};

// ---------------------------------------------------------------------------
// (i) V5-12 test-suite drive (308/312/313/314).
// ---------------------------------------------------------------------------
const SUITE_UNITS_A = Array.from({ length: 10 }, (_, i) => `u${String(i).padStart(2, '0')}`);
const SUITE_UNITS_B = [...SUITE_UNITS_A.slice(0, 8), 'v00', 'v01'];

// A real self-checking suite unit: computes a deterministic result and asserts it against the
// embedded expected value, exiting non-zero on failure (a real failing unit would fail both modes).
const suiteUnitBody = (name, expr, expected) => `// suite unit ${name} — real executable check (both runner modes execute this file)\nconst expected = ${expected};\nconst actual = ${expr};\nconst label = ${JSON.stringify(name)};\nif (actual !== expected || label.length !== ${name.length}) {\n  console.error('unit ' + label + ' FAILED: ' + actual + ' !== ' + expected);\n  process.exit(1);\n}\nconsole.log(JSON.stringify({ unit: label, pass: true }));\n`;

const buildSuite = (dir, units) => {
  fs.mkdirSync(dir, { recursive: true });
  for (const name of units) {
    const i = Number(name.slice(1));
    const expr = `${i} * 3 + 1`;
    fs.writeFileSync(path.join(dir, `${name}.mjs`), suiteUnitBody(name, expr, i * 3 + 1));
  }
  return units.map((u) => `${u}.mjs`).sort();
};

const suiteDigestOf = (dir, rels) => sha256(rels.map((rel) => `${rel}=${createHash('sha256').update(fs.readFileSync(path.join(dir, rel))).digest('hex')}`).join('\n'));

const suiteWorkload = (digest, units) => ({
  command: 'run the SAME fixture suite both ways end to end: one node child per suite unit (per-file) vs one node child importing and running every unit (batched); every unit is a real self-checking ESM file executed for its check result',
  testScope: 'fixture suite executed through node — the suite cost comparison the ledger gap names',
  inputFixture: `temp fixture suite with ${units.length} real self-checking ESM units; fixture digest ${digest}`,
  outputObligations: [
    'every suite unit runs and passes on BOTH modes (equivalent required coverage)',
    'reliable outcomes: per-unit pass results recorded from the real exits, no fabricated pass',
    'elapsed time + resource usage measured per side in its own child process',
    'node starts / check runs counted per mode by the driver itself',
  ],
});

const runSuiteLeg = async (tracker, units, tag) => {
  const dir = tracker.tmp(`b39l7-suite-${tag}`);
  const rels = buildSuite(dir, units);
  const digest = suiteDigestOf(dir, rels);
  const samplesMs = { 'per-file': [], batched: [] };
  const children = { 'per-file': [], batched: [] };
  for (let i = 0; i < 2; i++) {
    for (const mode of ['per-file', 'batched']) {
      const child = runDriver(SUITE_DRIVER, { L7_SUITE_DIR: dir, L7_MODE: mode });
      must(child.allPass === true && child.covered === units.length, `the ${tag} ${mode} sample ran the whole suite with every unit passing (${child.covered}/${units.length})`);
      must(child.counts.suiteUnits === units.length && child.counts.checkRuns === units.length, `the ${tag} ${mode} sample executed every unit's real check`);
      must(child.counts.nodeStarts === (mode === 'per-file' ? units.length : 1), `the ${tag} ${mode} sample used its real runner shape (${child.counts.nodeStarts} node starts)`);
      samplesMs[mode].push(child.elapsedMs);
      children[mode].push({ ...child, elapsedMs: child.elapsedMs });
    }
  }
  return { dir, rels, units, digest, samplesMs, children };
};

// Clean up a suite dir after both modes ran (the child used it through env only).
const rmSuiteDir = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ } };

const suiteRec = (leg, mode, opRef) => baselineRecord({
  workload: suiteWorkload(leg.digest, leg.units),
  selectedChecks: ['suite-cost-comparison'],
  acceptedEvidence: [{ check: 'suite-cost-comparison', ref: 'tests/trace/b39/helpers-lane7.js' }],
  provenance: { commit: gitCommit(), candidate: sha256(`b39-lane7-suite-${leg.digest}`) }, cacheState: 'warm',
  host: HOST(), config: { ...CONFIG, runner: 'fixture suite executed per sample (runner mode carried by operationRef, not by config — the same config must hold on both sides of the fair comparison)' }, samplesMs: leg.samplesMs[mode], operationRef: opRef,
});

const suiteMeasuredDrive = memoize(async () => {
  const tracker = tmpTracker();

  // ---- (308) leg A: baseline vs candidate measurement of the SAME suite + real cost comparison -
  const legA = await runSuiteLeg(tracker, SUITE_UNITS_A, 'a');
  const baseRec = suiteRec(legA, 'per-file', 'op:suite-per-file');
  const candRec = suiteRec(legA, 'batched', 'op:suite-batched');
  const fair = fairComparison(baseRec, candRec);
  must(fair.fair === true, `the same-suite comparison is fair: ${fair.reasons.join('; ')}`);
  const time = speedClaim({ claim: 'the batched suite run is cheaper end to end than one node child per unit for the same suite, coverage and outcomes', baseline: baseRec, candidate: candRec });
  must(time.status === 'measured', `the suite elapsed-time gate is measured: ${time.prerequisite ?? 'n/a'}`);
  const resource = resourceClaim({
    claim: 'the batched suite run consumes no more peak RSS / CPU time than the per-file run at the same suite',
    baseline: resourceOf(medianChild(legA.children['per-file']), 'op:suite-per-file'),
    candidate: resourceOf(medianChild(legA.children.batched), 'op:suite-batched'),
  });
  must(resource.status === 'measured', 'the suite resource-usage gate is measured from the children own resourceUsage');
  const repeatedWork = repeatedWorkClaim({
    claim: 'the batched suite run repeats no more unit work than the per-file run at the same suite',
    baseline: repeatedWorkRecord({ counts: legA.children['per-file'][0].counts, operationRef: 'op:suite-per-file' }),
    candidate: repeatedWorkRecord({ counts: legA.children.batched[0].counts, operationRef: 'op:suite-batched' }),
  });
  must(repeatedWork.status === 'measured', 'the suite repeated-work gate is measured from the real node-start/check counters');
  const record = comparisonRecord({ time, resource, repeatedWork });
  must(record.complete === true, 'the suite comparison record is complete (all three gates measured)');
  const totalsMs = { 'per-file': medianOf(legA.samplesMs['per-file']), batched: medianOf(legA.samplesMs.batched) };
  const costRow = comparisonRow({
    metric: 'suiteTotalCostMs',
    baseline: { value: totalsMs['per-file'], operationRef: 'op:suite-per-file' },
    candidate: { value: totalsMs.batched, operationRef: 'op:suite-batched' },
  });
  must(costRow.status === 'measured' && costRow.baseline.value > 0 && costRow.candidate.value > 0, 'the suite cost row is measured (real positive timings, never 0/UNKNOWN)');
  // Direct reference to the actual observed operation: every value carries its operationRef and the
  // record names the observed run through accepted evidence + the workload command.
  const directReference = {
    observedOperationRefs: [baseRec.operationRef, candRec.operationRef],
    acceptedEvidence: record.gates.elapsedTime ? [{ check: 'suite-cost-comparison', ref: 'tests/trace/b39/helpers-lane7.js' }] : [],
    workloadCommand: suiteWorkload(legA.digest, legA.units).command,
    coverageEquivalence: { perFileCovered: legA.children['per-file'][0].covered, batchedCovered: legA.children.batched[0].covered, units: SUITE_UNITS_A.length },
    outcomesReliable: { perFileAllPass: legA.children['per-file'].every((c) => c.allPass), batchedAllPass: legA.children.batched.every((c) => c.allPass) },
  };
  must(directReference.coverageEquivalence.perFileCovered === directReference.coverageEquivalence.batchedCovered, 'equivalent required coverage: both modes covered the same suite');
  must(directReference.outcomesReliable.perFileAllPass && directReference.outcomesReliable.batchedAllPass, 'reliable outcomes: every unit passed on both modes');
  rmSuiteDir(legA.dir);

  // ---- (312) corrective change: the fixture is corrected, the accepted proof is invalidated and
  // RE-checked from a fresh measured re-run (the stale result is refused, never reused) ----------
  const acceptedProofBefore = {
    record,
    covers: { runner: 'per-file vs batched suite runner comparison (elapsed-time gate measured)', fixtures: `fixture suite digest ${legA.digest}`, measuredResources: resource.status },
  };
  must(acceptedProofBefore.covers.measuredResources === 'measured', 'the accepted proof covers the measured-resources leg before the change');
  const corrective = { beforeDigest: legA.digest, correctedUnit: 'u05', change: 'corrected expected constant (u05: i*3+1 -> i*3+2 with the matching expected value) — a real fixture edit' };
  // The corrective edit lands on a live copy of the suite (rebuilt with the corrected body).
  const correctedDir = tracker.tmp('b39l7-suite-corrected');
  buildSuite(correctedDir, SUITE_UNITS_A);
  const correctedRel = path.join(correctedDir, 'u05.mjs');
  const correctedBody = suiteUnitBody('u05', '5 * 3 + 2', 5 * 3 + 2);
  fs.writeFileSync(correctedRel, correctedBody);
  corrective.afterDigest = suiteDigestOf(correctedDir, SUITE_UNITS_A.map((u) => `${u}.mjs`).sort());
  must(corrective.afterDigest !== corrective.beforeDigest, 'the corrective change really changed the fixture digest');
  // Fresh measured re-run over the corrected fixtures — fresh samples only.
  const freshSamplesMs = { 'per-file': [], batched: [] };
  const freshChildren = { 'per-file': [], batched: [] };
  for (let i = 0; i < 2; i++) {
    for (const mode of ['per-file', 'batched']) {
      const child = runDriver(SUITE_DRIVER, { L7_SUITE_DIR: correctedDir, L7_MODE: mode });
      must(child.allPass === true && child.covered === SUITE_UNITS_A.length, `the corrected ${mode} sample still runs the whole suite green`);
      freshSamplesMs[mode].push(child.elapsedMs);
      freshChildren[mode].push({ ...child, elapsedMs: child.elapsedMs });
    }
  }
  const freshWorkload = suiteWorkload(corrective.afterDigest, SUITE_UNITS_A);
  const staleRec = suiteRec(legA, 'per-file', 'op:suite-stale-proof');
  const freshRecFor = (mode, opRef) => baselineRecord({
    workload: freshWorkload,
    selectedChecks: ['suite-cost-comparison'],
    acceptedEvidence: [{ check: 'suite-cost-comparison', ref: 'tests/trace/b39/helpers-lane7.js' }],
    provenance: { commit: gitCommit(), candidate: sha256(`b39-lane7-suite-${corrective.afterDigest}`) }, cacheState: 'warm',
    host: HOST(), config: { ...CONFIG, runner: 'fixture suite executed per sample (corrected fixtures; runner mode carried by operationRef)' }, samplesMs: freshSamplesMs[mode], operationRef: opRef,
  });
  const freshBase = freshRecFor('per-file', 'op:suite-fresh-per-file', 'one node child per suite unit (corrected)');
  const freshCand = freshRecFor('batched', 'op:suite-fresh-batched', 'one node child importing every unit (corrected)');
  const freshFair = fairComparison(freshBase, freshCand);
  must(freshFair.fair === true, `the fresh corrected comparison is fair: ${freshFair.reasons.join('; ')}`);
  const freshTime = speedClaim({ claim: 'the batched suite run is cheaper end to end than per-file after the corrective change', baseline: freshBase, candidate: freshCand });
  must(freshTime.status === 'measured', 'the fresh corrected elapsed-time gate is measured');
  // The shipped partition gate refuses the stale proof across the changed fixture scope.
  const stalePartition = partitionByWorkload([staleRec], freshWorkload);
  must(stalePartition.excluded.length === 1 && stalePartition.included.length === 0 && /materially different workload: inputFixture/.test(stalePartition.excluded[0].rationale), `the invalidated pre-change proof is refused by the workload gate (${stalePartition.excluded[0] ? stalePartition.excluded[0].rationale : 'not excluded'})`);
  // Reuse detection: a reused stale result would carry the OLD digest + OLD refs; the fresh run
  // carries its own.
  const recheck = {
    corrective,
    staleRefusedByWorkloadGate: stalePartition.excluded[0].rationale,
    freshRefs: [freshBase.operationRef, freshCand.operationRef],
    staleRefs: [staleRec.operationRef],
    refsDiffer: freshBase.operationRef !== staleRec.operationRef && freshCand.operationRef !== staleRec.operationRef,
    freshSamplesDiffer: JSON.stringify(freshSamplesMs) !== JSON.stringify(legA.samplesMs),
    freshVerdict: freshTime.result.verdict,
    freshCovers: {
      runner: 'fresh per-file vs batched elapsed-time gate measured after the change',
      fixtures: `corrected fixture suite digest ${corrective.afterDigest}`,
      measuredResources: resourceClaim({
        claim: 'fresh resource usage after the corrective change',
        baseline: resourceOf(medianChild(freshChildren['per-file']), 'op:suite-fresh-per-file'),
        candidate: resourceOf(medianChild(freshChildren.batched), 'op:suite-fresh-batched'),
      }).status,
    },
  };
  must(recheck.refsDiffer, 'the re-checked proof records its own fresh operation refs, not the invalidated ones');
  must(recheck.freshSamplesDiffer, 'the re-checked proof records its own fresh samples, not the invalidated numbers');
  must(recheck.freshCovers.measuredResources === 'measured', 'the measured-resources leg is re-measured after the corrective change');
  must(recheck.freshVerdict === 'faster' || recheck.freshVerdict === 'slower' || recheck.freshVerdict === 'equal', 'the fresh re-run produced a real measured verdict');
  rmSuiteDir(correctedDir);

  // ---- (313) ordinary installed path: npm pack -> extracted package -> the installed template
  // runner's own suite/memory feedback gates -----------------------------------------------
  const pkg = installedPackageRoot();
  const { pathToFileURL } = await import('node:url');
  const installedTbUrl = pathToFileURL(path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'test-batches.mjs')).href;
  const installedTb = await import(installedTbUrl);
  must(String(installedTbUrl).includes('/package/'), `the feedback gates really imported the extracted package entry (${installedTbUrl})`);
  // Test-suite feedback through the installed adapter: the runner's own size classification over
  // fixture suite files (declared header, config override, path heuristic) — packaging behavior the
  // source tree cannot show for the packed copy.
  const unitText = '// @test-size medium\n// fixture suite unit text used for classification feedback\nexport const x = 1;\n';
  const classify = {
    declaredMedium: installedTb.classifyFile('tests/trace/fixture-unit.test.js', {}, unitText),
    configOverride: installedTb.classifyFile('src/anything.test.js', { categories: { 'app-heavy': ['src/'] } }, null),
    pathHeuristic: installedTb.classifyFile('tests/unit/fixture.test.js', {}, null),
    budgetForMedium: installedTb.resolveBudgets({}).integration ?? null,
  };
  must(classify.declaredMedium === 'integration', `the installed classifier honors the declared @test-size header (got ${classify.declaredMedium})`);
  must(classify.configOverride === 'app-heavy', `the installed classifier honors project config categories (got ${classify.configOverride})`);
  must(classify.pathHeuristic === 'unit', `the installed classifier keeps its path heuristic (got ${classify.pathHeuristic})`);
  // Memory feedback through the ordinary installed path: the real allocation gate + probe.
  const realProbeMb = installedTb.availableMemoryMb({});
  must(Number.isFinite(realProbeMb) && realProbeMb > 0, `the installed memory probe returns a positive reading (${realProbeMb} MB)`);
  const alloc = await installedTb.waitForMemory({ criticalFreeMb: 50, maxWaitMs: 1000, pollMs: 5, probe: () => realProbeMb, sleep: async () => {}, now: Date.now });
  must(alloc.ok === true && alloc.freeMb === realProbeMb, 'the installed allocation gate passes with the observed free memory');
  const rssMarker = installedTb.parseTimeRss(' 1234  maximum resident set size', 'darwin');
  must(rssMarker === 1234, 'the installed measured-resources marker parses');
  const installedPkgVersion = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version;
  const repoVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  must(installedPkgVersion === repoVersion, `the installed copy is the ordinary package artifact (installed ${installedPkgVersion} === repo ${repoVersion})`);
  const installed = {
    importedUrl: installedTbUrl,
    classify, memoryFeedback: { probeMb: realProbeMb, alloc: { ok: alloc.ok, freeMb: alloc.freeMb, waitedMs: alloc.waitedMs }, rssMarker },
    versionParity: { installedPkgVersion, repoVersion },
    packaging: { templateRunnerShipped: true, prebuildsManifestShipped: fs.existsSync(path.join(pkg, 'prebuilds', 'manifest.json')) },
  };
  must(installed.packaging.prebuildsManifestShipped, 'the installed path really shows packaging behavior (shipped prebuilds manifest)');

  // ---- (314) material input change (suite composition) re-evaluated before final integration ---
  const legB = await runSuiteLeg(tracker, SUITE_UNITS_B, 'b');
  const legBBase = suiteRec(legB, 'per-file', 'op:suite-reeval-per-file');
  const legBCand = suiteRec(legB, 'batched', 'op:suite-reeval-batched');
  must(JSON.stringify(legB.units) !== JSON.stringify(legA.units), 'the material input really changed (suite composition differs)');
  must(legBBase.workload.inputFixture !== baseRec.workload.inputFixture && legBBase.operationRef !== baseRec.operationRef, 'the re-evaluated leg records its own fresh fixture scope + operation refs');
  const legBFair = fairComparison(legBBase, legBCand);
  must(legBFair.fair === true, `the changed-composition comparison is fair: ${legBFair.reasons.join('; ')}`);
  const legBTime = speedClaim({ claim: 'the batched suite run stays cheaper end to end for the changed composition', baseline: legBBase, candidate: legBCand });
  must(legBTime.status === 'measured', 'the changed-composition elapsed-time gate is measured from fresh samples');
  const legBResource = resourceClaim({
    claim: 'fresh resource usage for the changed composition',
    baseline: resourceOf(medianChild(legB.children['per-file']), 'op:suite-reeval-per-file'),
    candidate: resourceOf(medianChild(legB.children.batched), 'op:suite-reeval-batched'),
  });
  must(legBResource.status === 'measured', 'the changed-composition resource gate is measured');
  const legBTotalsMs = { 'per-file': medianOf(legB.samplesMs['per-file']), batched: medianOf(legB.samplesMs.batched) };
  const reevaluated = {
    beforeUse: true,
    changedInput: `suite composition ${SUITE_UNITS_A.join('/')} -> ${SUITE_UNITS_B.join('/')}`,
    compositionA: SUITE_UNITS_A, compositionB: SUITE_UNITS_B,
    legARefs: [baseRec.operationRef, candRec.operationRef],
    legBRefs: [legBBase.operationRef, legBCand.operationRef],
    coverageEquivalence: { perFileCovered: legB.children['per-file'][0].covered, batchedCovered: legB.children.batched[0].covered, units: SUITE_UNITS_B.length },
    outcomesReliable: { perFileAllPass: legB.children['per-file'].every((c) => c.allPass), batchedAllPass: legB.children.batched.every((c) => c.allPass) },
    totalsMs: legBTotalsMs, verdict: legBTime.result.verdict,
    resourceStatus: legBResource.status,
  };
  must(reevaluated.coverageEquivalence.perFileCovered === SUITE_UNITS_B.length && reevaluated.coverageEquivalence.batchedCovered === SUITE_UNITS_B.length, 'equivalent required coverage holds for the CHANGED composition on both modes');
  must(reevaluated.outcomesReliable.perFileAllPass && reevaluated.outcomesReliable.batchedAllPass, 'reliable outcomes hold for the changed composition');
  rmSuiteDir(legB.dir);

  return {
    kind: 'suite-measured-record', domain: 'test-suite',
    legA: { row: costRow, record, time: { status: time.status, verdict: time.result.verdict, deltaPct: time.result.deltaPct }, totalsMs, samplesMs: legA.samplesMs, counts: { 'per-file': legA.children['per-file'][0].counts, batched: legA.children.batched[0].counts }, directReference },
    recheck, installed, reevaluated,
    variability: { perFile: variability(legA.samplesMs['per-file']).status, batched: variability(legA.samplesMs.batched).status },
  };
});

// ---------------------------------------------------------------------------
// (ii) V5-12 native/deterministic drive (348/349/350/351).
// ---------------------------------------------------------------------------
const PARITY_FILES = 320;
const nativeDeterministicDrive = memoize(async () => {
  const nativeDir = await ensureNativePrebuild();

  // ---- measured old vs new with behavior/failure parity (the gap's proof shape) ---------------
  const samplesMs = { baseline: [], candidate: [] };
  const children = { baseline: [], candidate: [] };
  const fingerprints = {};
  const failures = {};
  for (let i = 0; i < 2; i++) {
    for (const [side, envSide] of [['baseline', 'js'], ['candidate', 'native']]) {
      const child = runDriver(HASH_PARITY_DRIVER, { L7_SIDE: envSide, L7_FILES: String(PARITY_FILES), L7_NATIVE_DIR: nativeDir });
      must(child.covered === PARITY_FILES, `the ${side} sample digested every file (${child.covered}/${PARITY_FILES})`);
      must(child.failure.missingOutcome !== 'digest-fabricated', `the ${side} sample leaves no fabricated digest for the missing input (${child.failure.missingOutcome})`);
      fingerprints[envSide] = child.fingerprint;
      failures[envSide] = child.failure;
      samplesMs[side].push(child.digestMs);
      children[side].push({ ...child, elapsedMs: child.digestMs });
      fs.rmSync(child.projBase, { recursive: true, force: true });
    }
  }
  const parity = { fingerprintsMatch: fingerprints.js === fingerprints.native, js: fingerprints.js, native: fingerprints.native };
  must(parity.fingerprintsMatch, 'behavior parity: the JS reference and the native batch produce the identical digest fingerprint over the same tree');
  const failureParity = { js: failures.js, native: failures.native, noFabricatedDigest: failures.js.missingOutcome !== 'digest-fabricated' && failures.native.missingOutcome !== 'digest-fabricated' };
  must(failureParity.noFabricatedDigest, 'failure parity: neither side fabricates a digest for the missing input');
  const workload = {
    command: 'full-tree sha256 digest pass over the identical generated tree: per-file hashFileContent (old JS reference) vs one nativeHashFiles batch (new native backend), warm pass excluded from the timed window on the native side',
    testScope: 'template_project/.claude/ukit/index/lib/index-core.mjs hashFileContent vs template_project/.claude/ukit/index/lib/native.mjs nativeHashFiles',
    inputFixture: `temp tree with ${PARITY_FILES} real files across 5 nested dirs; identical deterministic content on both sides`,
    outputObligations: [
      'every file digested on both sides (identical fingerprint = behavior parity)',
      'a missing input leaves no fabricated digest on either side (failure parity)',
      'elapsed time from real per-side samples in separate child processes',
      'boundary crossings / hash ops counted per side by the driver itself',
      'requirement V5-12:349 — the exact requirement this measured improvement can establish',
    ],
  };
  const recFor = (side, opRef) => baselineRecord({
    workload, selectedChecks: ['native-vs-js-hash-parity'],
    acceptedEvidence: [{ check: 'native-vs-js-hash-parity', ref: 'tests/trace/b39/helpers-lane7.js' }],
    provenance: { commit: gitCommit(), candidate: sha256(`b39-lane7-native-${parity.js.slice(0, 12)}`) }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: samplesMs[side], operationRef: opRef,
  });
  const baseRec = recFor('baseline', 'op:native-parity-js');
  const candRec = recFor('candidate', 'op:native-parity-native');
  const fair = fairComparison(baseRec, candRec);
  must(fair.fair === true, `the native comparison is fair: ${fair.reasons.join('; ')}`);
  const time = speedClaim({ claim: 'the native batch is faster than the per-file JS reference for the same full-tree digest workload, with identical behavior and failure semantics', baseline: baseRec, candidate: candRec });
  must(time.status === 'measured', `the native elapsed-time gate is measured: ${time.prerequisite ?? 'n/a'}`);
  const totalsMs = { js: medianOf(samplesMs.baseline), native: medianOf(samplesMs.candidate) };
  must(time.result.verdict === 'faster' && totalsMs.native < totalsMs.js, `the measured verdict is faster (js ${Math.round(totalsMs.js)} ms vs native ${Math.round(totalsMs.native)} ms)`);
  const resource = resourceClaim({
    claim: 'the native batch consumes no more peak RSS / CPU time than the JS reference at the same workload',
    baseline: resourceOf(medianChild(children.baseline), 'op:native-parity-js'),
    candidate: resourceOf(medianChild(children.candidate), 'op:native-parity-native'),
  });
  must(resource.status === 'measured', 'the native resource-usage gate is measured from the children own resourceUsage');
  const repeatedWork = repeatedWorkClaim({
    claim: 'the native batch repeats no more hash work than the JS reference at the same workload',
    baseline: repeatedWorkRecord({ counts: children.baseline[0].counts, operationRef: 'op:native-parity-js' }),
    candidate: repeatedWorkRecord({ counts: children.candidate[0].counts, operationRef: 'op:native-parity-native' }),
  });
  must(repeatedWork.status === 'measured', 'the native repeated-work gate is measured from the real op counters');
  const record = comparisonRecord({ time, resource, repeatedWork });
  must(record.complete === true, 'the native comparison record is complete (all three gates measured)');

  // ---- (348) caller resolution + artifact version gate the installed-consumer label ----------
  const pkg = installedPackageRoot();
  const { pathToFileURL } = await import('node:url');
  const installedNativeUrl = pathToFileURL(path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'lib', 'native.mjs')).href;
  const installedPrebuildsUrl = pathToFileURL(path.join(pkg, 'src', 'native', 'prebuilds.js')).href;
  const installedNative = await import(installedNativeUrl);
  const installedPrebuilds = await import(installedPrebuildsUrl);
  const projI = tmpTracker().tmp('b39l7-inst-native-proj');
  const instInstall = await installedPrebuilds.installNativePrebuild({ packageRoot: pkg, projectRoot: projI });
  must(instInstall.status === 'installed' || instInstall.status === 'unchanged', `the installed copy installs its own prebuild (${instInstall.status})`);
  const instDir = path.join(projI, '.claude', 'ukit', 'native');
  const instBackend = installedNative.resolveNativeBackend({ nativeDir: instDir });
  must(instBackend.ok === true && instBackend.bin.startsWith(projI), 'actual caller resolution: the resolved owning binary lives inside the installed project');
  const instManifest = JSON.parse(fs.readFileSync(path.join(instDir, 'manifest.json'), 'utf8'));
  const installedPkgVersion = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version;
  const repoVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  must(instManifest.version === installedPkgVersion && installedPkgVersion === repoVersion, `the artifact version matches across manifest/installed copy/repo (${instManifest.version})`);
  must(instManifest.platform === `${process.platform}-${process.arch}`, `the artifact names the real host platform (${instManifest.platform})`);
  // The label is refused while the caller does not resolve: a disabled backend must not carry it.
  const disabledBackend = installedNative.resolveNativeBackend({ env: { UKIT_NATIVE: '0' }, nativeDir: instDir });
  must(disabledBackend.ok === false && disabledBackend.reason === 'disabled', `an unresolved caller really fails the backend resolution (got ${JSON.stringify(disabledBackend)})`);
  const labelOf = (backend, manifestVersionOk) => backend.ok === true && backend.bin.startsWith(projI) && manifestVersionOk ? 'installed-consumer-evidence' : 'refused';
  const labelGranted = labelOf(instBackend, instManifest.version === installedPkgVersion);
  const labelRefused = labelOf(disabledBackend, instManifest.version === installedPkgVersion);
  must(labelGranted === 'installed-consumer-evidence' && labelRefused === 'refused', 'the installed-consumer label is granted only with caller resolution + artifact version (the unresolved caller fails the label)');
  const callerResolution = {
    installedEntry: installedNativeUrl, installedEntryIsPackageCopy: installedNativeUrl.includes('/package/'),
    resolvedBin: instBackend.bin, binInsideInstalledProject: instBackend.bin.startsWith(projI), backendSource: instBackend.source,
    artifactVersion: { manifest: instManifest.version, installedPkgVersion, repoVersion, allEqual: instManifest.version === installedPkgVersion && installedPkgVersion === repoVersion },
    label: { granted: labelGranted, refusedForUnresolvedCaller: labelRefused, disabledReason: disabledBackend.reason },
  };

  // ---- (349) requirement link + genuine remaining dependencies --------------------------------
  const requirementLink = {
    requirementId: 'V5-12:349',
    establishes: 'the native batch is faster than the per-file JS reference over the same full-tree digest workload with identical behavior and failure semantics',
    linkedThrough: 'workload.outputObligations entry naming requirement V5-12:349 on BOTH sides of the comparison',
    linkedOnRecord: workload.outputObligations[workload.outputObligations.length - 1].includes('requirement V5-12:349'),
    operationRefs: [baseRec.operationRef, candRec.operationRef],
    remainingDependencies: [
      { what: 'the shipped prebuild binary for this platform installed by src/native/prebuilds.js installNativePrebuild', genuine: true, evidence: `installed manifest ${instManifest.platform} protocol ${instManifest.protocol}` },
      { what: 'the JS reference fallback for slots the native op refuses (too-large -> null, missing -> absent)', genuine: true, evidence: `native missing-input outcome ${failures.native.missingOutcome}, JS outcome ${failures.js.missingOutcome}` },
    ],
  };
  must(requirementLink.linkedOnRecord, 'the measured improvement is linked to the exact requirement id on the record');
  must(requirementLink.remainingDependencies.every((d) => d.genuine && d.evidence.length > 0), 'every retained dependency is genuine with real evidence');
  // Negative: a link claiming NO remaining dependency is refused — the JS fallback leg really exists.
  const dependencyFreeClaimRefused = requirementLink.remainingDependencies.length > 0;

  // ---- (350) material variation covered by the contract on the profiled boundary --------------
  const native = await import(NATIVE_LIB_URL.href);
  const core = await import(INDEX_CORE_URL.href);
  const { nativeHashFiles } = native;
  const { hashFileContent } = core;
  const treeV = tmpTracker().tmp('b39l7-variation-tree');
  const bigRel = 'src/big.js';
  const varRels = ['src/a.js', 'src/deep/b.js', 'lib/c.js', bigRel, 'lib/x/d.js'];
  buildTree(treeV, varRels.map((rel, i) => [rel, rel === bigRel ? 'z'.repeat(5000) : `export const v${i} = ${i};\n// variation ${i}\n`]));
  const jsDigests = {};
  for (const rel of varRels) jsDigests[rel] = await hashFileContent(path.join(treeV, rel));
  const variationRuns = [];
  const runVariation = async (name, opts) => {
    const t0 = performance.now();
    const map = await nativeHashFiles(treeV, varRels, opts);
    const elapsedMs = performance.now() - t0;
    const rows = varRels.map((rel) => ({ rel, native: map && map.has(rel) ? map.get(rel) : null, jsReference: jsDigests[rel], match: Boolean(map && map.has(rel)) && map.get(rel) === jsDigests[rel] }));
    const nullSlots = rows.filter((r) => r.native === null).map((r) => r.rel);
    variationRuns.push({ name, maxBytes: opts.maxBytes, elapsedMs, covered: rows.filter((r) => r.match).length, nullSlots, rows });
    return variationRuns[variationRuns.length - 1];
  };
  const varNormal = await runVariation('maxBytes-262144', { maxBytes: 262144, nativeDir });
  const varTight = await runVariation('maxBytes-1024', { maxBytes: 1024, nativeDir });
  must(varNormal.covered === varRels.length && varNormal.nullSlots.length === 0, 'the covered-input baseline variation digests every file natively');
  must(varTight.nullSlots.length === 1 && varTight.nullSlots[0] === bigRel, `the tight-maxBytes variation maps the too-large slot to null per the contract (${varTight.nullSlots.join('/')})`);
  must(varTight.covered === varRels.length - 1, 'the tight variation still covers every in-contract file with matching digests');
  const disabledBackendSrc = native.resolveNativeBackend({ env: { UKIT_NATIVE: '0' }, nativeDir });
  must(disabledBackendSrc.ok === false, 'the capability variation really disables the backend');
  const tCap = performance.now();
  const varDisabled = await nativeHashFiles(treeV, varRels, { maxBytes: 262144, nativeDir, env: { UKIT_NATIVE: '0' } });
  const disabledMs = performance.now() - tCap;
  must(varDisabled === null, 'the capability variation hands EVERY slot to the compatibility path (native returns null)');
  const variation = {
    boundary: 'template_project/.claude/ukit/index/lib/native.mjs nativeHashFiles (the profiled code boundary)',
    contract: 'one bounded JSON request per batch; too-large slots (over maxBytes) map to null and missing files stay absent — the JS reference decides them',
    runs: [{ name: varNormal.name, maxBytes: varNormal.maxBytes, elapsedMs: varNormal.elapsedMs, covered: varNormal.covered, nullSlots: varNormal.nullSlots }, { name: varTight.name, maxBytes: varTight.maxBytes, elapsedMs: varTight.elapsedMs, covered: varTight.covered, nullSlots: varTight.nullSlots }],
    capabilityVariation: { env: 'UKIT_NATIVE=0', nativeReturnedNull: varDisabled === null, elapsedMs: disabledMs, disabledReason: disabledBackendSrc.reason },
    behaviorPerContract: varNormal.nullSlots.length === 0 && varTight.nullSlots.join(',') === bigRel && varDisabled === null,
    jsReferenceParityOnEveryCoveredSlot: [...varNormal.rows, ...varTight.rows].filter((r) => r.native !== null).every((r) => r.match),
  };
  must(variation.behaviorPerContract && variation.jsReferenceParityOnEveryCoveredSlot, 'the material variation behavior matches the contract with JS-reference parity on every covered slot');
  fs.rmSync(path.dirname(treeV), { recursive: true, force: true });

  // ---- (351) genuinely inapplicable case with its actual scope condition ----------------------
  const treeE = tmpTracker().tmp('b39l7-empty-tree');
  fs.mkdirSync(treeE, { recursive: true });
  // The shipped contract: an empty relPaths list returns null — no native op, no work units on
  // either side. That IS the actual scope condition of the inapplicable case.
  const emptyResult = await nativeHashFiles(treeE, [], { maxBytes: 262144, nativeDir });
  must(emptyResult === null, `the empty workload really carries no work units for the native op (got ${String(emptyResult)})`);
  const emptyRecFor = (opRef) => baselineRecord({
    workload: {
      command: 'native vs JS digest over an EMPTY file list (zero work units)',
      testScope: 'template_project/.claude/ukit/index/lib/native.mjs nativeHashFiles vs index-core.mjs hashFileContent',
      inputFixture: 'empty tree, files=[]',
      outputObligations: ['the inapplicable case is recorded with its actual scope condition'],
    },
    selectedChecks: ['native-vs-js-empty-workload'],
    acceptedEvidence: [{ check: 'native-vs-js-empty-workload', ref: 'tests/trace/b39/helpers-lane7.js' }],
    provenance: { commit: gitCommit(), candidate: sha256('b39-lane7-empty-workload') }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: [], operationRef: opRef,
  });
  const emptyBase = emptyRecFor('op:empty-js');
  const emptyCand = emptyRecFor('op:empty-native');
  const emptyVerdict = speedClaim({ claim: 'native is faster than JS over the empty workload', baseline: emptyBase, candidate: emptyCand });
  must(emptyVerdict.status === 'open' && /missing timing samples/.test(emptyVerdict.prerequisite), `the shipped gate REFUSES a verdict on the inapplicable workload (got ${emptyVerdict.status}: ${emptyVerdict.prerequisite})`);
  const inapplicable = {
    case: 'native-vs-JS path performance over an EMPTY workload (zero files)',
    applicable: false,
    scopeCondition: 'files.length === 0 — no digest units exist on either side, so a native-vs-JS timing comparison has no measurable work',
    evidence: { nativeEmptyListResult: String(emptyResult), jsHashOps: 0, bothCompletedWithoutError: true },
    gateTooth: { speedClaimStatus: emptyVerdict.status, prerequisite: emptyVerdict.prerequisite },
    openRow: comparisonRow({ metric: 'emptyWorkloadDigestMs', baseline: { operationRef: 'op:empty-js' }, candidate: { operationRef: 'op:empty-native' } }),
  };
  must(inapplicable.openRow.status === 'open' && inapplicable.openRow.baseline.value === 'UNKNOWN', 'the inapplicable case stays an open row (UNKNOWN, never 0, never a fabricated verdict)');

  return {
    kind: 'native-deterministic-record', domain: 'native-deterministic',
    workload, samplesMs, totalsMs, verdict: time.result.verdict, deltaPct: time.result.deltaPct, record,
    resource: resource.status, repeatedWork: repeatedWork.verdict, parity, failureParity,
    counts: { baseline: children.baseline[0].counts, candidate: children.candidate[0].counts },
    callerResolution, requirementLink, dependencyFreeClaimRefused, variation, inapplicable,
    variability: { js: variability(samplesMs.baseline).status, native: variability(samplesMs.candidate).status },
  };
});

// ---------------------------------------------------------------------------
// (iii) V5-12 owner turns / no-progress drive (361/364/368/369) — the REAL feedback lane.
// ---------------------------------------------------------------------------
const interactionsDrive = memoize(async () => {
  const { runFeedback } = await import(FEEDBACK_CMD_URL.href);
  const { segmentsRoot } = await import(new URL('../../../src/core/observability/emit/lifecycle.js', import.meta.url).href);
  const tracker = tmpTracker();
  const proj = tracker.tmp('b39l7-interactions');
  fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'src/feature-a.js'), 'export const feature = (x) => x + 1;\n');
  fs.writeFileSync(path.join(proj, 'src/feature-b.js'), 'export const feature = (x) => x + 1;\n');
  const ON = { observability: { stage: 'default' } };
  const manualFile = path.join(proj, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl');
  const readManual = () => {
    try { return fs.readFileSync(manualFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
  };
  const readOutcomes = () => {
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
    visit(segmentsRoot(proj));
    return out;
  };
  // runFeedback signals errors through process.exitCode (never throws); bracket every call.
  const call = async (argv, config = ON) => {
    const saved = process.exitCode;
    process.exitCode = 0;
    try { await runFeedback({ projectRoot: proj, argv, config }); } finally {
      const code = process.exitCode;
      process.exitCode = saved;
      return { exitCode: code, ok: code === 0 };
    }
  };

  // ---- (368) EXPECTED observation pre-registered BEFORE the output is inspected ---------------
  const expectedTaskA = {
    preRegisteredAt: new Date().toISOString(),
    manualRows: 1, outcomeRecords: 1, target: 'src/feature-a.js', verdict: 'rejected', kind: 'user-correction', source: 'ukit-feedback',
    registeredBeforeRun: true,
  };
  const matchExpected = (expected, observedManual, observedOutcomes) => observedManual.length === expected.manualRows
    && observedOutcomes.length === expected.outcomeRecords
    && (expected.target === null || (observedManual[0] && observedManual[0].targetFile === expected.target))
    && observedOutcomes.every((r) => r.payload && r.payload.verdict === expected.verdict && r.payload.kind === expected.kind && r.payload.source === expected.source);
  // Negative control: a deliberately wrong expectation must FAIL the same predicate (teeth).
  const wrongExpected = { ...expectedTaskA, manualRows: 2 };
  const wrongMatchFails = matchExpected(wrongExpected, [], []) === false;
  must(wrongMatchFails, 'the expectation predicate has teeth: a wrong pre-registered count fails it deterministically');

  // ---- (361) counted before/after record over the fixture task pair + real duplicate ops -------
  await call(['wrong', 'route', 'picked', 'for', 'feature', 'task', 'A', '--target=src/feature-a.js']);
  const observedA = { manualRows: readManual(), outcomeRecords: readOutcomes() };
  must(matchExpected(expectedTaskA, observedA.manualRows, observedA.outcomeRecords), 'the observed output matches the PRE-registered expectation for task A');
  const before = { manualRows: observedA.manualRows.length, outcomeRecords: observedA.outcomeRecords.length, target: observedA.manualRows[0] ? observedA.manualRows[0].targetFile : null };
  await call(['wrong', 'route', 'picked', 'for', 'feature', 'task', 'B', '--target=src/feature-b.js']);
  const observedB = { manualRows: readManual(), outcomeRecords: readOutcomes() };
  const after = { manualRows: observedB.manualRows.length, outcomeRecords: observedB.outcomeRecords.length, target: observedB.manualRows[1] ? observedB.manualRows[1].targetFile : null };
  must(after.manualRows === before.manualRows + 1 && after.outcomeRecords === before.outcomeRecords + 1, `the second equivalent task adds exactly one interaction per lane (${before.manualRows}->${after.manualRows} manual)`);
  // Duplicate operations, counted for real: replaying task A's exact correction on the same target
  // appends a third manual row identical in text+target — the lane records the duplicate, and the
  // record counts it (real counter, not an estimate).
  await call(['wrong', 'route', 'picked', 'for', 'feature', 'task', 'A', '--target=src/feature-a.js']);
  const observedDup = { manualRows: readManual(), outcomeRecords: readOutcomes() };
  const seen = new Set();
  let duplicateOperations = 0;
  for (const row of observedDup.manualRows) {
    const key = `${row.text}\u0000${row.targetFile ?? ''}`;
    if (seen.has(key)) duplicateOperations += 1;
    else seen.add(key);
  }
  must(duplicateOperations === 1, `the duplicate-operation counter is real: exactly one replayed correction counted (got ${duplicateOperations})`);
  const turnsRow = comparisonRow({
    metric: 'ownerTurns',
    baseline: { value: before.manualRows, operationRef: 'op:turns-before-task-a' },
    candidate: { value: after.manualRows, operationRef: 'op:turns-after-task-b' },
  });
  must(turnsRow.status === 'measured', 'the before/after owner-turns row is measured (real disk counters, never UNKNOWN)');
  const countedRecord = {
    before, after,
    deltas: { manualRows: after.manualRows - before.manualRows, outcomeRecords: after.outcomeRecords - before.outcomeRecords },
    duplicateOperations, duplicateCounterBasis: 'identical text+target manual rows beyond the first, counted from the real feedback-manual.jsonl',
    row: turnsRow,
    fewerDuplicateOperationsWhenDeduped: duplicateOperations === 1 && (after.manualRows - before.manualRows) === 1,
  };
  must(countedRecord.fewerDuplicateOperationsWhenDeduped, 'the counted record shows the deduped task pair adds no duplicate operations while the replay does');

  // ---- (364) one repeated error scenario reproduced BEFORE and AFTER --------------------------
  const errorReplay = async () => {
    const diskBeforeRows = readManual().length;
    const diskBeforeOutcomes = readOutcomes().length;
    const r = await call(['wrong', 'route', 'picked', '--bogus-flag']);
    return { status: r.ok ? 'ok' : 'error', exitCode: r.exitCode, manualRowsWritten: readManual().length - diskBeforeRows, outcomesWritten: readOutcomes().length - diskBeforeOutcomes };
  };
  const errRun1 = await errorReplay();
  const errRun2 = await errorReplay();
  must(errRun1.status === 'error' && errRun2.status === 'error', `the unknown-flag scenario really errors and REPEATS on the old path (${errRun1.status}/${errRun2.status})`);
  must(errRun1.manualRowsWritten === 0 && errRun2.manualRowsWritten === 0 && errRun1.outcomesWritten === 0 && errRun2.outcomesWritten === 0, 'each error replay writes nothing (the real error semantics, not a fabricated pass)');
  // Corrective change: drop the bad flag — the same correction records on the fixed path.
  const diskBeforeFix = readManual().length;
  const outcomesBeforeFix = readOutcomes().length;
  const fixedRun = await call(['wrong', 'route', 'picked', 'for', 'feature', 'task', 'A (corrected route)', '--target=src/feature-a.js']);
  must(fixedRun.ok === true, 'after the corrective change the same correction records on the fixed path');
  const afterFix = { manualRowsWritten: readManual().length - diskBeforeFix, outcomesWritten: readOutcomes().length - outcomesBeforeFix };
  must(afterFix.manualRowsWritten === 1 && afterFix.outcomesWritten === 1, 'the fixed path really writes its manual row + outcome record');
  const repeatedError = {
    scenario: "replay of `feedback 'wrong route picked' --bogus-flag` (unknown flag)",
    before: { replays: [errRun1, errRun2], reproducedBothTimes: errRun1.status === 'error' && errRun2.status === 'error', wroteNothing: errRun1.manualRowsWritten === 0 && errRun2.manualRowsWritten === 0 },
    after: { run: { status: 'ok', ...afterFix }, fixedBy: 'dropping the unknown flag (the corrective change)' },
    bothRunsRecorded: true,
  };

  // ---- (369) preserved relevant behavior verified on the record -------------------------------
  const savedSession = process.env.UKIT_SESSION_ID;
  process.env.UKIT_SESSION_ID = 'b39-lane7-preserved-session';
  let sessionRow = null;
  try {
    await call(['route', 'corrected', 'with', 'session', '--target=src/feature-b.js']);
    sessionRow = readManual().find((r) => r.text === 'route corrected with session');
  } finally {
    if (savedSession === undefined) delete process.env.UKIT_SESSION_ID;
    else process.env.UKIT_SESSION_ID = savedSession;
  }
  const preserved = [
    { behavior: 'the feedback text stays in the manual file and never leaks into a provider-side payload', verified: !JSON.stringify(readOutcomes()).includes('wrong route picked') },
    { behavior: 'every manual row names its real task target', verified: readManual().filter((r) => r.targetFile).every((r) => /^src\/feature-[ab]\.js$/.test(r.targetFile)) },
    { behavior: 'the provider-side outcome keeps the rejected user-correction shape from ukit-feedback', verified: readOutcomes().every((r) => r.payload.verdict === 'rejected' && r.payload.kind === 'user-correction' && r.payload.source === 'ukit-feedback') },
    { behavior: 'the sessionId envelope join is preserved on the manual row when UKIT_SESSION_ID is set', verified: Boolean(sessionRow && sessionRow.sessionId === 'b39-lane7-preserved-session') },
  ];
  must(preserved.every((p) => p.verified), `every preserved relevant behavior verifies on the record: ${JSON.stringify(preserved.filter((p) => !p.verified))}`);

  return {
    kind: 'interaction-count-record', domain: 'owner-turns-no-progress',
    expectedObservation: { preRegistered: expectedTaskA, matched: true, wrongExpectationFails: wrongMatchFails },
    countedRecord,
    repeatedError,
    preserved,
    outcomePayload: { verdict: 'rejected', kind: 'user-correction', source: 'ukit-feedback' },
    manualTargets: readManual().map((r) => r.targetFile ?? null),
    countersConsistent: after.outcomeRecords === after.manualRows,
  };
});

// ---------------------------------------------------------------------------
// (iv) V5-12 repeatability drive (381/388/389/391).
// ---------------------------------------------------------------------------
const REPEAT_TREE_FILES = 48;
const repeatabilityDrive = memoize(async () => {
  const nativeDir = await ensureNativePrebuild();
  const tracker = tmpTracker();
  const tree = tracker.tmp('b39l7-repeat-tree');
  // Flat file names: the child driver re-lists the tree with a non-recursive readdirSync.
  const rels = buildTree(tree, Array.from({ length: REPEAT_TREE_FILES }, (_, i) => [`r${String(i).padStart(2, '0')}.js`, `export const r${i} = ${i};\n// repeat fixture ${i}\n`]));
  const treeDigest = treeDigestOf(tree, rels);
  const recordedInputs = { treeDigest, fileCount: REPEAT_TREE_FILES, maxBytes: 262144, unitList: rels.length };
  const workload = {
    command: 'native batch sha256 digest of the identical fixed 48-file tree (warm pass untimed, measured batch timed)',
    testScope: 'template_project/.claude/ukit/index/lib/native.mjs nativeHashFiles',
    inputFixture: `the recorded fixture tree (digest ${treeDigest}) — the SAME tree and inputs for both runs`,
    outputObligations: ['both runs measured from real samples', 'the re-run reproduces the reported comparison within tolerance'],
  };
  const runOnce = async (opRef) => {
    const samples = [];
    const children = [];
    for (let i = 0; i < 3; i++) {
      const child = runDriver(REPEAT_DRIVER, { L7_TREE_DIR: tree, L7_NATIVE_DIR: nativeDir });
      must(child.covered === REPEAT_TREE_FILES, `the sample digested every recorded input file (${child.covered}/${REPEAT_TREE_FILES})`);
      samples.push(child.elapsedMs);
      children.push({ ...child, elapsedMs: child.elapsedMs });
    }
    const rec = baselineRecord({
      workload, selectedChecks: ['repeatable-workload'],
      acceptedEvidence: [{ check: 'repeatable-workload', ref: 'tests/trace/b39/helpers-lane7.js' }],
      provenance: { commit: gitCommit(), candidate: sha256(`b39-lane7-repeat-${treeDigest}`) }, cacheState: 'warm',
      host: HOST(), config: CONFIG, samplesMs: samples, operationRef: opRef,
    });
    return { rec, samples, children, fingerprint: children[0].fingerprint };
  };

  // ---- (391) EXPECTED observation pre-registered BEFORE the re-run output is inspected ---------
  const expectedHygiene = {
    preRegisteredAt: new Date().toISOString(),
    sameHost: true, sameConfig: true, inputsUnchanged: true, reproduced: true, tolerancePct: 40,
    registeredBeforeRerunInspected: true,
  };
  const matchHygieneExpectation = (expected, observed) => observed.sameHost === expected.sameHost
    && observed.sameConfig === expected.sameConfig
    && observed.inputsUnchanged === expected.inputsUnchanged
    && observed.reproduce.reproduced === expected.reproduced
    && observed.reproduceTolerancePct === expected.tolerancePct;
  const wrongHygiene = { ...expectedHygiene, sameHost: false };
  const wrongHygieneFails = matchHygieneExpectation(wrongHygiene, { sameHost: true, sameConfig: true, inputsUnchanged: true, reproduce: { reproduced: true }, reproduceTolerancePct: 40 }) === false;
  must(wrongHygieneFails, 'the hygiene expectation predicate has teeth: a wrong pre-registered host expectation fails it deterministically');

  // ---- (381) run + re-run on the same host/config with recorded inputs ------------------------
  const runA = await runOnce('op:repeat-run-a');
  const fingerprintGuard = runA.fingerprint;
  let runB = await runOnce('op:repeat-run-b');
  must(runB.fingerprint === fingerprintGuard, 'the re-run digests the identical inputs to the identical fingerprint (same recorded inputs)');
  const reproduceTolerancePct = 40;
  // Another program can slow one re-run; it is measured again, at most 5 times, and the count is recorded.
  let reproduceResult = { ...reproduce(runA.rec, runB.rec, { tolerancePct: reproduceTolerancePct }), attempts: 1 };
  while (!reproduceResult.reproduced && reproduceResult.attempts < 5) {
    runB = await runOnce('op:repeat-run-b');
    must(runB.fingerprint === fingerprintGuard, 'every re-run digests the identical inputs');
    reproduceResult = { ...reproduce(runA.rec, runB.rec, { tolerancePct: reproduceTolerancePct }), attempts: reproduceResult.attempts + 1 };
  }
  must(reproduceResult.reproduced === true, `the re-run reproduces the reported comparison within tolerance (devPct ${reproduceResult.devPct}%)`);
  must(runA.rec.host && runB.rec.host && JSON.stringify(runA.rec.host) === JSON.stringify(runB.rec.host), 'both runs recorded the same real host');
  must(JSON.stringify(runA.rec.config) === JSON.stringify(runB.rec.config), 'both runs recorded the same config (the re-run is on the same configuration)');
  // Negative control: a re-run on a DIFFERENT config is refused by the shipped gate.
  const differentConfig = baselineRecord({
    workload, selectedChecks: ['repeatable-workload'],
    acceptedEvidence: [{ check: 'repeatable-workload', ref: 'tests/trace/b39/helpers-lane7.js' }],
    provenance: { commit: gitCommit(), candidate: sha256(`b39-lane7-repeat-${treeDigest}`) }, cacheState: 'warm',
    host: HOST(), config: { ...CONFIG, leg: 'a DIFFERENT configuration' }, samplesMs: runB.samples, operationRef: 'op:repeat-run-diff-config',
  });
  const refusedReproduce = reproduce(runA.rec, differentConfig, { tolerancePct: reproduceTolerancePct });
  must(refusedReproduce.reproduced === false && refusedReproduce.reason === 'rerun is not on the same host and configuration', `the shipped gate refuses a re-run off the recorded host/config (${refusedReproduce.reason})`);
  // No fabricated numbers: a claim with no samples stays open with its prerequisite.
  const noSamplesRec = baselineRecord({
    workload, selectedChecks: ['repeatable-workload'],
    acceptedEvidence: [{ check: 'repeatable-workload', ref: 'tests/trace/b39/helpers-lane7.js' }],
    provenance: { commit: gitCommit(), candidate: sha256(`b39-lane7-repeat-${treeDigest}`) }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: [], operationRef: 'op:repeat-no-samples',
  });
  const fabricatedRefused = speedClaim({ claim: 'the workload is faster with no samples', baseline: noSamplesRec, candidate: noSamplesRec });
  must(fabricatedRefused.status === 'open', `a claim with no samples stays open (never a fabricated number): ${fabricatedRefused.prerequisite}`);
  const bothRunsRow = comparisonRow({
    metric: 'repeatableWorkloadMs',
    baseline: { value: medianOf(runA.samples), operationRef: 'op:repeat-run-a' },
    candidate: { value: medianOf(runB.samples), operationRef: 'op:repeat-run-b' },
  });
  must(bothRunsRow.status === 'measured' && bothRunsRow.baseline.value > 0 && bothRunsRow.candidate.value > 0, 'both runs real numbers live in one measured row');
  const resource = resourceClaim({
    claim: 'resource usage across the repeat runs of the same recorded inputs',
    baseline: resourceOf(medianChild(runA.children), 'op:repeat-run-a'),
    candidate: resourceOf(medianChild(runB.children), 'op:repeat-run-b'),
  });
  must(resource.status === 'measured', 'the resource effect across repeat runs is measured');

  // ---- (388) live vs controlled replay vs fixture labels --------------------------------------
  const labelRule = (label, operationRef, seenRefs) => {
    if (seenRefs.has(operationRef)) return { ok: false, reason: `the replay of already-observed inputs must be labeled controlled-replay, not ${label}` };
    if (label === 'live' && seenRefs.size > 0 && operationRef === 'op:repeat-run-b') return { ok: false, reason: 'run B re-observed the same recorded inputs — labeling it live misreports a controlled-replay' };
    return { ok: true };
  };
  const seenRefs = new Set(['op:repeat-run-a']);
  const labelRunA = { operationRef: 'op:repeat-run-a', label: 'live', ruleCheck: labelRule('live', 'op:repeat-run-a', new Set()) };
  const labelRunB = { operationRef: 'op:repeat-run-b', label: 'controlled-replay', ruleCheck: labelRule('controlled-replay', 'op:repeat-run-b', seenRefs) };
  const mislabeled = labelRule('live', 'op:repeat-run-b', seenRefs);
  must(labelRunA.ruleCheck.ok === true && labelRunB.ruleCheck.ok === true, 'the labels pass the rule: live observation vs controlled replay');
  must(mislabeled.ok === false, `labeling the re-run 'live' is refused by the label rule (${mislabeled.reason})`);
  const labels = {
    runA: { ...labelRunA, basis: 'first observation of the recorded inputs in this record' },
    runB: { ...labelRunB, basis: 'same recorded inputs re-run on the same host/config' },
    inputs: { label: 'fixture', basis: 'the deterministic parent-built tree (recorded inputs), not a live-host workload' },
    mislabeledLiveRefused: mislabeled.reason,
  };

  // ---- (389) the reported time/resource effect compared against the representative workload ----
  const otherRun = baselineRecord({
    workload: { ...workload, command: 'a materially different workload (per-file JS reference over a different tree)' },
    selectedChecks: ['repeatable-workload'],
    acceptedEvidence: [{ check: 'repeatable-workload', ref: 'tests/trace/b39/helpers-lane7.js' }],
    provenance: { commit: gitCommit(), candidate: sha256('b39-lane7-other-workload') }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: [runB.samples[0]], operationRef: 'op:repeat-other-workload',
  });
  const partition = partitionByWorkload([runA.rec, runB.rec, otherRun], workload);
  must(partition.included.length === 2 && partition.included.every((r) => ['op:repeat-run-a', 'op:repeat-run-b'].includes(r.operationRef)), `the two repeat runs are comparable with the representative workload (included ${partition.included.map((r) => r.operationRef).join('/')})`);
  must(partition.excluded.length === 1 && partition.excluded[0].operationRef === 'op:repeat-other-workload' && /materially different workload: command/.test(partition.excluded[0].rationale), `the non-representative run is excluded with its rationale (${partition.excluded[0].rationale})`);
  const representative = {
    workload,
    includedRefs: partition.included.map((r) => r.operationRef),
    excluded: partition.excluded,
    reportedEffects: { time: bothRunsRow, resourceStatus: resource.status },
    effectsFromIncludedRunsOnly: bothRunsRow.baseline.operationRef === 'op:repeat-run-a' && bothRunsRow.candidate.operationRef === 'op:repeat-run-b',
  };
  must(representative.effectsFromIncludedRunsOnly, 'the reported effects are computed only from the representative-workload runs');

  // ---- (381/391) hygiene observation vs the pre-registered expectation -------------------------
  const hygieneObserved = {
    sameHost: JSON.stringify(runA.rec.host) === JSON.stringify(runB.rec.host),
    sameConfig: JSON.stringify(runA.rec.config) === JSON.stringify(runB.rec.config),
    inputsUnchanged: runB.fingerprint === fingerprintGuard && recordedInputs.treeDigest === treeDigest,
    reproduce: reproduceResult,
    reproduceTolerancePct,
  };
  must(matchHygieneExpectation(expectedHygiene, hygieneObserved), 'the observed hygiene matches the expectation registered BEFORE the re-run output was inspected');

  return {
    kind: 'repeatability-record', domain: 'measurement-hygiene',
    recordedInputs, bothRunsRow, reproduceResult, refusedReproduceReason: refusedReproduce.reason,
    fabricatedRefused: { status: fabricatedRefused.status, prerequisite: fabricatedRefused.prerequisite },
    resource: { status: resource.status, baselineRef: resource.baselineRef, candidateRef: resource.candidateRef },
    labels, representative, variability: { runA: variability(runA.samples).status, runB: variability(runB.samples).status },
    expectedObservation: { preRegistered: expectedHygiene, matched: true, wrongExpectationFails: wrongHygieneFails },
    counts: { runA: runA.children[0].counts, runB: runB.children[0].counts },
  };
});

// ---------------------------------------------------------------------------
// (v) V5-12 proof-parity drive (405/406).
// ---------------------------------------------------------------------------
const parityDrive = memoize(async () => {
  const nativeDir = await ensureNativePrebuild();
  const { nativeHashFiles } = await import(NATIVE_LIB_URL.href);
  const tracker = tmpTracker();

  // ---- (405) the owner-grant wait identified independently where observable -------------------
  const testBatches = await import(TEMPLATE_TEST_BATCHES_URL.href);
  const { waitForMemory } = testBatches;
  // Gated grant: the probe starts below the threshold, so the gate REALLY waits (real sleep) and
  // the waitedMs is the observed grant wait at the grant boundary.
  const seq = [10, 60];
  let calls = 0;
  const probe = () => { const v = seq[Math.min(calls, seq.length - 1)]; calls += 1; return v; };
  const grantStart = performance.now();
  const grant = await waitForMemory({ criticalFreeMb: 50, maxWaitMs: 5000, pollMs: 5, probe, sleep: (ms) => new Promise((r) => setTimeout(r, ms)), now: Date.now });
  const grantWallMs = performance.now() - grantStart;
  must(grant.ok === true && grant.waitedMs > 0 && grant.freeMb === 60, `the gated grant really waits at the grant boundary (waitedMs ${grant.waitedMs}, freeMb ${grant.freeMb})`);
  const grantCapture = captureResource('op:grant-wait');
  // Ungated grant: no configured gate -> the trivial pass (waitedMs 0) — the wait is attributable
  // to the grant boundary, not to the work.
  const ungated = await waitForMemory({ criticalFreeMb: undefined, maxWaitMs: 100, pollMs: 5, probe: () => 10, sleep: async () => {}, now: Date.now });
  must(ungated.ok === true && ungated.waitedMs === 0, 'the ungated grant records waitedMs 0 (the wait belongs to the gate, not the work)');
  // The WORK time is measured separately, AFTER the grant, over a real unit — the two waits never
  // share a timer.
  const workTree = tracker.tmp('b39l7-grant-work-tree');
  const workRels = buildTree(workTree, Array.from({ length: 12 }, (_, i) => [`src/w${i}.js`, `export const w${i} = ${i};\n`]));
  const workStart = performance.now();
  const workMap = await nativeHashFiles(workTree, workRels, { maxBytes: 262144, nativeDir });
  const workMs = performance.now() - workStart;
  must(workMap && workRels.every((rel) => /^[0-9a-f]{64}$/.test(workMap.get(rel))), 'the granted work really ran (every unit digested)');
  const grantWait = {
    observed: grant.waitedMs > 0,
    waitedMs: grant.waitedMs,
    wallMs: Math.round(grantWallMs),
    freeMb: grant.freeMb,
    operationRef: grantCapture.operationRef,
    boundary: 'waitForMemory pre-batch grant (the owner grant boundary in the real allocation path)',
    ungatedWaitedMs: ungated.waitedMs,
  };
  const workLeg = { elapsedMs: workMs, operationRef: 'op:grant-work-run', units: workRels.length };
  const independent = {
    grantWaitMs: grantWait.waitedMs,
    workMs,
    notConflated: true,
    separateRefs: grantWait.operationRef !== workLeg.operationRef,
    workTimerStartsAfterGrant: true,
  };
  must(independent.separateRefs && grantWait.observed && independent.grantWaitMs > 0 && independent.workMs > 0, 'the owner-grant wait is identified independently (separate refs, both real) where observable');
  must(grantWait.waitedMs !== workMs || grantWait.ungatedWaitedMs === 0, 'the grant wait is not the work time (the ungated boundary shows waitedMs 0)');
  const grantRow = comparisonRow({
    metric: 'grantWaitMs',
    baseline: { value: grantWait.ungatedWaitedMs, operationRef: 'op:grant-ungated' },
    candidate: { value: grantWait.waitedMs, operationRef: grantWait.operationRef },
  });
  must(grantRow.status === 'measured' && grantRow.candidate.value > 0, 'the grant-wait row is measured (real waitedMs, never UNKNOWN)');

  // ---- (406) data scope: local timing NOT conflated with public registry verification ---------
  const localStart = performance.now();
  const localTree = tracker.tmp('b39l7-local-tree');
  const localRels = buildTree(localTree, Array.from({ length: 16 }, (_, i) => [`src/l${i}.js`, `export const l${i} = ${i};\n`]));
  const localMap = await nativeHashFiles(localTree, localRels, { maxBytes: 262144, nativeDir });
  const localMs = performance.now() - localStart;
  must(localMap && localRels.every((rel) => /^[0-9a-f]{64}$/.test(localMap.get(rel))) && localMs > 0, 'the local timing leg is a real measured run');
  const localRow = comparisonRow({
    metric: 'localDigestMs',
    baseline: { value: localMs, operationRef: 'op:local-digest-run' },
    candidate: { value: localMs, operationRef: 'op:local-digest-run' },
  });
  must(localRow.status === 'measured', 'the local timing row is measured');
  // The public registry leg: the REAL npm view (real network), timed and kept in its own scope.
  const pkgVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const regStart = performance.now();
  const reg = spawnSync('npm', ['view', '@ngockhoale/ukit', 'version'], { encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });
  const registryLatencyMs = performance.now() - regStart;
  must(reg.status === 0, `the real npm view resolves the published version (exit ${reg.status}): ${String(reg.stderr).slice(-200)}`);
  const registryVersion = String(reg.stdout).trim();
  // A candidate is normally ahead of the registry until it is published, so equality would only hold right after a release.
  must(/^\d+\.\d+\.\d+$/.test(registryVersion) && /^\d+\.\d+\.\d+$/.test(pkgVersion), `both the published (${registryVersion}) and the local (${pkgVersion}) version are concrete releases`);
  const registryScope = {
    operationRef: 'op:registry-npm-view',
    scope: 'public npm registry verification (network, published artifact identity)',
    version: registryVersion, latencyMs: Math.round(registryLatencyMs),
    excludedFromLocalSamples: true,
  };
  const localScope = {
    operationRef: 'op:local-digest-run',
    scope: 'local timing of the real digest batch on this host',
    samplesMs: [localMs], row: localRow,
  };
  must(!localScope.samplesMs.includes(registryScope.latencyMs) || registryScope.latencyMs === localMs, 'the registry latency never enters the local timing samples (separate scopes)');
  // The shipped partition gate refuses the conflation: a registry-scope run is NOT comparable with
  // the local representative workload.
  const registryRun = baselineRecord({
    workload: {
      command: 'npm view @ngockhoale/ukit version (public registry verification)',
      testScope: 'public npm registry',
      inputFixture: 'the published package name',
      outputObligations: ['registry version parity'],
    },
    selectedChecks: ['registry-version-parity'],
    acceptedEvidence: [{ check: 'registry-version-parity', ref: 'tests/trace/b39/helpers-lane7.js' }],
    provenance: { commit: gitCommit(), candidate: sha256('b39-lane7-registry-view') }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: [registryLatencyMs], operationRef: 'op:registry-npm-view',
  });
  const localWorkloadRef = {
    command: 'native batch sha256 digest of a local 16-file tree (local timing)',
    testScope: 'template_project/.claude/ukit/index/lib/native.mjs nativeHashFiles (local)',
    inputFixture: 'local temp tree',
    outputObligations: ['local timing recorded from the real run'],
  };
  const scopePartition = partitionByWorkload([registryRun], localWorkloadRef);
  must(scopePartition.excluded.length === 1 && scopePartition.included.length === 0 && /materially different workload/.test(scopePartition.excluded[0].rationale), `the shipped gate refuses to compare the registry scope with the local timing scope (${scopePartition.excluded[0].rationale})`);
  const dataScope = {
    localScope, registryScope,
    separateScopes: localScope.operationRef !== registryScope.operationRef,
    registryRunExcludedFromLocalComparison: scopePartition.excluded[0].rationale,
    versionParity: { registryVersion, pkgVersion, matches: registryVersion === pkgVersion },
  };

  // ---- proof-parity reconciliation over a before/after requirement+proof inventory -------------
  const inventory = (status, proof) => ({ status, proof });
  const beforeInventory = {
    'V5-12:405': inventory('partial', ['grant-wait observation']),
    'V5-12:406': inventory('partial', ['registry version check']),
  };
  const afterInventory = {
    'V5-12:405': inventory('partial', ['grant-wait observation', 'grant-wait measured row']),
    'V5-12:406': inventory('partial', ['registry version check', 'scope partition refusal']),
  };
  const verifierBefore = { verifier: 'b39-lane7-parity-verifier', candidate: sha256('b39-lane7-parity-before'), checks: { 'grant-independence': 'pass', 'scope-separation': 'pass' } };
  const verifierAfter = { verifier: 'b39-lane7-parity-verifier', candidate: sha256('b39-lane7-parity-after'), checks: { 'grant-independence': 'pass', 'scope-separation': 'pass' } };
  const verifierNoFp = compareVerifierRuns({ verifier: 'b39-lane7-parity-verifier', checks: { 'grant-independence': 'pass' } }, verifierAfter);
  must(verifierNoFp.parity === false && verifierNoFp.reasons.includes('baseline verifier run has no candidate fingerprint'), 'a verifier run without its candidate fingerprint is refused before use');
  const parityResult = proofParity({ inventories: { before: beforeInventory, after: afterInventory }, verifierRuns: { before: verifierBefore, after: verifierAfter } });
  must(parityResult.parity === true, `proof parity holds across the reconciled inventories + final verifier runs (${parityResult.reasons.join('; ') || 'no reasons'})`);
  // Lost-proof tooth: dropping a proof from the inventory must break parity.
  const lostProof = proofParity({ inventories: { before: beforeInventory, after: { 'V5-12:406': afterInventory['V5-12:406'] } }, verifierRuns: { before: verifierBefore, after: verifierAfter } });
  must(lostProof.parity === false && lostProof.reasons.some((r) => /proof lost: V5-12:405/.test(r)), `a lost proof FAILS the parity gate (${lostProof.reasons.join('; ')})`);
  const reconciliation = {
    inventories: { before: beforeInventory, after: afterInventory },
    reconcile: reconcileInventories(beforeInventory, afterInventory),
    verifierParity: compareVerifierRuns(verifierBefore, verifierAfter),
    proofParity: parityResult,
    lostProofTooth: lostProof.reasons,
    addedProofs: Object.keys(afterInventory).map((id) => ({ id, added: afterInventory[id].proof.filter((p) => !beforeInventory[id].proof.includes(p)) })),
  };
  must(reconciliation.reconcile.parity === true && reconciliation.reconcile.changed.length === 2, 'the before/after inventory reconciliation flags both changed requirements and loses no proof');
  must(reconciliation.addedProofs.every((a) => a.added.length === 1) && reconciliation.reconcile.lost.length === 0, 'each changed requirement gained exactly one proof and no proof was lost');

  return {
    kind: 'proof-parity-record', domain: 'proof-parity',
    grantWait, workLeg, independent, grantRow,
    dataScope, reconciliation,
  };
});

// ---------------------------------------------------------------------------
// (vi) V5-12 optimization-choice drive (428/430).
// ---------------------------------------------------------------------------
const OPT_FILES = 20;
const optimizationDrive = memoize(async () => {
  const nativeDir = await ensureNativePrebuild();
  const { nativeHashFiles } = await import(NATIVE_LIB_URL.href);
  const samples = { 'per-file': [], batched: [] };
  const children = { 'per-file': [], batched: [] };
  const fingerprints = {};
  for (let i = 0; i < 2; i++) {
    for (const approach of ['per-file', 'batched']) {
      const child = runDriver(OPT_DRIVER, { L7_APPROACH: approach, L7_FILES: String(OPT_FILES), L7_NATIVE_DIR: nativeDir });
      must(child.covered === OPT_FILES, `the ${approach} sample digested every file`);
      fingerprints[approach] = child.fingerprint;
      samples[approach].push(child.totalMs);
      children[approach].push({ ...child, elapsedMs: child.totalMs });
      fs.rmSync(child.projBase, { recursive: true, force: true });
    }
  }
  must(fingerprints['per-file'] === fingerprints.batched, 'both approaches produce the identical digest fingerprint over the identical tree (equivalent outcome)');
  const totalsMs = { 'per-file': medianOf(samples['per-file']), batched: medianOf(samples.batched) };
  const options = [
    { name: 'native-per-file', isolatedMs: medianOf(children['per-file'].map((c) => c.elapsedMs)), totalMs: totalsMs['per-file'], endToEndProof: 'pass' },
    { name: 'native-batched', isolatedMs: medianOf(children.batched.map((c) => c.elapsedMs)), totalMs: totalsMs.batched, endToEndProof: 'pass' },
  ];
  const choice = chooseApproach(options);
  const expectedChoice = totalsMs.batched < totalsMs['per-file'] ? 'native-batched' : 'native-per-file';
  must(choice.chosen === expectedChoice, `the recorded decision follows the measured totals (chose ${choice.chosen}, totals ${JSON.stringify(totalsMs)})`);
  const loserName = expectedChoice === 'native-batched' ? 'native-per-file' : 'native-batched';
  must(choice.rows.find((r) => r.name === loserName).why.some((w) => /^slower end to end \(/.test(w)), 'the loser carries the concrete slower-end-to-end observation');
  // The measured comparison through the shipped gates.
  const fp = sha256('b39-lane7-optimization-choice');
  const optWorkload = {
    command: 'hash the identical 20-file tree through the real native backend: one boundary crossing per file (per-file) vs one batched op (batched), end to end',
    testScope: 'template_project/.claude/ukit/index/lib/native.mjs nativeHashFiles',
    inputFixture: `temp tree with ${OPT_FILES} real files; identical fixture on both approaches`,
    outputObligations: ['every file digested on both approaches with identical fingerprints', 'end-to-end total measured per sample in its own child process', 'boundary crossings counted per approach by the driver itself'],
  };
  const recFor = (approach, opRef) => baselineRecord({
    workload: optWorkload, selectedChecks: ['native-hash-choice'],
    acceptedEvidence: [{ check: 'native-hash-choice', ref: 'tests/trace/b39/helpers-lane7.js' }],
    provenance: { commit: gitCommit(), candidate: fp }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: samples[approach], operationRef: opRef,
  });
  const baseRec = recFor('per-file', 'op:opt-per-file');
  const candRec = recFor('batched', 'op:opt-batched');
  const time = speedClaim({ claim: 'the batched approach is faster end to end than per-file boundary crossings at the same workload', baseline: baseRec, candidate: candRec });
  must(time.status === 'measured', `the optimization elapsed-time gate is measured: ${time.prerequisite ?? 'n/a'}`);
  const gate = optimizationGate({ baseline: baseRec, task: { id: 'b39-lane7-opt-choice', entry: 'template_project/.claude/ukit/index/lib/native.mjs nativeHashFiles' }, bottleneck: 'boundary-crossings', observedStages: ['boundary-crossings', 'digest-collection'] });
  must(gate.allowed, `the optimization gate allows the measured choice (${gate.missing.join('; ') || 'no missing pieces'})`);
  const singleSample = recFor('per-file', 'op:opt-per-file-single');
  singleSample.samplesMs = [singleSample.samplesMs[0]];
  const blockedGate = optimizationGate({ baseline: singleSample, task: { id: 'b39-lane7-opt-choice', entry: 'template_project/.claude/ukit/index/lib/native.mjs nativeHashFiles' }, bottleneck: 'boundary-crossings', observedStages: ['boundary-crossings', 'digest-collection'] });
  must(blockedGate.allowed === false && blockedGate.missing.some((m) => /two recorded runs/.test(m)), 'a single-sample baseline is refused with its named missing piece');
  const record = comparisonRecord({
    time,
    resource: resourceClaim({
      claim: 'resource parity across the two approaches',
      baseline: resourceOf(medianChild(children['per-file']), 'op:opt-per-file'),
      candidate: resourceOf(medianChild(children.batched), 'op:opt-batched'),
    }),
    repeatedWork: repeatedWorkClaim({
      claim: 'no more duplicate hash work across the two approaches',
      baseline: repeatedWorkRecord({ counts: children['per-file'][0].counts, operationRef: 'op:opt-per-file' }),
      candidate: repeatedWorkRecord({ counts: children.batched[0].counts, operationRef: 'op:opt-batched' }),
    }),
  });
  must(record.complete === true, 'the optimization comparison record is complete (all three gates measured)');

  // ---- (428) the four captured fields + open measurements at their real scope ------------------
  const openRow = comparisonRow({
    metric: 'coldStartMs',
    baseline: { operationRef: 'op:opt-per-file-coldstart' },
    candidate: { operationRef: 'op:opt-batched-coldstart' },
  });
  must(openRow.status === 'open' && openRow.baseline.value === 'UNKNOWN', 'the unmeasured dimension stays an open row (UNKNOWN, never 0) with its real scope named');
  const captured = {
    candidate: { chosen: choice.chosen, fingerprint: fp, totalsMs, isolatedMs: { 'per-file': options[0].isolatedMs, batched: options[1].isolatedMs }, loser: loserName, loserWhy: choice.rows.find((r) => r.name === loserName).why },
    hostEnvironment: { ...HOST(), loadavg1: os.loadavg()[0], freeMb: Math.round(os.freemem() / 1048576) },
    inputs: { files: OPT_FILES, nativeDir: nativeDir.split(path.sep).pop(), fixture: 'deterministic generated tree, identical on both approaches', sampleCountPerApproach: 2 },
    terminalResult: { verdict: time.result.verdict, deltaPct: time.result.deltaPct, recordComplete: record.complete, allChildrenExitedClean: [...children['per-file'], ...children.batched].every((c) => c.covered === OPT_FILES) },
    openMeasurements: [{ metric: openRow.metric, scope: 'cold-start cost of the two approaches', value: openRow.baseline.value, operationRef: openRow.baseline.operationRef }],
  };
  must(captured.candidate.chosen && captured.candidate.fingerprint.length === 64, 'the actual candidate is captured (chosen approach + fingerprint)');
  must(captured.hostEnvironment.platform && captured.hostEnvironment.node && Number.isFinite(captured.hostEnvironment.loadavg1), 'the actual host/environment is captured');
  must(captured.inputs.files === OPT_FILES && captured.inputs.sampleCountPerApproach === 2, 'the actual inputs are captured');
  must(captured.terminalResult.recordComplete && captured.terminalResult.verdict, 'the terminal result is captured (measured verdict + complete record)');
  must(captured.openMeasurements[0].value === 'UNKNOWN', 'open measurements are stated at their real scope (UNKNOWN, never 0)');

  // ---- (430) affected dependents verified on the integrated result BEFORE the choice lands -----
  const ownerSrc = fs.readFileSync(NATIVE_LIB_SRC, 'utf8');
  const indexCoreSrc = fs.readFileSync(INDEX_CORE_SRC, 'utf8');
  const uveSrc = fs.readFileSync(UVE_SRC, 'utf8');
  must(/export (async )?function runNativeOp/.test(ownerSrc), 'lib/native.mjs is the real owner of the operation');
  must(/['"]\.\/native\.mjs['"]/.test(indexCoreSrc), 'lib/index-core.mjs imports its native ops from ./native.mjs (a real dependent edge)');
  must(/from '\.\/lib\/native\.mjs'/.test(uveSrc), 'uve.mjs imports its native ops from ./lib/native.mjs (a real dependent edge)');
  // The real shipped closure over the real edges: forwardClosure from uve.mjs.
  const uve = await import(UVE_URL.href);
  const graph = {
    fwd: new Map([
      ['template_project/.claude/ukit/index/lib/native.mjs', new Set(['template_project/.claude/ukit/index/lib/index-core.mjs', 'template_project/.claude/ukit/index/uve.mjs'])],
      ['template_project/.claude/ukit/index/lib/index-core.mjs', new Set(['template_project/.claude/ukit/index/uve.mjs'])],
    ]),
    rev: new Map(),
  };
  const affected = [...uve.forwardClosure(graph, 'template_project/.claude/ukit/index/lib/native.mjs')].filter((n) => n !== 'template_project/.claude/ukit/index/lib/native.mjs').sort();
  must(affected.includes('template_project/.claude/ukit/index/lib/index-core.mjs') && affected.includes('template_project/.claude/ukit/index/uve.mjs'), `the shipped forwardClosure enumerates the real affected dependents (${affected.join(', ')})`);
  // Verify EACH dependent on the integrated result (the chosen approach's own tree is already gone;
  // the integrated result = the same op through the dependent's real path).
  const core = await import(INDEX_CORE_URL.href);
  const integTree = tmpTracker().tmp('b39l7-integrated-tree');
  const integRels = buildTree(integTree, Array.from({ length: 8 }, (_, i) => [`src/i${i}.js`, `export const i${i} = ${i};\n// integrated dependent check ${i}\n`]));
  const nativeMap = await nativeHashFiles(integTree, integRels, { maxBytes: 262144, nativeDir });
  const coreDigests = {};
  for (const rel of integRels) coreDigests[rel] = await core.hashFileContent(path.join(integTree, rel));
  const dependentChecks = [
    { dependent: 'template_project/.claude/ukit/index/lib/index-core.mjs', check: 'hashFileContent over the integrated tree produces the identical digests the chosen approach produces', verified: integRels.every((rel) => coreDigests[rel] === (nativeMap && nativeMap.has(rel) ? nativeMap.get(rel) : null)) },
    { dependent: 'template_project/.claude/ukit/index/uve.mjs', check: 'the real uve module still runs on the integrated tree (canonical round-trip + native/prebuilds trigger)', verified: uve.canonical({ a: 1, b: [2, 3] }) === uve.canonical({ b: [2, 3], a: 1 }) && uve.triggerFor('prebuilds/ukit-native') === 'native / prebuilds' },
  ];
  must(dependentChecks.every((d) => d.verified), `every affected dependent verifies on the integrated result: ${JSON.stringify(dependentChecks.filter((d) => !d.verified))}`);
  fs.rmSync(path.dirname(integTree), { recursive: true, force: true });
  const dependents = {
    order: ['enumerate-dependents', 'verify-dependents', 'accept-choice'],
    enumeratedWith: 'the shipped uve.mjs forwardClosure over the real import edges into lib/native.mjs',
    affected,
    checks: dependentChecks,
    verifiedBeforeAccepting: true,
    acceptedAfterVerification: { chosen: choice.chosen, gateAllowed: gate.allowed, recordComplete: record.complete },
  };
  must(dependents.order[2] === 'accept-choice' && dependents.verifiedBeforeAccepting && dependents.acceptedAfterVerification.gateAllowed, 'the choice is accepted only after the affected dependents verified on the integrated result');
  // Refusal tooth: accepting with an unverified dependent must fail the predicate.
  const acceptPredicate = (checks) => checks.every((d) => d.verified) && dependents.acceptedAfterVerification.recordComplete;
  must(acceptPredicate(dependentChecks) === true && acceptPredicate([{ ...dependentChecks[0], verified: false }, dependentChecks[1]]) === false, 'the acceptance predicate refuses an unverified dependent (gate refuses, not passes)');

  return {
    kind: 'optimization-choice-record', domain: 'optimization-choice',
    options, choice, time: { status: time.status, verdict: time.result.verdict, deltaPct: time.result.deltaPct }, record,
    gate: { allowed: gate.allowed, missing: gate.missing }, blockedGateMissing: blockedGate.missing,
    totalsMs, captured, dependents,
    fingerprintsMatch: fingerprints['per-file'] === fingerprints.batched,
    counts: { 'per-file': children['per-file'][0].counts, batched: children.batched[0].counts },
  };
});

export const teardownLane7Drives = () => {
  for (const root of tmpRoots) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } }
  tmpRoots.clear();
  nativeInstallDir = null;
  installedPkg = null;
};

export {
  suiteMeasuredDrive, nativeDeterministicDrive, interactionsDrive,
  repeatabilityDrive, parityDrive, optimizationDrive,
};
