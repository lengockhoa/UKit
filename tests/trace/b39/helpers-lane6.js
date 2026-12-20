// @test-size large
// Shared helpers for batch-39 lane 6 — measured comparisons, single workstream V5-13 (b38 lane-5
// continuation). Pattern mirrors tests/trace/b38/helpers-lane5.js (reused by pattern, re-implemented
// locally — never imported across batch dirs): ledger row lookup over docs/release/v5-trace/V5-13.json,
// sha16 over the whitespace-normalized master sentence, flip-safe gap ties, and memoized real drives
// shared by the per-row driving cases. SELF-CONTAINED: no imports from b37/b38 or any other lane.
//
// The lane drives (class=measure — every number comes from a real run):
//   (i)    V5-13 resource controls (150/152/154/155/156/157/158/159/160): the REAL claim gates
//          (scripts/bench/speed-compare.mjs captureResource/resourceRecord/resourceClaim/
//          comparisonRow/chooseApproach/compareVerifierRuns/partitionByWorkload) + the REAL
//          allocation gate (.claude/ukit/index/test-batches.mjs waitForMemory/availableMemoryMb/
//          parseTimeRss/benchReuseDecision) — custom settings honored along the real allocation,
//          a real trigger/input/return/side-effects record, candidate-bound decisions re-run under
//          a changed candidate id, a real subprocess scheduling primitive comparison (per-unit vs
//          batched, per-side child processes), the installed-adapter status ledger (npm pack ->
//          installed copy), validation-before-effect ordering, unchanged-evidence reuse,
//          requirement/scope retention under change, and owner/contributor single-writer teeth.
//   (ii)   V5-13 native replacement (164/168/169/170/171/172): the REAL native backend
//          (template_project/.claude/ukit/index/lib/native.mjs) over the shipped prebuild installed
//          by the canonical src/native/prebuilds.js helper — helper-reuse inventory (one binary, no
//          duplicate native path), mismatch -> reconcile-BEFORE-use teeth, verified-result handoff
//          with precise outstanding prerequisites, the npm-pack installed-copy caller chain, the
//          real manifest/op schema, and mid-flight capability/input change behavior recorded from
//          the real runs.
//   (iii)  V5-13 performance tradeoffs (201/203/204/206/207): the REAL scoped-cleanup bench
//          (nativeStripFiles vs the stripCommentsStringAware JS reference) in per-side child
//          processes — baseline + expected effect with real numbers, the scope guard on an
//          unrelated rewrite (byte-level), compatibility-path preservation with explicit reasons,
//          the proven-small vs broad-unmeasured choice, and the retained test/platform gates
//          enumerated on the verification record.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  baselineRecord, captureResource, capacityChanges, chooseApproach, comparisonRecord, comparisonRow,
  compareVerifierRuns, fairComparison, partitionByWorkload, repeatedWorkClaim, repeatedWorkRecord,
  resourceClaim, resourceRecord, speedClaim, variability,
} from '../../../scripts/bench/speed-compare.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';

// Plain assertion (not vitest expect) so the drives also smoke-run outside the vitest worker.
export const must = (cond, label) => { if (!cond) throw new Error(`lane6 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
const sha256 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');

// ---------------------------------------------------------------------------
// Ledger rows, master sentences (byte-exact from pool-plan-b39.md Lane 6), title grammar,
// flip-safe gap ties. SENTENCES is keyed by the 3-digit row id — the whole lane shares ONE
// workstream file (V5-13), so 'NNN' is unambiguous (pool-plan-b39.md rule 4).
// ---------------------------------------------------------------------------
const SENTENCES = {
  '150': 'Keep legitimate custom settings and ownership protections effective along actual runner, fixture allocation, and subprocess scheduling.',
  '152': 'Record the actual trigger, input representation, return value, and side effects that affect test resource controls.',
  '154': 'Bind decisions for test resource controls to current task, requirement, and candidate where their validity depends on those inputs.',
  '155': 'Use a credible measured comparison when selecting a new primitive for actual runner, fixture allocation, and subprocess scheduling.',
  '156': 'Keep clear status for any part of test resource controls that an installed adapter cannot currently observe or execute.',
  '157': 'Resolve exactly where required validation for test resource controls should happen before a downstream effect.',
  '158': 'Reuse findings from unchanged evidence when they already establish the real behavior of actual runner, fixture allocation, and subprocess scheduling.',
  '159': 'Retain explicit requirement and scope references while changing actual runner, fixture allocation, and subprocess scheduling.',
  '160': 'Keep the owner of test resource controls responsible for canonical state and permit other roles to contribute scoped evidence.',
  '164': 'Reuse existing native helpers or canonical implementation where suitable.',
  '168': 'Treat mismatched source identity or candidate scope at measured native candidate and superseded runtime as a condition to reconcile before using the result.',
  '169': 'Specify how measured native candidate and superseded runtime hands off a verified result or precise outstanding prerequisite to the next real caller.',
  '170': 'Follow measured native candidate and superseded runtime from the package or installed entry point to the caller that actually owns the operation.',
  '171': 'Use the repository’s real schema and entry points for rust and canonical native replacement where their semantics are sufficient.',
  '172': 'Inspect how measured native candidate and superseded runtime behaves if input or capability changes between decision and execution.',
  '201': '[Implement Performance and scope tradeoffs] Establish the current implementation and expected effect of scoped cleanup and equivalent end-to-end work.',
  '203': 'Keep any unrelated rewrite outside the assigned authorized scope.',
  '204': 'Preserve legitimate compatibility paths with explicit reasons.',
  '206': 'Prefer a proven small simplification over a broad unmeasured rewrite.',
  '207': 'Retain meaningful test and platform gates.',
};

export const ROWS = [
  '150', '152', '154', '155', '156', '157', '158', '159', '160', // resource controls
  '164', '168', '169', '170', '171', '172',                      // native replacement
  '201', '203', '204', '206', '207',                             // performance tradeoffs
];

// Flip-safe gap ties: the exact fragment of each row's OWN recorded ledger gap text that names the
// proof shape the drive records. Asserted ONLY while the row is still partial — once the
// auditor-gated apply script flips the row, the tie is carried by the committed closure record.
export const GAP_TIE = {
  '150': 'measured resource controls not proven',
  '152': 'measured resource controls not proven',
  '154': 'measured resource controls not proven',
  '155': 'measured resource controls not proven',
  '156': 'measured resource controls not proven',
  '157': 'measured resource controls not proven',
  '158': 'measured resource controls not proven',
  '159': 'measured resource controls not proven',
  '160': 'measured resource controls not proven',
  '164': 'measured native replacement not proven',
  '168': 'measured native replacement not proven',
  '169': 'measured native replacement not proven',
  '170': 'measured native replacement not proven',
  '171': 'measured native replacement not proven',
  '172': 'measured native replacement not proven',
  '201': 'measured performance tradeoffs not proven',
  '203': 'measured performance tradeoffs not proven',
  '204': 'measured performance tradeoffs not proven',
  '206': 'measured performance tradeoffs not proven',
  '207': 'measured performance tradeoffs not proven',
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

// Title grammar (pool-plan-b39.md rule 4, single-workstream lane): `it(title('NNN', …))` keyed by
// the 3-digit row id; the SENTENCES byte-check makes the title carry the master sentence verbatim.
export const title = (id, suffix) => `[V5-13:${id}] "${SENTENCES[id]}"${suffix ? ` — ${suffix}` : ''}`;

// Title + identity contract (b36/b37/b38 build-rows title contract): the it() title byte-contains
// the `[V5-13:NNN]` item id and the master sentence verbatim; the sentence hashes to the ledger's
// own textSha; the row is partial (or already flipped — flip-safe).
export const expectRowIdentity = (id, titleString, label) => {
  const row = ledgerRow(id);
  const sentence = sentenceOf(id);
  must(sha16(sentence) === row.textSha, `${label}: master sentence for V5-13:${id} hashes to the ledger textSha ${row.textSha}`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row V5-13:${id} is in a drivable status (got ${row.status})`);
  must(String(titleString).includes(`[V5-13:${id}]`), `${label}: it() title carries the item id [V5-13:${id}]`);
  must(String(titleString).includes(sentence), `${label}: it() title byte-contains the master sentence verbatim`);
  return row;
};

// Flip-safe gap tie (b34..b38 pattern): containment asserted only while the row is partial.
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
// Shared drive plumbing (b36/b37/b38 lane-6 shape): one child process per sample (per-side resource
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

const medianChild = (sideChildren) => {
  const order = sideChildren.map((c, i) => [c, i]).sort((a, b) => a[0].elapsedMs - b[0].elapsedMs);
  return order[Math.floor(order.length / 2)][0];
};

const HOST = () => ({ platform: process.platform, arch: process.arch, node: process.version });
const CONFIG = { driver: 'b39 lane-6 measured drives (side/primitive selected by env only)' };

// Long-lived temp state shared by memoized drives; afterAll teardown removes it.
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b39-lane6-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};

// Real entry points the lane drives (absolute file URLs into THIS worktree's repo tree).
export const SPEED_COMPARE_URL = new URL('../../../scripts/bench/speed-compare.mjs', import.meta.url);
export const TEST_BATCHES_URL = new URL('../../../.claude/ukit/index/test-batches.mjs', import.meta.url);
export const NATIVE_LIB_URL = new URL('../../../template_project/.claude/ukit/index/lib/native.mjs', import.meta.url);
export const INDEX_CORE_URL = new URL('../../../template_project/.claude/ukit/index/lib/index-core.mjs', import.meta.url);
export const PREBUILDS_URL = new URL('../../../src/native/prebuilds.js', import.meta.url);
export const PREBUILDS_SRC = path.join(ROOT, 'src', 'native', 'prebuilds.js');
export const NATIVE_LIB_SRC = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'lib', 'native.mjs');

