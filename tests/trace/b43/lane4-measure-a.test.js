// lane4-measure-a.test.js — b43 LANE 4, rows 336-341, 345, 347, 348, 349 (V5-13 deep pool 2/3).
// MEASURE class: every row drives the real entry points named by the pool plan — the
// speed-compare gates, the npm-pack installed copy, the native-parity bench, the real
// test-batches scheduler over pytest fixtures and the A24 worker bench — and asserts the
// measured outcomes. No invented metrics.
import { it } from '../nodeTestCompat.mjs';
import {
  SENTENCES, title, assertSentence, expectRowIdentity, expectGapTie, must, HOST_ID, sha256Hex,
  gatesDrive, packDrive, nativeDrive, batchesDrive, a24Drive, writeArtifact, sc,
} from './helpers-lane4.js';

const FILE = 'tests/trace/b43/lane4-measure-a.test.js';
const art = (key, data) => writeArtifact(`v5-batch43-lane4-V5-13-${key}.json`, { item: `V5-13:${key}`, file: FILE, ...data });

// Per-file proof inventory built from a real runner receipt (fileResults is the runner's own output).
const proofInventory = (runJson, label) => Object.fromEntries(Object.entries(runJson.fileResults || {}).map(([f, r]) => [
  f,
  { status: r.failed === 0 && r.passed >= 1 && !r.collectionError && r.batchComplete ? 'done' : 'partial',
    proof: [`${label} ${f}: pytest batch receipt passed=${r.passed} failed=${r.failed} batchExit=${r.batchExit}`] },
]));

const T336 = 'driven: npm pack → extract the packed layout → byte-compare the installed gate module, verify prebuilds manifest/binary sha parity, installNativePrebuild from the INSTALLED package into a temp project and execute a real gate through the installed module';
it(title('336', SENTENCES['336'], T336), { timeout: 300_000 }, async () => {
  const key = '336';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T336);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const d = await packDrive();
  must(d.bytesEqual === true, 'the installed scripts/bench/speed-compare.mjs must be byte-identical to the source: the ordinary installed path carries the audited code');
  must(d.manifest.protocol === 1 && d.manifest.darwinArm64ShaMatch === true, `packed prebuilds manifest must carry protocol 1 and a sha256 matching the packed darwin-arm64 binary (a packaging fact invisible at source level): ${JSON.stringify(d.manifest)}`);
  must(d.installedGateRun.status === 'open' && typeof d.installedGateRun.prerequisite === 'string' && d.installedGateRun.prerequisite.length > 0, 'a real gate must execute through the INSTALLED module (caller resolution by execution, not by name)');
  must(d.installedVariability.n === 3 && d.installedVariability.status === 'stable', 'the variability gate through the installed module must measure the 3 real samples');
  must(d.install.status === 'installed' && d.install.loaderManifest.protocol === 1 && d.install.loaderShaMatch === true, 'installNativePrebuild from the installed package must install the binary and generate a loader manifest whose sha256 matches the installed bytes (adapter behavior)');
  must(d.install.loaderManifest.source === 'ukit-prebuilds' && d.install.loaderManifest.target === 'darwin-arm64', 'the loader manifest must record the real source and target (adapter metadata only visible through the installed path)');
  must(d.install2.status === 'unchanged', 'a second install into the same project must be idempotent (unchanged)');
  must(d.version === d.sourceVersion, `installed artifact version ${d.version} must equal the packaged source version ${d.sourceVersion}`);
  const p = art(key, { master: SENTENCES[key], title: t, drive: T336, ledgerStatus: ident.ledgerStatus, measured: d });
  return { artifact: p, tgz: d.tgzName };
});

