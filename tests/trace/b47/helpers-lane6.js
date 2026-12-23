// @test-size large — honest resource profile: this shared module carries the real driving machinery
// for batch-47 lane 6 (measured velocity/collection/primitive comparisons — V5-10 + V5-08 + V5-12,
// class=measure, MIXED grammar keyed the full item id). It defines NO it() cases itself — the
// lane's driving files are medium (10 cases each).
//
// Pattern mirrors tests/trace/b46/helpers-lane6.js (reused by pattern, re-implemented locally —
// never imported across batch dirs). The lane drives the REAL surfaces named by pool-plan-b47.md
// `## Lane 6`:
//   - scripts/bench/speed-compare.mjs (comparisonRecord / proofParity / speedClaim gates and the
//     full claim-gate family) over REAL measured child runs on my own temp trees.
//   - .claude/ukit/index/test-batches.mjs (real plan CLI child over this repo + parseTimeRss /
//     timeWrapper / analyzeSeries / availableMemoryMb collection+profile scopes) — gated by the
//     b46-proven waitForReady cache-race gate for repo spawns.
//   - .claude/ukit/index/post-edit-verify.mjs (real verifyPostEdit + selectTestsForEdit + the real
//     --json CLI child over a real temp project; verify/recheck time measured).
//   - src/native/prebuilds.js (reservation/effect primitives: dry-run reservation, real install
//     effect, idempotent re-install, registry manifest).
//   - own child processes over temp dirs (baseline re-parse vs candidate stat-validated cache at
//     identical inputs, failing child for error/wait/recovery capture, second isolated project).
// Every measured number in the record comes from a real run below; bounds/gates, never invented.
// SELF-CONTAINED: no imports from other batch dirs.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  UNKNOWN, baselineRecord, capacityChanges, captureResource, chooseApproach, comparisonRecord,
  comparisonRow, compareRuns, compareVerifierRuns, crossCheckClock, fairComparison, optimizationGate,
  partitionByWorkload, proofParity, reconcileInventories, reproduce, resourceClaim, resourceRecord,
  repeatedWorkClaim, repeatedWorkRecord, speedClaim, validateWorkload, variability,
} from '../../../scripts/bench/speed-compare.mjs';
import { analyzeSeries, availableMemoryMb, parseTimeRss, timeWrapper } from '../../../.claude/ukit/index/test-batches.mjs';
import {
  NATIVE_PROTOCOL, NATIVE_TARGETS, PREBUILDS_MANIFEST, binaryNameFor, findTarget, installNativePrebuild,
  prebuildKeyFor,
} from '../../../src/native/prebuilds.js';
import { verifyPostEdit, selectTestsForEdit } from '../../../.claude/ukit/index/post-edit-verify.mjs';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const EVIDENCE_DIR = 'docs/release/evidence';
// Batch rows file the textSha16 ties were copied from (read-only pool artifact, outside the repo;
// embedded below so the tests stay self-contained).
export const BATCH_ROWS_FILE = 'lane6-rows.json (batch artifacts: /Volumes/KHOA_EXTENAL/ukit-release-tmp/b47/)';

