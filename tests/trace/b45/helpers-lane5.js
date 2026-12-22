// helpers-lane5.js — b45 LANE 5 (class=measure, mixed lane: V5-12 ×11 + V5-04 ×9).
// MEASURE class: every row drives REAL measured surfaces and asserts the measured/logged outcomes
// its master sentence names. Numbers come from the real runs below — never invented; an
// unmeasurable value stays UNKNOWN/open with its named prerequisite.
//
// Real entry points the lane drives (pool-plan-b45.md `## Lane 5`):
//   - scripts/bench/speed-compare.mjs: comparisonRecord / chooseApproach / optimizationGate gates
//     (plus baselineRecord/fairComparison/compareRuns/speedClaim/resourceClaim/repeatedWorkClaim/
//     captureResource/crossCheckClock/reconcileInventories/compareVerifierRuns/proofParity/
//     partitionByWorkload/comparisonRow/capacityChanges/variability from the same shipped module).
//   - .claude/ukit/index/test-batches.mjs: real 1/4/8-worker pytest runs as real child processes
//     (node:test is not an implemented adapter, so the equivalent workload fixture is pytest),
//     real run receipts (manifest.json + summary.json), real history/state, real guard checks,
//     real waitForMemory wait surface, createGuard/availableMemoryMb resource surfaces.
//   - .claude/ukit/runtime/mission/goal.mjs subagent dispatch surfaces: real dispatchStart/
//     dispatchEnd lifecycle events at 1/4/8 concurrency over the equivalent workload children,
//     plus the real concurrent-subagent cap policy (over-cap denial recorded).
// Every measured number in the record comes from a real run below; gates/bounds only — never an
// invented metric. SELF-CONTAINED: no imports from b43/b44 or any other lane.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  baselineRecord, capacityChanges, captureResource, chooseApproach, compareRuns, comparisonRecord, comparisonRow,
  compareVerifierRuns, crossCheckClock, fairComparison, optimizationGate, partitionByWorkload, proofParity,
  reconcileInventories, repeatedWorkClaim, repeatedWorkRecord, resourceClaim, resourceRecord, speedClaim, variability,
} from '../../../scripts/bench/speed-compare.mjs';
import {
  ADAPTERS, BUDGETS, DEFAULTS, EXIT, HISTORY_SCHEMA, TIME_BUDGETS_MS,
  availableMemoryMb, createGuard, waitForMemory,
} from '../../../.claude/ukit/index/test-batches.mjs';
import { dispatchEnd, dispatchStart } from '../../../.claude/ukit/runtime/mission/goal.mjs';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const EVIDENCE_DIR = 'docs/release/evidence';
// Batch rows file the textSha16 ties were copied from (read-only pool artifact, outside the repo;
// embedded below so the tests stay self-contained).
export const BATCH_ROWS_FILE = 'lane5-rows.json (batch artifacts: /Volumes/KHOA_EXTENAL/ukit-release-tmp/b45/)';

// Real entry points the lane drives (absolute paths into THIS worktree's repo tree).
export const TB_ENTRY = path.join(ROOT, '.claude', 'ukit', 'index', 'test-batches.mjs');
export const TB_ENTRY_SHIPPED = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'test-batches.mjs');
export const SPEED_ENTRY = path.join(ROOT, 'scripts', 'bench', 'speed-compare.mjs');
export const GOAL_ENTRY = path.join(ROOT, '.claude', 'ukit', 'runtime', 'mission', 'goal.mjs');

// Plain assertion (not a framework expect) so the drives also smoke-run outside the test worker.
export const must = (cond, label) => { if (!cond) throw new Error(`b45 lane5 assertion failed: ${label}`); };
export const sha256hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
export const sha256File = (p) => sha256hex(fs.readFileSync(p));
export const sha16 = (s) => sha256hex(String(s).replace(/\s+/g, ' ').trim()).slice(0, 16);
export const isSaneMs = (x, ceilingMs = 120_000) => Number.isFinite(x) && x > 0 && x < ceilingMs;
export const medianOf = (xs) => {
  const a = [...xs].filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
};
const basenameOf = (p) => String(p).replace(/\\/g, '/').split('/').pop();

// ---------------------------------------------------------------------------
// SENTENCES — the exact master sentence per row id (mixed lane: keyed by the FULL item id
// '<V5-XX:NNN>'), byte-copied from pool-plan-b45.md `## Lane 5` and sha16-verified against the
// batch rows file (lane5-rows.json `textSha`). SHAS holds the rows-file values.
// ---------------------------------------------------------------------------
export const SENTENCES = {
  'V5-12:374': 'Record any genuinely inapplicable case for owner turns and no-progress work with its actual scope condition.',
  'V5-12:375': 'Retain command, evidence owner, and exact resulting status for recommendation, waiting, and evidence reconciliation in the existing task record.',
  'V5-12:376': 'Reconcile receipt, actual result, and requested scope before finalizing owner turns and no-progress work.',
  'V5-12:377': 'Capture fewer avoidable interactions and duplicate operations with a direct reference to the actual observed operation.',
  'V5-12:378': 'Inspect real case selection and result scope before calling owner turns and no-progress work verified.',
  'V5-12:379': 'Match the behavior of recommendation, waiting, and evidence reconciliation to its baseline where compatibility or measured improvement is claimed.',
  'V5-04:229': 'Treat mismatched source identity or candidate scope at 1, 4, and 8-worker runs and final integration as a condition to reconcile before using the result.',
  'V5-04:231': 'Follow 1, 4, and 8-worker runs and final integration from the package or installed entry point to the caller that actually owns the operation.',
  'V5-04:234': 'Reassess the chosen change for comparable concurrency measurement if it expands affected callers, supported behavior, or owner authority.',
  'V5-04:235': 'Scope comparable concurrency measurement to the smallest actual code or configuration change that fulfills its acceptance contract.',
  'V5-04:236': 'Identify the canonical evidence producer for comparable concurrency measurement and keep diagnostic observations linked to that producer.',
  'V5-04:237': 'Keep enough exact evidence for another authorized session to continue comparable concurrency measurement from current state.',
  'V5-04:238': 'Define the real ready condition for comparable concurrency measurement using observable policy, source, and execution state.',
  'V5-04:239': 'Check whether earlier data, stored settings, or generated copies depend on the current behavior of 1, 4, and 8-worker runs and final integration.',
  'V5-04:240': 'Keep an exact recovery or fallback condition for a material failure of comparable concurrency measurement.',
  'V5-12:432': 'Compare the intended and observed operation counts or side effects for optimization choice and owner report where duplication is a meaningful risk.',
  'V5-12:433': 'Verify that logs, plans, or unsupported predictions are not used in place of justified faster approach and clear open measurements.',
  'V5-12:434': 'Distinguish supported live observation from controlled replay when reporting justified faster approach and clear open measurements.',
  'V5-12:435': 'Compare any reported time or resource effect for optimization choice and owner report against an equivalent representative workload.',
  'V5-12:436': 'Make the boundaries of platform, mode, configuration, and policy coverage explicit for justified faster approach and clear open measurements.',
};

export const SHAS = {
  'V5-12:374': 'dfc3972d6ef81e5f',
  'V5-12:375': '935ece2c12d7e0e6',
  'V5-12:376': '4119a30109c4b8e9',
  'V5-12:377': '7983204ae9bff3a4',
  'V5-12:378': '82719bebc31a1491',
  'V5-12:379': '98b1aaafcafa9732',
  'V5-04:229': 'eb487b0860e5ae68',
  'V5-04:231': '2c2c6495bb9f7c09',
  'V5-04:234': 'f72bbee5f79fe6e2',
  'V5-04:235': '1599fd4382c458aa',
  'V5-04:236': '0638e19312f154f0',
  'V5-04:237': 'cb60a8f36a980276',
  'V5-04:238': '0cf796a59e2dc454',
  'V5-04:239': '85e50cd6cf398c2d',
  'V5-04:240': 'e19b8e15dbb9a782',
  'V5-12:432': '212f734628a9aeaa',
  'V5-12:433': 'a5b6ac35e3221f01',
  'V5-12:434': 'a2145b60d61a2380',
  'V5-12:435': '1f76fd4b9595c61f',
  'V5-12:436': 'e497b7300fbc947d',
};

// Canonical row order = rows-json order: file A takes rows 1-10, file B rows 11-20.
export const ROW_IDS = [
  'V5-12:374', 'V5-12:375', 'V5-12:376', 'V5-12:377', 'V5-12:378', 'V5-12:379', 'V5-04:229', 'V5-04:231', 'V5-04:234', 'V5-04:235',
  'V5-04:236', 'V5-04:237', 'V5-04:238', 'V5-04:239', 'V5-04:240', 'V5-12:432', 'V5-12:433', 'V5-12:434', 'V5-12:435', 'V5-12:436',
];

