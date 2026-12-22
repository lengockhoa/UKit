// lane4-measure-b.test.js — b43 LANE 4, rows 350-359 (V5-13 deep pool 2/3).
// MEASURE class: every row drives the real entry points named by the pool plan — the real
// test-batches scheduler over pytest fixtures, the speed-compare gates (captureResource /
// resourceClaim / partitionByWorkload / speedClaim / fairComparison / reconcileInventories) and
// the npm-pack installed copy — and asserts the measured outcomes. No invented metrics.
import { it } from '../nodeTestCompat.mjs';
import {
  SENTENCES, title, assertSentence, expectRowIdentity, expectGapTie, must, sha256Hex,
  gatesDrive, batchesDrive, packDrive, sourceChildCapture, writeArtifact, sc, tb,
} from './helpers-lane4.js';

const FILE = 'tests/trace/b43/lane4-measure-b.test.js';
const art = (key, data) => writeArtifact(`v5-batch43-lane4-V5-13-${key}.json`, { item: `V5-13:${key}`, file: FILE, ...data });

// Per-file proof inventory built from a real runner receipt (fileResults is the runner's own output).
const proofInventory = (runJson, label) => Object.fromEntries(Object.entries(runJson.fileResults || {}).map(([f, r]) => [
  f,
  { status: r.failed === 0 && r.passed >= 1 && !r.collectionError && r.batchComplete ? 'done' : 'partial',
    proof: [`${label} ${f}: pytest batch receipt passed=${r.passed} failed=${r.failed} batchExit=${r.batchExit}`] },
]));

const T350 = 'driven: real test-batches plan + run — pytest fixture allocation (unit vs app-heavy categories), material input variation (added app-heavy file changes the plan), capability variation (--workers 1 vs 2 honored)';
it(title('350', SENTENCES['350'], T350), { timeout: 300_000 }, async () => {
  const key = '350';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T350);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const d = await batchesDrive();
  const p1 = d.plan1.json;
  const p2 = d.plan2.json;
  must(p1.verdict === 'PLANNED' && p1.exitCode === 0, 'plan mode must really plan (verdict PLANNED, exit 0)');
  must(p1.files === 3 && p1.tests === 4, `the plan must cover the real fixture selection (got files=${p1.files} tests=${p1.tests})`);
  must(Array.isArray(p1.batches) && p1.batches.length >= 1 && p1.batches.every((b) => Array.isArray(b.files) && b.files.length >= 1 && b.cases >= 1 && Array.isArray(b.categories) && b.categories.length >= 1), 'every planned batch must carry its real files/cases/categories');
  must(p1.batches.some((b) => b.categories.includes('app-heavy')) && p1.batches.some((b) => b.categories.includes('unit')), 'the real classifier must allocate the api/ file as app-heavy and the unit files as unit');
  must(tb.classifyFile('tests/api/test_api.py') === 'app-heavy' && tb.classifyFile('tests/test_unit_a.py') === 'unit', 'the real classifyFile contract must categorize the fixture paths');
  must(p2.files === 4 && p2.tests === 5 && p2.batches.some((b) => b.files.includes('tests/api/test_api_2.py')), 'the material input variation (added app-heavy file) must change the real plan');
  must(d.r1.json.workers === 1 && d.r2.json.workers === 2 && d.r2.json.verdict === 'PASS', 'the --workers capability variation must be honored by the actual scheduler on both runs');
  art(key, { master: SENTENCES[key], title: t, drive: T350, ledgerStatus: ident.ledgerStatus, measured: { plan1: { files: p1.files, tests: p1.tests, batches: p1.batches }, plan2: { files: p2.files, tests: p2.tests }, workersObserved: { r1: d.r1.json.workers, r2: d.r2.json.workers } } });
});

