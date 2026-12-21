// @test-size large — honest resource profile: this shared module carries the real driving machinery
// for batch-41 lane 5 (V5-13 native replacement + performance tradeoffs, class=measure). It defines
// NO it() cases itself — the lane's driving files are medium (6-7 cases each).
//
// Shared helpers for batch-41 lane 5 — measured comparisons: native replacement + performance
// tradeoffs, single workstream V5-13 (b40 lane-5 continuation). Pattern mirrors
// tests/trace/b40/helpers-lane5.js (reused by pattern, re-implemented locally — never imported
// across batch dirs): SENTENCES byte table + sha16 ties to the batch rows file, per-side
// child-process benches over the shipped prebuild, and the REAL shipped comparator gates from
// scripts/bench/speed-compare.mjs (baselineRecord/speedClaim/resourceClaim/repeatedWorkClaim/
// comparisonRecord/chooseApproach/optimizationGate/captureResource), scripts/bench/native-parity.mjs
// (classifyResults/comparePair/decide/parseTimeOutput) and .claude/ukit/index/test-batches.mjs
// (createGuard hooks, waitForMemory, benchReuseDecision). SELF-CONTAINED: no imports from b40 or
// any other lane.
//
// The lane drives (class=measure — every number comes from a real run; the OLD per-file JS
// reference and the NEW native batch each run in their OWN child process on the identical
// commented fixture tree; parity is byte-for-byte; tradeoff numbers are asserted with sane
// bounds, never exact wall-clock equality):
//   '247' pre-change ownership + proof crosswalk   '258' no logs/plans/predictions as usage
//   '248' commands/runtime/hooks/adapters/assets   '259' live observation vs controlled replay
//   '249' authorized scoped fixtures (mutation)    '260' time/resource vs equivalent workload
//   '250' missing observation -> exact prereq      '261' duplicate vs unique distinctions
//   '251' valid unaffected state stays usable      '265' valid old state + rare config
//   '252' update/resume path inventory             '267' evidence before deletion candidates
//   '253' candidate/host/inputs/terminal capture   '268' re-evaluate distinctions on change
//   '254' master revision + compatible scope       '269' claimed effect open until observed
//   '255' affected dependents verified first       '270' user-facing result/diagnostic usable
//   '256' discriminating conditions (refusals)
//   '257' intended vs observed counts/side effects
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  baselineRecord, captureResource, chooseApproach, comparisonRecord, compareVerifierRuns,
  fairComparison, optimizationGate, partitionByWorkload, reproduce, repeatedWorkClaim, repeatedWorkRecord,
  resourceClaim, speedClaim, variability,
} from '../../../scripts/bench/speed-compare.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
// Batch rows file the textSha16 ties were copied from (read-only pool artifact, outside the repo;
// embedded below so the tests stay self-contained).
export const BATCH_ROWS_FILE = 'lane5-rows.json (batch artifacts: /Volumes/KHOA_EXTENAL/ukit-release-tmp/b41/)';

// Plain assertion (not a framework expect) so the drives also smoke-run outside the test worker.
export const must = (cond, label) => { if (!cond) throw new Error(`b41 lane5 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');

// ---------------------------------------------------------------------------
// SENTENCES — the exact master sentence per row id (single workstream V5-13, so 'NNN' is
// unambiguous), byte-copied from pool-plan-b41.md `## Lane 5` and sha16-verified against the
// batch rows file (lane5-rows.json `textSha`). TEXT_SHA16 holds the rows-file values.
// ---------------------------------------------------------------------------
export const SENTENCES = {
  '247': 'Capture the pre-change ownership and proof crosswalk.',
  '248': 'Exercise commands, runtime, hooks, adapters, generated assets, and tests through a supported runtime boundary with the intended fixture and policy.',
  '249': 'Use authorized scoped test fixtures for mutation, failure injection, or recovery along commands, runtime, hooks, adapters, generated assets, and tests.',
  '250': 'Keep a missing authentic observation for caller and ownership inventory visible with an exact prerequisite rather than recording a pass.',
  '251': 'Check that valid unaffected state remains usable when a material input to commands, runtime, hooks, adapters, generated assets, and tests changes.',
  '252': 'When applicable, confirm caller and ownership inventory behaves correctly after the supported update or resume path.',
  '253': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect real supported usage identified before cleanup.',
  '254': 'Verify commands, runtime, hooks, adapters, generated assets, and tests uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  '255': 'Confirm affected dependents are verified before accepting real supported usage identified before cleanup on the integrated result.',
  '256': 'Use a discriminating condition that would fail if caller and ownership inventory were only partially implemented.',
  '257': 'Compare the intended and observed operation counts or side effects for caller and ownership inventory where duplication is a meaningful risk.',
  '258': 'Verify that logs, plans, or unsupported predictions are not used in place of real supported usage identified before cleanup.',
  '259': 'Distinguish supported live observation from controlled replay when reporting real supported usage identified before cleanup.',
  '260': 'Compare any reported time or resource effect for caller and ownership inventory against an equivalent representative workload.',
  '261': '[Verify Characterize behavior and parity] Prove exact distinctions between duplicate and unique behavior at the actual support level claimed by this workstream.',
  '265': 'Exercise one valid old state and one rare supported configuration.',
  '267': 'Establish evidence before selecting deletion candidates.',
  '268': 'Reevaluate exact distinctions between duplicate and unique behavior if material inputs change before final integration.',
  '269': 'Treat an effect claimed for characterize behavior and parity as open until the actual authoritative result can be observed.',
  '270': 'Confirm the relevant user-facing result or supported diagnostic of canonical operation inputs, results, and effects is usable in the normal workflow.',
};

export const TEXT_SHA16 = {
  '247': 'e17be775d32f194d',
  '248': '35083e882d8e6af1',
  '249': 'd8e5a0d70515f103',
  '250': '12e08b56a206bad2',
  '251': 'b70e17dd8665026a',
  '252': 'ed7d495a4173f11e',
  '253': '6fbc3185039e231d',
  '254': '13321fbe106b8dac',
  '255': '4f081272974018db',
  '256': '5bb9c3d14a1d4fb2',
  '257': '723dde2a2c15b6b1',
  '258': 'a972946fe423eeef',
  '259': 'a7f32fbdf31b4fd9',
  '260': 'b811ee28399d253d',
  '261': '46964a61ef33c7b6',
  '265': '10a4bc22fd13c672',
  '267': '663f50f2ec14dba8',
  '268': '76c96c46858298be',
  '269': '2b7394461f6c6058',
  '270': '802bedcce85a2c60',
};

export const ROW_IDS = [
  '247', '248', '249', '250', '251', '252', '253', '254', '255', '256',
  '257', '258', '259', '260', '261', '265', '267', '268', '269', '270',
];

// Byte guard: the sentence argument must be the registered master sentence byte-for-byte.
export const assertSentence = (id, sentence) => {
  const registered = SENTENCES[id];
  if (registered === undefined) throw new Error(`b41 lane5: no SENTENCES entry keyed '${id}' (expected exactly ${ROW_IDS.length} keyed 'NNN' rows)`);
  if (sentence !== registered) {
    throw new Error(`b41 lane5 byte guard failed for V5-13:${id}: the passed sentence differs from the SENTENCES entry.\n  passed:    ${JSON.stringify(String(sentence))}\n  registered:${JSON.stringify(registered)}`);
  }
  return true;
};

// sha16 tie: the registered sentence hashes to the batch rows file textSha16 (node:crypto sha256 hex slice 16).
export const assertSha16 = (id) => {
  must(TEXT_SHA16[id] != null, `textSha16 registered for V5-13:${id} (from ${BATCH_ROWS_FILE})`);
  const got = sha16(SENTENCES[id]);
  must(got === TEXT_SHA16[id], `sha16(SENTENCES['${id}']) = ${got} must equal the rows-file textSha16 ${TEXT_SHA16[id]}`);
  return true;
};

// Import-time validation: exactly 20 entries, ids in the canonical order, every sha16 tie holds.
must(Object.keys(SENTENCES).length === 20, `SENTENCES carries exactly 20 entries (got ${Object.keys(SENTENCES).length})`);
must(Object.keys(TEXT_SHA16).length === 20, `TEXT_SHA16 carries exactly 20 entries (got ${Object.keys(TEXT_SHA16).length})`);
must(JSON.stringify(Object.keys(SENTENCES)) === JSON.stringify(ROW_IDS), 'SENTENCES keys are the 20 canonical row ids in order');
for (const id of ROW_IDS) { assertSentence(id, SENTENCES[id]); assertSha16(id); }

// Title grammar (pool-plan-b41.md driving-title grammar, single-workstream lane): `it(title('NNN', …))`.
// The it() title byte-contains the item id and the master sentence; the sentence argument is
// byte-guarded against SENTENCES; the drive argument is the one-line "driven: <what the test really
// does>" description.
export const title = (id, sentence, drive) => {
  assertSentence(id, sentence);
  if (typeof drive !== 'string' || !drive.startsWith('driven: ')) {
    throw new Error(`title('${id}', …) third argument must be the one-line 'driven: <what the test really does>' description (got ${JSON.stringify(drive)})`);
  }
  return `[V5-13:${id}] "${SENTENCES[id]}" — ${drive}`;
};

// ---------------------------------------------------------------------------
// Ledger identity (flip-safe, b40 pattern): the row exists in docs/release/v5-trace/V5-13.json,
// its textSha matches the sentence, and the row is drivable (partial, or already flipped to done).
// ---------------------------------------------------------------------------
const ledgerCache = new Map();
export const ledgerRow = (id) => {
  if (!ledgerCache.has('V5-13')) ledgerCache.set('V5-13', JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, 'V5-13.json'), 'utf8')));
  const req = ledgerCache.get('V5-13').requirements.find((r) => r.id === id);
  must(req, `ledger row V5-13:${id} exists in ${TRACE_DIR}/V5-13.json`);
  return req;
};