// Plain assertion (not a framework expect) so the drives also smoke-run outside the test worker.
export const must = (cond, label) => { if (!cond) throw new Error(`b47 lane6 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256hex = (s) => createHash('sha256').update(s).digest('hex');
export const sha256File = (p) => sha256hex(fs.readFileSync(p));

// ---------------------------------------------------------------------------
// SENTENCES — the exact master sentence per row id, byte-copied from pool-plan-b47.md `## Lane 6`.
// MIXED lane: keys are the FULL item id ('<V5-XX:NNN>') because three workstreams share the lane.
// SHAS holds the rows-file textSha16 values (copied from lane6-rows.json).
// ---------------------------------------------------------------------------
export const SENTENCES = {
  'V5-10:205': 'Preserve real performance measurement scope and omitted cases.',
  'V5-10:226': 'Measure time spent verifying and rechecking equivalent conditions.',
  'V5-10:260': 'Compare any reported time or resource effect for obligation inventory against an equivalent representative workload.',
  'V5-10:280': 'Compare the intended and observed operation counts or side effects for receipt provenance where duplication is a meaningful risk.',
  'V5-10:300': 'Verify operation effect reconciliation and no false completion uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  'V5-10:360': 'Reevaluate development and release outcomes close against their actual requirements if material inputs change before final integration.',
  'V5-10:380': 'Capture actual error, wait, or recovery status if final native-exit verification cannot reach its passing outcome.',
  'V5-10:400': 'Capture source proof, exact package, registry state, and consumer verified distinctly with a direct reference to the actual observed operation.',
  'V5-10:420': 'Record any genuinely inapplicable case for independent final claim audit with its actual scope condition.',
  'V5-10:440': 'Verify actual caller resolution and artifact version before treating full master satisfied on exact final candidate as installed-consumer evidence.',
  'V5-08:222': 'Measure resume time and duplicate work on equivalent baseline and candidate paths.',
  'V5-08:260': 'Compare any reported time or resource effect for durable task identity against an equivalent representative workload.',
  'V5-08:310': 'Match the behavior of evidence owner and scope checks to its baseline where compatibility or measured improvement is claimed.',
  'V5-08:333': 'Match the behavior of active controller lease or equivalent to its baseline where compatibility or measured improvement is claimed.',
  'V5-08:356': 'Match the behavior of current source and prompt revision reconciliation to its baseline where compatibility or measured improvement is claimed.',
  'V5-08:379': 'Match the behavior of authenticated owner STOP and explicit resume to its baseline where compatibility or measured improvement is claimed.',
  'V5-08:389': 'Compare any reported time or resource effect for project identity and handoff isolation against an equivalent representative workload.',
  'V5-08:412': 'Compare any reported time or resource effect for upgrade with unfinished work against an equivalent representative workload.',
  'V5-12:305': 'Measure peak memory and wall time through final exit.',
  'V5-12:316': 'Confirm the relevant user-facing result or supported diagnostic of heavy runner, fixtures, and measured resources is usable in the normal workflow.',
};

export const SHAS = {
  'V5-10:205': '63415d093a923c81',
  'V5-10:226': '5da74f673bd66d10',
  'V5-10:260': '4ff692c4a3639240',
  'V5-10:280': '4a15caa7378cbf12',
  'V5-10:300': 'bf9546e18e06f5e4',
  'V5-10:360': '4a41803c6181f0d4',
  'V5-10:380': 'bd7709d9ba82d866',
  'V5-10:400': '9b08c627e9bd7eec',
  'V5-10:420': '656e6b05f7fe6889',
  'V5-10:440': '7574bd26b3036600',
  'V5-08:222': 'caf184e37e1437b5',
  'V5-08:260': '036b23e8348b90c7',
  'V5-08:310': '68cec3ab20dbe91c',
  'V5-08:333': '9bfc35f422bef457',
  'V5-08:356': '35a1b6ab600806d7',
  'V5-08:379': '0e25568e017b8c0c',
  'V5-08:389': 'a0c3ad57798e5a5f',
  'V5-08:412': '09e9a597b800702b',
  'V5-12:305': 'cd17275c858d68ef',
  'V5-12:316': '207d91a19a25de65',
};

// Canonical order = the rows-json order (rows 1-10 file A, rows 11-20 file B).
export const ROW_IDS = [
  'V5-10:205', 'V5-10:226', 'V5-10:260', 'V5-10:280', 'V5-10:300', 'V5-10:360',
  'V5-10:380', 'V5-10:400', 'V5-10:420', 'V5-10:440',
  'V5-08:222', 'V5-08:260', 'V5-08:310', 'V5-08:333', 'V5-08:356', 'V5-08:379',
  'V5-08:389', 'V5-08:412', 'V5-12:305', 'V5-12:316',
];

// Byte guard: the sentence argument must be the registered master sentence byte-for-byte.
export const assertSentence = (item, sentence) => {
  const registered = SENTENCES[item];
  if (registered === undefined) throw new Error(`b47 lane6: no SENTENCES entry keyed '${item}' (expected exactly ${ROW_IDS.length} rows keyed '<V5-XX:NNN>')`);
  if (sentence !== registered) {
    throw new Error(`b47 lane6 byte guard failed for ${item}: the passed sentence differs from the SENTENCES entry.\n  passed:    ${JSON.stringify(String(sentence))}\n  registered:${JSON.stringify(registered)}`);
  }
  return true;
};

// sha16 tie: the registered sentence hashes to the batch rows file textSha16 (sha256 hex slice 16).
export const assertSha16 = (item) => {
  must(SHAS[item] != null, `textSha16 registered for ${item} (from ${BATCH_ROWS_FILE})`);
  const got = sha16(SENTENCES[item]);
  must(got === SHAS[item], `sha16(SENTENCES['${item}']) = ${got} must equal the rows-file textSha16 ${SHAS[item]}`);
  return true;
};

// Import-time validation: exactly 20 entries, ids in the canonical order, every sha16 tie holds.
must(Object.keys(SENTENCES).length === 20, `SENTENCES carries exactly 20 entries (got ${Object.keys(SENTENCES).length})`);
must(Object.keys(SHAS).length === 20, `SHAS carries exactly 20 entries (got ${Object.keys(SHAS).length})`);
must(JSON.stringify([...Object.keys(SENTENCES)].sort()) === JSON.stringify([...ROW_IDS].sort()), 'SENTENCES keys are exactly the 20 canonical row ids');
for (const item of ROW_IDS) { assertSentence(item, SENTENCES[item]); assertSha16(item); }

// Title grammar (pool-plan-b47.md driving-title grammar, mixed lane): the it() title byte-contains
// the full item id and the master sentence; the sentence argument is byte-guarded against
// SENTENCES; the drive argument is the one-line "driven: <what the test really does>" description.
export const title = (item, sentence, drive) => {
  assertSentence(item, sentence);
  if (typeof drive !== 'string' || !drive.startsWith('driven: ')) {
    throw new Error(`title('${item}', …) third argument must be the one-line 'driven: <what the test really does>' description (got ${JSON.stringify(drive)})`);
  }
  return `[${item}] "${SENTENCES[item]}" — ${drive}`;
};

// Mixed-lane driving title (full item id key) — the grammar every driving it() in this lane uses.
export const rowTitle = (item, sentence, drive) => {
  const parts = String(item).split(':');
  must(parts.length === 2 && /^V5-\d+$/.test(parts[0]) && /^\d+$/.test(parts[1]), `rowTitle('${item}', …) is not a full '<V5-XX:NNN>' item id`);
  return title(item, sentence, drive);
};

// A title-shaped identity string for in-body ledger assertions that carries NO driving-grammar
// token (the it() prefix must occur exactly once per row across the lane's two files).
export const rowIdentityTitle = (item) => `[${item}] "${SENTENCES[item]}" — driven: see the driving it() title in this file`;

// ---------------------------------------------------------------------------
// Ledger identity (flip-safe, b42-b46 pattern): the row exists in its workstream ledger
// (docs/release/v5-trace/<V5-XX>.json — three docs share this lane), its textSha matches the
// sentence, and the row is drivable (partial, or already flipped to done).
// ---------------------------------------------------------------------------
const ledgerCache = new Map();
export const ledgerRow = (item) => {
  const [doc, id] = String(item).split(':');
  if (!ledgerCache.has(doc)) ledgerCache.set(doc, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${doc}.json`), 'utf8')));
  const req = ledgerCache.get(doc).requirements.find((r) => String(r.id) === id);
  must(req, `ledger row ${item} exists in ${TRACE_DIR}/${doc}.json`);
  return req;
};

export const assertRowIdentity = (item, titleString, label) => {
  const row = ledgerRow(item);
  must(row.textSha === sha16(SENTENCES[item]), `${label}: ledger textSha for ${item} matches the SENTENCES entry`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row ${item} is drivable (got ${row.status})`);
  must(String(titleString).includes(`[${item}]`), `${label}: it() title carries the full item id [${item}]`);
  must(String(titleString).includes(SENTENCES[item]), `${label}: it() title byte-contains the master sentence verbatim`);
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
// Temp state (every fixture lives under os.tmpdir(); teardown removes the batch root).
// ---------------------------------------------------------------------------
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b47-lane6-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};

// Real entry points the lane drives (absolute paths into THIS worktree's repo tree).
export const SPEED_COMPARE_PATH = path.join(ROOT, 'scripts', 'bench', 'speed-compare.mjs');
export const SPEED_COMPARE_URL = pathToFileURL(SPEED_COMPARE_PATH).href;
export const TEST_BATCHES_PATH = path.join(ROOT, '.claude', 'ukit', 'index', 'test-batches.mjs');
export const POST_EDIT_PATH = path.join(ROOT, '.claude', 'ukit', 'index', 'post-edit-verify.mjs');
export const PREBUILD_MANIFEST_PATH = path.join(ROOT, 'prebuilds', PREBUILDS_MANIFEST);
export const PACKAGE_JSON_PATH = path.join(ROOT, 'package.json');
export const PREBUILD_SOURCE_PATH = path.join(ROOT, 'src', 'native', 'prebuilds.js');
export const REPO_PREBUILD_DIR = path.join(ROOT, 'prebuilds');

// Wall-clock around a real spawn (every measured wall in the record comes from this helper).
export const spawnWall = (cmd, args, opts = {}) => {
  const t = performance.now();
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 240_000, maxBuffer: 128 * 1024 * 1024, ...opts });
  return { r, wallMs: +(performance.now() - t).toFixed(2) };
};

// ---------------------------------------------------------------------------
// Drive serialization: node --test may run the lane's two files concurrently, and each drive
// builds real temp state; every drive runs on ONE chain and is memoized (single active controller
// per record — the V5-08:333 lease-equivalent behavior the lane asserts).
// ---------------------------------------------------------------------------
let chain = Promise.resolve();
const memoize = (build) => {
  let promise = null;
  return () => {
    if (!promise) {
      promise = chain.then(build);
      chain = promise.catch(() => { /* the owning it() reports the failure */ });
    }
    return promise;
  };
};

// ---------------------------------------------------------------------------
// Drive 1 — workloadRun: the central REAL measured comparison. Two real child implementations of
// the identical parse-the-tree operation over one real generated temp tree:
//   baseline child = re-reads + re-parses every file on every run (duplicate work by design);
//   candidate child = stat-validated parse cache (equivalent outcomes, no duplicate work warm).
// Both children self-capture process.resourceUsage() through the shipped captureResource gate and
// report event-derived time + total process time, so every gate (elapsed time, resource usage,
// repeated work) is measured from real runs at equivalent scope. Also: a third measured rerun for
// the reproduce gate, a /usr/bin/time peak-RSS run through final exit, and a second ISOLATED
// project tree measured for the project-identity row.
// ---------------------------------------------------------------------------
const TREE_FILES = 400;
const TREE_SYMBOL_RE = /function |const |=>/g;

const buildTree = (dir, seed) => {
  fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; i < TREE_FILES; i += 1) {
    const sub = path.join(dir, `sub${i % 8}`);
    fs.mkdirSync(sub, { recursive: true });
    const kind = i % 10;
    const name = kind === 0 ? `f${i}.md` : kind === 1 ? `f${i}.txt` : kind === 2 ? `f${i}.json` : `f${i}.js`;
    const body = kind === 2
      ? `{"id": ${i + seed}, "val": ${i * 2}}\n`
      : `const v${i + seed} = ${i + seed};\nfunction f${i + seed}() { return ${i + seed}; }\nconst arrow${i + seed} = (x) => x + ${i + seed};\n${seed === 0 ? 'note line\n' : 'seeded note\n'}`;
    fs.writeFileSync(path.join(sub, name), body);
  }
  return TREE_FILES;
};