const T337 = 'driven: real test-batches runs over pytest fixtures — r1 PASS receipt, material input change (broken test added) r4 FAIL, restore r5 PASS — and sc.reconcileInventories over the per-file proof inventories';
it(title('337', SENTENCES['337'], T337), { timeout: 300_000 }, async () => {
  const key = '337';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T337);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const d = await batchesDrive();
  must(d.r1.exitCode === 0 && d.r1.json.verdict === 'PASS', 'the accepted proof baseline must be a real PASS receipt');
  must(d.r4.exitCode === 1 && d.r4.json.verdict === 'FAIL', 'the corrective-change run (material input changed) must really fail');
  must(d.r5.exitCode === 0 && d.r5.json.verdict === 'PASS', 'the restored fixture must re-establish the proof');
  const inv1 = proofInventory(d.r1.json, 'run-w1');
  const inv4 = proofInventory(d.r4.json, 'run-after-corrective-change');
  const inv5 = proofInventory(d.r5.json, 'run-restored');
  must(Object.keys(inv1).length === 3, 'the baseline inventory must cover all three fixture files');
  const recChange = sc.reconcileInventories(inv1, inv4);
  const recRestore = sc.reconcileInventories(inv1, inv5);
  must(recChange.parity === false && recChange.regressed.includes('tests/test_unit_a.py'), `the material input change must be reevaluated — reconcileInventories must flag the invalidated proof (got ${JSON.stringify(recChange)})`);
  must(recRestore.parity === true && recRestore.regressed.length === 0, 'after restore the superseding proof must match the original inventory (parity)');
  art(key, { master: SENTENCES[key], title: t, drive: T337, ledgerStatus: ident.ledgerStatus, measured: { exitCodes: { r1: d.r1.exitCode, r4: d.r4.exitCode, r5: d.r5.exitCode }, r4FailedIds: d.r4.json.failedIds, reconcile: { afterChange: recChange, afterRestore: recRestore } } });
});

const T338 = 'driven: sc.speedClaim / sc.comparisonRow without any baseline (open + named prerequisite) vs the same gates fed the real measured sha-chain sides (measured verdict from the runs)';
it(title('338', SENTENCES['338'], T338), { timeout: 300_000 }, async () => {
  const key = '338';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T338);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const g = await gatesDrive();
  must(g.openClaim.status === 'open' && g.openClaim.prerequisite === 'capture a comparable baseline for the same workload', 'a claimed effect without a real baseline must stay open with its named prerequisite');
  must(g.openRow.status === 'open' && g.openRow.baseline.value === sc.UNKNOWN && g.openRow.candidate.value === sc.UNKNOWN, 'a comparison row without observed sides must stay open (UNKNOWN, not 0)');
  must(g.timeClaim.status === 'measured' && ['faster', 'slower', 'equal'].includes(g.timeClaim.result.verdict) && Number.isFinite(g.timeClaim.result.deltaPct), `with the real measured sides the same claim must become measured with the real verdict (got ${JSON.stringify(g.timeClaim)})`);
  must(g.row.status === 'measured' && Number.isFinite(g.row.baseline.value) && Number.isFinite(g.row.candidate.value), 'the fed comparison row must be measured with the real elapsed values');
  art(key, { master: SENTENCES[key], title: t, drive: T338, ledgerStatus: ident.ledgerStatus, measured: { openClaim: g.openClaim, openRow: g.openRow, measuredClaim: g.timeClaim, measuredRow: g.row } });
});