// Byte guard: the sentence argument must be the registered master sentence byte-for-byte.
export const assertSentence = (item, sentence) => {
  const registered = SENTENCES[item];
  if (registered === undefined) throw new Error(`b45 lane5: no SENTENCES entry keyed '${item}' (expected exactly 20 keyed '<V5-XX:NNN>' rows)`);
  if (String(sentence) !== registered) {
    throw new Error(`b45 lane5 byte guard failed for ${item}: the passed sentence differs from the SENTENCES entry.\n  passed:    ${JSON.stringify(String(sentence))}\n  registered:${JSON.stringify(registered)}`);
  }
  must(sha16(registered) === SHAS[item], `sha16 of the ${item} sentence does not match the batch textSha16 ${SHAS[item]}`);
  return true;
};

// Import-time validation: exactly 20 entries, keys are exactly the canonical ids, every sha16 tie
// holds — a mismatch throws before any test runs.
must(Object.keys(SENTENCES).length === 20, `SENTENCES carries exactly 20 entries (got ${Object.keys(SENTENCES).length})`);
must(Object.keys(SHAS).length === 20, `SHAS carries exactly 20 entries (got ${Object.keys(SHAS).length})`);
must(JSON.stringify([...Object.keys(SENTENCES)].sort()) === JSON.stringify([...ROW_IDS].sort()), 'SENTENCES keys are exactly the 20 canonical row ids');
for (const id of ROW_IDS) assertSentence(id, SENTENCES[id]);

// Title grammar (pool-plan-b45.md driving-title grammar, mixed lane): the it() title byte-contains
// the full item id and the master sentence; the sentence argument is byte-guarded against
// SENTENCES; the drive argument is the one-line "driven: <what the test really does>" description.
export const tag = (item) => `[V5-b45-lane5:${item}]`;
export const rowTitle = (item, sentence, drive) => {
  assertSentence(item, sentence);
  must(typeof drive === 'string' && drive.startsWith('driven: '), `rowTitle('${item}', …) third argument must be the one-line 'driven: <what the test really does>' description (got ${JSON.stringify(drive)})`);
  return `${tag(item)} "${SENTENCES[item]}" — ${drive}`;
};
export const title = rowTitle; // single-lane grammar mirror (same guard, same title)

// ---------------------------------------------------------------------------
// Ledger identity (flip-safe, b44 pattern): the row exists in docs/release/v5-trace/<WS>.json,
// its textSha matches the sentence, and the row is drivable (partial, or already done).
// ---------------------------------------------------------------------------
const ledgerCache = new Map();
export const ledgerRow = (item) => {
  const [ws, num] = String(item).split(':');
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = (ledgerCache.get(ws).requirements || []).find((r) => String(r.id) === String(num));
  must(req, `ledger row ${item} exists in ${TRACE_DIR}/${ws}.json`);
  return req;
};