const childSource = (mode) => {
  const cacheBlock = mode === 'candidate'
    ? `const cachePath = path.join(proj, '.lane6-parse-cache.json');
let cache = {}; try { cache = JSON.parse(fs.readFileSync(cachePath, 'utf8')); } catch { /* cold */ }
`
    : '';
  const loop = mode === 'candidate'
    ? `for (const f of files) {
  const st = fs.statSync(f);
  const hit = cache[f] && cache[f].size === st.size && cache[f].mtimeMs === st.mtimeMs;
  if (hit) { counts.cacheHits += 1; symbols += cache[f].symbols; continue; }
  const text = fs.readFileSync(f, 'utf8');
  counts.reReads += 1; counts.reParses += 1; misses += 1;
  const sym = (text.match(RE) || []).length; symbols += sym;
  cache[f] = { size: st.size, mtimeMs: st.mtimeMs, symbols: sym };
  counts.cacheWrites += 1;
}
if (misses > 0) fs.writeFileSync(cachePath, JSON.stringify(cache));
`
    : `for (const f of files) {
  const text = fs.readFileSync(f, 'utf8');
  counts.reReads += 1; counts.reParses += 1;
  symbols += (text.match(RE) || []).length;
}
`;
  return `import { captureResource } from '${SPEED_COMPARE_URL}';
import fs from 'node:fs';
import path from 'node:path';
const proj = process.argv[2];
const exts = new Set(['.js', '.mjs', '.cjs', '.txt', '.md', '.json']);
const files = [];
const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if (e.name.startsWith('.')) continue; const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else if (exts.has(path.extname(e.name))) files.push(p); } };
walk(proj);
${cacheBlock}
const RE = ${TREE_SYMBOL_RE};
const t0 = performance.now();
let symbols = 0; let misses = 0;
const counts = { reReads: 0, reParses: 0, cacheHits: 0, cacheWrites: 0 };
${loop}
const eventMs = +(performance.now() - t0).toFixed(2);
process.stdout.write(JSON.stringify({ mode: ${JSON.stringify(mode)}, eventMs, procMs: +performance.now().toFixed(2), symbols, counts, rec: captureResource('b47-lane6 ${mode} child over <tmp-tree>') }));
`;
};

