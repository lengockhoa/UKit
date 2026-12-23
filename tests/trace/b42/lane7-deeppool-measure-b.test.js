// @test-serial
// b42 lane 7 — file B: deep-pool continuation rows V5-15:310..379 (class=measure).
// Drives real entry points (speed-compare gates, feedback CLI, prebuilds install, native-parity
// harness, test-batches gates); every measured number comes from the real runs in helpers-lane7.js.
// One it(rowTitle(...)) prefix per row, keyed by the FULL item id.
import { describe, it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, SENTENCES, rowTitle, assertSentence, teardownLane7Drives, writeRowArtifact,
  benchSidesDrive, postEditDrive, feedbackDrive, nativeParityDrive, batchGatesDrive,
} from './helpers-lane7.js';

const expectedVerdict = (d) => (d.medians.installed < d.medians.source ? 'faster' : d.medians.installed > d.medians.source ? 'slower' : 'equal');
const expectedChosen = (d) => (d.medians.source <= d.medians.installed ? 'source' : 'installed');
const expectedDeltaPct = (d) => Math.round(((d.medians.installed - d.medians.source) / d.medians.source) * 1000) / 10;

describe('b42 lane7 file B — V5-15 deep-pool continuation (measure)', () => {
  afterEach(teardownLane7Drives);

  it(rowTitle('V5-15:310', SENTENCES['V5-15:310'], 'driven: fairComparison + compareRuns over the real bench run records, with configuration and workload mismatch refusals'), { timeout: 300_000 }, () => {
    assertSentence('V5-15:310', SENTENCES['V5-15:310']);
    const d = benchSidesDrive();
    assert.deepEqual(d.fairness.fairPair, { fair: true, reasons: [] }, 'the real adjacent implementations compare fairly');
    assert.equal(d.comparison.verdict, expectedVerdict(d), 'behavior matched to its baseline with a measured verdict');
    assert.equal(d.comparison.deltaPct, expectedDeltaPct(d));
    assert.deepEqual(d.fairness.configPair, { fair: false, reasons: ['configuration differs'] }, 'authority/scope boundary: mismatched configuration is not comparable');
    assert.deepEqual(d.fairness.workloadPair, { fair: false, reasons: ['workload differs'] }, 'optional backlog stays out of scope');
    assert.equal(d.record.complete, true);
    writeRowArtifact('V5-15:310', { fairness: d.fairness, comparison: d.comparison, recordComplete: d.record.complete });
  });

  it(rowTitle('V5-15:321', SENTENCES['V5-15:321'], 'driven: resourceClaim from real child process.resourceUsage() captures on both sides, optimizationGate negative control, and the test-batches drift guard over a real fixture'), { timeout: 300_000 }, async () => {
    assertSentence('V5-15:321', SENTENCES['V5-15:321']);
    const d = benchSidesDrive();
    const b = await batchGatesDrive();
    assert.equal(d.resource.status, 'measured', 'speed gains captured through real resource usage');
    assert.equal(d.resource.metrics.length, 3);
    for (const m of d.resource.metrics) {
      assert.ok(Number.isFinite(m.baseline) && m.baseline >= 0, m.metric + ' baseline measured');
      assert.ok(Number.isFinite(m.candidate) && m.candidate >= 0, m.metric + ' candidate measured');
      assert.ok(['lower', 'higher', 'equal'].includes(m.direction), m.metric + ' direction computed');
    }
    assert.equal(d.resourceOpen.status, 'open', 'an uncaptured resource claim stays open');
    assert.ok(String(d.resourceOpen.prerequisite).includes('for BOTH sides'));
    assert.equal(d.gates.noBaseline.allowed, false, 'negative control: plan-only optimization refused');
    assert.equal(d.gates.allowed.allowed, true, 'the real baseline allows the measured optimization');
    assert.deepEqual(b.check1.changed, ['data/a.txt created'], 'the drift guard names only my mutation');
    assert.deepEqual(b.check2.changed, ['data/a.txt created'], 'the guarded baseline keeps reporting the same drift');
    assert.equal(b.check1.changed.some((c) => c.startsWith('other/')), false, 'other workloads are preserved (no drift in the untouched root)');
    writeRowArtifact('V5-15:321', { resource: d.resource, resourceOpen: d.resourceOpen, gates: { noBaseline: d.gates.noBaseline, allowed: d.gates.allowed }, guard: { check1: b.check1, check2: b.check2 } });
  });

  it(rowTitle('V5-15:326', SENTENCES['V5-15:326'], 'driven: comparisonRecord over the real bench children with captureResource metrics from both sides plus a live parent captureResource'), { timeout: 300_000 }, () => {
    assertSentence('V5-15:326', SENTENCES['V5-15:326']);
    const d = benchSidesDrive();
    assert.equal(d.record.complete, true, 'elapsed + resource + repeated-work gates all measured');
    assert.ok(d.record.gates.elapsedTime.result.baselineMs > 0, 'real elapsed baseline');
    assert.ok(d.record.gates.elapsedTime.result.candidateMs > 0, 'real elapsed candidate');
    assert.equal(d.record.gates.resourceUsage.status, 'measured');
    assert.ok(d.liveCapture.peakRssBytes > 0, 'live parent captureResource measured real peak RSS');
    assert.ok(Number.isFinite(d.liveCapture.cpuUserMs) && d.liveCapture.cpuUserMs >= 0);
    assert.equal(d.variabilitySource.n, 2);
    assert.ok(Number.isFinite(d.variabilitySource.spreadPct), 'real spread over the repeated runs');
    writeRowArtifact('V5-15:326', { record: { complete: d.record.complete, elapsedTime: d.record.gates.elapsedTime.result, resourceMetrics: d.resource.metrics, repeatedWorkTotals: d.record.gates.repeatedWork.totals }, liveCapture: d.liveCapture, variabilitySource: d.variabilitySource, medians: d.medians });
  });

  it(rowTitle('V5-15:330', SENTENCES['V5-15:330'], 'driven: speedClaim receipt vs the real measured medians, reconcileInventories parity, and partitionByWorkload scope on the real run records'), { timeout: 300_000 }, () => {
    assertSentence('V5-15:330', SENTENCES['V5-15:330']);
    const d = benchSidesDrive();
    assert.equal(d.time.status, 'measured', 'the receipt (claim) carries a measured result');
    assert.equal(d.time.result.deltaPct, expectedDeltaPct(d), 'actual result matches the recorded samples');
    assert.equal(d.time.result.baselineRef, d.records.source.operationRef, 'receipt references the actual observed operation');
    assert.equal(d.inventories.parity, true);
    assert.deepEqual(d.inventories.added, []);
    assert.deepEqual(d.inventories.lost, []);
    assert.equal(d.partition.included.length, 2, 'requested scope = the two comparable runs');
    assert.equal(d.record.complete, true);
    writeRowArtifact('V5-15:330', { time: d.time, inventories: { parity: d.inventories.parity, added: d.inventories.added, lost: d.inventories.lost }, partition: { included: d.partition.included.map((r) => r.operationRef), excluded: d.partition.excluded }, recordComplete: d.record.complete });
  });

  it(rowTitle('V5-15:331', SENTENCES['V5-15:331'], 'driven: comparisonRecord gate refs (elapsedTime result, resourceUsage, repeatedWork) bound to the real bench operationRefs'), { timeout: 300_000 }, () => {
    assertSentence('V5-15:331', SENTENCES['V5-15:331']);
    const d = benchSidesDrive();
    assert.equal(d.record.gates.elapsedTime.status, 'measured');
    assert.equal(d.record.gates.elapsedTime.result.baselineRef, d.records.source.operationRef);
    assert.equal(d.record.gates.elapsedTime.result.candidateRef, d.records.installed.operationRef);
    assert.equal(d.record.gates.resourceUsage.status, 'measured');
    assert.equal(d.record.gates.resourceUsage.baselineRef, d.records.source.operationRef);
    assert.equal(d.record.gates.resourceUsage.candidateRef, d.records.installed.operationRef);
    assert.equal(d.record.gates.repeatedWork.status, 'measured');
    assert.equal(d.record.gates.repeatedWork.baselineRef, d.records.source.operationRef);
    assert.equal(d.record.gates.repeatedWork.candidateRef, d.records.installed.operationRef);
    assert.ok(d.record.gates.repeatedWork.rows.length >= 2, 'real repeated-work rows');
    assert.equal(d.record.gates.repeatedWork.totals.baseline, d.record.gates.repeatedWork.totals.candidate, 'same deterministic work on both sides');
    writeRowArtifact('V5-15:331', {
      operationRefs: { source: d.records.source.operationRef, installed: d.records.installed.operationRef },
      gates: {
        elapsedTime: d.record.gates.elapsedTime.result,
        resourceUsage: { baselineRef: d.record.gates.resourceUsage.baselineRef, candidateRef: d.record.gates.resourceUsage.candidateRef },
        repeatedWork: { rows: d.record.gates.repeatedWork.rows, totals: d.record.gates.repeatedWork.totals, baselineRef: d.record.gates.repeatedWork.baselineRef, candidateRef: d.record.gates.repeatedWork.candidateRef },
      },
    });
  });

  it(rowTitle('V5-15:332', SENTENCES['V5-15:332'], 'driven: chooseApproach case selection over the real measured medians, partitionByWorkload exclusion rationale, and the open unmeasured claim'), { timeout: 300_000 }, () => {
    assertSentence('V5-15:332', SENTENCES['V5-15:332']);
    const d = benchSidesDrive();
    assert.equal(d.choice.rows.length, 3);
    const planRow = d.choice.rows.find((r) => r.name === 'plan-only-unmeasured-rewrite');
    assert.equal(planRow.eligible, false);
    assert.ok(planRow.why.includes('end-to-end proof missing'));
    assert.ok(planRow.why.includes('total elapsed time not measured'));
    assert.ok(d.choice.looksFasterButLost.includes('plan-only-unmeasured-rewrite'));
    assert.equal(d.choice.chosen, expectedChosen(d), 'result scope bound to the measured options');
    assert.equal(d.partition.excluded.length, 1);
    assert.equal(d.partition.excluded[0].rationale, 'materially different workload: command');
    assert.equal(d.variabilityInstalled.n, 2);
    assert.equal(d.openClaim.status, 'open', 'an unmeasured claim is inspected, never called verified');
    writeRowArtifact('V5-15:332', { choice: d.choice, partition: { included: d.partition.included.map((r) => r.operationRef), excluded: d.partition.excluded }, variabilityInstalled: d.variabilityInstalled, openClaim: d.openClaim });
  });

  it(rowTitle('V5-15:333', SENTENCES['V5-15:333'], 'driven: buildInventory/planBatches/verifyPlan over the two real lane test files, benchReuseDecision on real measured samples, parseTimeRss over /usr/bin/time, and the real memory probe'), { timeout: 300_000 }, async () => {
    assertSentence('V5-15:333', SENTENCES['V5-15:333']);
    const b = await batchGatesDrive();
    assert.deepEqual(b.planCheck, { missing: [], duplicated: [], extra: [] }, 'both real lane files planned on the authorized runner');
    const planned = b.batches.flatMap((x) => x.files ?? []).sort();
    assert.deepEqual(planned, b.rels.slice().sort());
    assert.equal(Object.values(b.categories).every((c) => c === 'unit'), true, 'real classification of both runner files');
    assert.equal(b.reuseMeasured.persistentReuse, false, 'reuse decision recomputed from the real measured samples');
    assert.equal(b.reuseMeasured.bestBatchMs, Math.min(...b.batchMs));
    assert.equal(b.reuseMeasured.bestReuseMs, Math.min(...b.batchMs));
    assert.equal(b.reuseMeasured.speedupVsBatch, 1);
    assert.ok(String(b.reuseMeasured.reason).includes('not >=20% faster'));
    assert.equal(b.reuseUnmeasured.persistentReuse, false, 'unmeasured reuse mode is refused');
    assert.equal(b.reuseUnmeasured.bestReuseMs, null);
    assert.ok(String(b.reuseUnmeasured.reason).includes('no comparable measurement'));
    assert.ok(Number.isFinite(b.rssKb) && b.rssKb > 0, 'parseTimeRss over a real /usr/bin/time run');
    assert.equal(b.memory.ok, true, 'real memory probe allows the run');
    assert.ok(Number.isFinite(b.memory.waitedMs) && b.memory.waitedMs >= 0);
    writeRowArtifact('V5-15:333', { planCheck: b.planCheck, categories: b.categories, batches: b.batches, batchMs: b.batchMs, reuseMeasured: b.reuseMeasured, reuseUnmeasured: b.reuseUnmeasured, rssKb: b.rssKb, memory: b.memory, freeMb: b.freeMb });
  });

  it(rowTitle('V5-15:336', SENTENCES['V5-15:336'], 'driven: npm pack → installed copy executed by the installed bench child, plus installNativePrebuild through the packed package with sha256-verified adapter manifest'), { timeout: 300_000 }, async () => {
    assertSentence('V5-15:336', SENTENCES['V5-15:336']);
    const d = benchSidesDrive();
    const np = await nativeParityDrive();
    assert.ok(d.installed.packMs > 0, 'npm pack really ran');
    assert.ok(d.installed.pkg.endsWith('package'), 'the ordinary installed path is the unpacked npm pack tarball');
    assert.equal(d.installed.version, JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version, 'same version as the source package');
    assert.equal(d.installed.coreShipped, true, 'the packed copy ships the index core');
    assert.equal(d.installed.prebuildsShipped, true, 'the packed copy ships the prebuilds');
    assert.equal(d.samples.i0.core, d.installed.coreInstalled, 'the installed bench child really executed the packed copy');
    assert.equal(np.install.status, 'installed', 'source prebuild installs through the real helper');
    assert.equal(np.installPkg.status, 'installed', 'the packed package installs its prebuild adapter too');
    assert.equal(np.installPkg.key, 'darwin-arm64');
    assert.equal(np.pkgManifest.protocol, 1);
    assert.equal(np.pkgManifest.platform, np.installPkg.key);
    assert.equal(np.pkgManifest.sha256, np.pkgBinSha, 'adapter manifest sha256 verified against the real binary bytes');
    writeRowArtifact('V5-15:336', { installed: { version: d.installed.version, packMs: d.installed.packMs, coreShipped: d.installed.coreShipped, prebuildsShipped: d.installed.prebuildsShipped }, installedChildCore: d.samples.i0.core, install: { status: np.install.status, key: np.install.key }, installPkg: { status: np.installPkg.status, key: np.installPkg.key }, pkgManifest: np.pkgManifest, pkgBinSha: np.pkgBinSha });
  });

  it(rowTitle('V5-15:356', SENTENCES['V5-15:356'], 'driven: real verifyPostEdit Safe Patch delta gate (LCS changedLines/hunks) on changed + untouched files, with a measured speedClaim over the recorded verify spans'), { timeout: 300_000 }, async () => {
    assertSentence('V5-15:356', SENTENCES['V5-15:356']);
    const p = await postEditDrive();
    assert.equal(p.keepCold.status, 'ok', 'precise read+edit verified through the real Safe Patch gate');
    assert.equal(p.keepCold.delta.changedLines, 3, 'real LCS delta for the precise edit');
    assert.equal(p.keepCold.delta.hunkCount, 1);
    assert.equal(p.keepCold.delta.algorithm, 'lcs');
    assert.equal(p.keepCold.message, "OK: 'src/keep.js' delta changedLines=3, hunks=1.");
    assert.ok(Number.isFinite(p.keepColdMs) && p.keepColdMs > 0, 'real verify span for the changed file');
    assert.ok(Number.isFinite(p.otherWarmMs) && p.otherWarmMs > 0, 'real verify span for the untouched file');
    assert.equal(p.time.status, 'measured', 'measured comparison over the recorded verify spans');
    assert.ok(['faster', 'slower', 'equal'].includes(p.time.result.verdict));
    const expected = Math.round(((p.medians.untouched - p.medians.changed) / p.medians.changed) * 1000) / 10;
    assert.equal(p.time.result.deltaPct, expected);
    writeRowArtifact('V5-15:356', { keepCold: p.keepCold, keepColdMs: p.keepColdMs, otherWarm: { status: p.otherWarm.status, delta: p.otherWarm.delta }, otherWarmMs: p.otherWarmMs, time: p.time, medians: p.medians });
  });

  it(rowTitle('V5-15:379', SENTENCES['V5-15:379'], 'driven: real runFeedback manual-label capture, --list ledger audit, unknown-flag usage/exit contract, and a measured speedClaim over the recorded write spans'), { timeout: 300_000 }, async () => {
    assertSentence('V5-15:379', SENTENCES['V5-15:379']);
    const f = await feedbackDrive();
    assert.equal(f.rows.length, 2, 'two real decision-outcome records captured');
    assert.equal(f.rows[0].text, 'wrong route picked');
    assert.equal(f.rows[0].targetFile, 'src/a.js');
    assert.equal(f.rows[0].sessionId, 'sess-b42-lane7', 'current scope: session envelope from the real env');
    assert.equal(f.rows[1].text, 'second label');
    assert.equal(f.rows[1].sessionId, 'sess-b42-lane7');
    assert.ok(f.rows[0].ts <= f.rows[1].ts);
    assert.equal(f.first.o[0], 'feedback recorded');
    assert.equal(f.second.o[0], 'feedback recorded');
    assert.equal(f.list.o[0], 'feedback-events');
    assert.ok(f.list.o.some((l) => l.includes('audit rows:')), 'ledger audit printed');
    assert.ok(f.list.o.some((l) => l.includes('user-correction: 2')), 'both decision outcomes recorded in the ledger');
    assert.equal(f.usage.e[0], 'Unknown flag: --bogus-flag');
    assert.ok(f.usage.e.some((l) => l.startsWith('Usage: ukit feedback')));
    assert.equal(f.usageExitCode, 1, 'permissions boundary: unknown flag exits 1');
    assert.equal(f.time.status, 'measured', 'measured comparison of the two identical write spans');
    assert.ok(f.writeMs > 0 && f.write2Ms > 0);
    const expected = Math.round(((f.medians.secondWrite - f.medians.firstWrite) / f.medians.firstWrite) * 1000) / 10;
    assert.equal(f.time.result.deltaPct, expected);
    writeRowArtifact('V5-15:379', { rows: f.rows, list: f.list.o, usage: f.usage.e, usageExitCode: f.usageExitCode, writeMs: f.writeMs, write2Ms: f.write2Ms, time: f.time, medians: f.medians });
  });
});