const T339 = 'driven: real test-batches run of the fail fixture (r3) — verdict/exit/failedIds/counts/batchDetail/fileResults diagnostics from the actual receipt';
it(title('339', SENTENCES['339'], T339), { timeout: 300_000 }, async () => {
  const key = '339';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T339);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const d = await batchesDrive();
  const j = d.r3.json;
  must(d.r3.exitCode === 1 && j.verdict === 'FAIL' && j.exitCode === 1, 'the failing suite must surface a real FAIL receipt (exit code 1)');
  must(j.counts.failed === 1 && j.counts.passed === 4 && j.reported === 5, `the receipt counts must match the executed cases (got ${JSON.stringify(j.counts)})`);
  must(Array.isArray(j.failedIds) && j.failedIds.length === 1 && String(j.failedIds[0]).includes('test_b2_fail'), `the user-facing failedIds must name the exact failing case (got ${JSON.stringify(j.failedIds)})`);
  must(j.fileResults['tests/test_unit_b.py'] && j.fileResults['tests/test_unit_b.py'].failed === 1 && j.fileResults['tests/test_unit_b.py'].batchExit === 1, 'the per-file diagnostic must attribute the failure to the right file and batch exit');
  must(j.fileErrors.length === 0 && j.unaccounted.length === 0 && j.unaccountedFiles.length === 0 && j.batchDetail.every((b) => b.complete === true), 'the failure must be a clean test failure: no infra errors, nothing unaccounted, every batch ran to completion');
  art(key, { master: SENTENCES[key], title: t, drive: T339, ledgerStatus: ident.ledgerStatus, measured: { verdict: j.verdict, exitCode: d.r3.exitCode, counts: j.counts, failedIds: j.failedIds, fileResults: j.fileResults, batchDetail: j.batchDetail } });
});

const T340 = 'driven: real test-batches run r1 of the pytest fixture — pytest adapter runtime boundary (fresh batch processes), isolation policy, workers/timeout policy, real batch telemetry';
it(title('340', SENTENCES['340'], T340), { timeout: 300_000 }, async () => {
  const key = '340';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T340);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const d = await batchesDrive();
  const j = d.r1.json;
  must(j.framework === 'pytest', 'the real runner must select the pytest adapter (supported runtime boundary)');
  must(j.isolationPolicy && j.isolationPolicy.mode === 'fresh-process-batch', `the run must record its real isolation policy (got ${JSON.stringify(j.isolationPolicy)})`);
  must(j.workers === 1, 'the --workers 1 policy must be honored by the actual scheduler');
  must(d.r1.cmd.includes('--timeout-ms 120000') && d.r1.cmd.includes('--framework pytest'), 'the intended fixture policy must be present in the exact executed command');
  must(j.batchDetail.length >= 1 && j.batchDetail.every((b) => b.files >= 1 && b.cases >= 3 && Number.isFinite(b.durationMs) && Number.isFinite(b.peakMb) && typeof b.peakSource === 'string' && b.peakSource.length > 0 && b.complete === true), 'every batch must show real subprocess telemetry (files/cases/duration/peak RSS + its real source, complete)');
  must(j.counts.passed === 4 && j.failedIds.length === 0 && j.unaccounted.length === 0, 'all four real cases must pass through the runtime boundary');
  must(Object.keys(j.fileResults).length === 3 && Object.values(j.fileResults).every((r) => r.batchExit === 0 && r.batchComplete), 'all three fixture files must be executed and accounted');
  art(key, { master: SENTENCES[key], title: t, drive: T340, ledgerStatus: ident.ledgerStatus, measured: { framework: j.framework, isolationPolicy: j.isolationPolicy, workers: j.workers, command: d.r1.cmd, batchDetail: j.batchDetail, counts: j.counts, fileResults: j.fileResults } });
});