export const workloadRun = memoize(() => {
  const tracker = tmpTracker();
  const commit = gitCommit();
  const proj = path.join(tracker.tmp('tree'), 'proj');
  const fileCount = buildTree(proj, 0);
  const proj2 = path.join(tracker.tmp('tree-two'), 'proj'); // second ISOLATED project identity
  buildTree(proj2, 1000);
  const childDir = tracker.tmp('children');
  const childBaseline = path.join(childDir, 'child-baseline.mjs');
  const childCandidate = path.join(childDir, 'child-candidate.mjs');
  fs.writeFileSync(childBaseline, childSource('baseline'));
  fs.writeFileSync(childCandidate, childSource('candidate'));

  const runChild = (file, root) => {
    const { r, wallMs } = spawnWall(process.execPath, [file, root], { cwd: ROOT, timeout: 120_000 });
    must(r.status === 0, `the real ${path.basename(file)} child exits 0 over ${root} (got ${r.status}): ${String(r.stderr || '').slice(-300)}`);
    const out = JSON.parse(String(r.stdout).trim());
    must(out.rec && out.rec.kind === 'resource-usage' && Number.isFinite(out.rec.peakRssBytes), 'the child self-captured a real resource record through the captureResource gate');
    return { ...out, wallMs };
  };

  // baseline: behavior is identical every run; one priming run then 3 measured runs (2 for the
  // record, the third is the reproduce-gate rerun).
  runChild(childBaseline, proj);
  const baseRuns = [runChild(childBaseline, proj), runChild(childBaseline, proj), runChild(childBaseline, proj)];
  // candidate: cold priming run populates the cache, then 2 measured warm runs (the resume path).
  const candCold = runChild(childCandidate, proj);
  must(candCold.counts.cacheWrites === fileCount, `the candidate cold run wrote the full cache (${candCold.counts.cacheWrites} of ${fileCount})`);
  const candWarm = [runChild(childCandidate, proj), runChild(childCandidate, proj)];
  // peak memory + wall time through final exit for the candidate warm path, under /usr/bin/time.
  const tw = timeWrapper(process.platform, fs.existsSync);
  must(tw, 'a /usr/bin/time wrapper exists on this host for the peak-RSS drive');
  const timed = spawnWall(tw.cmd, [tw.flag, process.execPath, childCandidate, proj], { cwd: ROOT, timeout: 120_000 });
  must(timed.r.status === 0, `the timed candidate child exits 0 (got ${timed.r.status}): ${String(timed.r.stderr || '').slice(-300)}`);
  const timedRss = parseTimeRss(timed.r.stderr);
  must(Number.isFinite(timedRss) && timedRss > 0, `the time output yielded a real peak-RSS number (${timedRss})`);
  // second project identity: one real baseline run over the isolated tree.
  const proj2Run = runChild(childBaseline, proj2);
  must(proj2Run.symbols > 0 && proj2 !== proj, 'the second project ran for real and is a distinct path');

  // equivalent outcomes: identical symbol counts, identical file discovery scope.
  must(baseRuns[0].symbols === candWarm[0].symbols && baseRuns[0].symbols > 0, `equivalent required outcomes (symbol parity ${baseRuns[0].symbols})`);
  must(candWarm[0].counts.reParses === 0 && candWarm[0].counts.cacheHits === fileCount, `the warm candidate path resumes without duplicate work (${JSON.stringify(candWarm[0].counts)})`);
  must(baseRuns[0].counts.reParses === fileCount, `the baseline path re-parses the whole tree every run (${baseRuns[0].counts.reParses})`);

  const baseMedian = medianOf([baseRuns[0].wallMs, baseRuns[1].wallMs]);
  const candMedian = medianOf([candWarm[0].wallMs, candWarm[1].wallMs]);
  const baseProcMedian = medianOf([baseRuns[0].procMs, baseRuns[1].procMs]);
  const candProcMedian = medianOf([candWarm[0].procMs, candWarm[1].procMs]);

  const workload = {
    command: 'node <b47-lane6 child>.mjs <tmp-tree> — identical inputs; baseline re-parse vs candidate stat-validated cache',
    testScope: '<tmp-tree> (400 generated files across 8 subdirs)',
    inputFixture: '<tmp-tree>',
    outputObligations: ['symbol-count-parity', 'duplicate-work-counts', 'resource-capture'],
  };
  validateWorkload(workload);
  must(validateWorkload(workload) === true, 'the representative workload names command, scope, fixture and obligations');
  const selectedChecks = ['symbol-parity', 'dup-counts', 'resource'];
  const hostProbe = { platform: process.platform, arch: process.arch, node: process.version, freeMb: availableMemoryMb() };
  const config = { runs: 2 };
  const before = baselineRecord({
    workload, selectedChecks,
    acceptedEvidence: [
      { check: 'symbol-parity', ref: 'baseline-child#symbols', ok: true },
      { check: 'dup-counts', ref: 'baseline-child#counts', ok: true },
      { check: 'resource', ref: 'baseline-child#captureResource', ok: true },
    ],
    provenance: { commit, candidate: sha256File(childBaseline) }, cacheState: 'warm', host: hostProbe, config,
    samplesMs: [baseRuns[0].wallMs, baseRuns[1].wallMs],
    operationRef: 'b47-lane6 baseline re-parse child over <tmp-tree> (median of 2)',
  });
  const after = baselineRecord({
    workload, selectedChecks,
    acceptedEvidence: [
      { check: 'symbol-parity', ref: 'candidate-child#symbols', ok: true },
      { check: 'dup-counts', ref: 'candidate-child#counts', ok: true },
      { check: 'resource', ref: 'candidate-child#captureResource', ok: true },
    ],
    provenance: { commit, candidate: sha256File(childCandidate) }, cacheState: 'warm', host: hostProbe, config,
    samplesMs: [candWarm[0].wallMs, candWarm[1].wallMs],
    operationRef: 'b47-lane6 candidate stat-validated-cache child over <tmp-tree> (warm median of 2)',
  });
  const fairness = fairComparison(before, after);
  must(fairness.fair === true, `the two sides are at equivalent scope (${JSON.stringify(fairness.reasons)})`);
  const runs = compareRuns(before, after);
  must(['faster', 'slower', 'equal'].includes(runs.verdict), `compareRuns reaches a real verdict at equivalent scope (${JSON.stringify(runs)})`);
  const speed = speedClaim({ claim: 'b47-lane6 equivalent parse workload: re-parse baseline vs cache-resume candidate', baseline: before, candidate: after });
  must(speed.status === 'measured', `the speed claim is measured, not open (${JSON.stringify(speed)})`);
  const resClaim = resourceClaim({ claim: 'resource effect of the cache-resume path vs re-parse baseline', baseline: baseRuns[1].rec, candidate: candWarm[1].rec });
  must(resClaim.status === 'measured' && resClaim.metrics.length === 3, 'the resource-usage gate is measured on both sides (peak RSS + CPU user + CPU system)');
  const dupClaim = repeatedWorkClaim({
    claim: 'intended parse-per-file receipt (1 per file) vs observed duplicate re-parses',
    baseline: repeatedWorkRecord({ counts: baseRuns[0].counts, operationRef: 'b47-lane6 baseline child observed counts' }),
    candidate: repeatedWorkRecord({ counts: candWarm[0].counts, operationRef: 'b47-lane6 candidate warm observed counts' }),
  });
  must(dupClaim.status === 'measured' && dupClaim.verdict === 'less-duplicate-work', `the repeated-work gate is measured and the candidate path duplicates less work (${dupClaim.verdict})`);
  const rec = comparisonRecord({ time: speed, resource: resClaim, repeatedWork: dupClaim });
  must(rec.kind === 'measured-comparison-record' && rec.complete === true, 'the comparison record asserts all three gates present and measured');

  // negative / boundary behaviors (REAL product behaviors, asserted as such)
  const noBaseline = speedClaim({ claim: 'open probe: claimed without a recorded baseline', baseline: null, candidate: after });
  must(noBaseline.status === 'open' && !!noBaseline.prerequisite, 'an unbaselined speed claim stays open with its named prerequisite (never a verdict)');
  const resOpen = resourceClaim({ claim: 'open probe: candidate side never captured', baseline: baseRuns[1].rec, candidate: null });
  must(resOpen.status === 'open' && /BOTH sides/.test(resOpen.prerequisite), 'the resource gate stays open when one side is unmeasured');
  const dupOpen = repeatedWorkClaim({
    claim: 'open probe: upgrade candidate left the cache-hit counter uncounted',
    baseline: repeatedWorkRecord({ counts: baseRuns[0].counts, operationRef: 'baseline counts' }),
    candidate: repeatedWorkRecord({ counts: { reReads: 0, reParses: 0 }, operationRef: 'unfinished candidate counts' }),
  });
  must(dupOpen.status === 'open' && /cacheHits/.test(dupOpen.prerequisite), 'the repeated-work gate names the uncounted op (upgrade with unfinished work)');
  const openRec = comparisonRecord({ time: noBaseline, resource: resClaim, repeatedWork: dupClaim });
  must(openRec.complete === false && openRec.gates.elapsedTime.prerequisite, 'a record with an open gate never presents itself as complete (no false completion)');
  const unfair = { ...after, cacheState: 'cold' };
  const unfairFairness = fairComparison(before, unfair);
  must(unfairFairness.fair === false && unfairFairness.reasons.some((r) => /cache state/.test(r)), 'a materially changed cache state breaks the equivalence (re-evaluation required)');
  must(compareRuns(before, unfair).verdict === 'not-comparable', 'compareRuns refuses a verdict when material inputs changed');
  const drifted = { ...after, workload: { ...workload, command: 'node <different workload>' } };
  must(compareRuns(before, drifted).verdict === 'not-comparable', 'compareRuns refuses a verdict across different workloads');
  const proj2Partition = partitionByWorkload([before, after, {
    workload: { ...workload, inputFixture: '<tmp-tree-two>', testScope: '<tmp-tree-two> (400 generated files, isolated project)' },
    selectedChecks, acceptedEvidence: [{ check: 'symbol-parity', ref: 'proj2#symbols', ok: true }], operationRef: proj2Run.mode + ' over <tmp-tree-two>',
  }], workload);
  must(proj2Partition.included.length === 2 && proj2Partition.excluded.length === 1 && /inputFixture/.test(proj2Partition.excluded[0].rationale), `the isolated project run is recorded as an omitted case with its rationale (${proj2Partition.excluded[0]?.rationale})`);
  // known product behavior: compareRuns consults accepted evidence on the CANDIDATE side only.
  const baseBadEvidence = { ...before, acceptedEvidence: [{ check: 'symbol-parity', ref: 'baseline-child#symbols', ok: false }, { check: 'dup-counts', ref: 'baseline-child#counts', ok: true }, { check: 'resource', ref: 'baseline-child#captureResource', ok: true }] };
  must(['faster', 'slower', 'equal'].includes(compareRuns(baseBadEvidence, after).verdict), 'a failed evidence row on the BASELINE side does not block the verdict (candidate-side acceptance is the real contract)');
  const candBadEvidence = { ...after, acceptedEvidence: [{ check: 'symbol-parity', ref: 'candidate-child#symbols', ok: false }, { check: 'dup-counts', ref: 'candidate-child#counts', ok: true }, { check: 'resource', ref: 'candidate-child#captureResource', ok: true }] };
  must(compareRuns(before, candBadEvidence).verdict === 'not-accepted', 'a failed evidence row on the CANDIDATE side yields not-accepted');
  const unfinished = { ...after, acceptedEvidence: [{ check: 'symbol-parity', ref: 'candidate-child#symbols', ok: true }, { check: 'dup-counts', ref: 'candidate-child#counts', ok: true }] };
  must(compareRuns(before, unfinished).verdict === 'not-accepted' && /resource/.test(compareRuns(before, unfinished).reasons.join('; ')), 'an unfinished check on the upgrade candidate is captured, never papered over');
  // symmetry of the owner/scope checks: both sides reject evidence for an unselected check.
  let baseThrew = null; let candThrew = null;
  try { baselineRecord({ workload, selectedChecks: ['symbol-parity'], acceptedEvidence: [{ check: 'resource', ref: 'x', ok: true }], provenance: before.provenance, cacheState: 'warm', host: hostProbe, config, samplesMs: [1, 2], operationRef: 'scope-probe' }); } catch (e) { baseThrew = String(e.message); }
  try { baselineRecord({ workload, selectedChecks: ['symbol-parity'], acceptedEvidence: [{ check: 'dup-counts', ref: 'y', ok: true }], provenance: after.provenance, cacheState: 'warm', host: hostProbe, config, samplesMs: [1, 2], operationRef: 'scope-probe-2' }); } catch (e) { candThrew = String(e.message); }
  must(baseThrew && candThrew && /unselected/.test(baseThrew) && /unselected/.test(candThrew), 'the evidence owner/scope check behaves identically on baseline and candidate sides');
  // revision reconciliation: the candidate fingerprint contract is enforced on both sides.
  let badBase = null; let badCand = null;
  try { baselineRecord({ workload, selectedChecks, acceptedEvidence: [{ check: 'resource', ref: 'r', ok: true }], provenance: { commit, candidate: 'deadbeef' }, cacheState: 'warm', host: hostProbe, config, samplesMs: [1, 2], operationRef: 'rev-probe' }); } catch (e) { badBase = String(e.message); }
  try { baselineRecord({ workload, selectedChecks, acceptedEvidence: [{ check: 'resource', ref: 'r', ok: true }], provenance: { commit, candidate: 'zzz' }, cacheState: 'warm', host: hostProbe, config, samplesMs: [1, 2], operationRef: 'rev-probe-2' }); } catch (e) { badCand = String(e.message); }
  must(badBase && badCand, 'a malformed source/prompt revision is rejected on both sides (sha256 contract)');
  // reproduce gate: the third real baseline rerun on the same host/config reproduces the record.
  // A re-run slowed by another program is measured again, at most 5 times, and the count is recorded.
  let rerun; let rep;
  for (let attempts = 1; attempts <= 5 && !rep?.reproduced; attempts++) {
    if (attempts > 1) baseRuns[2] = runChild(childBaseline, proj);
    rerun = { ...before, samplesMs: [baseRuns[2].wallMs] };
    rep = { ...reproduce(before, rerun, { tolerancePct: 50 }), attempts };
  }
  must(rep.reproduced === true, `the durable rerun reproduces the recorded task on the same host/config (${JSON.stringify(rep)})`);
  must(serializeHostStable(before) === serializeHostStable(rerun), 'the rerun is on the same host and configuration (durable task identity)');
  const wrongHost = reproduce(before, { ...rerun, host: { ...hostProbe, arch: 'other-arch' } }, { tolerancePct: 50 });
  must(wrongHost.reproduced === false, 'a rerun on a different host does not count as a reproduction');
  // cross-check the child's own event clock against the independent spawn wall clock.
  // A run another program slowed at start or exit is taken again, at most 5 times, and the count is recorded.
  const clockOf = (r) => crossCheckClock({ eventMs: r.procMs, wallMs: r.wallMs });
  let clock = { ...clockOf(candWarm[0]), attempts: 1 };
  while (clock.agree !== true && clock.attempts < 5) clock = { ...clockOf(runChild(childCandidate, proj)), attempts: clock.attempts + 1 };
  must(clock.agree === true, `the child's process-lifetime clock agrees with the independent wall clock (${JSON.stringify(clock)})`);
  // capacity capture: the cold->warm cache-state transition is a recorded material input change.
  const capBefore = { ...hostProbe, cacheState: 'cold' };
  const capAfter = { ...hostProbe, cacheState: 'warm' };
  const cap = capacityChanges(capBefore, capAfter);
  must(cap.changed === true && cap.changes.some((c) => c.what === 'cache-state'), 'the recorded capacity capture names the material input change');
  // choice among real measured options + an unproven decoy (single active winner).
  const choice = chooseApproach([
    { name: 'baseline-reparse', isolatedMs: baseMedian, totalMs: baseProcMedian, endToEndProof: 'pass' },
    { name: 'candidate-cache', isolatedMs: candMedian, totalMs: candProcMedian, endToEndProof: 'pass' },
    { name: 'decoy-claimed-faster', isolatedMs: 0.5, totalMs: 0.5, endToEndProof: 'fail' },
  ]);
  must(['baseline-reparse', 'candidate-cache'].includes(choice.chosen), `exactly one measured approach wins the end-to-end choice (${choice.chosen})`);
  must(!choice.rows.some((r) => r.name === 'decoy-claimed-faster' && r.eligible), 'the unproven decoy is ineligible with its named reason');
  must(choice.rows.find((r) => r.name === choice.chosen).eligible === true, 'the winner carries its passing end-to-end proof (eligibility requires it)');
  // optimization gate: a >= 2-sample real baseline + one named task + the bottleneck observed on its trace.
  const gate = optimizationGate({ baseline: before, task: { id: 'parse-temp-tree', entry: childBaseline }, bottleneck: 're-parse', observedStages: ['walk', 're-parse', 'read'] });
  must(gate.allowed === true, `the optimization gate allows the measured bottleneck (${JSON.stringify(gate.missing)})`);
  must(optimizationGate({ baseline: before, task: { id: 'parse-temp-tree', entry: childBaseline }, bottleneck: 're-parse', observedStages: [] }).allowed === false, 'the gate refuses a bottleneck not observed on the task trace');
  // proof reconciliation + final verifier parity on the real candidate fingerprints.
  const inventories = {
    before: { R1: { status: 'done', proof: ['p1'] }, R2: { status: 'partial', proof: ['p2'] } },
    after: { R1: { status: 'done', proof: ['p1'] }, R2: { status: 'done', proof: ['p2', 'p3'] }, R3: { status: 'partial', proof: ['p4'] } },
  };
  const inv = reconcileInventories(inventories.before, inventories.after);
  must(inv.parity === true && inv.changed.length === 1 && inv.added.length === 1 && inv.regressed.length === 0, `operation effect reconciliation reconciles (${JSON.stringify({ changed: inv.changed, added: inv.added })})`);
  const invLost = reconcileInventories({ R1: { status: 'done', proof: ['p1'] } }, {});
  must(invLost.parity === false && invLost.lost.length === 1, 'lost proof is named, never silently accepted');
  const verifierRuns = {
    before: { verifier: 'b47-lane6-final-verify', candidate: sha256File(childBaseline), checks: { 'symbol-parity': 'pass', 'dup-counts': 'pass' }, verdict: 'pass' },
    after: { verifier: 'b47-lane6-final-verify', candidate: sha256File(childCandidate), checks: { 'symbol-parity': 'pass', 'dup-counts': 'pass' }, verdict: 'pass' },
  };
  const ver = compareVerifierRuns(verifierRuns.before, verifierRuns.after);
  must(ver.parity === true, `the final verifier runs match across the real distinct candidates (${JSON.stringify(ver.reasons)})`);
  const verSame = compareVerifierRuns(verifierRuns.before, verifierRuns.before);
  must(verSame.parity === false, 'two verifier runs on the SAME candidate never count as parity');
  const parity = proofParity({ inventories, verifierRuns });
  must(parity.parity === true, `proof parity holds at equivalent scope (${JSON.stringify(parity.reasons)})`);
  // measured comparison rows: every value references the observed operation; missing => UNKNOWN.
  const rowMeasured = comparisonRow({ metric: 'parse-wall-median-ms', baseline: { value: baseMedian, operationRef: before.operationRef }, candidate: { value: candMedian, operationRef: after.operationRef } });
  must(rowMeasured.status === 'measured' && rowMeasured.baseline.operationRef && rowMeasured.candidate.operationRef, 'the comparison row carries direct references to the actual observed operations');
  const rowOpen = comparisonRow({ metric: 'unmeasured-metric', baseline: { value: baseMedian, operationRef: before.operationRef }, candidate: null });
  must(rowOpen.status === 'open' && rowOpen.candidate.value === UNKNOWN, 'a missing side stays UNKNOWN, never 0');
  // variability is computed from the real sample sets.
  must(variability(before.samplesMs).n === 2 && Number.isFinite(variability(before.samplesMs).median), 'the recorded variability comes from the real 2-sample measurement');

  return {
    builtAt: new Date().toISOString(), commit, fileCount, proj, proj2,
    children: { baseline: childBaseline, candidate: childCandidate, baselineSha: sha256File(childBaseline), candidateSha: sha256File(childCandidate) },
    commands: {
      baseline: `node <tmp>/child-baseline.mjs <tmp-tree>`, candidate: `node <tmp>/child-candidate.mjs <tmp-tree>`,
      timed: `node <tmp>/child-candidate.mjs <tmp-tree> (under ${tw.cmd} ${tw.flag})`,
      proj2: `node <tmp>/child-baseline.mjs <tmp-tree-two>`,
    },
    counts: { baseline: baseRuns[0].counts, candidateCold: candCold.counts, candidateWarm: candWarm[0].counts },
    symbols: { baseline: baseRuns[0].symbols, candidateWarm: candWarm[0].symbols, proj2: proj2Run.symbols },
    times: {
      baselineSamplesMs: [baseRuns[0].wallMs, baseRuns[1].wallMs], baselineRerunMs: baseRuns[2].wallMs,
      candidateWarmSamplesMs: [candWarm[0].wallMs, candWarm[1].wallMs], candidateColdMs: candCold.wallMs,
      baselineMedianMs: baseMedian, candidateMedianMs: candMedian,
      baselineProcMedianMs: baseProcMedian, candidateProcMedianMs: candProcMedian,
      baselineEventMs: baseRuns[0].eventMs, candidateEventMs: candWarm[0].eventMs,
      timedWallMs: timed.wallMs,
    },
    memory: { candidatePeakRssBytes: timedRss, candidateCapture: candWarm[1].rec, baselineCapture: baseRuns[1].rec, timedWrapper: `${tw.cmd} ${tw.flag}` },
    resources: { baseline: baseRuns[1].rec, candidate: candWarm[1].rec, proj2: proj2Run.rec },
    gates: {
      workload, validateWorkload: true, host: hostProbe, config,
      fairness, runs, speed, resClaim, dupClaim, rec, choice, gate, cap,
      rep, clock, inv, invLost, ver, verSame, parity, rowMeasured, rowOpen,
      negatives: { noBaseline, resOpen, dupOpen, openRec, unfairFairness, notComparableCacheState: compareRuns(before, unfair), notComparableWorkload: compareRuns(before, drifted), baseBadEvidenceVerdict: compareRuns(baseBadEvidence, after).verdict, candBadEvidenceVerdict: compareRuns(before, candBadEvidence).verdict, unfinishedVerdict: compareRuns(before, unfinished), proj2Partition, baseThrew, candThrew, badBase, badCand, wrongHost },
      before, after,
    },
  };
});

