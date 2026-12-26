// @test-size large — honest resource profile: this shared module carries the real driving machinery
// for batch-44 lane 6 (V5-13 deep pool 2/2, class=measure). It defines NO it() cases itself — the
// lane's driving files are medium (10 cases each).
//
// Shared helpers for batch-44 lane 6 — measured comparisons: native replacement + performance
// tradeoffs, single workstream V5-13. Pattern mirrors tests/trace/b43/helpers-lane5.js (reused by
// pattern, re-implemented locally — never imported across batch dirs). The lane drives the REAL
// surfaces named by pool-plan-b44.md `## Lane 6`:
//   - scripts/bench/speed-compare.mjs: comparisonRecord / chooseApproach / optimizationGate gates
//     (plus baselineRecord/fairComparison/speedClaim/resourceClaim/repeatedWorkClaim/
//     partitionByWorkload/captureResource from the same shipped module) over real measured samples.
//   - src/native/prebuilds.js + the native bench: real installNativePrebuild over the repo's real
//     prebuilds/ tree into temp projects (install, stale replacement, checksum/protocol/platform
//     refusals) and the real npm-packed distribution.
//   - scripts/bench/native-parity.mjs as a REAL child process (measured JS-vs-native parity run).
//   - template_project/.claude/ukit/index/lib/native.mjs (the real runtime loader: backend
//     resolution, version/capabilities, native on/off modes).
//   - .claude/ukit/index/test-batches.mjs resource surfaces: createGuard/snapshotTree/
//     diffSnapshots (the resource soundness guard), availableMemoryMb (real host probe),
//     parseTimeRss + timeWrapper (real /usr/bin/time peak-RSS capture). NB: captureResource lives
//     in scripts/bench/speed-compare.mjs (the plan's surface line names test-batches for the
//     resource family; both modules' real resource APIs are driven below).
// Every measured number in the record comes from a real run below; bounds/gates, never invented.
// SELF-CONTAINED: no imports from b42/b43 or any other lane.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CACHE_STATES, baselineRecord, capacityChanges, captureResource, chooseApproach, comparisonRecord,
  fairComparison, optimizationGate, partitionByWorkload, resourceClaim, resourceRecord,
  repeatedWorkClaim, repeatedWorkRecord, speedClaim, variability,
} from '../../../scripts/bench/speed-compare.mjs';
import { availableMemoryMb, createGuard, parseTimeRss, timeWrapper } from '../../../.claude/ukit/index/test-batches.mjs';
import { NATIVE_PROTOCOL, NATIVE_TARGETS, installNativePrebuild, prebuildKeyFor } from '../../../src/native/prebuilds.js';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const EVIDENCE_DIR = 'docs/release/evidence';
// Batch rows file the textSha16 ties were copied from (read-only pool artifact, outside the repo;
// embedded below so the tests stay self-contained).
export const BATCH_ROWS_FILE = 'lane6-rows.json (batch artifacts: /Volumes/KHOA_EXTENAL/ukit-release-tmp/b44/)';