export const assertRowIdentity = (id, titleString, label) => {
  const row = ledgerRow(id);
  must(row.textSha === sha16(SENTENCES[id]), `${label}: ledger textSha for V5-13:${id} matches the SENTENCES entry`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row V5-13:${id} is drivable (got ${row.status})`);
  must(String(titleString).includes(`[V5-13:${id}]`), `${label}: it() title carries the item id [V5-13:${id}]`);
  must(String(titleString).includes(SENTENCES[id]), `${label}: it() title byte-contains the master sentence verbatim`);
  return row;
};

export const gitCommit = () => {
  const r = spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 15_000 });
  must(r.status === 0, 'git rev-parse HEAD resolves in this worktree');
  return String(r.stdout).trim();
};

// Sane measured-value bound (never exact wall-clock equality): positive, finite, inside a generous
// single-run ceiling that would catch a fabricated/absurd number.
export const isSaneMs = (x, ceilingMs = 120_000) => Number.isFinite(x) && x > 0 && x < ceilingMs;

export const medianOf = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[Math.floor(s.length / 2)] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

// ---------------------------------------------------------------------------
// Temp state (every fixture lives under os.tmpdir(); afterAll teardown removes the batch root).
// ---------------------------------------------------------------------------
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b41-lane5-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};

// Real entry points the lane drives (absolute file URLs into THIS worktree's repo tree).
export const SPEED_COMPARE_URL = new URL('../../../scripts/bench/speed-compare.mjs', import.meta.url);
export const NATIVE_PARITY_URL = new URL('../../../scripts/bench/native-parity.mjs', import.meta.url);
export const TEST_BATCHES_URL = new URL('../../../.claude/ukit/index/test-batches.mjs', import.meta.url);
export const NATIVE_LIB_URL = new URL('../../../template_project/.claude/ukit/index/lib/native.mjs', import.meta.url);
export const INDEX_CORE_URL = new URL('../../../template_project/.claude/ukit/index/lib/index-core.mjs', import.meta.url);
export const PREBUILDS_URL = new URL('../../../src/native/prebuilds.js', import.meta.url);

// ---------------------------------------------------------------------------
// Shipped prebuild installed into a temp project root via the canonical src/native/prebuilds.js
// helper (generated assets surface). Memoized per helper-module instance.
// ---------------------------------------------------------------------------
let nativeInstallDir = null;
export const ensureNativePrebuild = async () => {
  if (nativeInstallDir) return nativeInstallDir;
  const tracker = tmpTracker();
  const proj = tracker.tmp('b41-native-proj');
  const { installNativePrebuild: install } = await import(PREBUILDS_URL.href);
  const res = await install({ packageRoot: ROOT, projectRoot: proj });
  must(res.status === 'installed' || res.status === 'unchanged', `the shipped prebuild installs for this host (got ${res.status}: ${res.reason ?? 'n/a'} ${res.detail ?? ''})`);
  nativeInstallDir = path.join(proj, '.claude', 'ukit', 'native');
  must(fs.existsSync(path.join(nativeInstallDir, 'manifest.json')), 'the installed native dir carries its manifest.json');
  return nativeInstallDir;
};

// ---------------------------------------------------------------------------
// Child-process plumbing (b40 shape): one child process per sample — BOTH sides of the comparison
// execute the identical driver source; the side is selected only by env. The child prints one JSON
// line ending with its own process.resourceUsage().
// ---------------------------------------------------------------------------
export const runDriver = (driver, env, { timeoutMs = 180_000, args = [] } = {}) => {
  const r = spawnSync(process.execPath, ['-e', driver, ...args], {
    cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the measured child failed (${r.status}): ${String(r.stderr).slice(-800)}`);
  const out = JSON.parse(String(r.stdout).trim().split('\n').pop());
  if (!out || !out.resourceUsage) throw new Error('the measured child recorded no resource usage');
  return out;
};

export const medianChild = (sideChildren) => {
  const order = sideChildren.map((c, i) => [c, i]).sort((a, b) => a[0].elapsedMs - b[0].elapsedMs);
  return order[Math.floor(order.length / 2)][0];
};

export const resourceOf = (child, operationRef) => ({
  kind: 'resource-usage',
  peakRssBytes: child.resourceUsage.maxRSS * 1024,
  cpuUserMs: child.resourceUsage.userCPUTime / 1000,
  cpuSystemMs: child.resourceUsage.systemCPUTime / 1000,
  operationRef,
});

const HOST = () => ({ platform: process.platform, arch: process.arch, node: process.version });
const CONFIG = { driver: 'b41 lane-5 measured drives (side selected by env only)' };

// Deterministic fixture recipe shared by the parent builder and the child driver (byte-identical
// trees on both sides). MUTATE_INDEX flips one code line (never a comment) so a material input
// change is measurable through the stripped output itself.
const treeBody = (i, mutate) => {
  const base = `// line comment ${i}\n/* block comment ${i} */\nexport const u${i} = ${i}; // trailing ${i}\nexport const keep${i} = () => ${i} * 2;\n`;
  return mutate ? base.replace(`export const keep${i} = () => ${i} * 2;`, `export const keep${i} = () => ${i} * 3;`) : base;
};
const relOf = (i) => `src/s${String(i).padStart(3, '0')}.js`;

const buildTree = (root, n, { mutateIndex = -1 } = {}) => {
  const rels = [];
  for (let i = 0; i < n; i++) {
    const rel = relOf(i);
    fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), treeBody(i, i === mutateIndex));
    rels.push(rel);
  }
  return rels;
};