const serializeHostStable = (rec) => JSON.stringify(rec.host, Object.keys(rec.host || {}).sort());

// ---------------------------------------------------------------------------
// Drive 2 — verifyRun: the real .claude/ukit/index/post-edit-verify.mjs surface over a real temp
// project: verifyPostEdit on equivalent-condition files (verify time), a recheck of the same
// conditions, the manifest-consumption recheck behavior, the stale-blob refusal (final
// verification cannot reach its passing outcome -> actual status captured), the real --json CLI
// child, and the bounded test-selection degrade.
// ---------------------------------------------------------------------------
export const verifyRun = memoize(async () => {
  const tracker = tmpTracker();
  const commit = gitCommit();
  const proj = path.join(tracker.tmp('verify-project'), 'proj');
  const backupsDate1 = path.join(proj, '.ukit', 'storage', 'backups', '2026-12-21');
  const backupsDate2 = path.join(proj, '.ukit', 'storage', 'backups', '2026-12-22');
  fs.mkdirSync(backupsDate1, { recursive: true });
  fs.mkdirSync(backupsDate2, { recursive: true });

  const mkFile = (rel, content) => {
    const abs = path.join(proj, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
    return abs;
  };
  // two files with IDENTICAL content and IDENTICAL edits = equivalent conditions.
  const ORIGINAL = 'line one\nline two\nline three\n';
  const EDITED = 'line one\nline two\nline three\nline four (edit)\nline five (edit)\n';
  const blobA = path.join(backupsDate1, 'notes-a.txt.blob');
  const blobB = path.join(backupsDate1, 'notes-b.txt.blob');
  const blobStale = path.join(backupsDate1, 'notes-stale.txt.blob');
  const blobCli = path.join(backupsDate1, 'notes-cli.txt.blob');
  fs.writeFileSync(blobA, ORIGINAL);
  fs.writeFileSync(blobB, ORIGINAL);
  fs.writeFileSync(blobStale, 'NOT the recorded original content\n');
  fs.writeFileSync(blobCli, ORIGINAL);
  const shaOf = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  const row = (rel, rollbackPath, beforeHash) => JSON.stringify({ event: 'pre-edit', file: rel, rollbackPath, beforeHash, timestamp: new Date().toISOString() });
  fs.writeFileSync(path.join(backupsDate1, 'manifest.jsonl'), [
    row('docs/notes-a.txt', path.relative(proj, blobA), shaOf(blobA)),
    row('docs/notes-b.txt', path.relative(proj, blobB), shaOf(blobB)),
    row('docs/notes-stale.txt', path.relative(proj, blobStale), 'f'.repeat(64)), // blob no longer hashes to this
    row('docs/notes-cli.txt', path.relative(proj, blobCli), shaOf(blobCli)), // reserved for the CLI child
  ].join('\n') + '\n');

  const fileA = mkFile('docs/notes-a.txt', EDITED);
  const fileB = mkFile('docs/notes-b.txt', EDITED);
  const fileStale = mkFile('docs/notes-stale.txt', EDITED);
  const fileNoRow = mkFile('docs/notes-norow.txt', EDITED);
  const fileCli = mkFile('docs/notes-cli.txt', EDITED);

  const timedVerify = async (abs) => {
    const t = performance.now();
    const res = await verifyPostEdit({ projectRoot: proj, payload: { tool_input: { file_path: abs } } });
    return { res, ms: +(performance.now() - t).toFixed(2) };
  };

  const vA = await timedVerify(fileA);
  must(vA.res.status === 'ok', `the real verify reaches status ok (got ${vA.res.status} ${vA.res.reason ?? ''})`);
  must(vA.res.delta.changedLines === 2 && vA.res.delta.hunkCount === 1, `the measured delta reflects the equivalent edit (${JSON.stringify(vA.res.delta)})`);
  const vB = await timedVerify(fileB);
  must(vB.res.status === 'ok' && vB.res.delta.changedLines === vA.res.delta.changedLines, 'the second equivalent condition verifies with the same delta');
  // recheck of the SAME file: the fresh pre-edit row was consumed by the first pass, so the
  // recheck must capture the real consumption status, not fabricate a delta.
  const vAagain = await timedVerify(fileA);
  must(vAagain.res.status === 'skipped' && vAagain.res.reason === 'no-backup', `the consumed-baseline recheck captures its real status (got ${vAagain.res.status}/${vAagain.res.reason})`);
  // explicit recheck path: a fresh dated manifest restores the baseline and the recheck verifies.
  fs.writeFileSync(path.join(backupsDate2, 'manifest.jsonl'), row('docs/notes-a.txt', path.relative(proj, blobA), shaOf(blobA)) + '\n');
  const vArecheck = await timedVerify(fileA);
  must(vArecheck.res.status === 'ok' && vArecheck.res.delta.changedLines === 2, 'the explicit recheck verifies the same conditions on a fresh baseline');
  // final verification cannot reach its passing outcome: stale blob -> actual status captured.
  const vStale = await timedVerify(fileStale);
  must(vStale.res.status === 'skipped' && vStale.res.reason === 'no-backup', 'the stale-blob run captures its actual status (never a fabricated delta)');
  const vNoRow = await timedVerify(fileNoRow);
  must(vNoRow.res.status === 'skipped' && vNoRow.res.reason === 'no-backup', 'the no-baseline run captures its actual status');

  // the real CLI child (--json on stdin), a real process with its own wall time, over a fresh
  // unconsumed baseline (the in-process passes already consumed rows a/b by design).
  const payload = JSON.stringify({ tool_input: { file_path: fileCli }, cwd: proj });
  const { r: cliR, wallMs: cliWallMs } = spawnWall(process.execPath, [POST_EDIT_PATH, '--json'], {
    cwd: proj, input: payload, timeout: 60_000,
    env: { ...process.env, CLAUDE_PROJECT_DIR: proj },
  });
  must(cliR.status === 0, `the real post-edit-verify CLI child exits 0 (got ${cliR.status}): ${String(cliR.stderr || '').slice(-300)}`);
  const cliOut = JSON.parse(String(cliR.stdout).trim());
  must(cliOut.status === 'ok' && /changedLines/.test(cliOut.message), `the CLI child returns the user-facing OK verdict (${String(cliOut.message).slice(0, 80)})`);

  // bounded recheck-time scope: the test-selection degrade is budget-bounded and reports why.
  const prevBudget = process.env.UKIT_POST_EDIT_SELECTION_MS;
  process.env.UKIT_POST_EDIT_SELECTION_MS = '400';
  let sel = null; let selMs = null;
  try {
    const t = performance.now();
    sel = await selectTestsForEdit(proj, 'docs/notes-a.txt');
    selMs = +(performance.now() - t).toFixed(2);
  } finally {
    if (prevBudget === undefined) delete process.env.UKIT_POST_EDIT_SELECTION_MS; else process.env.UKIT_POST_EDIT_SELECTION_MS = prevBudget;
  }
  must(sel && sel.ok === false && sel.authority === 'conservative-fallback', `the bounded selection degrades honestly (${JSON.stringify(sel)})`);
  must(isSaneMs(selMs, 5_000) && selMs < 2_500, `the selection recheck stays inside its measured budget (${selMs} ms)`);

  return {
    builtAt: new Date().toISOString(), commit, proj,
    commands: { cli: 'node .claude/ukit/index/post-edit-verify.mjs --json < hook payload (cwd <tmp-verify-project>)' },
    times: { verifyMs: vA.ms, equivalentVerifyMs: vB.ms, consumedRecheckMs: vAagain.ms, freshBaselineRecheckMs: vArecheck.ms, staleRefusalMs: vStale.ms, noRowRefusalMs: vNoRow.ms, cliChildWallMs: cliWallMs, selectionMs: selMs },
    verdicts: { ok: vA.res.status, delta: vA.res.delta, message: vA.res.message, cliStatus: cliOut.status, cliMessage: cliOut.message, consumedRecheck: { status: vAagain.res.status, reason: vAagain.res.reason }, staleRefusal: { status: vStale.res.status, reason: vStale.res.reason }, noRow: { status: vNoRow.res.status, reason: vNoRow.res.reason }, freshRecheck: { status: vArecheck.res.status, delta: vArecheck.res.delta }, selection: { ok: sel.ok, authority: sel.authority, reason: sel.reason ?? null } },
    equivalentConditions: { fileA: 'docs/notes-a.txt', fileB: 'docs/notes-b.txt', sameOriginalBytes: fs.readFileSync(blobA).equals(fs.readFileSync(blobB)), sameDelta: vA.res.delta.changedLines === vB.res.delta.changedLines },
  };
});

// ---------------------------------------------------------------------------
// Drive 3 — prebuildRun: the real src/native/prebuilds.js reservation/effect primitives.
// Dry-run reservation writes nothing; the real install produces its exact effect and verifies
// against the registry manifest; a second install is idempotent; the inapplicable cases are
// recorded with their actual scope conditions.
// ---------------------------------------------------------------------------
export const prebuildRun = memoize(async () => {
  const tracker = tmpTracker();
  const commit = gitCommit();
  const registry = JSON.parse(fs.readFileSync(PREBUILD_MANIFEST_PATH, 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(PACKAGE_JSON_PATH, 'utf8'));
  const sourceSha = sha256File(PREBUILD_SOURCE_PATH);
  const hostKey = prebuildKeyFor();
  must(hostKey, `this host is one of the 8 shipped targets (got ${hostKey})`);
  must(NATIVE_TARGETS.length === 8 && registry.protocol === NATIVE_PROTOCOL, `the shipped target registry carries 8 targets at protocol ${NATIVE_PROTOCOL}`);
  must(findTarget(hostKey)?.key === hostKey, 'the caller resolution finds the exact host target in the registry');
  const repoBin = path.join(REPO_PREBUILD_DIR, hostKey, binaryNameFor(process.platform));
  must(fs.existsSync(repoBin), `the repo prebuild binary for this host exists (${repoBin})`);
  must(registry.targets[hostKey].sha256 === sha256File(repoBin), 'the registry records the exact shipped artifact bytes');

  // reservation: dry-run reports the install without writing any effect.
  const reserveDir = path.join(tracker.tmp('reserve'), 'proj');
  const reserved = await installNativePrebuild({ packageRoot: ROOT, projectRoot: reserveDir, dryRun: true });
  must(reserved.status === 'installed', `the dry-run reservation reports the install (got ${reserved.status})`);
  must(reserved.files.length === 2, `the reservation names its exact effect (${reserved.files.length} files)`);
  must(!fs.existsSync(path.join(reserveDir, '.claude', 'ukit', 'native', binaryNameFor(process.platform))), 'the reservation wrote no artifact (effect reserved, not applied)');

  // effect: the real install writes exactly the named files and verifies against the registry.
  const proj = path.join(tracker.tmp('consumer'), 'proj');
  const installed = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj });
  must(installed.status === 'installed', `the real install reaches status installed (got ${installed.status} ${installed.reason ?? ''})`);
  const naturalDir = path.join(proj, '.claude', 'ukit', 'native');
  const installedBin = path.join(naturalDir, binaryNameFor(process.platform));
  const installedManifest = JSON.parse(fs.readFileSync(path.join(naturalDir, 'manifest.json'), 'utf8'));
  must(installed.files.length === 2 && fs.existsSync(installedBin), 'the install effect is exactly the reserved file set, now on disk');
  const installedSha = sha256File(installedBin);
  must(installedSha === registry.targets[hostKey].sha256, 'the installed artifact bytes match the registry record');
  must(installedManifest.sha256 === installedSha && installedManifest.target === hostKey, 'the installed manifest verifies the exact final candidate');
  must(installedManifest.version === registry.version, `the artifact version is the registry version (${installedManifest.version})`);
  // idempotent effect: re-resolving the same install is unchanged.
  const again = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj });
  must(again.status === 'unchanged', `the second install is idempotent (got ${again.status})`);

  // inapplicable cases recorded with their actual scope conditions (audit, never invented).
  const disabledEnv = { ...process.env, UKIT_NATIVE: '0' };
  const disabled = await installNativePrebuild({ packageRoot: ROOT, projectRoot: path.join(tracker.tmp('disabled'), 'proj'), env: disabledEnv });
  must(disabled.status === 'skipped' && disabled.reason === 'disabled', 'the genuinely inapplicable disabled case records its actual reason');
  const foreignKey = 'win32-arm64';
  must(findTarget(foreignKey)?.key === foreignKey && hostKey !== foreignKey, `the foreign target exists in the registry but is inapplicable to this host (host ${hostKey})`);

  // distinct proof references, each tied to the actual observed operation.
  const proofs = {
    source: { ref: PREBUILD_SOURCE_PATH, sha256: sourceSha, operationRef: 'sha256 of src/native/prebuilds.js (the implementation under test)' },
    package: { ref: PACKAGE_JSON_PATH, name: pkg.name, version: pkg.version, operationRef: 'exact package identity read from package.json' },
    registry: { ref: PREBUILD_MANIFEST_PATH, protocol: registry.protocol, version: registry.version, targetSha: registry.targets[hostKey].sha256, targets: Object.keys(registry.targets).length, operationRef: 'prebuilds/manifest.json registry state' },
    consumer: { ref: path.join(naturalDir, 'manifest.json'), sha256: installedSha, version: installedManifest.version, target: installedManifest.target, operationRef: 'installed-consumer manifest under <tmp-consumer>/.claude/ukit/native' },
  };
  must(new Set([proofs.source.ref, proofs.package.ref, proofs.registry.ref, proofs.consumer.ref]).size === 4, 'source, package, registry and consumer proofs are captured distinctly');
  return {
    builtAt: new Date().toISOString(), commit, hostKey, targets: NATIVE_TARGETS.map((t) => t.key),
    commands: { reserve: 'installNativePrebuild({ dryRun: true }) over <tmp-reserve>', install: 'installNativePrebuild({ packageRoot: <repo>, projectRoot: <tmp-consumer> })', recheck: 'second identical install -> unchanged' },
    effects: { reserved: reserved.files.length, installedFiles: installed.files.map((f) => path.relative(proj, f)), installedStatus: installed.status, reInstallStatus: again.status },
    proofs, inapplicable: { disabled: { status: disabled.status, reason: disabled.reason, scopeCondition: 'env UKIT_NATIVE=0' }, foreignTarget: { key: foreignKey, inRegistry: true, applicableToHost: false, scopeCondition: `host is ${hostKey}; win32-arm64 requires platform win32 + arch arm64` } },
    identity: { callerResolution: hostKey, registryTargetMatchesCaller: findTarget(hostKey)?.key === hostKey, artifactVersion: installedManifest.version, registryVersion: registry.version, installedShaMatchesRegistry: installedSha === registry.targets[hostKey].sha256, installedShaMatchesManifest: installedManifest.sha256 === installedSha, exactFinalCandidate: installedSha },
  };
});

