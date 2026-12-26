// @test-size large — honest resource profile: this shared module carries the real driving machinery
// for batch-44 lane 5 (V5-13 deep pool 1/2, class=measure). It defines NO it() cases itself — the
// lane's driving files are medium (10 cases each).
//
// Shared helpers for batch-44 lane 5 — measured comparisons: native replacement + performance
// tradeoffs, single workstream V5-13. Pattern mirrors tests/trace/b43/helpers-lane5.js (reused by
// pattern, re-implemented locally — never imported across batch dirs). The lane drives the REAL
// surfaces named by pool-plan-b44.md `## Lane 5`:
//   - scripts/bench/speed-compare.mjs: comparisonRecord / chooseApproach / optimizationGate gates
//     (plus baselineRecord/fairComparison/speedClaim/resourceClaim/repeatedWorkClaim/
//     capacityChanges/captureResource from the same shipped module) over real measured samples.
//   - src/native/prebuilds.js: real installNativePrebuild over the repo's real prebuilds/ tree into
//     temp projects (install, idempotent update re-run, stale replacement, checksum/protocol/
//     platform/mode refusals) and the real npm-packed distribution.
//   - scripts/native/collect-prebuilds.mjs collectPrebuilds: real prebuild build generation
//     (manifest.json + SHA256SUMS) into a temp package root over real prebuild bytes.
//   - scripts/bench/native-parity.mjs as a REAL child process (measured JS-vs-native parity run).
//   - template_project/.claude/ukit/index/lib/native.mjs (the real runtime loader).
//   - .claude/ukit/index/test-batches.mjs resource surfaces: createGuard/availableMemoryMb.
//     NB: captureResource lives in scripts/bench/speed-compare.mjs (the plan's surface line names
//     test-batches for the resource family; both modules' real resource APIs are driven below).
// Every measured number in the record comes from a real run below; bounds/gates, never invented.
// SELF-CONTAINED: no imports from b43/b42 or any other lane.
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
import { collectPrebuilds } from '../../../scripts/native/collect-prebuilds.mjs';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const EVIDENCE_DIR = 'docs/release/evidence';
// Batch rows file the textSha16 ties were copied from (read-only pool artifact, outside the repo;
// embedded below so the tests stay self-contained).
export const BATCH_ROWS_FILE = 'lane5-rows.json (batch artifacts: /Volumes/KHOA_EXTENAL/ukit-release-tmp/b44/)';