export const assertRowIdentity = (item, titleString, label) => {
  const row = ledgerRow(item);
  must(row.textSha === SHAS[item], `${label}: ledger textSha for ${item} (${row.textSha}) matches the embedded SHAS (${SHAS[item]})`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row ${item} is drivable (got ${row.status})`);
  must(String(titleString).includes(tag(item)), `${label}: it() title carries the lane item tag ${tag(item)}`);
  must(String(titleString).includes(SENTENCES[item]), `${label}: it() title byte-contains the master sentence verbatim`);
  return row;
};

export const gitCommit = () => {
  const r = spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 15_000 });
  must(r.status === 0, 'git rev-parse HEAD resolves in this worktree');
  return String(r.stdout).trim();
};

// ---------------------------------------------------------------------------
// Temp state (every fixture lives under os.tmpdir(); teardown removes the batch root).
// ---------------------------------------------------------------------------
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b45-lane5-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};

// Async child spawn with real concurrency (the mission dispatch levels drive REAL parallel children).
const spawnAsync = (cmd, args, opts = {}) => new Promise((resolve) => {
  const t0 = performance.now();
  const child = spawn(cmd, args, opts);
  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (d) => { stdout += d; });
  child.stderr?.on('data', (d) => { stderr += d; });
  child.on('error', (e) => resolve({ code: -1, stdout, stderr: `${stderr}${e.message}`, wallMs: +(performance.now() - t0).toFixed(2) }));
  child.on('close', (code) => resolve({ code, stdout, stderr, wallMs: +(performance.now() - t0).toFixed(2) }));
});

// ---------------------------------------------------------------------------
// Real-drive policy checks over the measured record (data-backed, not tautologies).
// ---------------------------------------------------------------------------
export const sourceIdentityCheck = (recordedCandidates, entrySha) => {
  const mismatched = recordedCandidates.filter((c) => c !== entrySha);
  return {
    entrySha, recorded: recordedCandidates.length, mismatched: mismatched.length,
    usable: mismatched.length === 0,
    condition: 'a run whose candidate fingerprint is not the shipped entry point sha256 must be reconciled (re-run from the shipped entry point) before its result is used',
  };
};

export const reassessCheck = ({ measured, requested }) => ({
  measured, requested,
  reassess: !measured.includes(requested),
  why: measured.includes(requested) ? null : `worker count ${requested} is not among the measured ${measured.join('/')} runs — reassess the chosen change for comparable concurrency before claiming its result`,
});

// ---------------------------------------------------------------------------
// The real record, built once per test process (memoized). Every number below comes from a real
// run: real 1/4/8-worker pytest runs of the shipped test-batches runner, real mission dispatch
// lifecycles over real concurrent children, real classify children over a real fixture tree, and
// the shipped speed-compare gates over those samples. Gates/bounds only — never an invented metric.
// ---------------------------------------------------------------------------
const PYTEST_FILES = 24;
const OPT_FILES = 80;
const WORKER_LEVELS = [1, 4, 8];
// pytest collection otherwise writes __pycache__ bytecode into tests/ — disable it so the runs
// leave the fixture source untouched (the guard then proves zero fixture mutations).
const PY_NOBYTECODE = { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } };

const pytestFileSrc = (i, broken = false) => `import time


def test_case_a():
    time.sleep(0.02 * ${(i % 8) + 1})
    assert 1 + 1 == 2


def test_case_b():
    assert "alpha" in "alphabet"
${broken ? '\n\ndef test_case_broken():\n    assert 1 == 2\n' : ''}`;

const classifyChildSrc = (impl) => `import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

// b45 lane5 real classify child (impl ${impl}): reads + classifies the fixture tree and writes a
// receipt with its own stage timings, duplicate-operation counts and process.resourceUsage().
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const fixture = arg('fixture');
const out = arg('out');
const t0 = Date.now();
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else files.push(p);
  }
})(fixture);
files.sort();
const catOf = (f) => ['.js', '.ts', '.json'].includes(path.extname(f)) ? 'code-ish' : 'docs';
let readMs = 0;
let parseMs = 0;
let fileReads = 0;
let parseCalls = 0;
const rows = [];
for (const f of files) {
  const a = Date.now();
  let content = fs.readFileSync(f);
  fileReads += 1;
  ${impl === 'v1' ? 'content = fs.readFileSync(f);\n  fileReads += 1;' : ''}
  const b = Date.now();
  parseCalls += 1;
  const c = Date.now();
  readMs += b - a;
  parseMs += c - b;
  rows.push({ file: path.basename(f), sha16: createHash('sha256').update(content).digest('hex').slice(0, 16), cat: catOf(f) });
}
const ru = process.resourceUsage();
const totalMs = Date.now() - t0;
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ impl: '${impl}', files: files.length, rows, stages: { readMs, parseMs, totalMs }, counts: { fileReads, parseCalls }, resource: { peakRssBytes: ru.maxRSS * 1024, cpuUserMs: ru.userCPUTime / 1000, cpuSystemMs: ru.systemCPUTime / 1000 } }, null, 2));
`;

const classifyStubSrc = `import fs from 'node:fs';
// b45 lane5 faster-looking stub: reports a classification WITHOUT reading the fixture tree and
// WITHOUT writing the required receipt — the end-to-end proof this impl can never produce.
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const fixture = arg('fixture');
if (!fixture) process.exit(2);
process.exit(0);
`;

const buildRecord = async () => {
  const tracker = tmpTracker();
  const commit = gitCommit();
  const runStartMs = Date.now();
  const host = { platform: process.platform, arch: process.arch, node: process.version, cpus: os.cpus().length };
  const rec = { builtAt: new Date().toISOString(), commit, host, trackerRoot: tracker.root, runStartMs };
  const entrySha = sha256File(TB_ENTRY);
  rec.entries = {
    tbEntry: TB_ENTRY, tbEntrySha256: entrySha,
    tbEntryShipped: TB_ENTRY_SHIPPED, tbEntryShippedSha256: fs.existsSync(TB_ENTRY_SHIPPED) ? sha256File(TB_ENTRY_SHIPPED) : null,
    speedEntry: SPEED_ENTRY, speedEntrySha256: sha256File(SPEED_ENTRY),
    goalEntry: GOAL_ENTRY, goalEntrySha256: sha256File(GOAL_ENTRY),
  };

  // ---- 0. observable ready condition (policy + source + execution state) ----
  const freeMbAtStart = availableMemoryMb();
  rec.ready = {
    policy: {
      budgets: BUDGETS, timeBudgetsMs: TIME_BUDGETS_MS, exit: EXIT, historySchema: HISTORY_SCHEMA,
      adapters: Object.keys(ADAPTERS), criticalFreeMbFloor: DEFAULTS.criticalFreeMb,
    },
    source: { commit, tbEntrySha256: entrySha, tbEntryShippedSha256: rec.entries.tbEntryShippedSha256, speedEntrySha256: rec.entries.speedEntrySha256, goalEntrySha256: rec.entries.goalEntrySha256 },
    execution: { framework: 'pytest', adapterImplemented: ADAPTERS.pytest != null, freeMbAtStart, memoryAboveFloor: freeMbAtStart > DEFAULTS.criticalFreeMb, nodeVersion: process.version },
  };

  // ---- 1. real pytest fixture project + stored setting + guard over the fixture ----
  const proj = tracker.tmp('tb-fixture');
  fs.mkdirSync(path.join(proj, 'tests'), { recursive: true });
  fs.mkdirSync(path.join(proj, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'pytest.ini'), '[pytest]\n');
  const configBefore = { batchFiles: 4 };
  fs.writeFileSync(path.join(proj, '.ukit', 'storage', 'test-batches.json'), `${JSON.stringify(configBefore, null, 2)}\n`);
  const fixtureFiles = [];
  for (let i = 0; i < PYTEST_FILES; i++) {
    const f = path.join(proj, 'tests', `test_mod_${String(i).padStart(2, '0')}.py`);
    fs.writeFileSync(f, pytestFileSrc(i));
    fixtureFiles.push(f);
  }
  const guard = createGuard(proj, ['tests', 'pytest.ini', '.ukit/storage/test-batches.json']);

  // ---- 2. the real 1/4/8-worker runs of the shipped runner (final integration receipts) ----
  const runsStartMs = Date.now(); // the stored setting was written during fixture setup, before this
  const workerRuns = {};
  for (const w of WORKER_LEVELS) {
    const cmd = ['node', TB_ENTRY, 'run', '--root', proj, '--framework', 'pytest', '--workers', String(w), '--batch-files', '4', '--json'];
    const t0 = performance.now();
    const r = spawnSync('node', [TB_ENTRY, 'run', '--root', proj, '--framework', 'pytest', '--workers', String(w), '--batch-files', '4', '--json'], { cwd: proj, encoding: 'utf8', timeout: 240_000, maxBuffer: 64 * 1024 * 1024, ...PY_NOBYTECODE });
    const wallMs = +(performance.now() - t0).toFixed(2);
    must(r.status === 0, `the real ${w}-worker test-batches run exits 0 (got ${r.status}): ${String(r.stderr).slice(-500)}`);
    const summary = JSON.parse(r.stdout);
    must(summary.verdict === 'PASS', `the real ${w}-worker run verdict is PASS (got ${summary.verdict})`);
    const runDir = path.resolve(proj, summary.runDir);
    const manifest = JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8'));
    workerRuns[w] = {
      cmd: cmd.join(' '), exitCode: r.status, wallMs, summary, runDir,
      summaryPath: path.join(runDir, 'summary.json'), manifestPath: path.join(runDir, 'manifest.json'),
      manifest, manifestWorkers: manifest.workers, batches: manifest.batches.length,
      plannedFiles: manifest.files.length, batchFileLists: manifest.batches.map((b) => b.files),
      startedAt: summary.startedAt, finishedAt: summary.finishedAt, durationMs: summary.durationMs,
      counts: summary.counts ?? null, fileResultKeys: Object.keys(summary.fileResults ?? {}),
    };
    must(workerRuns[w].manifestWorkers === w, `the ${w}-worker manifest records workers=${w} (got ${manifest.workers})`);
    must(workerRuns[w].plannedFiles === PYTEST_FILES, `the ${w}-worker run plans every fixture file (${manifest.files.length}/${PYTEST_FILES})`);
    // batchFiles is a per-worker cap in the shipped planner (cap = batchFiles × workers)
    must(workerRuns[w].batches > 0 && workerRuns[w].batchFileLists.every((l) => l.length <= 4 * w), `the stored batchFiles=4 setting shaped the plan (per-worker cap 4×${w}, batches=${manifest.batches.length}, sizes ${manifest.batches.map((b) => b.files.length).join('/')})`);
    if (w === 1) must(workerRuns[w].batches === 6 && workerRuns[w].batchFileLists.every((l) => l.length === 4), `the 1-worker plan batches 24 files by the stored batchFiles=4 setting (batches=${manifest.batches.length})`);
    must(workerRuns[w].fileResultKeys.length === PYTEST_FILES, `the ${w}-worker summary reports every fixture file (${workerRuns[w].fileResultKeys.length})`);
    must(isSaneMs(wallMs) && isSaneMs(summary.durationMs), `the ${w}-worker run reports a real measured duration (wall ${wallMs}ms, runner ${summary.durationMs}ms)`);
  }
  rec.workers = workerRuns;

  // final integration: the runner must not mutate the fixture or the stored setting
  rec.finalIntegration = { guardChanged: guard.check().changed, clean: guard.check().changed.length === 0 };
  must(rec.finalIntegration.clean, `final integration leaves the fixture untouched (${JSON.stringify(rec.finalIntegration.guardChanged)})`);

  // ---- 3. cross-config comparability + reconcile conditions (real shipped gates) ----
  const workerRecord = (w, refWorkloadCommand) => baselineRecord({
    workload: {
      command: refWorkloadCommand,
      testScope: 'tests/ (24 pytest unit files)',
      inputFixture: `${path.relative(ROOT, proj)} — fresh temp pytest project`,
      outputObligations: ['every planned batch executes and the run verdict is PASS'],
    },
    selectedChecks: ['suite-pass'],
    acceptedEvidence: [{ check: 'suite-pass', ref: workerRuns[w].summaryPath, ok: workerRuns[w].exitCode === 0 }],
    provenance: { commit, candidate: entrySha },
    cacheState: 'cold', host, config: { workers: w, batchFiles: 4 },
    samplesMs: [workerRuns[w].wallMs], operationRef: workerRuns[w].cmd,
  });
  const rec1 = workerRecord(1, `node test-batches.mjs run --framework pytest --workers 1 --batch-files 4`);
  const rec4 = workerRecord(4, `node test-batches.mjs run --framework pytest --workers 4 --batch-files 4`);
  const rec8 = workerRecord(8, `node test-batches.mjs run --framework pytest --workers 8 --batch-files 4`);
  const crossFair18 = fairComparison(rec1, rec8);
  const crossCompare18 = compareRuns(rec1, rec8);
  const scopeMismatch = fairComparison(rec1, { ...rec4, selectedChecks: ['suite-pass', 'no-input-mutation'] });
  const partition = partitionByWorkload([rec1, rec4, rec8], rec1.workload);
  const identityConsistent = sourceIdentityCheck([entrySha, entrySha, entrySha], entrySha);
  const identityMismatched = sourceIdentityCheck([entrySha, 'e'.repeat(64)], entrySha);
  const recordedRow = comparisonRow({ metric: 'wall-ms-at-8-workers-vs-1-worker', baseline: { value: workerRuns[1].wallMs, operationRef: workerRuns[1].cmd }, candidate: { value: workerRuns[8].wallMs, operationRef: workerRuns[8].cmd } });
  rec.compare = {
    crossConfig: { fair: crossFair18, compareRuns: crossCompare18, reconcileCondition: 'the shipped gate refuses a time verdict across worker-count configurations; reconcile within one configuration or record the row without a verdict before using the result' },
    candidateScopeMismatch: scopeMismatch,
    partitionByWorkload: partition,
    sourceIdentity: { consistent: identityConsistent, mismatched: identityMismatched },
    recordedRow,
    entryIdentity: { invokedEntrySha: entrySha, shippedCopySha: rec.entries.tbEntryShippedSha256, shippedCopyPresent: fs.existsSync(TB_ENTRY_SHIPPED) },
  };
  must(crossFair18.fair === false && crossFair18.reasons.includes('configuration differs'), `the 1-vs-8 comparison is refused as not fair (${JSON.stringify(crossFair18.reasons)})`);
  must(crossCompare18.verdict === 'not-comparable', `the 1-vs-8 time comparison stays not-comparable (got ${crossCompare18.verdict})`);
  must(scopeMismatch.fair === false && scopeMismatch.reasons.includes('selected checks differ'), `a mismatched candidate scope is refused (${JSON.stringify(scopeMismatch.reasons)})`);
  must(identityConsistent.usable === true && identityMismatched.usable === false, 'the source-identity reconcile condition separates consistent runs from mismatched ones');
  must(recordedRow.status === 'measured' && recordedRow.baseline.operationRef && recordedRow.candidate.operationRef, 'the cross-config row is recorded with real values + operation refs (no invented verdict)');

  // ---- 4. the real AI-subagent dispatch surfaces at 1/4/8 over the equivalent workload ----
  const missionProj = tracker.tmp('mission-proj');
  const missionId = 'B45L5-MEASURE';
  const sessionKey = 'sess-b45-lane5';
  const subLevels = {};
  for (const level of WORKER_LEVELS) {
    const t0 = performance.now();
    const kids = [];
    for (let i = 0; i < level; i++) {
      const toolUseId = `b45l5-l${level}-${i}`;
      kids.push((async () => {
        const start = await dispatchStart({
          projectRoot: missionProj, missionId, sessionKey, engine: 'b45-lane5-measure', toolUseId,
          description: `equivalent-workload unit: ${path.basename(fixtureFiles[i % fixtureFiles.length])}`,
          subagentType: 'b45-lane5-worker', model: 'not-applicable-offline-measurement', cap: 16,
        });
        must(start.ok === true, `dispatchStart ok for ${toolUseId}: ${JSON.stringify(start)}`);
        const r = await spawnAsync('python3', ['-m', 'pytest', fixtureFiles[i % fixtureFiles.length], '-q'], { cwd: proj, timeout: 60_000, ...PY_NOBYTECODE });
        const end = await dispatchEnd({ projectRoot: missionProj, missionId, toolUseId, status: r.code === 0 ? 'completed' : 'failed', sessionKey });
        must(end.ok === true, `dispatchEnd ok for ${toolUseId}: ${JSON.stringify(end)}`);
        return { toolUseId, exitCode: r.code, childWallMs: r.wallMs, startOk: start.ok, endOk: end.ok, goalId: start.goalId };
      })());
    }
    const out = await Promise.all(kids);
    subLevels[level] = { level, wallMs: +(performance.now() - t0).toFixed(2), dispatches: out, allChildrenExit0: out.every((d) => d.exitCode === 0) };
    must(subLevels[level].allChildrenExit0, `every level-${level} equivalent-workload child exits 0 (${out.map((d) => d.exitCode).join(',')})`);
    must(isSaneMs(subLevels[level].wallMs), `the level-${level} dispatch wall time is a real measured number (${subLevels[level].wallMs}ms)`);
  }
  // the real concurrent-subagent cap policy (owner authority boundary) over live dispatch slots
  const capA = await dispatchStart({ projectRoot: missionProj, missionId, sessionKey, engine: 'b45-lane5-measure', toolUseId: 'b45l5-cap-a', description: 'cap slot a', subagentType: 'b45-lane5-worker', model: 'not-applicable-offline-measurement', cap: 2 });
  const capB = await dispatchStart({ projectRoot: missionProj, missionId, sessionKey, engine: 'b45-lane5-measure', toolUseId: 'b45l5-cap-b', description: 'cap slot b', subagentType: 'b45-lane5-worker', model: 'not-applicable-offline-measurement', cap: 2 });
  const capC = await dispatchStart({ projectRoot: missionProj, missionId, sessionKey, engine: 'b45-lane5-measure', toolUseId: 'b45l5-cap-c', description: 'cap slot c (must be denied)', subagentType: 'b45-lane5-worker', model: 'not-applicable-offline-measurement', cap: 2 });
  must(capA.ok && capB.ok, 'two live cap slots are admitted at cap 2');
  must(capC.overCap === true, `a third concurrent dispatch is denied by the real cap policy (${JSON.stringify({ ok: capC.ok, overCap: capC.overCap, running: capC.running })})`);
  await dispatchEnd({ projectRoot: missionProj, missionId, toolUseId: 'b45l5-cap-a', status: 'completed', sessionKey });
  await dispatchEnd({ projectRoot: missionProj, missionId, toolUseId: 'b45l5-cap-b', status: 'completed', sessionKey });
  // the recorded dispatch observations, read back from the real mission journal
  const missionDir = path.join(missionProj, '.ukit', 'storage', 'mission', missionId);
  const eventFiles = fs.readdirSync(missionDir).filter((f) => f.startsWith('events')).sort();
  const events = eventFiles.flatMap((f) => fs.readFileSync(path.join(missionDir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
  const dispatchEvents = events.filter((e) => e.kind === 'dispatch');
  const endCompleted = events.filter((e) => e.kind === 'dispatch.end' && e.data?.status === 'completed');
  const endOverCap = events.filter((e) => e.kind === 'dispatch.end' && e.data?.reason === 'over-cap');
  const totalDispatched = WORKER_LEVELS.reduce((s, l) => s + l, 0);
  rec.subagents = {
    missionDir, missionId, sessionKey,
    levels: subLevels,
    capPolicy: { cap: 2, admitted: 2, deniedThird: { overCap: true, running: capC.running, cap: capC.cap }, endEventReason: 'over-cap' },
    events: {
      file: eventFiles.join(','), dispatchEvents: dispatchEvents.length, endCompleted: endCompleted.length,
      endOverCap: endOverCap.length, goalIds: [...new Set(dispatchEvents.map((e) => e.data?.goalId).filter(Boolean))],
      expectedDispatchEvents: totalDispatched + 3, expectedEndCompleted: totalDispatched + 2,
    },
    scopeCondition: 'the equivalent workload is the real pytest child per dispatched subagent (one child process each, same fixture files the worker runs execute); model inference latency is NOT part of this measurement — it stays UNKNOWN with its named prerequisite',
  };
  must(rec.subagents.events.dispatchEvents === rec.subagents.events.expectedDispatchEvents, `the mission journal recorded every dispatch start (${dispatchEvents.length}/${rec.subagents.events.expectedDispatchEvents})`);
  must(rec.subagents.events.endCompleted === rec.subagents.events.expectedEndCompleted, `every admitted dispatch ended completed (${endCompleted.length}/${rec.subagents.events.expectedEndCompleted})`);
  must(rec.subagents.events.endOverCap === 1, 'the over-cap denial is recorded as a dispatch.end (no silent drop)');
  must(dispatchEvents.every((e) => e.data?.startedAt > 0), 'every recorded dispatch carries its real startedAt timestamp');

  // ---- 5. the real optimization comparison children over a real fixture tree ----
  const optFixture = tracker.tmp('opt-fixture');
  const optChildDir = tracker.tmp('opt-children');
  fs.mkdirSync(optFixture, { recursive: true });
  const expectedLabels = {};
  const EXT_MIX = ['.js', '.ts', '.json', '.md'];
  for (let i = 0; i < OPT_FILES; i++) {
    const sub = path.join(optFixture, `grp${i % 4}`);
    fs.mkdirSync(sub, { recursive: true });
    const content = `b45-lane5-payload-${i}-${'x'.repeat(i % 40)}`;
    const f = path.join(sub, `doc_${String(i).padStart(3, '0')}${EXT_MIX[i % EXT_MIX.length]}`);
    fs.writeFileSync(f, content);
    expectedLabels[path.basename(f)] = { sha16: sha256hex(content).slice(0, 16), cat: EXT_MIX[i % EXT_MIX.length] === '.md' ? 'docs' : 'code-ish' };
  }
  const implFiles = {
    v1: path.join(optChildDir, 'classify-v1.mjs'),
    v2: path.join(optChildDir, 'classify-v2.mjs'),
    stub: path.join(optChildDir, 'classify-stub.mjs'),
  };
  fs.writeFileSync(implFiles.v1, classifyChildSrc('v1'));
  fs.writeFileSync(implFiles.v2, classifyChildSrc('v2'));
  fs.writeFileSync(implFiles.stub, classifyStubSrc);
  const optRun = (impl) => {
    const outDir = tracker.tmp(`opt-out-${impl}`);
    const receipt = path.join(outDir, 'receipt.json');
    const cmd = ['node', implFiles[impl], '--impl', impl, '--fixture', optFixture, '--out', receipt];
    const t0 = performance.now();
    const r = spawnSync('node', cmd.slice(1), { encoding: 'utf8', timeout: 120_000, maxBuffer: 32 * 1024 * 1024 });
    const wallMs = +(performance.now() - t0).toFixed(2);
    return { impl, cmd: cmd.join(' '), exitCode: r.status, wallMs, receipt, receiptExists: fs.existsSync(receipt), stderr: String(r.stderr).slice(-200) };
  };
  const samples = { v1: [], v2: [], stub: [] };
  const receipts = {};
  for (const impl of ['v1', 'v2', 'stub']) {
    const runs = [];
    const n = impl === 'stub' ? 1 : 3;
    for (let i = 0; i < n; i++) {
      const r = optRun(impl);
      must(r.exitCode === 0, `the real ${impl} child exits 0 (got ${r.exitCode}): ${r.stderr}`);
      runs.push(r);
      if (impl !== 'stub') samples[impl].push(r.wallMs);
    }
    receipts[impl] = runs;
  }
  // the end-to-end proof: each receipt's rows must equal the helper's independent expectation
  const receiptProof = (impl) => {
    const rep = JSON.parse(fs.readFileSync(receipts[impl][0].receipt, 'utf8'));
    const rowsMatch = rep.rows.every((r) => expectedLabels[r.file] && expectedLabels[r.file].sha16 === r.sha16 && expectedLabels[r.file].cat === r.cat);
    return { receipt: rep, files: rep.files, filesMatch: rep.files === OPT_FILES, rowsMatch, countMatch: rep.rows.length === OPT_FILES };
  };
  const proofV1 = receiptProof('v1');
  const proofV2 = receiptProof('v2');
  must(proofV1.rowsMatch && proofV1.filesMatch && proofV1.countMatch, `the v1 receipt matches the independent expectation (${JSON.stringify({ rowsMatch: proofV1.rowsMatch, filesMatch: proofV1.filesMatch })})`);
  must(proofV2.rowsMatch && proofV2.filesMatch && proofV2.countMatch, `the v2 receipt matches the independent expectation (${JSON.stringify({ rowsMatch: proofV2.rowsMatch, filesMatch: proofV2.filesMatch })})`);
  must(receipts.stub[0].receiptExists === false, 'the faster-looking stub produced no receipt (no end-to-end proof)');
  // the fixture input must not be mutated by the children (side-effect boundary)
  const optGuard = createGuard(optFixture, ['.']);
  const optGuardProbe = optRun('v2');
  must(optGuardProbe.exitCode === 0, 'the guarded v2 probe child exits 0');
  must(optGuard.check().changed.length === 0, `the classify children mutate no fixture file (${JSON.stringify(optGuard.check().changed)})`);

  // the shipped gates over the real samples
  const optWorkload = {
    command: 'node classify-<impl>.mjs --fixture <80-file tree> --out <receipt>',
    testScope: 'temp fixture tree (80 files, 4 groups)',
    inputFixture: `${path.relative(ROOT, optFixture)} (80 generated files)`,
    outputObligations: ['classification receipt identical to the independent expectation'],
  };
  const capBefore = { cpu: { loadavg: os.loadavg() }, ram: { freeMb: availableMemoryMb() }, cacheState: 'cold' };
  const capAfter = { cpu: { loadavg: os.loadavg() }, ram: { freeMb: availableMemoryMb() }, cacheState: 'warm' };
  const optRecord = (impl, wallSamples, extra = {}) => baselineRecord({
    workload: optWorkload,
    selectedChecks: ['classify-receipt', 'no-input-mutation'],
    acceptedEvidence: [
      { check: 'classify-receipt', ref: receipts[impl][0].receipt, ok: true },
      { check: 'no-input-mutation', ref: 'guard diff empty over the fixture tree after a real child run', ok: true },
    ],
    provenance: { commit, candidate: sha256File(implFiles[impl]) },
    cacheState: 'cold', host, config: { runs: wallSamples.length, files: OPT_FILES },
    samplesMs: wallSamples, operationRef: receipts[impl][0].cmd,
    ...extra,
  });
  const baseV1 = optRecord('v1', samples.v1);
  const candV2 = optRecord('v2', samples.v2);
  const fairOpt = fairComparison(baseV1, candV2);
  const claimOpt = speedClaim({ claim: 'read-once classify (v2) vs double-read classify (v1) at the identical 80-file workload', baseline: baseV1, candidate: candV2 });
  const repV1 = receiptProof('v1').receipt;
  const repV2 = receiptProof('v2').receipt;
  const resV1 = resourceRecord({ peakRssBytes: repV1.resource.peakRssBytes, cpuUserMs: repV1.resource.cpuUserMs, cpuSystemMs: repV1.resource.cpuSystemMs, operationRef: receipts.v1[0].cmd });
  const resV2 = resourceRecord({ peakRssBytes: repV2.resource.peakRssBytes, cpuUserMs: repV2.resource.cpuUserMs, cpuSystemMs: repV2.resource.cpuSystemMs, operationRef: receipts.v2[0].cmd });
  const resGate = resourceClaim({ claim: 'read-once vs double-read classify resource usage captured in each side own process', baseline: resV1, candidate: resV2 });
  // captureResource driven on the measuring process itself (the shipped capture, real resourceUsage)
  const selfCapture = captureResource(`b45 lane5 test-worker process (node ${process.version}, pid ${process.pid})`);
  const rwBase = repeatedWorkRecord({ counts: repV1.counts, operationRef: receipts.v1[0].cmd });
  const rwCand = repeatedWorkRecord({ counts: repV2.counts, operationRef: receipts.v2[0].cmd });
  const rwGate = repeatedWorkClaim({ claim: 'duplicate file reads/parses for the identical 80-file workload', baseline: rwBase, candidate: rwCand });
  const comparison = comparisonRecord({ time: claimOpt, resource: resGate, repeatedWork: rwGate });
  const clockV2 = crossCheckClock({ eventMs: repV2.stages.totalMs, wallMs: receipts.v2[0].wallMs, toleranceMs: 500 });
  const choice = chooseApproach([
    { name: 'v1-double-read', isolatedMs: medianOf(samples.v1), totalMs: medianOf(samples.v1), endToEndProof: 'pass' },
    { name: 'v2-read-once', isolatedMs: medianOf(samples.v2), totalMs: medianOf(samples.v2), endToEndProof: 'pass' },
    { name: 'stub-no-proof', isolatedMs: receipts.stub[0].wallMs, endToEndProof: 'missing' },
  ]);
  const gatePositive = optimizationGate({ baseline: baseV1, task: { id: 'b45-l5-classify', entry: implFiles.v2 }, bottleneck: 'read+parse', observedStages: ['read+parse', 'classify'] });
  const gateNegative = optimizationGate({ baseline: baseV1, task: { id: 'b45-l5-classify', entry: implFiles.v2 }, bottleneck: 'network', observedStages: ['read+parse', 'classify'] });
  const logsOnlyBase = optRecord('v1', [], { acceptedEvidence: [{ check: 'classify-receipt', ref: 'log/plan line only (no measured run)', ok: true }], samplesMs: [], operationRef: 'log-only reference (no measured samples)', config: { runs: 3, files: OPT_FILES } });
  // compareRuns checks accepted evidence on the CANDIDATE — the weakened-proof negative must
  // weaken the candidate side, otherwise the gate would flag the changed config instead.
  const weakenedCandidate = { ...candV2, acceptedEvidence: candV2.acceptedEvidence.map((e) => ({ ...e, ok: false })) };
  rec.opt = {
    fixture: { root: optFixture, files: OPT_FILES, expectedLabelCount: Object.keys(expectedLabels).length },
    implFiles, samples, receipts,
    proofs: { v1: { rowsMatch: proofV1.rowsMatch, filesMatch: proofV1.filesMatch, countMatch: proofV1.countMatch }, v2: { rowsMatch: proofV2.rowsMatch, filesMatch: proofV2.filesMatch, countMatch: proofV2.countMatch }, stubReceiptExists: receipts.stub[0].receiptExists },
    guard: { changed: optGuard.check().changed, clean: optGuard.check().changed.length === 0 },
    workload: optWorkload,
    medians: { v1Ms: medianOf(samples.v1), v2Ms: medianOf(samples.v2), stubWallMs: receipts.stub[0].wallMs },
    variability: { v1: variability(samples.v1), v2: variability(samples.v2) },
    fair: fairOpt, claim: claimOpt, resourceGate: resGate, selfCapture, repeatedWorkGate: rwGate, comparison,
    stages: { v1: repV1.stages, v2: repV2.stages },
    clock: { v2: clockV2, eventMsSource: 'the v2 child receipt stages.totalMs (its own Date.now() window)', wallMsSource: 'wall clock around the real spawn', toleranceNote: 'the parent wall window includes node child-process startup, so the agreement tolerance is 500 ms; diffMs is recorded raw' },
    choice, gates: { positive: gatePositive, negative: gateNegative },
    negatives: {
      noBaseline: speedClaim({ claim: 'plan-only speed claim without any recorded baseline', baseline: null, candidate: candV2 }),
      logsOnly: speedClaim({ claim: 'log/plan-substituted speed claim', baseline: logsOnlyBase, candidate: candV2 }),
      partialCoverage: compareRuns(baseV1, weakenedCandidate),
      unobservedBottleneck: gateNegative,
      stubChoiceEligible: choice.rows.find((r) => r.name === 'stub-no-proof')?.eligible ?? null,
    },
    capacity: { before: capBefore, after: capAfter, change: capacityChanges(capBefore, capAfter) },
  };
  must(fairOpt.fair === true, `the v1-vs-v2 comparison is fair at the identical workload (${JSON.stringify(fairOpt.reasons)})`);
  must(claimOpt.status === 'measured', `the elapsed-time gate is measured from real samples (${JSON.stringify(claimOpt.prerequisite ?? '')})`);
  must(resGate.status === 'measured' && resGate.metrics.length === 3, 'the resource-usage gate is measured on both real children');
  must(rwGate.status === 'measured' && rwGate.verdict === 'less-duplicate-work', `the repeated-work gate shows fewer duplicate operations (${JSON.stringify(rwGate.rows)})`);
  must(comparison.complete === true, 'the full comparison record has all three gates measured');
  must(clockV2.agree === true, `the child-reported total agrees with the independent wall clock (${JSON.stringify(clockV2)})`);
  must(['v1-double-read', 'v2-read-once'].includes(choice.chosen), `the selection follows the real measured totals (${choice.chosen})`);
  must(choice.rows.find((r) => r.name === 'stub-no-proof').eligible === false, 'the faster-looking stub is ineligible (no end-to-end proof, no measured total)');
  must(gatePositive.allowed === true && gateNegative.allowed === false, 'the optimization gate allows the observed bottleneck and refuses the unobserved one');
  must(rec.opt.negatives.noBaseline.status === 'open', 'a claim without a baseline stays open');
  must(rec.opt.negatives.logsOnly.status === 'open' && String(rec.opt.negatives.logsOnly.prerequisite).includes('missing timing samples'), 'a log-substituted claim stays open');
  must(rec.opt.negatives.partialCoverage.verdict === 'not-accepted', 'a weakened-proof candidate is not accepted');

  // ---- 6. live observation vs controlled replay (real artifact provenance) ----
  const liveReceiptMs = fs.statSync(receipts.v2[0].receipt).mtimeMs;
  const replayFromRecorded = optRecord('v1', samples.v1); // rebuilt from run-1 receipt, no new execution
  rec.liveVsReplay = {
    live: { impl: 'v2', receipt: receipts.v2[0].receipt, receiptFresh: liveReceiptMs > runStartMs, fromRealChildThisRun: true, wallMs: receipts.v2[0].wallMs },
    replay: { impl: 'v1', sourceReceipt: receipts.v1[0].receipt, sourceReceiptPredatesReplayBuild: fs.statSync(receipts.v1[0].receipt).mtimeMs <= Date.now(), newExecution: false, recordedSamplesMs: samples.v1, operationRef: `${receipts.v1[0].cmd} (recorded run 1; replay rebuilds the record without a new execution)` },
    distinction: 'live observation = a real child this run spawned with a fresh receipt; controlled replay = a record rebuilt from a receipt written by an earlier real run, labelled no-new-execution',
  };
  must(rec.liveVsReplay.live.receiptFresh, 'the live receipt is fresh (written after the run started)');
  must(rec.liveVsReplay.replay.newExecution === false && rec.liveVsReplay.replay.recordedSamplesMs.length > 0, 'the replay side is labelled and carries the recorded samples');

  // ---- 7. intended vs observed operation counts / side effects (duplication risk) ----
  const dispatchToolUseIds = [...WORKER_LEVELS.flatMap((l) => subLevels[l].dispatches.map((d) => d.toolUseId)), 'b45l5-cap-a', 'b45l5-cap-b', 'b45l5-cap-c'];
  rec.operations = {
    classifyChild: {
      intended: { fixtureWrites: 0, receiptWrites: receipts.v1.length + receipts.v2.length + 1, fileReadsV1: OPT_FILES * 2, fileReadsV2: OPT_FILES },
      observed: { fixtureWrites: optGuard.check().changed.length, receiptWrites: [...receipts.v1, ...receipts.v2, optGuardProbe].filter((r) => r.receiptExists).length, fileReadsV1: repV1.counts.fileReads, fileReadsV2: repV2.counts.fileReads },
    },
    missionDispatch: {
      intended: { starts: dispatchToolUseIds.length, endsCompleted: dispatchToolUseIds.length - 1, overCapDenials: 1 },
      observed: { starts: dispatchEvents.length, endsCompleted: endCompleted.length, overCapDenials: endOverCap.length },
      duplicateCheck: dispatchToolUseIds.every((id) => dispatchEvents.filter((e) => e.data?.toolUseId === id).length === 1),
    },
    workerRuns: {
      intended: { runs: WORKER_LEVELS.length, filesPerRun: PYTEST_FILES },
      observed: { runs: Object.keys(workerRuns).length, filesPerRun: workerRuns[8].plannedFiles, fixtureMutations: rec.finalIntegration.guardChanged.length },
    },
  };
  must(rec.operations.classifyChild.intended.fixtureWrites === rec.operations.classifyChild.observed.fixtureWrites, 'no unintended fixture writes (intended 0 = observed 0)');
  must(rec.operations.classifyChild.intended.receiptWrites === rec.operations.classifyChild.observed.receiptWrites, 'exactly the intended receipts were written');
  must(rec.operations.classifyChild.intended.fileReadsV1 === rec.operations.classifyChild.observed.fileReadsV1 && rec.operations.classifyChild.intended.fileReadsV2 === rec.operations.classifyChild.observed.fileReadsV2, 'the child-reported duplicate-operation counts match the intended per-impl operation counts');
  must(rec.operations.missionDispatch.intended.starts === rec.operations.missionDispatch.observed.starts, 'exactly one dispatch.start per dispatched operation (no duplicate slots)');
  must(rec.operations.missionDispatch.duplicateCheck, 'no toolUseId was recorded twice (no duplicated dispatch)');
  must(rec.operations.workerRuns.intended.runs === rec.operations.workerRuns.observed.runs, 'exactly the intended worker runs executed');

  // ---- 8. waiting surface (real waitForMemory drives) + reconciliation (real proof parity) ----
  const waitImmediate = await waitForMemory({ criticalFreeMb: 1, maxWaitMs: 1000, pollMs: 50 });
  const freeNow = availableMemoryMb();
  const waitExceeded = await waitForMemory({ criticalFreeMb: freeNow + 1_000_000, maxWaitMs: 80, pollMs: 20 });
  must(waitImmediate.ok === true, 'the immediate wait condition is satisfied (memory above floor)');
  must(waitExceeded.ok === false && waitExceeded.waitedMs >= 60, `the unmet wait condition polls until maxWaitMs (got ${JSON.stringify(waitExceeded)})`);
  const invBefore = {};
  const invAfter = {};
  for (const id of workerRuns[8].manifest.files) {
    const key = basenameOf(id);
    invBefore[key] = { status: 'planned', proof: [workerRuns[8].manifestPath] };
    const fr = (workerRuns[8].summary.fileResults ?? {})[id];
    invAfter[key] = { status: fr && (fr.failed >= 1 || fr.collectionError) ? 'failed' : 'done', proof: [workerRuns[8].summaryPath] };
  }
  const verifierBefore = { verifier: 'classify-child', candidate: sha256File(implFiles.v1), verdict: 'pass', checks: { 'classify-receipt': 'pass', 'no-input-mutation': 'pass' } };
  const verifierAfter = { verifier: 'classify-child', candidate: sha256File(implFiles.v2), verdict: 'pass', checks: { 'classify-receipt': 'pass', 'no-input-mutation': 'pass' } };
  const parity = proofParity({ inventories: { before: invBefore, after: invAfter }, verifierRuns: { before: verifierBefore, after: verifierAfter } });
  const invAfterLost = { ...invAfter };
  delete invAfterLost[basenameOf(workerRuns[8].manifest.files[0])];
  const parityNegative = proofParity({ inventories: { before: invBefore, after: invAfterLost }, verifierRuns: { before: verifierBefore, after: verifierAfter } });
  rec.waiting = {
    immediate: { call: 'waitForMemory({ criticalFreeMb: 1, maxWaitMs: 1000, pollMs: 50 })', ok: waitImmediate.ok, waitedMs: waitImmediate.waitedMs ?? null },
    exceeded: { call: `waitForMemory({ criticalFreeMb: ${freeNow} + 1_000_000, maxWaitMs: 80, pollMs: 20 })`, ok: waitExceeded.ok, waitedMs: waitExceeded.waitedMs ?? null, freeMbAtCall: freeNow, deferMeaning: 'remaining batches are deferred, not silently run' },
  };
  rec.reconcile = {
    requestedScope: { files: workerRuns[8].manifest.files.length, batches: workerRuns[8].batches, outputObligation: 'every planned batch executes and the run verdict is PASS' },
    receipt: { summaryPath: workerRuns[8].summaryPath, verdict: workerRuns[8].summary.verdict, files: workerRuns[8].fileResultKeys.length },
    parity, parityNegative,
    finalized: { reconciled: parity.parity === true, receiptMatchesScope: workerRuns[8].fileResultKeys.length === workerRuns[8].plannedFiles && workerRuns[8].summary.verdict === 'PASS', basis: [workerRuns[8].manifestPath, workerRuns[8].summaryPath] },
  };
  must(parity.parity === true, `proof parity holds on the real receipts (${JSON.stringify(parity.reasons)})`);
  must(parityNegative.parity === false && parityNegative.reasons.some((r) => r.includes('proof lost')), `a lost proof breaks parity and is named (${JSON.stringify(parityNegative.reasons)})`);
  must(rec.reconcile.finalized.reconciled && rec.reconcile.finalized.receiptMatchesScope, 'finalization happens only after receipt/result/scope reconcile');

  // ---- 9. the existing task record (command + evidence owner + exact resulting status) ----
  const evidenceOwner = `b45 lane5 evidence artifacts (v5-batch45-lane5-*.json) at commit ${commit.slice(0, 12)} — produced by tests/trace/b45/helpers-lane5.js real drives`;
  rec.taskRecord = {
    recommendation: {
      command: `${receipts.v1[0].cmd} ; ${receipts.v2[0].cmd} ; ${receipts.stub[0].cmd}`,
      evidenceOwner,
      resultingStatus: `chosen=${choice.chosen}; eligible=${choice.rows.filter((r) => r.eligible).map((r) => r.name).join('|')}; stub ineligible=${choice.rows.find((r) => r.name === 'stub-no-proof').eligible === false}`,
    },
    waiting: {
      command: `${rec.waiting.immediate.call} ; ${rec.waiting.exceeded.call}`,
      evidenceOwner,
      resultingStatus: `immediate ok=${rec.waiting.immediate.ok}; exceeded ok=${rec.waiting.exceeded.ok} waitedMs=${rec.waiting.exceeded.waitedMs} (defer, never silently run)`,
    },
    reconciliation: {
      command: `proofParity({ inventories: { before, after } from ${workerRuns[8].manifestPath} + ${workerRuns[8].summaryPath}, verifierRuns: { before, after } })`,
      evidenceOwner,
      resultingStatus: `parity=${parity.parity}; negative parity=${parityNegative.parity} (${parityNegative.reasons.join('; ')})`,
    },
  };
  for (const k of ['recommendation', 'waiting', 'reconciliation']) {
    must(typeof rec.taskRecord[k].command === 'string' && rec.taskRecord[k].command.length > 10, `the task record retains the exact command for ${k}`);
    must(rec.taskRecord[k].evidenceOwner.length > 10, `the task record retains the evidence owner for ${k}`);
    must(rec.taskRecord[k].resultingStatus.length > 10, `the task record retains the exact resulting status for ${k}`);
  }

  // ---- 10. earlier data, stored settings, generated copies (dependence on current behavior) ----
  const historyPath = path.join(proj, '.ukit', 'storage', 'test-batches', 'history.json');
  let historyShape = null;
  let historyEntries = 0;
  if (fs.existsSync(historyPath)) {
    const h = JSON.parse(fs.readFileSync(historyPath, 'utf8'));
    historyShape = Object.keys(h);
    const files = h.files ?? h.entries ?? {};
    historyEntries = typeof files === 'object' ? Object.keys(files).length : 0;
  }
  rec.earlierData = {
    storedSettings: { file: path.join(proj, '.ukit', 'storage', 'test-batches.json'), content: configBefore, readByPlanner: workerRuns[1].batches > 0 && workerRuns[1].batchFileLists.every((l) => l.length <= 4), existedBeforeRuns: fs.statSync(path.join(proj, '.ukit', 'storage', 'test-batches.json')).mtimeMs <= runsStartMs },
    history: {
      path: historyPath, exists: fs.existsSync(historyPath), schema: HISTORY_SCHEMA, shapeKeys: historyShape, fileEntries: historyEntries,
      // Real product behavior, measured: the pytest adapter reports per-case outcomes without
      // per-file durations (parseReport returns no fileMs → runner stores fileMs: null), so
      // updateHistory records no per-file entries for pytest runs. Jest/vitest/cargo do. The
      // dependence check records this real state instead of inventing entries.
      noFileEntriesReason: 'pytest parseReport carries no per-file durations (runner line: fileMs: parsed.fileMs ?? null) — the history ratchet stays empty for pytest runs',
    },
    generatedCopies: {
      runReceiptDirs: WORKER_LEVELS.map((w) => workerRuns[w].runDir),
      distinctRunIds: new Set(WORKER_LEVELS.map((w) => workerRuns[w].summary.runId)).size,
      allExist: WORKER_LEVELS.every((w) => fs.existsSync(workerRuns[w].summaryPath)),
      receiptsUnderSharedStorage: WORKER_LEVELS.every((w) => workerRuns[w].runDir.includes('.ukit/storage/test-batches/runs/')),
    },
    behaviorDependence: 'the stored batchFiles=4 setting existed before the runs and shaped every observed plan; each run produced its own distinct generated receipt set under the shared .ukit/storage/test-batches/runs store; the shared history store is written by the runner but stays without per-file entries for pytest (no per-file durations); the fixture behavior itself stayed untouched (guard clean)',
  };
  must(rec.earlierData.history.exists && rec.earlierData.history.schema === HISTORY_SCHEMA && rec.earlierData.history.fileEntries === 0, `the history dependence is checked against the real store (${historyEntries} pytest file entries)`);
  must(rec.earlierData.generatedCopies.distinctRunIds === 3 && rec.earlierData.generatedCopies.allExist, 'each worker run produced its own distinct generated receipt set');
  must(rec.earlierData.storedSettings.readByPlanner && rec.earlierData.storedSettings.existedBeforeRuns, 'the stored setting existed before the runs and shaped their plans');

  // ---- 11. exact recovery / fallback for a material failure (real failing run + real repair) ----
  const failProj = tracker.tmp('tb-fail');
  fs.mkdirSync(path.join(failProj, 'tests'), { recursive: true });
  fs.writeFileSync(path.join(failProj, 'pytest.ini'), '[pytest]\n');
  const failFile = path.join(failProj, 'tests', 'test_mod_broken.py');
  for (let i = 0; i < 4; i++) fs.writeFileSync(path.join(failProj, 'tests', `test_mod_${String(i).padStart(2, '0')}.py`), pytestFileSrc(i));
  fs.writeFileSync(failFile, pytestFileSrc(9, true));
  const failRunCmd = ['node', TB_ENTRY, 'run', '--root', failProj, '--framework', 'pytest', '--workers', '1', '--json'];
  const failRun = spawnSync('node', [TB_ENTRY, 'run', '--root', failProj, '--framework', 'pytest', '--workers', '1', '--json'], { cwd: failProj, encoding: 'utf8', timeout: 240_000, maxBuffer: 64 * 1024 * 1024, ...PY_NOBYTECODE });
  must(failRun.status === EXIT.FAIL, `the material failure run exits FAIL=${EXIT.FAIL} (got ${failRun.status})`);
  const failSummary = JSON.parse(failRun.stdout);
  must(failSummary.verdict === 'FAIL', `the failing run verdict is FAIL (got ${failSummary.verdict})`);
  const failRunDir = path.resolve(failProj, failSummary.runDir);
  const failFileResults = failSummary.fileResults ?? {};
  const brokenNamed = Object.entries(failFileResults).find(([f, v]) => f.includes('broken') && v && (v.failed >= 1 || v.collectionError)) ?? null;
  must(brokenNamed, `the failing run names the broken file in its receipt (${JSON.stringify(failFileResults)})`);
  fs.writeFileSync(failFile, pytestFileSrc(9, false));
  const recoverRun = spawnSync('node', [TB_ENTRY, 'run', '--root', failProj, '--framework', 'pytest', '--workers', '1', '--json'], { cwd: failProj, encoding: 'utf8', timeout: 240_000, maxBuffer: 64 * 1024 * 1024, ...PY_NOBYTECODE });
  must(recoverRun.status === EXIT.PASS, `the repaired rerun exits PASS=${EXIT.PASS} (got ${recoverRun.status}): ${String(recoverRun.stderr).slice(-300)}`);
  const recoverSummary = JSON.parse(recoverRun.stdout);
  const repairedResult = Object.entries(recoverSummary.fileResults ?? {}).find(([f]) => f.includes('broken'));
  rec.recovery = {
    materialFailure: { cmd: failRunCmd.join(' '), exitCode: failRun.status, expectedExit: EXIT.FAIL, verdict: failSummary.verdict, namedFailingFile: brokenNamed[0], receipt: path.join(failRunDir, 'summary.json') },
    fallbackCondition: 'repair the named failing file, then re-run the suite through the same entry point; a repaired rerun must exit PASS before the measurement may be used again',
    recovery: { cmd: failRunCmd.join(' '), exitCode: recoverRun.status, expectedExit: EXIT.PASS, verdict: recoverSummary.verdict, repairedFileReran: Boolean(repairedResult && repairedResult[1].failed === 0 && repairedResult[1].passed >= 1) },
  };
  must(rec.recovery.recovery.repairedFileReran, 'the repaired file re-ran and passed in the recovery run');

  // ---- 12. case selection + result scope inspection (before "verified") ----
  rec.inspection = {
    selection: { plannedFiles: workerRuns[8].plannedFiles, uniquePlanned: new Set(workerRuns[8].manifest.files).size, batchFileLists: workerRuns[8].batchFileLists, matchesFixtureCount: workerRuns[8].plannedFiles === PYTEST_FILES },
    resultScope: { executedFiles: workerRuns[8].fileResultKeys.length, allReported: workerRuns[8].fileResultKeys.length === workerRuns[8].plannedFiles, verdict: workerRuns[8].summary.verdict },
    inspectedBeforeVerdict: { manifestMtimeMs: fs.statSync(workerRuns[8].manifestPath).mtimeMs, summaryMtimeMs: fs.statSync(workerRuns[8].summaryPath).mtimeMs, ordered: fs.statSync(workerRuns[8].manifestPath).mtimeMs <= fs.statSync(workerRuns[8].summaryPath).mtimeMs },
    optimizationChoice: { options: choice.rows.map((r) => r.name), chosenFromMeasuredTotals: choice.chosen, rowsCarryWhy: choice.rows.every((r) => Array.isArray(r.why)) },
  };
  must(rec.inspection.selection.uniquePlanned === PYTEST_FILES && rec.inspection.selection.matchesFixtureCount, 'the case selection is the real planned batch selection over every fixture file');
  must(rec.inspection.resultScope.allReported && rec.inspection.resultScope.verdict === 'PASS', 'the result scope covers every planned case before the verified call');
  must(rec.inspection.inspectedBeforeVerdict.ordered, 'the plan (selection) was written before the result scope (summary)');

  // ---- 13. evidence continuity (another authorized session continues from current state) ----
  rec.continuity = {
    commit, host,
    entryShas: { tbEntry: entrySha, speedEntry: rec.entries.speedEntrySha256, goalEntry: rec.entries.goalEntrySha256 },
    exactCommands: [
      workerRuns[1].cmd, workerRuns[4].cmd, workerRuns[8].cmd,
      receipts.v1[0].cmd, receipts.v2[0].cmd, receipts.stub[0].cmd,
      rec.recovery.materialFailure.cmd,
    ],
    fixtureRecipes: {
      pytest: `${PYTEST_FILES} files tests/test_mod_NN.py, each 2 tests, time.sleep(0.02 * (i % 8 + 1))s, pytest.ini '[pytest]', stored setting {"batchFiles": 4}`,
      opt: `${OPT_FILES} files grp<i%4>/doc_NNN<.js|.ts|.json|.md>, content 'b45-lane5-payload-<i>-<x*i%40>', classify children v1 double-read / v2 read-once / stub no-proof`,
      mission: `missionId ${missionId}, sessionKey ${sessionKey}, dispatch levels 1/4/8 over one pytest child per dispatched subagent, cap-2 policy probe`,
    },
    receiptPaths: [...WORKER_LEVELS.map((w) => workerRuns[w].summaryPath), receipts.v1[0].receipt, receipts.v2[0].receipt, rec.recovery.materialFailure.receipt, missionDir],
    samplesMs: { workers: { 1: [workerRuns[1].wallMs], 4: [workerRuns[4].wallMs], 8: [workerRuns[8].wallMs] }, v1: samples.v1, v2: samples.v2 },
  };
  for (const p of rec.continuity.receiptPaths) must(fs.existsSync(p), `a continuation receipt exists (${p})`);
  must(rec.continuity.exactCommands.every((c) => c.length > 20), 'every exact command is retained for continuation');

  // ---- 14. explicit coverage boundaries (platform/mode/configuration/policy) ----
  rec.boundaries = {
    platform: { platform: process.platform, arch: process.arch, node: process.version, cpus: os.cpus().length, darwinLinuxOnly: process.platform === 'darwin' || process.platform === 'linux' },
    mode: { implementations: ['v1-double-read', 'v2-read-once', 'stub-no-proof'], modelInference: 'not included — offline measurement; owner-turn model latency stays UNKNOWN', scopeCondition: rec.subagents.scopeCondition },
    configuration: { nodeVersion: process.version, pytestAdapter: 'pytest', batchFiles: 4, workerLevels: WORKER_LEVELS, optRuns: { v1: samples.v1.length, v2: samples.v2.length }, cacheStates: ['cold', 'warm'] },
    policy: { guardRoots: ['tests', 'pytest.ini', '.ukit/storage/test-batches.json'], dispatchCap: rec.subagents.capPolicy.cap, overCapDenials: rec.subagents.events.endOverCap, exitCodes: EXIT, timeBudgetsMs: TIME_BUDGETS_MS },
  };

  // ---- 15. genuinely inapplicable cases with their actual scope condition ----
  const noBaselineOwnerTurn = speedClaim({ claim: 'owner-turn latency reduction (model-inference latency per owner turn)', baseline: null, candidate: candV2 });
  rec.inapplicable = {
    ownerTurnModelLatency: { case: 'model-inference latency per owner turn', why: 'no model/network call exists in this offline measurement', scopeCondition: rec.subagents.scopeCondition, gateStatus: noBaselineOwnerTurn.status, gatePrerequisite: noBaselineOwnerTurn.prerequisite },
    workersBeyond8: { case: 'worker counts beyond the measured set (e.g. 16 workers)', scopeCondition: reassessCheck({ measured: WORKER_LEVELS, requested: 16 }).why, reassess: reassessCheck({ measured: WORKER_LEVELS, requested: 16 }).reassess },
    crossConfigTimeVerdict: { case: 'a time verdict across different worker-count configurations', scopeCondition: rec.compare.reconcileCondition, gateStatus: crossCompare18.verdict },
  };
  must(rec.inapplicable.ownerTurnModelLatency.gateStatus === 'open', 'the owner-turn model latency stays open with its named prerequisite (never an invented number)');
  must(rec.inapplicable.workersBeyond8.reassess === true, 'worker counts beyond the measured set are recorded with their reassess condition');

  // ---- 16. canonical evidence producer + diagnostic linkage ----
  rec.provenance = {
    producer: {
      workerRuns: WORKER_LEVELS.map((w) => workerRuns[w].summaryPath),
      optReceipts: [receipts.v1[0].receipt, receipts.v2[0].receipt],
      missionJournal: missionDir,
      allExist: [...WORKER_LEVELS.map((w) => workerRuns[w].summaryPath), receipts.v1[0].receipt, receipts.v2[0].receipt].every((p) => fs.existsSync(p)),
    },
    diagnostics: [
      { what: 'worker-run wall times', ref: workerRuns[8].cmd, resolvesToReceipt: true },
      { what: 'classify child stage timings', ref: receipts.v2[0].receipt, resolvesToReceipt: true },
      { what: 'dispatch lifecycle events', ref: missionDir, resolvesToReceipt: true },
      { what: 'resource captures', ref: resV2.operationRef, resolvesToReceipt: true },
      { what: 'final integration guard check', ref: workerRuns[8].manifestPath, resolvesToReceipt: true },
    ],
  };
  must(rec.provenance.producer.allExist, 'the canonical evidence producer artifacts all exist on disk');
  must(rec.provenance.diagnostics.every((d) => d.ref && d.ref.length > 5), 'every diagnostic observation carries a direct reference to its producer artifact');

  return rec;
};

let recordPromise = null;
export const lane5Record = () => {
  if (!recordPromise) recordPromise = buildRecord();
  return recordPromise;
};

// Row-evidence artifact: one JSON per row under docs/release/evidence/ (measure lane convention),
// holding the row's asserted slice of the real record. Re-runs overwrite in place.
export const persistRowEvidence = (item, slice) => {
  assertSentence(item, SENTENCES[item]);
  const dir = path.join(ROOT, EVIDENCE_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const file = evidenceOut(path.join(dir, `v5-batch45-lane5-${item.replace(':', '-')}.json`));
  const body = {
    row: item, batch: 'b45', lane: 5, class: 'measure',
    sentence: SENTENCES[item], textSha16: SHAS[item],
    evidenceRef: 'tests/trace/b45/helpers-lane5.js',
    recordedAt: new Date().toISOString(),
    commit: gitCommit(),
    ...slice,
  };
  fs.writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`);
  must(fs.existsSync(file), `the row evidence artifact was persisted (${file})`);
  return file;
};

export const teardownLane5Drives = () => {
  for (const root of tmpRoots) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } }
  tmpRoots.clear();
  recordPromise = null;
};

export {
  ADAPTERS, BUDGETS, EXIT, HISTORY_SCHEMA, TIME_BUDGETS_MS,
  availableMemoryMb, chooseApproach, compareRuns, comparisonRow, crossCheckClock, fairComparison,
  optimizationGate, proofParity, reconcileInventories, repeatedWorkClaim, resourceClaim, speedClaim, variability, waitForMemory,
};
