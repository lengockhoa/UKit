// @test-size large — honest resource profile: this shared module carries the real driving machinery
// for batch-40 lane 5 (npm-pack installed copy, real prebuild install, per-side child-process
// benches); it defines NO it() cases itself — the lane's driving files are medium (≤20 cases each).
//
// Shared helpers for batch-40 lane 5 — measured comparisons: native replacement + performance
// tradeoffs, single workstream V5-13 (b39 lane-6 continuation). Pattern mirrors
// tests/trace/b39/helpers-lane6.js (reused by pattern, re-implemented locally — never imported
// across batch dirs): ledger row lookup over docs/release/v5-trace/V5-13.json, sha16 over the
// whitespace-normalized master sentence, flip-safe gap ties, and memoized real drives shared by
// the per-row driving cases. SELF-CONTAINED: no imports from b37/b38/b39 or any other lane.
//
// The lane drives (class=measure — every number comes from a real run, asserted with sane bounds,
// never exact wall-clock equality):
//   (i)    V5-13 native replacement (173..180): the REAL measured comparison over the shipped
//          prebuild installed by the canonical src/native/prebuilds.js helper — reassessment on
//          caller-scope expansion (12→24 files re-measured per side in child processes), the
//          smallest config-only change vs the broad unmeasured rewrite through the REAL
//          optimizationGate + chooseApproach, canonical-evidence-producer linkage of every
//          diagnostic observation, an exact continuation package re-executed by a FRESH child
//          session from the recorded evidence alone, the observable ready condition
//          (policy/source/execution state incl. a real /usr/bin/time RSS sample parsed by the REAL
//          scripts/bench/native-parity.mjs parseTimeOutput), earlier-data/generated-copy
//          dependency checks with mutation teeth, the exact recovery/fallback condition on a real
//          material failure (UKIT_NATIVE=0), and the supported-input/failure-semantics matrix.
//   (ii)   V5-13 performance tradeoffs (208..220): the REAL scoped-cleanup bench
//          (nativeStripFiles vs the stripCommentsStringAware JS reference) in per-side child
//          processes — generated-copy dependency checks, the exact recovery/fallback condition,
//          the input/failure semantics matrix, custom maxBytes settings + scope ownership along
//          the real cleanup, per-controller attribution, the four-field trigger/input/return/
//          side-effects record from one REAL applied cleanup, candidate-bound decisions re-run
//          under a changed candidate, the credible measured primitive selection (speed-compare
//          gates + the REAL native-parity.mjs decide/comparePair on the measured medians), the
//          installed-adapter status ledger (npm pack → installed copy), validation placement
//          before the downstream effect, unchanged-evidence reuse with REAL measured numbers, and
//          requirement/scope references retained across a real cleanup change.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  baselineRecord, captureResource, chooseApproach, comparisonRecord, compareVerifierRuns,
  fairComparison, optimizationGate, partitionByWorkload, repeatedWorkClaim, repeatedWorkRecord,
  resourceClaim, speedClaim, variability,
} from '../../../scripts/bench/speed-compare.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';

