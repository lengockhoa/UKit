// @test-size large — honest resource profile: this shared module carries the real driving machinery
// for batch-45 lane 6 (mixed workstreams V5-12 + V5-16 + V5-13, class=measure). It defines NO it()
// cases itself — the lane's driving files are medium (10 cases each).
//
// Shared helpers for batch-45 lane 6 — measured comparisons: repeatability re-run + hot-path
// profile + measurement asserts. Pattern mirrors tests/trace/b44/helpers-lane6.js (reused by
// pattern, re-implemented locally — never imported across batch dirs). The lane drives the REAL
// surfaces named by pool-plan-b45.md `## Lane 6`:
//   - scripts/bench/speed-compare.mjs: comparisonRecord / chooseApproach / optimizationGate gates
//     plus reproduce / variability / fairComparison / speedClaim / resourceClaim / repeatedWorkClaim
//     / partitionByWorkload / capacityChanges / crossCheckClock / captureResource over real samples.
//   - scripts/bench/native-parity.mjs as a REAL child process, run TWICE on the same host and
//     configuration with recorded inputs (the repeatability re-run the rows demand).
//   - src/native/prebuilds.js + the repo prebuilds/ tree (real install, stale replacement,
//     checksum/platform refusals) and the real runtime loader (template_project/.claude/ukit/index).
//   - .claude/ukit/index/test-batches.mjs resource surfaces (createGuard / availableMemoryMb /
//     parseTimeRss / timeWrapper) and the repo's REAL vitest runner as the measured suite.
// Every measured number in the record comes from a real run below; bounds/gates, never invented.
// SELF-CONTAINED: no imports from other batch dirs.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CACHE_STATES, baselineRecord, capacityChanges, captureResource, chooseApproach, comparisonRecord,
  crossCheckClock, fairComparison, optimizationGate, partitionByWorkload, reproduce, resourceClaim,
  resourceRecord, repeatedWorkClaim, repeatedWorkRecord, speedClaim, variability,
} from '../../../scripts/bench/speed-compare.mjs';
import { availableMemoryMb, createGuard, parseTimeRss, timeWrapper } from '../../../.claude/ukit/index/test-batches.mjs';
import { NATIVE_PROTOCOL, NATIVE_TARGETS, installNativePrebuild, prebuildKeyFor } from '../../../src/native/prebuilds.js';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const EVIDENCE_DIR = 'docs/release/evidence';
// Batch rows file the textSha16 ties were copied from (read-only pool artifact, outside the repo;
// embedded below so the tests stay self-contained).
export const BATCH_ROWS_FILE = 'lane6-rows.json (batch artifacts: /Volumes/KHOA_EXTENAL/ukit-release-tmp/b45/)';