const T351 = 'driven: sc.captureResource before/after a real workload in-process (monotonic ru.maxRSS) + sc.resourceClaim with a missing side (open + named prerequisite)';
it(title('351', SENTENCES['351'], T351), { timeout: 300_000 }, async () => {
  const key = '351';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T351);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const g = await gatesDrive();
  must(g.monotonicRss.monotonic === true && g.monotonicRss.after.peakRssBytes >= g.monotonicRss.before.peakRssBytes, `ru.maxRSS must be process-lifetime monotonic (got ${g.monotonicRss.before.peakRssBytes}B -> ${g.monotonicRss.after.peakRssBytes}B)`);
  must(Number.isFinite(g.monotonicRss.before.peakRssBytes) && g.monotonicRss.before.operationRef.length > 0 && g.monotonicRss.after.operationRef.length > 0, 'both captures must be real records with their observed operation refs');
  const open = sc.resourceClaim({ claim: 'b43 lane4 same-process A/B resource attribution', baseline: null, candidate: null });
  must(open.status === 'open' && open.prerequisite === 'capture resource usage (peak RSS + CPU time via process.resourceUsage()) for BOTH sides', 'the genuinely inapplicable case must stay open with its actual prerequisite');
  const scope = `same-process A/B attribution is genuinely inapplicable for test resource controls: ru.maxRSS is process-lifetime monotonic (${g.monotonicRss.before.peakRssBytes}B before -> ${g.monotonicRss.after.peakRssBytes}B after on this host), so a before/after pair inside one process cannot attribute cost to one comparison side — the lane's measured sides therefore run in their own child processes`;
  art(key, { master: SENTENCES[key], title: t, drive: T351, ledgerStatus: ident.ledgerStatus, measured: { openClaim: open, monotonicRss: g.monotonicRss, scopeCondition: scope } });
});

const T352 = 'driven: the evidence artifact retains the exact executed commands, the evidence owner (host|node + commit) and the exact resulting statuses of the five real runner runs';
it(title('352', SENTENCES['352'], T352), { timeout: 300_000 }, async () => {
  const key = '352';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T352);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const d = await batchesDrive();
  const statuses = {
    'run-w1': [d.r1.exitCode, d.r1.json.verdict],
    'run-w2': [d.r2.exitCode, d.r2.json.verdict],
    'run-fail-fixture': [d.r3.exitCode, d.r3.json.verdict],
    'run-after-corrective-change': [d.r4.exitCode, d.r4.json.verdict],
    'run-restored': [d.r5.exitCode, d.r5.json.verdict],
  };
  must(JSON.stringify(Object.values(statuses).map((s) => s[0])) === '[0,0,1,1,0]', `the exact resulting exit statuses must be the real ones (got ${JSON.stringify(statuses)})`);
  must(statuses['run-w1'][1] === 'PASS' && statuses['run-w2'][1] === 'PASS' && statuses['run-fail-fixture'][1] === 'FAIL' && statuses['run-after-corrective-change'][1] === 'FAIL' && statuses['run-restored'][1] === 'PASS', 'the exact verdicts must match the real receipts');
  must(d.commands.runs.length === 5 && d.commands.runs.every((r) => r.cmd.includes('test-batches.mjs') && r.cmd.includes('--json') && r.cmd.includes('--timeout-ms 120000')), 'every retained command must be the exact executed command line');
  const env = d.environment;
  must(/^[0-9a-f]{40,}$/.test(env.commit) && env.host.length > 0 && env.node.startsWith('v'), `the evidence owner must be recorded (host ${env.host}, commit ${env.commit.slice(0, 12)}...)`);
  art(key, { master: SENTENCES[key], title: t, drive: T352, ledgerStatus: ident.ledgerStatus, measured: { statuses, commands: d.commands.runs, owner: env } });
});

const T353 = 'driven: reconcile the plan receipt (requested scope), the actual r3 receipt (verdict/exit/counts) and the executed file set before finalizing';
it(title('353', SENTENCES['353'], T353), { timeout: 300_000 }, async () => {
  const key = '353';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T353);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const d = await batchesDrive();
  const requested = [...new Set(d.plan1.json.batches.flatMap((b) => b.files))].sort();
  const actual = Object.keys(d.r3.json.fileResults).sort();
  must(requested.length === 3 && actual.length === 3 && JSON.stringify(requested) === JSON.stringify(actual), `requested scope and actual executed files must reconcile (requested ${JSON.stringify(requested)} vs actual ${JSON.stringify(actual)})`);
  const j = d.r3.json;
  must(j.verdict === 'FAIL' && j.exitCode === 1 && d.r3.exitCode === 1, 'the receipt (exit code) must match the actual result (verdict FAIL)');
  must(j.counts.failed === 1 && j.counts.passed === 4 && j.reported === 5 && j.unaccounted.length === 0 && j.unaccountedFiles.length === 0, `every requested case must be accounted in the actual result (got ${JSON.stringify(j.counts)})`);
  must(j.failedIds.length === 1 && String(j.failedIds[0]).includes('test_b2_fail'), 'the one failing case in the requested scope must be the one reported');
  art(key, { master: SENTENCES[key], title: t, drive: T353, ledgerStatus: ident.ledgerStatus, measured: { requested, actual, verdict: j.verdict, exitCode: d.r3.exitCode, counts: j.counts, failedIds: j.failedIds, unaccounted: j.unaccounted.length } });
});