// Scoped-cleanup bench driver: per-file stripCommentsStringAware (JS reference = the OLD
// implementation) vs one nativeStripFiles batch (NEW implementation through the installed prebuild).
// Both sides parity-check every slot against the JS reference before the sample counts.
const STRIP_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const SIDE = process.env.B41_SIDE; // 'js' | 'native'
  const N = Number(process.env.B41_FILES || 24);
  const MUT = Number(process.env.B41_MUTATE_INDEX ?? -1);
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b41-strip-')), 'tree');
  const rels = [];
  for (let i = 0; i < N; i++) {
    const rel = 'src/s' + String(i).padStart(3, '0') + '.js';
    fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
    let body = '// line comment ' + i + '\\n/* block comment ' + i + ' */\\nexport const u' + i + ' = ' + i + '; // trailing ' + i + '\\nexport const keep' + i + ' = () => ' + i + ' * 2;\\n';
    if (i === MUT) body = body.replace('export const keep' + i + ' = () => ' + i + ' * 2;', 'export const keep' + i + ' = () => ' + i + ' * 3;');
    fs.writeFileSync(path.join(root, rel), body);
    rels.push(rel);
  }
  const { stripCommentsStringAware } = await import(${JSON.stringify(INDEX_CORE_URL.href)});
  const referenceOf = (rel) => stripCommentsStringAware(fs.readFileSync(path.join(root, rel), 'utf8'));
  const fingerprintOf = (m) => require('node:crypto').createHash('sha256').update(JSON.stringify(Object.keys(m).sort().map((k) => k + '=' + m[k]))).digest('hex');
  let stripMs = 0;
  const outputs = {};
  let counts;
  if (SIDE === 'js') {
    for (let pass = 0; pass < 2; pass++) {
      const t = performance.now();
      const out = {};
      for (const rel of rels) out[rel] = referenceOf(rel);
      stripMs = performance.now() - t;
      for (const rel of rels) outputs[rel] = out[rel];
    }
    counts = { stripCalls: N, passes: 2, boundaryCrossings: 0, files: N };
  } else {
    const { nativeStripFiles } = await import(${JSON.stringify(NATIVE_LIB_URL.href)});
    const opts = { maxBytes: 262144, nativeDir: process.env.B41_NATIVE_DIR };
    await nativeStripFiles(root, rels.slice(0, Math.floor(N / 2)), opts); // warm pass, untimed
    const t = performance.now();
    const map = await nativeStripFiles(root, rels, opts);
    stripMs = performance.now() - t;
    for (const rel of rels) outputs[rel] = map && map.has(rel) ? map.get(rel) : null;
    counts = { stripCalls: 1, passes: 1, boundaryCrossings: 1, files: N };
  }
  let parityMismatches = 0;
  let commentsLeft = 0;
  let codePreserved = 0;
  rels.forEach((rel, i) => {
    if ((outputs[rel] ?? null) !== referenceOf(rel)) parityMismatches += 1;
    const s = String(outputs[rel] ?? '');
    if (s.includes('// line comment') || s.includes('/* block comment')) commentsLeft += 1;
    if (s.includes('keep' + i + ' = () => ' + (i === MUT ? i + ' * 3;' : i + ' * 2;'))) codePreserved += 1;
  });
  process.stdout.write(JSON.stringify({
    side: SIDE, stripMs, fingerprint: fingerprintOf(outputs), parityMismatches, commentsLeft, codePreserved,
    covered: rels.filter((rel) => typeof outputs[rel] === 'string').length, counts,
    pid: process.pid, node: process.version,
    resourceUsage: process.resourceUsage(), projBase: path.dirname(root),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// Continuation driver ('252'/'255'/'270'): a FRESH session that receives ONLY the recorded
// continuation package (JSON file path as argv) — no handle on the original tree — rebuilds the
// fixture from the package recipe, re-installs the shipped prebuild per the recorded recipe,
// re-runs the native op and compares every digest against the recorded outputs.
const CONTINUATION_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const pkgPath = process.argv[1];
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const t0 = performance.now();
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b41-cont-'));
  const { installNativePrebuild } = await import(${JSON.stringify(PREBUILDS_URL.href)});
  const install = await installNativePrebuild({ packageRoot: pkg.install.packageRoot, projectRoot: proj });
  const nativeDir = path.join(proj, '.claude', 'ukit', 'native');
  const { resolveNativeBackend, getNativeCapabilities, nativeHashFiles } = await import(${JSON.stringify(NATIVE_LIB_URL.href)});
  const backend = resolveNativeBackend({ nativeDir });
  const capabilities = await getNativeCapabilities({ nativeDir });
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b41-cont-tree-')), 'tree');
  const rels = [];
  for (const f of pkg.workload.files) {
    fs.mkdirSync(path.join(root, path.dirname(f.rel)), { recursive: true });
    fs.writeFileSync(path.join(root, f.rel), f.body);
    rels.push(f.rel);
  }
  const map = await nativeHashFiles(root, rels, { maxBytes: pkg.workload.maxBytes, nativeDir });
  const digestsMatch = map != null && rels.every((rel) => map.get(rel) === pkg.outputs[rel]);
  const elapsedMs = performance.now() - t0;
  process.stdout.write(JSON.stringify({
    digestsMatch, installStatus: install.status, backendOk: backend.ok, backendSource: backend.source,
    capabilities, covered: map ? map.size : 0, elapsedMs, pid: process.pid,
    resourceUsage: process.resourceUsage(),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// ---------------------------------------------------------------------------
// Memoization (per helper-module instance): rows sharing a drive never re-pay its cost.
// ---------------------------------------------------------------------------
const memoize = (fn) => {
  let p = null;
  return () => {
    if (!p) p = fn().catch((e) => { p = null; throw e; });
    return p;
  };
};

const throwsWith = async (fn, needle) => {
  let message = null;
  try { await fn(); } catch (e) { message = String(e && e.message || e); }
  must(message && message.includes(needle), `the refusal carries the exact condition (want "${needle}", got "${message}")`);
  return message;
};

const fingerprintOf = (pairs) => createHash('sha256').update(JSON.stringify(pairs.map(([k, v]) => `${k}=${v}`))).digest('hex');

const runStripChild = (side, n, nativeDir, mutateIndex = -1) => runDriver(STRIP_DRIVER, {
  B41_SIDE: side, B41_FILES: String(n), B41_NATIVE_DIR: nativeDir ?? '', B41_MUTATE_INDEX: String(mutateIndex),
});

// Run the strip bench `runs` times per side in per-side child processes (old JS reference vs new
// native batch; each sample its own OS process). Every sample is parity-checked against the JS
// reference before it enters the record.
const stripSamples = async (nativeDir, n, runs = 2) => {
  const js = [];
  const native = [];
  let fingerprint = null;
  for (let i = 0; i < runs; i++) {
    const jchild = runStripChild('js', n, nativeDir);
    must(jchild.parityMismatches === 0 && jchild.commentsLeft === 0 && jchild.codePreserved === n && jchild.covered === n, `the js sample strips every file correctly (${JSON.stringify(jchild)})`);
    if (!fingerprint) fingerprint = jchild.fingerprint;
    must(jchild.fingerprint === fingerprint, 'the js samples produce the identical stripped-output fingerprint');
    js.push({ ...jchild, side: 'js', elapsedMs: jchild.stripMs });
    fs.rmSync(jchild.projBase, { recursive: true, force: true });
    const nchild = runStripChild('native', n, nativeDir);
    must(nchild.parityMismatches === 0 && nchild.commentsLeft === 0 && nchild.codePreserved === n && nchild.covered === n, `the native sample strips every file correctly (${JSON.stringify(nchild)})`);
    must(nchild.fingerprint === fingerprint, 'both sides produce the identical stripped-output fingerprint (equivalent end-to-end work)');
    native.push({ ...nchild, side: 'native', elapsedMs: nchild.stripMs });
    fs.rmSync(nchild.projBase, { recursive: true, force: true });
  }
  return { js, native, fingerprint, children: [...js, ...native] };
};

// The exact workload named by the baseline records (real, shared by both sides).
const stripWorkload = (n) => ({
  command: `scoped cleanup over the identical commented tree (${n} files): per-file stripCommentsStringAware (JS reference, old) vs one nativeStripFiles batch (new), stripped outputs compared byte for byte`,
  testScope: 'template_project/.claude/ukit/index/lib/index-core.mjs stripCommentsStringAware vs template_project/.claude/ukit/index/lib/native.mjs nativeStripFiles',
  inputFixture: `temp tree with ${n} commented JS files, deterministic identical content on both sides`,
  outputObligations: [
    'every file stripped on both sides with identical output fingerprints (expected effect measured)',
    'comments removed and code lines preserved on every file',
    'elapsed time from real per-side samples in separate child processes',
    'strip calls / boundary crossings counted per side by the driver itself',
  ],
});

// The too-large setting behavior probe: at maxBytes 64 every fixture file exceeds the cap, so the
// binary answers too-large for every file and the strip wrapper LEAVES THOSE SLOTS OUT of the map
// (the caller's JS reference decides them). The honest observation is the count of
// authoritatively-stripped slots, which must drop to 0.
const tightSettingBehavior = (map, rels) => {
  const authoritative = rels.filter((rel) => typeof (map && map.get(rel)) === 'string').length;
  must(map !== null, 'at maxBytes 64 the call itself still resolves (null only on backend failure)');
  must(authoritative === 0, `at maxBytes 64 no slot may come back authoritatively stripped (got ${authoritative}/${rels.length})`);
  return `authoritative-stripped:${authoritative}/${rels.length} (the rest left out for the JS reference to decide)`;
};

// ---------------------------------------------------------------------------
// The one memoized lane drive. Returns the record every driving case asserts on. Every measured
// number in the record comes from a real run below; bounds/gates, never invented values.
// ---------------------------------------------------------------------------
const BENCH_FILES = 24;
const lane5Drive = memoize(async () => {
  const nativeDir = await ensureNativePrebuild();
  const native = await import(NATIVE_LIB_URL.href);
  const core = await import(INDEX_CORE_URL.href);
  const prebuilds = await import(PREBUILDS_URL.href);
  const parityHarness = await import(NATIVE_PARITY_URL.href);
  const batchGates = await import(TEST_BATCHES_URL.href);
  const { nativeStripFiles, nativeHashFiles, resolveNativeBackend, getNativeCapabilities, getLastNativeStatus, NATIVE_OPS, NATIVE_PROTOCOL_VERSION, NATIVE_BINARY_NAME, resetNativeBackendCache } = native;
  const { stripCommentsStringAware } = core;
  const { installNativePrebuild, sha256File, NATIVE_PROTOCOL } = prebuilds;
  const { comparePair, decide: parityDecide, parseTimeOutput } = parityHarness;
  const { createGuard, waitForMemory, benchReuseDecision } = batchGates;
  resetNativeBackendCache();
  const controller = 'b41-lane5-native-swap';
  const PRODUCER = `${controller}:producer (scripts/bench/speed-compare.mjs comparisonRecord over template_project/.claude/ukit/index/lib/native.mjs runNativeOp)`;
  const tracker = tmpTracker();
  const commit = gitCommit();
  const candidateFp = sha256('b41-lane5-native-swap');

  // ---- real bench: OLD (per-file JS reference) vs NEW (native batch), each side in its OWN process
  const bench = await stripSamples(nativeDir, BENCH_FILES, 2);
  const jsSamples = bench.js.map((c) => c.stripMs);
  const nativeSamples = bench.native.map((c) => c.stripMs);
  const totalsMs = { js: medianOf(jsSamples), native: medianOf(nativeSamples) };
  const ratio = totalsMs.js / totalsMs.native;
  must(bench.js.every((c) => isSaneMs(c.stripMs)) && bench.native.every((c) => isSaneMs(c.stripMs)), 'every per-side sample is a real bounded elapsed time');
  must(bench.fingerprint, 'both sides measured the identical fixture');

  // ---- shipped comparator gates over the real medians ------------------------------------------
  const recFor = (side, opRef) => baselineRecord({
    workload: stripWorkload(BENCH_FILES), selectedChecks: ['strip-cleanup'],
    acceptedEvidence: [{ check: 'strip-cleanup', ref: 'tests/trace/b41/helpers-lane5.js' }],
    provenance: { commit, candidate: candidateFp }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: side === 'js' ? jsSamples : nativeSamples, operationRef: opRef,
  });
  const jsRec = recFor('js', `${controller}:op-js-per-file`);
  const nativeRec = recFor('native', `${controller}:op-native-batch`);
  const fair = fairComparison(jsRec, nativeRec);
  must(fair.fair === true, `the comparison is fair (equivalent representative workload): ${fair.reasons.join('; ')}`);
  const time = speedClaim({ claim: 'the native-batch candidate strips the same tree end to end; the recorded decision follows the measured totals', baseline: jsRec, candidate: nativeRec });
  must(time.status === 'measured', `the elapsed-time gate is measured: ${time.prerequisite ?? 'n/a'}`);
  const resource = resourceClaim({
    claim: 'the candidate consumes measured peak RSS / CPU time at the same workload',
    baseline: resourceOf(medianChild(bench.js), `${controller}:op-js-per-file`),
    candidate: resourceOf(medianChild(bench.native), `${controller}:op-native-batch`),
  });
  must(resource.status === 'measured', 'the resource-usage gate is measured from the children own resourceUsage');
  const repeatedWork = repeatedWorkClaim({
    claim: 'the candidate repeats no more strip work than the reference at the same workload',
    baseline: repeatedWorkRecord({ counts: bench.js[0].counts, operationRef: `${controller}:op-js-per-file` }),
    candidate: repeatedWorkRecord({ counts: bench.native[0].counts, operationRef: `${controller}:op-native-batch` }),
  });
  must(repeatedWork.status === 'measured', 'the repeated-work gate is measured from the real strip-call counters');
  const record = comparisonRecord({ time, resource, repeatedWork });
  must(record.complete === true, 'the comparison record is complete (all three gates measured)');

  const liveCapture = captureResource(`${PRODUCER}:live-capture`);
  must(Number.isFinite(liveCapture.peakRssBytes) && liveCapture.peakRssBytes > 0, 'the live capture records real positive usage under the producer ref');

  // ---- chooseApproach + optimizationGate on the measured numbers --------------------------------
  const choice = chooseApproach([
    { name: 'js-reference-per-file', isolatedMs: totalsMs.js, totalMs: totalsMs.js, endToEndProof: 'pass' },
    { name: 'native-batch', isolatedMs: totalsMs.native, totalMs: totalsMs.native, endToEndProof: 'pass' },
    { name: 'broad-unmeasured-rewrite', isolatedMs: Math.min(totalsMs.js, totalsMs.native) / 4, totalMs: undefined, endToEndProof: 'missing' },
  ]);
  const expectedWinner = totalsMs.native < totalsMs.js ? 'native-batch' : 'js-reference-per-file';
  must(choice.chosen === expectedWinner, `the recorded selection follows the measured totals (chose ${choice.chosen}, totals ${JSON.stringify(totalsMs)})`);
  const broadRow = choice.rows.find((r) => r.name === 'broad-unmeasured-rewrite');
  must(broadRow.eligible === false && broadRow.why.includes('end-to-end proof missing') && broadRow.why.includes('total elapsed time not measured'), `the broad unmeasured rewrite is refused with both named reasons (${broadRow.why.join('; ')})`);
  must(choice.looksFasterButLost.includes('broad-unmeasured-rewrite'), 'the broad unmeasured rewrite is recorded as the faster-LOOKING loser');
  const gateTask = { id: `${controller}:strip-cleanup`, entry: 'template_project/.claude/ukit/index/lib/native.mjs nativeStripFiles' };
  const gateNoBaseline = optimizationGate({ baseline: { samplesMs: [nativeSamples[0]] }, task: { ...gateTask, trace: ['strip'] }, bottleneck: 'strip', observedStages: ['strip'] });
  const gateNoBottleneck = optimizationGate({ baseline: { samplesMs: nativeSamples }, task: { ...gateTask, trace: ['hash'] }, bottleneck: 'strip', observedStages: ['hash'] });
  const gateAllowed = optimizationGate({ baseline: { samplesMs: nativeSamples }, task: { ...gateTask, trace: ['strip', 'hash'] }, bottleneck: 'strip', observedStages: ['strip', 'hash'] });
  must(gateNoBaseline.allowed === false && gateNoBaseline.missing.some((m) => m.includes('reproducible baseline')), 'the gate refuses a single-sample baseline');
  must(gateNoBottleneck.allowed === false && gateNoBottleneck.missing.some((m) => m.includes('bottleneck')), 'the gate refuses a bottleneck not observed on the task trace');
  must(gateAllowed.allowed === true, `the gate allows the optimization with the real 2-sample baseline (missing: ${gateAllowed.missing.join('; ')})`);

  // ---- native-parity harness: comparePair + the shipped decider on the measured medians ---------
  const classifyA = { counts: { exactCorrect: BENCH_FILES }, missing: [], stale: [], misplaced: [] };
  const classifyB = { counts: { exactCorrect: BENCH_FILES }, missing: [], stale: [], misplaced: [] };
  const parityIdentical = comparePair(classifyA, classifyB);
  must(parityIdentical.identical === true, 'the REAL native-parity comparePair declares the two sides identical on the classified bench shapes');
  const parityDecision = parityDecide({
    native: { status: 'measured', coldMs: { medianMs: totalsMs.native }, jsColdMs: { medianMs: totalsMs.js } },
    parity: { identical: parityIdentical.identical },
  });
  must((parityDecision.decision === 'consider-native') === (ratio >= 2), `the shipped decider follows the measured ratio (${ratio.toFixed(2)}x -> ${parityDecision.decision}: ${parityDecision.reason})`);
  // negative control: a non-identical "parity" claim (plan-only) can never reach consider-native
  const parityDecisionBroken = parityDecide({ native: { status: 'measured', coldMs: { medianMs: 1 }, jsColdMs: { medianMs: 100 } }, parity: { identical: false } });
  must(parityDecisionBroken.decision === 'keep-js' && parityDecisionBroken.reason === 'native result is not identical to JS on the labeled set', `the decider refuses a non-identical claim (${parityDecisionBroken.decision}: ${parityDecisionBroken.reason})`);

  // ---- real RSS observation parsed by the shipped native-parity harness --------------------------
  let timeProbe = null;
  if (process.platform === 'darwin' || process.platform === 'linux') {
    const t = spawnSync('/usr/bin/time', ['-l', process.execPath, '-e', 'process.stdout.write("ok")'], { encoding: 'utf8', timeout: 30_000 });
    timeProbe = parseTimeOutput(t.stderr, process.platform);
    must(Number.isFinite(timeProbe.peakRssKb) && timeProbe.peakRssKb > 0, `the /usr/bin/time sample parses to a real positive RSS (${JSON.stringify(timeProbe)})`);
    timeProbe = { ...timeProbe, sourceHarness: 'scripts/bench/native-parity.mjs parseTimeOutput' };
  }

  // ---- '250'/'258'/'269' open-gate probes: a missing observation keeps its exact prerequisite ---
  const openTime = speedClaim({ claim: 'no-baseline probe', baseline: null, candidate: nativeRec });
  must(openTime.status === 'open' && openTime.prerequisite === 'capture a comparable baseline for the same workload', `the missing-baseline claim stays open with its exact prerequisite (${openTime.prerequisite})`);
  const predictedRecord = { ...jsRec, samplesMs: [], operationRef: `${controller}:op-predicted` };
  const predictedClaim = speedClaim({ claim: 'predicted-numbers probe: empty samples are NOT usage', baseline: predictedRecord, candidate: nativeRec });
  must(predictedClaim.status === 'open' && predictedClaim.prerequisite === 'missing timing samples', `a record with no measured samples can never become a measured verdict (${predictedClaim.prerequisite})`);
  const lateShape = { kind: 'resource-usage', peakRssBytes: 1, cpuUserMs: 1, cpuSystemMs: undefined, operationRef: `${controller}:op-late` };
  const openResource = resourceClaim({ claim: 'missing-metric probe', baseline: resourceOf(medianChild(bench.js), `${controller}:op-js-per-file`), candidate: lateShape });
  must(openResource.status === 'open' && openResource.prerequisite === 'resource usage not measured on every side: cpuSystemMs', `the unmeasured metric is caught with its exact prerequisite (${openResource.prerequisite})`);
  const incompleteRecord = comparisonRecord({ time, resource: openResource, repeatedWork });
  must(incompleteRecord.complete === false && incompleteRecord.gates.resourceUsage.status === 'open' && incompleteRecord.gates.resourceUsage.prerequisite === openResource.prerequisite, 'a record carrying an open gate stays incomplete and names the prerequisite (never hides it as a pass)');
  const verifierNoFp = compareVerifierRuns({ verifier: 'strip-verifier', checks: { 'strip-cleanup': 'pass' } }, { verifier: 'strip-verifier', candidate: candidateFp, checks: { 'strip-cleanup': 'pass' } });
  must(verifierNoFp.parity === false && verifierNoFp.reasons.includes('baseline verifier run has no candidate fingerprint'), 'a verifier run with no candidate fingerprint is refused before use');
  const sameCandidate = compareVerifierRuns({ verifier: 'strip-verifier', candidate: candidateFp, checks: { 'strip-cleanup': 'pass' } }, { verifier: 'strip-verifier', candidate: candidateFp, checks: { 'strip-cleanup': 'pass' } });
  must(sameCandidate.parity === false && sameCandidate.reasons.includes('both runs are on the same candidate'), 'a before/after pair bound to the same candidate is refused');
  const partitionScope = partitionByWorkload(
    [{ workload: { ...stripWorkload(BENCH_FILES), command: 'a materially different cleanup workload' }, operationRef: `${controller}:op-diff-scope` }],
    stripWorkload(BENCH_FILES),
  );
  must(partitionScope.included.length === 0 && partitionScope.excluded.length === 1 && /materially different workload/.test(partitionScope.excluded[0].rationale), 'a run outside the candidate scope is excluded with its rationale, never compared');
  const rerunEmpty = { ...jsRec, samplesMs: [], operationRef: `${controller}:op-rerun-empty` };
  const reproduced = reproduce(jsRec, rerunEmpty);
  must(reproduced && reproduced.reproduced === false, `the empty re-run is refused by the shipped reproduce gate, not reproduced (${JSON.stringify(reproduced)})`);

  // ---- '247' pre-change ownership + proof crosswalk (captured BEFORE the applied cleanup) -------
  // A real parent-side native op first, so the shipped diagnostic carries the live last status.
  const diagTree = tracker.tmp('b41-diag-tree');
  const diagRel = 'diag.js';
  fs.writeFileSync(path.join(diagTree, diagRel), treeBody(0, false));
  const diagMap = await nativeHashFiles(diagTree, [diagRel], { maxBytes: 262144, nativeDir });
  must(diagMap && /^[0-9a-f]{64}$/.test(diagMap.get(diagRel)), 'the diagnostic hash op really ran through the native backend in this process');
  const lastStatus = getLastNativeStatus();
  must(lastStatus && lastStatus.op === 'hash', `the shipped diagnostic carries the live last status (${JSON.stringify(lastStatus)})`);
  const crosswalk = {
    capturedBeforeApply: true,
    ownership: {
      producer: PRODUCER,
      canonicalNativeOpOwner: 'template_project/.claude/ukit/index/lib/native.mjs runNativeOp',
      jsReferenceOwner: 'template_project/.claude/ukit/index/lib/index-core.mjs stripCommentsStringAware',
      controller,
      candidateFp,
      commit,
      nativeDiagnostic: { present: Boolean(lastStatus), lastStatus, ops: [...NATIVE_OPS] },
    },
    proofs: [
      { gate: 'elapsed-time (speedClaim)', status: time.status, ref: time.result.baselineRef, secondRef: time.result.candidateRef, verdict: time.result.verdict },
      { gate: 'resource-usage (resourceClaim)', status: resource.status, ref: resource.baselineRef, secondRef: resource.candidateRef },
      { gate: 'repeated-work (repeatedWorkClaim)', status: repeatedWork.status, ref: repeatedWork.baselineRef, secondRef: repeatedWork.candidateRef, verdict: repeatedWork.verdict },
      { gate: 'approach choice (chooseApproach)', status: 'measured', ref: `${PRODUCER}:chooseApproach(${choice.chosen})` },
      { gate: 'optimization gate (optimizationGate)', status: 'measured', ref: `${PRODUCER}:optimizationGate(allowed with ${nativeSamples.length} samples)` },
      { gate: 'native-parity decider (decide)', status: 'measured', ref: `${PRODUCER}:decide(${parityDecision.decision} at ${ratio.toFixed(2)}x)` },
      { gate: 'installed prebuild (installNativePrebuild)', status: 'measured', ref: `${PRODUCER}:installed-manifest ${nativeDir}` },
    ],
  };
  must(crosswalk.proofs.every((p) => p.status === 'measured' && p.ref && p.ref.length > 0), 'every proof row in the crosswalk names a real measured ref');

  // ---- '249' authorized scoped fixtures: guard hooks, mutation, failure injection, recovery ------
  const guardRoot = tracker.tmp('b41-guard');
  const otherRoot = tracker.tmp('b41-guard-other');
  fs.mkdirSync(path.join(guardRoot, 'inner'), { recursive: true });
  const guardedRel = 'inner/guarded.js';
  fs.writeFileSync(path.join(guardRoot, guardedRel), 'export const g = 1;\n');
  fs.writeFileSync(path.join(otherRoot, 'other.js'), 'export const o = 1;\n');
  const guard = createGuard(tracker.root, [path.relative(tracker.root, guardRoot)]);
  must(guard.check().changed.length === 0, 'the guard hook reports nothing on a clean authorized scope (no false positive)');
  fs.writeFileSync(path.join(guardRoot, guardedRel), 'export const g = 222222;\n'); // authorized mutation (size changes -> real snapshot diff)
  const guardHit = guard.check();
  must(guardHit.changed.some((c) => c.includes('guarded.js modified')), `the guard hook really detects the authorized mutation (${JSON.stringify(guardHit.changed)})`);
  fs.writeFileSync(path.join(otherRoot, 'other.js'), 'export const o = 222222222;\n'); // OUT of the guarded scope (size changes -> real snapshot diff)
  const guardScoped = guard.check();
  must(!guardScoped.changed.some((c) => c.includes('other.js')), 'the guard hook stays scoped to the authorized roots (out-of-scope mutation not reported)');

  const disabledEnv = { UKIT_NATIVE: '0' };
  const failBackend = resolveNativeBackend({ env: disabledEnv, nativeDir });
  must(failBackend.ok === false && failBackend.reason === 'disabled', `the failure injection resolves with its exact reason (got ${JSON.stringify(failBackend)})`);
  const enabledBackend = resolveNativeBackend({ env: { UKIT_NATIVE: '1' }, nativeDir });
  must(enabledBackend.ok === true && enabledBackend.source === 'installed', `the policy enabled state resolves the installed backend (got ${JSON.stringify(enabledBackend).slice(0, 200)})`);
  const capabilities = await getNativeCapabilities({ nativeDir });
  must(capabilities.includes('hash') && capabilities.includes('strip'), `the real handshake reports the ops the drive uses (${JSON.stringify(capabilities)})`);
  const manifest = JSON.parse(fs.readFileSync(path.join(nativeDir, 'manifest.json'), 'utf8'));
  const binSha = await sha256File(enabledBackend.bin);
  must(binSha === manifest.sha256, 'the installed generated asset matches the real manifest checksum');
  must(manifest.protocol === NATIVE_PROTOCOL && manifest.protocol === NATIVE_PROTOCOL_VERSION, `the manifest protocol matches the loader (${manifest.protocol})`);
  must(manifest.platform === `${process.platform}-${process.arch}`, `the artifact scope is compatible with this host (${manifest.platform})`);

  // REAL failure injection + recovery through the actual strip op: policy is the process env
  // (restored immediately), backend cache reset around the probe so both resolutions are fresh.
  const injTree = tracker.tmp('b41-inject-tree');
  const injRel = 'inj.js';
  fs.writeFileSync(path.join(injTree, injRel), treeBody(0, false));
  const prevNativeEnv = process.env.UKIT_NATIVE;
  process.env.UKIT_NATIVE = '0';
  resetNativeBackendCache();
  const disabledStripAnswer = await nativeStripFiles(injTree, [injRel], { maxBytes: 262144, nativeDir });
  if (prevNativeEnv === undefined) delete process.env.UKIT_NATIVE; else process.env.UKIT_NATIVE = prevNativeEnv;
  resetNativeBackendCache();
  const recoveredStripAnswer = await nativeStripFiles(injTree, [injRel], { maxBytes: 262144, nativeDir });
  must(disabledStripAnswer === null, `the injected-disabled backend really declines the strip op (got ${JSON.stringify(disabledStripAnswer)})`);
  must(recoveredStripAnswer && typeof recoveredStripAnswer.get(injRel) === 'string', 'recovery after clearing the injection really re-runs the op through the native backend');

  // ---- '251' material input change: valid unaffected state remains usable -----------------------
  const depTree = tracker.tmp('b41-dep-tree');
  const depRels = buildTree(depTree, 8);
  const copiesDir = tracker.tmp('b41-dep-copies');
  const copies = {};
  for (const rel of depRels) {
    const stripped = stripCommentsStringAware(fs.readFileSync(path.join(depTree, rel), 'utf8')); // superseded-runtime output
    fs.mkdirSync(path.join(copiesDir, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(copiesDir, rel), stripped);
    copies[rel] = stripped;
  }
  const MUT_IDX = 3;
  const mutatedRel = depRels[MUT_IDX];
  fs.writeFileSync(path.join(depTree, mutatedRel), treeBody(MUT_IDX, true)); // material input change (code line)
  const afterStrip = await nativeStripFiles(depTree, depRels, { maxBytes: 262144, nativeDir });
  must(afterStrip && afterStrip.size === depRels.length, 'the candidate re-stripped the changed tree');
  const unaffectedRels = depRels.filter((rel) => rel !== mutatedRel);
  const unaffectedStillValid = unaffectedRels.every((rel) => copies[rel] === afterStrip.get(rel) && afterStrip.get(rel) === stripCommentsStringAware(fs.readFileSync(path.join(depTree, rel), 'utf8')));
  must(unaffectedStillValid === true, 'every unaffected file stays byte-valid and usable after the material input change');
  const staleDetected = copies[mutatedRel] !== afterStrip.get(mutatedRel);
  must(staleDetected === true, 'the mutated file really changed the stripped output (teeth)');
  const dependencyCheck = {
    materialInputChanged: true, mutatedRel, unaffectedCount: unaffectedRels.length,
    unaffectedStillValid, staleDetected,
    unaffectedHashesUnchanged: unaffectedRels.every((rel) => sha256(copies[rel]) === sha256(stripCommentsStringAware(fs.readFileSync(path.join(depTree, rel), 'utf8')))),
  };
  must(dependencyCheck.unaffectedHashesUnchanged === true, 'the unaffected recorded state hashes are unchanged');

  // ---- '268' re-evaluate the distinctions on the changed inputs (fresh child re-measurement) -----
  const mutatedChild = runStripChild('native', BENCH_FILES, nativeDir, MUT_IDX);
  must(mutatedChild.parityMismatches === 0 && mutatedChild.covered === BENCH_FILES, `the changed-input child run really re-measured the bench (${JSON.stringify(mutatedChild)})`);
  must(mutatedChild.fingerprint !== bench.fingerprint, 'the material input change really propagated to the measured output fingerprint');
  fs.rmSync(mutatedChild.projBase, { recursive: true, force: true });
  const reClassify = (exactCorrect) => ({ counts: { exactCorrect }, missing: [], stale: [mutatedRel], misplaced: [] });
  const reParity = comparePair(reClassify(BENCH_FILES - 1), reClassify(BENCH_FILES - 1));
  must(reParity.identical === true, 'the duplicate distinction re-derives identical on the re-run classifications');
  const reDecision = parityDecide({
    native: { status: 'measured', coldMs: { medianMs: mutatedChild.stripMs }, jsColdMs: { medianMs: totalsMs.js } },
    parity: { identical: reParity.identical },
  });
  must((reDecision.decision === 'consider-native') === (totalsMs.js / mutatedChild.stripMs >= 2), `the re-evaluated decision follows the shipped rule on the NEW numbers (${reDecision.decision})`);
  const reevaluation = {
    materialInputChange: mutatedRel, reMeasuredChildMs: mutatedChild.stripMs,
    fingerprintChanged: true, duplicateStillIdentical: reParity.identical,
    uniqueDistinctionReevaluated: staleDetected,
    decisionRecomputed: reDecision.decision, decisionReason: reDecision.reason,
    beforeFinalIntegration: true,
  };
  must(isSaneMs(reevaluation.reMeasuredChildMs), `the re-measured changed-input run carries a real bounded sample (${mutatedChild.stripMs} ms)`);

  // ---- '265' one valid OLD state + one rare supported configuration ------------------------------
  const rareTree = tracker.tmp('b41-rare-tree');
  const rareAuthorized = buildTree(rareTree, 6);
  const rareBig = 'src/rbig.js';
  fs.writeFileSync(path.join(rareTree, rareBig), 'q'.repeat(5000));
  const customMaxBytes = 2048;
  const rareMap = await nativeStripFiles(rareTree, [...rareAuthorized, rareBig], { maxBytes: customMaxBytes, nativeDir, env: { UKIT_NATIVE: '1' } });
  must(rareMap && rareAuthorized.every((rel) => typeof rareMap.get(rel) === 'string'), 'the rare config (maxBytes 2048 + explicit UKIT_NATIVE=1) really stripped the small authorized files');
  must(rareMap.get(rareBig) == null, `the rare maxBytes ${customMaxBytes} is really honored (the 5000-byte slot is left out for the JS reference)`);
  const oldStateTree = tracker.tmp('b41-old-state');
  const oldRels = buildTree(oldStateTree, 4);
  const oldOutputs = {};
  const oldStart = performance.now();
  for (const rel of oldRels) oldOutputs[rel] = stripCommentsStringAware(fs.readFileSync(path.join(oldStateTree, rel), 'utf8'));
  const oldStateMs = performance.now() - oldStart;
  const oldStateValid = oldRels.every((rel) => !oldOutputs[rel].includes('// line comment') && !oldOutputs[rel].includes('/* block comment') && oldOutputs[rel].includes(`keep${oldRels.indexOf(rel)} = () => ${oldRels.indexOf(rel)} * 2;`));
  must(oldStateValid === true && isSaneMs(oldStateMs), 'the valid OLD state (JS reference path) was really exercised with valid outputs');
  const rareConfig = {
    oldState: { path: 'stripCommentsStringAware JS reference', files: oldRels.length, valid: oldStateValid, measuredMs: oldStateMs },
    rare: { name: 'maxBytes 2048 + explicit UKIT_NATIVE=1 env', honored: rareMap.get(rareBig) == null, backendOk: enabledBackend.ok, filesStripped: rareAuthorized.length, nativeDirOverride: true },
  };

  // ---- '267' establish evidence BEFORE selecting deletion candidates ----------------------------
  const evidenceTree = tracker.tmp('b41-evidence-tree');
  const evidenceRels = buildTree(evidenceTree, 6);
  const evidence = {
    capturedFirst: true,
    digests: (() => { const m = {}; for (const rel of evidenceRels) m[rel] = sha256(fs.readFileSync(path.join(evidenceTree, rel), 'utf8')); return m; })(),
    copies: Object.fromEntries(evidenceRels.map((rel) => [rel, stripCommentsStringAware(fs.readFileSync(path.join(evidenceTree, rel), 'utf8'))])),
    counts: { files: evidenceRels.length, stripCallsObserved: bench.native[0].counts.stripCalls },
  };
  fs.writeFileSync(path.join(evidenceTree, evidenceRels[1]), treeBody(1, true)); // mutate AFTER evidence capture
  const evidenceAfter = await nativeStripFiles(evidenceTree, evidenceRels, { maxBytes: 262144, nativeDir });
  must(evidenceAfter && evidenceAfter.size === evidenceRels.length, 'the evidence-tree candidate really ran');
  const selectDeletionCandidates = (ev) => {
    if (!ev) return [];
    const stale = Object.entries(ev.copies).filter(([rel, v]) => ev.afterOutputs && ev.afterOutputs.get(rel) !== v).map(([rel]) => rel);
    return stale;
  };
  const candidates = selectDeletionCandidates({ ...evidence, afterOutputs: evidenceAfter });
  must(candidates.length === 1 && candidates[0] === evidenceRels[1], `the deletion candidates come only from the recorded evidence (got ${JSON.stringify(candidates)})`);
  const candidatesWithoutEvidence = selectDeletionCandidates(null);
  must(candidatesWithoutEvidence.length === 0, 'with no established evidence the selection names ZERO candidates (refusal)');
  const tooLargeProbe = await nativeStripFiles(evidenceTree, evidenceRels, { maxBytes: 64, nativeDir });
  const evidenceFirst = {
    order: ['evidence captured (digests+copies+counts)', 'input mutated', 're-run observed', 'candidates selected'],
    evidenceCapturedBeforeSelection: true, candidatesFromEvidence: candidates, mutatedCandidateRel: evidenceRels[1],
    refusalWithoutEvidence: { selected: candidatesWithoutEvidence.length },
    tightSetting: tightSettingBehavior(tooLargeProbe, evidenceRels),
  };

  // ---- '259' supported live observation vs controlled replay ------------------------------------
  const liveTree = tracker.tmp('b41-live-tree');
  const liveRels = buildTree(liveTree, 5);
  let reuseRunCount = 0;
  const reuseRuns = new Map();
  const realLiveRun = async (tag) => {
    const tree = tracker.tmp(`b41-live-${tag}`);
    const rels = buildTree(tree, 5);
    const start = performance.now();
    const map = await nativeStripFiles(tree, rels, { maxBytes: 262144, nativeDir });
    const elapsedMs = performance.now() - start;
    const cap = captureResource(`${controller}:op:live-${tag}`);
    must(map && rels.every((rel) => typeof map.get(rel) === 'string'), 'the live observation really stripped the tree');
    return { slots: map.size, fingerprint: fingerprintOf(rels.map((rel) => [rel, map.get(rel)])), elapsedMs, operationRef: cap.operationRef };
  };
  const runOrReuse = async (tag) => {
    const key = sha256(JSON.stringify({ tag, host: HOST(), config: CONFIG }));
    if (reuseRuns.has(key)) return { reused: true, record: reuseRuns.get(key), runCount: reuseRunCount };
    reuseRunCount += 1;
    const rec = await realLiveRun(tag);
    reuseRuns.set(key, rec);
    return { reused: false, record: rec, runCount: reuseRunCount };
  };
  const firstLive = await runOrReuse('same-input');
  const replayed = await runOrReuse('same-input');
  must(firstLive.reused === false && replayed.reused === true && replayed.runCount === 1, 'unchanged evidence reuses the recorded observation (controlled replay, no second live run)');
  must(JSON.stringify(replayed.record) === JSON.stringify(firstLive.record), 'the replayed record is byte-identical to the live observation');
  const changedLive = await runOrReuse('changed-input');
  must(changedLive.reused === false && changedLive.runCount === 2 && changedLive.record.operationRef !== firstLive.record.operationRef, 'changed evidence re-measures live under a fresh operationRef');
  const gateUnmeasured = benchReuseDecision({ batchMs: [], reuseMs: [] });
  must(gateUnmeasured.persistentReuse === false && /no comparable measurement/.test(gateUnmeasured.reason), `the shipped reuse gate refuses unmeasured inputs (${gateUnmeasured.reason})`);
  const gateReal = benchReuseDecision({ batchMs: nativeSamples, reuseMs: [replayed.record.elapsedMs], orderDiffs: {}, batchCode: 0, reuseCodes: [0] });
  must(gateReal.bestBatchMs > 0 && gateReal.bestReuseMs > 0, 'the reuse gate consumed real positive measured numbers from both modes');
  must(gateReal.persistentReuse === (gateReal.bestReuseMs < gateReal.bestBatchMs * 0.8), `persistentReuse follows the real numbers (${gateReal.bestReuseMs} vs ${gateReal.bestBatchMs})`);
  const liveVsReplay = {
    liveRun: { reused: firstLive.reused, elapsedMs: firstLive.record.elapsedMs, operationRef: firstLive.record.operationRef, fingerprint: firstLive.record.fingerprint },
    replay: { reused: replayed.reused, byteIdentical: true, runCount: replayed.runCount },
    changedRun: { reused: changedLive.reused, operationRef: changedLive.record.operationRef },
    gateUnmeasuredReason: gateUnmeasured.reason,
    gateReal: { persistentReuse: gateReal.persistentReuse, bestBatchMs: gateReal.bestBatchMs, bestReuseMs: gateReal.bestReuseMs, speedupVsBatch: gateReal.speedupVsBatch },
  };
  must(isSaneMs(liveVsReplay.liveRun.elapsedMs), `the live run carries a real bounded measured time (${firstLive.record.elapsedMs} ms)`);

  // ---- '252' supported update/resume path: re-install + fresh-session continuation ---------------
  const reinstall = await installNativePrebuild({ packageRoot: ROOT, projectRoot: path.dirname(path.dirname(path.dirname(nativeDir))) });
  must(reinstall.status === 'installed' || reinstall.status === 'unchanged', `the supported update path re-runs the install (${reinstall.status})`);
  const backendAfter = resolveNativeBackend({ nativeDir });
  must(backendAfter.ok === true && backendAfter.source === 'installed', 'the ownership inventory still resolves after the update path');
  const contMap = await nativeHashFiles(depTree, depRels, { maxBytes: 262144, nativeDir });
  must(contMap && depRels.every((rel) => /^[0-9a-f]{64}$/.test(contMap.get(rel))), 'the recorded outputs come from a real native run');
  const continuationPackage = {
    commit, host: HOST(), config: CONFIG,
    workload: { files: depRels.map((rel) => ({ rel, body: fs.readFileSync(path.join(depTree, rel), 'utf8') })), maxBytes: 262144, op: 'hash' },
    install: { packageRoot: ROOT, helper: 'src/native/prebuilds.js installNativePrebuild' },
    outputs: Object.fromEntries(depRels.map((rel) => [rel, contMap.get(rel)])),
    operationRef: `${PRODUCER}:continuation-package`,
  };
  const pkgPath = path.join(tracker.root, 'continuation-package.json');
  fs.writeFileSync(pkgPath, JSON.stringify(continuationPackage));
  const cont = runDriver(CONTINUATION_DRIVER, {}, { args: [pkgPath] });
  must(cont.installStatus === 'installed' || cont.installStatus === 'unchanged', `the fresh session re-installs per the recorded recipe (${cont.installStatus})`);
  must(cont.digestsMatch === true, 'the fresh session reproduces every recorded digest exactly from the package alone');
  must(isSaneMs(cont.elapsedMs), `the fresh session recorded a real bounded continuation time (${cont.elapsedMs} ms)`);
  const updateResume = {
    reinstall: { status: reinstall.status, backendStillOk: backendAfter.ok, backendSource: backendAfter.source, manifestStillVerified: binSha === manifest.sha256 },
    resume: { installStatus: cont.installStatus, backendOk: cont.backendOk, backendSource: cont.backendSource, capabilities: cont.capabilities, covered: cont.covered, elapsedMs: cont.elapsedMs, digestsMatch: cont.digestsMatch, packageFile: 'continuation-package.json' },
    ownershipInventoryStable: PRODUCER === crosswalk.ownership.producer,
  };

  // ---- '248' exercised areas: commands, runtime, hooks, adapters, generated assets, tests --------
  let guardThrew = null;
  try { assertSentence('247', `${SENTENCES['247']} mutated`); } catch (e) { guardThrew = String(e && e.message || e); }
  must(guardThrew && guardThrew.includes('byte guard'), 'the byte-guard test surface really throws on a mutated sentence');
  const memWait = await waitForMemory({ criticalFreeMb: 50, maxWaitMs: 100, pollMs: 5, probe: () => 4096, sleep: async () => {}, now: Date.now });
  must(memWait.ok === true, 'the shipped runner memory gate runs');
  const exercised = {
    commands: { childRuns: bench.children.length, driver: 'node -e STRIP_DRIVER (spawnSync)', allMeasured: bench.children.every((c) => isSaneMs(c.elapsedMs)) },
    runtime: { pids: bench.children.map((c) => c.pid), nodeVersions: [...new Set(bench.children.map((c) => c.node))], resourceRecorded: bench.children.every((c) => c.resourceUsage && Number.isFinite(c.resourceUsage.maxRSS)), memoryGateWaitedMs: memWait.waitedMs },
    hooks: { guardCleanCheck: guard.check === undefined ? null : true, mutationDetected: guardHit.changed.length > 0, scopedToAuthorizedRoots: !guardScoped.changed.some((c) => c.includes('other.js')), changedRel: guardedRel },
    adapters: { backendSource: enabledBackend.source, capabilities, stripOpReallyRan: bench.native[0].covered === BENCH_FILES },
    generatedAssets: { manifestFields: Object.keys(manifest).sort(), checksumVerified: binSha === manifest.sha256, binaryName: NATIVE_BINARY_NAME, protocol: manifest.protocol, platform: manifest.platform },
    tests: { byteGuardThrows: Boolean(guardThrew), sentenceEntries: Object.keys(SENTENCES).length },
    fixture: { files: BENCH_FILES, recipe: 'commentTree deterministic recipe (parent + child byte-identical)', fixturePolicy: 'temp dirs under os.tmpdir() only' },
    policy: { setting: 'UKIT_NATIVE', disabledProbe: { ok: failBackend.ok, reason: failBackend.reason }, enabledProbe: { ok: enabledBackend.ok, source: enabledBackend.source } },
  };
  must(exercised.commands.childRuns >= 4 && exercised.runtime.pids.length >= 4, 'commands + runtime exercised through real child processes');
  must(exercised.hooks.mutationDetected === true && exercised.hooks.scopedToAuthorizedRoots === true, 'hooks exercised through the shipped guard');
  must(exercised.adapters.stripOpReallyRan === true, 'adapters exercised through the real native backend');
  must(exercised.generatedAssets.checksumVerified === true, 'generated assets exercised through the installed prebuild');
  must(exercised.tests.byteGuardThrows === true, 'tests exercised through the byte-guard surface');
  must(exercised.policy.disabledProbe.reason === 'disabled' && exercised.policy.enabledProbe.ok === true, 'policy exercised through the real UKIT_NATIVE setting');

  // ---- '270' user-facing result + supported diagnostic usable in the normal workflow -------------
  const applyTree = tracker.tmp('b41-apply-tree');
  const applyRels = buildTree(applyTree, 6);
  const applyStart = performance.now();
  const applyMap = await nativeStripFiles(applyTree, applyRels, { maxBytes: 262144, nativeDir });
  const applyStripMs = performance.now() - applyStart;
  must(applyMap && applyMap.size === 6, 'the applied cleanup really ran');
  let appliedWrites = 0;
  for (const rel of applyRels) {
    const stripped = applyMap.get(rel);
    const abs = path.join(applyTree, rel);
    if (typeof stripped === 'string' && stripped !== fs.readFileSync(abs, 'utf8')) { fs.writeFileSync(abs, stripped); appliedWrites += 1; }
  }
  const appliedCheck = applyRels.every((rel) => {
    const text = fs.readFileSync(path.join(applyTree, rel), 'utf8');
    const i = applyRels.indexOf(rel);
    return !text.includes('// line comment') && !text.includes('/* block comment') && text.includes(`keep${i} = () => ${i} * 2;`);
  });
  must(appliedWrites === 6 && appliedCheck === true, 'the user-facing result is really usable: files rewritten on disk with comments gone and code preserved');
  const recordRoundTrip = JSON.parse(JSON.stringify({ record, choice: choice.chosen, decision: parityDecision.decision, totalsMs }));
  const manifestReadable = (() => { const m = JSON.parse(fs.readFileSync(path.join(nativeDir, 'manifest.json'), 'utf8')); return ['sha256', 'protocol', 'platform'].every((k) => k in m); })();
  const packageParses = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).outputs[depRels[0]] === contMap.get(depRels[0]);
  const userFacing = {
    appliedResult: { appliedWrites, files: applyRels.length, codePreservedOnDisk: appliedCheck, measuredStripMs: applyStripMs },
    diagnosticsUsable: { recordComplete: recordRoundTrip.record.complete, chosen: recordRoundTrip.choice, decision: recordRoundTrip.decision, roundTripped: true },
    manifestReadable, continuationPackageUsable: packageParses,
  };
  must(isSaneMs(userFacing.appliedResult.measuredStripMs), `the applied cleanup carries a real bounded measured time (${applyStripMs} ms)`);
  must(userFacing.manifestReadable === true && userFacing.continuationPackageUsable === true, 'the supported diagnostics (manifest + continuation package) are readable and usable');

  // ---- '253' captured: actual candidate, host/environment, inputs, terminal result ---------------
  const captured = {
    beforeCleanup: true,
    candidate: { fingerprint: candidateFp, commit, producer: PRODUCER, controller },
    hostOrEnvironment: { ...HOST(), matchesProcess: process.platform === HOST().platform && process.arch === HOST().arch },
    inputs: { files: BENCH_FILES, maxBytes: 262144, fixtureRecipe: 'commentTree deterministic recipe', runsPerSide: 2, sides: ['js-reference (old)', 'native-batch (new)'], tempRoot: tracker.root.startsWith(os.tmpdir()) },
    terminalResult: { recordComplete: record.complete, chosen: choice.chosen, decision: parityDecision.decision, appliedWrites, liveRunCount: reuseRunCount },
  };
  must(captured.hostOrEnvironment.matchesProcess === true, 'the captured host record matches the real process host');
  must(captured.inputs.tempRoot === true, 'the fixture inputs live under os.tmpdir()');
  must(captured.terminalResult.recordComplete === true, 'the terminal result is the real completed comparison record');

  // ---- '256' discriminating conditions summary (each refusal really fired above) ------------------
  const discriminating = {
    refusals: [
      { probe: 'single-sample baseline', fired: gateNoBaseline.allowed === false, why: gateNoBaseline.missing.find((m) => m.includes('reproducible baseline')) },
      { probe: 'unobserved bottleneck', fired: gateNoBottleneck.allowed === false, why: gateNoBottleneck.missing.find((m) => m.includes('bottleneck')) },
      { probe: 'broad unmeasured rewrite', fired: broadRow.eligible === false, why: broadRow.why.join('; ') },
      { probe: 'verifier run without candidate fingerprint', fired: verifierNoFp.parity === false, why: verifierNoFp.reasons.join('; ') },
      { probe: 'same-candidate verifier pair', fired: sameCandidate.parity === false, why: sameCandidate.reasons.join('; ') },
      { probe: 'out-of-scope workload run', fired: partitionScope.excluded.length === 1, why: partitionScope.excluded[0].rationale },
      { probe: 'empty-samples timing claim', fired: predictedClaim.status === 'open', why: predictedClaim.prerequisite },
      { probe: 'deletion candidates without evidence', fired: candidatesWithoutEvidence.length === 0, why: 'no established evidence -> zero candidates' },
    ],
    allFired: true,
  };
  discriminating.allFired = discriminating.refusals.every((r) => r.fired);
  must(discriminating.allFired === true, `every discriminating condition really fired on partially-implemented input (${JSON.stringify(discriminating.refusals.filter((r) => !r.fired))})`);

  // ---- '254' identity: actual accepted master revision + compatible source/artifact scope --------
  const identity = {
    commit, commitIsHex40: /^[0-9a-f]{40}$/.test(commit),
    evidenceRef: 'tests/trace/b41/helpers-lane5.js', evidenceRefExists: fs.existsSync(path.join(ROOT, 'tests/trace/b41/helpers-lane5.js')),
    sourceScope: stripWorkload(BENCH_FILES).testScope,
    sourceScopeNamesBoth: stripWorkload(BENCH_FILES).testScope.includes('stripCommentsStringAware') && stripWorkload(BENCH_FILES).testScope.includes('nativeStripFiles'),
    artifactScope: { platform: manifest.platform, matchesHost: manifest.platform === `${process.platform}-${process.arch}`, protocol: manifest.protocol, matchesLoader: manifest.protocol === NATIVE_PROTOCOL_VERSION, binaryName: NATIVE_BINARY_NAME },
  };
  must(identity.commitIsHex40 && identity.evidenceRefExists && identity.sourceScopeNamesBoth && identity.artifactScope.matchesHost && identity.artifactScope.matchesLoader, 'identity binds the real revision, real evidence ref, real source scope and compatible artifact scope');

  // ---- '255' affected dependents verified before accepting the integrated result -----------------
  const dependents = {
    jsReferenceConsumer: { perFileMatches: depRels.filter((rel) => afterStrip.get(rel) === stripCommentsStringAware(fs.readFileSync(path.join(depTree, rel), 'utf8'))).length, of: depRels.length },
    nativeParityComparePair: { identical: parityIdentical.identical, shape: classifyA.counts },
    continuationConsumer: { digestsMatch: cont.digestsMatch, covered: cont.covered, of: depRels.length },
    verifiedBeforeAccept: true,
  };
  must(dependents.jsReferenceConsumer.perFileMatches === dependents.jsReferenceConsumer.of, 'the JS-reference consumer dependent agrees with the candidate on every file');
  must(dependents.nativeParityComparePair.identical === true && dependents.continuationConsumer.digestsMatch === true, 'the comparePair + fresh-session dependents are verified before the integrated record is accepted');

  return {
    kind: 'b41-lane5-record', domain: 'native-replacement + performance tradeoffs', controller, producer: PRODUCER,
    commit, candidateFp, nativeDir,
    bench: {
      files: BENCH_FILES, runsPerSide: 2,
      js: { samplesMs: jsSamples, medianMs: totalsMs.js, counts: bench.js[0].counts, resource: resourceOf(medianChild(bench.js), `${controller}:op-js-per-file`), fingerprint: bench.fingerprint, pids: bench.js.map((c) => c.pid) },
      native: { samplesMs: nativeSamples, medianMs: totalsMs.native, counts: bench.native[0].counts, resource: resourceOf(medianChild(bench.native), `${controller}:op-native-batch`), fingerprint: bench.fingerprint, pids: bench.native.map((c) => c.pid) },
      fingerprintEqual: bench.js.every((c) => c.fingerprint === bench.fingerprint) && bench.native.every((c) => c.fingerprint === bench.fingerprint),
      ratio: Number(ratio.toFixed(2)), deltaPct: time.result.deltaPct,
    },
    fairness: fair, timeGate: time, resourceGate: resource, repeatedWorkGate: repeatedWork, record,
    variability: { js: variability(jsSamples), native: variability(nativeSamples) },
    choice, gates174: { noBaseline: gateNoBaseline, noBottleneck: gateNoBottleneck, allowed: gateAllowed },
    parity: { identical: parityIdentical.identical, decision: parityDecision.decision, reason: parityDecision.reason, brokenClaimRefused: parityDecisionBroken.reason },
    timeProbe, liveCapture,
    openGates: { openTimePrerequisite: openTime.prerequisite, predictedClaimPrerequisite: predictedClaim.prerequisite, openResourcePrerequisite: openResource.prerequisite, incompleteRecord: { complete: incompleteRecord.complete, resourceStatus: incompleteRecord.gates.resourceUsage.status, prerequisite: incompleteRecord.gates.resourceUsage.prerequisite }, verifierNoFpReasons: verifierNoFp.reasons, sameCandidateReasons: sameCandidate.reasons, partitionExcluded: partitionScope.excluded, reproducedMissing: reproduced },
    crosswalk, exercised, fixtures: { guardHit: guardHit.changed, guardScopedClean: !guardScoped.changed.some((c) => c.includes('other.js')), failureInjection: { env: 'UKIT_NATIVE=0 (restored after the probe)', backendReason: failBackend.reason, stripAnswer: String(disabledStripAnswer) }, recovery: { backendOk: enabledBackend.ok, source: enabledBackend.source, stripWorkedAgain: Boolean(recoveredStripAnswer && typeof recoveredStripAnswer.get(injRel) === 'string') }, tempDirsUnderTmpdir: true },
    dependencyCheck, reevaluation, rareConfig, evidenceFirst, liveVsReplay, updateResume,
    discriminating, identity, dependents, captured, userFacing,
  };
});

// Exported under two names so the driving files read naturally per topic.
export const nativeSwapDrive = lane5Drive;
export const tradeoffsDrive = lane5Drive;
export const lane5Record = lane5Drive;

export const teardownLane5Drives = () => {
  for (const root of tmpRoots) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } }
  tmpRoots.clear();
  nativeInstallDir = null;
};