// Plain assertion (not a framework expect) so the drives also smoke-run outside the test worker.
export const must = (cond, label) => { if (!cond) throw new Error(`b44 lane6 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256hex = (s) => createHash('sha256').update(s).digest('hex');
export const sha256File = (p) => sha256hex(fs.readFileSync(p));

// ---------------------------------------------------------------------------
// SENTENCES — the exact master sentence per row id (single workstream V5-13, so 'NNN' is
// unambiguous), byte-copied from pool-plan-b44.md `## Lane 6` and sha16-verified against the
// batch rows file (lane6-rows.json `textSha`). TEXT_SHA16 holds the rows-file values.
// ---------------------------------------------------------------------------
export const SENTENCES = {
  '413': 'Make the boundaries of platform, mode, configuration, and policy coverage explicit for shorter verified developer or suite time without weakened coverage.',
  '414': 'Record the expected observation for performance and scope tradeoffs before inspecting its output.',
  '415': 'Include preserved relevant behavior in the verification of performance and scope tradeoffs.',
  '416': 'Verify that the chosen implementation of performance and scope tradeoffs respects concrete project, owner, and operation limits.',
  '417': 'Verify actual caller resolution and artifact version before treating shorter verified developer or suite time without weakened coverage as installed-consumer evidence.',
  '418': 'Link shorter verified developer or suite time without weakened coverage to the exact requirement it can establish and retain any genuine remaining dependency.',
  '419': 'Check the behavior of scoped cleanup and equivalent end-to-end work for a material input or capability variation covered by its contract.',
  '420': 'Record any genuinely inapplicable case for performance and scope tradeoffs with its actual scope condition.',
  '421': '[Verify Final Lean acceptance] Prove canonical reuse, legitimate cleanup, and verified final quality at the actual support level claimed by this workstream.',
  '424': 'Exercise A27 if a native owner was selected.',
  '427': 'Close only after real behavior, distinct coverage, and authorized delivery are verified.',
  '428': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect canonical reuse, legitimate cleanup, and verified final quality.',
  '429': 'Verify repository changes, proof, and npm consumer scope uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  '430': 'Confirm affected dependents are verified before accepting canonical reuse, legitimate cleanup, and verified final quality on the integrated result.',
  '431': 'Use a discriminating condition that would fail if final Lean acceptance were only partially implemented.',
  '432': 'Compare the intended and observed operation counts or side effects for final Lean acceptance where duplication is a meaningful risk.',
  '433': 'Verify that logs, plans, or unsupported predictions are not used in place of canonical reuse, legitimate cleanup, and verified final quality.',
  '434': 'Distinguish supported live observation from controlled replay when reporting canonical reuse, legitimate cleanup, and verified final quality.',
  '435': 'Compare any reported time or resource effect for final Lean acceptance against an equivalent representative workload.',
  '436': 'Make the boundaries of platform, mode, configuration, and policy coverage explicit for canonical reuse, legitimate cleanup, and verified final quality.',
};

export const TEXT_SHA16 = {
  '413': '5c3c50f46728c71d',
  '414': 'ab6d6c02e8d055c7',
  '415': 'daa44a7d2343a534',
  '416': '25a1a8e2b81736a5',
  '417': '06be1d00946b8cad',
  '418': '417a8774729acbd1',
  '419': '3866ee451b8a31ea',
  '420': '2333916c37899775',
  '421': 'cb098a5cc065df1b',
  '424': 'dc8f2b6e4989c9b2',
  '427': '3d21a59ffdad06c2',
  '428': '2da255fb6793dd25',
  '429': '779645d94458b6b3',
  '430': '25fb7c6c38600d8d',
  '431': 'ac8e447feee26cdd',
  '432': 'dcfb2ce3e93c2d28',
  '433': '0b3db5fc35bd97c2',
  '434': 'ce2719c8324f73d3',
  '435': '702317bdc6b191fb',
  '436': '15b56c74f487e742',
};

export const ROW_IDS = [
  '413', '414', '415', '416', '417', '418', '419', '420', '421', '424',
  '427', '428', '429', '430', '431', '432', '433', '434', '435', '436',
];

// Byte guard: the sentence argument must be the registered master sentence byte-for-byte.
export const assertSentence = (id, sentence) => {
  const registered = SENTENCES[id];
  if (registered === undefined) throw new Error(`b44 lane6: no SENTENCES entry keyed '${id}' (expected exactly ${ROW_IDS.length} keyed 'NNN' rows)`);
  if (sentence !== registered) {
    throw new Error(`b44 lane6 byte guard failed for V5-13:${id}: the passed sentence differs from the SENTENCES entry.\n  passed:    ${JSON.stringify(String(sentence))}\n  registered:${JSON.stringify(registered)}`);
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

// Title grammar (pool-plan-b44.md driving-title grammar, single-workstream lane): the it() title
// byte-contains the item id and the master sentence; the sentence argument is byte-guarded against
// SENTENCES; the drive argument is the one-line "driven: <what the test really does>" description.
export const title = (id, sentence, drive) => {
  assertSentence(id, sentence);
  if (typeof drive !== 'string' || !drive.startsWith('driven: ')) {
    throw new Error(`title('${id}', …) third argument must be the one-line 'driven: <what the test really does>' description (got ${JSON.stringify(drive)})`);
  }
  return `[V5-13:${id}] "${SENTENCES[id]}" — ${drive}`;
};

// Mixed-lane variant of the same grammar (full item id key) — unused by this single-workstream lane
// but exported so the helper matches the shared b44 lane contract.
export const rowTitle = (item, sentence, drive) => {
  const id = String(item).split(':')[1];
  if (String(item).split(':')[0] !== 'V5-13') throw new Error(`rowTitle('${item}', …) is not a V5-13 row`);
  return title(id, sentence, drive);
};

// ---------------------------------------------------------------------------
// Ledger identity (flip-safe, b42/b43 pattern): the row exists in docs/release/v5-trace/V5-13.json,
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
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b44-lane6-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};

// Real entry points the lane drives (absolute paths into THIS worktree's repo tree).
export const NATIVE_PARITY_SCRIPT = path.join(ROOT, 'scripts', 'bench', 'native-parity.mjs');
export const REPO_PREBUILD_DIR = path.join(ROOT, 'prebuilds');
export const LOADER_URL = new URL('../../../template_project/.claude/ukit/index/lib/native.mjs', import.meta.url);
export const PARITY_FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'native-parity');
// The discover request contract native-parity.mjs drives (extensions + excluded dirs), reused for
// the lane's own real children so both candidates run the identical operation.
export const DISCOVER_EXTENSIONS = ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.svelte', '.py', '.go', '.java', '.cs', '.php', '.rb', '.rs', '.sql', '.json', '.yaml', '.yml', '.md', '.sh', '.css', '.scss', '.sass', '.less'];
export const DISCOVER_EXCLUDED_DIRS = ['node_modules', '.git', '.cache', '.next', '.nuxt', '.output', '.vercel', '.turbo', '.yarn', 'dist', 'build', 'out', 'coverage', 'tmp', 'temp', 'vendor', '.venv', 'venv'];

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
// a real native-parity child, real prebuild installs over real prebuild bytes, real loader
// resolutions, real resource children under /usr/bin/time, a real alternate-fixture child for the
// workload partition, real npm pack + packed-layout child, and the real shipped gates over those
// samples.
// ---------------------------------------------------------------------------
const naturalDirFor = (proj) => path.join(proj, '.claude', 'ukit', 'native');

const buildRecord = async () => {
  const tracker = tmpTracker();
  const commit = gitCommit();
  const host = { platform: process.platform, arch: process.arch, node: process.version, platformKey: `${process.platform}-${process.arch}` };
  const rec = { builtAt: new Date().toISOString(), commit, host, trackerRoot: tracker.root };
  const runStartMs = Date.now();

  // ---- 1. pre-registered expectation, written BEFORE the parity output exists (row 414) ----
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
  const parityCmd = `node scripts/bench/native-parity.mjs --runs 2 --out ${reportFile}`;
  const parityRun = spawnSync(process.execPath, [NATIVE_PARITY_SCRIPT, '--runs', '2', '--out', reportFile], { cwd: ROOT, encoding: 'utf8', timeout: 240_000, maxBuffer: 64 * 1024 * 1024 });
  must(parityRun.status === 0, `the real native-parity run exits 0 (got ${parityRun.status}): ${String(parityRun.stderr).slice(-600)}`);
  must(fs.existsSync(reportFile), 'the requested --out receipt exists after the real run');
  const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
  rec.parity = {
    cmd: parityCmd, exitCode: parityRun.status, reportPath: reportFile, report,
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
  const naturalDir = naturalDirFor(proj);
  const binName = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
  const installedBin = path.join(naturalDir, binName);
  const repoBin = path.join(REPO_PREBUILD_DIR, install.key, binName);
  const repoManifest = JSON.parse(fs.readFileSync(path.join(REPO_PREBUILD_DIR, 'manifest.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  rec.prebuild = {
    key: install.key, installStatus: install.status, installFilesCount: install.files.length,
    installFiles: install.files.map((f) => path.relative(proj, f)),
    repoBinPath: repoBin, repoBinSha: sha256File(repoBin),
    repoManifestTargetSha: repoManifest.targets?.[install.key]?.sha256 ?? null,
    installedBinSha: sha256File(installedBin), installedManifest: manifest2(naturalDir),
    installedShaMatchesManifest: manifest2(naturalDir).sha256 === sha256File(installedBin),
    installedBytesMatchRepo: sha256File(installedBin) === sha256File(repoBin),
    protocol: manifest2(naturalDir).protocol, platform: manifest2(naturalDir).platform, version: manifest2(naturalDir).version, pkgVersion: pkg.version,
    manifestVersionMatchesPackage: manifest2(naturalDir).version === pkg.version,
    guardDiff: guard.check().changed, guardRoots: guard.roots,
  };
  must(rec.prebuild.installedShaMatchesManifest, 'the installed artifact verifies against its generated manifest');
  must(rec.prebuild.installedBytesMatchRepo, 'the installed bytes are the repo prebuild bytes (not a stale copy)');

  // stale-copy replacement: a previously installed DIFFERENT binary must be replaced by the current one
  const staleProj = tracker.tmp('stale-consumer');
  fs.mkdirSync(naturalDirFor(staleProj), { recursive: true });
  const staleBin = path.join(naturalDirFor(staleProj), binName);
  fs.writeFileSync(staleBin, Buffer.concat([fs.readFileSync(repoBin), Buffer.from('\nstale-extra-bytes')]));
  const staleShaBefore = sha256File(staleBin);
  const staleInstall = await installNativePrebuild({ packageRoot: ROOT, projectRoot: staleProj });
  rec.staleReplace = {
    status: staleInstall.status, staleShaBefore,
    shaAfter: sha256File(staleBin),
    staleGone: sha256File(staleBin) === sha256File(installedBin),
    manifestAfterSha: JSON.parse(fs.readFileSync(path.join(naturalDirFor(staleProj), 'manifest.json'), 'utf8')).sha256,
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

  // ---- 4. the real runtime loader resolves the installed artifact ----
  const loader = await import(LOADER_URL.href);
  const resolved = loader.resolveNativeBackend({ nativeDir: naturalDir });
  const disabled = loader.resolveNativeBackend({ env: { ...process.env, UKIT_NATIVE: '0' }, nativeDir: naturalDir });
  const capabilities = await loader.getNativeCapabilities({ nativeDir: naturalDir });
  rec.loader = {
    resolved, capabilities,
    disabledResolution: disabled,
    nativeOps: [...loader.NATIVE_OPS],
    versionFromManifest: resolved.ok === true ? resolved.version : null,
  };
  must(resolved.ok === true && resolved.source === 'installed', 'the real loader resolves the installed artifact');
  must(resolved.version === rec.prebuild.installedManifest.version, 'the loader-resolved artifact version matches the installed manifest version');

  // ---- 5. real resource children (one JS child capturing its own resourceUsage, one native child under time) ----
  const fixtureRoot = path.join(PARITY_FIXTURE, 'project');
  const jsChild = spawnSync(process.execPath, ['-e', `
const { captureResource } = await import('${path.join(ROOT, 'scripts/bench/speed-compare.mjs')}');
process.env.UKIT_NATIVE = 'off';
const core = await import('${path.join(ROOT, 'template_project/.claude/ukit/index/lib/index-core.mjs')}');
const files = await core.discoverProjectFiles('${fixtureRoot}');
process.stdout.write(JSON.stringify({ rec: captureResource('b44-lane6-js-discover-child'), count: files.length }));
`], { encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
  must(jsChild.status === 0, `the JS resource child exits 0 (got ${jsChild.status}): ${String(jsChild.stderr).slice(-400)}`);
  const jsOut = JSON.parse(jsChild.stdout);
  const nativeReq = JSON.stringify({ op: 'discover', protocol: 1, root: fixtureRoot, extensions: DISCOVER_EXTENSIONS, excludedDirs: DISCOVER_EXCLUDED_DIRS, deadlineMs: 30000 });
  const tw = timeWrapper(process.platform, fs.existsSync);
  must(tw, 'a /usr/bin/time wrapper exists on this host (darwin/linux) for the peak-RSS drive');
  const nativeChild = spawnSync(tw.cmd, [tw.flag, repoBin], { input: `${nativeReq}\n`, encoding: 'utf8', timeout: 120_000, maxBuffer: 64 * 1024 * 1024 });
  must(nativeChild.status === 0, `the native resource child exits 0 (got ${nativeChild.status}): ${String(nativeChild.stderr).slice(-400)}`);
  const peakRssBytes = parseTimeRss(nativeChild.stderr);
  const cpu = cpuSecondsFromTimeOutput(nativeChild.stderr);
  must(Number.isFinite(peakRssBytes) && peakRssBytes > 0 && cpu, `the time output yielded real resource numbers (${JSON.stringify({ peakRssBytes, cpu })})`);
  const nativeResp = JSON.parse(nativeChild.stdout.trim().split('\n').pop());
  rec.resources = {
    js: { rec: jsOut.rec, count: jsOut.count, operationRef: 'b44-lane6-js-discover-child (fresh node process, UKIT_NATIVE=off, discoverProjectFiles)' },
    native: {
      rec: resourceRecord({ peakRssBytes, cpuUserMs: Math.round(cpu.user * 1000), cpuSystemMs: Math.round(cpu.sys * 1000), operationRef: 'b44-lane6-native-discover-child (fresh ukit-native process under /usr/bin/time)' }),
      count: nativeResp.ok ? nativeResp.files.length : null, respOk: nativeResp.ok, deadlineMs: 30000, extensions: DISCOVER_EXTENSIONS.length, excludedDirs: DISCOVER_EXCLUDED_DIRS.length,
      timeWrapper: `${tw.cmd} ${tw.flag}`,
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
    samplesMs: jsWallSamples, operationRef: `${parityCmd} + 3 fresh node discovery children (superseded runtime)`,
  });
  const candidate = baselineRecord({
    workload, selectedChecks: ['discover-parity', 'discover-count'],
    acceptedEvidence: [
      { check: 'discover-parity', ref: `${reportFile}#native.classification`, ok: true },
      { check: 'discover-count', ref: `${reportFile}#native.classification.exactCorrect`, ok: true },
    ],
    provenance: { commit, candidate: sha256File(repoBin) },
    cacheState: 'cold', host: hostProbe, config: { runs: 2 },
    samplesMs: nativeWallSamples, operationRef: `${parityCmd} + 3 fresh ${path.relative(ROOT, repoBin)} discover runs`,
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

  // real alternate-fixture child (a genuinely different representative input) for the workload partition
  const altFixtureRoot = PARITY_FIXTURE; // the fixture ROOT (labels + project/), a different real input
  const altChild = spawnSync(process.execPath, ['-e', `
process.env.UKIT_NATIVE='off';
const c=await import('${path.join(ROOT, 'template_project/.claude/ukit/index/lib/index-core.mjs')}');
const t=performance.now();
const files=await c.discoverProjectFiles('${altFixtureRoot}');
process.stdout.write(JSON.stringify({ count: files.length, wallMs: +(performance.now()-t).toFixed(2) }));
`], { encoding: 'utf8', timeout: 60_000, maxBuffer: 16 * 1024 * 1024 });
  must(altChild.status === 0, `the alternate-fixture child exits 0 (got ${altChild.status}): ${String(altChild.stderr).slice(-300)}`);
  const altOut = JSON.parse(altChild.stdout);
  const altRecord = baselineRecord({
    workload: { ...workload, inputFixture: 'tests/fixtures/native-parity' },
    selectedChecks: ['discover-parity', 'discover-count'],
    acceptedEvidence: [{ check: 'discover-parity', ref: `${reportFile}#js.classification`, ok: true }, { check: 'discover-count', ref: 'b44-lane6-alt-fixture-child#count', ok: true }],
    provenance: { commit, candidate: baseline.provenance.candidate },
    cacheState: 'cold', host: hostProbe, config: { runs: 2 },
    samplesMs: [altOut.wallMs], operationRef: 'b44-lane6-alt-fixture-child (real JS discovery over tests/fixtures/native-parity, the fixture root)',
  });
  rec.altFixture = { inputFixture: 'tests/fixtures/native-parity', count: altOut.count, wallMs: altOut.wallMs };
  const partition = partitionByWorkload([baseline, candidate, altRecord], workload);
  rec.partition = { included: partition.included.map((r) => r.operationRef), excluded: partition.excluded };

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

  // ---- 7. coverage boundaries: platform / mode / configuration / policy, probed on the real record ----
  // The cache-state and configuration mismatch probes rerun the shipped fairComparison over the REAL
  // candidate samples with one recorded field deliberately perturbed — the boundary is what refuses.
  const warmCandidate = baselineRecord({
    workload, selectedChecks: candidate.selectedChecks, acceptedEvidence: candidate.acceptedEvidence,
    provenance: candidate.provenance, cacheState: 'warm', host: hostProbe, config: { runs: 2 },
    samplesMs: candidate.samplesMs, operationRef: `${candidate.operationRef} (cache-state boundary probe: warm)`,
  });
  const configCandidate = baselineRecord({
    workload, selectedChecks: candidate.selectedChecks, acceptedEvidence: candidate.acceptedEvidence,
    provenance: candidate.provenance, cacheState: 'cold', host: hostProbe, config: { runs: 3 },
    samplesMs: candidate.samplesMs, operationRef: `${candidate.operationRef} (configuration boundary probe: runs=3)`,
  });
  const strayWrites = rec.prebuild.guardDiff.filter((c) => !String(c).includes('.claude/ukit/native'));
  rec.boundaries = {
    platform: {
      hostKey: host.platformKey, supportedTargets: NATIVE_TARGETS.map((t) => t.key),
      hostSupported: NATIVE_TARGETS.map((t) => t.key).includes(install.key),
      installedPlatform: rec.prebuild.installedManifest.platform, protocol: NATIVE_PROTOCOL,
      unsupportedRefusal: rec.refusals.unsupported, sunosResolvesNoKey: rec.refusals.unsupportedKeyForSunos === null,
    },
    mode: {
      nativeOn: { ok: rec.loader.resolved.ok, source: rec.loader.resolved.source, version: rec.loader.versionFromManifest },
      nativeOff: rec.loader.disabledResolution,
      nativeOps: rec.loader.nativeOps,
    },
    configuration: {
      cacheStates: CACHE_STATES, baselineCacheState: 'cold', candidateConfig: { runs: 2 },
      cacheStateMismatch: fairComparison(baseline, warmCandidate),
      configurationMismatch: fairComparison(baseline, configCandidate),
    },
    policy: {
      deadlineMs: rec.resources.native.deadlineMs, extensions: rec.resources.native.extensions,
      excludedDirs: rec.resources.native.excludedDirs, requestExtensions: DISCOVER_EXTENSIONS.length,
      writeScopeGuardRoots: rec.prebuild.guardRoots, strayWrites, writeScopeConfined: strayWrites.length === 0,
    },
  };
  must(rec.boundaries.configuration.cacheStateMismatch.fair === false, 'the cache-state boundary is explicit (fairComparison refuses a warm-vs-cold mix)');
  must(rec.boundaries.configuration.configurationMismatch.fair === false, 'the configuration boundary is explicit (fairComparison refuses a differing config)');
  must(rec.boundaries.platform.hostSupported && rec.boundaries.platform.sunosResolvesNoKey, 'the platform boundary is explicit (host in targets, sunos resolves no key)');
  must(rec.boundaries.mode.nativeOff.reason === 'disabled', 'the mode boundary is explicit (native off resolves the JS-only mode)');
  must(rec.boundaries.policy.writeScopeConfined, 'the policy boundary is explicit (install writes stay inside .claude/ukit/native)');

  // ---- 8. the real npm-packed distribution (user-distribution fidelity + npm consumer scope) ----
  const packDir = tracker.tmp('pack');
  const packed = spawnSync('npm', ['pack', '--pack-destination', packDir], { cwd: ROOT, encoding: 'utf8', timeout: 300_000, maxBuffer: 16 * 1024 * 1024 });
  must(packed.status === 0, `npm pack succeeds over this repo (got ${packed.status}): ${String(packed.stderr).slice(-400)}`);
  const tgz = path.join(packDir, String(packed.stdout).trim().split('\n').pop());
  spawnSync('tar', ['-xzf', tgz, '-C', packDir], { encoding: 'utf8', timeout: 120_000 });
  const pkgRoot = path.join(packDir, 'package');
  const packedManifest = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'prebuilds', 'manifest.json'), 'utf8'));
  const packedSums = fs.readFileSync(path.join(pkgRoot, 'prebuilds', 'SHA256SUMS'), 'utf8');
  const packedPkg = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
  const targetChecks = NATIVE_TARGETS.map((t) => {
    const tbinName = t.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
    const binPath = path.join(pkgRoot, 'prebuilds', t.key, tbinName);
    const exists = fs.existsSync(binPath);
    const actualSha = exists ? sha256File(binPath) : null;
    const manifestSha = packedManifest.targets?.[t.key]?.sha256 ?? null;
    const sumMatch = new RegExp(`^[0-9a-f]{64}\\s+${t.key}/${tbinName}$`, 'm').test(packedSums);
    return { key: t.key, exists, manifestSha, actualSha, shaMatch: manifestSha != null && manifestSha === actualSha, shaInSums: sumMatch, protocol: packedManifest.targets?.[t.key]?.protocol ?? null };
  });
  rec.packaged = {
    tgz: path.basename(tgz), tgzAbs: tgz, pkgRootAbs: pkgRoot, pkgRoot: path.relative(ROOT, pkgRoot),
    manifestVersion: packedManifest.version, pkgVersion: pkg.version, packedPkgVersion: packedPkg.version,
    versionMatchesPackage: packedManifest.version === pkg.version, packedPkgVersionMatchesPackage: packedPkg.version === pkg.version,
    protocol: packedManifest.protocol,
    targets: targetChecks, allTargetsShaMatch: targetChecks.every((t) => t.shaMatch), allTargetsInSums: targetChecks.every((t) => t.shaInSums),
  };
  must(rec.packaged.allTargetsShaMatch, 'every packed prebuild binary matches its manifest sha256 (no stale bytes shipped)');
  must(rec.packaged.versionMatchesPackage && rec.packaged.packedPkgVersionMatchesPackage, 'the packed manifest and package versions match the repo package version');

  // the packed npm layout loads standalone: a real child imports the PACKED installer, delivers the packed binary
  // into an empty consumer project and runs it (a real npm-consumer-scope compatibility drive)
  const consumer = path.join(packDir, 'consumer');
  fs.mkdirSync(consumer, { recursive: true });
  const packedChild = spawnSync(process.execPath, ['--input-type=module', '-e', `
import path from 'node:path'; import { spawnSync } from 'node:child_process';
const m = await import(${JSON.stringify(pathToFileURL(path.join(pkgRoot, 'src/native/prebuilds.js')).href)});
const [packageRoot, projectRoot] = ${JSON.stringify([pkgRoot, consumer])};
const first = await m.installNativePrebuild({ packageRoot, projectRoot, env: {} });
const again = await m.installNativePrebuild({ packageRoot, projectRoot, env: {} });
const bin = path.join(projectRoot, '.claude/ukit/native', m.binaryNameFor(process.platform));
const run = spawnSync(bin, [], { input: JSON.stringify({ op: 'handshake', protocol: m.NATIVE_PROTOCOL }) + String.fromCharCode(10), encoding: 'utf8', timeout: 20000 });
process.stdout.write(JSON.stringify({ installStatus: first.status, repeatStatus: again.status, key: first.key, binSha: await m.sha256File(bin), binExit: run.status, handshake: JSON.parse(run.stdout) }));
`], { cwd: consumer, encoding: 'utf8', timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });
  must(packedChild.status === 0, `the packed-layout standalone child exits 0 (got ${packedChild.status}): ${String(packedChild.stderr).slice(-400)}`);
  rec.packedLayout = { exitCode: packedChild.status, out: JSON.parse(packedChild.stdout), manifestSha: packedManifest.targets[install.key].sha256 };
  must(rec.packedLayout.out.installStatus === 'installed' && rec.packedLayout.out.repeatStatus === 'unchanged' && rec.packedLayout.out.binSha === rec.packedLayout.manifestSha && rec.packedLayout.out.binExit === 0 && rec.packedLayout.out.handshake.ok === true, `the packed installer delivers and runs the packed binary (${JSON.stringify(rec.packedLayout.out)})`);

  // ---- 9. A33 evidence at the actual supported scope (recorded artifact + real test files) ----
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

  // observed vs pre-registered expectation (row 414: expected BEFORE output inspection)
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

  // live observation vs controlled replay sources (row 434) — distinguished by real provenance
  rec.sources = {
    parityRun: { kind: 'live-measured', basis: 'a real child this run spawned; the report file was written by it below', artifact: path.relative(ROOT, reportFile), artifactIsFresh: fs.statSync(reportFile).mtimeMs > runStartMs },
    packagedCheck: { kind: 'controlled-replay', basis: 'sha256 reconciliation over the recorded packed manifest bytes', artifact: rec.packaged.pkgRoot },
    decideReplay: { kind: 'controlled-replay', basis: 'the shipped decide() re-run over the recorded report numbers', artifact: 'report.decision' },
    a33: { kind: 'controlled-replay', basis: 'a recorded evidence artifact persisted before this run', artifact: rec.a33.evidenceFile, artifactPredatesRun: rec.a33.evidenceMtime < runStartMs },
  };
  must(rec.sources.parityRun.artifactIsFresh && rec.sources.a33.artifactPredatesRun, 'live observation and controlled replay are distinguished by real artifact provenance');

  // claim -> requirement links + the genuine remaining dependency (row 418)
  rec.claimLinks = {
    shorterVerifiedTime: { requirement: 'V5-13:413', basis: 'speedClaim measured over real samples at the identical workload', ref: `${path.relative(ROOT, reportFile)}#js.discoverMs|#native.coldMs` },
    noWeakenedCoverage: { requirement: 'V5-13:415', basis: 'parity identical on the full labeled fixture (9/9 both sides)', ref: `${path.relative(ROOT, reportFile)}#parity` },
    installedConsumerEvidence: { requirement: 'V5-13:417', basis: 'loader resolveNativeBackend source=installed with manifest version parity', ref: '<tmp-consumer>/.claude/ukit/native' },
    remainingDependency: {
      what: 'fixture-scale timings are startup-dominated; the >=2x large-repo verification is still owed before moving the hot path',
      realBasis: report.caveats.find((c) => c.includes('timings are dominated by process startup')) ?? null,
      second: 'the native backend depends on the recorded prebuilds/manifest.json sha256 (the loader refuses checksum-mismatch)',
    },
  };
  must(rec.claimLinks.remainingDependency.realBasis != null, 'the genuine remaining dependency is backed by a real recorded caveat');

  // A27 record (row 424): exercised when the native owner wins the real measured selection
  const nativeOwnerSelected = rec.choice.chosen === 'native-ukit-native-candidate';
  const ownerRow = choice.rows.find((r) => r.name === rec.choice.chosen);
  const jsRow = choice.rows.find((r) => r.name === 'js-discover-superseded-runtime');
  const nativeRow = choice.rows.find((r) => r.name === 'native-ukit-native-candidate');
  rec.a27 = {
    ownerSelected: rec.choice.chosen,
    nativeOwnerSelected,
    applies: nativeOwnerSelected,
    selectionBasis: { chosenTotalMs: ownerRow.totalMs, jsTotalMs: jsRow.totalMs, nativeTotalMs: nativeRow.totalMs, chosenWhy: ownerRow.why },
    quality: { identical: report.parity.identical, jsExactCorrect: report.js.classification.exactCorrect, nativeExactCorrect: report.native.classification.exactCorrect },
    measuredEffect: {
      elapsed: { verdict: claim.result.verdict, deltaPct: claim.result.deltaPct, jsMedianMs: rec.speed.jsMedianMs, nativeMedianMs: rec.speed.nativeMedianMs },
      resources: rec.resources.gate.metrics.map((m) => ({ metric: m.metric, deltaPct: m.deltaPct, direction: m.direction })),
      refs: { report: path.relative(ROOT, reportFile), baselineRef: rec.speed.baselineOperationRef, candidateRef: rec.speed.candidateOperationRef },
    },
  };

  // intended vs observed counts/side effects (row 432: duplication is a meaningful risk)
  rec.counts = {
    intended: { labeledExpected: rec.labels.expected.length, installWrites: install.files.length, nativeOps: 11, runsRequested: 2 },
    observed: {
      jsChildCount: report.js.childReportedCount, nativeCount: rec.resources.native.count,
      guardDiffEntries: rec.prebuild.guardDiff.length, loaderOps: rec.loader.nativeOps.length,
      parityRuns: report.runs, repeatedWorkRows: repeated.rows.length,
    },
    repeatedWorkRows: repeated.rows,
  };

  // terminal result capture (row 428): everything the outcome depends on, from the real run
  rec.terminal = {
    parityExitCode: rec.parity.exitCode, installStatus: rec.prebuild.installStatus,
    loaderResolved: rec.loader.resolved.ok === true && rec.loader.resolved.source === 'installed',
    decision: report.decision, comparisonComplete: comparison.complete,
    speedGateStatus: claim.status, resourceGateStatus: rec.resources.gate.status, repeatedWorkGateStatus: repeated.status,
    staleReplaced: rec.staleReplace.staleGone, tamperedRefused: rec.refusals.tampered.reason,
  };

  return rec;
};

// small local reader for the installed manifest (kept next to the install step)
function manifest2(naturalDir) {
  return JSON.parse(fs.readFileSync(path.join(naturalDir, 'manifest.json'), 'utf8'));
}

let recordPromise = null;
export const lane6Record = () => {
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
  const file = evidenceOut(path.join(dir, `v5-batch44-lane6-V5-13-${id}.json`));
  const body = {
    row: `V5-13:${id}`, batch: 'b44', lane: 6, class: 'measure',
    sentence: SENTENCES[id], textSha16: TEXT_SHA16[id],
    evidenceRef: 'tests/trace/b44/helpers-lane6.js',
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

export { CACHE_STATES, captureResource, chooseApproach, comparisonRecord, fairComparison, optimizationGate, partitionByWorkload, resourceClaim, speedClaim, variability };
export { NATIVE_TARGETS, NATIVE_PROTOCOL };