const T341 = 'driven: /usr/bin/time -l wrapped full-suite sides (workers 1 ×2, workers 2 ×2) + the three-gate comparisonRecord over the measured sha-chain sides + the native-parity peak RSS report';
it(title('341', SENTENCES['341'], T341), { timeout: 300_000 }, async () => {
  const key = '341';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T341);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const d = await batchesDrive();
  const g = await gatesDrive();
  const n = await nativeDrive();
  const [t1a, t1b] = d.timed.w1;
  must(t1a.timed.source === '/usr/bin/time -l' && Number.isFinite(t1a.timed.realSec) && t1a.timed.peakRssBytes > 0, `the full-suite side must carry real elapsed + peak RSS from /usr/bin/time (got ${JSON.stringify(t1a.timed)})`);
  must(t1b.timed.source === '/usr/bin/time -l' && t1b.timed.peakRssBytes > 0, 'the repeat side must also carry real resource numbers');
  const suiteRec = (run) => sc.baselineRecord({
    workload: { command: run.cmd, testScope: 'b43 lane4 full-suite side (real test-batches scheduler over the pytest fixture)', inputFixture: 'temp pytest fixture: 3 files / 4 cases', outputObligations: ['PASS verdict with exit code 0 and every file batch accounted'] },
    selectedChecks: ['suite-verdict-pass'],
    acceptedEvidence: [{ check: 'suite-verdict-pass', ref: run.label, ok: run.exitCode === 0 && run.json.verdict === 'PASS' }],
    provenance: { commit: d.environment.commit, candidate: sha256Hex(`${run.label}:${run.cmd}`) },
    cacheState: 'warm', host: d.environment.host, config: 'workers=1; timeout-ms=120000; framework=pytest',
    authorizations: ['b43-lane4-measure'], releaseCriteria: ['verdict PASS', 'exit code 0'],
    samplesMs: [run.wallMs], operationRef: `${run.label}: ${run.cmd}`,
  });
  const timeClaim = sc.speedClaim({ claim: 'b43 lane4 full-suite elapsed time, same-configuration repeats', baseline: suiteRec(t1a), candidate: suiteRec(t1b) });
  must(timeClaim.status === 'measured' && ['faster', 'slower', 'equal'].includes(timeClaim.result.verdict), `equivalent full-suite repeats must yield a measured elapsed verdict (got ${JSON.stringify(timeClaim)})`);
  const rr = (run, ref) => sc.resourceRecord({ peakRssBytes: run.timed.peakRssBytes, cpuUserMs: run.timed.userSec * 1000, cpuSystemMs: run.timed.sysSec * 1000, operationRef: ref });
  const resClaim = sc.resourceClaim({ claim: 'b43 lane4 full-suite resource usage (peak RSS + CPU time via /usr/bin/time)', baseline: rr(t1a, `timed-w1-a: ${t1a.cmd}`), candidate: rr(t1b, `timed-w1-b: ${t1b.cmd}`) });
  must(resClaim.status === 'measured' && resClaim.metrics.every((m) => Number.isFinite(m.baseline) && Number.isFinite(m.candidate)), 'the resource claim must be measured from the real /usr/bin/time numbers');
  must(g.record.complete === true && g.record.gates.elapsedTime.status === 'measured' && g.record.gates.resourceUsage.status === 'measured' && g.record.gates.repeatedWork.status === 'measured', 'the lane comparisonRecord must be complete: all three gates measured on real sides');
  const nr = n.report;
  must(nr.js.status === 'measured' && nr.js.peakRssKb?.childProcess > 0, 'the parity bench must measure real JS peak RSS');
  must(nr.native.status === 'measured' && Number.isFinite(nr.native.coldMs?.medianMs) && nr.native.coldMs.medianMs > 0 && nr.native.peakRssKb?.value > 0, `the parity bench must measure real native cold time and peak RSS (got ${JSON.stringify({ status: nr.native?.status, coldMs: nr.native?.coldMs, peakRssKb: nr.native?.peakRssKb })})`);
  must(Array.isArray(nr.caveats) && nr.caveats.length >= 3, 'the parity bench must record its real caveats');
  art(key, { master: SENTENCES[key], title: t, drive: T341, ledgerStatus: ident.ledgerStatus, measured: { timed: { w1: [t1a.timed, t1b.timed], w2: d.timed.w2.map((x) => x.timed) }, timeClaim, resClaim, comparisonRecord: g.record, native: { jsStatus: nr.js.status, jsPeakRssKb: nr.js.peakRssKb, nativeStatus: nr.native.status, nativeColdMs: nr.native.coldMs, nativePeakRssKb: nr.native.peakRssKb } } });
});

