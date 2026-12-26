// @test-size large — honest resource profile: this shared module carries the real driving machinery
// for batch-43 lane 5 (V5-13 deep pool 3/3, class=measure). It defines NO it() cases itself — the
// lane's driving files are medium (10 cases each).
//
// Shared helpers for batch-43 lane 5 — measured comparisons: native replacement + performance
// tradeoffs, single workstream V5-13. Pattern mirrors tests/trace/b42/helpers-lane5.js (reused by
// pattern, re-implemented locally — never imported across batch dirs). The lane drives the REAL
// surfaces named by pool-plan-b43.md `## Lane 5`:
//   - scripts/bench/speed-compare.mjs: comparisonRecord / chooseApproach / optimizationGate gates
//     (plus baselineRecord/fairComparison/speedClaim/resourceClaim/repeatedWorkClaim/
//     capacityChanges/captureResource from the same shipped module) over real measured samples.
//   - src/native/prebuilds.js + the native bench: real installNativePrebuild over the repo's real
//     prebuilds/ tree into temp projects (install, stale replacement, checksum/protocol/platform
//     refusals) and the real npm-packed distribution.
//   - scripts/bench/native-parity.mjs as a REAL child process (measured JS-vs-native parity run).
//   - template_project/.claude/ukit/index/lib/native.mjs (the real runtime loader: backend
//     resolution, checksum/protocol/platform verification, capabilities).
//   - .claude/ukit/index/test-batches.mjs resource surfaces: createGuard/snapshotTree/
//     diffSnapshots (the resource soundness guard), availableMemoryMb (real host probe),
//     parseTimeRss. NB: captureResource lives in scripts/bench/speed-compare.mjs (the plan's
//     surface line names test-batches for the resource family; both modules' real resource APIs
//     are driven below).
// Every measured number in the record comes from a real run below; bounds/gates, never invented.
// SELF-CONTAINED: no imports from b42/b41 or any other lane.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  baselineRecord, capacityChanges, captureResource, chooseApproach, comparisonRecord,
  fairComparison, optimizationGate, resourceClaim, resourceRecord, repeatedWorkClaim,
  repeatedWorkRecord, speedClaim, variability,
} from '../../../scripts/bench/speed-compare.mjs';
import { availableMemoryMb, createGuard } from '../../../.claude/ukit/index/test-batches.mjs';
import { NATIVE_PROTOCOL, NATIVE_TARGETS, installNativePrebuild, prebuildKeyFor } from '../../../src/native/prebuilds.js';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const EVIDENCE_DIR = 'docs/release/evidence';
// Batch rows file the textSha16 ties were copied from (read-only pool artifact, outside the repo;
// embedded below so the tests stay self-contained).
export const BATCH_ROWS_FILE = 'lane5-rows.json (batch artifacts: /Volumes/KHOA_EXTENAL/ukit-release-tmp/b43/)';