const T354 = 'driven: comparisonRow values carry the exact observed operation refs (the real sha-chain commands) and the timed full-suite sides retain the exact /usr/bin/time command';
it(title('354', SENTENCES['354'], T354), { timeout: 300_000 }, async () => {
  const key = '354';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T354);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const g = await gatesDrive();
  const d = await batchesDrive();
  must(g.row.status === 'measured' && Number.isFinite(g.row.baseline.value) && Number.isFinite(g.row.candidate.value), 'the measured row must carry real finite values');
  must(g.row.baseline.operationRef === g.baseRec.operationRef && g.row.baseline.operationRef.includes('sha256-chain(rounds=40)'), `the baseline value must reference the exact observed operation (got ${g.row.baseline.operationRef})`);
  must(g.row.candidate.operationRef === g.candRec.operationRef, 'the candidate value must reference its exact observed operation');
  const t1a = d.timed.w1[0];
  must(t1a.timed.source === '/usr/bin/time -l' && t1a.cmd.includes('/usr/bin/time -l') && t1a.cmd.includes('--workers 1') && Number.isFinite(t1a.timed.realSec) && t1a.timed.peakRssBytes > 0, `the full-suite capture must retain the exact timed command + real numbers (got ${t1a.cmd})`);
  art(key, { master: SENTENCES[key], title: t, drive: T354, ledgerStatus: ident.ledgerStatus, measured: { row: g.row, timedCommand: t1a.cmd, timedParse: t1a.timed, gateRefs: { baseline: g.baseRec.operationRef, candidate: g.candRec.operationRef } } });
});

const T355 = 'driven: sc.partitionByWorkload over the real runs (same-workload included, materially different workload excluded with rationale) + plan vs executed case selection reconciliation';
it(title('355', SENTENCES['355'], T355), { timeout: 300_000 }, async () => {
  const key = '355';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T355);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const g = await gatesDrive();
  const d = await batchesDrive();
  must(g.partition.included.length === 1 && g.partition.included[0].operationRef === g.candRec.operationRef, 'only the same-workload run may be included in the comparison');
  must(g.partition.excluded.length === 1 && g.partition.excluded[0].rationale.startsWith('materially different workload: ') && g.partition.excluded[0].rationale.includes('command'), `the materially different run must be excluded with its real rationale (got ${g.partition.excluded[0].rationale})`);
  must(d.plan1.json.tests === 4 && d.r1.json.inventory.tests === 4 && d.r1.json.reported === 4 && d.r1.json.unaccounted.length === 0, `real case selection must match the executed result scope (plan ${d.plan1.json.tests} vs executed ${d.r1.json.inventory.tests}, reported ${d.r1.json.reported}, counts ${JSON.stringify(d.r1.json.counts)}, unaccounted ${JSON.stringify(d.r1.json.unaccounted)})`);
  art(key, { master: SENTENCES[key], title: t, drive: T355, ledgerStatus: ident.ledgerStatus, measured: { partition: g.partition, planTests: d.plan1.json.tests, executedTests: d.r1.json.inventory.tests, reported: d.r1.json.counts.reported, unaccounted: d.r1.json.unaccounted.length } });
});