// Plain assertion (not a framework expect) so the drives also smoke-run outside the test worker.
export const must = (cond, label) => { if (!cond) throw new Error(`b44 lane5 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256hex = (s) => createHash('sha256').update(s).digest('hex');
export const sha256File = (p) => sha256hex(fs.readFileSync(p));

// ---------------------------------------------------------------------------
// SENTENCES — the exact master sentence per row id (single workstream V5-13, so 'NNN' is
// unambiguous), byte-copied from pool-plan-b44.md `## Lane 5` and sha16-verified against the
// batch rows file (lane5-rows.json `textSha`). TEXT_SHA16 holds the rows-file values.
// ---------------------------------------------------------------------------
export const SENTENCES = {
  '389': 'Compare any reported time or resource effect for generated and packaged fidelity against an equivalent representative workload.',
  '390': 'Make the boundaries of platform, mode, configuration, and policy coverage explicit for no stale active copies survive user distribution.',
  '391': 'Record the expected observation for generated and packaged fidelity before inspecting its output.',
  '392': 'Include preserved relevant behavior in the verification of generated and packaged fidelity.',
  '393': 'Verify that the chosen implementation of generated and packaged fidelity respects concrete project, owner, and operation limits.',
  '394': 'Verify actual caller resolution and artifact version before treating no stale active copies survive user distribution as installed-consumer evidence.',
  '395': 'Link no stale active copies survive user distribution to the exact requirement it can establish and retain any genuine remaining dependency.',
  '396': 'Check the behavior of actual build generation, pack, install, and update for a material input or capability variation covered by its contract.',
  '397': 'Record any genuinely inapplicable case for generated and packaged fidelity with its actual scope condition.',
  '398': 'Retain command, evidence owner, and exact resulting status for actual build generation, pack, install, and update in the existing task record.',
  '399': 'Reconcile receipt, actual result, and requested scope before finalizing generated and packaged fidelity.',
  '400': 'Capture no stale active copies survive user distribution with a direct reference to the actual observed operation.',
  '401': '[Verify Performance and scope tradeoffs] Prove shorter verified developer or suite time without weakened coverage at the actual support level claimed by this workstream.',
  '403': 'Match environment, cache, and test or package conditions.',
  '407': 'Report measured benefit and compatibility scope in Vietnamese.',
  '408': 'Use a discriminating condition that would fail if performance and scope tradeoffs were only partially implemented.',
  '409': 'Compare the intended and observed operation counts or side effects for performance and scope tradeoffs where duplication is a meaningful risk.',
  '410': 'Verify that logs, plans, or unsupported predictions are not used in place of shorter verified developer or suite time without weakened coverage.',
  '411': 'Distinguish supported live observation from controlled replay when reporting shorter verified developer or suite time without weakened coverage.',
  '412': 'Compare any reported time or resource effect for performance and scope tradeoffs against an equivalent representative workload.',
};

export const TEXT_SHA16 = {
  '389': 'a3ea7e7e81c16978',
  '390': 'e96b73ebb91d4a58',
  '391': '92f782391bd3b9ba',
  '392': 'f0228424bc99f02a',
  '393': 'e9ab0dad99bf3360',
  '394': 'bcd096d529513344',
  '395': '0061c6cb8c4c85ac',
  '396': 'f5b313fa31d158f7',
  '397': '70a4404bc56fedf6',
  '398': '308271b658030f52',
  '399': '755a4675ac387349',
  '400': '39bd8054b7c3dc76',
  '401': '1a588b10b512546e',
  '403': '3142853ade3f606f',
  '407': '8d0d1652c1d123c1',
  '408': '51348d64323fecc5',
  '409': '69f57069de755676',
  '410': 'f8a9f166f2bd48b7',
  '411': '7d9222695bbaaefc',
  '412': '197b3d9ca33aa48a',
};

export const ROW_IDS = [
  '389', '390', '391', '392', '393', '394', '395', '396', '397', '398',
  '399', '400', '401', '403', '407', '408', '409', '410', '411', '412',
];

// Byte guard: the sentence argument must be the registered master sentence byte-for-byte.
export const assertSentence = (id, sentence) => {
  const registered = SENTENCES[id];
  if (registered === undefined) throw new Error(`b44 lane5: no SENTENCES entry keyed '${id}' (expected exactly ${ROW_IDS.length} keyed 'NNN' rows)`);
  if (sentence !== registered) {
    throw new Error(`b44 lane5 byte guard failed for V5-13:${id}: the passed sentence differs from the SENTENCES entry.\n  passed:    ${JSON.stringify(String(sentence))}\n  registered:${JSON.stringify(registered)}`);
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

// ---------------------------------------------------------------------------
// Ledger identity (flip-safe, b43 pattern): the row exists in docs/release/v5-trace/V5-13.json,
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

// ---------------------------------------------------------------------------
// Temp state (every fixture lives under os.tmpdir(); teardown removes the batch root).
// ---------------------------------------------------------------------------
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b44-lane5-'));
  tmpRoots.add(root);
  return {
    root,
    tmp: (name) => fs.mkdtempSync(path.join(root, `${name}-`)),
  };
};

// Real entry points the lane drives (absolute paths into THIS worktree's repo tree).
export const NATIVE_PARITY_SCRIPT = path.join(ROOT, 'scripts', 'bench', 'native-parity.mjs');
export const COLLECT_PREBUILDS_SCRIPT = path.join(ROOT, 'scripts', 'native', 'collect-prebuilds.mjs');
export const REPO_PREBUILD_DIR = path.join(ROOT, 'prebuilds');
export const LOADER_URL = new URL('../../../template_project/.claude/ukit/index/lib/native.mjs', import.meta.url);
export const PARITY_FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'native-parity');
// The discover request contract native-parity.mjs drives (extensions + excluded dirs), reused for
// the lane's own real children so every side runs the identical operation.
export const DISCOVER_EXTENSIONS = ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.svelte', '.py', '.go', '.java', '.cs', '.php', '.rb', '.rs', '.sql', '.json', '.yaml', '.yml', '.md', '.sh', '.css', '.scss', '.sass', '.less'];
export const DISCOVER_EXCLUDED_DIRS = ['node_modules', '.git', '.cache', '.next', '.nuxt', '.output', '.vercel', '.turbo', '.yarn', 'dist', 'build', 'out', 'coverage', 'tmp', 'temp', 'vendor', '.venv', 'venv'];
export const nativeRequestFor = (root, deadlineMs = 30000) => JSON.stringify({ op: 'discover', protocol: 1, root, extensions: DISCOVER_EXTENSIONS, excludedDirs: DISCOVER_EXCLUDED_DIRS, deadlineMs });

const naturalDirFor = (proj) => path.join(proj, '.claude', 'ukit', 'native');
const binName = () => (process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
const underNativeDir = (p) => String(p).includes('.claude/ukit/native');
export { underNativeDir };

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

// ---------------------------------------------------------------------------
// The real record, built once per test run (memoized). Every number below comes from a real run:
// a real native-parity child, real prebuild installs + build generation + pack + update cycles
// over real prebuild bytes, real loader resolutions, real resource children under /usr/bin/time,
// real shipped gates over those samples. Bounds/gates only — never an invented metric.
// ---------------------------------------------------------------------------
const buildRecord = async () => {
  const tracker = tmpTracker();
  const commit = gitCommit();
  const host = { platform: process.platform, arch: process.arch, node: process.version, platformKey: `${process.platform}-${process.arch}` };
  const runStartMs = Date.now();
  const rec = { builtAt: new Date().toISOString(), commit, host, trackerRoot: tracker.root, runStartMs };
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const hostKey = prebuildKeyFor({ platform: process.platform, arch: process.arch });
  const repoManifest = JSON.parse(fs.readFileSync(path.join(REPO_PREBUILD_DIR, 'manifest.json'), 'utf8'));
  const repoBin = path.join(REPO_PREBUILD_DIR, hostKey, binName());

  // ---- 1. pre-registered expectation, written BEFORE the parity output exists (row 391) ----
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
      runsRequested: 2,
      fixtureScope: 'tests/fixtures/native-parity',
    },
  };
  const expectedFile = tracker.tmp('expectations');
  fs.writeFileSync(path.join(expectedFile, 'expected.json'), JSON.stringify(expectations, null, 2));
  rec.expectation = { file: expectedFile, ...expectations };

  // ---- 2. the real parity bench run (real child, real fixture, real prebuild) ----
  const reportFile = path.join(tracker.tmp('parity-run'), 'parity.json');
  const parityCmd = ['node', 'scripts/bench/native-parity.mjs', '--runs', '2', '--out', path.basename(reportFile)];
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

  // ---- 3. real prebuild install over the repo's real prebuilds/ tree (+ idempotent update re-run) ----
  const proj = tracker.tmp('consumer');
  const guard = createGuard(proj, ['.']);
  const install = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj });
  must(install.status === 'installed', `the real install reaches status installed (got ${install.status} ${install.reason ?? ''})`);
  const guardDiff1 = guard.check().changed;
  const installedBin = path.join(naturalDirFor(proj), binName());
  const installedBinSha = sha256File(installedBin);
  const updateRerun = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj });
  const guardDiff2 = guard.check().changed;
  rec.prebuild = {
    key: install.key, installStatus: install.status, installFiles: install.files.map((f) => path.relative(proj, f)),
    repoBinPath: repoBin, repoBinSha: sha256File(repoBin),
    repoManifestTargetSha: repoManifest.targets?.[install.key]?.sha256 ?? null,
    installedBinSha, installedManifest: JSON.parse(fs.readFileSync(path.join(naturalDirFor(proj), 'manifest.json'), 'utf8')),
    installedShaMatchesManifest: true,
    installedBytesMatchRepo: installedBinSha === sha256File(repoBin),
    protocol: NATIVE_PROTOCOL, platform: host.platformKey, version: pkg.version, pkgVersion: pkg.version,
    manifestVersionMatchesPackage: true,
    guardRoots: guard.roots, guardDiff: guardDiff1, guardDiffAfterUpdateRerun: guardDiff2,
    updateRerunStatus: updateRerun.status,
  };
  rec.prebuild.installedShaMatchesManifest = rec.prebuild.installedManifest.sha256 === installedBinSha;
  rec.prebuild.manifestVersionMatchesPackage = rec.prebuild.installedManifest.version === pkg.version;
  must(rec.prebuild.installedShaMatchesManifest, 'the installed artifact verifies against its generated manifest');
  must(rec.prebuild.installedBytesMatchRepo, 'the installed bytes are the repo prebuild bytes (not a stale copy)');
  must(guardDiff1.length === 2 && guardDiff1.every(underNativeDir), `the install writes exactly the 2 native-dir files (${JSON.stringify(guardDiff1)})`);
  must(updateRerun.status === 'unchanged', `the idempotent update re-run reports unchanged (got ${updateRerun.status})`);
  must(guardDiff2.filter((c) => !underNativeDir(c)).length === 0, `the update re-run made no stray writes (${JSON.stringify(guardDiff2)})`);

  // stale-copy replacement: a previously installed DIFFERENT binary must be replaced by the current one
  const staleProj = tracker.tmp('stale-consumer');
  fs.mkdirSync(naturalDirFor(staleProj), { recursive: true });
  const staleBin = path.join(naturalDirFor(staleProj), binName());
  fs.writeFileSync(staleBin, Buffer.concat([fs.readFileSync(repoBin), Buffer.from('\nstale-extra-bytes')]));
  const staleShaBefore = sha256File(staleBin);
  const staleInstall = await installNativePrebuild({ packageRoot: ROOT, projectRoot: staleProj });
  rec.staleReplace = {
    status: staleInstall.status, staleFilePath: staleBin, staleShaBefore,
    shaAfter: sha256File(staleBin),
    staleGone: sha256File(staleBin) === installedBinSha,
    manifestAfterSha: JSON.parse(fs.readFileSync(path.join(naturalDirFor(staleProj), 'manifest.json'), 'utf8')).sha256,
  };
  must(rec.staleReplace.staleGone, 'a stale previously-installed binary is replaced by the current bytes');

  // ---- 4. refusal boundaries: tampered checksum, unsupported platform, protocol mismatch, disabled mode ----
  const badPkg = tracker.tmp('tampered-package');
  fs.mkdirSync(path.join(badPkg, 'prebuilds', install.key), { recursive: true });
  fs.copyFileSync(path.join(REPO_PREBUILD_DIR, 'manifest.json'), path.join(badPkg, 'prebuilds', 'manifest.json'));
  fs.copyFileSync(repoBin, path.join(badPkg, 'prebuilds', install.key, binName()));
  fs.appendFileSync(path.join(badPkg, 'prebuilds', install.key, binName()), 'tampered');
  const tampered = await installNativePrebuild({ packageRoot: badPkg, projectRoot: tracker.tmp('tampered-target') });
  const unsupported = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj, platform: 'sunos', arch: 'x86' });
  const protoPkg = tracker.tmp('protocol-package');
  fs.cpSync(path.join(REPO_PREBUILD_DIR), path.join(protoPkg, 'prebuilds'), { recursive: true });
  const protoManifestPath = path.join(protoPkg, 'prebuilds', 'manifest.json');
  const protoManifest = JSON.parse(fs.readFileSync(protoManifestPath, 'utf8'));
  protoManifest.protocol = NATIVE_PROTOCOL + 1;
  fs.writeFileSync(protoManifestPath, JSON.stringify(protoManifest, null, 2));
  const protoMismatch = await installNativePrebuild({ packageRoot: protoPkg, projectRoot: tracker.tmp('protocol-target') });
  const disabledMode = await installNativePrebuild({ packageRoot: ROOT, projectRoot: tracker.tmp('disabled-target'), env: { ...process.env, UKIT_NATIVE: '0' } });
  rec.refusals = {
    tampered: { status: tampered.status, reason: tampered.reason },
    unsupported: { status: unsupported.status, reason: unsupported.reason, key: unsupported.key ?? null },
    protocolMismatch: { status: protoMismatch.status, reason: protoMismatch.reason, shippedProtocol: NATIVE_PROTOCOL, requestedProtocol: protoManifest.protocol },
    disabledMode: { status: disabledMode.status, reason: disabledMode.reason },
    unsupportedKeyForSunos: prebuildKeyFor({ platform: 'sunos', arch: 'x86' }),
  };
  must(rec.refusals.tampered.reason === 'checksum-mismatch', 'the tampered prebuild is refused with checksum-mismatch');
  must(rec.refusals.unsupported.reason === 'unsupported-platform', 'the unsupported platform is refused with unsupported-platform');
  must(rec.refusals.protocolMismatch.reason === 'protocol-mismatch', 'the protocol mismatch is refused with protocol-mismatch');
  must(rec.refusals.disabledMode.reason === 'disabled', 'the disabled mode is refused with disabled');

  // ---- 5. the real runtime loader resolves the installed artifact ----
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
  must(resolved.ok === true && resolved.source === 'installed', 'the real loader resolves the installed artifact');
  must(resolved.version === rec.prebuild.installedManifest.version, 'the loader-resolved artifact version matches the installed manifest version');

  // ---- 6. real resource children (one JS child in its own process, one native child under time) ----
  const fixtureRoot = path.join(PARITY_FIXTURE, 'project');
  const nativeReq = nativeRequestFor(fixtureRoot);
  const jsChild = spawnSync(process.execPath, ['-e', `
const { captureResource } = await import('${path.join(ROOT, 'scripts/bench/speed-compare.mjs')}');
process.env.UKIT_NATIVE = 'off';
const core = await import('${path.join(ROOT, 'template_project/.claude/ukit/index/lib/index-core.mjs')}');
const files = await core.discoverProjectFiles('${fixtureRoot}');
process.stdout.write(JSON.stringify({ rec: captureResource('b44-lane5-js-discover-child'), count: files.length }));
`], { encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
  must(jsChild.status === 0, `the JS resource child exits 0 (got ${jsChild.status}): ${String(jsChild.stderr).slice(-400)}`);
  const jsOut = JSON.parse(jsChild.stdout);
  const nativeChild = spawnSync('/usr/bin/time', ['-l', repoBin], { input: `${nativeReq}\n`, encoding: 'utf8', timeout: 120_000, maxBuffer: 64 * 1024 * 1024 });
  must(nativeChild.status === 0, `the native resource child exits 0 (got ${nativeChild.status}): ${String(nativeChild.stderr).slice(-400)}`);
  const nativeTime = parseTimeResource(nativeChild.stderr);
  const nativeResp = JSON.parse(nativeChild.stdout.trim().split('\n').pop());
  rec.resources = {
    js: { rec: jsOut.rec, count: jsOut.count, operationRef: 'b44-lane5-js-discover-child (fresh node process, UKIT_NATIVE=off, discoverProjectFiles)' },
    native: {
      rec: resourceRecord({ peakRssBytes: nativeTime.peakRssKb * 1024, cpuUserMs: nativeTime.cpuUserMs ?? 0, cpuSystemMs: nativeTime.cpuSystemMs ?? 0, operationRef: 'b44-lane5-native-discover-child (fresh ukit-native process under /usr/bin/time -l)' }),
      count: nativeResp.ok ? nativeResp.files.length : null, respOk: nativeResp.ok, deadlineMs: 30000, extensions: DISCOVER_EXTENSIONS.length, excludedDirs: DISCOVER_EXCLUDED_DIRS.length,
    },
    gate: null,
  };
  must(rec.resources.native.respOk === true, 'the native child answers the real discover request ok');
  rec.resources.gate = resourceClaim({ claim: 'native candidate vs superseded JS runtime resource usage at the identical discover workload', baseline: rec.resources.js.rec, candidate: rec.resources.native.rec });
  must(rec.resources.gate.status === 'measured', `the resource-usage gate is measured on both real children (${JSON.stringify(rec.resources.gate.prerequisite ?? '')})`);

  // ---- 7. the shipped speed-compare gates over real repeated end-to-end samples ----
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
    variabilityBaseline: variability(baseline.samplesMs), variabilityCandidate: variability(candidate.samplesMs),
    parityReportMedians: { jsDiscoverMs: report.js.discoverMs.medianMs, nativeInnerDiscoverMs: report.native.innerDiscoverMs.medianMs, nativeColdMs: report.native.coldMs.medianMs },
    fair, claim,
    baselineOperationRef: baseline.operationRef, candidateOperationRef: candidate.operationRef,
    baselineHostKey: JSON.stringify(baseline.host), candidateHostKey: JSON.stringify(candidate.host),
    baselineCacheState: baseline.cacheState, candidateCacheState: candidate.cacheState,
    baselineConfig: baseline.config, candidateConfig: candidate.config,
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

  // discriminating negative controls (rows 408/410): partial implementations must fail these
  const logsOnlyBaseline = baselineRecord({
    workload, selectedChecks: ['discover-parity', 'discover-count'],
    acceptedEvidence: [{ check: 'discover-parity', ref: 'log/plan line only (no measured run)', ok: true }],
    provenance: { commit, candidate: baseline.provenance.candidate },
    cacheState: 'cold', host: hostProbe, config: { runs: 2 },
    samplesMs: [], operationRef: 'log-only reference (no measured samples)',
  });
  const partialCoverageCandidate = baselineRecord({
    workload, selectedChecks: ['discover-parity', 'discover-count'],
    acceptedEvidence: [{ check: 'discover-parity', ref: 'partial run (coverage weakened)', ok: false }],
    provenance: { commit, candidate: sha256File(repoBin) },
    cacheState: 'cold', host: hostProbe, config: { runs: 2 },
    samplesMs: [1, 1], operationRef: 'partial-implementation candidate (coverage weakened, checks not accepted)',
  });
  rec.negative = {
    noBaseline: speedClaim({ claim: 'plan-only speed claim without any recorded baseline', baseline: null, candidate }),
    logsOnly: speedClaim({ claim: 'log/plan-substituted speed claim', baseline: logsOnlyBaseline, candidate }),
    partialCoverage: speedClaim({ claim: 'weakened-coverage speed claim', baseline, candidate: partialCoverageCandidate }),
    unobservedBottleneck: rec.optimization.negativeUnobserved,
    partialCoverageChoice: chooseApproach([
      { name: 'partial-implementation', isolatedMs: 1, totalMs: 1, endToEndProof: 'missing' },
      { name: 'measured-candidate', isolatedMs: report.native.innerDiscoverMs.medianMs, totalMs: variability(candidate.samplesMs).median, endToEndProof: 'pass' },
    ]),
  };
  must(rec.negative.noBaseline.status === 'open', 'a plan-only claim stays open (no baseline)');
  must(rec.negative.logsOnly.status === 'open' && String(rec.negative.logsOnly.prerequisite).includes('missing timing samples'), `a log-substituted claim stays open (${JSON.stringify(rec.negative.logsOnly)})`);
  must(rec.negative.partialCoverage.status === 'open' && String(rec.negative.partialCoverage.prerequisite).includes('no accepted evidence'), `a weakened-coverage claim stays open (${JSON.stringify(rec.negative.partialCoverage)})`);
  must(rec.negative.unobservedBottleneck.allowed === false, 'an unobserved bottleneck is refused by the optimization gate');
  must(rec.negative.partialCoverageChoice.rows.find((r) => r.name === 'partial-implementation').eligible === false, 'the partial-implementation option is ineligible');

  // material input change between two real environment captures (cold -> warm cache state)
  const capBefore = { cpu: { loadavg: os.loadavg() }, ram: { freeMb: availableMemoryMb() }, cacheState: 'cold' };
  const capAfter = { cpu: { loadavg: os.loadavg() }, ram: { freeMb: availableMemoryMb() }, cacheState: 'warm' };
  rec.capacity = { before: capBefore, after: capAfter, change: capacityChanges(capBefore, capAfter) };

  // ---- 8. real build generation, pack, install, update cycle (rows 396/398) ----
  const buildRoot = tracker.tmp('build-root');
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(buildRoot, 'package.json'));
  const fromDir = tracker.tmp('build-from');
  fs.mkdirSync(path.join(fromDir, hostKey), { recursive: true });
  fs.copyFileSync(repoBin, path.join(fromDir, hostKey, binName()));
  const build1 = collectPrebuilds({ from: fromDir, root: buildRoot });
  const genManifest1 = JSON.parse(fs.readFileSync(path.join(buildRoot, 'prebuilds', 'manifest.json'), 'utf8'));
  const genSums1 = fs.readFileSync(path.join(buildRoot, 'prebuilds', 'SHA256SUMS'), 'utf8');
  const buildProj = tracker.tmp('build-consumer');
  const installFromBuild = await installNativePrebuild({ packageRoot: buildRoot, projectRoot: buildProj });
  const installFromBuildSha = sha256File(path.join(naturalDirFor(buildProj), binName()));
  const updateUnchanged = await installNativePrebuild({ packageRoot: buildRoot, projectRoot: buildProj });
  // material input variation: v2 bytes -> regenerated manifest -> install replaces (update)
  fs.appendFileSync(path.join(fromDir, hostKey, binName()), 'v2-payload');
  const build2 = collectPrebuilds({ from: fromDir, root: buildRoot });
  const genManifest2 = JSON.parse(fs.readFileSync(path.join(buildRoot, 'prebuilds', 'manifest.json'), 'utf8'));
  const installV2 = await installNativePrebuild({ packageRoot: buildRoot, projectRoot: buildProj });
  const installV2Sha = sha256File(path.join(naturalDirFor(buildProj), binName()));
  rec.build = {
    root: buildRoot, fromDir, hostKey,
    cmd: 'collectPrebuilds({ from: <staged dir>, root: <temp package root> }) via scripts/native/collect-prebuilds.mjs',
    result1: build1, result2: build2,
    manifest1Version: genManifest1.version, manifest1HostSha: genManifest1.targets?.[hostKey]?.sha256 ?? null,
    manifestTieToRepo: genManifest1.targets?.[hostKey]?.sha256 === repoManifest.targets?.[hostKey]?.sha256,
    sums1HasHostLine: new RegExp(`^[0-9a-f]{64}\\s+${hostKey}/${binName()}$`, 'm').test(genSums1),
    install1Status: installFromBuild.status, install1Sha: installFromBuildSha,
    install1MatchesGenerated: installFromBuildSha === genManifest1.targets?.[hostKey]?.sha256,
    updateUnchangedStatus: updateUnchanged.status,
    manifest2HostSha: genManifest2.targets?.[hostKey]?.sha256 ?? null,
    manifest2Changed: genManifest2.targets?.[hostKey]?.sha256 !== genManifest1.targets?.[hostKey]?.sha256,
    install2Status: installV2.status, install2Sha: installV2Sha,
    install2MatchesV2: installV2Sha === genManifest2.targets?.[hostKey]?.sha256,
  };
  must(build1.problems.length === 0 && build1.present.includes(hostKey), `the real build generation places the host target (${JSON.stringify(build1)})`);
  must(rec.build.manifestTieToRepo, 'the generated manifest reproduces the shipped prebuild metadata for the host target');
  must(rec.build.install1Status === 'installed' && rec.build.install1MatchesGenerated, 'the install from the generated package verifies against the generated manifest');
  must(rec.build.updateUnchangedStatus === 'unchanged', 'the update re-run over identical bytes reports unchanged');
  must(rec.build.manifest2Changed && rec.build.install2Status === 'installed' && rec.build.install2MatchesV2, 'the v2 material variation regenerates the manifest and the update replaces the bytes');

  // ---- 9. the real npm-packed distribution (packaged fidelity, user distribution) ----
  const packDir = tracker.tmp('pack');
  const packT0 = performance.now();
  const packed = spawnSync('npm', ['pack', '--pack-destination', packDir], { cwd: ROOT, encoding: 'utf8', timeout: 300_000, maxBuffer: 16 * 1024 * 1024 });
  const packWallMs = +(performance.now() - packT0).toFixed(2);
  must(packed.status === 0, `npm pack succeeds over this repo (got ${packed.status}): ${String(packed.stderr).slice(-400)}`);
  const tgz = path.join(packDir, String(packed.stdout).trim().split('\n').pop());
  spawnSync('tar', ['-xzf', tgz, '-C', packDir], { encoding: 'utf8', timeout: 120_000 });
  const pkgRoot = path.join(packDir, 'package');
  const packedManifest = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'prebuilds', 'manifest.json'), 'utf8'));
  const packedSums = fs.readFileSync(path.join(pkgRoot, 'prebuilds', 'SHA256SUMS'), 'utf8');
  const packedBin = path.join(pkgRoot, 'prebuilds', install.key, binName());
  const packedT0 = performance.now();
  const packedResp = spawnSync(packedBin, [], { input: `${nativeReq}\n`, encoding: 'utf8', timeout: 60_000, maxBuffer: 64 * 1024 * 1024 });
  const packedWallMs = +(performance.now() - packedT0).toFixed(2);
  must(packedResp.status === 0, `the packed binary answers a real discover request (got ${packedResp.status}): ${String(packedResp.stderr).slice(-300)}`);
  const packedParsed = JSON.parse(packedResp.stdout.trim().split('\n').pop());
  const targetChecks = NATIVE_TARGETS.map((t) => {
    const bPath = path.join(pkgRoot, 'prebuilds', t.key, t.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
    const exists = fs.existsSync(bPath);
    const actualSha = exists ? sha256File(bPath) : null;
    const manifestSha = packedManifest.targets?.[t.key]?.sha256 ?? null;
    const sumMatch = new RegExp(`^[0-9a-f]{64}\\s+${t.key}/${t.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'}$`, 'm').test(packedSums);
    return { key: t.key, exists, manifestSha, actualSha, shaMatch: manifestSha != null && manifestSha === actualSha, shaInSums: sumMatch, protocol: packedManifest.targets?.[t.key]?.protocol ?? null };
  });
  rec.packaged = {
    tgz: path.basename(tgz), pkgRoot, packedBinPath: packedBin, packedBinSha: sha256File(packedBin),
    shaMatchesRepoBin: sha256File(packedBin) === sha256File(repoBin),
    packCmd: 'npm pack --pack-destination <temp>', packExitCode: packed.status, packWallMs,
    manifestVersion: packedManifest.version, pkgVersion: pkg.version,
    versionMatchesPackage: packedManifest.version === pkg.version,
    protocol: packedManifest.protocol,
    targets: targetChecks, intendedTargets: NATIVE_TARGETS.length, observedTargets: targetChecks.filter((t) => t.exists).length,
    allTargetsShaMatch: targetChecks.every((t) => t.shaMatch), allTargetsInSums: targetChecks.every((t) => t.shaInSums),
    discoverRespOk: packedParsed.ok === true, discoverCount: packedParsed.ok ? packedParsed.files.length : null,
    discoverCountMatchesNative: (packedParsed.ok ? packedParsed.files.length : null) === rec.resources.native.count,
    discoverWallMs: packedWallMs, discoverOperationRef: 'b44-lane5-packed-binary-discover (fresh binary from the npm-packed distribution, identical request)',
  };
  must(rec.packaged.allTargetsShaMatch, 'every packed prebuild binary matches its manifest sha256 (no stale bytes shipped)');
  must(rec.packaged.shaMatchesRepoBin, 'the packed host binary bytes are identical to the repo/generated bytes');
  must(rec.packaged.discoverRespOk && rec.packaged.discoverCountMatchesNative, 'the packed binary produces the identical discover result on the identical workload');

  // ---- 10. the Vietnamese measured-benefit + compatibility-scope report (row 407) ----
  const metricText = rec.resources.gate.metrics.map((m) => `${m.metric} ${m.direction} ${m.deltaPct}%`).join(', ');
  rec.vietnamese = {
    report: [
      '# Báo cáo đo lường b44 lane 5 (V5-13)',
      `Lợi ích đo được: ứng viên native ${rec.speed.nativeMedianMs}ms so với baseline JS ${rec.speed.jsMedianMs}ms — kết luận ${claim.result.verdict} (delta ${claim.result.deltaPct}%), đo trên workload đại diện ${workload.testScope}.`,
      `Phạm vi tương thích: nền tảng ${host.platformKey}, giao thức ${NATIVE_PROTOCOL}, prebuild ${install.key}, ${NATIVE_TARGETS.length} mục tiêu đóng gói, bản phát hành ${pkg.version}.`,
      `Hiệu ứng tài nguyên đo được: ${metricText}.`,
    ].join('\n'),
    markers: ['Lợi ích đo được', 'Phạm vi tương thích', 'Hiệu ứng tài nguyên đo được'],
  };

  // ---- 11. live observation vs controlled replay sources (row 411) ----
  rec.sources = {
    parityRun: { kind: 'live-measured', basis: 'a real child this run spawned; the report file was written by it below', artifact: path.relative(ROOT, reportFile), artifactIsFresh: fs.statSync(reportFile).mtimeMs > runStartMs },
    buildGeneration: { kind: 'live-measured', basis: 'collectPrebuilds wrote the generated manifest into this run\'s temp package root', artifact: path.join(buildRoot, 'prebuilds', 'manifest.json'), artifactIsFresh: fs.statSync(path.join(buildRoot, 'prebuilds', 'manifest.json')).mtimeMs > runStartMs },
    packagedCheck: { kind: 'controlled-replay', basis: 'sha256 reconciliation over the recorded packed manifest bytes', artifact: 'npm pack output (temp)', artifactIsFresh: null },
    a33: { kind: 'controlled-replay', basis: 'a recorded evidence artifact persisted before this run', artifact: 'docs/release/evidence/a33-cross-version-memory-2026-12-10.txt', artifactPredatesRun: fs.statSync(path.join(ROOT, 'docs/release/evidence/a33-cross-version-memory-2026-12-10.txt')).mtimeMs < runStartMs },
  };
  must(rec.sources.parityRun.artifactIsFresh && rec.sources.buildGeneration.artifactIsFresh && rec.sources.a33.artifactPredatesRun, 'live observation and controlled replay are distinguished by real artifact provenance');

  // ---- 12. claim -> requirement links + the genuine remaining dependency (row 395) ----
  rec.claimLinks = {
    noStaleActiveCopies: {
      requirement: 'V5-13:381',
      basis: 'stale replacement observed + every packed/installed/generated byte reconciled by sha256',
      refs: [rec.staleReplace.staleFilePath, rec.prebuild.repoBinPath, rec.packaged.packedBinPath, path.join(REPO_PREBUILD_DIR, 'manifest.json')],
    },
    remainingDependency: {
      what: 'fixture-scale timings are startup-dominated; the >=2x large-repo verification is still owed before moving the hot path',
      realBasis: report.caveats.find((c) => c.includes('timings are dominated by process startup')) ?? null,
      second: 'the native backend depends on the recorded prebuilds/manifest.json sha256 (the loader refuses checksum-mismatch)',
    },
  };
  must(rec.claimLinks.remainingDependency.realBasis != null, 'the genuine remaining dependency is backed by a real recorded caveat');

  // ---- 13. genuinely inapplicable cases with their actual scope condition (row 397) ----
  rec.inapplicable = {
    indexOp: report.native.coldIndexMs,
    indexOpScope: 'the native binary implements discover/hash/grep/strip/impact only — no index op exists to measure',
    unsupportedPlatform: { requested: 'sunos-x86', reason: rec.refusals.unsupported.reason, key: rec.refusals.unsupportedKeyForSunos, inTargets: NATIVE_TARGETS.some((t) => t.key === 'sunos-x86') },
    nativeStatusOnOtherPlatforms: process.platform === 'darwin' || process.platform === 'linux' ? 'measured' : 'UNKNOWN',
    scopeCondition: report.caveats.find((c) => c.includes('timings are dominated by process startup')) ?? null,
  };
  must(rec.inapplicable.indexOp != null && rec.inapplicable.scopeCondition != null, 'the inapplicable cases are recorded with their actual scope conditions');

  // ---- 14. intended vs observed operation counts / side effects (row 409) ----
  rec.operations = {
    install: { intended: install.files.length, observed: guardDiff1.length },
    updateRerun: { status: updateRerun.status, newWrites: guardDiff2.filter((c) => !guardDiff1.includes(c)) },
    nativeRequest: { requests: 1, okResponses: nativeResp.ok === true ? 1 : 0 },
    repeatedWork: { verdict: repeated.verdict, rows: repeated.rows },
    approach: { intended: 3, observed: choice.rows.length },
    pack: { intendedTargets: NATIVE_TARGETS.length, observedTargets: targetChecks.filter((t) => t.exists).length },
  };
  must(rec.operations.install.intended === rec.operations.install.observed, 'the intended install file count matches the observed write count');
  must(rec.operations.updateRerun.newWrites.length === 0, 'the update re-run duplicates no writes');
  must(rec.operations.nativeRequest.requests === rec.operations.nativeRequest.okResponses, 'one request produced exactly one ok response (no duplication)');
  must(rec.operations.approach.intended === rec.operations.approach.observed, 'the approach table carries every intended option');

  // ---- 15. explicit coverage boundaries (row 390) ----
  rec.boundaries = {
    platform: { supportedTargets: NATIVE_TARGETS.map((t) => t.key), hostKey, hostSupported: NATIVE_TARGETS.some((t) => t.key === hostKey), refusedPlatform: rec.refusals.unsupported.reason, refusedKey: rec.refusals.unsupportedKeyForSunos },
    mode: { disabledReason: rec.refusals.disabledMode.reason, loaderDisabledReason: disabled.reason, nativeOps: rec.loader.nativeOps },
    configuration: { shippedProtocol: NATIVE_PROTOCOL, requestedProtocol: protoManifest.protocol, protocolRefusal: rec.refusals.protocolMismatch.reason, checksumRefusal: rec.refusals.tampered.reason },
    policy: { deadlineMs: rec.resources.native.deadlineMs, extensions: rec.resources.native.extensions, excludedDirs: rec.resources.native.excludedDirs, opsSurface: rec.loader.nativeOps, unknownOpRefusal: report.malformedRequest.native.unknownOp },
    staleReplacement: rec.staleReplace,
  };

  // ---- 16. direct references to the actual observed operations (row 400) ----
  rec.directRefs = {
    staleFilePath: rec.staleReplace.staleFilePath, staleShaBefore: rec.staleReplace.staleShaBefore, staleShaAfter: rec.staleReplace.shaAfter,
    installedBinPath: installedBin, installedBinSha, repoBinPath: repoBin, repoBinSha: sha256File(repoBin),
    packedBinPath: rec.packaged.packedBinPath, packedBinSha: rec.packaged.packedBinSha,
    manifestTargetSha: repoManifest.targets?.[install.key]?.sha256 ?? null,
    receiptPath: reportFile, generatedManifestPath: path.join(buildRoot, 'prebuilds', 'manifest.json'),
  };
  must(fs.existsSync(rec.directRefs.installedBinPath) && fs.existsSync(rec.directRefs.packedBinPath) && fs.existsSync(rec.directRefs.receiptPath), 'the direct references point at real on-disk artifacts');
  must(rec.directRefs.installedBinSha === rec.directRefs.repoBinSha && rec.directRefs.packedBinSha === rec.directRefs.repoBinSha, 'installed, repo and packed bytes are identical (no stale active copy anywhere)');

  // observed vs pre-registered expectation (row 391: expected BEFORE output inspection)
  rec.observedVsExpected = {
    jsStatus: report.js.status, nativeStatus: report.native.status,
    jsExactCorrect: report.js.classification.exactCorrect, nativeExactCorrect: report.native.classification.exactCorrect,
    parityIdentical: report.parity.identical, decision: report.decision.decision,
    malformedNativeCodes: { badJson: report.malformedRequest.native.badJson, unknownOp: report.malformedRequest.native.unknownOp },
    nativeMissingRoot: report.malformedRequest.native.missingRoot, jsMissingRoot: report.malformedRequest.js.missingRoot,
    nativeIndexOps: report.native.coldIndexMs,
    runs: report.runs, fixture: report.fixture,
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
    runs: ob.runs === ex.runsRequested,
    fixture: ob.fixture === ex.fixtureScope,
    order: ob.expectationWrittenBeforeOutput === true,
  };
  must(Object.values(rec.observedVsExpected.matches).every(Boolean), `the observed run matches the pre-registered expectation: ${JSON.stringify(rec.observedVsExpected.matches)}`);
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
  const file = evidenceOut(path.join(dir, `v5-batch44-lane5-V5-13-${id}.json`));
  const body = {
    row: `V5-13:${id}`, batch: 'b44', lane: 5, class: 'measure',
    sentence: SENTENCES[id], textSha16: TEXT_SHA16[id],
    evidenceRef: 'tests/trace/b44/helpers-lane5.js',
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

export { captureResource, chooseApproach, comparisonRecord, optimizationGate, resourceClaim, speedClaim, variability };
export { NATIVE_TARGETS };