const T345 = 'driven: measured sha-chain sides in their own child processes — wallMs + per-stage timings, child-side peak RSS/CPU, independent wall-clock cross-check, fairComparison equivalence and in-process captureResource monotonicity';
it(title('345', SENTENCES['345'], T345), { timeout: 300_000 }, async () => {
  const key = '345';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T345);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const g = await gatesDrive();
  must(g.digestOk.base && g.digestOk.cand, 'every measured side must reproduce its digest in a second process (real end-to-end proof)');
  must(Number.isFinite(g.baseRecs[0].wallMs) && g.baseRecs[0].wallMs > 0 && Number.isFinite(g.candRecs[0].wallMs) && g.candRecs[0].wallMs > 0, 'elapsed time must be measured on both sides');
  must(g.baseRecs[0].resource.peakRssBytes > 0 && Number.isFinite(g.baseRecs[0].resource.cpuUserMs) && g.candRecs[0].resource.peakRssBytes > 0, 'peak resources must be measured by the sides themselves (process.resourceUsage in the measured child)');
  must(g.clockAgree.agree === true, `the monotonic-clock elapsed must agree with the independent wall-clock observation (got ${JSON.stringify(g.clockAgree)})`);
  must(g.fair.fair === true && Array.isArray(g.fair.reasons) && g.fair.reasons.length === 0, `the two sides must be equivalent under the real fairness gate (got ${JSON.stringify(g.fair)})`);
  must(typeof g.capacity.changed === 'boolean' && Array.isArray(g.capacity.changes), 'the capacity snapshot must be a real recorded observation');
  must(g.monotonicRss.monotonic === true, 'in-process captureResource must show the real process-lifetime RSS monotonicity');
  must(g.stageTrace.readMs >= 0 && g.stageTrace.hashMs >= 0 && ['fixture-file-read', 'sha256-rounds'].includes(g.stageTrace.bottleneck), 'the per-stage trace must be measured (read vs hash timings name the real bottleneck)');
  art(key, { master: SENTENCES[key], title: t, drive: T345, ledgerStatus: ident.ledgerStatus, measured: { baseWallMs: g.baseRecs.map((r) => r.wallMs), candWallMs: g.candRecs.map((r) => r.wallMs), baseResource: g.baseRecs[0].resource, candResource: g.candRecs[0].resource, clockAgree: g.clockAgree, fair: g.fair, capacity: g.capacity, monotonicRss: g.monotonicRss, stageTrace: g.stageTrace } });
});

const T347 = 'driven: scripts/bench/v5-a24-workers.mjs --repeats 1 — the real 24-file vitest fixture through the real scheduler at 1/4/8 workers incl. failing runs and interruption seams';
it(title('347', SENTENCES['347'], T347), { timeout: 300_000 }, async () => {
  const key = '347';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T347);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const a = await a24Drive();
  const rep = a.report;
  must(String(rep.requirement || '').includes('A24'), 'the A24 bench must record its requirement');
  must(rep.expectedPassingCounts && rep.expectedPassingCounts.files === 24 && rep.expectedPassingCounts.failed === 0, `the executed scope must be the real 24-file fixture (got ${JSON.stringify(rep.expectedPassingCounts)})`);
  must(Array.isArray(rep.runs) && rep.runs.length >= 3, 'the bench must record its executed runs');
  for (const k of ['1', '4', '8']) {
    const s = rep.summaryByWorkers[k];
    must(s && s.allPass === true && Number.isFinite(s.medianWallMs) && s.medianWallMs > 0 && s.peakMbMax > 0, `workers=${k}: real passing run with measured wall/peak metrics (got ${JSON.stringify(s)})`);
    must(s.failingVerdict === 'FAIL' && s.failingExit === 1 && Array.isArray(s.failingFailedIds) && s.failingFailedIds.length === 1, `workers=${k}: the real failing run must be recorded (verdict FAIL, exit 1, one failing id)`);
  }
  must(rep.interruption && Array.isArray(rep.interruption.runs) && rep.interruption.rerun, 'the interruption seams and the rerun must be recorded');
  must(rep.bench && rep.fixture && rep.fixture.dir, 'the bench must record its identity and the real fixture directory');
  art(key, { master: SENTENCES[key], title: t, drive: T347, ledgerStatus: ident.ledgerStatus, measured: { requirement: rep.requirement, expectedPassingCounts: rep.expectedPassingCounts, summaryByWorkers: rep.summaryByWorkers, runsRecorded: rep.runs.length, interruptionRecorded: Boolean(rep.interruption && rep.interruption.rerun), fixture: rep.fixture } });
});