const T356 = 'driven: r1 vs r2 result parity (identical per-file outcomes), measured wall medians for both worker settings, same-config repeats gated measured, cross-config comparison correctly refused as not fair';
it(title('356', SENTENCES['356'], T356), { timeout: 300_000 }, async () => {
  const key = '356';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T356);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const d = await batchesDrive();
  const j1 = d.r1.json;
  const j2 = d.r2.json;
  must(j1.counts.passed === 4 && j2.counts.passed === 4 && j1.failedIds.length === 0 && j2.failedIds.length === 0, 'both worker settings must produce identical case outcomes (compatibility)');
  for (const f of d.fixture.files) {
    must(j1.fileResults[f].passed === j2.fileResults[f].passed && j1.fileResults[f].failed === j2.fileResults[f].failed && j1.fileResults[f].batchComplete && j2.fileResults[f].batchComplete, `per-file behavior must match its baseline under the variation (${f})`);
  }
  const w1Median = (d.timed.w1[0].wallMs + d.timed.w1[1].wallMs) / 2;
  const w2Median = (d.timed.w2[0].wallMs + d.timed.w2[1].wallMs) / 2;
  must(Number.isFinite(w1Median) && Number.isFinite(w2Median) && w1Median > 0 && w2Median > 0, 'both measured wall medians must be real');
  const suiteRec = (run, workers) => sc.baselineRecord({
    workload: { command: run.cmd, testScope: 'b43 lane4 full-suite side (real test-batches scheduler over the pytest fixture)', inputFixture: 'temp pytest fixture: 3 files / 4 cases', outputObligations: ['PASS verdict with exit code 0 and every file batch accounted'] },
    selectedChecks: ['suite-verdict-pass'],
    acceptedEvidence: [{ check: 'suite-verdict-pass', ref: run.label, ok: run.exitCode === 0 && run.json.verdict === 'PASS' }],
    provenance: { commit: d.environment.commit, candidate: sha256Hex(`${run.label}:${run.cmd}`) },
    cacheState: 'warm', host: d.environment.host, config: `workers=${workers}; timeout-ms=120000; framework=pytest`,
    authorizations: ['b43-lane4-measure'], releaseCriteria: ['verdict PASS', 'exit code 0'],
    samplesMs: [run.wallMs], operationRef: `${run.label}: ${run.cmd}`,
  });
  const sameCfg = sc.speedClaim({ claim: 'b43 lane4 full-suite same-configuration repeats', baseline: suiteRec(d.timed.w1[0], 1), candidate: suiteRec(d.timed.w1[1], 1) });
  must(sameCfg.status === 'measured' && ['faster', 'slower', 'equal'].includes(sameCfg.result.verdict), `equivalent sides must gate to a measured verdict (got ${JSON.stringify(sameCfg)})`);
  const crossCfg = sc.fairComparison(suiteRec(d.timed.w1[0], 1), suiteRec(d.timed.w2[0], 2));
  must(crossCfg.fair === false && crossCfg.reasons.includes('workload differs'), `the cross-worker comparison must be refused as not fair (got ${JSON.stringify(crossCfg)})`);
  art(key, { master: SENTENCES[key], title: t, drive: T356, ledgerStatus: ident.ledgerStatus, measured: { countsParity: { r1: j1.counts.passed, r2: j2.counts.passed }, wallMedians: { w1: w1Median, w2: w2Median }, sameCfgClaim: sameCfg, crossCfgFairness: crossCfg } });
});

const T357 = 'driven: real error capture on the fail fixture (r3 verdict/exit/failedIds, every batch complete with error null) and real recovery after restore (r5 PASS)';
it(title('357', SENTENCES['357'], T357), { timeout: 300_000 }, async () => {
  const key = '357';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T357);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const d = await batchesDrive();
  const j3 = d.r3.json;
  must(j3.verdict === 'FAIL' && j3.exitCode === 1 && d.r3.exitCode === 1 && !d.r3.killed, 'the unreachable passing outcome must be captured as a real FAIL status (not a hang or kill)');
  must(j3.failedIds.length === 1 && String(j3.failedIds[0]).includes('test_b2_fail') && j3.counts.failed === 1, `the actual error must be captured (got ${JSON.stringify(j3.failedIds)})`);
  must(j3.batchDetail.every((b) => b.complete === true && b.error == null) && j3.fileErrors.length === 0 && j3.infraFailures.length === 0, 'the wait/infra dimension must be clean: every batch complete, no batch errors, no infra failures');
  const j5 = d.r5.json;
  must(d.r5.exitCode === 0 && j5.verdict === 'PASS' && j5.failedIds.length === 0 && j5.counts.passed === 4, 'after the corrective change is reverted the suite must reach its passing outcome (recovery)');
  art(key, { master: SENTENCES[key], title: t, drive: T357, ledgerStatus: ident.ledgerStatus, measured: { error: { verdict: j3.verdict, exitCode: d.r3.exitCode, failedIds: j3.failedIds, batchComplete: j3.batchDetail.map((b) => b.complete), fileErrors: j3.fileErrors.length, infraFailures: j3.infraFailures.length }, recovery: { verdict: j5.verdict, exitCode: d.r5.exitCode, counts: j5.counts } } });
});