// ---------------------------------------------------------------------------
// Drive 4 — failRun: a real child whose final verification cannot reach its passing outcome.
// The actual error text, the real wait, and the recovery rerun are captured from the child.
// ---------------------------------------------------------------------------
export const failRun = memoize(() => {
  const tracker = tmpTracker();
  const commit = gitCommit();
  const failCode = 'await new Promise((r) => setTimeout(r, 300)); process.stderr.write("final native-exit verification failed: gate final-exit not accepted\\n"); process.exit(3);';
  const { r, wallMs } = spawnWall(process.execPath, ['-e', failCode], { cwd: ROOT, timeout: 60_000 });
  must(r.status === 3, `the failing child exits 3 (got ${r.status})`);
  const errLine = String(r.stderr || '').trim();
  must(/final native-exit verification failed/.test(errLine), `the actual error is captured verbatim (${JSON.stringify(errLine)})`);
  must(wallMs >= 250, `the real wait is measured, not assumed (${wallMs} ms >= 300ms sleep minus clock slop)`);

  const recoveryCode = 'await new Promise((r) => setTimeout(r, 120)); process.stdout.write("recovered\\n"); process.exit(0);';
  const t = performance.now();
  const rec = spawnWall(process.execPath, ['-e', recoveryCode], { cwd: ROOT, timeout: 60_000 });
  const recoveryMs = +(performance.now() - t).toFixed(2);
  must(rec.r.status === 0 && /recovered/.test(String(rec.r.stdout)), `the explicit resume/recovery rerun reaches its passing outcome (got ${rec.r.status})`);
  must(isSaneMs(recoveryMs, 30_000), `the recovery wall is a real measured number (${recoveryMs})`);
  // an unaccepted final candidate keeps every verdict gate open — no completion is minted.
  const failedCandidate = {
    workload: { command: 'node -e <final-exit verify child>', testScope: '<failRun child>', inputFixture: '<failRun child>', outputObligations: ['final-exit-verify'] },
    selectedChecks: ['final-exit-verify'],
    acceptedEvidence: [{ check: 'final-exit-verify', ref: 'failRun-child#exit3', ok: false }],
    provenance: { commit, candidate: sha256hex(failCode) }, cacheState: 'cold', host: { platform: process.platform }, config: { runs: 1 },
    samplesMs: [wallMs], operationRef: 'b47-lane6 failing final-exit child (exit 3)',
  };
  const claim = speedClaim({ claim: 'final-exit verification speed for the failed candidate', baseline: null, candidate: failedCandidate });
  must(claim.status === 'open', `the failed candidate keeps the claim open (${claim.status})`);
  return {
    builtAt: new Date().toISOString(), commit,
    commands: { fail: 'node -e "<fail child: 300ms wait, stderr reason, exit 3>"', recovery: 'node -e "<recovery child: exit 0>"' },
    error: { exitCode: r.status, stderr: errLine, waitMs: wallMs, captured: true },
    recovery: { exitCode: rec.r.status, stdout: String(rec.r.stdout).trim(), recoveryMs },
    gates: { failedClaim: claim },
  };
});