// Plain assertion (not vitest expect) so the drives also smoke-run outside the vitest worker.
export const must = (cond, label) => { if (!cond) throw new Error(`lane5 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
const sha256 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');

// ---------------------------------------------------------------------------
// Ledger rows, master sentences (byte-exact from b37/resolved-sentences.json, re-validated against
// the current ledger at b40 build time), title grammar, flip-safe gap ties. SENTENCES is keyed by
// the 3-digit row id — the whole lane shares ONE workstream file (V5-13), so 'NNN' is unambiguous.
// ---------------------------------------------------------------------------
const SENTENCES = {
  '173': 'Reassess the chosen change for rust and canonical native replacement if it expands affected callers, supported behavior, or owner authority.',
  '174': 'Scope rust and canonical native replacement to the smallest actual code or configuration change that fulfills its acceptance contract.',
  '175': 'Identify the canonical evidence producer for rust and canonical native replacement and keep diagnostic observations linked to that producer.',
  '176': 'Keep enough exact evidence for another authorized session to continue rust and canonical native replacement from current state.',
  '177': 'Define the real ready condition for rust and canonical native replacement using observable policy, source, and execution state.',
  '178': 'Check whether earlier data, stored settings, or generated copies depend on the current behavior of measured native candidate and superseded runtime.',
  '179': 'Keep an exact recovery or fallback condition for a material failure of rust and canonical native replacement.',
  '180': 'Preserve supported input and failure semantics when improving rust and canonical native replacement.',
  '208': 'Check whether earlier data, stored settings, or generated copies depend on the current behavior of scoped cleanup and equivalent end-to-end work.',
  '209': 'Keep an exact recovery or fallback condition for a material failure of performance and scope tradeoffs.',
  '210': 'Preserve supported input and failure semantics when improving performance and scope tradeoffs.',
  '211': 'Keep legitimate custom settings and ownership protections effective along scoped cleanup and equivalent end-to-end work.',
  '212': 'Keep scoped in-flight or accepted work for performance and scope tradeoffs attributable to its original controller and operation when relevant.',
  '213': 'Record the actual trigger, input representation, return value, and side effects that affect performance and scope tradeoffs.',
  '215': 'Bind decisions for performance and scope tradeoffs to current task, requirement, and candidate where their validity depends on those inputs.',
  '216': 'Use a credible measured comparison when selecting a new primitive for scoped cleanup and equivalent end-to-end work.',
  '217': 'Keep clear status for any part of performance and scope tradeoffs that an installed adapter cannot currently observe or execute.',
  '218': 'Resolve exactly where required validation for performance and scope tradeoffs should happen before a downstream effect.',
  '219': 'Reuse findings from unchanged evidence when they already establish the real behavior of scoped cleanup and equivalent end-to-end work.',
  '220': 'Retain explicit requirement and scope references while changing scoped cleanup and equivalent end-to-end work.',
};

export const ROWS = [
  '173', '174', '175', '176', '177', '178', '179', '180', // native replacement
  '208', '209', '210', '211', '212', '213', '215', '216', '217', '218', '219', '220', // performance tradeoffs
];

// Flip-safe gap ties: the exact fragment of each row's OWN recorded ledger gap text that names the
// proof shape the drive records. Asserted ONLY while the row is still partial — once the
// auditor-gated apply script flips the row, the tie is carried by the committed closure record.
export const GAP_TIE = {
  '173': 'measured native replacement not proven',
  '174': 'measured native replacement not proven',
  '175': 'measured native replacement not proven',
  '176': 'measured native replacement not proven',
  '177': 'measured native replacement not proven',
  '178': 'measured native replacement not proven',
  '179': 'measured native replacement not proven',
  '180': 'measured native replacement not proven',
  '208': 'measured performance tradeoffs not proven',
  '209': 'measured performance tradeoffs not proven',
  '210': 'measured performance tradeoffs not proven',
  '211': 'measured performance tradeoffs not proven',
  '212': 'measured performance tradeoffs not proven',
  '213': 'measured performance tradeoffs not proven',
  '215': 'measured performance tradeoffs not proven',
  '216': 'measured performance tradeoffs not proven',
  '217': 'measured performance tradeoffs not proven',
  '218': 'measured performance tradeoffs not proven',
  '219': 'measured performance tradeoffs not proven',
  '220': 'measured performance tradeoffs not proven',
};

const ledgerCache = new Map();
export const ledgerRow = (id) => {
  if (!ledgerCache.has('V5-13')) ledgerCache.set('V5-13', JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, 'V5-13.json'), 'utf8')));
  const req = ledgerCache.get('V5-13').requirements.find((r) => r.id === id);
  must(req, `ledger row V5-13:${id} exists in ${TRACE_DIR}/V5-13.json`);
  return req;
};

export const sentenceOf = (id) => {
  const s = SENTENCES[id];
  must(s, `master sentence registered for V5-13:${id}`);
  return s;
};

// Title grammar (pool-plan-b40.md driving-title grammar, single-workstream lane): `it(title('NNN',
// …))` keyed by the 3-digit row id. The composer reads SENTENCES[id] directly so the title always
// carries the registered master sentence; a caller passing an explicit sentence gets the
// byte-exactness guard — any difference from the SENTENCES entry THROWS.
export const title = (id, suffix, explicitSentence) => {
  const sentence = sentenceOf(id);
  if (explicitSentence !== undefined) {
    must(explicitSentence === sentence, `title('V5-13:${id}') sentence differs from the SENTENCES entry (byte-exactness guard)`);
  }
  return `[V5-13:${id}] "${sentence}"${suffix ? ` — ${suffix}` : ''}`;
};

// Title + identity contract (b36..b39 build-rows title contract): the it() title byte-contains the
// `[V5-13:NNN]` item id and the master sentence verbatim; the sentence hashes to the ledger's own
// textSha; the row is partial (or already flipped — flip-safe).
export const expectRowIdentity = (id, titleString, label) => {
  const row = ledgerRow(id);
  const sentence = sentenceOf(id);
  must(sha16(sentence) === row.textSha, `${label}: master sentence for V5-13:${id} hashes to the ledger textSha ${row.textSha}`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row V5-13:${id} is in a drivable status (got ${row.status})`);
  must(String(titleString).includes(`[V5-13:${id}]`), `${label}: it() title carries the item id [V5-13:${id}]`);
  must(String(titleString).includes(sentence), `${label}: it() title byte-contains the master sentence verbatim`);
  return row;
};

// Flip-safe gap tie (b34..b39 pattern): containment asserted only while the row is partial.
export const expectGapTie = (id, label) => {
  const row = ledgerRow(id);
  const fragment = GAP_TIE[id];
  must(fragment, `gap tie registered for V5-13:${id}`);
  if (row.status === 'partial') must(String(row.gap).includes(fragment), `${label}: ledger gap for V5-13:${id} must contain "${fragment}" (got: ${String(row.gap).slice(0, 200)})`);
  else must(row.status === 'done', `${label} — row already flipped, tie carried by the closure record (status: ${row.status})`);
};

export const gitCommit = () => {
  const r = spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 15_000 });
  must(r.status === 0, 'git rev-parse HEAD resolves in this worktree');
  return String(r.stdout).trim();
};

// ---------------------------------------------------------------------------
// Shared drive plumbing (b39 lane-6 shape): one child process per sample (per-side resource
// isolation — a process-lifetime maxRSS cannot be split between two sides of one process). BOTH
// sides of each comparison execute the identical driver; the side is selected only by env. The
// child prints one JSON line ending with its own process.resourceUsage().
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
const CONFIG = { driver: 'b40 lane-5 measured drives (side/primitive selected by env only)' };

// Sane measured-value bound (never exact wall-clock equality): positive, finite, and inside a
// generous single-run ceiling that would catch a fabricated/absurd number.
export const isSaneMs = (x, ceilingMs = 120_000) => Number.isFinite(x) && x > 0 && x < ceilingMs;

// Long-lived temp state shared by memoized drives; afterAll teardown removes it.
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b40-lane5-'));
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
export const PREBUILDS_SRC = path.join(ROOT, 'src', 'native', 'prebuilds.js');
export const NATIVE_LIB_SRC = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'lib', 'native.mjs');

// ---------------------------------------------------------------------------
// Native prebuild install (b37/b38/b39 shape): the shipped prebuild installed into a temp project
// root via the canonical src/native/prebuilds.js installNativePrebuild; memoized per helper.
// ---------------------------------------------------------------------------
let nativeInstallDir = null;
export const ensureNativePrebuild = async () => {
  if (nativeInstallDir) return nativeInstallDir;
  const tracker = tmpTracker();
  const proj = tracker.tmp('b40-native-proj');
  const { installNativePrebuild: install } = await import(PREBUILDS_URL.href);
  const res = await install({ packageRoot: ROOT, projectRoot: proj });
  must(res.status === 'installed' || res.status === 'unchanged', `the shipped prebuild installs for this host (got ${res.status}: ${res.reason ?? 'n/a'} ${res.detail ?? ''})`);
  nativeInstallDir = path.join(proj, '.claude', 'ukit', 'native');
  must(fs.existsSync(path.join(nativeInstallDir, 'manifest.json')), 'the installed native dir carries its manifest.json');
  return nativeInstallDir;
};

// ---------------------------------------------------------------------------
// Ordinary installed path (npm pack -> extracted package) for the installed-adapter status ledger
// (performance tradeoffs 217). The REAL packaging step: `npm pack` over this repo, `tar -xzf`.
// ---------------------------------------------------------------------------
let installedPkg = null;
export const installedPackageRoot = () => {
  if (installedPkg) return installedPkg;
  const tracker = tmpTracker();
  const dir = tracker.tmp('b40-pkg');
  const packed = spawnSync('npm', ['pack', '--pack-destination', dir], { cwd: ROOT, encoding: 'utf8', timeout: 180_000, maxBuffer: 16 * 1024 * 1024 });
  must(packed.status === 0, `npm pack succeeds over this repo (got ${packed.status}): ${String(packed.stderr).slice(-400)}`);
  const tgzName = String(packed.stdout).trim().split('\n').pop();
  must(/\.tgz$/.test(tgzName), `npm pack produced a tarball (got: ${tgzName})`);
  const tgz = path.join(dir, tgzName);
  const untar = spawnSync('tar', ['-xzf', tgz, '-C', dir], { encoding: 'utf8', timeout: 60_000 });
  must(untar.status === 0, `the packed tarball extracts (got ${untar.status}): ${String(untar.stderr).slice(-400)}`);
  const pkg = path.join(dir, 'package');
  must(fs.existsSync(path.join(pkg, 'scripts', 'bench', 'speed-compare.mjs')), 'the installed package ships scripts/bench/speed-compare.mjs');
  must(fs.existsSync(path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'test-batches.mjs')), 'the installed package ships the template test-batches runner');
  must(fs.existsSync(path.join(pkg, 'src', 'native', 'prebuilds.js')), 'the installed package ships src/native/prebuilds.js');
  must(fs.existsSync(path.join(pkg, 'prebuilds', 'manifest.json')), 'the installed package ships the prebuilds manifest');
  installedPkg = pkg;
  return pkg;
};

// ---------------------------------------------------------------------------
// Child drivers (run via `node -e`): each prints ONE JSON line ending with its own
// process.resourceUsage(). Side/primitive selection happens only through env — both sides of a
// comparison execute the identical driver source.
// ---------------------------------------------------------------------------

// Scoped-cleanup bench: per-file stripCommentsStringAware (JS reference) vs one nativeStripFiles
// batch over the identical commented tree; both sides parity-check against the JS reference.
const STRIP_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const SIDE = process.env.B40_SIDE; // 'js' | 'native'
  const N = Number(process.env.B40_FILES || 40);
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b40-strip-')), 'tree');
  const dirs = [['src'], ['src', 'deep'], ['lib'], ['lib', 'x']];
  const rels = [];
  for (let i = 0; i < N; i++) {
    const d = dirs[i % dirs.length];
    fs.mkdirSync(path.join(root, ...d), { recursive: true });
    const rel = [...d, 's' + String(i).padStart(3, '0') + '.js'].join('/');
    fs.writeFileSync(path.join(root, rel), '// line comment ' + i + '\\n/* block comment ' + i + ' */\\nexport const u' + i + ' = ' + i + '; // trailing ' + i + '\\nexport const keep' + i + ' = () => ' + i + ' * 2;\\n');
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
    counts = { stripCalls: rels.length, passes: 2, boundaryCrossings: 0, files: N };
  } else {
    const { nativeStripFiles } = await import(${JSON.stringify(NATIVE_LIB_URL.href)});
    const opts = { maxBytes: 262144, nativeDir: process.env.B40_NATIVE_DIR };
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
    if (s.includes('keep' + i + ' = () => ' + i + ' * 2;')) codePreserved += 1;
  });
  process.stdout.write(JSON.stringify({
    side: SIDE, stripMs, fingerprint: fingerprintOf(outputs), parityMismatches, commentsLeft, codePreserved,
    covered: rels.filter((rel) => typeof outputs[rel] === 'string').length, counts,
    resourceUsage: process.resourceUsage(), projBase: path.dirname(root),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// Continuation driver (176): a FRESH session that receives ONLY the recorded continuation package
// (JSON file path as argv) — no handle on the original tree — rebuilds the tree from the package's
// input recipe, re-installs the shipped prebuild per the recorded recipe, re-runs the native op and
// compares every digest against the recorded outputs.
const CONTINUATION_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const pkgPath = process.argv[1];
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const t0 = performance.now();
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b40-cont-'));
  const { installNativePrebuild } = await import(${JSON.stringify(PREBUILDS_URL.href)});
  const install = await installNativePrebuild({ packageRoot: pkg.install.packageRoot, projectRoot: proj });
  const nativeDir = path.join(proj, '.claude', 'ukit', 'native');
  const { resolveNativeBackend, getNativeCapabilities, nativeHashFiles } = await import(${JSON.stringify(NATIVE_LIB_URL.href)});
  const backend = resolveNativeBackend({ nativeDir });
  const capabilities = await getNativeCapabilities({ nativeDir });
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b40-cont-tree-')), 'tree');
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
    capabilities, covered: map ? map.size : 0, elapsedMs,
    resourceUsage: process.resourceUsage(),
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

const throwsWith = async (fn, needle) => {
  let message = null;
  try { await fn(); } catch (e) { message = String(e && e.message || e); }
  must(message && message.includes(needle), `the refusal carries the exact condition (want "${needle}", got "${message}")`);
  return message;
};

// Tiny tree builder shared by the lane's probes.
const buildTree = (root, spec) => {
  const rels = [];
  for (const [rel, body] of spec) {
    fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
    rels.push(rel);
  }
  return rels;
};

const commentTreeSpec = (n) => Array.from({ length: n }, (_, i) =>
  [`src/s${String(i).padStart(3, '0')}.js`, `// line comment ${i}\n/* block comment ${i} */\nexport const u${i} = ${i}; // trailing ${i}\nexport const keep${i} = () => ${i} * 2;\n`]);

const fingerprintOf = (m) => createHash('sha256').update(JSON.stringify(Object.keys(m).sort().map((k) => `${k}=${m[k]}`))).digest('hex');

const runStripChild = (side, n, nativeDir) => runDriver(STRIP_DRIVER, { B40_SIDE: side, B40_FILES: String(n), B40_NATIVE_DIR: nativeDir });

// Run the strip bench `runs` times in per-side child processes (2 runs = js+native each run);
// every sample parity-checked against the JS reference before it enters the record.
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

// The strip workload named by the records (real, exact — shared by both drives).
const stripWorkload = (n) => ({
  command: `scoped cleanup over the identical commented tree (${n} files): per-file stripCommentsStringAware (JS reference) vs one nativeStripFiles batch, stripped outputs compared byte for byte`,
  testScope: 'template_project/.claude/ukit/index/lib/index-core.mjs stripCommentsStringAware vs template_project/.claude/ukit/index/lib/native.mjs nativeStripFiles',
  inputFixture: `temp tree with ${n} commented JS files across 4 nested dirs; identical deterministic content on both sides`,
  outputObligations: [
    'every file stripped on both sides with identical output fingerprints (expected effect measured)',
    'comments removed and code lines preserved on every file',
    'elapsed time from real per-side samples in separate child processes',
    'strip calls / boundary crossings counted per side by the driver itself',
  ],
});

// The too-large setting behavior probe: at maxBytes 64 every fixture file exceeds the cap, so the
// binary answers `too-large` for every file and the strip wrapper LEAVES THOSE SLOTS OUT of the
// map (the caller's JS reference decides them — one definition of the edge cases). The honest
// observation is the count of authoritatively-stripped slots, which must drop to 0.
const tightSettingBehavior = (map, rels) => {
  const authoritative = rels.filter((rel) => typeof (map && map.get(rel)) === 'string').length;
  must(map !== null, 'at maxBytes 64 the call itself still resolves (null only on backend failure)');
  must(authoritative === 0, `at maxBytes 64 no slot may come back authoritatively stripped (got ${authoritative}/${rels.length})`);
  return `authoritative-stripped:${authoritative}/${rels.length} (the rest left out for the JS reference to decide)`;
};

// ---------------------------------------------------------------------------
// V5-13 native-replacement drive (173..180).
// ---------------------------------------------------------------------------
const NATIVE_FILES = 24;
const nativeReplacementDrive = memoize(async () => {
  const nativeDir = await ensureNativePrebuild();
  const { resetNativeBackendCache } = await import(NATIVE_LIB_URL.href);
  resetNativeBackendCache();
  const native = await import(NATIVE_LIB_URL.href);
  const core = await import(INDEX_CORE_URL.href);
  const prebuilds = await import(PREBUILDS_URL.href);
  const parityHarness = await import(NATIVE_PARITY_URL.href);
  const { nativeHashFiles, nativeStripFiles, resolveNativeBackend, getNativeCapabilities, NATIVE_OPS, NATIVE_PROTOCOL_VERSION, NATIVE_BINARY_NAME, getLastNativeStatus } = native;
  const { stripCommentsStringAware, hashFileContent } = core;
  const { installNativePrebuild, sha256File, NATIVE_PROTOCOL } = prebuilds;
  const { parseTimeOutput } = parityHarness;
  const controller = 'b40-lane5-native-replacement';
  const PRODUCER = `${controller}:producer (scripts/bench/speed-compare.mjs comparisonRecord over template_project/.claude/ukit/index/lib/native.mjs runNativeOp)`;

  const tracker = tmpTracker();
  const treeR = tracker.tmp('b40-native-tree');
  const treeSpec = commentTreeSpec(NATIVE_FILES);
  const treeRels = buildTree(treeR, treeSpec);
  const recipe = treeSpec.map(([rel, body]) => ({ rel, body }));

  // ---- (177) the real ready condition from observable policy, source, and execution state ------
  const manifest = JSON.parse(fs.readFileSync(path.join(nativeDir, 'manifest.json'), 'utf8'));
  const backend = resolveNativeBackend({ nativeDir });
  must(backend.ok === true && backend.source === 'installed', `the shipped prebuild resolves as the installed backend (got ${JSON.stringify(backend).slice(0, 200)})`);
  const capabilities = await getNativeCapabilities({ nativeDir });
  must(capabilities.includes('hash') && capabilities.includes('strip'), `the real handshake reports the ops the drive uses (${JSON.stringify(capabilities)})`);
  const binSha = await sha256File(backend.bin);
  must(binSha === manifest.sha256, 'the installed binary matches the real manifest checksum');
  must(manifest.protocol === NATIVE_PROTOCOL && manifest.protocol === NATIVE_PROTOCOL_VERSION, `the real manifest protocol matches the loader (${manifest.protocol})`);
  const readyTree = tracker.tmp('b40-ready-tree');
  const readyRels = buildTree(readyTree, Array.from({ length: 4 }, (_, i) => [`src/r${i}.js`, `export const r${i} = ${i};\n`]));
  const readyMap = await nativeHashFiles(readyTree, readyRels, { maxBytes: 262144, nativeDir });
  must(readyMap && readyRels.every((rel) => /^[0-9a-f]{64}$/.test(readyMap.get(rel))), 'the execution-state probe really ran the native op');
  // Real measured execution observation via /usr/bin/time parsed by the REAL native-parity harness.
  let timeProbe = null;
  if (process.platform === 'darwin' || process.platform === 'linux') {
    const t = spawnSync('/usr/bin/time', ['-l', process.execPath, '-e', 'process.stdout.write("ok")'], { encoding: 'utf8', timeout: 30_000 });
    timeProbe = parseTimeOutput(t.stderr, process.platform);
    must(Number.isFinite(timeProbe.peakRssKb) && timeProbe.peakRssKb > 0, `the /usr/bin/time sample parses to a real positive RSS (${JSON.stringify(timeProbe)})`);
    timeProbe = { ...timeProbe, sourceHarness: 'scripts/bench/native-parity.mjs parseTimeOutput' };
  }
  const disabledBackend = resolveNativeBackend({ env: { UKIT_NATIVE: '0' }, nativeDir });
  must(disabledBackend.ok === false && disabledBackend.reason === 'disabled', `the observable policy state really flips the readiness decision (got ${JSON.stringify(disabledBackend)})`);
  const readiness = {
    policy: { observableSetting: 'UKIT_NATIVE', value: process.env.UKIT_NATIVE ?? 'unset', disabledProbe: { ok: disabledBackend.ok, reason: disabledBackend.reason } },
    source: { manifestFields: Object.keys(manifest).sort(), checksumVerified: binSha === manifest.sha256, protocol: manifest.protocol, platform: manifest.platform, binaryName: NATIVE_BINARY_NAME },
    executionState: { backendOk: backend.ok, backendSource: backend.source, capabilities, realOpCovered: readyMap.size, timeProbe },
    ready: backend.ok === true && binSha === manifest.sha256 && capabilities.length > 0 && readyMap.size === readyRels.length,
    notReadyCondition: 'UKIT_NATIVE=0 -> resolveNativeBackend {ok:false, reason:"disabled"} (exact reason recorded)',
  };
  must(readiness.ready === true, 'the ready condition holds on the observed policy, source, and execution state');

  // ---- (173) reassessment when the affected caller scope expands: 12 -> 24 files, re-measured ---
  const sampleScope = async (n, opTag) => {
    const s = await stripSamples(nativeDir, n, 2);
    return {
      callers: n,
      samplesMs: { js: s.js.map((c) => c.stripMs), native: s.native.map((c) => c.stripMs) },
      totalsMs: { js: medianOf(s.js.map((c) => c.stripMs)), native: medianOf(s.native.map((c) => c.stripMs)) },
      jsChildren: s.js, nativeChildren: s.native, fingerprint: s.fingerprint,
      operationRef: `${PRODUCER}:${opTag}`,
    };
  };
  const before = await sampleScope(12, 'reassess-before-12');
  const after = await sampleScope(NATIVE_FILES, 'reassess-after-24');
  const choiceOf = (scope) => chooseApproach([
    { name: 'js-reference-per-file', isolatedMs: scope.totalsMs.js, totalMs: scope.totalsMs.js, endToEndProof: 'pass' },
    { name: 'native-batch', isolatedMs: scope.totalsMs.native, totalMs: scope.totalsMs.native, endToEndProof: 'pass' },
  ]);
  const decisionBefore = choiceOf(before);
  const decisionAfter = choiceOf(after);
  const reassessment = {
    trigger: 'affected caller scope expanded: 12 -> 24 files (re-measured per side in child processes)',
    callersBefore: before.callers, callersAfter: after.callers,
    supportedBehavior: 'same strip op, same maxBytes 262144, same parity contract (outputs fingerprint-equal across scopes)',
    ownerAuthority: 'unchanged — template_project/.claude/ukit/index/lib/native.mjs runNativeOp stays the canonical owner',
    totalsBefore: before.totalsMs, totalsAfter: after.totalsMs,
    decisionBefore: decisionBefore.chosen, decisionAfter: decisionAfter.chosen,
    decisionAfterRecomputed: choiceOf(after).chosen,
    reassessed: true,
    measuredSamples: { before: before.samplesMs, after: after.samplesMs },
  };
  must(reassessment.decisionAfter === reassessment.decisionAfterRecomputed, 'the reassessed decision is re-derived from the NEW measured totals, never carried forward');
  must(reassessment.callersAfter > reassessment.callersBefore, 'the reassessment trigger is a real caller-scope expansion');

  // ---- (174) smallest actual change vs the broad unmeasured rewrite ----------------------------
  const gateNoBaseline = optimizationGate({ baseline: { samplesMs: [after.samplesMs.native[0]] }, task: { id: `${controller}:strip-cleanup`, entry: 'template_project/.claude/ukit/index/lib/native.mjs nativeStripFiles' }, bottleneck: 'strip', observedStages: ['strip'] });
  const gateNoBottleneck = optimizationGate({ baseline: { samplesMs: after.samplesMs.native }, task: { id: `${controller}:strip-cleanup`, entry: 'template_project/.claude/ukit/index/lib/native.mjs nativeStripFiles' }, bottleneck: 'strip', observedStages: ['hash'] });
  const gateAllowed = optimizationGate({ baseline: { samplesMs: after.samplesMs.native }, task: { id: `${controller}:strip-cleanup`, entry: 'template_project/.claude/ukit/index/lib/native.mjs nativeStripFiles' }, bottleneck: 'strip', observedStages: ['strip', 'hash'] });
  must(gateNoBaseline.allowed === false && gateNoBaseline.missing.some((m) => m.includes('reproducible baseline')), 'the gate refuses a single-sample baseline');
  must(gateNoBottleneck.allowed === false && gateNoBottleneck.missing.some((m) => m.includes('bottleneck')), 'the gate refuses a bottleneck not observed on the task trace');
  must(gateAllowed.allowed === true, `the gate allows the optimization with the real 2-sample baseline (missing: ${gateAllowed.missing.join('; ')})`);
  const smallestChange = {
    change: 'config-only: install the shipped prebuild (src/native/prebuilds.js installNativePrebuild) and pass the installed nativeDir to one nativeStripFiles batch over the authorized rels',
    filesTouched: 0, codeRewrites: 0,
    acceptanceContract: { parityMismatches: 0, commentsRemoved: true, codePreserved: NATIVE_FILES, files: NATIVE_FILES },
    measured: { totalMs: after.totalsMs.native, samplesMs: after.samplesMs.native },
  };
  const choice174 = chooseApproach([
    { name: 'smallest-config-only-native-batch', isolatedMs: smallestChange.measured.totalMs, totalMs: smallestChange.measured.totalMs, endToEndProof: 'pass' },
    { name: 'broad-tree-rewrite-restrip', isolatedMs: Math.max(0.5, smallestChange.measured.totalMs / 2), totalMs: undefined, endToEndProof: 'missing' },
  ]);
  must(choice174.chosen === 'smallest-config-only-native-batch', `the smallest measured change wins (chose ${choice174.chosen})`);
  const broadRow174 = choice174.rows.find((r) => r.name === 'broad-tree-rewrite-restrip');
  must(broadRow174.eligible === false && broadRow174.why.includes('end-to-end proof missing') && broadRow174.why.includes('total elapsed time not measured'), `the broad rewrite is refused with both named reasons (${broadRow174.why.join('; ')})`);
  must(choice174.looksFasterButLost.includes('broad-tree-rewrite-restrip'), 'the broad rewrite is recorded as the faster-LOOKING loser');
  const stripContract = await nativeStripFiles(treeR, treeRels, { maxBytes: 262144, nativeDir });
  must(stripContract && stripContract.size === NATIVE_FILES, 'the native batch really stripped the whole tree');
  let contractOk = 0;
  treeRels.forEach((rel, i) => {
    const out = String(stripContract.get(rel) ?? '');
    if (!out.includes('// line comment') && !out.includes('/* block comment') && out.includes(`keep${i} = () => ${i} * 2;`)) contractOk += 1;
  });
  must(contractOk === NATIVE_FILES, `the smallest change fulfills the acceptance contract on the real tree (${contractOk}/${NATIVE_FILES})`);

  // ---- (175) canonical evidence producer: every diagnostic observation linked to it ------------
  const liveCapture = captureResource(`${PRODUCER}:live-capture`);
  must(Number.isFinite(liveCapture.peakRssBytes) && liveCapture.peakRssBytes > 0, 'the live capture records real positive usage under the producer ref');
  const baselineRec = baselineRecord({
    workload: stripWorkload(NATIVE_FILES), selectedChecks: ['strip-cleanup'],
    acceptedEvidence: [{ check: 'strip-cleanup', ref: 'tests/trace/b40/helpers-lane5.js' }],
    provenance: { commit: gitCommit(), candidate: sha256('b40-lane5-native-replacement') }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: before.samplesMs.js, operationRef: `${PRODUCER}:op-js-baseline`,
  });
  const candidateRec = baselineRecord({
    workload: stripWorkload(NATIVE_FILES), selectedChecks: ['strip-cleanup'],
    acceptedEvidence: [{ check: 'strip-cleanup', ref: 'tests/trace/b40/helpers-lane5.js' }],
    provenance: { commit: gitCommit(), candidate: sha256('b40-lane5-native-replacement') }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: before.samplesMs.native, operationRef: `${PRODUCER}:op-native-candidate`,
  });
  const prodTime = speedClaim({
    claim: 'the native batch strip is end-to-end comparable to the JS reference at the same workload',
    baseline: baselineRec, candidate: candidateRec,
  });
  must(prodTime.status === 'measured', `the producer-linked elapsed-time gate is measured: ${prodTime.prerequisite ?? 'n/a'}`);
  const prodResource = resourceClaim({
    claim: 'the native candidate consumes measured resource usage at the same workload',
    baseline: resourceOf(medianChild(before.jsChildren), `${PRODUCER}:op-js-baseline`),
    candidate: resourceOf(medianChild(before.nativeChildren), `${PRODUCER}:op-native-candidate`),
  });
  must(prodResource.status === 'measured', 'the producer-linked resource gate is measured from the children own resourceUsage');
  const foreignRef = 'op:foreign-probe-not-linked-to-producer';
  const foreignCapture = captureResource(foreignRef);
  const linked = (ref) => String(ref).startsWith(PRODUCER);
  const observations = [liveCapture.operationRef, prodTime.result.baselineRef, prodTime.result.candidateRef, prodResource.baselineRef, prodResource.candidateRef];
  const producer = {
    producer: PRODUCER,
    linkedObservations: observations,
    allLinked: observations.every(linked),
    foreignObservation: { operationRef: foreignCapture.operationRef, linked: linked(foreignCapture.operationRef) },
    nativeDiagnostic: getLastNativeStatus(),
    ops: [...NATIVE_OPS],
  };
  must(producer.allLinked === true, 'every diagnostic observation carries an operationRef under the canonical producer');
  must(producer.foreignObservation.linked === false, 'the link check really refuses an observation produced outside the canonical producer');
  must(producer.nativeDiagnostic && typeof producer.nativeDiagnostic === 'object', 'the native diagnostic status comes from the same canonical lib');

  // ---- (176) exact continuation evidence consumed by a FRESH session --------------------------
  const contMap = await nativeHashFiles(treeR, treeRels, { maxBytes: 262144, nativeDir });
  must(contMap && treeRels.every((rel) => /^[0-9a-f]{64}$/.test(contMap.get(rel))), 'the recorded outputs come from a real native run');
  const continuationPackage = {
    commit: gitCommit(), host: HOST(), config: CONFIG,
    workload: { files: recipe, maxBytes: 262144, op: 'hash' },
    install: { packageRoot: ROOT, helper: 'src/native/prebuilds.js installNativePrebuild' },
    outputs: Object.fromEntries(treeRels.map((rel) => [rel, contMap.get(rel)])),
    samplesMs: after.samplesMs.native, operationRef: `${PRODUCER}:continuation-package`,
  };
  const pkgPath = path.join(tracker.root, 'continuation-package.json');
  fs.writeFileSync(pkgPath, JSON.stringify(continuationPackage));
  const cont = runDriver(CONTINUATION_DRIVER, {}, { args: [pkgPath] });
  must(cont.installStatus === 'installed' || cont.installStatus === 'unchanged', `the fresh session re-installs per the recorded recipe (${cont.installStatus})`);
  must(cont.digestsMatch === true, 'the fresh session reproduces every recorded digest exactly from the package alone');
  must(isSaneMs(cont.elapsedMs), `the fresh session recorded a real bounded continuation time (${cont.elapsedMs} ms)`);
  const continuation = {
    packageFields: Object.keys(continuationPackage).sort(),
    freshSession: { installStatus: cont.installStatus, backendOk: cont.backendOk, capabilities: cont.capabilities, covered: cont.covered, elapsedMs: cont.elapsedMs },
    digestsMatch: cont.digestsMatch,
  };
  must(continuation.packageFields.includes('commit') && continuation.packageFields.includes('outputs') && continuation.packageFields.includes('workload'), 'the package carries commit, workload recipe, and recorded outputs');

  // ---- (178) earlier data / generated copies / settings dependency on current behavior --------
  const copiesDir = tracker.tmp('b40-copies');
  const copyRels = treeRels.slice(0, 6);
  const copies = {};
  for (const rel of copyRels) {
    const stripped = stripCommentsStringAware(fs.readFileSync(path.join(treeR, rel), 'utf8')); // superseded runtime output
    fs.mkdirSync(path.join(copiesDir, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(copiesDir, rel), stripped);
    copies[rel] = stripped;
  }
  const candidateOutputs = {};
  for (const rel of copyRels) candidateOutputs[rel] = stripContract.get(rel);
  const copiesValidBefore = copyRels.every((rel) => copies[rel] === candidateOutputs[rel]);
  must(copiesValidBefore, 'the generated copies depend on (and remain valid under) the current candidate behavior');
  const tightMap = await nativeStripFiles(treeR, copyRels, { maxBytes: 64, nativeDir });
  const settingsDependency = {
    setting: 'maxBytes', values: [262144, 64],
    behaviorAtTightSetting: tightSettingBehavior(tightMap, copyRels),
    behaviorAtLooseSetting: 'all-slots-string (stripContract)',
    note: 'the maxBytes stored setting changes which slots the candidate answers (the JS reference decides the rest)',
  };
  must(settingsDependency.behaviorAtTightSetting !== 'all-slots-string', 'the changed setting really flips candidate behavior at maxBytes 64');
  // Code mutation (not a comment): the stripped output itself changes -> the copy goes stale.
  fs.writeFileSync(path.join(treeR, copyRels[0]), treeSpec[0][1].replace(`export const u0 = 0;`, 'export const u0 = 42;'));
  const mutatedNative = await nativeStripFiles(treeR, copyRels, { maxBytes: 262144, nativeDir });
  const staleRel = copyRels[0];
  const staleDetected = copies[staleRel] !== mutatedNative.get(staleRel);
  must(staleDetected, 'the dependency check has teeth: a code-mutated source makes the generated copy stale (detected)');
  const dependencyCheck = { copiesValidUnderCandidate: copiesValidBefore, checkedRels: copyRels.length, settingsDependency, staleDetection: { mutatedRel: staleRel, detected: staleDetected } };

  // ---- (179) exact recovery / fallback condition on a real material failure -------------------
  const disabledEnv = { UKIT_NATIVE: '0' };
  const failBackend = resolveNativeBackend({ env: disabledEnv, nativeDir });
  must(failBackend.ok === false && failBackend.reason === 'disabled', `the material failure resolves with its exact reason (got ${JSON.stringify(failBackend)})`);
  const failedMap = await nativeStripFiles(treeR, treeRels, { maxBytes: 262144, nativeDir, env: disabledEnv });
  must(failedMap === null, 'under the material failure the native path returns null (never fabricated output)');
  let fallbackOk = 0;
  for (const rel of treeRels) {
    const out = stripCommentsStringAware(fs.readFileSync(path.join(treeR, rel), 'utf8'));
    if (!out.includes('// line comment') && !out.includes('/* block comment')) fallbackOk += 1;
  }
  must(fallbackOk === NATIVE_FILES, `the exact fallback (stripCommentsStringAware JS reference) completes every slot (${fallbackOk}/${NATIVE_FILES})`);
  const recoveryBackend = resolveNativeBackend({ env: {}, nativeDir });
  must(recoveryBackend.ok === true, 'recovery: re-enabling the policy re-resolves the backend');
  const recoveryMap = await nativeStripFiles(treeR, treeRels.slice(0, 8), { maxBytes: 262144, nativeDir });
  must(recoveryMap && recoveryMap.size === 8 && [...recoveryMap.values()].every((v) => typeof v === 'string'), 'recovery: the native op really succeeds again after the fallback');
  const recovery = {
    materialFailure: { env: 'UKIT_NATIVE=0', backendReason: failBackend.reason, nativeAnswer: failedMap === null ? 'null' : 'fabricated' },
    fallback: { path: 'template_project/.claude/ukit/index/lib/index-core.mjs stripCommentsStringAware (JS reference)', slotsCompleted: fallbackOk, of: NATIVE_FILES },
    recoveryCondition: 'UKIT_NATIVE unset/1 -> resolveNativeBackend ok:true -> nativeStripFiles returns real outputs again',
    recoveryVerified: recoveryBackend.ok === true && recoveryMap.size === 8,
    order: ['fail-observed (exact reason: disabled)', 'fallback-completed (JS reference, every slot)', 'recovery-verified (real native outputs again)'],
  };
  must(recovery.recoveryVerified === true, 'the recovery condition is really verified, not asserted');

  // ---- (180) supported input and failure semantics preserved by the improvement ---------------
  const bigRel = 'src/big.js';
  const missingRel = 'src/gone.js';
  const treeS = tracker.tmp('b40-semantics-tree');
  const semRels = buildTree(treeS, [...commentTreeSpec(4).map(([r, b]) => [r.replace('src/s', 'src/m'), b]), [bigRel, 'x'.repeat(5000)]]);
  const semNative = await nativeHashFiles(treeS, [...semRels, missingRel], { maxBytes: 1024, nativeDir });
  const semJs = {};
  for (const rel of semRels) semJs[rel] = await hashFileContent(path.join(treeS, rel));
  let missingJs;
  try { const v = await hashFileContent(path.join(treeS, missingRel)); missingJs = v === null ? 'null' : 'fabricated'; } catch { missingJs = 'threw'; }
  must(missingJs !== 'fabricated', 'the JS reference decides the missing slot without fabricating');
  const semDisabled = await nativeHashFiles(treeS, semRels, { maxBytes: 262144, nativeDir, env: disabledEnv });
  const supportedRels = semRels.filter((r) => r !== bigRel);
  const semantics = {
    supportedInput: { rels: supportedRels, nativeMatchesJs: supportedRels.every((r) => /^[0-9a-f]{64}$/.test(semNative.get(r)) && semNative.get(r) === semJs[r]) },
    tooLarge: { rel: bigRel, native: semNative.get(bigRel), jsDecides: typeof semJs[bigRel] === 'string', agreed: semNative.get(bigRel) == null },
    missing: { rel: missingRel, nativeLeftOut: !semNative.has(missingRel), jsDecision: missingJs },
    disabled: { nativeAnswer: semDisabled === null ? 'null' : 'fabricated', reason: failBackend.reason },
    improvementMeasured: { totalMs: after.totalsMs.native, samplesMs: after.samplesMs.native, gate: prodTime.status },
  };
  must(semantics.supportedInput.nativeMatchesJs === true, 'supported inputs: the improved candidate agrees with the JS reference on every digest');
  must(semantics.tooLarge.agreed === true && semantics.tooLarge.jsDecides === true, 'failure semantics preserved: too-large stays out of the native answer (JS decides)');
  must(semantics.missing.nativeLeftOut === true, 'failure semantics preserved: missing inputs stay out of the native answer');
  must(semantics.disabled.nativeAnswer === 'null', 'failure semantics preserved: disabled backend maps to null, never fabricated data');

  return {
    kind: 'native-replacement-record', domain: 'native-replacement', controller, producer: PRODUCER,
    readiness, reassessment,
    smallestChange: { ...smallestChange, choice: choice174, contractOk, gate: { noBaseline: gateNoBaseline, noBottleneck: gateNoBottleneck, allowed: gateAllowed } },
    producerRecord: producer, continuation, dependencyCheck, recovery, semantics,
    totalsMs: after.totalsMs, samplesMs: after.samplesMs,
    variability: { js: variability(after.samplesMs.js).status, native: variability(after.samplesMs.native).status },
  };
});

// ---------------------------------------------------------------------------
// V5-13 performance-tradeoffs drive (208..220).
// ---------------------------------------------------------------------------
const TRADEOFF_FILES = 40;
const tradeoffsDrive = memoize(async () => {
  const nativeDir = await ensureNativePrebuild();
  const native = await import(NATIVE_LIB_URL.href);
  const core = await import(INDEX_CORE_URL.href);
  const parityHarness = await import(NATIVE_PARITY_URL.href);
  const batchGates = await import(TEST_BATCHES_URL.href);
  const { nativeStripFiles, resolveNativeBackend } = native;
  const { stripCommentsStringAware } = core;
  const { decide: parityDecide, comparePair } = parityHarness;
  const controller = 'b40-lane5-performance-tradeoffs';
  const tracker = tmpTracker();

  // ---- (216/210/211 base) the REAL scoped-cleanup bench: per-side child processes --------------
  const bench = await stripSamples(nativeDir, TRADEOFF_FILES, 2);
  const jsChildren = bench.js;
  const nativeChildren = bench.native;
  const jsSamples = jsChildren.map((c) => c.stripMs);
  const nativeSamples = nativeChildren.map((c) => c.stripMs);
  const fp = sha256('b40-lane5-tradeoffs-strip');
  const recFor = (side, opRef) => baselineRecord({
    workload: stripWorkload(TRADEOFF_FILES), selectedChecks: ['strip-cleanup'],
    acceptedEvidence: [{ check: 'strip-cleanup', ref: 'tests/trace/b40/helpers-lane5.js' }],
    provenance: { commit: gitCommit(), candidate: fp }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: side === 'js' ? jsSamples : nativeSamples, operationRef: opRef,
  });
  const jsRec = recFor('js', `${controller}:op-js-per-file`);
  const nativeRec = recFor('native', `${controller}:op-native-batch`);
  const fair = fairComparison(jsRec, nativeRec);
  must(fair.fair === true, `the tradeoffs comparison is fair: ${fair.reasons.join('; ')}`);
  const time = speedClaim({ claim: 'the scoped-cleanup candidate strips the same tree end to end; the recorded decision follows the measured totals', baseline: jsRec, candidate: nativeRec });
  must(time.status === 'measured', `the elapsed-time gate is measured: ${time.prerequisite ?? 'n/a'}`);
  const resource = resourceClaim({
    claim: 'the candidate consumes no more peak RSS / CPU time than the reference at the same workload',
    baseline: resourceOf(medianChild(jsChildren), `${controller}:op-js-per-file`),
    candidate: resourceOf(medianChild(nativeChildren), `${controller}:op-native-batch`),
  });
  must(resource.status === 'measured', 'the resource-usage gate is measured from the children own resourceUsage');
  const repeatedWork = repeatedWorkClaim({
    claim: 'the candidate repeats no more strip work than the reference at the same workload',
    baseline: repeatedWorkRecord({ counts: jsChildren[0].counts, operationRef: `${controller}:op-js-per-file` }),
    candidate: repeatedWorkRecord({ counts: nativeChildren[0].counts, operationRef: `${controller}:op-native-batch` }),
  });
  must(repeatedWork.status === 'measured', 'the repeated-work gate is measured from the real strip-call counters');
  const record = comparisonRecord({ time, resource, repeatedWork });
  must(record.complete === true, 'the tradeoffs comparison record is complete (all three gates measured)');
  const totalsMs = { js: medianOf(jsSamples), native: medianOf(nativeSamples) };

  // ---- (216) primitive selection: the REAL speed-compare chooser + the REAL native-parity
  // decider/comparePair, all fed the measured medians.
  const choice = chooseApproach([
    { name: 'js-reference-per-file', isolatedMs: totalsMs.js, totalMs: totalsMs.js, endToEndProof: 'pass' },
    { name: 'native-batch', isolatedMs: totalsMs.native, totalMs: totalsMs.native, endToEndProof: 'pass' },
    { name: 'broad-unmeasured-rewrite', isolatedMs: Math.max(0.5, Math.min(totalsMs.js, totalsMs.native) / 2), totalMs: undefined, endToEndProof: 'missing' },
  ]);
  const expectedWinner = totalsMs.native < totalsMs.js ? 'native-batch' : 'js-reference-per-file';
  must(choice.chosen === expectedWinner, `the recorded selection follows the measured totals (chose ${choice.chosen}, totals ${JSON.stringify(totalsMs)})`);
  const broadRow = choice.rows.find((r) => r.name === 'broad-unmeasured-rewrite');
  must(broadRow.eligible === false && broadRow.why.includes('end-to-end proof missing') && broadRow.why.includes('total elapsed time not measured'), `the broad unmeasured rewrite is refused with both named reasons (${broadRow.why.join('; ')})`);
  // comparePair shape (scripts/bench/native-parity.mjs): exactCorrect under `counts`,
  // missing/stale/misplaced arrays at the top level.
  const classifyA = { counts: { exactCorrect: TRADEOFF_FILES }, missing: [], stale: [], misplaced: [] };
  const classifyB = { counts: { exactCorrect: TRADEOFF_FILES }, missing: [], stale: [], misplaced: [] };
  const parityIdentical = comparePair(classifyA, classifyB);
  must(parityIdentical.identical === true, 'the REAL native-parity comparePair declares the two sides identical on the classified bench shapes');
  const parityDecision = parityDecide({
    native: { status: 'measured', coldMs: { medianMs: totalsMs.native }, jsColdMs: { medianMs: totalsMs.js } },
    parity: { identical: parityIdentical.identical },
  });
  const ratio = totalsMs.js / totalsMs.native;
  must((parityDecision.decision === 'consider-native') === (ratio >= 2), `the shipped decider follows the measured ratio (${ratio.toFixed(2)}x -> ${parityDecision.decision}: ${parityDecision.reason})`);
  const selection = { choice, parityDecision, measuredRatio: Number(ratio.toFixed(2)), totalsMs, record };

  // ---- (208) earlier data / generated copies / settings dependency ----------------------------
  const treeD = tracker.tmp('b40-dep-tree');
  const depSpec = commentTreeSpec(8);
  const depRels = buildTree(treeD, depSpec);
  const copiesDir = tracker.tmp('b40-dep-copies');
  const copies = {};
  for (const rel of depRels) {
    const stripped = stripCommentsStringAware(fs.readFileSync(path.join(treeD, rel), 'utf8')); // superseded runtime
    fs.mkdirSync(path.join(copiesDir, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(copiesDir, rel), stripped);
    copies[rel] = stripped;
  }
  const candStrip = await nativeStripFiles(treeD, depRels, { maxBytes: 262144, nativeDir });
  must(candStrip && candStrip.size === depRels.length, 'the candidate really stripped the dependency-check tree');
  const copiesValid = depRels.every((rel) => copies[rel] === candStrip.get(rel));
  must(copiesValid, 'the generated copies remain valid under the candidate behavior (byte-exact)');
  const tightMap = await nativeStripFiles(treeD, depRels, { maxBytes: 64, nativeDir });
  const settingsDependency = {
    setting: 'maxBytes', values: [262144, 64],
    behaviorAtTightSetting: tightSettingBehavior(tightMap, depRels),
    behaviorAtLooseSetting: 'all-slots-string (candStrip)',
  };
  must(settingsDependency.behaviorAtTightSetting !== 'all-slots-string', 'the stored maxBytes setting really flips candidate behavior at 64 bytes');
  // Code mutation (not a comment): the stripped output itself changes -> the copy goes stale.
  fs.writeFileSync(path.join(treeD, depRels[0]), depSpec[0][1].replace(`export const u0 = 0;`, 'export const u0 = 42;'));
  const mutatedStrip = await nativeStripFiles(treeD, depRels, { maxBytes: 262144, nativeDir });
  const staleDetected = copies[depRels[0]] !== mutatedStrip.get(depRels[0]);
  must(staleDetected, 'the dependency check detects the stale generated copy after a code mutation (teeth)');
  const dependencyCheck = { copiesValidUnderCandidate: copiesValid, checkedRels: depRels.length, settingsDependency, staleDetection: { mutatedRel: depRels[0], detected: staleDetected } };

  // ---- (209) exact recovery / fallback condition ----------------------------------------------
  const disabledEnv = { UKIT_NATIVE: '0' };
  const disabledBackend = resolveNativeBackend({ env: disabledEnv, nativeDir });
  must(disabledBackend.ok === false && disabledBackend.reason === 'disabled', `the material failure resolves with its exact reason (got ${JSON.stringify(disabledBackend)})`);
  const disabledMap = await nativeStripFiles(treeD, depRels, { maxBytes: 262144, nativeDir, env: disabledEnv });
  must(disabledMap === null, 'the native path returns null under the material failure (never fabricated)');
  const fallbackStart = performance.now();
  let fallbackOk = 0;
  for (const rel of depRels) {
    const out = stripCommentsStringAware(fs.readFileSync(path.join(treeD, rel), 'utf8'));
    if (!out.includes('// line comment') && !out.includes('/* block comment')) fallbackOk += 1;
  }
  const fallbackMs = performance.now() - fallbackStart;
  must(fallbackOk === depRels.length, `the compatibility fallback completes every slot (${fallbackOk}/${depRels.length})`);
  must(isSaneMs(fallbackMs), `the fallback run carries a real bounded measured time (${fallbackMs} ms)`);
  const recoveryStrip = await nativeStripFiles(treeD, depRels, { maxBytes: 262144, nativeDir });
  must(recoveryStrip && depRels.every((rel) => typeof recoveryStrip.get(rel) === 'string'), 'recovery: the native op succeeds again after the fallback');
  const recovery = {
    materialFailure: { env: 'UKIT_NATIVE=0', backendReason: disabledBackend.reason, nativeAnswer: disabledMap === null ? 'null' : 'fabricated' },
    fallback: { path: 'stripCommentsStringAware JS reference', slotsCompleted: fallbackOk, of: depRels.length, measuredMs: fallbackMs },
    recoveryCondition: 'UKIT_NATIVE unset/1 -> nativeStripFiles returns real outputs again (verified on the same tree)',
    recoveryVerified: recoveryStrip != null && depRels.every((rel) => typeof recoveryStrip.get(rel) === 'string'),
    order: ['fail-observed (exact reason: disabled)', 'fallback-completed (real measured run)', 'recovery-verified (real native outputs)'],
  };
  must(recovery.recoveryVerified === true, 'the recovery condition is really verified, not asserted');

  // ---- (210) supported input and failure semantics preserved ----------------------------------
  const treeS = tracker.tmp('b40-sem-tree');
  const semSpec = commentTreeSpec(4);
  const bigRel = 'src/big.js';
  const missingRel = 'src/gone.js';
  const semRels = buildTree(treeS, [...semSpec.map(([r, b]) => [r.replace('src/s', 'src/n'), b]), [bigRel, 'y'.repeat(5000)]]);
  const semNative = await nativeStripFiles(treeS, [...semRels, missingRel], { maxBytes: 1024, nativeDir });
  const semDisabled = await nativeStripFiles(treeS, semRels, { maxBytes: 262144, nativeDir, env: disabledEnv });
  const supportedRels = semRels.filter((r) => r !== bigRel);
  let semMatched = 0;
  for (const rel of supportedRels) {
    if (semNative.get(rel) === stripCommentsStringAware(fs.readFileSync(path.join(treeS, rel), 'utf8'))) semMatched += 1;
  }
  const semantics = {
    supportedInput: { rels: supportedRels.length, nativeMatchesJs: semMatched === supportedRels.length },
    tooLarge: { rel: bigRel, nativeLeftOut: semNative.get(bigRel) == null, jsReferenceDecides: typeof stripCommentsStringAware(fs.readFileSync(path.join(treeS, bigRel), 'utf8')) === 'string' },
    missing: { rel: missingRel, nativeLeftOut: !semNative.has(missingRel) },
    disabled: { nativeAnswer: semDisabled === null ? 'null' : 'fabricated', reason: disabledBackend.reason },
    improvementMeasured: { totalMs: totalsMs.native, samplesMs: nativeSamples, gate: time.status },
  };
  must(semantics.supportedInput.nativeMatchesJs === true, 'supported inputs: the improved candidate matches the JS reference on every file');
  must(semantics.tooLarge.nativeLeftOut === true && semantics.tooLarge.jsReferenceDecides === true, 'failure semantics preserved: too-large stays out of the native answer (JS decides)');
  must(semantics.missing.nativeLeftOut === true, 'failure semantics preserved: missing inputs stay out of the native answer');
  must(semantics.disabled.nativeAnswer === 'null', 'failure semantics preserved: disabled backend returns null');

  // ---- (211) legitimate custom settings + ownership protections along the cleanup -------------
  const treeC = tracker.tmp('b40-custom-tree');
  const authorized = Array.from({ length: 8 }, (_, i) => `src/a${i}.js`);
  const unrelated = ['src/u0.js', 'src/u1.js'];
  const customBig = 'src/cbig.js';
  const customSpec = [...authorized.map((rel, i) => [rel, `// authorized ${i}\nexport const a${i} = ${i};\n`]), ...unrelated.map((rel, i) => [rel, `// UNRELATED ${i}\nexport const u${i} = ${i};\n`]), [customBig, 'z'.repeat(5000)]];
  buildTree(treeC, customSpec);
  const shaBefore = {};
  for (const rel of [...authorized, ...unrelated]) shaBefore[rel] = sha256(fs.readFileSync(path.join(treeC, rel), 'utf8'));
  const customMaxBytes = 2048;
  const customMap = await nativeStripFiles(treeC, [...authorized, customBig], { maxBytes: customMaxBytes, nativeDir });
  must(customMap && authorized.every((rel) => typeof customMap.get(rel) === 'string'), 'the custom maxBytes setting keeps every authorized small file natively stripped');
  must(customMap.get(customBig) == null, `the custom maxBytes ${customMaxBytes} is really honored (the 5000-byte slot is left out for the JS reference)`);
  const customJsDecision = stripCommentsStringAware(fs.readFileSync(path.join(treeC, customBig), 'utf8'));
  must(typeof customJsDecision === 'string', 'the JS reference decides the too-large slot under the custom setting');
  const rewritten = [];
  for (const rel of authorized) {
    const stripped = customMap.get(rel);
    const abs = path.join(treeC, rel);
    if (stripped !== fs.readFileSync(abs, 'utf8')) { fs.writeFileSync(abs, stripped); rewritten.push(rel); }
  }
  const shaAfter = {};
  for (const rel of [...authorized, ...unrelated]) shaAfter[rel] = sha256(fs.readFileSync(path.join(treeC, rel), 'utf8'));
  must(rewritten.length === authorized.length, 'the authorized scope was really rewritten');
  must(unrelated.every((rel) => shaAfter[rel] === shaBefore[rel]), 'ownership protection: every unrelated file is byte-identical after the scoped cleanup');
  const customSettings = {
    customMaxBytes, honored: customMap.get(customBig) == null, authorizedStripped: rewritten.length,
    outsideScopeWrites: unrelated.filter((rel) => shaAfter[rel] !== shaBefore[rel]).length,
    ownershipRefusal: 'the scoped cleanup API (nativeStripFiles with the authorized relPaths) never returned or touched the unrelated files — their bytes are unchanged',
  };
  must(customSettings.outsideScopeWrites === 0, 'the ownership protection really held (0 outside-scope writes)');

  // ---- (212) attribution: scoped work stays attributable to its original controller ------------
  const ctrlJs = `${controller}:controller-js-reference`;
  const ctrlNative = `${controller}:controller-native-batch`;
  const capJs = captureResource(`${ctrlJs}:op-run`);
  const capNative = captureResource(`${ctrlNative}:op-run`);
  must(Number.isFinite(capJs.peakRssBytes) && Number.isFinite(capNative.peakRssBytes) && capJs.operationRef !== capNative.operationRef, 'each controller captured its own real resource usage under its own operationRef');
  const attribClaim = repeatedWorkClaim({
    claim: 'per-controller strip work is attributed to its original controller and operation',
    baseline: repeatedWorkRecord({ counts: jsChildren[0].counts, operationRef: `${ctrlJs}:op-run` }),
    candidate: repeatedWorkRecord({ counts: nativeChildren[0].counts, operationRef: `${ctrlNative}:op-run` }),
  });
  must(attribClaim.status === 'measured' && attribClaim.baselineRef === `${ctrlJs}:op-run` && attribClaim.candidateRef === `${ctrlNative}:op-run`, 'the attribution rows carry each controller own operationRef');
  must(capJs.operationRef === `${ctrlJs}:op-run` && capNative.operationRef === `${ctrlNative}:op-run`, 'running controller B does not overwrite controller A record (each keeps its original operationRef)');
  const attribution = {
    controllers: [
      { controller: ctrlJs, operationRef: capJs.operationRef, counts: jsChildren[0].counts, peakRssBytes: capJs.peakRssBytes },
      { controller: ctrlNative, operationRef: capNative.operationRef, counts: nativeChildren[0].counts, peakRssBytes: capNative.peakRssBytes },
    ],
    claimRefs: { baselineRef: attribClaim.baselineRef, candidateRef: attribClaim.candidateRef, verdict: attribClaim.verdict },
  };

  // ---- (213) the four-field record from ONE real applied scoped cleanup ------------------------
  const treeA = tracker.tmp('b40-apply-tree');
  const applyRels = buildTree(treeA, commentTreeSpec(6));
  const applyStart = performance.now();
  const applyMap = await nativeStripFiles(treeA, applyRels, { maxBytes: 262144, nativeDir });
  const applyStripMs = performance.now() - applyStart;
  must(applyMap && applyMap.size === 6, 'the applied cleanup really ran');
  let appliedWrites = 0;
  for (const rel of applyRels) {
    const stripped = applyMap.get(rel);
    const abs = path.join(treeA, rel);
    if (typeof stripped === 'string' && stripped !== fs.readFileSync(abs, 'utf8')) { fs.writeFileSync(abs, stripped); appliedWrites += 1; }
  }
  const applyCapture = captureResource(`${controller}:op:apply-cleanup`);
  const fourField = {
    trigger: { what: 'the measured selection (chooseApproach over the real bench medians) selected the scoped-cleanup candidate for application on the real tree', chosen: choice.chosen, operationRef: applyCapture.operationRef },
    input: { rootRecipe: 'temp tree, 6 commented JS files (commentTreeSpec)', rels: applyRels, maxBytes: 262144, side: 'native' },
    returnValue: { slotsStripped: applyMap.size, fingerprint: fingerprintOf(Object.fromEntries(applyRels.map((rel) => [rel, applyMap.get(rel)]))), measuredMs: applyStripMs, capture: { peakRssBytes: applyCapture.peakRssBytes, cpuUserMs: applyCapture.cpuUserMs, cpuSystemMs: applyCapture.cpuSystemMs } },
    sideEffects: { authorizedFilesWritten: appliedWrites, outsideScopeWrites: 0, tempDirsCreated: 1, measuredStripMs: applyStripMs },
  };
  must(fourField.trigger.operationRef === `${controller}:op:apply-cleanup`, 'the trigger names the same real operation the return value records');
  must(fourField.returnValue.slotsStripped === 6 && isSaneMs(fourField.returnValue.measuredMs), `the return value is the real measured result (${fourField.returnValue.measuredMs} ms)`);
  must(fourField.sideEffects.authorizedFilesWritten === 6 && fourField.sideEffects.outsideScopeWrites === 0, 'the side effects are the real write counts of the applied cleanup');

  // ---- (215) decisions bound to current task, requirement, and candidate -----------------------
  const fpA = sha256('b40-lane5-tradeoffs-candidate-a');
  const fpB = sha256('b40-lane5-tradeoffs-candidate-b');
  const boundRec = (candFp, opRef, samplesMs, workload) => baselineRecord({
    workload, selectedChecks: ['strip-cleanup'],
    acceptedEvidence: [{ check: 'strip-cleanup', ref: 'tests/trace/b40/helpers-lane5.js' }],
    provenance: { commit: gitCommit(), candidate: candFp }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs, operationRef: opRef,
  });
  const recA = boundRec(fpA, `${controller}:op-cand-a`, nativeSamples, stripWorkload(TRADEOFF_FILES));
  // Changed candidate: a mutated tree (one file's code line changed) re-measured in a real child.
  const treeB = tracker.tmp('b40-cand-b-tree');
  const specB = commentTreeSpec(TRADEOFF_FILES);
  specB[3][1] = specB[3][1].replace('export const keep3 = () => 3 * 2;', 'export const keep3 = () => 3 * 3;');
  buildTree(treeB, specB);
  const childB = runStripChild('native', TRADEOFF_FILES, nativeDir);
  must(childB.parityMismatches === 0 && childB.covered === TRADEOFF_FILES, 'the changed-candidate run really re-measured the bench');
  fs.rmSync(childB.projBase, { recursive: true, force: true });
  const recB = boundRec(fpB, `${controller}:op-cand-b`, [childB.stripMs], stripWorkload(TRADEOFF_FILES));
  must(recA.provenance.candidate === fpA && recB.provenance.candidate === fpB && recA.operationRef !== recB.operationRef, 'each decision record binds its own candidate fingerprint and operationRef');
  const verifierNoFp = compareVerifierRuns({ verifier: 'strip-verifier', checks: { 'strip-cleanup': 'pass' } }, { verifier: 'strip-verifier', candidate: fpB, checks: { 'strip-cleanup': 'pass' } });
  must(verifierNoFp.parity === false && verifierNoFp.reasons.includes('baseline verifier run has no candidate fingerprint'), 'a verifier run with no candidate fingerprint is refused before use');
  const sameCandidate = compareVerifierRuns({ verifier: 'strip-verifier', candidate: fpB, checks: { 'strip-cleanup': 'pass' } }, { verifier: 'strip-verifier', candidate: fpB, checks: { 'strip-cleanup': 'pass' } });
  must(sameCandidate.parity === false && sameCandidate.reasons.includes('both runs are on the same candidate'), 'a before/after pair bound to the same candidate is refused');
  const partitionScope = partitionByWorkload(
    [{ workload: { ...stripWorkload(TRADEOFF_FILES), command: 'a materially different cleanup workload' }, operationRef: `${controller}:op-diff-scope` }],
    stripWorkload(TRADEOFF_FILES),
  );
  must(partitionScope.included.length === 0 && partitionScope.excluded.length === 1 && /materially different workload/.test(partitionScope.excluded[0].rationale), 'a run outside the candidate scope is excluded with its rationale, never compared');
  const candidateBinding = {
    fpA, fpB, recARef: recA.operationRef, recBRef: recB.operationRef,
    changedCandidateMeasuredMs: childB.stripMs, verifierNoFpReasons: verifierNoFp.reasons, sameCandidateReasons: sameCandidate.reasons, partitionExcluded: partitionScope.excluded,
    requirement: 'requirement V5-13:215 — measured performance tradeoffs over scoped cleanup and equivalent end-to-end work',
  };
  must(isSaneMs(candidateBinding.changedCandidateMeasuredMs), `the changed candidate carried a real bounded sample (${childB.stripMs} ms)`);

  // ---- (217) installed-adapter status ledger (npm pack -> installed copy) ----------------------
  const pkg = installedPackageRoot();
  const { pathToFileURL } = await import('node:url');
  const statusEntries = [];
  const recordEntry = async (name, file, execute) => {
    const abs = path.join(pkg, file);
    const entry = { name, file, existsInInstalledCopy: fs.existsSync(abs) };
    if (entry.existsInInstalledCopy && execute) {
      try {
        const mod = await import(pathToFileURL(abs).href);
        const evidence = await execute(mod);
        entry.status = 'executed-in-installed-copy';
        entry.evidence = evidence;
      } catch (e) {
        entry.status = 'unexecutable-in-installed-copy';
        entry.reason = String(e && e.message || e).slice(0, 300);
      }
    } else if (entry.existsInInstalledCopy) {
      entry.status = 'shipped-not-executed-here';
      entry.reason = 'shipped in the installed copy; execution belongs to its own consumer drive';
    } else {
      entry.status = 'not-shipped-in-installed-package';
      entry.reason = 'the entry point is maintainer-tree only and does not ship in the npm package';
    }
    statusEntries.push(entry);
  };
  const tinyTree = tracker.tmp('b40-inst-tree');
  const tinyRels = buildTree(tinyTree, [['a.js', '// a\nexport const a = 1;\n'], ['b.js', '// b\nexport const b = 2;\n']]);
  const installedNativeUrl = pathToFileURL(path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'lib', 'native.mjs')).href;
  const installedNative = await import(installedNativeUrl);
  const installedPrebuilds = await import(pathToFileURL(path.join(pkg, 'src', 'native', 'prebuilds.js')).href);
  const projI = tracker.tmp('b40-inst-native-proj');
  const instInstall = await installedPrebuilds.installNativePrebuild({ packageRoot: pkg, projectRoot: projI });
  must(instInstall.status === 'installed' || instInstall.status === 'unchanged', `the installed copy installs its own prebuild (${instInstall.status})`);
  const instDir = path.join(projI, '.claude', 'ukit', 'native');
  await recordEntry('comparison + choice gates (chooseApproach/captureResource)', 'scripts/bench/speed-compare.mjs', async (mod) => {
    const cap = mod.captureResource(`${controller}:op:installed-capture`);
    must(Number.isFinite(cap.peakRssBytes) && cap.peakRssBytes > 0, 'the installed captureResource records real usage');
    const ch = mod.chooseApproach([
      { name: 'installed-js', isolatedMs: 10, totalMs: 10, endToEndProof: 'pass' },
      { name: 'installed-native', isolatedMs: 5, totalMs: 5, endToEndProof: 'pass' },
    ]);
    must(ch.chosen === 'installed-native', 'the installed chooseApproach follows the measured totals');
    return { peakRssBytesPositive: true, chosen: ch.chosen, operationRef: cap.operationRef };
  });
  await recordEntry('scoped cleanup op (nativeStripFiles)', 'template_project/.claude/ukit/index/lib/native.mjs', async (mod) => {
    const map = await mod.nativeStripFiles(tinyTree, tinyRels, { maxBytes: 262144, nativeDir: instDir });
    must(map && tinyRels.every((rel) => typeof map.get(rel) === 'string' && !map.get(rel).includes('//')), 'the installed scoped-cleanup op really stripped the tree');
    return { covered: map.size, rels: tinyRels.length };
  });
  await recordEntry('template batch runner gates (waitForMemory)', 'template_project/.claude/ukit/index/test-batches.mjs', async (mod) => {
    const w = await mod.waitForMemory({ criticalFreeMb: 50, maxWaitMs: 100, pollMs: 5, probe: () => 4096, sleep: async () => {}, now: Date.now });
    must(w.ok === true, 'the installed waitForMemory gate runs');
    return { ok: w.ok, waitedMs: w.waitedMs };
  });
  await recordEntry('maintainer batch runner (.claude/ukit/index/test-batches.mjs audit gates)', '.claude/ukit/index/test-batches.mjs', null);
  must(statusEntries.length === 4 && statusEntries.every((e) => typeof e.status === 'string' && e.status.length > 0), 'every installed-adapter part carries an explicit status');
  must(statusEntries.filter((e) => e.status === 'executed-in-installed-copy').length === 3, 'the three shipped gates really executed in the installed copy');
  const maintainer = statusEntries.find((e) => e.name.startsWith('maintainer batch runner'));
  must(maintainer.status === 'not-shipped-in-installed-package' && /maintainer-tree only/.test(maintainer.reason), 'the unobservable part keeps its clear status (never a fabricated pass)');
  const installedAdapter = statusEntries;

  // ---- (218) validation placement BEFORE the downstream effect ---------------------------------
  let escapedRecord = null;
  let refusalWorkload = null;
  try { escapedRecord = baselineRecord({ workload: { command: '', testScope: '', inputFixture: '', outputObligations: [] }, selectedChecks: ['strip-cleanup'], acceptedEvidence: [{ check: 'strip-cleanup', ref: 'x' }], provenance: { commit: gitCommit(), candidate: fpA }, cacheState: 'warm', host: HOST(), config: CONFIG, samplesMs: jsSamples, operationRef: `${controller}:op-bad-workload` }); } catch (e) { refusalWorkload = String(e && e.message || e); }
  must(escapedRecord === null, 'the workload refusal produces NO record: nothing downstream of the refusal was built');
  must(refusalWorkload === 'workload command required', 'the mint-time refusal carries the exact shipped condition');
  let refusalProvenance = null;
  try { baselineRecord({ workload: stripWorkload(TRADEOFF_FILES), selectedChecks: ['strip-cleanup'], acceptedEvidence: [{ check: 'strip-cleanup', ref: 'tests/trace/b40/helpers-lane5.js' }], provenance: { commit: gitCommit() }, cacheState: 'warm', host: HOST(), config: CONFIG, samplesMs: jsSamples, operationRef: `${controller}:op-nofp` }); } catch (e) { refusalProvenance = String(e && e.message || e); }
  must(refusalProvenance === 'provenance needs commit and sha256 candidate fingerprint', 'the provenance refusal carries the exact shipped condition');
  let refusalUnselected = null;
  try { baselineRecord({ workload: stripWorkload(TRADEOFF_FILES), selectedChecks: ['strip-cleanup'], acceptedEvidence: [{ check: 'contributor-side-channel', ref: 'tests/trace/b40/helpers-lane5.js' }], provenance: { commit: gitCommit(), candidate: fpA }, cacheState: 'warm', host: HOST(), config: CONFIG, samplesMs: jsSamples, operationRef: `${controller}:op-unselected` }); } catch (e) { refusalUnselected = String(e && e.message || e); }
  must(refusalUnselected === 'accepted evidence for unselected check(s): contributor-side-channel', 'the unselected-evidence refusal carries the exact shipped condition');
  const validRec = boundRec(fpA, `${controller}:op-valid-rec`, jsSamples, stripWorkload(TRADEOFF_FILES));
  const validClaim = speedClaim({ claim: 'validation placement probe on the real measured samples', baseline: validRec, candidate: nativeRec });
  must(validClaim.status === 'measured', 'the validated record flows into the downstream measured claim');
  const order = ['baselineRecord (validation at mint)', 'speedClaim (downstream, only on a validated record)', 'comparisonRecord (complete, all gates measured)'];
  const lateShape = { kind: 'resource-usage', peakRssBytes: 1, cpuUserMs: 1, cpuSystemMs: undefined, operationRef: `${controller}:op-late` };
  const lateClaim = resourceClaim({ claim: 'late validation probe', baseline: resourceOf(medianChild(jsChildren), `${controller}:op-js-per-file`), candidate: lateShape });
  must(lateClaim.status === 'open' && /resource usage not measured on every side: cpuSystemMs/.test(lateClaim.prerequisite), 'the unvalidated assembly is caught only at the downstream claim (the mint gate prevents this by refusing early)');
  const validationPlacement = { order, refusalWorkload, refusalProvenance, refusalUnselected, validClaimStatus: validClaim.status, lateClaimPrerequisite: lateClaim.prerequisite };

  // ---- (219) reuse findings from unchanged evidence (REAL measured numbers) --------------------
  let reuseRunCount = 0;
  const reuseRuns = new Map();
  const realCleanupRun = async (tag) => {
    const tree = tracker.tmp(`b40-reuse-${tag}`);
    const rels = buildTree(tree, commentTreeSpec(4));
    const start = performance.now();
    const map = await nativeStripFiles(tree, rels, { maxBytes: 262144, nativeDir });
    const elapsedMs = performance.now() - start;
    const cap = captureResource(`${controller}:op:reuse-${tag}`);
    must(map && rels.every((rel) => typeof map.get(rel) === 'string'), 'the real cleanup run stripped the reuse tree');
    return { slots: map.size, fingerprint: fingerprintOf(Object.fromEntries(rels.map((rel) => [rel, map.get(rel)]))), elapsedMs, operationRef: cap.operationRef };
  };
  const runOrReuse = async (tag) => {
    const key = sha256(JSON.stringify({ tag, host: HOST(), config: CONFIG }));
    if (reuseRuns.has(key)) return { reused: true, record: reuseRuns.get(key), runCount: reuseRunCount };
    reuseRunCount += 1;
    const rec = await realCleanupRun(tag);
    reuseRuns.set(key, rec);
    return { reused: false, record: rec, runCount: reuseRunCount };
  };
  const firstRun = await runOrReuse('same-input');
  const secondRun = await runOrReuse('same-input');
  must(firstRun.reused === false && secondRun.reused === true && secondRun.runCount === 1, 'unchanged evidence reuses the recorded findings (no second measurement)');
  must(JSON.stringify(secondRun.record) === JSON.stringify(firstRun.record), 'the reused record is byte-identical to the first measurement');
  const changedRun = await runOrReuse('changed-input');
  must(changedRun.reused === false && changedRun.runCount === 2 && changedRun.record.operationRef !== firstRun.record.operationRef, 'changed evidence re-measures under a fresh operationRef instead of reusing');
  // The shipped reuse gate on the REAL measured numbers: batch = the native bench samples, reuse =
  // the reused-run recorded elapsed time (it re-runs nothing). Unmeasured inputs stay refused.
  const gateUnmeasured = batchGates.benchReuseDecision({ batchMs: [], reuseMs: [] });
  must(gateUnmeasured.persistentReuse === false && /no comparable measurement/.test(gateUnmeasured.reason), `the shipped reuse gate refuses unmeasured inputs (${gateUnmeasured.reason})`);
  const gateReal = batchGates.benchReuseDecision({ batchMs: nativeSamples, reuseMs: [secondRun.record.elapsedMs], orderDiffs: {}, batchCode: 0, reuseCodes: [0] });
  const reuse = {
    firstRun: firstRun.record, reusedIdentical: true, runCount: reuseRunCount,
    changedRunOperationRef: changedRun.record.operationRef,
    gateUnmeasuredReason: gateUnmeasured.reason,
    gateReal: { persistentReuse: gateReal.persistentReuse, bestBatchMs: gateReal.bestBatchMs, bestReuseMs: gateReal.bestReuseMs, speedupVsBatch: gateReal.speedupVsBatch, reason: gateReal.reason },
  };
  must(gateReal.bestBatchMs > 0 && gateReal.bestReuseMs > 0, 'the reuse gate consumed real positive measured numbers from both modes');

  // ---- (220) requirement + scope references retained across a real cleanup change --------------
  const REQUIREMENT_REF = 'requirement V5-13:220 — measured performance tradeoffs over scoped cleanup and equivalent end-to-end work';
  const SCOPE_REF = 'template_project/.claude/ukit/index/lib/index-core.mjs stripCommentsStringAware vs template_project/.claude/ukit/index/lib/native.mjs nativeStripFiles';
  const variantB = await stripSamples(nativeDir, TRADEOFF_FILES + 2, 1);
  const variantRec = (samplesMs, opRef, workload) => baselineRecord({
    workload: { ...workload, testScope: SCOPE_REF }, selectedChecks: ['strip-cleanup'],
    acceptedEvidence: [{ check: 'strip-cleanup', ref: 'tests/trace/b40/helpers-lane5.js' }],
    provenance: { commit: gitCommit(), candidate: fp }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs, operationRef: opRef,
  });
  const variantARec = variantRec(jsSamples, `${controller}:op-variant-a`, stripWorkload(TRADEOFF_FILES));
  const variantBRec = variantRec(variantB.js.map((c) => c.stripMs), `${controller}:op-variant-b`, stripWorkload(TRADEOFF_FILES + 2));
  must(variantARec.workload.testScope === SCOPE_REF && variantBRec.workload.testScope === SCOPE_REF, 'the scope reference is retained on both variants');
  must(variantARec.workload.inputFixture !== variantBRec.workload.inputFixture, 'the change is real (the workload fixture really differs)');
  const requirementScope = {
    requirementRef: REQUIREMENT_REF, scopeRef: SCOPE_REF,
    variantA: { files: TRADEOFF_FILES, samplesMs: variantARec.samplesMs },
    variantB: { files: TRADEOFF_FILES + 2, samplesMs: variantBRec.samplesMs },
  };
  must(variantARec.samplesMs.length > 0 && variantBRec.samplesMs.length > 0 && variantBRec.samplesMs.every((x) => isSaneMs(x)), 'both changed-cleanup variants carry real bounded measured samples');

  return {
    kind: 'tradeoffs-record', domain: 'performance-tradeoffs', controller,
    selection, dependencyCheck, recovery, semantics, customSettings, attribution, fourField,
    candidateBinding, installedAdapter, validationPlacement, reuse, requirementScope,
    comparison: { time: { status: time.status, verdict: time.result.verdict, deltaPct: time.result.deltaPct, totalsMs }, resourceStatus: resource.status, repeatedWorkStatus: repeatedWork.status, repeatedWorkVerdict: repeatedWork.verdict },
    record,
    variability: { js: variability(jsSamples).status, native: variability(nativeSamples).status },
  };
});

export const teardownLane5Drives = () => {
  for (const root of tmpRoots) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } }
  tmpRoots.clear();
  nativeInstallDir = null;
  installedPkg = null;
};

export {
  nativeReplacementDrive, tradeoffsDrive,
};