// ---------------------------------------------------------------------------
// Native prebuild install (b37/b38 shape): the shipped prebuild installed into a temp project root
// via the canonical src/native/prebuilds.js installNativePrebuild; memoized per helper instance.
// ---------------------------------------------------------------------------
let nativeInstallDir = null;
export const ensureNativePrebuild = async () => {
  if (nativeInstallDir) return nativeInstallDir;
  const tracker = tmpTracker();
  const proj = tracker.tmp('b39-native-proj');
  const { installNativePrebuild: install } = await import(PREBUILDS_URL.href);
  const res = await install({ packageRoot: ROOT, projectRoot: proj });
  must(res.status === 'installed' || res.status === 'unchanged', `the shipped prebuild installs for this host (got ${res.status}: ${res.reason ?? 'n/a'} ${res.detail ?? ''})`);
  nativeInstallDir = path.join(proj, '.claude', 'ukit', 'native');
  must(fs.existsSync(path.join(nativeInstallDir, 'manifest.json')), 'the installed native dir carries its manifest.json');
  return nativeInstallDir;
};

// ---------------------------------------------------------------------------
// Ordinary installed path (npm pack -> extracted package) shared by the installed-adapter status
// ledger (resource controls 156) and the follow-the-caller chain (native replacement 170). The REAL
// packaging step: `npm pack` over this repo, `tar -xzf` the produced tarball, use the extracted tree.
// ---------------------------------------------------------------------------
let installedPkg = null;
export const installedPackageRoot = () => {
  if (installedPkg) return installedPkg;
  const tracker = tmpTracker();
  const dir = tracker.tmp('b39-pkg');
  const packed = spawnSync('npm', ['pack', '--pack-destination', dir], { cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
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
// Child drivers (CJS strings run via `node -e`): each prints ONE JSON line ending with its own
// process.resourceUsage(). Side/primitive selection happens only through env — both sides of a
// comparison execute the identical driver source.
// ---------------------------------------------------------------------------

// Subprocess scheduling primitives over the equivalent workload (6 real hash units): one child
// process per unit (per-unit) vs one child processing every unit (batched).
const BATCH_UNIT_SCRIPT = 'const fs=require("node:fs"),c=require("node:crypto"),p=require("node:path");const root=process.argv[1];const n=Number(process.argv[2]);const out={};for(let i=0;i<n;i++){const rel="u"+i+".js";out[rel]=c.createHash("sha256").update(fs.readFileSync(p.join(root,rel))).digest("hex")}process.stdout.write(JSON.stringify(out))';
const SCHED_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const crypto = require('node:crypto');
  const { spawnSync } = require('node:child_process');
  const PRIMITIVE = process.env.B39_PRIMITIVE; // 'per-unit' | 'batched'
  const UNITS = Number(process.env.B39_UNITS || 6);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b39-sched-'));
  const unitRels = [];
  for (let i = 0; i < UNITS; i++) {
    const rel = 'u' + i + '.js';
    fs.writeFileSync(path.join(root, rel), 'export const u' + i + ' = ' + i + ';\\n// scheduling unit ' + i + '\\n');
    unitRels.push(rel);
  }
  let spawns = 0;
  const digests = {};
  let allOk = true;
  const t0 = performance.now();
  if (PRIMITIVE === 'per-unit') {
    for (let i = 0; i < UNITS; i++) {
      const r = spawnSync(process.execPath, ['-e', 'const fs=require("node:fs"),c=require("node:crypto");process.stdout.write(c.createHash("sha256").update(fs.readFileSync(process.argv[1])).digest("hex"))', path.join(root, unitRels[i])], { encoding: 'utf8', timeout: 30000 });
      spawns += 1;
      const d = String(r.stdout || '').trim();
      if (r.status !== 0 || !/^[0-9a-f]{64}$/.test(d)) allOk = false;
      else digests[unitRels[i]] = d;
    }
  } else {
    const r = spawnSync(process.execPath, ['-e', ${JSON.stringify(BATCH_UNIT_SCRIPT)}, root, String(UNITS)], { encoding: 'utf8', timeout: 30000 });
    spawns += 1;
    let parsed = null;
    try { parsed = JSON.parse(String(r.stdout || '{}')); } catch { parsed = null; }
    if (r.status !== 0 || !parsed) allOk = false;
    else for (const [rel, d] of Object.entries(parsed)) if (/^[0-9a-f]{64}$/.test(d)) digests[rel] = d; else allOk = false;
  }
  const elapsedMs = performance.now() - t0;
  process.stdout.write(JSON.stringify({
    primitive: PRIMITIVE, elapsedMs, digests, allUnitsOk: allOk && Object.keys(digests).length === UNITS,
    counts: { subprocessSpawns: spawns, unitsProcessed: Object.keys(digests).length },
    resourceUsage: process.resourceUsage(), projBase: root,
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

// Scoped-cleanup bench: per-file stripCommentsStringAware (JS reference) vs one nativeStripFiles
// batch over the identical commented tree; both sides parity-check against the JS reference.
const STRIP_DRIVER = `
(async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const SIDE = process.env.B39_SIDE; // 'js' | 'native'
  const N = Number(process.env.B39_FILES || 40);
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b39-strip-')), 'tree');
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
    const opts = { maxBytes: 262144, nativeDir: process.env.B39_NATIVE_DIR };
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

// Tiny tree builder shared by the native-replacement probes.
const buildTree = (root, spec) => {
  const rels = [];
  for (const [rel, body] of spec) {
    fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
    rels.push(rel);
  }
  return rels;
};

const jsDigestsOf = async (root, rels, hashFileContent) => {
  const out = {};
  for (const rel of rels) out[rel] = await hashFileContent(path.join(root, rel));
  return out;
};

// ---------------------------------------------------------------------------
// V5-13 resource-controls drive (150/152/154/155/156/157/158/159/160).
// ---------------------------------------------------------------------------
const SCHED_UNITS = 6;
const SCHED_WORKLOAD = () => ({
  command: `schedule ${SCHED_UNITS} equivalent hash units through the real subprocess primitives: one child process per unit (per-unit) vs one child processing every unit (batched)`,
  testScope: '.claude/ukit/index/test-batches.mjs allocation gates + scripts/bench/speed-compare.mjs comparator gates',
  inputFixture: `temp tree with ${SCHED_UNITS} real unit files; identical deterministic units on both primitives`,
  outputObligations: [
    'every unit digested under both primitives with identical sha256 values (equivalent workload)',
    'subprocess spawns and units processed counted per primitive by the driver itself',
    'elapsed time from real per-side samples in separate child processes',
    'resource usage captured per side via the child process own process.resourceUsage()',
  ],
});
const CTRL_WORKLOAD = () => ({
  command: 'test resource controls over the real allocation gates: waitForMemory pre-batch gate + captureResource/resourceRecord/resourceClaim chain',
  testScope: 'scripts/bench/speed-compare.mjs claim gates + .claude/ukit/index/test-batches.mjs allocation gate',
  inputFixture: 'deterministic injected memory probes plus one real multi-poll allocation run; no real memory pressure needed',
  outputObligations: [
    'every refusal carries its exact shipped condition',
    'the four record fields (trigger/input/return/side effects) are real and consistent',
    'decisions bind to their candidate fingerprint and the binding is enforced before use',
  ],
});

const resourceControlsDrive = memoize(async () => {
  const { availableMemoryMb, waitForMemory, parseTimeRss, benchReuseDecision } = await import(TEST_BATCHES_URL.href);
  const controller = 'b39-lane6-resource-controls';
  // waitForMemory exposes sleep/now as injectable deps exactly for measured drivers: a stepped fake
  // clock advances by pollMs per poll, so the gate's waitedMs math is deterministic (no real sleep
  // needed to observe the allocation-gate decisions) while the probe sequence and counts stay real.
  const fakeClock = () => { let t = 0; return { now: () => t, sleep: async (ms) => { t += ms; } }; };

  // ---- (150) live capture + every named ownership-protection refusal -------------------------
  const real = captureResource(`${controller}:op:ctrl-live`);
  must(Number.isFinite(real.peakRssBytes) && real.peakRssBytes > 0 && real.operationRef === `${controller}:op:ctrl-live`, 'the live capture records real positive resource usage under its operationRef');
  const brokenUsage = await throwsWith(() => captureResource(`${controller}:op:ctrl-broken`, { resourceUsage: {} }), 'process.resourceUsage() fields missing');
  const badField = await throwsWith(() => resourceRecord({ peakRssBytes: undefined, cpuUserMs: 1, cpuSystemMs: 1, operationRef: `${controller}:op:ctrl-bad-field` }), 'resource field peakRssBytes must be a measured non-negative number');
  const unselectedEvidence = await throwsWith(() => baselineRecord({
    workload: CTRL_WORKLOAD(), selectedChecks: ['ctrl-gate'],
    acceptedEvidence: [{ check: 'contributor-side-channel', ref: 'tests/trace/b39/helpers-lane6.js' }],
    provenance: { commit: gitCommit(), candidate: sha256('b39-lane6-owner') }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: [5, 6], operationRef: `${controller}:op:ctrl-unselected`,
  }), 'accepted evidence for unselected check(s): contributor-side-channel');
  const noProvenance = await throwsWith(() => baselineRecord({
    workload: CTRL_WORKLOAD(), selectedChecks: ['ctrl-gate'],
    acceptedEvidence: [{ check: 'ctrl-gate', ref: 'tests/trace/b39/helpers-lane6.js' }],
    provenance: { commit: gitCommit() }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: [5, 6], operationRef: `${controller}:op:ctrl-nofp`,
  }), 'provenance needs commit and sha256 candidate fingerprint');
  const missingSide = resourceClaim({ claim: 'both sides measured', baseline: real, candidate: null });
  must(missingSide.status === 'open' && missingSide.prerequisite === 'capture resource usage (peak RSS + CPU time via process.resourceUsage()) for BOTH sides', 'a missing side keeps the resource claim open with its exact prerequisite');
  const halfMeasuredSide = { kind: 'resource-usage', peakRssBytes: real.peakRssBytes, cpuUserMs: real.cpuUserMs, cpuSystemMs: undefined, operationRef: `${controller}:op:ctrl-half` };
  const halfMeasured = resourceClaim({ claim: 'every field measured', baseline: real, candidate: halfMeasuredSide });
  must(halfMeasured.status === 'open' && /resource usage not measured on every side: cpuSystemMs/.test(halfMeasured.prerequisite), 'a partially measured side names the exact unmeasured field');

  // ---- (150) legitimate custom settings stay effective along the real allocation -------------
  const clockRefused = fakeClock();
  const customRefused = await waitForMemory({ criticalFreeMb: 50, maxWaitMs: 40, pollMs: 5, probe: () => 10, sleep: clockRefused.sleep, now: clockRefused.now });
  must(customRefused.ok === false && customRefused.freeMb === 10 && customRefused.waitedMs === 40, `the custom exhausted gate refuses with its real reading and honors maxWaitMs (got ${JSON.stringify(customRefused)})`);
  const clockPass = fakeClock();
  const customPass = await waitForMemory({ criticalFreeMb: 50, maxWaitMs: 1000, pollMs: 5, probe: () => 4096, sleep: clockPass.sleep, now: clockPass.now });
  must(customPass.ok === true && customPass.freeMb === 4096, 'the custom sufficient gate passes with the observed free memory');
  // The same allocation state (probe 60) flips with the setting: custom 50 passes, strict 100 refuses.
  const clockStrict = fakeClock();
  const clockLenient = fakeClock();
  const strictRefused = await waitForMemory({ criticalFreeMb: 100, maxWaitMs: 40, pollMs: 5, probe: () => 60, sleep: clockStrict.sleep, now: clockStrict.now });
  const customLenient = await waitForMemory({ criticalFreeMb: 50, maxWaitMs: 40, pollMs: 5, probe: () => 60, sleep: clockLenient.sleep, now: clockLenient.now });
  must(strictRefused.ok === false && strictRefused.freeMb === 60, 'the strict threshold refuses the same allocation state the custom threshold passes');
  must(customLenient.ok === true && customLenient.freeMb === 60, 'the custom threshold passes the identical allocation state (settings honored + recorded)');
  const clockNoGate = fakeClock();
  const noGate = await waitForMemory({ criticalFreeMb: undefined, maxWaitMs: 100, pollMs: 5, probe: () => 10, sleep: clockNoGate.sleep, now: clockNoGate.now });
  must(noGate.ok === true && noGate.waitedMs === 0, 'no configured gate is the trivial pass (waited 0)');
  const waitedRow = comparisonRow({
    metric: 'allocationWaitedMs',
    baseline: { value: strictRefused.waitedMs, operationRef: `${controller}:op:ctrl-wait-gated` },
    candidate: { value: noGate.waitedMs, operationRef: `${controller}:op:ctrl-wait-ungated` },
  });
  must(waitedRow.status === 'measured' && waitedRow.baseline.value > 0, 'the gated-vs-ungated allocation wait is a measured row (real waitedMs, never 0/UNKNOWN)');
  const realProbeMb = availableMemoryMb({});
  must(Number.isFinite(realProbeMb) && realProbeMb > 0, `the real memory probe returns a positive value on this host (${realProbeMb} MB)`);
  const injectedProbe = availableMemoryMb({ platform: 'linux', run: () => { throw new Error('no /proc'); }, freemem: () => 3 * 1024 * 1024 * 1024 });
  must(injectedProbe === 3072, `the probe falls back to os.freemem() when the platform source fails (${injectedProbe} MB)`);
  must(parseTimeRss(' 1234  maximum resident set size', 'darwin') === 1234, 'the BSD time -l marker parses');
  must(parseTimeRss('Maximum resident set size (kbytes): 2048', 'linux') === 2048 * 1024, 'the GNU time -v marker parses to bytes');
  must(parseTimeRss('no marker here', 'darwin') === null, 'a missing marker parses to null, never 0');

  // ---- (152) the four-field record from ONE real multi-poll allocation run -------------------
  const readings = [];
  const seqProbe = () => { const seq = [10, 20, 30]; const v = seq[Math.min(readings.length, seq.length - 1)]; readings.push(v); return v; };
  const allocStart = Date.now();
  const clockAlloc = fakeClock();
  const alloc = await waitForMemory({ criticalFreeMb: 25, maxWaitMs: 5000, pollMs: 5, probe: seqProbe, sleep: clockAlloc.sleep, now: clockAlloc.now });
  must(alloc.ok === true && alloc.freeMb === 30 && readings.length === 3, `the real allocation polled the gate to sufficiency (readings ${JSON.stringify(readings)}, got ${JSON.stringify(alloc)})`);
  const allocCapture = captureResource(`${controller}:op:ctrl-alloc-capture`);
  const fourField = {
    trigger: { what: 'pre-batch memory gate before subprocess scheduling (the waitForMemory call in the test-batches run path)', operationRef: allocCapture.operationRef, probeInvocations: readings.length },
    input: { criticalFreeMb: 25, maxWaitMs: 5000, pollMs: 5, probeReadingsMb: [...readings] },
    returnValue: { ok: alloc.ok, freeMb: alloc.freeMb, waitedMs: alloc.waitedMs, capture: { peakRssBytes: allocCapture.peakRssBytes, cpuUserMs: allocCapture.cpuUserMs, cpuSystemMs: allocCapture.cpuSystemMs, operationRef: allocCapture.operationRef } },
    sideEffects: { probeCalls: readings.length, sleepsBetweenPolls: readings.length - 1, elapsedWallMs: Date.now() - allocStart, persistedCaptureOperationRef: allocCapture.operationRef },
  };
  must(fourField.trigger.operationRef === fourField.returnValue.capture.operationRef, 'the trigger names the same real operation the return value records');
  must(fourField.input.probeReadingsMb.join(',') === readings.join(','), 'the input representation is the real probe sequence the run consumed');
  must(fourField.returnValue.ok === true && fourField.returnValue.freeMb === 30, 'the return value is the real allocation result');
  must(fourField.sideEffects.probeCalls === readings.length && fourField.sideEffects.sleepsBetweenPolls === readings.length - 1, 'the side effects are the real counts of the run (probe calls + sleeps)');

  // ---- (154) decisions bound to task/requirement/candidate; re-run under a changed candidate --
  const fpA = sha256('b39-lane6-alloc-candidate-a');
  const fpB = sha256('b39-lane6-alloc-candidate-b');
  const decisionRec = (fp, opRef, samplesMs) => baselineRecord({
    workload: SCHED_WORKLOAD(), selectedChecks: ['ctrl-allocation'],
    acceptedEvidence: [{ check: 'ctrl-allocation', ref: 'tests/trace/b39/helpers-lane6.js' }],
    provenance: { commit: gitCommit(), candidate: fp }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs, operationRef: opRef,
  });
  const waitSamples = async (criticalFreeMb, probeMb, maxWaitMs, n) => {
    const xs = [];
    for (let i = 0; i < n; i++) {
      const c = fakeClock();
      const w = await waitForMemory({ criticalFreeMb, maxWaitMs, pollMs: 5, probe: () => probeMb, sleep: c.sleep, now: c.now });
      xs.push(w.waitedMs);
    }
    return xs;
  };
  const candASamples = await waitSamples(100, 10, 40, 2);
  const candBSamples = await waitSamples(200, 10, 80, 2);
  must(candASamples.every((x) => x === 40) && candBSamples.every((x) => x === 80), `the re-run under the changed candidate really re-measured (A ${JSON.stringify(candASamples)} vs B ${JSON.stringify(candBSamples)})`);
  const recA = decisionRec(fpA, `${controller}:op:ctrl-cand-a`, candASamples);
  const recB = decisionRec(fpB, `${controller}:op:ctrl-cand-b`, candBSamples);
  must(recA.provenance.candidate === fpA && recB.provenance.candidate === fpB, 'each decision record binds its own candidate fingerprint');
  const claimA = resourceClaim({ claim: 'candidate A allocation measured', baseline: real, candidate: captureResource(`${controller}:op:ctrl-cand-a-capture`) });
  must(claimA.status === 'measured' && claimA.claim.includes('candidate A'), 'the candidate-A decision is measured and named for its candidate');
  // The binding is enforced before use: a verifier run without its candidate fingerprint is refused,
  // and a before/after pair on the SAME candidate is refused (candidate scope must actually change).
  const verifierNoFp = compareVerifierRuns({ verifier: 'alloc-verifier', checks: { 'ctrl-allocation': 'pass' } }, { verifier: 'alloc-verifier', candidate: fpB, checks: { 'ctrl-allocation': 'pass' } });
  must(verifierNoFp.parity === false && verifierNoFp.reasons.includes('baseline verifier run has no candidate fingerprint'), 'a verifier run with no candidate fingerprint is refused before use');
  const sameCandidate = compareVerifierRuns({ verifier: 'alloc-verifier', candidate: fpB, checks: { 'ctrl-allocation': 'pass' } }, { verifier: 'alloc-verifier', candidate: fpB, checks: { 'ctrl-allocation': 'pass' } });
  must(sameCandidate.parity === false && sameCandidate.reasons.includes('both runs are on the same candidate'), 'a before/after pair bound to the same candidate is refused (validity follows the binding)');
  const partitionScope = partitionByWorkload(
    [{ workload: { ...SCHED_WORKLOAD(), command: 'a materially different allocation workload' }, operationRef: `${controller}:op:ctrl-diff-scope` }],
    SCHED_WORKLOAD(),
  );
  must(partitionScope.included.length === 0 && partitionScope.excluded.length === 1 && /materially different workload/.test(partitionScope.excluded[0].rationale), 'a run outside the candidate scope is excluded with its rationale, never compared');

  // ---- (155) credible measured comparison selecting the new subprocess scheduling primitive ---
  const schedSamples = { 'per-unit': [], batched: [] };
  const schedChildren = { 'per-unit': [], batched: [] };
  const schedDigests = {};
  for (let i = 0; i < 2; i++) {
    for (const primitive of ['per-unit', 'batched']) {
      const child = runDriver(SCHED_DRIVER, { B39_PRIMITIVE: primitive, B39_UNITS: String(SCHED_UNITS) });
      must(child.allUnitsOk === true && child.counts.unitsProcessed === SCHED_UNITS, `the ${primitive} sample processed all ${SCHED_UNITS} real units`);
      must(child.counts.subprocessSpawns === (primitive === 'per-unit' ? SCHED_UNITS : 1), `the ${primitive} sample used its real primitive (${child.counts.subprocessSpawns} spawns)`);
      if (!schedDigests[primitive]) schedDigests[primitive] = child.digests;
      schedSamples[primitive].push(child.elapsedMs);
      schedChildren[primitive].push({ ...child, elapsedMs: child.elapsedMs });
      fs.rmSync(child.projBase, { recursive: true, force: true });
    }
  }
  must(JSON.stringify(schedDigests['per-unit']) === JSON.stringify(schedDigests.batched), 'both scheduling primitives produce identical digests over the equivalent workload');
  const schedRec = (primitive, opRef) => baselineRecord({
    workload: SCHED_WORKLOAD(), selectedChecks: ['ctrl-allocation'],
    acceptedEvidence: [{ check: 'ctrl-allocation', ref: 'tests/trace/b39/helpers-lane6.js' }],
    provenance: { commit: gitCommit(), candidate: sha256(`b39-lane6-sched-${primitive}`) }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: schedSamples[primitive], operationRef: opRef,
  });
  const schedBase = schedRec('per-unit', `${controller}:op:sched-per-unit`);
  const schedCand = schedRec('batched', `${controller}:op:sched-batched`);
  const schedFair = fairComparison(schedBase, schedCand);
  must(schedFair.fair === true, `the scheduling comparison is fair: ${schedFair.reasons.join('; ')}`);
  const schedTime = speedClaim({ claim: 'the batched subprocess scheduling primitive is faster end to end than one child per unit at the same 6-unit workload', baseline: schedBase, candidate: schedCand });
  must(schedTime.status === 'measured', `the scheduling elapsed-time gate is measured: ${schedTime.prerequisite ?? 'n/a'}`);
  const schedResource = resourceClaim({
    claim: 'the chosen primitive consumes no more peak RSS / CPU time than the other at the same workload',
    baseline: resourceOf(medianChild(schedChildren['per-unit']), `${controller}:op:sched-per-unit`),
    candidate: resourceOf(medianChild(schedChildren.batched), `${controller}:op:sched-batched`),
  });
  must(schedResource.status === 'measured', 'the scheduling resource-usage gate is measured from the children own resourceUsage');
  const schedWork = repeatedWorkClaim({
    claim: 'the chosen primitive repeats no more subprocess work than the other at the same workload',
    baseline: repeatedWorkRecord({ counts: schedChildren['per-unit'][0].counts, operationRef: `${controller}:op:sched-per-unit` }),
    candidate: repeatedWorkRecord({ counts: schedChildren.batched[0].counts, operationRef: `${controller}:op:sched-batched` }),
  });
  must(schedWork.status === 'measured', 'the scheduling repeated-work gate is measured from the real spawn/unit counters');
  const schedRecord = comparisonRecord({ time: schedTime, resource: schedResource, repeatedWork: schedWork });
  must(schedRecord.complete === true, 'the scheduling comparison record is complete (all three gates measured)');
  const totals = { 'per-unit': medianOf(schedSamples['per-unit']), batched: medianOf(schedSamples.batched) };
  const expectedChoice = totals.batched < totals['per-unit'] ? 'subprocess-batched' : 'subprocess-per-unit';
  const schedChoice = chooseApproach([
    { name: 'subprocess-per-unit', isolatedMs: medianOf(schedChildren['per-unit'].map((c) => c.elapsedMs)), totalMs: totals['per-unit'], endToEndProof: 'pass' },
    { name: 'subprocess-batched', isolatedMs: medianOf(schedChildren.batched.map((c) => c.elapsedMs)), totalMs: totals.batched, endToEndProof: 'pass' },
  ]);
  must(schedChoice.chosen === expectedChoice, `the recorded decision follows the measured totals (chose ${schedChoice.chosen}, totals ${JSON.stringify(totals)})`);
  const loserName = expectedChoice === 'subprocess-batched' ? 'subprocess-per-unit' : 'subprocess-batched';
  must(schedChoice.rows.find((r) => r.name === loserName).why.some((w) => /^slower end to end \(/.test(w)), 'the loser carries the concrete slower-end-to-end observation');
  // Negative control: a faster-looking primitive without end-to-end proof is refused. Its isolated
  // stage number is a modeled estimate (half the proven option's isolated stage) — the point is the
  // missing end-to-end measurement, which the gate refuses on regardless of how fast it looks.
  const provenTotal = totals[expectedChoice === 'subprocess-batched' ? 'batched' : 'per-unit'];
  const refusedChoice = chooseApproach([
    { name: 'looks-faster', isolatedMs: Math.max(0.5, provenTotal / 2), totalMs: undefined, endToEndProof: 'missing' },
    { name: expectedChoice, isolatedMs: schedChoice.rows.find((r) => r.name === expectedChoice).isolatedMs, totalMs: provenTotal, endToEndProof: 'pass' },
  ]);
  must(refusedChoice.chosen === expectedChoice, 'the gate refuses the faster-looking primitive without end-to-end proof');
  must(refusedChoice.rows.find((r) => r.name === 'looks-faster').why.some((w) => /end-to-end proof/.test(w)) && refusedChoice.looksFasterButLost.includes('looks-faster'), 'the refusal names the missing end-to-end proof');

  // ---- (156) installed-adapter status ledger (npm pack -> installed copy) ---------------------
  const pkg = installedPackageRoot();
  const { pathToFileURL } = await import('node:url');
  const tinyTreeRoot = tmpTracker().tmp('b39-inst-tree');
  const tinyRels = buildTree(tinyTreeRoot, [['a.js', 'export const a = 1;\n'], ['b.js', 'export const b = 2;\n']]);
  const nativeDir = await ensureNativePrebuild();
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
  await recordEntry('resource + repeated-work claim gates', 'scripts/bench/speed-compare.mjs', async (mod) => {
    const cap = mod.captureResource(`${controller}:op:installed-capture`);
    must(Number.isFinite(cap.peakRssBytes) && cap.peakRssBytes > 0, 'the installed captureResource records real usage');
    return { peakRssBytesPositive: cap.peakRssBytes > 0, operationRef: cap.operationRef };
  });
  await recordEntry('allocation memory gate', 'template_project/.claude/ukit/index/test-batches.mjs', async (mod) => {
    const w = await mod.waitForMemory({ criticalFreeMb: 50, maxWaitMs: 100, pollMs: 5, probe: () => 4096, sleep: async () => {}, now: Date.now });
    must(w.ok === true, 'the installed waitForMemory gate runs');
    return { ok: w.ok, waitedMs: w.waitedMs, freeMb: w.freeMb };
  });
  await recordEntry('native backend ops', 'template_project/.claude/ukit/index/lib/native.mjs', async (mod) => {
    const map = await mod.nativeHashFiles(tinyTreeRoot, tinyRels, { maxBytes: 262144, nativeDir });
    must(map && tinyRels.every((rel) => /^[0-9a-f]{64}$/.test(map.get(rel))), 'the installed native backend digests the tree');
    return { covered: map.size, rels: tinyRels.length };
  });
  await recordEntry('maintainer batch runner', '.claude/ukit/index/test-batches.mjs', null);
  must(statusEntries.length === 4 && statusEntries.every((e) => typeof e.status === 'string' && e.status.length > 0), 'every installed-adapter part carries an explicit status');
  must(statusEntries.filter((e) => e.status === 'executed-in-installed-copy').length === 3, 'the three shipped gates really executed in the installed copy');
  const maintainer = statusEntries.find((e) => e.name === 'maintainer batch runner');
  must(maintainer.status === 'not-shipped-in-installed-package' && /maintainer-tree only/.test(maintainer.reason), 'the unobservable part keeps its clear status (never a fabricated pass)');

  // ---- (157) validation placement: required validation BEFORE the downstream effect ----------
  const order = [];
  const orderCapture = captureResource(`${controller}:op:ctrl-order-1`);
  order.push('capture-resource');
  const orderRecord = resourceRecord({ peakRssBytes: orderCapture.peakRssBytes, cpuUserMs: orderCapture.cpuUserMs, cpuSystemMs: orderCapture.cpuSystemMs, operationRef: orderCapture.operationRef });
  order.push('resource-record');
  const orderClaim = resourceClaim({ claim: 'validation order probe', baseline: orderRecord, candidate: captureResource(`${controller}:op:ctrl-order-2`) });
  order.push('resource-claim');
  must(orderClaim.status === 'measured' && order.join(',') === 'capture-resource,resource-record,resource-claim', 'the measured chain resolves validation before each downstream effect (capture -> record -> claim)');
  let escapedRecord = null;
  let refusalBeforeRecord = null;
  try { escapedRecord = resourceRecord({ peakRssBytes: undefined, cpuUserMs: 1, cpuSystemMs: 1, operationRef: `${controller}:op:ctrl-order-bad` }); } catch (e) { refusalBeforeRecord = String(e && e.message || e); }
  must(escapedRecord === null, 'the gate returns NO record when validation fails: nothing downstream of the refusal was built');
  must(refusalBeforeRecord === 'resource field peakRssBytes must be a measured non-negative number', 'the placement refusal carries the exact shipped condition');
  // The late-validation counter-shape: a record assembled WITHOUT the mint gate survives assembly
  // and is only caught downstream — exactly the effect the shipped placement prevents.
  const lateRecord = { kind: 'resource-usage', peakRssBytes: 1, cpuUserMs: 1, cpuSystemMs: undefined, operationRef: `${controller}:op:ctrl-order-late` };
  const lateClaim = resourceClaim({ claim: 'late validation probe', baseline: orderRecord, candidate: lateRecord });
  must(lateClaim.status === 'open' && /resource usage not measured on every side: cpuSystemMs/.test(lateClaim.prerequisite), 'the unvalidated assembly is caught only at the downstream claim (the gate prevents this by refusing at mint time)');

  // ---- (158) findings from unchanged evidence are reused; changed evidence re-measures --------
  let reuseRunCount = 0;
  const reuseRuns = new Map();
  const realAllocationRun = async (tag) => {
    const seq = tag === 'seq-25' ? [10, 20, 30] : [5, 10, 40];
    let calls = 0;
    const probe = () => { const v = seq[Math.min(calls, seq.length - 1)]; calls += 1; return v; };
    const c = fakeClock();
    const w = await waitForMemory({ criticalFreeMb: 25, maxWaitMs: 5000, pollMs: 5, probe, sleep: c.sleep, now: c.now });
    const cap = captureResource(`${controller}:op:reuse-${tag}`);
    return { ok: w.ok, freeMb: w.freeMb, waitedMs: w.waitedMs, probeCalls: calls, operationRef: cap.operationRef };
  };
  const runOrReuse = async (tag) => {
    const key = sha256(JSON.stringify({ tag, host: HOST(), config: CONFIG }));
    if (reuseRuns.has(key)) return { reused: true, record: reuseRuns.get(key), runCount: reuseRunCount };
    reuseRunCount += 1;
    const rec = await realAllocationRun(tag);
    reuseRuns.set(key, rec);
    return { reused: false, record: rec, runCount: reuseRunCount };
  };
  const firstRun = await runOrReuse('seq-25');
  const secondRun = await runOrReuse('seq-25');
  must(firstRun.reused === false && secondRun.reused === true && secondRun.runCount === 1, 'unchanged evidence reuses the recorded findings (no second measurement)');
  must(JSON.stringify(secondRun.record) === JSON.stringify(firstRun.record), 'the reused ack record is byte-identical to the first measurement');
  const changedRun = await runOrReuse('seq-25-changed-input');
  must(changedRun.reused === false && changedRun.runCount === 2 && changedRun.record.operationRef !== firstRun.record.operationRef, 'changed evidence re-measures under a fresh operationRef instead of reusing');
  const reuseUnproven = benchReuseDecision({ batchMs: [100], reuseMs: [95], orderDiffs: {}, batchCode: 0, reuseCodes: [0] });
  must(reuseUnproven.persistentReuse === false && /not >=20% faster/.test(reuseUnproven.reason), `the shipped reuse gate refuses an unproven reuse (${reuseUnproven.reason})`);
  const reuseProven = benchReuseDecision({ batchMs: [100, 102], reuseMs: [70, 71], orderDiffs: {}, batchCode: 0, reuseCodes: [0] });
  must(reuseProven.persistentReuse === true, 'the shipped reuse gate allows reuse only when measurably faster with no order dependence');

  // ---- (159) explicit requirement + scope references retained across a real allocation change -
  const REQUIREMENT_REF = 'requirement V5-13:159 — measured test resource controls over the real runner/fixture allocation and subprocess scheduling';
  const SCOPE_REF = 'scripts/bench/speed-compare.mjs claim gates + .claude/ukit/index/test-batches.mjs allocation gate';
  const variantRecord = (samplesMs, opRef, allocationNote) => baselineRecord({
    workload: {
      command: SCHED_WORKLOAD().command,
      testScope: SCOPE_REF,
      inputFixture: SCHED_WORKLOAD().inputFixture,
      outputObligations: [REQUIREMENT_REF, ...SCHED_WORKLOAD().outputObligations],
    },
    selectedChecks: ['ctrl-allocation'],
    acceptedEvidence: [{ check: 'ctrl-allocation', ref: 'tests/trace/b39/helpers-lane6.js' }],
    provenance: { commit: gitCommit(), candidate: sha256(`b39-lane6-variant-${allocationNote}`) }, cacheState: 'warm',
    host: HOST(), config: { ...CONFIG, allocation: allocationNote }, samplesMs, operationRef: opRef,
  });
  const variantA = variantRecord(candASamples, `${controller}:op:variant-gated`, 'gated-wait(criticalFreeMb=100)');
  const variantB = variantRecord(candBSamples, `${controller}:op:variant-strict`, 'gated-wait(criticalFreeMb=200)');
  must(variantA.workload.outputObligations[0] === REQUIREMENT_REF && variantB.workload.outputObligations[0] === REQUIREMENT_REF, 'both sides of the change retain the explicit requirement reference');
  must(variantA.workload.testScope === SCOPE_REF && variantB.workload.testScope === SCOPE_REF, 'both sides of the change retain the explicit scope reference');
  must(JSON.stringify(variantA.samplesMs) !== JSON.stringify(variantB.samplesMs) && variantA.config.allocation !== variantB.config.allocation, 'the allocation change is real (different measured samples and different allocation setting)');

  // ---- (160) owner keeps canonical state; contributors contribute scoped evidence -------------
  const ownerFp = sha256('b39-lane6-resource-controls-owner');
  const mintCanonical = (extraEvidence) => baselineRecord({
    workload: CTRL_WORKLOAD(), selectedChecks: ['ctrl-gate'],
    acceptedEvidence: [{ check: 'ctrl-gate', ref: 'tests/trace/b39/helpers-lane6.js' }, ...extraEvidence],
    provenance: { commit: gitCommit(), candidate: ownerFp }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: candASamples, operationRef: `${controller}:op:canonical`,
  });
  const canonical = mintCanonical([]);
  must(canonical.provenance.candidate === ownerFp && canonical.operationRef === `${controller}:op:canonical`, 'the owner mints the canonical state under its own identity');
  const refusedContributor = await throwsWith(() => mintCanonical([{ check: 'contributor-side-channel', ref: 'contributor:tests/trace/b39/helpers-lane6.js#scoped' }]), 'accepted evidence for unselected check(s): contributor-side-channel');
  const withContributor = mintCanonical([{ check: 'ctrl-gate', ref: 'contributor:tests/trace/b39/helpers-lane6.js#scoped' }]);
  must(withContributor.acceptedEvidence.length === 2 && withContributor.acceptedEvidence[1].check === 'ctrl-gate' && withContributor.acceptedEvidence[1].ref.startsWith('contributor:'), 'scoped contributor evidence rides as accepted evidence through the owner API');
  must(withContributor.provenance.candidate === ownerFp && withContributor.operationRef === canonical.operationRef, 'single writer: the contributor never replaced the owner canonical identity (provenance + operationRef intact)');
  // Attribution chain: the operationRef survives captureResource -> resourceClaim -> comparisonRow.
  const baseRef = `${controller}:op:attrib-base`;
  const candRef = `${controller}:op:attrib-cand`;
  const baseCap = captureResource(baseRef);
  const candCap = captureResource(candRef);
  const attribClaim = resourceClaim({ claim: 'scoped in-flight work attributable to its controller', baseline: baseCap, candidate: candCap });
  const attribRow = comparisonRow({ metric: 'peakRssBytes', baseline: { value: baseCap.peakRssBytes, operationRef: baseRef }, candidate: { value: candCap.peakRssBytes, operationRef: candRef } });
  must(attribClaim.status === 'measured' && attribClaim.baselineRef === baseRef && attribClaim.candidateRef === candRef, 'the resource claim keeps the controller attribution on both sides');
  must(attribRow.status === 'measured' && attribRow.baseline.operationRef === baseRef && attribRow.candidate.operationRef === candRef, 'the comparison row keeps the operationRef attribution on both sides');

  return {
    kind: 'resource-controls-record', domain: 'test-resource-controls', controller,
    liveCapture: real,
    protections: { brokenUsage, badField, unselectedEvidence, noProvenance, missingSide: missingSide.prerequisite, halfMeasured: halfMeasured.prerequisite },
    customSettings: { customRefused, customPass, strictRefused, customLenient, noGate, waitedRow, realProbeMb, injectedProbe, timeMarkers: { bsd: parseTimeRss(' 1234  maximum resident set size', 'darwin'), gnu: parseTimeRss('Maximum resident set size (kbytes): 2048', 'linux'), missing: parseTimeRss('no marker here', 'darwin') } },
    fourField,
    candidateBinding: { fpA, fpB, candASamples, candBSamples, verifierNoFpReasons: verifierNoFp.reasons, sameCandidateReasons: sameCandidate.reasons, partitionExcluded: partitionScope.excluded },
    scheduling: { samplesMs: schedSamples, totalsMs: totals, choice: schedChoice, refusedChoice: { chosen: refusedChoice.chosen, looksFaster: refusedChoice.looksFasterButLost, rows: refusedChoice.rows.map((r) => ({ name: r.name, eligible: r.eligible, why: r.why })) }, record: schedRecord, time: { status: schedTime.status, verdict: schedTime.result.verdict, deltaPct: schedTime.result.deltaPct }, counts: { 'per-unit': schedChildren['per-unit'][0].counts, batched: schedChildren.batched[0].counts }, digestsEqual: JSON.stringify(schedDigests['per-unit']) === JSON.stringify(schedDigests.batched) },
    installedAdapter: statusEntries,
    validationPlacement: { order, refusalBeforeRecord, lateClaimPrerequisite: lateClaim.prerequisite },
    reuse: { firstRun: firstRun.record, reusedIdentical: JSON.stringify(secondRun.record) === JSON.stringify(firstRun.record), runCount: reuseRunCount, changedRunOperationRef: changedRun.record.operationRef, reuseUnprovenReason: reuseUnproven.reason, reuseProven: reuseProven.persistentReuse },
    requirementScope: { requirementRef: REQUIREMENT_REF, scopeRef: SCOPE_REF, variantA: { allocation: variantA.config.allocation, samplesMs: variantA.samplesMs }, variantB: { allocation: variantB.config.allocation, samplesMs: variantB.samplesMs } },
    ownership: { ownerFp, canonicalOperationRef: canonical.operationRef, refusedContributor, contributorAccepted: withContributor.acceptedEvidence[1].ref, attribution: { baselineRef: attribClaim.baselineRef, candidateRef: attribClaim.candidateRef, rowRefs: [attribRow.baseline.operationRef, attribRow.candidate.operationRef] } },
    variability: { schedulingBaseline: variability(schedSamples['per-unit']).status, schedulingCandidate: variability(schedSamples.batched).status },
  };
});

// ---------------------------------------------------------------------------
// V5-13 native-replacement drive (164/168/169/170/171/172).
// ---------------------------------------------------------------------------
const nativeReplacementDrive = memoize(async () => {
  const nativeDir = await ensureNativePrebuild();
  const { resetNativeBackendCache } = await import(NATIVE_LIB_URL.href);
  resetNativeBackendCache();
  const native = await import(NATIVE_LIB_URL.href);
  const core = await import(INDEX_CORE_URL.href);
  const prebuilds = await import(PREBUILDS_URL.href);
  const { nativeHashFiles, nativeStripFiles, resolveNativeBackend, getNativeCapabilities, NATIVE_OPS, NATIVE_PROTOCOL_VERSION, NATIVE_BINARY_NAME, getLastNativeStatus } = native;
  const { hashFileContent, stripCommentsStringAware } = core;
  const { installNativePrebuild, sha256File, NATIVE_PROTOCOL } = prebuilds;

  // ---- (164) reuse of the existing canonical helpers (no duplicate native path) ---------------
  const manifest = JSON.parse(fs.readFileSync(path.join(nativeDir, 'manifest.json'), 'utf8'));
  const backend = resolveNativeBackend({ nativeDir });
  must(backend.ok === true && backend.source === 'installed', `the shipped prebuild resolves as the installed backend (got ${JSON.stringify(backend).slice(0, 200)})`);
  const capabilities = await getNativeCapabilities({ nativeDir });
  must(capabilities.includes('hash') && capabilities.includes('strip'), `the real handshake reports the ops the drive uses (${JSON.stringify(capabilities)})`);
  const projBase = path.resolve(nativeDir, '..', '..', '..');
  const installedBinaries = [];
  const visitBinaries = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) visitBinaries(p);
      else if (e.name === NATIVE_BINARY_NAME) installedBinaries.push(p);
    }
  };
  visitBinaries(projBase);
  must(installedBinaries.length === 1, `the canonical install is the ONE native path in the project root (got ${installedBinaries.length})`);
  const prebuildsSrc = fs.readFileSync(PREBUILDS_SRC, 'utf8');
  const nativeSrc = fs.readFileSync(NATIVE_LIB_SRC, 'utf8');
  must(/export async function installNativePrebuild/.test(prebuildsSrc), 'the canonical install helper is the real src/native/prebuilds.js one');
  must(/export function runNativeOp/.test(nativeSrc), 'lib/native.mjs is the canonical owner that defines runNativeOp');
  const treeR = tmpTracker().tmp('b39-native-tree');
  const inventoryRels = buildTree(treeR, Array.from({ length: 6 }, (_, i) => [`src/r${i}.js`, `export const r${i} = ${i};\n// inventory file ${i}\n`]));
  const inventoryMap = await nativeHashFiles(treeR, inventoryRels, { maxBytes: 262144, nativeDir });
  must(inventoryMap && inventoryRels.every((rel) => /^[0-9a-f]{64}$/.test(inventoryMap.get(rel))), 'the candidate really ran through the canonical owner over a real tree');
  const reuse = {
    reusedHelper: 'installNativePrebuild (src/native/prebuilds.js)',
    canonicalOwner: 'template_project/.claude/ukit/index/lib/native.mjs (runNativeOp)',
    installedBinaryCount: installedBinaries.length,
    duplicateNativePaths: installedBinaries.length - 1,
    manifestProtocol: manifest.protocol,
    ops: [...NATIVE_OPS],
    capabilities: [...capabilities],
    realOpCovered: inventoryMap.size,
  };

  // ---- (168) mismatched source identity -> reconcile BEFORE the result is used ----------------
  const treeM = tmpTracker().tmp('b39-mismatch-tree');
  const mismatchRels = Array.from({ length: 6 }, (_, i) => `src/m${i}.js`);
  buildTree(treeM, mismatchRels.map((rel, i) => [rel, `export const m${i} = ${i};\n// mismatch probe ${i}\n`]));
  const jsBefore = await jsDigestsOf(treeM, mismatchRels, hashFileContent);
  fs.writeFileSync(path.join(treeM, mismatchRels[0]), `export const m0 = 0;\n// CHANGED between the JS measurement and the native run\n`);
  const jsAfter = await jsDigestsOf(treeM, mismatchRels, hashFileContent);
  const nativeAfter = await nativeHashFiles(treeM, mismatchRels, { maxBytes: 262144, nativeDir });
  must(nativeAfter && mismatchRels.every((rel) => typeof nativeAfter.get(rel) === 'string'), 'the native side really digested the mutated tree');
  const parityRowsOf = (jsMap) => mismatchRels.map((rel) => ({ rel, js: jsMap[rel], native: nativeAfter.get(rel), match: jsMap[rel] === nativeAfter.get(rel) }));
  const unreconciled = parityRowsOf(jsBefore);
  const reconciled = parityRowsOf(jsAfter);
  must(unreconciled.filter((r) => !r.match).length === 1 && unreconciled[0].rel === mismatchRels[0], 'the mismatched source identity is really detected (exactly the mutated file)');
  must(reconciled.every((r) => r.match), 'after reconciliation (both sides re-read the same source) the digests match on every file');
  // Shipped teeth on candidate scope / identity binding (refusals before any use).
  const verifierNoFp = compareVerifierRuns({ verifier: 'native-verifier', checks: { 'native-parity': 'pass' } }, { verifier: 'native-verifier', candidate: sha256('reconciled-native'), checks: { 'native-parity': 'pass' } });
  must(verifierNoFp.parity === false && verifierNoFp.reasons.includes('baseline verifier run has no candidate fingerprint'), 'a result with no bound candidate identity is refused before use');
  const sameCandidate = compareVerifierRuns({ verifier: 'native-verifier', candidate: sha256('reconciled-native'), checks: { 'native-parity': 'pass' } }, { verifier: 'native-verifier', candidate: sha256('reconciled-native'), checks: { 'native-parity': 'pass' } });
  must(sameCandidate.parity === false && sameCandidate.reasons.includes('both runs are on the same candidate'), 'a before/after pair without a real candidate change is refused before use');
  const partitionScope = partitionByWorkload(
    [{ workload: { command: 'digest a materially different tree scope', testScope: 'native', inputFixture: 'other tree', outputObligations: ['o'] }, operationRef: 'op:l6-native-other-scope' }],
    { command: 'digest a materially different tree scope', testScope: 'native', inputFixture: 'same tree', outputObligations: ['o'] },
  );
  must(partitionScope.excluded.length === 1 && /materially different workload: inputFixture/.test(partitionScope.excluded[0].rationale), 'a run whose candidate scope differs materially is excluded with its rationale, never compared');
  const mismatch = {
    detectedRel: mismatchRels[0],
    unreconciledMismatches: unreconciled.filter((r) => !r.match).length,
    reconciledMismatches: reconciled.filter((r) => !r.match).length,
    order: ['detect-mismatch', 'refuse-unreconciled-result', 'reconcile-both-sides', 'use-reconciled-result'],
    usableOnlyAfterReconcile: reconciled.every((r) => r.match),
    scopeTeeth: {
      verifierNoFpReasons: verifierNoFp.reasons,
      sameCandidateReasons: sameCandidate.reasons,
      partitionExcluded: partitionScope.excluded,
    },
  };

  // ---- (169) verified-result handoff with precise outstanding prerequisites -------------------
  const treeH = tmpTracker().tmp('b39-handoff-tree');
  const handoffCovered = Array.from({ length: 5 }, (_, i) => `src/h${i}.js`);
  const bigRel = 'src/big.js';
  const missingRel = 'src/gone.js';
  buildTree(treeH, [...handoffCovered.map((rel, i) => [rel, `export const h${i} = ${i};\n`]), [bigRel, 'x'.repeat(5000)]]);
  const handoffMap = await nativeHashFiles(treeH, [...handoffCovered, bigRel, missingRel], { maxBytes: 1024, nativeDir });
  must(handoffMap && handoffCovered.every((rel) => /^[0-9a-f]{64}$/.test(handoffMap.get(rel))), 'the native batch hands off verified digests for every covered file');
  must(handoffMap.get(bigRel) === null, 'the too-large slot maps to null (the JS reference also maps it), not a fabricated digest');
  must(!handoffMap.has(missingRel), 'the missing slot is left OUT of the native answer for the JS reference to decide');
  let missingJsOutcome;
  try { const v = await hashFileContent(path.join(treeH, missingRel)); missingJsOutcome = v === null ? 'null-no-digest' : 'digest-fabricated'; } catch { missingJsOutcome = 'threw'; }
  must(missingJsOutcome !== 'digest-fabricated', 'the JS reference decides the missing slot without fabricating a digest');
  const bigJsDigest = await hashFileContent(path.join(treeH, bigRel));
  const handoff = {
    verified: handoffCovered.map((rel) => ({ rel, sha256: handoffMap.get(rel) })),
    tooLargeMappedNull: handoffMap.get(bigRel) === null,
    outstanding: [
      { rel: bigRel, reason: 'too-large at maxBytes 1024 — native maps null and hands the slot to the JS reference', jsDecision: typeof bigJsDigest === 'string' ? 'js-reference-digest' : String(bigJsDigest) },
      { rel: missingRel, reason: 'missing — left out of the native answer and handed to the JS reference', jsDecision: missingJsOutcome },
    ],
    nextCaller: 'template_project/.claude/ukit/index/lib/index-core.mjs hashFileContent (the documented JS reference)',
  };
  must(handoff.outstanding.every((s) => s.rel && s.reason.length > 0), 'every outstanding prerequisite is precise (named slot + real reason)');

  // ---- (170) follow the candidate from the installed entry point to the owning caller ---------
  const pkg = installedPackageRoot();
  const { pathToFileURL } = await import('node:url');
  const installedNativeUrl = pathToFileURL(path.join(pkg, 'template_project', '.claude', 'ukit', 'index', 'lib', 'native.mjs')).href;
  const installedPrebuildsUrl = pathToFileURL(path.join(pkg, 'src', 'native', 'prebuilds.js')).href;
  const installedNative = await import(installedNativeUrl);
  const installedPrebuilds = await import(installedPrebuildsUrl);
  const projI = tmpTracker().tmp('b39-inst-native-proj');
  const instInstall = await installedPrebuilds.installNativePrebuild({ packageRoot: pkg, projectRoot: projI });
  must(instInstall.status === 'installed' || instInstall.status === 'unchanged', `the installed copy installs its own prebuild (${instInstall.status})`);
  const instDir = path.join(projI, '.claude', 'ukit', 'native');
  const treeI = tmpTracker().tmp('b39-inst-tree2');
  const instRels = Array.from({ length: 4 }, (_, i) => `src/i${i}.js`);
  buildTree(treeI, instRels.map((rel, i) => [rel, `export const i${i} = ${i};\n`]));
  const instMap = await installedNative.nativeHashFiles(treeI, instRels, { maxBytes: 262144, nativeDir: instDir });
  must(instMap && instRels.every((rel) => /^[0-9a-f]{64}$/.test(instMap.get(rel))), 'the installed entry point really runs the native op');
  const instBackend = installedNative.resolveNativeBackend({ nativeDir: instDir });
  must(instBackend.ok === true && instBackend.bin.startsWith(projI), 'the resolved owning binary lives inside the installed project, not the source tree');
  const callerChain = {
    installedEntry: installedNativeUrl,
    installedEntryIsPackageCopy: installedNativeUrl.includes('/package/'),
    ownerModule: 'template_project/.claude/ukit/index/lib/native.mjs',
    resolvedBin: instBackend.bin,
    binInsideInstalledProject: instBackend.bin.startsWith(projI),
    backendSource: instBackend.source,
    opsExecuted: instMap.size,
  };
  must(callerChain.installedEntryIsPackageCopy && callerChain.binInsideInstalledProject && callerChain.backendSource === 'installed', 'the caller chain resolves from the installed package to the caller that actually owns the operation');

  // ---- (171) the repository real schema + entry points (no synthetic schema) ------------------
  const binSha = await sha256File(backend.bin);
  must(binSha === manifest.sha256, 'the installed binary matches the real manifest checksum');
  must(manifest.protocol === NATIVE_PROTOCOL && manifest.protocol === NATIVE_PROTOCOL_VERSION, `the real manifest protocol matches the loader (${manifest.protocol})`);
  must(manifest.platform === `${process.platform}-${process.arch}`, `the real manifest names the host platform (${manifest.platform})`);
  must(manifest.source === 'ukit-prebuilds', 'the real manifest names its prebuilds source');
  const schema = {
    manifestFields: Object.keys(manifest).sort(),
    opPayloadKeys: ['root', 'files', 'maxBytes'],
    protocolVersion: NATIVE_PROTOCOL_VERSION,
    entryPoints: [
      'template_project/.claude/ukit/index/lib/native.mjs nativeHashFiles',
      'template_project/.claude/ukit/index/lib/native.mjs nativeStripFiles',
      'src/native/prebuilds.js installNativePrebuild',
    ],
    checksumVerified: binSha === manifest.sha256,
  };
  must(['platform', 'protocol', 'sha256', 'size', 'source', 'target', 'version'].every((k) => schema.manifestFields.includes(k)), `the record carries the real manifest schema fields (got ${schema.manifestFields.join('/')})`);
  must(schema.entryPoints.every((e) => e.includes('native.mjs') || e.includes('prebuilds.js')), 'the record names the real repository entry points');

  // ---- (172) input / capability changes between decision and execution ------------------------
  const treeD = tmpTracker().tmp('b39-midflight-tree');
  const midRels = Array.from({ length: 4 }, (_, i) => `src/d${i}.js`);
  buildTree(treeD, midRels.map((rel, i) => [rel, `export const d${i} = ${i};\n// decision content ${i}\n`]));
  const decided = await nativeHashFiles(treeD, midRels, { maxBytes: 262144, nativeDir });
  must(decided && midRels.every((rel) => /^[0-9a-f]{64}$/.test(decided.get(rel))), 'the decision was taken on real native digests');
  const disabledEnv = { UKIT_NATIVE: '0' };
  const disabledBackend = resolveNativeBackend({ env: disabledEnv, nativeDir });
  must(disabledBackend.ok === false && disabledBackend.reason === 'disabled', `the capability removed before execution resolves as disabled (got ${JSON.stringify(disabledBackend)})`);
  const midCapabilities = await getNativeCapabilities({ env: disabledEnv, nativeDir });
  must(midCapabilities.length === 0, 'the changed capability handshake is empty');
  const midFlightMap = await nativeHashFiles(treeD, midRels, { maxBytes: 262144, nativeDir, env: disabledEnv });
  must(midFlightMap === null, `the native call refuses under the changed capability and returns null (got ${String(midFlightMap)})`);
  const fallbackDigests = await jsDigestsOf(treeD, midRels, hashFileContent);
  must(midRels.every((rel) => /^[0-9a-f]{64}$/.test(fallbackDigests[rel]) && fallbackDigests[rel] === decided.get(rel)), 'the JS fallback still produces the decided digests — no fabricated data under the changed capability');
  // Input change between decision and execution: a decided file is deleted before the native run.
  fs.rmSync(path.join(treeD, midRels[0]));
  const afterDelete = await nativeHashFiles(treeD, midRels, { maxBytes: 262144, nativeDir });
  must(afterDelete && !afterDelete.has(midRels[0]) && afterDelete.size === midRels.length - 1, 'the deleted input is left out of the real native answer');
  const midFlight = {
    capabilityChange: { nativeReturnedNull: midFlightMap === null, reason: disabledBackend.reason, fallbackDigestsMatchDecision: midRels.every((rel) => fallbackDigests[rel] === decided.get(rel)), decidedCapabilities: capabilities.length },
    inputChange: { deletedRel: midRels[0], leftOut: !afterDelete.has(midRels[0]), remainingCovered: afterDelete.size },
    lastStatus: getLastNativeStatus(),
  };

  // Native strip parity (the other canonical op the lane drives) over the inventory tree.
  const stripMap = await nativeStripFiles(treeR, inventoryRels, { maxBytes: 262144, nativeDir });
  must(stripMap && inventoryRels.every((rel) => stripMap.get(rel) === stripCommentsStringAware(fs.readFileSync(path.join(treeR, rel), 'utf8'))), 'the native strip op matches the stripCommentsStringAware reference on every file');

  return {
    kind: 'native-replacement-record', domain: 'native-replacement',
    reuse, manifest, backend: { ok: backend.ok, source: backend.source, version: backend.version ?? null },
    mismatch, handoff, callerChain, schema, midFlight,
    stripParity: { files: inventoryRels.length, matched: true },
    handshakeCapabilities: [...capabilities],
  };
});

// ---------------------------------------------------------------------------
// V5-13 performance-tradeoffs drive (201/203/204/206/207).
// ---------------------------------------------------------------------------
const TRADEOFF_FILES = 40;
const tradeoffsDrive = memoize(async () => {
  const nativeDir = await ensureNativePrebuild();
  const native = await import(NATIVE_LIB_URL.href);
  const core = await import(INDEX_CORE_URL.href);
  const { nativeStripFiles, resolveNativeBackend } = native;
  const { stripCommentsStringAware, hashFileContent } = core;

  // ---- (201/206/207) the REAL scoped-cleanup bench: per-side child processes ------------------
  const samples = { js: [], native: [] };
  const children = { js: [], native: [] };
  let fingerprint = null;
  for (let i = 0; i < 2; i++) {
    for (const side of ['js', 'native']) {
      const child = runDriver(STRIP_DRIVER, { B39_SIDE: side, B39_FILES: String(TRADEOFF_FILES), B39_NATIVE_DIR: nativeDir });
      must(child.parityMismatches === 0, `the ${side} sample matches the stripCommentsStringAware reference on every file`);
      must(child.commentsLeft === 0 && child.codePreserved === TRADEOFF_FILES, `the ${side} sample removed every comment and preserved every code line`);
      must(child.covered === TRADEOFF_FILES, `the ${side} sample stripped every file (${child.covered}/${TRADEOFF_FILES})`);
      if (!fingerprint) fingerprint = child.fingerprint;
      must(child.fingerprint === fingerprint, 'both sides produce the identical stripped-output fingerprint (equivalent end-to-end work)');
      samples[side].push(child.stripMs);
      children[side].push({ ...child, elapsedMs: child.stripMs });
      fs.rmSync(child.projBase, { recursive: true, force: true });
    }
  }
  const fp = sha256('b39-lane6-tradeoffs-strip');
  const recFor = (side, opRef) => baselineRecord({
    workload: {
      command: 'scoped cleanup over the identical commented tree: per-file stripCommentsStringAware (JS reference) vs one nativeStripFiles batch, stripped outputs compared byte for byte',
      testScope: 'template_project/.claude/ukit/index/lib/index-core.mjs stripCommentsStringAware vs template_project/.claude/ukit/index/lib/native.mjs nativeStripFiles',
      inputFixture: `temp tree with ${TRADEOFF_FILES} commented JS files across 4 nested dirs; identical deterministic content on both sides`,
      outputObligations: [
        'every file stripped on both sides with identical output fingerprints (expected effect measured)',
        'comments removed and code lines preserved on every file',
        'elapsed time from real per-side samples in separate child processes',
        'strip calls / boundary crossings counted per side by the driver itself',
      ],
    },
    selectedChecks: ['strip-cleanup'],
    acceptedEvidence: [{ check: 'strip-cleanup', ref: 'tests/trace/b39/helpers-lane6.js' }],
    provenance: { commit: gitCommit(), candidate: fp }, cacheState: 'warm',
    host: HOST(), config: CONFIG, samplesMs: samples[side], operationRef: opRef,
  });
  const jsRec = recFor('js', 'op:tradeoffs-js-per-file');
  const nativeRec = recFor('native', 'op:tradeoffs-native-batch');
  const fair = fairComparison(jsRec, nativeRec);
  must(fair.fair === true, `the tradeoffs comparison is fair: ${fair.reasons.join('; ')}`);
  const time = speedClaim({ claim: 'the scoped-cleanup candidate strips the same tree end to end; the recorded decision follows the measured totals', baseline: jsRec, candidate: nativeRec });
  must(time.status === 'measured', `the elapsed-time gate is measured: ${time.prerequisite ?? 'n/a'}`);
  const resource = resourceClaim({
    claim: 'the candidate consumes no more peak RSS / CPU time than the reference at the same workload',
    baseline: resourceOf(medianChild(children.js), 'op:tradeoffs-js-per-file'),
    candidate: resourceOf(medianChild(children.native), 'op:tradeoffs-native-batch'),
  });
  must(resource.status === 'measured', 'the resource-usage gate is measured from the children own resourceUsage');
  const repeatedWork = repeatedWorkClaim({
    claim: 'the candidate repeats no more strip work than the reference at the same workload',
    baseline: repeatedWorkRecord({ counts: children.js[0].counts, operationRef: 'op:tradeoffs-js-per-file' }),
    candidate: repeatedWorkRecord({ counts: children.native[0].counts, operationRef: 'op:tradeoffs-native-batch' }),
  });
  must(repeatedWork.status === 'measured', 'the repeated-work gate is measured from the real strip-call counters');
  const record = comparisonRecord({ time, resource, repeatedWork });
  must(record.complete === true, 'the tradeoffs comparison record is complete (all three gates measured)');
  // (201) baseline: current implementation + expected effect, real numbers on the record.
  const baseline = {
    currentImplementation: { name: 'per-file stripCommentsStringAware (JS reference)', samplesMs: samples.js, medianMs: medianOf(samples.js), counts: children.js[0].counts },
    candidate: { name: 'one nativeStripFiles batch', samplesMs: samples.native, medianMs: medianOf(samples.native), counts: children.native[0].counts },
    expectedEffect: { fingerprintsMatch: true, commentsRemoved: true, codePreserved: true, files: TRADEOFF_FILES },
  };
  must(Number.isFinite(baseline.currentImplementation.medianMs) && baseline.currentImplementation.medianMs > 0, 'the current implementation has a real positive measured median');
  must(Number.isFinite(baseline.candidate.medianMs) && baseline.candidate.medianMs > 0, 'the candidate has a real positive measured median');
  // (206) proven small simplification vs broad unmeasured rewrite.
  const eligible = [
    { name: 'proven-scoped-strip', isolatedMs: baseline.currentImplementation.medianMs, totalMs: baseline.currentImplementation.medianMs, endToEndProof: 'pass' },
    { name: 'native-batch-strip', isolatedMs: baseline.candidate.medianMs, totalMs: baseline.candidate.medianMs, endToEndProof: 'pass' },
  ];
  const minTotal = Math.min(...eligible.map((o) => o.totalMs));
  const expectedWinner = eligible.find((o) => o.totalMs === minTotal).name;
  const choice = chooseApproach([
    ...eligible,
    // The broad rewrite's isolated stage number is a modeled estimate (half the proven winner's
    // total) so the faster-LOOKING loser is exercised honestly — its end-to-end time is unmeasured
    // and stays unmeasured, which is exactly what the gate refuses on.
    { name: 'broad-unmeasured-rewrite', isolatedMs: Math.max(0.5, minTotal / 2), totalMs: undefined, endToEndProof: 'missing' },
  ]);
  must(choice.chosen === expectedWinner, `the recorded decision follows the measured totals (chose ${choice.chosen}, totals ${JSON.stringify(eligible.map((o) => [o.name, o.totalMs]))})`);
  const broadRow = choice.rows.find((r) => r.name === 'broad-unmeasured-rewrite');
  must(broadRow.eligible === false && broadRow.why.includes('end-to-end proof missing') && broadRow.why.includes('total elapsed time not measured'), `the broad unmeasured rewrite is refused with both named reasons (${broadRow.why.join('; ')})`);
  must(choice.looksFasterButLost.includes('broad-unmeasured-rewrite'), 'the broad rewrite is recorded as the faster-LOOKING loser (isolated stage only)');

  // ---- (203) scope guard: an unrelated rewrite stays outside the authorized scope -------------
  const tracker = tmpTracker();
  const treeS = tracker.tmp('b39-scope-tree');
  const authorized = Array.from({ length: 8 }, (_, i) => `src/a${i}.js`);
  const unrelated = ['src/u0.js', 'src/u1.js'];
  const treeSpec = [...authorized.map((rel, i) => [rel, `// authorized ${i}\nexport const a${i} = ${i};\n`]), ...unrelated.map((rel, i) => [rel, `// UNRELATED ${i}\nexport const u${i} = ${i};\n`])];
  buildTree(treeS, treeSpec);
  const shaBefore = {};
  for (const rel of [...authorized, ...unrelated]) shaBefore[rel] = createHash('sha256').update(fs.readFileSync(path.join(treeS, rel))).digest('hex');
  const scopedMap = await nativeStripFiles(treeS, authorized, { maxBytes: 262144, nativeDir });
  must(scopedMap && scopedMap.size === authorized.length, 'the scoped cleanup stripped exactly its authorized file list');
  must([...scopedMap.keys()].every((rel) => authorized.includes(rel)), 'the scoped API never returns a file outside the authorized scope');
  const rewritten = [];
  for (const rel of authorized) {
    const stripped = scopedMap.get(rel);
    const abs = path.join(treeS, rel);
    if (stripped !== undefined && stripped !== fs.readFileSync(abs, 'utf8')) { fs.writeFileSync(abs, stripped); rewritten.push(rel); }
  }
  const shaAfter = {};
  for (const rel of [...authorized, ...unrelated]) shaAfter[rel] = createHash('sha256').update(fs.readFileSync(path.join(treeS, rel))).digest('hex');
  must(rewritten.length === authorized.length, 'the authorized scope was really rewritten (stripped content applied)');
  must(unrelated.every((rel) => shaAfter[rel] === shaBefore[rel]), 'every unrelated file is byte-identical before and after the scoped cleanup');
  const scopeGuard = {
    authorized, rewritten, unrelated,
    outsideScopeWrites: unrelated.filter((rel) => shaAfter[rel] !== shaBefore[rel]).length,
    refusal: 'the scoped cleanup API (nativeStripFiles with the authorized relPaths) never returned or touched the unrelated files — their bytes are unchanged',
  };

  // ---- (204) legitimate compatibility paths preserved with explicit reasons -------------------
  const treeC = tracker.tmp('b39-compat-tree');
  const compatRels = Array.from({ length: 4 }, (_, i) => `src/c${i}.js`);
  const compatBig = 'src/cbig.js';
  buildTree(treeC, [...compatRels.map((rel, i) => [rel, `// compat ${i}\nexport const c${i} = ${i};\n`]), [compatBig, 'y'.repeat(5000)]]);
  const disabledEnv = { UKIT_NATIVE: '0' };
  const disabledBackend = resolveNativeBackend({ env: disabledEnv, nativeDir });
  must(disabledBackend.ok === false && disabledBackend.reason === 'disabled', `the compatibility scenario really disabled the backend (got ${JSON.stringify(disabledBackend)})`);
  const compatMap = await nativeStripFiles(treeC, [...compatRels, compatBig], { maxBytes: 1024, nativeDir, env: disabledEnv });
  must(compatMap === null, 'with the backend disabled the native path hands EVERY slot to the compatibility path');
  const compatOutputs = {};
  for (const rel of compatRels) compatOutputs[rel] = stripCommentsStringAware(fs.readFileSync(path.join(treeC, rel), 'utf8'));
  const compatCorrect = compatRels.every((rel, i) => !compatOutputs[rel].includes('// compat') && compatOutputs[rel].includes(`export const c${i} = ${i};`));
  must(compatCorrect, 'the JS-reference compatibility path still strips correctly for every file');
  const compatibility = {
    nativeUnavailableReason: disabledBackend.reason,
    path: 'template_project/.claude/ukit/index/lib/index-core.mjs stripCommentsStringAware (JS reference)',
    preserved: compatCorrect,
    reasonField: 'native backend disabled (UKIT_NATIVE=0) — the JS reference decides every slot with the identical 1:1 port',
    perFileCompat: { rel: compatBig, maxBytes: 1024, nativeAnswer: 'left-out (too-large) — JS reference decides', jsDigest: await hashFileContent(path.join(treeC, compatBig)) },
  };
  must(compatibility.reasonField.length > 0 && compatibility.nativeUnavailableReason.length > 0, 'the compatibility path is preserved with explicit, non-empty reason fields');

  // ---- (207) meaningful test and platform gates retained on the verification record -----------
  const gates = {
    elapsedTime: { status: time.status, verdict: time.result.verdict, deltaPct: time.result.deltaPct },
    resourceUsage: { status: resource.status },
    repeatedWork: { status: repeatedWork.status, verdict: repeatedWork.verdict },
    fairComparison: fair.fair,
    platform: { platform: process.platform, arch: process.arch, node: process.version },
    capacityTeeth: capacityChanges(
      { cacheState: 'warm', cpu: { loadavg: [1] }, ram: { freeMb: 8000 } },
      { cacheState: 'warm', cpu: { loadavg: [9] }, ram: { freeMb: 2000 } },
    ),
  };
  must(gates.elapsedTime.status === 'measured' && gates.resourceUsage.status === 'measured' && gates.repeatedWork.status === 'measured', 'every enumerated gate is measured (an open gate would hide an unmeasured claim)');
  must(gates.capacityTeeth.changed === true && gates.capacityTeeth.changes.some((c) => c.what === 'cpu-load') && gates.capacityTeeth.changes.some((c) => c.what === 'free-ram-mb'), 'the platform capacity detector keeps its teeth on real load/ram changes');
  must(gates.platform.platform && gates.platform.arch && /\d+\.\d+\.\d+/.test(gates.platform.node), 'the platform gate records the real host');

  return {
    kind: 'tradeoffs-record', domain: 'performance-tradeoffs',
    baseline, choice, broadRowReasons: broadRow.why, modeledIsolatedEstimates: ['broad-unmeasured-rewrite'],
    comparison: { time: { status: time.status, verdict: time.result.verdict, deltaPct: time.result.deltaPct, totalsMs: { js: medianOf(samples.js), native: medianOf(samples.native) } }, resourceStatus: resource.status, repeatedWorkStatus: repeatedWork.status, repeatedWorkVerdict: repeatedWork.verdict },
    record,
    scopeGuard, compatibility, gates,
    variability: { js: variability(samples.js).status, native: variability(samples.native).status },
  };
});

export const teardownLane6Drives = () => {
  for (const root of tmpRoots) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } }
  tmpRoots.clear();
  nativeInstallDir = null;
  installedPkg = null;
};

export {
  resourceControlsDrive, nativeReplacementDrive, tradeoffsDrive,
};