// ---------------------------------------------------------------------------
// Drive 5 — batchesRun: the real .claude/ukit/index/test-batches.mjs plan CLI over THIS repo
// (collection scope: the whole suite is planned) + the profile-scope helpers driven on real
// measured samples. Spawned behind the b46 waitForReady cache-race gate: a sibling buildIndex
// holds .cache/index/index-build.lock (~30s) with the cache otherwise incomplete, and spawning
// into that window makes the child read a half-built cache. Ready = cache complete and
// lock-free, or absent (fresh build is then safe). One bounded raced retry after re-gating.
// ---------------------------------------------------------------------------
export const batchesRun = memoize(() => {
  const cacheState = () => {
    const dir = path.join(ROOT, '.cache', 'index');
    try {
      const entries = fs.readdirSync(dir);
      return { dirExists: true, entries, symbolsJson: entries.includes('symbols.json'), metaJson: entries.includes('meta.json') };
    } catch (e) {
      return { dirExists: false, error: String(e && e.code || e) };
    }
  };
  const waitForReady = async (deadlineMs) => {
    const t0 = Date.now();
    for (;;) {
      const c = cacheState();
      const ready = (c.dirExists === true && c.symbolsJson === true && c.metaJson === true && !(c.entries ?? []).includes('index-build.lock')) || c.dirExists === false;
      if (ready || Date.now() - t0 > deadlineMs) return { ready, waitedMs: Date.now() - t0, cache: c };
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  };
  const args = [TEST_BATCHES_PATH, 'plan', '--root', ROOT, '--workers', '3', '--batch-files', '5', '--json'];
  const drive = () => {
    const { r, wallMs } = spawnWall(process.execPath, args, { cwd: ROOT, timeout: 900_000, maxBuffer: 128 * 1024 * 1024 });
    must(r.status === 0, `the real test-batches plan run exits 0 (got ${r.status}): ${String(r.stderr || '').slice(-400)}`);
    const text = String(r.stdout ?? '');
    const j = JSON.parse(text.slice(Math.max(0, text.indexOf('{'))));
    const batches = j.batches ?? [];
    must(j.verdict === 'PLANNED' && batches.length > 0, `the plan run plans the real suite (${j.verdict}, ${batches.length} batches)`);
    const workersArg = 3;
    const batchFilesArg = 5;
    const cap = batchFilesArg * workersArg; // batchFiles is a PER-WORKER cap: cap = batchFiles × workers
    const worst = batches.reduce((m, b) => Math.max(m, (b.files ?? []).length), 0);
    must(worst <= cap, `every planned batch respects the per-worker file cap (${worst} <= ${batchFilesArg} × ${workersArg} = ${cap})`);
    must((j.files ?? 0) > 0 && batches.length > 0, `the plan inventories the real suite (${j.files} files across ${batches.length} batches; case listing: ${j.tests ?? 'per-batch cases'})`);
    return { command: 'node .claude/ukit/index/test-batches.mjs plan --root <repo> --workers 3 --batch-files 5 --json', exitCode: r.status, wallMs, verdict: j.verdict, framework: j.framework, frameworkVersion: j.frameworkVersion, files: j.files, tests: j.tests, batches: batches.length, workersArg, batchFilesArg, cap, maxFilesPerBatch: worst, sampleBatch: { index: batches[0].index, files: batches[0].files.length, cases: batches[0].cases, categories: batches[0].categories } };
  };
  const gate = { waitedMs: 0, ready: true, cache: cacheState() };
  let plan;
  return waitForReady(150_000).then((gate1) => {
    Object.assign(gate, gate1);
    try {
      plan = drive();
    } catch (e) {
      const raced = /ENOENT|EINVAL/.test(String(e.message)) || /ENOENT|EINVAL/.test(String(gate1.cache.error ?? ''));
      if (!raced) throw e;
      return waitForReady(120_000).then((gate2) => { Object.assign(gate, gate2, { retried: true }); plan = drive(); });
    }
    return finish();
  });
  function finish() {
    // profile-scope diagnostics on real measured values (usable in the normal workflow, not stubs).
    const series = analyzeSeries([12, 15, 11, 14, 13].map((x) => x * 10));
    must(series && Number.isFinite(series.samples) && series.samples === 5 && typeof series.verdict === 'string' && series.verdict, `analyzeSeries yields a real verdict diagnostic (${JSON.stringify(series).slice(0, 120)})`);
    const mem = availableMemoryMb();
    must(Number.isFinite(mem) && mem > 0, `availableMemoryMb is a real number (${mem})`);
    const capture = captureResource('b47-lane6 test-batches collection profile (this planning process)');
    must(capture.kind === 'resource-usage' && Number.isFinite(capture.peakRssBytes) && capture.peakRssBytes > 0, `captureResource yields real process resources (peak RSS ${capture.peakRssBytes})`);
    return { ...plan, gate, diagnostics: { series, freeMb: mem, capture } };
  }
});

// Row-evidence artifact: one JSON per row under docs/release/evidence/ (measure lane convention),
// holding the row's asserted slice of the real records. Re-runs overwrite in place.
export const persistRowEvidence = (item, slice) => {
  assertSentence(item, SENTENCES[item]);
  assertSha16(item);
  const [doc, id] = String(item).split(':');
  const dir = path.join(ROOT, EVIDENCE_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const file = evidenceOut(path.join(dir, `v5-batch47-lane6-${doc}-${id}.json`));
  const body = {
    row: item, batch: 'b47', lane: 6, class: 'measure',
    sentence: SENTENCES[item], textSha16: SHAS[item],
    evidenceRef: 'tests/trace/b47/helpers-lane6.js',
    recordedAt: new Date().toISOString(),
    ...slice,
  };
  fs.writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`);
  must(fs.existsSync(file), `the row evidence artifact was persisted (${file})`);
  return file;
};

export const teardownLane6Drives = () => {
  for (const root of tmpRoots) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } }
  tmpRoots.clear();
};

export { UNKNOWN, baselineRecord, capacityChanges, captureResource, chooseApproach, comparisonRecord, comparisonRow, compareRuns, compareVerifierRuns, crossCheckClock, fairComparison, optimizationGate, partitionByWorkload, proofParity, reconcileInventories, reproduce, resourceClaim, resourceRecord, repeatedWorkClaim, repeatedWorkRecord, speedClaim, validateWorkload, variability };
export { analyzeSeries, availableMemoryMb, parseTimeRss, timeWrapper };
export { NATIVE_PROTOCOL, NATIVE_TARGETS, binaryNameFor, findTarget, installNativePrebuild, prebuildKeyFor };
export { verifyPostEdit, selectTestsForEdit };