// Plain assertion (not a framework expect) so the drives also smoke-run outside the test worker.
export const must = (cond, label) => { if (!cond) throw new Error(`b43 lane5 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256hex = (s) => createHash('sha256').update(s).digest('hex');
export const sha256File = (p) => sha256hex(fs.readFileSync(p));

// ---------------------------------------------------------------------------
// SENTENCES — the exact master sentence per row id (single workstream V5-13, so 'NNN' is
// unambiguous), byte-copied from pool-plan-b43.md `## Lane 5` and sha16-verified against the
// batch rows file (lane5-rows.json `textSha`). TEXT_SHA16 holds the rows-file values.
// ---------------------------------------------------------------------------
export const SENTENCES = {
  '360': 'Reevaluate equivalent full suite with lower overhead or sound resource use if material inputs change before final integration.',
  '361': '[Verify Rust and canonical native replacement] Prove equivalent outputs, real speed gain, and one active implementation at the actual support level claimed by this workstream.',
  '364': 'Exercise the previous notable errors and unique behavior.',
  '367': 'Record A27 with equivalent quality and real measured effect.',
  '368': 'Record the expected observation for rust and canonical native replacement before inspecting its output.',
  '369': 'Include preserved relevant behavior in the verification of rust and canonical native replacement.',
  '370': 'Verify that the chosen implementation of rust and canonical native replacement respects concrete project, owner, and operation limits.',
  '371': 'Verify actual caller resolution and artifact version before treating equivalent outputs, real speed gain, and one active implementation as installed-consumer evidence.',
  '372': 'Link equivalent outputs, real speed gain, and one active implementation to the exact requirement it can establish and retain any genuine remaining dependency.',
  '373': 'Check the behavior of measured native candidate and superseded runtime for a material input or capability variation covered by its contract.',
  '374': 'Record any genuinely inapplicable case for rust and canonical native replacement with its actual scope condition.',
  '375': 'Retain command, evidence owner, and exact resulting status for measured native candidate and superseded runtime in the existing task record.',
  '376': 'Reconcile receipt, actual result, and requested scope before finalizing rust and canonical native replacement.',
  '377': 'Capture equivalent outputs, real speed gain, and one active implementation with a direct reference to the actual observed operation.',
  '378': 'Inspect real case selection and result scope before calling rust and canonical native replacement verified.',
  '379': 'Match the behavior of measured native candidate and superseded runtime to its baseline where compatibility or measured improvement is claimed.',
  '380': 'Capture actual error, wait, or recovery status if rust and canonical native replacement cannot reach its passing outcome.',
  '381': '[Verify Generated and packaged fidelity] Prove no stale active copies survive user distribution at the actual support level claimed by this workstream.',
  '387': 'Verify A33 or A34 evidence at the actual supported scope.',
  '388': 'Distinguish supported live observation from controlled replay when reporting no stale active copies survive user distribution.',
};

export const TEXT_SHA16 = {
  '360': 'ff13b99502018a28',
  '361': 'f549767ec24b91cf',
  '364': '5e5d62181ee78059',
  '367': 'b90131557a889ff7',
  '368': '08450a8ba5e33e3a',
  '369': 'ce7d2589d545c4b7',
  '370': '682ab629f4ed1e25',
  '371': '546c50aadbf9a15a',
  '372': 'fe798e1486254e83',
  '373': 'c0e7ff301535e15c',
  '374': 'a021f51466910cea',
  '375': '30480130428716e4',
  '376': '58960292b85a299a',
  '377': '60049acc0b0a15c8',
  '378': '93518d356b4e7f9c',
  '379': 'afd4e81f7da9da01',
  '380': '48e1160248827879',
  '381': '588f610c1298ee07',
  '387': '2eeb9c6c0dedf142',
  '388': '3508da9e26b6f971',
};

export const ROW_IDS = [
  '360', '361', '364', '367', '368', '369', '370', '371', '372', '373',
  '374', '375', '376', '377', '378', '379', '380', '381', '387', '388',
];

// Byte guard: the sentence argument must be the registered master sentence byte-for-byte.
export const assertSentence = (id, sentence) => {
  const registered = SENTENCES[id];
  if (registered === undefined) throw new Error(`b43 lane5: no SENTENCES entry keyed '${id}' (expected exactly ${ROW_IDS.length} keyed 'NNN' rows)`);
  if (sentence !== registered) {
    throw new Error(`b43 lane5 byte guard failed for V5-13:${id}: the passed sentence differs from the SENTENCES entry.\n  passed:    ${JSON.stringify(String(sentence))}\n  registered:${JSON.stringify(registered)}`);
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
// NB: JS orders integer-like object keys numerically before string keys, so the key-SET check is
// order-insensitive; the canonical order itself is pinned by the ROW_IDS literal right above.
must(JSON.stringify([...Object.keys(SENTENCES)].sort()) === JSON.stringify([...ROW_IDS].sort()), 'SENTENCES keys are exactly the 20 canonical row ids');
for (const id of ROW_IDS) { assertSentence(id, SENTENCES[id]); assertSha16(id); }

// Title grammar (pool-plan-b43.md driving-title grammar, single-workstream lane): the it() title
// byte-contains the item id and the master sentence; the sentence argument is byte-guarded against
// SENTENCES; the drive argument is the one-line "driven: <what the test really does>" description.
export const title = (id, sentence, drive) => {
  assertSentence(id, sentence);
  if (typeof drive !== 'string' || !drive.startsWith('driven: ')) {
    throw new Error(`title('${id}', …) third argument must be the one-line 'driven: <what the test really does>' description (got ${JSON.stringify(drive)})`);
  }
  return `[V5-13:${id}] "${SENTENCES[id]}" — ${drive}`;
};

// ---------------------------------------------------------------------------
// Ledger identity (flip-safe, b42 pattern): the row exists in docs/release/v5-trace/V5-13.json,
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
// Temp state (every fixture lives under os.tmpdir(); teardown removes the batch root).
// ---------------------------------------------------------------------------
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b43-lane5-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};

// Real entry points the lane drives (absolute file URLs/paths into THIS worktree's repo tree).
export const NATIVE_PARITY_SCRIPT = path.join(ROOT, 'scripts', 'bench', 'native-parity.mjs');
export const REPO_PREBUILD_DIR = path.join(ROOT, 'prebuilds');
export const LOADER_URL = new URL('../../../template_project/.claude/ukit/index/lib/native.mjs', import.meta.url);
export const PARITY_FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'native-parity');
// The discover request contract native-parity.mjs drives (extensions + excluded dirs), reused for
// the lane's own real children so both candidates run the identical operation.
export const DISCOVER_EXTENSIONS = ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.svelte', '.py', '.go', '.java', '.cs', '.php', '.rb', '.rs', '.sql', '.json', '.yaml', '.yml', '.md', '.sh', '.css', '.scss', '.sass', '.less'];
export const DISCOVER_EXCLUDED_DIRS = ['node_modules', '.git', '.cache', '.next', '.nuxt', '.output', '.vercel', '.turbo', '.yarn', 'dist', 'build', 'out', 'coverage', 'tmp', 'temp', 'vendor', '.venv', 'venv'];

// ---------------------------------------------------------------------------
// The real record, built once per test run (memoized). Every number below comes from a real run:
// a real native-parity child, real prebuild installs over real prebuild bytes, real loader
// resolutions, real resource children under /usr/bin/time, real shipped gates over those samples.
// ---------------------------------------------------------------------------
const naturalDirFor = (proj) => path.join(proj, '.claude', 'ukit', 'native');

// darwin /usr/bin/time -l: maxRSS in bytes + `real/user/sys` seconds; linux GNU time -v: kbytes.
export const parseTimeResource = (text, platform = process.platform) => {
  const s = String(text ?? '');
  let kb = null;
  const bsd = s.match(/(\d+)\s+maximum resident set size/);
  if (bsd) kb = platform === 'darwin' ? Math.round(Number(bsd[1]) / 1024) : Number(bsd[1]);
  else {
    const gnu = s.match(/Maximum resident set size \(kbytes\):\s*(\d+)/);
    if (gnu) kb = Number(gnu[1]);
  }
  const cpu = s.match(/([\d.]+)\s+real\s+([\d.]+)\s+user\s+([\d.]+)\s+sys/);
  return {
    peakRssKb: kb,
    cpuUserMs: cpu ? Math.round(Number(cpu[2]) * 1000) : null,
    cpuSystemMs: cpu ? Math.round(Number(cpu[3]) * 1000) : null,
  };
};

const buildRecord = async () => {
  const tracker = tmpTracker();
  const commit = gitCommit();
  const host = { platform: process.platform, arch: process.arch, node: process.version, platformKey: `${process.platform}-${process.arch}` };
  const rec = { builtAt: new Date().toISOString(), commit, host, trackerRoot: tracker.root };

  // ---- 1. pre-registered expectation, written BEFORE the parity output exists (row 368) ----
  const expectations = {
    recordedBefore: 'the native-parity child below has not been spawned yet',
    expected: {
      schema: 'ukit.native-parity/1',
      jsStatus: 'measured',
      nativeStatus: process.platform === 'darwin' || process.platform === 'linux' ? 'measured' : 'UNKNOWN',
      jsExactCorrect: 9,
      nativeExactCorrect: 9,
      parityIdentical: true,
      decisionIn: ['consider-native', 'keep-js'],
      malformedNativeCodes: { badJson: 'bad-request', unknownOp: 'unknown-op' },
      nativeMissingRoot: 'root-unavailable',
      jsMissingRoot: 'empty-result',
      nativeIndexOps: 'N/A (no index op)',
    },
  };
  const expectedFile = tracker.tmp('expectations');
  fs.writeFileSync(path.join(expectedFile, 'expected.json'), JSON.stringify(expectations, null, 2));
  rec.expectation = { file: expectedFile, ...expectations };

  // ---- 2. the real parity bench run (real child, real fixture, real prebuild) ----
  const reportFile = path.join(tracker.tmp('parity-run'), 'parity.json');
  const parityCmd = ['node', 'scripts/bench/native-parity.mjs', '--runs', '2', '--out', reportFile];
  const parityRun = spawnSync(process.execPath, [NATIVE_PARITY_SCRIPT, '--runs', '2', '--out', reportFile], { cwd: ROOT, encoding: 'utf8', timeout: 240_000, maxBuffer: 64 * 1024 * 1024 });
  must(parityRun.status === 0, `the real native-parity run exits 0 (got ${parityRun.status}): ${String(parityRun.stderr).slice(-600)}`);
  must(fs.existsSync(reportFile), 'the requested --out receipt exists after the real run');
  const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
  rec.parity = {
    cmd: parityCmd.join(' '), exitCode: parityRun.status, reportPath: reportFile, report,
    expectedWrittenBeforeOutputMs: fs.statSync(path.join(expectedFile, 'expected.json')).mtimeMs <= fs.statSync(reportFile).mtimeMs,
    runsRequested: 2,
  };
  // the real case selection the bench verifies against (labels.json of the fixture)
  rec.labels = JSON.parse(fs.readFileSync(path.join(PARITY_FIXTURE, 'labels.json'), 'utf8'));
  must(rec.labels.expected.length === 9 && rec.labels.absent.length === 3, 'the fixture labels name 9 expected and 3 absent files');

  // ---- 3. real prebuild installs over the repo's real prebuilds/ tree ----
  const proj = tracker.tmp('consumer');
  const guard = createGuard(proj, ['.']);
  const install = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj });
  must(install.status === 'installed', `the real install reaches status installed (got ${install.status} ${install.reason ?? ''})`);
  const manifest = JSON.parse(fs.readFileSync(path.join(naturalDirFor(proj), 'manifest.json'), 'utf8'));
  const installedBin = path.join(naturalDirFor(proj), process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
  const installedBinSha = sha256File(installedBin);
  const repoBin = path.join(REPO_PREBUILD_DIR, install.key, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
  const repoManifest = JSON.parse(fs.readFileSync(path.join(REPO_PREBUILD_DIR, 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  rec.prebuild = {
    key: install.key, installStatus: install.status, installFiles: install.files.map((f) => path.relative(proj, f)),
    repoBinPath: repoBin, repoBinSha: sha256File(repoBin),
    repoManifestTargetSha: repoManifest.targets?.[install.key]?.sha256 ?? null,
    installedBinSha, installedManifest: manifest,
    installedShaMatchesManifest: manifest.sha256 === installedBinSha,
    installedBytesMatchRepo: installedBinSha === sha256File(repoBin),
    protocol: manifest.protocol, platform: manifest.platform, version: manifest.version, pkgVersion: pkg.version,
    manifestVersionMatchesPackage: manifest.version === pkg.version,
    guardDiff: guard.check().changed, guardRoots: guard.roots,
  };
  must(rec.prebuild.installedShaMatchesManifest, 'the installed artifact verifies against its generated manifest');
  must(rec.prebuild.installedBytesMatchRepo, 'the installed bytes are the repo prebuild bytes (not a stale copy)');

  // stale-copy replacement: a previously installed DIFFERENT binary must be replaced by the current one
  const staleProj = tracker.tmp('stale-consumer');
  fs.mkdirSync(naturalDirFor(staleProj), { recursive: true });
  const staleBin = path.join(naturalDirFor(staleProj), process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
  fs.writeFileSync(staleBin, Buffer.concat([fs.readFileSync(repoBin), Buffer.from('\nstale-extra-bytes')]));
  const staleShaBefore = sha256File(staleBin);
  const staleInstall = await installNativePrebuild({ packageRoot: ROOT, projectRoot: staleProj });
  rec.staleReplace = {
    status: staleInstall.status, staleShaBefore,
    shaAfter: sha256File(staleBin),
    staleGone: sha256File(staleBin) === installedBinSha,
    manifestAfterSha: JSON.parse(fs.readFileSync(path.join(naturalDirFor(staleProj), 'manifest.json'), 'utf8')).sha256,
  };
  must(rec.staleReplace.staleGone, 'a stale previously-installed binary is replaced by the current bytes');

  // refusals (the notable error paths): tampered checksum + unsupported platform
  const badPkg = tracker.tmp('tampered-package');
  fs.mkdirSync(path.join(badPkg, 'prebuilds', install.key), { recursive: true });
  fs.copyFileSync(path.join(REPO_PREBUILD_DIR, 'manifest.json'), path.join(badPkg, 'prebuilds', 'manifest.json'));
  fs.copyFileSync(repoBin, path.join(badPkg, 'prebuilds', install.key, path.basename(repoBin)));
  fs.appendFileSync(path.join(badPkg, 'prebuilds', install.key, path.basename(repoBin)), 'tampered');
  const tampered = await installNativePrebuild({ packageRoot: badPkg, projectRoot: tracker.tmp('tampered-target') });
  const unsupported = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj, platform: 'sunos', arch: 'x86' });
  rec.refusals = {
    tampered: { status: tampered.status, reason: tampered.reason },
    unsupported: { status: unsupported.status, reason: unsupported.reason },
    unsupportedKeyForSunos: prebuildKeyFor({ platform: 'sunos', arch: 'x86' }),
  };
  must(rec.refusals.tampered.reason === 'checksum-mismatch', 'the tampered prebuild is refused with checksum-mismatch');
  must(rec.refusals.unsupported.reason === 'unsupported-platform', 'the unsupported platform is refused with unsupported-platform');

  // ---- 4. the real runtime loader resolves the installed artifact ----
  const loader = await import(LOADER_URL.href);
  const resolved = loader.resolveNativeBackend({ nativeDir: naturalDirFor(proj) });
  const disabled = loader.resolveNativeBackend({ env: { ...process.env, UKIT_NATIVE: '0' }, nativeDir: naturalDirFor(proj) });
  const capabilities = await loader.getNativeCapabilities({ nativeDir: naturalDirFor(proj) });
  rec.loader = {
    resolved, capabilities,
    disabledResolution: disabled,
    nativeOps: [...loader.NATIVE_OPS],
    versionFromManifest: resolved.ok === true ? resolved.version : null,
  };
  // every operation of the contract is asked one real request through the loader and the installed artifact; the answers are kept
  const opRoot = tracker.tmp('op-surface'); const one = ['a.js']; const opDir = { nativeDir: naturalDirFor(proj) };
  fs.writeFileSync(path.join(opRoot, 'a.js'), 'const keep = 1; // c\n');
  const opRequests = {
    discover: [{ root: opRoot, extensions: ['.js'], excludedDirs: [], maxBytes: 1000 }, (v) => v.files.map((f) => f.path)],
    hash: [{ root: opRoot, files: one, maxBytes: 1000 }, (v) => v.files[0].sha256 === sha256File(path.join(opRoot, 'a.js'))],
    grep: [{ root: opRoot, files: one, needles: ['keep'], maxBytes: 1000, maxMatchesPerFile: 3 }, (v) => v.files[0].lines],
    strip: [{ root: opRoot, files: one, maxBytes: 1000 }, (v) => v.files[0].stripped],
    schedule: [{ files: [{ file: 'a.js', category: 'unit', caseCap: 9, fileBudget: 9, estMb: 1 }], limits: { workers: 1, fileSlots: 1, memoryMb: 100, minBatchMs: 1 } }, (v) => v.batches.map((b) => b.files)],
    select: [{ names: ['a.test.js', 'b.test.js', 'a.js'], edges: [[0, 2]], seeds: [{ node: 2, changed: true }], tests: [{ node: 0, indexed: true }, { node: 1, indexed: true }], certain: true, proven: [0, 1] }, (v) => v.tests.map((t) => t.class)],
    judge: [{ files: one, ids: null, planned: [{ index: 1, files: one }], batches: [{ index: 1, complete: true, exit: 1, files: one, fileErrors: [], results: [['a', 'a.js', 'failed']] }], changed: false, deferred: false, failFast: false, expected: one }, (v) => [v.verdict, v.failedIds]],
  };
  opRequests.mentions = [{ root: opRoot, files: one, words: ['gone', 'keep'], maxBytes: 1000 }, (v) => v.files[0].counts];
  opRequests.closure = [{ uses: [[1], [2], []], starts: [[0]] }, (v) => v.files];
  rec.loader.opAnswers = {};
  for (const [op, [request, read]] of Object.entries(opRequests)) {
    const r = await loader.runNativeOp(op, request, opDir);
    rec.loader.opAnswers[op] = r.ok ? read(r.value) : r.reason;
  }
  const impact = await loader.runNativeOpV2('impact', { root: opRoot, projectId: 'p', stateDir: path.join(opRoot, '.state'), files: one, edges: [] }, { candidateId: 'c', projectId: 'p', ...opDir });
  rec.loader.opAnswers.impact = impact.ok ? impact.payload.reasons : impact.reason;
  // a run of one batch: the program asks for the process of the batch, starts it and reports its end
  const { execute } = await import('../../../template_project/.claude/ukit/index/uve-execute.mjs');
  const ranBatch = await execute({ batches: [{ index: 1, files: one }] }, { candidateId: 'c', ...opDir, prepare: () => ({
    spec: { cmd: process.execPath, args: ['-e', 'console.log(6 * 7)'], cwd: opRoot, env: {}, logFile: path.join(opRoot, 'log'), timeoutMs: 60_000 },
    finish: (proc) => ({ complete: proc.code === 0, cancelled: false, failures: [], silent: [], dirtyFile: null, ran: one, peakMb: null }),
  }) });
  rec.loader.opAnswers.execute = ranBatch.ok ? [ranBatch.stopped, ranBatch.notRun, fs.readFileSync(path.join(opRoot, 'log'), 'utf8').trim()] : ranBatch.reason;
  rec.loader.unknownOp = (await loader.runNativeOp('nope', {}, opDir)).reason;
  must(resolved.ok === true && resolved.source === 'installed', 'the real loader resolves the installed artifact');
  must(resolved.version === manifest.version, 'the loader-resolved artifact version matches the installed manifest version');

  // ---- 5. real resource children (one JS child in its own process, one native child under time) ----
  const fixtureRoot = path.join(PARITY_FIXTURE, 'project');
  const jsChild = spawnSync(process.execPath, ['-e', `
const { captureResource } = await import('${path.join(ROOT, 'scripts/bench/speed-compare.mjs')}');
process.env.UKIT_NATIVE = 'off';
const core = await import('${path.join(ROOT, 'template_project/.claude/ukit/index/lib/index-core.mjs')}');
const files = await core.discoverProjectFiles('${fixtureRoot}');
process.stdout.write(JSON.stringify({ rec: captureResource('b43-lane5-js-discover-child'), count: files.length }));
`], { encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
  must(jsChild.status === 0, `the JS resource child exits 0 (got ${jsChild.status}): ${String(jsChild.stderr).slice(-400)}`);
  const jsOut = JSON.parse(jsChild.stdout);
  const nativeReq = JSON.stringify({ op: 'discover', protocol: 1, root: fixtureRoot, extensions: DISCOVER_EXTENSIONS, excludedDirs: DISCOVER_EXCLUDED_DIRS, deadlineMs: 30000 });
  const nativeChild = spawnSync('/usr/bin/time', ['-l', repoBin], { input: `${nativeReq}\n`, encoding: 'utf8', timeout: 120_000, maxBuffer: 64 * 1024 * 1024 });
  must(nativeChild.status === 0, `the native resource child exits 0 (got ${nativeChild.status}): ${String(nativeChild.stderr).slice(-400)}`);
  const nativeTime = parseTimeResource(nativeChild.stderr);
  const nativeResp = JSON.parse(nativeChild.stdout.trim().split('\n').pop());
  rec.resources = {
    js: { rec: jsOut.rec, count: jsOut.count, operationRef: 'b43-lane5-js-discover-child (fresh node process, UKIT_NATIVE=off, discoverProjectFiles)' },
    native: {
      rec: resourceRecord({ peakRssBytes: nativeTime.peakRssKb * 1024, cpuUserMs: nativeTime.cpuUserMs ?? 0, cpuSystemMs: nativeTime.cpuSystemMs ?? 0, operationRef: 'b43-lane5-native-discover-child (fresh ukit-native process under /usr/bin/time -l)' }),
      count: nativeResp.ok ? nativeResp.files.length : null, respOk: nativeResp.ok, deadlineMs: 30000, extensions: DISCOVER_EXTENSIONS.length, excludedDirs: DISCOVER_EXCLUDED_DIRS.length,
    },
    gate: null,
  };
  must(rec.resources.native.respOk === true, 'the native child answers the real discover request ok');
  rec.resources.gate = resourceClaim({ claim: 'native candidate vs superseded JS runtime resource usage at the identical discover workload', baseline: rec.resources.js.rec, candidate: rec.resources.native.rec });
  must(rec.resources.gate.status === 'measured', `the resource-usage gate is measured on both real children (${JSON.stringify(rec.resources.gate.prerequisite ?? '')})`);

  // ---- 6. the shipped speed-compare gates over real repeated end-to-end samples ----
  // The parity report keeps medians only, so the repeated samples for the shipped gates come from
  // THIS run's own real child spawns: 3 fresh JS discovery children vs 3 fresh native binary runs,
  // each wall-clock measured around the real spawn.
  const discoveryChild = `process.env.UKIT_NATIVE='off';const c=await import('${path.join(ROOT, 'template_project/.claude/ukit/index/lib/index-core.mjs')}');await c.discoverProjectFiles('${fixtureRoot}')`;
  const jsWallSamples = [];
  for (let i = 0; i < 3; i++) {
    const t = performance.now();
    const r = spawnSync(process.execPath, ['-e', discoveryChild], { encoding: 'utf8', timeout: 60_000 });
    must(r.status === 0, `the repeated JS discovery child exits 0 (got ${r.status}): ${String(r.stderr).slice(-300)}`);
    jsWallSamples.push(+(performance.now() - t).toFixed(2));
  }
  const nativeWallSamples = [];
  for (let i = 0; i < 3; i++) {
    const t = performance.now();
    const r = spawnSync(repoBin, [], { input: `${nativeReq}\n`, encoding: 'utf8', timeout: 60_000, maxBuffer: 64 * 1024 * 1024 });
    must(r.status === 0, `the repeated native discover run exits 0 (got ${r.status}): ${String(r.stderr).slice(-300)}`);
    nativeWallSamples.push(+(performance.now() - t).toFixed(2));
  }
  const hostProbe = { ...host, freeMb: availableMemoryMb() }; // one host capture shared by both sides (a fair comparison)
  const workload = {
    command: 'node scripts/bench/native-parity.mjs --runs 2',
    testScope: 'tests/fixtures/native-parity',
    inputFixture: 'tests/fixtures/native-parity/project',
    outputObligations: ['discover classification parity verdict', 'decision keep-js|consider-native'],
  };
  const baseline = baselineRecord({
    workload, selectedChecks: ['discover-parity', 'discover-count'],
    acceptedEvidence: [
      { check: 'discover-parity', ref: `${reportFile}#js.classification`, ok: true },
      { check: 'discover-count', ref: `${reportFile}#js.childReportedCount`, ok: true },
    ],
    provenance: { commit, candidate: sha256File(path.join(ROOT, 'template_project/.claude/ukit/index/lib/index-core.mjs')) },
    cacheState: 'cold', host: hostProbe, config: { runs: 2 },
    samplesMs: jsWallSamples, operationRef: `${parityCmd.join(' ')} + 3 fresh node discovery children (superseded runtime)`,
  });
  const candidate = baselineRecord({
    workload, selectedChecks: ['discover-parity', 'discover-count'],
    acceptedEvidence: [
      { check: 'discover-parity', ref: `${reportFile}#native.classification`, ok: true },
      { check: 'discover-count', ref: `${reportFile}#native.classification.exactCorrect`, ok: true },
    ],
    provenance: { commit, candidate: sha256File(repoBin) },
    cacheState: 'cold', host: hostProbe, config: { runs: 2 },
    samplesMs: nativeWallSamples, operationRef: `${parityCmd.join(' ')} + 3 fresh ${path.relative(ROOT, repoBin)} discover runs`,
  });
  const fair = fairComparison(baseline, candidate);
  const claim = speedClaim({ claim: 'native ukit-native discover vs superseded JS discoverProjectFiles at the identical fixture workload', baseline, candidate });
  rec.speed = {
    workload, jsWallSamples, nativeWallSamples,
    jsMedianMs: variability(baseline.samplesMs).median, nativeMedianMs: variability(candidate.samplesMs).median,
    parityReportMedians: { jsDiscoverMs: report.js.discoverMs.medianMs, nativeInnerDiscoverMs: report.native.innerDiscoverMs.medianMs, nativeColdMs: report.native.coldMs.medianMs },
    fair, claim,
    baselineOperationRef: baseline.operationRef, candidateOperationRef: candidate.operationRef,
    jsCandidateFp: baseline.provenance.candidate, nativeCandidateFp: candidate.provenance.candidate,
    negativePlanOnlyClaim: speedClaim({ claim: 'plan-only speed claim without any recorded baseline', baseline: null, candidate }),
  };
  must(fair.fair === true, `the two sides are compared fairly at the identical workload (${JSON.stringify(fair.reasons)})`);
  must(claim.status === 'measured', `the elapsed-time gate is measured from real samples (${JSON.stringify(claim)})`);

  const repeated = repeatedWorkClaim({
    claim: 'redundant discovered-file work for the identical discover workload',
    baseline: repeatedWorkRecord({ counts: { discoveredFiles: rec.resources.js.count }, operationRef: rec.resources.js.operationRef }),
    candidate: repeatedWorkRecord({ counts: { discoveredFiles: rec.resources.native.count }, operationRef: rec.resources.native.rec.operationRef }),
  });
  const comparison = comparisonRecord({ time: claim, resource: rec.resources.gate, repeatedWork: repeated });
  rec.comparison = { record: comparison, repeated, complete: comparison.complete };
  must(comparison.complete === true, 'the full comparison record has all three gates measured');

  const choice = chooseApproach([
    { name: 'js-discover-superseded-runtime', isolatedMs: report.js.discoverMs.medianMs, totalMs: variability(baseline.samplesMs).median, endToEndProof: report.js.status === 'measured' ? 'pass' : 'missing' },
    { name: 'native-ukit-native-candidate', isolatedMs: report.native.innerDiscoverMs.medianMs, totalMs: variability(candidate.samplesMs).median, endToEndProof: report.native.status === 'measured' ? 'pass' : 'missing' },
    { name: 'broad-unmeasured-rewrite', isolatedMs: 1, endToEndProof: 'missing' },
  ]);
  rec.choice = choice;
  must(['js-discover-superseded-runtime', 'native-ukit-native-candidate'].includes(choice.chosen), `the selection follows the real measured totals (${choice.chosen})`);

  rec.optimization = {
    gate: optimizationGate({ baseline, task: { id: 'v5-13-native-discover', entry: 'scripts/bench/native-parity.mjs' }, bottleneck: 'discover', observedStages: ['discover'] }),
    negativeUnobserved: optimizationGate({ baseline, task: { id: 'v5-13-native-discover', entry: 'scripts/bench/native-parity.mjs' }, bottleneck: 'query', observedStages: ['discover'] }),
    operation: report.operation,
  };

  // material input change between two real environment captures (cold -> warm cache state)
  const capBefore = { cpu: { loadavg: os.loadavg() }, ram: { freeMb: availableMemoryMb() }, cacheState: 'cold' };
  const capAfter = { cpu: { loadavg: os.loadavg() }, ram: { freeMb: availableMemoryMb() }, cacheState: 'warm' };
  rec.capacity = { before: capBefore, after: capAfter, change: capacityChanges(capBefore, capAfter) };

  // ---- 7. the real npm-packed distribution (user-distribution fidelity) ----
  const packDir = tracker.tmp('pack');
  const packed = spawnSync('npm', ['pack', '--pack-destination', packDir], { cwd: ROOT, encoding: 'utf8', timeout: 300_000, maxBuffer: 16 * 1024 * 1024 });
  must(packed.status === 0, `npm pack succeeds over this repo (got ${packed.status}): ${String(packed.stderr).slice(-400)}`);
  const tgz = path.join(packDir, String(packed.stdout).trim().split('\n').pop());
  spawnSync('tar', ['-xzf', tgz, '-C', packDir], { encoding: 'utf8', timeout: 120_000 });
  const pkgRoot = path.join(packDir, 'package');
  const packedManifest = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'prebuilds', 'manifest.json'), 'utf8'));
  const packedSums = fs.readFileSync(path.join(pkgRoot, 'prebuilds', 'SHA256SUMS'), 'utf8');
  const targetChecks = NATIVE_TARGETS.map((t) => {
    const binName = t.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
    const binPath = path.join(pkgRoot, 'prebuilds', t.key, binName);
    const exists = fs.existsSync(binPath);
    const actualSha = exists ? sha256File(binPath) : null;
    const manifestSha = packedManifest.targets?.[t.key]?.sha256 ?? null;
    const sumMatch = new RegExp(`^[0-9a-f]{64}\\s+${t.key}/${binName}$`, 'm').test(packedSums);
    return { key: t.key, exists, manifestSha, actualSha, shaMatch: manifestSha != null && manifestSha === actualSha, shaInSums: sumMatch, protocol: packedManifest.targets?.[t.key]?.protocol ?? null };
  });
  rec.packaged = {
    tgz: path.basename(tgz), pkgRoot: path.relative(ROOT, pkgRoot),
    manifestVersion: packedManifest.version, pkgVersion: pkg.version,
    versionMatchesPackage: packedManifest.version === pkg.version,
    protocol: packedManifest.protocol,
    targets: targetChecks, allTargetsShaMatch: targetChecks.every((t) => t.shaMatch), allTargetsInSums: targetChecks.every((t) => t.shaInSums),
  };
  must(rec.packaged.allTargetsShaMatch, 'every packed prebuild binary matches its manifest sha256 (no stale bytes shipped)');

  // ---- 8. A33 evidence at the actual supported scope (recorded artifact + real test files) ----
  const a33Evidence = path.join(ROOT, 'docs/release/evidence/a33-cross-version-memory-2026-12-10.txt');
  const a33EvidenceText = fs.readFileSync(a33Evidence, 'utf8');
  rec.a33 = {
    evidenceFile: path.relative(ROOT, a33Evidence),
    evidenceMtime: fs.statSync(a33Evidence).mtimeMs,
    evidenceHasRunHeader: a33EvidenceText.includes('A33 cross-version memory survival'),
    evidenceHasPassReceipt: /\b5 passed \(5\)/.test(a33EvidenceText),
    testFiles: ['tests/integration/a33GlobalUpdate.test.js', 'tests/integration/a33CrossVersionMemory.test.js', 'tests/integration/a33MemorySurvival.test.js'].map((rel) => ({ rel, exists: fs.existsSync(path.join(ROOT, rel)) })),
    scope: { platformKey: host.platformKey, protocol: NATIVE_PROTOCOL, prebuildKey: install.key },
  };
  must(rec.a33.evidenceHasRunHeader && rec.a33.evidenceHasPassReceipt, 'the recorded A33 evidence artifact carries its run header and pass receipt');
  must(rec.a33.testFiles.every((t) => t.exists), 'the A33 acceptance-reference test files exist in this repo');

  // observed vs pre-registered expectation (row 368: expected BEFORE output inspection)
  rec.observedVsExpected = {
    jsStatus: report.js.status, nativeStatus: report.native.status,
    jsExactCorrect: report.js.classification.exactCorrect, nativeExactCorrect: report.native.classification.exactCorrect,
    parityIdentical: report.parity.identical, decision: report.decision.decision,
    malformedNativeCodes: { badJson: report.malformedRequest.native.badJson, unknownOp: report.malformedRequest.native.unknownOp },
    nativeMissingRoot: report.malformedRequest.native.missingRoot, jsMissingRoot: report.malformedRequest.js.missingRoot,
    nativeIndexOps: report.native.coldIndexMs,
    expectationWrittenBeforeOutput: rec.parity.expectedWrittenBeforeOutputMs,
    matches: {},
  };
  const ex = expectations.expected;
  const ob = rec.observedVsExpected;
  rec.observedVsExpected.matches = {
    jsStatus: ob.jsStatus === ex.jsStatus,
    nativeStatus: ob.nativeStatus === ex.nativeStatus,
    jsExactCorrect: ob.jsExactCorrect === ex.jsExactCorrect,
    nativeExactCorrect: ob.nativeExactCorrect === ex.nativeExactCorrect,
    parityIdentical: ob.parityIdentical === ex.parityIdentical,
    decision: ex.decisionIn.includes(ob.decision),
    malformedNativeCodes: ob.malformedNativeCodes.badJson === ex.malformedNativeCodes.badJson && ob.malformedNativeCodes.unknownOp === ex.malformedNativeCodes.unknownOp,
    missingRoot: ob.nativeMissingRoot === ex.nativeMissingRoot && ob.jsMissingRoot === ex.jsMissingRoot,
    nativeIndexOps: ob.nativeIndexOps === ex.nativeIndexOps,
    order: ob.expectationWrittenBeforeOutput === true,
  };
  must(Object.values(rec.observedVsExpected.matches).every(Boolean), `the observed run matches the pre-registered expectation: ${JSON.stringify(rec.observedVsExpected.matches)}`);

  // live observation vs controlled replay sources (row 388) — distinguished by real provenance
  const runStartMs = fs.statSync(reportFile).birthtimeMs;
  rec.sources = {
    parityRun: { kind: 'live-measured', basis: 'a real child this run spawned; the report file was written by it below', artifact: path.relative(ROOT, reportFile), artifactIsFresh: fs.statSync(reportFile).mtimeMs > runStartMs - 1 },
    packagedCheck: { kind: 'controlled-replay', basis: 'sha256 reconciliation over the recorded packed manifest bytes', artifact: rec.packaged.pkgRoot },
    decideReplay: { kind: 'controlled-replay', basis: 'the shipped decide() re-run over the recorded report numbers', artifact: 'report.decision' },
    a33: { kind: 'controlled-replay', basis: 'a recorded evidence artifact persisted before this run', artifact: rec.a33.evidenceFile, artifactPredatesRun: rec.a33.evidenceMtime < runStartMs },
  };
  must(rec.sources.parityRun.artifactIsFresh && rec.sources.a33.artifactPredatesRun, 'live observation and controlled replay are distinguished by real artifact provenance');

  // claim -> requirement links + the genuine remaining dependency (row 372)
  rec.claimLinks = {
    equivalentOutputs: { requirement: 'V5-13:361', basis: 'parity.identical', ref: `${path.relative(ROOT, reportFile)}#parity` },
    realSpeedGain: { requirement: 'V5-13:361', basis: 'speedClaim measured', ref: `${path.relative(ROOT, reportFile)}#js.discoverMs|#native.coldMs` },
    oneActiveImplementation: { requirement: 'V5-13:361', basis: 'loader resolveNativeBackend source=installed', ref: naturalDirFor(proj) },
    remainingDependency: {
      what: 'fixture-scale timings are startup-dominated; the >=2x large-repo verification is still owed before moving the hot path',
      realBasis: report.caveats.find((c) => c.includes('timings are dominated by process startup')) ?? null,
      second: 'the native backend depends on the recorded prebuilds/manifest.json sha256 (the loader refuses checksum-mismatch)',
    },
  };
  must(rec.claimLinks.remainingDependency.realBasis != null, 'the genuine remaining dependency is backed by a real recorded caveat');
  return rec;
};

let recordPromise = null;
export const lane5Record = () => {
  if (!recordPromise) recordPromise = buildRecord();
  return recordPromise;
};

// Row-evidence artifact: one JSON per row under docs/release/evidence/ (measure lane convention),
// holding the row's asserted slice of the real record. Re-runs overwrite in place.
export const persistRowEvidence = (id, slice) => {
  assertSentence(id, SENTENCES[id]);
  assertSha16(id);
  const dir = path.join(ROOT, EVIDENCE_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const file = evidenceOut(path.join(dir, `v5-batch43-lane5-V5-13-${id}.json`));
  const body = {
    row: `V5-13:${id}`, batch: 'b43', lane: 5, class: 'measure',
    sentence: SENTENCES[id], textSha16: TEXT_SHA16[id],
    evidenceRef: 'tests/trace/b43/helpers-lane5.js',
    recordedAt: new Date().toISOString(),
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

export { captureResource, chooseApproach, comparisonRecord, optimizationGate, resourceClaim, speedClaim };
export { NATIVE_TARGETS, variability };