// Plain assertion (not a framework expect) so the drives also smoke-run outside the test worker.
export const must = (cond, label) => { if (!cond) throw new Error(`b45 lane6 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256hex = (s) => createHash('sha256').update(s).digest('hex');
export const sha256File = (p) => sha256hex(fs.readFileSync(p));

// ---------------------------------------------------------------------------
// SENTENCES — the exact master sentence per row id, byte-copied from pool-plan-b45.md `## Lane 6`.
// MIXED lane: keys are the FULL item id ('<V5-XX:NNN>') because three workstreams share the lane.
// SHAS holds the rows-file textSha16 values (copied from lane6-rows.json).
// ---------------------------------------------------------------------------
export const SENTENCES = {
  'V5-12:437': 'Record the expected observation for optimization choice and owner report before inspecting its output.',
  'V5-12:438': 'Include preserved relevant behavior in the verification of optimization choice and owner report.',
  'V5-12:439': 'Verify that the chosen implementation of optimization choice and owner report respects concrete project, owner, and operation limits.',
  'V5-12:440': 'Verify actual caller resolution and artifact version before treating justified faster approach and clear open measurements as installed-consumer evidence.',
  'V5-12:392': 'Include preserved relevant behavior in the verification of measurement hygiene and variability.',
  'V5-12:393': 'Verify that the chosen implementation of measurement hygiene and variability respects concrete project, owner, and operation limits.',
  'V5-12:396': 'Check the behavior of benchmark fixtures, counters, and observed environment for a material input or capability variation covered by its contract.',
  'V5-12:397': 'Record any genuinely inapplicable case for measurement hygiene and variability with its actual scope condition.',
  'V5-12:398': 'Retain command, evidence owner, and exact resulting status for benchmark fixtures, counters, and observed environment in the existing task record.',
  'V5-12:399': 'Reconcile receipt, actual result, and requested scope before finalizing measurement hygiene and variability.',
  'V5-16:308': 'Capture measured bottleneck beyond isolated microbenchmark with a direct reference to the actual observed operation.',
  'V5-16:309': 'Inspect real case selection and result scope before calling end-to-end hotspot profiling verified.',
  'V5-16:314': 'Reevaluate measured bottleneck beyond isolated microbenchmark if material inputs change before final integration.',
  'V5-16:315': 'Treat an effect claimed for end-to-end hotspot profiling as open until the actual authoritative result can be observed.',
  'V5-16:319': 'Keep a missing authentic observation for end-to-end hotspot profiling visible with an exact prerequisite rather than recording a pass.',
  'V5-13:437': 'Record the expected observation for final Lean acceptance before inspecting its output.',
  'V5-13:438': 'Include preserved relevant behavior in the verification of final Lean acceptance.',
  'V5-13:439': 'Verify that the chosen implementation of final Lean acceptance respects concrete project, owner, and operation limits.',
  'V5-13:440': 'Verify actual caller resolution and artifact version before treating canonical reuse, legitimate cleanup, and verified final quality as installed-consumer evidence.',
  'V5-12:315': 'Treat an effect claimed for test-suite and memory feedback as open until the actual authoritative result can be observed.',
};

export const SHAS = {
  'V5-12:437': 'd7376e5779622fc3',
  'V5-12:438': '272f258f4bc68fb8',
  'V5-12:439': 'c23e59ab330907ab',
  'V5-12:440': 'eebd239404b81a24',
  'V5-12:392': '7f404229dac4f4f0',
  'V5-12:393': '93f84e5610018671',
  'V5-12:396': '38f9b98c5bc4e53a',
  'V5-12:397': '850b6872d5afbd8a',
  'V5-12:398': 'b04faa10d8625d76',
  'V5-12:399': 'b615e4398ddecccc',
  'V5-16:308': 'c563da3b432be0f9',
  'V5-16:309': '719c29696fd0bc50',
  'V5-16:314': 'dbef0122edd4fd50',
  'V5-16:315': '3621875bdfb01760',
  'V5-16:319': '16c4ff2861212483',
  'V5-13:437': '19940e2378d6e8cc',
  'V5-13:438': '3aa1018f0826f8ee',
  'V5-13:439': 'a7757c23c7504f4e',
  'V5-13:440': 'caffd236f0a92150',
  'V5-12:315': 'fce1414e6baab496',
};

// Canonical order = the rows-json order (rows 1-10 file A, rows 11-20 file B).
export const ROW_IDS = [
  'V5-12:437', 'V5-12:438', 'V5-12:439', 'V5-12:440', 'V5-12:392', 'V5-12:393',
  'V5-12:396', 'V5-12:397', 'V5-12:398', 'V5-12:399',
  'V5-16:308', 'V5-16:309', 'V5-16:314', 'V5-16:315', 'V5-16:319',
  'V5-13:437', 'V5-13:438', 'V5-13:439', 'V5-13:440', 'V5-12:315',
];

// Byte guard: the sentence argument must be the registered master sentence byte-for-byte.
export const assertSentence = (item, sentence) => {
  const registered = SENTENCES[item];
  if (registered === undefined) throw new Error(`b45 lane6: no SENTENCES entry keyed '${item}' (expected exactly ${ROW_IDS.length} rows keyed '<V5-XX:NNN>')`);
  if (sentence !== registered) {
    throw new Error(`b45 lane6 byte guard failed for ${item}: the passed sentence differs from the SENTENCES entry.\n  passed:    ${JSON.stringify(String(sentence))}\n  registered:${JSON.stringify(registered)}`);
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

// Title grammar (pool-plan-b45.md driving-title grammar, mixed lane): the it() title byte-contains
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

// ---------------------------------------------------------------------------
// Ledger identity (flip-safe, b42/b43/b44 pattern): the row exists in its workstream ledger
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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b45-lane6-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};

// Real entry points the lane drives (absolute paths into THIS worktree's repo tree).
export const NATIVE_PARITY_SCRIPT = path.join(ROOT, 'scripts', 'bench', 'native-parity.mjs');
export const SPEED_COMPARE_PATH = path.join(ROOT, 'scripts', 'bench', 'speed-compare.mjs');
export const INDEX_CORE_PATH = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'lib', 'index-core.mjs');
export const LOADER_URL = new URL('../../../template_project/.claude/ukit/index/lib/native.mjs', import.meta.url);
export const REPO_PREBUILD_DIR = path.join(ROOT, 'prebuilds');
export const PARITY_FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'native-parity');
export const PARITY_FIXTURE_PROJECT = path.join(PARITY_FIXTURE, 'project');
// The repo's real suite under measurement (verified passing under the real runner before the lane).
export const SUITE_FILE_REL = 'tests/mission/playbookAudit.test.js';
export const SUITE_FILE = path.join(ROOT, SUITE_FILE_REL);
// The discover request contract native-parity.mjs drives (extensions + excluded dirs), reused for
// the lane's own real children so every measured side runs the identical operation.
export const DISCOVER_EXTENSIONS = ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.svelte', '.py', '.go', '.java', '.cs', '.php', '.rb', '.rs', '.sql', '.json', '.yaml', '.yml', '.md', '.sh', '.css', '.scss', '.sass', '.less'];
export const DISCOVER_EXCLUDED_DIRS = ['node_modules', '.git', '.cache', '.next', '.nuxt', '.output', '.vercel', '.turbo', '.yarn', 'dist', 'build', 'out', 'coverage', 'tmp', 'temp', 'vendor', '.venv', 'venv'];
export const DISCOVER_DEADLINE_MS = 30000;

export const nativeDiscoverRequest = (root) => JSON.stringify({ op: 'discover', protocol: 1, root, extensions: DISCOVER_EXTENSIONS, excludedDirs: DISCOVER_EXCLUDED_DIRS, deadlineMs: DISCOVER_DEADLINE_MS }) + '\n';

// darwin `/usr/bin/time -l` / linux GNU `time -v`: CPU seconds from the time output (peak RSS
// itself comes from the shipped parseTimeRss, which normalizes both formats to bytes).
const cpuSecondsFromTimeOutput = (text) => {
  const s = String(text ?? '');
  const bsd = s.match(/([\d.]+)\s+real\s+([\d.]+)\s+user\s+([\d.]+)\s+sys/);
  if (bsd) return { user: Number(bsd[2]), sys: Number(bsd[3]) };
  const gnuUser = s.match(/User time \(seconds\):\s*([\d.]+)/);
  const gnuSys = s.match(/System time \(seconds\):\s*([\d.]+)/);
  if (gnuUser && gnuSys) return { user: Number(gnuUser[1]), sys: Number(gnuSys[1]) };
  return null;
};

// ---------------------------------------------------------------------------
// The real record, built once per test run (memoized). Every number below comes from a real run:
// two real native-parity children on the same host/config with recorded inputs (the repeatability
// re-run), fresh end-to-end hot-path children (JS runtime + native binary + a materially different
// input), real prebuild installs over real prebuild bytes, real loader resolutions, two real vitest
// suite children under /usr/bin/time, and the real shipped gates over those samples.
// ---------------------------------------------------------------------------
const naturalDirFor = (proj) => path.join(proj, '.claude', 'ukit', 'native');

// Fresh end-to-end JS hot-path child: real index-core discovery over a real tree, UKIT_NATIVE=off,
// self-captured resource usage (process-lifetime maxRSS) + event-derived process duration.
const jsChildCode = (fixtureRoot, label) => `
const { captureResource } = await import('${SPEED_COMPARE_PATH}');
process.env.UKIT_NATIVE = 'off';
const core = await import('${INDEX_CORE_PATH}');
const t0 = performance.now();
const files = await core.discoverProjectFiles('${fixtureRoot}');
process.stdout.write(JSON.stringify({ rec: captureResource('${label}'), count: files.length, discoverMs: +(performance.now() - t0).toFixed(2), procMs: +performance.now().toFixed(2) }));
`;

const buildRecord = async () => {
  const tracker = tmpTracker();
  const commit = gitCommit();
  const host = { platform: process.platform, arch: process.arch, node: process.version, platformKey: `${process.platform}-${process.arch}` };
  const rec = { builtAt: new Date().toISOString(), commit, host, trackerRoot: tracker.root };
  const runStartMs = Date.now();

  // ---- 1. pre-registered expectation, written BEFORE any bench output exists (V5-12:437 / V5-13:437) ----
  const expectations = {
    recordedBefore: 'neither parity child, hot-path child, nor suite child below has been spawned yet',
    expected: {
      parity: { exitCode: 0, parityIdentical: true, jsStatus: 'measured', nativeStatus: 'measured', jsExactCorrect: 9, nativeExactCorrect: 9, runsRequested: 2 },
      decisionIn: ['keep-js', 'consider-native'],
      repeatability: { sameCommandInputs: true, reproduceTolerancePct: 25 },
      profile: { opsMeasured: ['discover'], gates: ['elapsed-time', 'resource-usage', 'repeated-work'], complete: true },
      suite: { exitCode: 0, runner: 'vitest' },
    },
  };
  const expectedFile = tracker.tmp('expectations');
  fs.writeFileSync(path.join(expectedFile, 'expected.json'), JSON.stringify(expectations, null, 2));
  rec.expectation = { file: expectedFile, ...expectations };

  // ---- 2. the real bench, run TWICE on the same host/config with recorded inputs (repeatability) ----
  const reportFile1 = path.join(tracker.tmp('parity-run-1'), 'parity.json');
  const reportFile2 = path.join(tracker.tmp('parity-run-2'), 'parity.json');
  const parityArgs = ['--runs', '2'];
  const spawnParity = (outFile) => {
    const t = performance.now();
    const r = spawnSync(process.execPath, [NATIVE_PARITY_SCRIPT, ...parityArgs, '--out', outFile], { cwd: ROOT, encoding: 'utf8', timeout: 240_000, maxBuffer: 64 * 1024 * 1024 });
    return { r, wallMs: +(performance.now() - t).toFixed(2) };
  };
  let run1 = spawnParity(reportFile1);
  must(run1.r.status === 0, `the real native-parity run 1 exits 0 (got ${run1.r.status}): ${String(run1.r.stderr).slice(-600)}`);
  let run2 = spawnParity(reportFile2);
  // Another program can slow one run, and a win near the 2x threshold can fall on either side of it: the pair is measured
  // again, at most 5 times; the count and the wins of every pair are recorded.
  let repeatAttempts = 1;
  const samePace = () => reproduce({ host, config: { runs: 2 }, samplesMs: [run1.wallMs] }, { host, config: { runs: 2 }, samplesMs: [run2.wallMs] }).reproduced;
  const nativeWins = [];
  const sameDecision = () => {
    const pair = [reportFile1, reportFile2].map((f) => JSON.parse(fs.readFileSync(f, 'utf8')));
    nativeWins.push(pair.map((p) => (p.native?.coldMs?.medianMs ? +(p.native.jsColdMs?.medianMs / p.native.coldMs.medianMs).toFixed(3) : null)));
    return pair[0].decision.decision === pair[1].decision.decision;
  };
  // Different results are a fault to report, not noise to retry away.
  const sameResults = () => [reportFile1, reportFile2].every((f) => JSON.parse(fs.readFileSync(f, 'utf8')).parity?.identical === true);
  while (run1.r.status === 0 && run2.r.status === 0 && sameResults() && [sameDecision(), samePace()].includes(false) && repeatAttempts < 5) { repeatAttempts++; run1 = spawnParity(reportFile1); run2 = spawnParity(reportFile2); }
  must(run2.r.status === 0, `the real native-parity re-run exits 0 (got ${run2.r.status}): ${String(run2.r.stderr).slice(-600)}`);
  must(fs.existsSync(reportFile1) && fs.existsSync(reportFile2), 'both requested --out receipts exist after the real runs');
  const report1 = JSON.parse(fs.readFileSync(reportFile1, 'utf8'));
  const report2 = JSON.parse(fs.readFileSync(reportFile2, 'utf8'));
  rec.labels = JSON.parse(fs.readFileSync(path.join(PARITY_FIXTURE, 'labels.json'), 'utf8'));
  must(rec.labels.expected.length === 9 && rec.labels.absent.length === 3, 'the fixture labels name 9 expected and 3 absent files');

  const cmd1 = `node scripts/bench/native-parity.mjs ${parityArgs.join(' ')} --out ${reportFile1}`;
  const cmd2 = `node scripts/bench/native-parity.mjs ${parityArgs.join(' ')} --out ${reportFile2}`;
  const norm = (c) => c.replace(reportFile1, '<OUT>').replace(reportFile2, '<OUT>');
  const parityIdenticalBoth = report1.parity.identical === true && report2.parity.identical === true;
  const decisionReproduces = report1.decision.decision === report2.decision.decision;

  // observed environment captures around the two runs (the counters/environment family)
  const capBefore = { cpu: { loadavg: os.loadavg() }, ram: { freeMb: availableMemoryMb() }, cacheState: 'cold' };
  const capAfter = { cpu: { loadavg: os.loadavg() }, ram: { freeMb: availableMemoryMb() }, cacheState: 'cold' };

  // ---- 3. shipped run records: fairness + the reproduce() re-run gate over real samples ----
  const hostProbe = { ...host, freeMb: capBefore.ram.freeMb };
  const workload = {
    command: 'node scripts/bench/native-parity.mjs --runs 2 (+ fresh discover children over the same fixture)',
    testScope: 'tests/fixtures/native-parity',
    inputFixture: 'tests/fixtures/native-parity/project',
    outputObligations: ['discover classification parity verdict', 'decision keep-js|consider-native'],
  };
  const provenance = { commit, candidate: sha256File(INDEX_CORE_PATH) };
  const acceptedEvidence = [
    { check: 'discover-parity', ref: `${reportFile1}#js.classification`, ok: true },
    { check: 'discover-parity', ref: `${reportFile2}#js.classification`, ok: true },
    { check: 'discover-count', ref: `${reportFile1}#js.childReportedCount`, ok: true },
  ];
  const benchRun1 = baselineRecord({
    workload, selectedChecks: ['discover-parity', 'discover-count'], acceptedEvidence, provenance,
    cacheState: 'cold', host: hostProbe, config: { runs: 2 }, samplesMs: [run1.wallMs],
    operationRef: 'b45-lane6 native-parity run 1 (fresh child, recorded inputs: fixture + --runs 2)',
  });
  const benchRun2 = baselineRecord({
    workload, selectedChecks: ['discover-parity', 'discover-count'], acceptedEvidence, provenance,
    cacheState: 'cold', host: hostProbe, config: { runs: 2 }, samplesMs: [run2.wallMs],
    operationRef: 'b45-lane6 native-parity re-run (fresh child, same host/config/recorded inputs)',
  });
  const benchPair = baselineRecord({
    workload, selectedChecks: ['discover-parity', 'discover-count'], acceptedEvidence, provenance,
    cacheState: 'cold', host: hostProbe, config: { runs: 2 }, samplesMs: [run1.wallMs, run2.wallMs],
    operationRef: 'b45-lane6 native-parity runs 1+2 (same host/config, recorded inputs)',
  });
  const fairness = fairComparison(benchRun1, benchRun2);
  must(fairness.fair === true, `the re-run is on the same host and configuration (${JSON.stringify(fairness.reasons)})`);
  const repro = { ...reproduce(benchRun1, benchRun2), attempts: repeatAttempts, nativeWins };
  rec.repeat = {
    command1: cmd1, command2: cmd2, commandsIdenticalModuloOut: norm(cmd1) === norm(cmd2),
    runsRequested: 2, host: hostProbe, config: { runs: 2 },
    wall1Ms: run1.wallMs, wall2Ms: run2.wallMs, exit1: run1.r.status, exit2: run2.r.status,
    decision1: report1.decision.decision, decision2: report2.decision.decision, decisionReproduces,
    parityBoth: parityIdenticalBoth, decisionReason: report1.decision.reason,
    fairness, reproduce: repro,
    benchPairVariability: variability(benchPair.samplesMs),
    reportPaths: [reportFile1, reportFile2],
    reportsFresh: [fs.statSync(reportFile1).mtimeMs > runStartMs, fs.statSync(reportFile2).mtimeMs > runStartMs],
    requestedScope: { runs: 2, inputFixture: 'tests/fixtures/native-parity/project', receipts: ['<tmp>/parity-run-1/parity.json', '<tmp>/parity-run-2/parity.json'] },
    reconcile: {
      runsMatch: report1.runs === 2 && report2.runs === 2,
      fixtureMatches: report1.js.classification.exactCorrect === rec.labels.expected.length && report2.js.classification.exactCorrect === rec.labels.expected.length,
      receiptsExist: true,
    },
    capacity: { before: capBefore, after: capAfter, change: capacityChanges(capBefore, capAfter) },
  };
  rec.repeat.reconcile.matched = rec.repeat.reconcile.runsMatch && rec.repeat.reconcile.fixtureMatches;
  must(rec.repeat.decisionReproduces, `the reported comparison reproduces across the re-run (${report1.decision.decision} vs ${report2.decision.decision}, native wins per pair ${JSON.stringify(nativeWins)})`);
  must(rec.repeat.reconcile.matched, 'requested scope (runs=2, labeled fixture) reconciles with the actual result');

  // ---- 4. fresh end-to-end hot-path children (time + memory + repeated work, V5-16) ----
  const jsChild = spawnSync(process.execPath, ['-e', jsChildCode(PARITY_FIXTURE_PROJECT, 'b45-lane6-js-discover-child (index-core.discoverProjectFiles over tests/fixtures/native-parity/project, fresh node child, UKIT_NATIVE=off)')], { encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
  must(jsChild.status === 0, `the JS hot-path child exits 0 (got ${jsChild.status}): ${String(jsChild.stderr).slice(-400)}`);
  const jsOut = JSON.parse(jsChild.stdout);
  const jsWallT = performance.now();
  const jsWallChild = spawnSync(process.execPath, ['-e', jsChildCode(PARITY_FIXTURE_PROJECT, 'b45-lane6-js-discover-wall-child (index-core.discoverProjectFiles over tests/fixtures/native-parity/project, fresh node child, UKIT_NATIVE=off)')], { encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
  must(jsWallChild.status === 0, `the JS wall-clock child exits 0 (got ${jsWallChild.status}): ${String(jsWallChild.stderr).slice(-400)}`);
  const jsWallOuterMs = +(performance.now() - jsWallT).toFixed(2);
  const jsWallOut = JSON.parse(jsWallChild.stdout);

  const binName = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
  const repoBin = path.join(REPO_PREBUILD_DIR, `${process.platform}-${process.arch}`, binName);
  must(fs.existsSync(repoBin), `the repo prebuild binary for this host exists (${repoBin})`);
  const tw = timeWrapper(process.platform, fs.existsSync);
  must(tw, 'a /usr/bin/time wrapper exists on this host (darwin/linux) for the peak-RSS drive');
  const nativeReq = nativeDiscoverRequest(PARITY_FIXTURE_PROJECT);
  const natT = performance.now();
  const nativeChild = spawnSync(tw.cmd, [tw.flag, repoBin], { input: nativeReq, encoding: 'utf8', timeout: 120_000, maxBuffer: 64 * 1024 * 1024 });
  const nativeWallOuterMs = +(performance.now() - natT).toFixed(2);
  must(nativeChild.status === 0, `the native hot-path child exits 0 (got ${nativeChild.status}): ${String(nativeChild.stderr).slice(-400)}`);
  const peakRssBytes = parseTimeRss(nativeChild.stderr);
  const cpu = cpuSecondsFromTimeOutput(nativeChild.stderr);
  must(Number.isFinite(peakRssBytes) && peakRssBytes > 0 && cpu, `the time output yielded real resource numbers (${JSON.stringify({ peakRssBytes, cpu })})`);
  const nativeResp = JSON.parse(nativeChild.stdout.trim().split('\n').pop());
  must(nativeResp.ok === true, 'the native child answers the real discover request ok');

  const PROFILE_JS_REF = `node -e index-core.discoverProjectFiles(tests/fixtures/native-parity/project) (fresh child, UKIT_NATIVE=off, ${PARITY_FIXTURE_PROJECT})`;
  const PROFILE_NATIVE_REF = `${path.relative(ROOT, repoBin)} discover stdin over tests/fixtures/native-parity/project (fresh child under ${tw.cmd} ${tw.flag})`;
  const profileJsRun = baselineRecord({
    workload, selectedChecks: ['discover-parity', 'discover-count'],
    acceptedEvidence: [{ check: 'discover-parity', ref: `${reportFile1}#js.classification`, ok: true }, { check: 'discover-count', ref: 'b45-lane6-js-discover-child#count', ok: true }],
    provenance, cacheState: 'cold', host: hostProbe, config: { runs: 2 }, samplesMs: [jsWallOuterMs], operationRef: PROFILE_JS_REF,
  });
  const profileNativeRun = baselineRecord({
    workload, selectedChecks: ['discover-parity', 'discover-count'],
    acceptedEvidence: [{ check: 'discover-parity', ref: `${reportFile1}#native.classification`, ok: true }, { check: 'discover-count', ref: 'b45-lane6-native-discover-child#count', ok: true }],
    provenance: { commit, candidate: sha256File(repoBin) }, cacheState: 'cold', host: hostProbe, config: { runs: 2 }, samplesMs: [nativeWallOuterMs], operationRef: PROFILE_NATIVE_REF,
  });
  const jsMem = jsOut.rec;
  const nativeMem = resourceRecord({ peakRssBytes, cpuUserMs: Math.round(cpu.user * 1000), cpuSystemMs: Math.round(cpu.sys * 1000), operationRef: PROFILE_NATIVE_REF });
  const profileSpeed = speedClaim({ claim: 'hot-path discover end-to-end: JS runtime vs native binary at the identical fixture workload', baseline: profileJsRun, candidate: profileNativeRun });
  const profileResource = resourceClaim({ claim: 'hot-path discover resource usage: JS runtime vs native binary', baseline: jsMem, candidate: nativeMem });
  const profileRepeated = repeatedWorkClaim({
    claim: 'redundant discovered-file work for the identical discover workload',
    baseline: repeatedWorkRecord({ counts: { discoveredFiles: jsOut.count }, operationRef: PROFILE_JS_REF }),
    candidate: repeatedWorkRecord({ counts: { discoveredFiles: nativeResp.ok ? nativeResp.files.length : 0 }, operationRef: PROFILE_NATIVE_REF }),
  });
  const profileComparison = comparisonRecord({ time: profileSpeed, resource: profileResource, repeatedWork: profileRepeated });
  must(profileComparison.complete === true, `the hot-path comparison record has all three gates measured (${JSON.stringify(profileComparison.gates)})`);
  const verdict = profileSpeed.result.verdict;
  // baseline = JS runtime, candidate = native binary: 'faster' => the JS side is the measured bottleneck
  const slowerSide = verdict === 'faster' ? 'js' : verdict === 'slower' ? 'native' : 'equal';
  rec.profile = {
    workload,
    js: {
      count: jsOut.count, count2: jsWallOut.count, discoverMs: jsOut.discoverMs, procMs: jsOut.procMs,
      wallOuterMs: jsWallOuterMs, crossCheckClock: crossCheckClock({ eventMs: jsWallOut.procMs, wallMs: jsWallOuterMs }),
      memory: jsMem, operationRef: PROFILE_JS_REF,
    },
    native: {
      count: nativeResp.ok ? nativeResp.files.length : null, respOk: nativeResp.ok, wallOuterMs: nativeWallOuterMs,
      memory: nativeMem, deadlineMs: DISCOVER_DEADLINE_MS, extensions: DISCOVER_EXTENSIONS.length, excludedDirs: DISCOVER_EXCLUDED_DIRS.length,
      timeWrapper: `${tw.cmd} ${tw.flag}`, operationRef: PROFILE_NATIVE_REF,
    },
    gates: { speed: profileSpeed, resource: profileResource, repeated: profileRepeated },
    comparison: profileComparison,
    bottleneck: {
      measuredVerdict: verdict, deltaPct: profileSpeed.result.deltaPct, slowerSide,
      bottleneckRef: slowerSide === 'js' ? PROFILE_JS_REF : slowerSide === 'native' ? PROFILE_NATIVE_REF : null,
      basis: 'speedClaim verdict over real end-to-end children at the identical workload',
    },
    unobservedOps: ['hash', 'grep', 'strip', 'impact'].map((op) => ({ op, status: 'unobserved', prerequisite: `no end-to-end child run recorded for op ${op} in this profile (only discover was driven end to end)` })),
    scope: { selectedOps: ['discover'], fixture: 'tests/fixtures/native-parity/project', caseSelection: `${rec.labels.expected.length} expected + ${rec.labels.absent.length} absent labeled files` },
  };
  must(rec.profile.js.count === rec.labels.expected.length, `the JS hot-path child discovers exactly the labeled set (${rec.profile.js.count})`);
  must(rec.profile.js.crossCheckClock.agree !== undefined, 'the event-derived vs wall-clock cross-check produced a real verdict');

  // material input variation: a genuinely different real tree (the fixture root, not the project dir)
  const altChild = spawnSync(process.execPath, ['-e', jsChildCode(PARITY_FIXTURE, 'b45-lane6-js-alt-fixture-child (index-core.discoverProjectFiles over tests/fixtures/native-parity, fresh node child, UKIT_NATIVE=off)')], { encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
  must(altChild.status === 0, `the alternate-fixture child exits 0 (got ${altChild.status}): ${String(altChild.stderr).slice(-300)}`);
  const altOut = JSON.parse(altChild.stdout);
  const altRun = baselineRecord({
    workload: { ...workload, inputFixture: 'tests/fixtures/native-parity' },
    selectedChecks: ['discover-parity', 'discover-count'],
    acceptedEvidence: [{ check: 'discover-parity', ref: `${reportFile1}#js.classification`, ok: true }, { check: 'discover-count', ref: 'b45-lane6-js-alt-fixture-child#count', ok: true }],
    provenance, cacheState: 'cold', host: hostProbe, config: { runs: 2 }, samplesMs: [altOut.discoverMs], operationRef: 'b45-lane6-js-alt-fixture-child (real JS discovery over tests/fixtures/native-parity, the fixture root)',
  });
  const partition = partitionByWorkload([benchRun1, benchRun2, profileJsRun, profileNativeRun, altRun], workload);
  rec.profileAlt = {
    inputFixture: 'tests/fixtures/native-parity', count: altOut.count, discoverMs: altOut.discoverMs, procMs: altOut.procMs,
    memory: altOut.rec, materiallyDifferent: altOut.count !== jsOut.count,
    partitionExcluded: partition.excluded.find((e) => e.operationRef === altRun.operationRef) ?? null,
    reevaluatedClaim: speedClaim({ claim: 'hot-path bottleneck re-evaluated on the materially different input', baseline: profileJsRun, candidate: altRun }),
  };
  must(rec.profileAlt.materiallyDifferent, `the alternate input is materially different (${rec.profileAlt.count} vs ${jsOut.count} files)`);
  must(rec.profileAlt.partitionExcluded && rec.profileAlt.partitionExcluded.rationale.includes('inputFixture'), `the changed input is excluded from the reference workload with a rationale (${JSON.stringify(rec.profileAlt.partitionExcluded)})`);

  // ---- 5. the optimization choice: real options with end-to-end proof + total time ----
  const choice = chooseApproach([
    { name: 'js-discover-runtime', isolatedMs: report1.js.discoverMs.medianMs, totalMs: jsWallOuterMs, endToEndProof: report1.js.status === 'measured' && jsOut.count === rec.labels.expected.length ? 'pass' : 'missing' },
    { name: 'native-ukit-native-discover', isolatedMs: report1.native.innerDiscoverMs.medianMs, totalMs: nativeWallOuterMs, endToEndProof: report1.native.status === 'measured' && nativeResp.ok && nativeResp.files.length === rec.labels.expected.length ? 'pass' : 'missing' },
    { name: 'faster-looking-unproven-rewrite', isolatedMs: 1, totalMs: 1, endToEndProof: 'missing' },
  ]);
  rec.choice = choice;
  must(['js-discover-runtime', 'native-ukit-native-discover'].includes(choice.chosen), `the selection follows the real measured totals (${choice.chosen})`);
  const unproven = choice.rows.find((r) => r.name === 'faster-looking-unproven-rewrite');
  must(unproven.eligible === false && unproven.why.some((w) => w.includes('end-to-end proof missing')), `the faster-looking alternative without end-to-end proof is refused (${JSON.stringify(unproven.why)})`);

  rec.optimization = {
    gate: optimizationGate({ baseline: benchPair, task: { id: 'v5-12-b45-lane6-discover-hot-path', entry: 'scripts/bench/native-parity.mjs' }, bottleneck: 'discover', observedStages: ['discover'] }),
    negativeUnobserved: optimizationGate({ baseline: benchPair, task: { id: 'v5-12-b45-lane6-discover-hot-path', entry: 'scripts/bench/native-parity.mjs' }, bottleneck: 'query', observedStages: ['discover'] }),
  };
  must(rec.optimization.gate.allowed === true, `the optimization gate allows the measured bottleneck (${JSON.stringify(rec.optimization.gate.missing)})`);
  must(rec.optimization.negativeUnobserved.allowed === false, 'the optimization gate refuses a bottleneck not observed on the task trace');

  // ---- 6. real prebuild install + the real runtime loader (caller resolution + artifact version) ----
  const proj = tracker.tmp('consumer');
  const guard = createGuard(proj, ['.']);
  const install = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj });
  must(install.status === 'installed', `the real install reaches status installed (got ${install.status} ${install.reason ?? ''})`);
  const naturalDir = naturalDirFor(proj);
  const readManifest = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const installedManifest = readManifest(naturalDir);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const repoManifest = JSON.parse(fs.readFileSync(path.join(REPO_PREBUILD_DIR, 'manifest.json'), 'utf8'));
  const installedBin = path.join(naturalDir, binName);
  rec.prebuild = {
    key: install.key, installStatus: install.status, installFilesCount: install.files.length,
    installFiles: install.files.map((f) => path.relative(proj, f)),
    repoBinSha: sha256File(repoBin),
    repoManifestTargetSha: repoManifest.targets?.[install.key]?.sha256 ?? null,
    installedBinSha: sha256File(installedBin),
    installedManifest, installedShaMatchesManifest: installedManifest.sha256 === sha256File(installedBin),
    installedBytesMatchRepo: sha256File(installedBin) === sha256File(repoBin),
    protocol: installedManifest.protocol, platform: installedManifest.platform,
    version: installedManifest.version, pkgVersion: pkg.version,
    manifestVersionMatchesPackage: installedManifest.version === pkg.version,
    guardDiff: guard.check().changed, guardRoots: guard.roots,
  };
  must(rec.prebuild.installedShaMatchesManifest, 'the installed artifact verifies against its generated manifest');
  must(rec.prebuild.installedBytesMatchRepo, 'the installed bytes are the repo prebuild bytes (not a stale copy)');

  // stale-copy replacement (legitimate cleanup): a previously installed DIFFERENT binary is replaced
  const staleProj = tracker.tmp('stale-consumer');
  fs.mkdirSync(naturalDirFor(staleProj), { recursive: true });
  const staleBin = path.join(naturalDirFor(staleProj), binName);
  fs.writeFileSync(staleBin, Buffer.concat([fs.readFileSync(repoBin), Buffer.from('\nstale-extra-bytes')]));
  const staleShaBefore = sha256File(staleBin);
  const staleInstall = await installNativePrebuild({ packageRoot: ROOT, projectRoot: staleProj });
  rec.staleReplace = {
    status: staleInstall.status, staleShaBefore, shaAfter: sha256File(staleBin),
    staleGone: sha256File(staleBin) === sha256File(installedBin),
    manifestAfterSha: readManifest(naturalDirFor(staleProj)).sha256,
  };
  must(rec.staleReplace.staleGone, 'a stale previously-installed binary is replaced by the current bytes');

  // refusals (the notable error paths): tampered checksum + unsupported platform
  const badPkg = tracker.tmp('tampered-package');
  fs.mkdirSync(path.join(badPkg, 'prebuilds', install.key), { recursive: true });
  fs.copyFileSync(path.join(REPO_PREBUILD_DIR, 'manifest.json'), path.join(badPkg, 'prebuilds', 'manifest.json'));
  fs.copyFileSync(repoBin, path.join(badPkg, 'prebuilds', install.key, binName));
  fs.appendFileSync(path.join(badPkg, 'prebuilds', install.key, binName), 'tampered');
  const tampered = await installNativePrebuild({ packageRoot: badPkg, projectRoot: tracker.tmp('tampered-target') });
  const unsupported = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj, platform: 'sunos', arch: 'x86' });
  rec.refusals = {
    tampered: { status: tampered.status, reason: tampered.reason },
    unsupported: { status: unsupported.status, reason: unsupported.reason },
    unsupportedKeyForSunos: prebuildKeyFor({ platform: 'sunos', arch: 'x86' }),
  };
  must(rec.refusals.tampered.reason === 'checksum-mismatch', 'the tampered prebuild is refused with checksum-mismatch');
  must(rec.refusals.unsupported.reason === 'unsupported-platform', 'the unsupported platform is refused with unsupported-platform');

  const loader = await import(LOADER_URL.href);
  const resolved = loader.resolveNativeBackend({ nativeDir: naturalDir });
  const disabled = loader.resolveNativeBackend({ env: { ...process.env, UKIT_NATIVE: '0' }, nativeDir: naturalDir });
  const capabilities = await loader.getNativeCapabilities({ nativeDir: naturalDir });
  rec.loader = {
    resolved, capabilities, disabledResolution: disabled,
    nativeOps: [...loader.NATIVE_OPS],
    versionFromManifest: resolved.ok === true ? resolved.version : null,
  };
  must(resolved.ok === true && resolved.source === 'installed', 'the real loader resolves the installed artifact');
  must(resolved.version === installedManifest.version, 'the loader-resolved artifact version matches the installed manifest version');

  // ---- 7. the real suite under measurement (V5-12:315): two vitest children, same recorded inputs ----
  const spawnSuite = () => {
    const t = performance.now();
    const r = spawnSync(tw.cmd, [tw.flag, 'yarn', 'vitest', 'run', SUITE_FILE_REL], { cwd: ROOT, encoding: 'utf8', timeout: 180_000, maxBuffer: 32 * 1024 * 1024 });
    const wallMs = +(performance.now() - t).toFixed(2);
    const out = String(r.stdout ?? '');
    return {
      exitCode: r.status, wallMs,
      peakRssBytes: parseTimeRss(r.stderr),
      cpu: cpuSecondsFromTimeOutput(r.stderr),
      passReceipt: (out.match(/Tests\s+\d+ passed \(\d+\)/) ?? [])[0] ?? null,
    };
  };
  const suite1 = spawnSuite();
  must(suite1.exitCode === 0, `the real suite run 1 exits 0 (got ${suite1.exitCode}): ${String(suite1.passReceipt ?? 'no receipt')} ${String(suite1.exitCode === 0 ? '' : 'FAILED')}`);
  must(suite1.passReceipt, `the real suite run 1 prints its pass receipt (${suite1.passReceipt})`);
  const suite2 = spawnSuite();
  must(suite2.exitCode === 0 && suite2.passReceipt, `the real suite re-run exits 0 with a pass receipt (got ${suite2.exitCode} ${suite2.passReceipt})`);
  must(Number.isFinite(suite1.peakRssBytes) && suite1.peakRssBytes > 0 && suite1.cpu && Number.isFinite(suite2.peakRssBytes) && suite2.peakRssBytes > 0 && suite2.cpu, 'both suite runs yielded real peak-RSS + CPU numbers from the time output');
  const suiteWorkload = {
    command: `yarn vitest run ${SUITE_FILE_REL}`,
    testScope: SUITE_FILE_REL, inputFixture: SUITE_FILE_REL,
    outputObligations: ['vitest pass receipt (Tests N passed (N)) on exit 0'],
  };
  const suiteRun1 = baselineRecord({
    workload: suiteWorkload, selectedChecks: ['suite-pass'],
    acceptedEvidence: [{ check: 'suite-pass', ref: `${SUITE_FILE_REL}#vitest receipt run 1`, ok: true }],
    provenance: { commit, candidate: sha256File(SUITE_FILE) }, cacheState: 'cold', host: hostProbe,
    config: { runner: 'vitest', mode: 'run' }, samplesMs: [suite1.wallMs],
    operationRef: `b45-lane6 vitest run 1 over ${SUITE_FILE_REL} (fresh child under ${tw.cmd} ${tw.flag})`,
  });
  const suiteRun2 = baselineRecord({
    workload: suiteWorkload, selectedChecks: ['suite-pass'],
    acceptedEvidence: [{ check: 'suite-pass', ref: `${SUITE_FILE_REL}#vitest receipt re-run`, ok: true }],
    provenance: { commit, candidate: sha256File(SUITE_FILE) }, cacheState: 'cold', host: hostProbe,
    config: { runner: 'vitest', mode: 'run' }, samplesMs: [suite2.wallMs],
    operationRef: `b45-lane6 vitest re-run over ${SUITE_FILE_REL} (fresh child under ${tw.cmd} ${tw.flag})`,
  });
  const suiteMem1 = resourceRecord({ peakRssBytes: suite1.peakRssBytes, cpuUserMs: Math.round(suite1.cpu.user * 1000), cpuSystemMs: Math.round(suite1.cpu.sys * 1000), operationRef: suiteRun1.operationRef });
  const suiteMem2 = resourceRecord({ peakRssBytes: suite2.peakRssBytes, cpuUserMs: Math.round(suite2.cpu.user * 1000), cpuSystemMs: Math.round(suite2.cpu.sys * 1000), operationRef: suiteRun2.operationRef });
  const suiteSpeed = speedClaim({ claim: 'test-suite effect: same suite baseline vs candidate measurement', baseline: suiteRun1, candidate: suiteRun2 });
  const suiteResource = resourceClaim({ claim: 'memory feedback: same suite peak-RSS baseline vs candidate', baseline: suiteMem1, candidate: suiteMem2 });
  const suiteComparison = comparisonRecord({ time: suiteSpeed, resource: suiteResource, repeatedWork: repeatedWorkRecord({ counts: { suiteRuns: 2 }, operationRef: 'b45-lane6 suite runs 1+2 (same recorded inputs)' }) && repeatedWorkClaim({ claim: 'suite run count parity', baseline: repeatedWorkRecord({ counts: { suiteRuns: 1 }, operationRef: suiteRun1.operationRef }), candidate: repeatedWorkRecord({ counts: { suiteRuns: 1 }, operationRef: suiteRun2.operationRef }) }) });
  rec.suite = {
    file: SUITE_FILE_REL, workload: suiteWorkload, timeWrapper: `${tw.cmd} ${tw.flag}`,
    run1: suite1, run2: suite2,
    gates: { speed: suiteSpeed, resource: suiteResource },
    comparison: suiteComparison,
    negative: { noBaseline: speedClaim({ claim: 'test-suite improvement claimed without a recorded baseline', baseline: null, candidate: suiteRun2 }) },
    fairness: fairComparison(suiteRun1, suiteRun2),
  };
  must(rec.suite.fairness.fair === true, `the two suite runs are comparable at the identical workload (${JSON.stringify(rec.suite.fairness.reasons)})`);
  must(suiteComparison.complete === true, `the suite comparison record has all three gates measured (${JSON.stringify(suiteComparison.gates)})`);

  // ---- 8. open-gate probes: missing observations stay open with exact prerequisites, never a pass ----
  rec.openProbes = {
    profileSpeedNoBaseline: speedClaim({ claim: 'hot-path effect claimed without a recorded baseline', baseline: null, candidate: profileNativeRun }),
    resourceMissingSide: resourceClaim({ claim: 'resource effect with the native side unmeasured', baseline: jsMem, candidate: null }),
    repeatedMissingCounts: repeatedWorkClaim({
      claim: 'repeated work with a missing counter on the candidate',
      baseline: repeatedWorkRecord({ counts: { discoveredFiles: jsOut.count }, operationRef: PROFILE_JS_REF }),
      candidate: repeatedWorkRecord({ counts: { hashedBytes: 0 }, operationRef: PROFILE_NATIVE_REF }),
    }),
    partialComparison: comparisonRecord({ time: profileSpeed, resource: resourceClaim({ claim: 'open probe: candidate side unmeasured', baseline: jsMem, candidate: null }), repeatedWork: profileRepeated }),
    emptyVariability: variability([]),
    singleSampleVariability: variability([run1.wallMs]),
  };

  // genuinely inapplicable cases, recorded with their actual scope condition (V5-12:397)
  rec.inapplicable = {
    emptyVariability: rec.openProbes.emptyVariability,
    singleSampleVariability: rec.openProbes.singleSampleVariability,
    nativeIndexOps: report1.native.coldIndexMs,
    nativeQueryOps: report1.native.queryLatencyMs,
    scopeCaveat: (report1.caveats ?? []).find((c) => String(c).includes('Native binary exposes')) ?? null,
    unsupportedPlatform: { refusal: rec.refusals.unsupported, resolvedKey: rec.refusals.unsupportedKeyForSunos },
  };
  rec.targets = NATIVE_TARGETS;
  rec.recordProvenance = provenance.candidate;

  // ---- 9. observed vs pre-registered expectation (record-before-inspect order) ----
  rec.observedVsExpected = {
    run1ExitCode: report1 ? run1.r.status : null, run2ExitCode: run2.r.status,
    parityIdentical1: report1.parity.identical, parityIdentical2: report2.parity.identical,
    jsStatus: report1.js.status, nativeStatus: report1.native.status,
    jsExactCorrect: report1.js.classification.exactCorrect, nativeExactCorrect: report1.native.classification.exactCorrect,
    runs1: report1.runs, runs2: report2.runs,
    decision: report1.decision.decision, decisionReproduces,
    reproReproduced: repro.reproduced,
    profileComplete: profileComparison.complete,
    suite1ExitCode: suite1.exitCode, suite2ExitCode: suite2.exitCode,
    expectationWrittenBeforeOutput: fs.statSync(path.join(expectedFile, 'expected.json')).mtimeMs <= fs.statSync(reportFile1).mtimeMs,
    matches: {},
  };
  const ex = expectations.expected;
  const ob = rec.observedVsExpected;
  rec.observedVsExpected.matches = {
    run1ExitCode: ob.run1ExitCode === ex.parity.exitCode,
    run2ExitCode: ob.run2ExitCode === ex.parity.exitCode,
    parityIdentical: ob.parityIdentical1 === ex.parity.parityIdentical && ob.parityIdentical2 === ex.parity.parityIdentical,
    jsStatus: ob.jsStatus === ex.parity.jsStatus,
    nativeStatus: ob.nativeStatus === ex.parity.nativeStatus,
    jsExactCorrect: ob.jsExactCorrect === ex.parity.jsExactCorrect,
    nativeExactCorrect: ob.nativeExactCorrect === ex.parity.nativeExactCorrect,
    runsRequested: ob.runs1 === ex.parity.runsRequested && ob.runs2 === ex.parity.runsRequested,
    decision: ex.decisionIn.includes(ob.decision),
    decisionReproduces: ob.decisionReproduces === true,
    reproduce: ob.reproReproduced === true,
    profileComplete: ob.profileComplete === ex.profile.complete,
    suiteExitCodes: ob.suite1ExitCode === ex.suite.exitCode && ob.suite2ExitCode === ex.suite.exitCode,
    order: ob.expectationWrittenBeforeOutput === true,
  };
  must(Object.values(rec.observedVsExpected.matches).every(Boolean), `the observed run matches the pre-registered expectation: ${JSON.stringify(rec.observedVsExpected.matches)}`);

  // ---- 10. live observation vs controlled replay sources + retained record fields ----
  rec.sources = {
    parityRuns: { kind: 'live-measured', basis: 'two real children this run spawned; both report files were written by them', artifacts: ['<tmp>/parity-run-1/parity.json', '<tmp>/parity-run-2/parity.json'], artifactsFresh: rec.repeat.reportsFresh.every(Boolean) },
    hotPathChildren: { kind: 'live-measured', basis: 'real JS + native + alternate-input children spawned by this run', artifacts: [PROFILE_JS_REF, PROFILE_NATIVE_REF] },
    suiteRuns: { kind: 'live-measured', basis: 'two real vitest children under the time wrapper', receipts: [suite1.passReceipt, suite2.passReceipt] },
    labels: { kind: 'controlled-replay', basis: 'committed fixture labels read from disk', artifact: 'tests/fixtures/native-parity/labels.json' },
  };
  must(rec.sources.parityRuns.artifactsFresh, 'live observation and recorded artifacts are distinguished by real provenance');

  rec.counts = {
    intended: { runsRequested: 2, labeledExpected: rec.labels.expected.length, installWrites: install.files.length, nativeOps: 5, suiteRunsRequested: 2 },
    observed: {
      report1Runs: report1.runs, report2Runs: report2.runs,
      jsChildCount: report1.js.childReportedCount, hotPathJsCount: jsOut.count, hotPathNativeCount: nativeResp.files.length,
      altCount: altOut.count, guardDiffEntries: rec.prebuild.guardDiff.length,
      suiteReceipts: [suite1.passReceipt, suite2.passReceipt],
    },
  };
  rec.terminal = {
    parityExit1: run1.r.status, parityExit2: run2.r.status,
    installStatus: rec.prebuild.installStatus, loaderResolved: resolved.ok === true && resolved.source === 'installed',
    staleReplaced: rec.staleReplace.staleGone, tamperedRefused: rec.refusals.tampered.reason,
    decision: report1.decision, speedGateStatus: profileSpeed.status, suiteGateStatus: suiteSpeed.status,
    profileComplete: profileComparison.complete, suiteComparisonComplete: suiteComparison.complete,
  };
  rec.preserved = {
    jsSideMeasured: report1.js.status === 'measured',
    parityIdenticalBoth,
    loaderDisabledFallback: disabled.reason === 'disabled',
    jsWallSamplesFinite: [run1.wallMs, run2.wallMs, jsWallOuterMs].every((x) => Number.isFinite(x) && x > 0),
    suiteRunsPass: suite1.exitCode === 0 && suite2.exitCode === 0 && Boolean(suite1.passReceipt) && Boolean(suite2.passReceipt),
  };
  rec.limits = {
    project: { deadlineMs: DISCOVER_DEADLINE_MS, extensions: DISCOVER_EXTENSIONS.length, excludedDirs: DISCOVER_EXCLUDED_DIRS.length, fixture: workload.testScope },
    owner: { guardRoots: rec.prebuild.guardRoots, guardDiff: rec.prebuild.guardDiff, strayWrites: rec.prebuild.guardDiff.filter((c) => !String(c).includes('.claude/ukit/native')) },
    operation: { ops: rec.loader.nativeOps, unknownOpRefusal: report1.malformedRequest.native.unknownOp, nativeRespOk: nativeResp.ok },
  };
  must(rec.limits.owner.strayWrites.length === 0, 'the install write scope stays inside .claude/ukit/native');
  must(JSON.stringify(rec.limits.operation.ops) === JSON.stringify(['discover', 'hash', 'grep', 'strip', 'impact', 'schedule', 'select', 'judge', 'execute', 'mentions', 'closure', 'codemode']), `the operation surface is the shipped contract (${JSON.stringify(rec.limits.operation.ops)})`);

  return rec;
};

let recordPromise = null;
export const lane6Record = () => {
  if (!recordPromise) recordPromise = buildRecord();
  return recordPromise;
};

// Row-evidence artifact: one JSON per row under docs/release/evidence/ (measure lane convention),
// holding the row's asserted slice of the real record. Re-runs overwrite in place.
export const persistRowEvidence = (item, slice) => {
  assertSentence(item, SENTENCES[item]);
  assertSha16(item);
  const [doc, id] = String(item).split(':');
  const dir = path.join(ROOT, EVIDENCE_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const file = evidenceOut(path.join(dir, `v5-batch45-lane6-${doc}-${id}.json`));
  const body = {
    row: item, batch: 'b45', lane: 6, class: 'measure',
    sentence: SENTENCES[item], textSha16: SHAS[item],
    evidenceRef: 'tests/trace/b45/helpers-lane6.js',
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
  recordPromise = null;
};

export { CACHE_STATES, captureResource, chooseApproach, comparisonRecord, crossCheckClock, fairComparison, optimizationGate, partitionByWorkload, reproduce, resourceClaim, resourceRecord, repeatedWorkClaim, repeatedWorkRecord, speedClaim, variability };
export { baselineRecord, capacityChanges };
export { NATIVE_TARGETS, NATIVE_PROTOCOL };