const T348 = 'driven: npm pack → resolved installed module paths + versions (installed package.json, prebuilds manifest, loader manifest) + execution proof through the installed module';
it(title('348', SENTENCES['348'], T348), { timeout: 300_000 }, async () => {
  const key = '348';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T348);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const d = await packDrive();
  must(d.paths.installedSpeedCompare.includes('package/scripts/bench/speed-compare.mjs') && d.paths.installedPrebuildsModule.includes('package/src/native/prebuilds.js'), `the caller resolution must be the real installed paths (got ${JSON.stringify(d.paths)})`);
  must(d.version === d.sourceVersion, `installed artifact version ${d.version} must equal the worktree package version ${d.sourceVersion}`);
  must(d.install.loaderManifest.version === d.version && d.install.loaderManifest.source === 'ukit-prebuilds' && d.install.loaderManifest.platform === 'darwin-arm64', 'the installed-consumer loader manifest must record the real artifact version/platform/source');
  must(d.installedVariability.n === 3 && d.installedGateRun.status === 'open', 'the installed gate module must actually execute (caller resolution proven by running it)');
  must(d.childCapture.peakRssBytes > 0 && Number.isFinite(d.childCapture.cpuUserMs) && d.childCapture.operationRef.includes('installed scripts/bench/speed-compare.mjs'), 'captureResource through the installed module must run in its own measured process with the installed path in its operationRef');
  art(key, { master: SENTENCES[key], title: t, drive: T348, ledgerStatus: ident.ledgerStatus, measured: { paths: d.paths, version: d.version, sourceVersion: d.sourceVersion, loaderManifest: d.install.loaderManifest, installedGateRun: d.installedGateRun, childCapture: d.childCapture } });
});

const T349 = 'driven: complete three-gate comparisonRecord from the measured sha-chain sides, bound to requirement V5-13:349 with the exact operation refs and the retained single-host + fixture-scale dependency';
it(title('349', SENTENCES['349'], T349), { timeout: 300_000 }, async () => {
  const key = '349';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T349);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const g = await gatesDrive();
  const n = await nativeDrive();
  must(g.record.kind === 'measured-comparison-record' && g.record.complete === true, 'the measured record must be complete (all three gates measured on real sides)');
  must(g.record.gates.resourceUsage.baselineRef === g.baseRec.operationRef && g.record.gates.resourceUsage.candidateRef === g.candRec.operationRef, 'the record must reference the exact observed operations');
  must(g.record.gates.repeatedWork.verdict === 'equal' && g.record.gates.repeatedWork.rows.some((r) => r.op === 'fixture-file-reread' && r.baseline === 40 && r.candidate === 40), 'the repeated-work gate must carry the real counted re-reads');
  const requirement = 'V5-13:349';
  const dependency = `single-host observation (${HOST_ID}): elapsed/RSS measured on one host only; cross-host/CI variance not observed; native-parity fixture scale: ${n.report.caveats[1]}`;
  must(dependency.includes(HOST_ID) && Array.isArray(n.report.caveats) && n.report.caveats.length >= 3, "the genuine remaining dependency must name the real host and the bench's own fixture-scale caveat");
  art(key, { master: SENTENCES[key], title: t, drive: T349, ledgerStatus: ident.ledgerStatus, measured: { requirement, record: g.record, evidenceRefs: [g.baseRec.operationRef, g.candRec.operationRef], remainingDependency: dependency, host: HOST_ID } });
});