const T358 = 'driven: r1 accepted proof → corrective change r4 recomputed fresh (new failing id, fileResults attributed) → sc.reconcileInventories flags the regression → restore r5 rechecked to parity';
it(title('358', SENTENCES['358'], T358), { timeout: 300_000 }, async () => {
  const key = '358';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T358);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const d = await batchesDrive();
  must(d.r1.exitCode === 0 && d.r1.json.verdict === 'PASS', 'the accepted proof must be a real PASS receipt');
  must(d.r4.exitCode === 1 && d.r4.json.verdict === 'FAIL' && String(d.r4.json.failedIds[0]).includes('test_a3_broken'), `the post-change run must be recomputed fresh, not reused (new failing id: ${JSON.stringify(d.r4.json.failedIds)})`);
  must(d.r4.json.fileResults['tests/test_unit_a.py'].failed >= 1 && d.r4.json.fileResults['tests/test_unit_a.py'].batchExit === 1, 'the invalidated proof must be attributed to the changed file by the actual runner');
  const inv1 = proofInventory(d.r1.json, 'run-w1');
  const inv4 = proofInventory(d.r4.json, 'run-after-corrective-change');
  const inv5 = proofInventory(d.r5.json, 'run-restored');
  const recChange = sc.reconcileInventories(inv1, inv4);
  must(recChange.parity === false && recChange.regressed.includes('tests/test_unit_a.py'), `the accepted proof must be flagged regressed (done → not done) after the corrective change (got ${JSON.stringify(recChange)})`);
  const recRestore = sc.reconcileInventories(inv1, inv5);
  must(d.r5.exitCode === 0 && d.r5.json.verdict === 'PASS' && recRestore.parity === true, 'the restored proof must be rechecked fresh to parity, not carried over');
  art(key, { master: SENTENCES[key], title: t, drive: T358, ledgerStatus: ident.ledgerStatus, measured: { freshFailureIds: d.r4.json.failedIds, reconcile: { afterChange: recChange, afterRestore: recRestore }, recheck: { verdict: d.r5.json.verdict, exitCode: d.r5.exitCode } } });
});

const T359 = 'driven: captureResource through the INSTALLED gate module in its own child process vs the source-module peer in its own child, plus real prebuild install adapter behavior from the installed package';
it(title('359', SENTENCES['359'], T359), { timeout: 300_000 }, async () => {
  const key = '359';
  assertSentence(key, SENTENCES[key]);
  const t = title(key, SENTENCES[key], T359);
  const ident = expectRowIdentity(key, t, FILE);
  expectGapTie(key);
  const d = await packDrive();
  must(d.childCapture.peakRssBytes > 0 && Number.isFinite(d.childCapture.cpuUserMs) && Number.isFinite(d.childCapture.cpuSystemMs) && d.childCapture.operationRef.includes('installed scripts/bench/speed-compare.mjs'), `resource controls must run through the ordinary installed path (got ${JSON.stringify(d.childCapture)})`);
  const src = await sourceChildCapture('b43-lane4 captureResource via the source scripts/bench/speed-compare.mjs (peer of the installed side)');
  must(src.peakRssBytes > 0 && src.operationRef.includes('source scripts/bench/speed-compare.mjs'), 'the source-side peer must also be a real measured child');
  const claim = sc.resourceClaim({ claim: 'b43 lane4 installed-path vs source-path captureResource', baseline: src, candidate: d.childCapture });
  must(claim.status === 'measured' && claim.metrics.every((m) => Number.isFinite(m.baseline) && Number.isFinite(m.candidate)), `the installed-path resource claim must be measured from real child captures (got ${JSON.stringify(claim)})`);
  must(d.install.status === 'installed' && d.install.loaderManifest.protocol === 1 && d.install.loaderShaMatch === true && d.install2.status === 'unchanged', 'the installed package must really install (and then leave unchanged) the prebuild adapter in a temp consumer project');
  art(key, { master: SENTENCES[key], title: t, drive: T359, ledgerStatus: ident.ledgerStatus, measured: { installedCapture: d.childCapture, sourceCapture: src, resourceClaim: claim, install: { status: d.install.status, protocol: d.install.loaderManifest.protocol, loaderShaMatch: d.install.loaderShaMatch }, install2: d.install2.status } });
});
