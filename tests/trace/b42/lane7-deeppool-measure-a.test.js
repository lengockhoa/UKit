// @test-serial
// b42 lane 7 — file A: deep-pool continuation rows V5-13:297..312 (class=measure).
// Drives real entry points (speed-compare gates, npm pack → installed copy children, Safe Patch
// post-edit gate, native-parity harness); every measured number comes from the real runs in
// helpers-lane7.js. One it(rowTitle(...)) prefix per row, keyed by the FULL item id.
import { describe, it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, SENTENCES, rowTitle, assertSentence, teardownLane7Drives, writeRowArtifact,
  benchSidesDrive, postEditDrive, nativeParityDrive,
} from './helpers-lane7.js';

const expectedVerdict = (d) => (d.medians.installed < d.medians.source ? 'faster' : d.medians.installed > d.medians.source ? 'slower' : 'equal');
const expectedChosen = (d) => (d.medians.source <= d.medians.installed ? 'source' : 'installed');
const expectedDeltaPct = (d) => Math.round(((d.medians.installed - d.medians.source) / d.medians.source) * 1000) / 10;

describe('b42 lane7 file A — V5-13 deep-pool continuation (measure)', () => {
  afterEach(teardownLane7Drives);

  it(rowTitle('V5-13:297', SENTENCES['V5-13:297'], 'driven: speed-compare bench children (source + npm-packed installed copy) over an 18-file fixture with a one-line material input change, plus the real Safe Patch post-edit delta gate'), { timeout: 300_000 }, async () => {
    assertSentence('V5-13:297', SENTENCES['V5-13:297']);
    const d = benchSidesDrive();
    const p = await postEditDrive();
    assert.deepEqual(d.mutation.source.changed, ['src/s003.js'], 'the material input change alters exactly the mutated slot');
    assert.equal(d.mutation.source.unaffectedUnchanged, true, 'every unaffected slot keeps its output');
    assert.equal(d.digestParity, true, 'unaffected state digests identically across repeated runs and both sides');
    assert.equal(p.keepCold.status, 'ok', 'the changed file still verifies through Safe Patch');
    assert.ok(p.keepCold.delta.changedLines >= 2, 'the changed file shows a real delta');
    assert.equal(p.otherWarm.status, 'ok', 'the untouched file still verifies OK');
    assert.equal(p.otherWarm.delta.changedLines, 0, 'the unaffected file has zero delta');
    writeRowArtifact('V5-13:297', {
      surfaces: ['scripts/bench/speed-compare.mjs', '.claude/ukit/index/post-edit-verify.mjs'],
      mutation: d.mutation,
      digestParity: d.digestParity,
      postEdit: { keepCold: { status: p.keepCold.status, delta: p.keepCold.delta }, otherWarm: { status: p.otherWarm.status, delta: p.otherWarm.delta } },
    });
  });

  it(rowTitle('V5-13:298', SENTENCES['V5-13:298'], 'driven: npm-pack installed-copy bench children applying the same small change on the supported update path, plus reproduce() over the recorded repeated-run samples'), { timeout: 300_000 }, () => {
    assertSentence('V5-13:298', SENTENCES['V5-13:298']);
    const d = benchSidesDrive();
    assert.deepEqual(d.mutation.installed.changed, ['src/s003.js'], 'the small change lands correctly through the packed installed copy');
    assert.equal(d.mutation.installed.unaffectedUnchanged, true, 'the installed copy keeps every unaffected output');
    assert.equal(d.digestParity, true, 'canonical reuse: identical outputs across all base samples');
    assert.ok(Number.isFinite(d.reproduction.devPct), 'resume path recorded a real deviation number');
    assert.ok(d.reproduction.reproduced === true || (typeof d.reproduction.reason === 'string' && d.reproduction.reason.length > 0), 'reproduce() returns reproduced or a named deviation');
    assert.equal(d.record.complete, true);
    assert.equal(d.record.gates.elapsedTime.result.baselineRef, d.records.source.operationRef);
    writeRowArtifact('V5-13:298', { mutation: d.mutation, reproduction: d.reproduction, recordComplete: d.record.complete, medians: d.medians });
  });

  it(rowTitle('V5-13:299', SENTENCES['V5-13:299'], 'driven: baselineRecord/compareRuns on the real bench children with git-rev-parse provenance, real host capture and measured terminal verdict'), { timeout: 300_000 }, () => {
    assertSentence('V5-13:299', SENTENCES['V5-13:299']);
    const d = benchSidesDrive();
    assert.equal(d.records.source.provenance.commit, d.commit, 'actual candidate commit captured');
    assert.equal(d.records.source.provenance.candidate, d.fingerprint, 'candidate fingerprint captured from the real surface files');
    assert.match(d.records.source.provenance.candidate, /^[0-9a-f]{64}$/);
    assert.equal(d.records.source.host.platform, process.platform, 'actual host captured');
    assert.deepEqual(d.records.source.workload, d.records.installed.workload, 'same real inputs on both sides');
    assert.ok(d.records.source.workload.outputObligations.length >= 3, 'output obligations named');
    assert.ok(['faster', 'slower', 'equal'].includes(d.comparison.verdict), 'terminal measured verdict');
    assert.equal(d.comparison.baselineMs, d.medians.source);
    assert.equal(d.comparison.candidateMs, d.medians.installed);
    writeRowArtifact('V5-13:299', { provenance: d.records.source.provenance, host: d.records.source.host, workload: d.records.source.workload, comparison: d.comparison });
  });

  it(rowTitle('V5-13:300', SENTENCES['V5-13:300'], 'driven: real git rev-parse HEAD, npm pack package.json version + shipped-scope checks, and partitionByWorkload on the real run records'), { timeout: 300_000 }, () => {
    assertSentence('V5-13:300', SENTENCES['V5-13:300']);
    const d = benchSidesDrive();
    const fresh = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(fresh.status, 0);
    assert.equal(d.commit, String(fresh.stdout).trim(), 'the accepted master revision is the real worktree HEAD');
    const pkgVersion = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
    assert.equal(d.installed.version, pkgVersion, 'artifact scope matches the package version');
    assert.equal(d.installed.coreShipped, true, 'the packed copy ships the index core');
    assert.equal(d.installed.prebuildsShipped, true);
    assert.equal(d.partition.included.length, 2, 'compatible scope: the two comparable runs');
    assert.equal(d.partition.excluded.length, 1);
    assert.equal(d.partition.excluded[0].rationale, 'materially different workload: command');
    assert.match(d.fingerprint, /^[0-9a-f]{64}$/);
    writeRowArtifact('V5-13:300', { commit: d.commit, fingerprint: d.fingerprint, installed: { version: d.installed.version, coreShipped: d.installed.coreShipped, prebuildsShipped: d.installed.prebuildsShipped }, partition: { included: d.partition.included.map((r) => r.operationRef), excluded: d.partition.excluded } });
  });

  it(rowTitle('V5-13:301', SENTENCES['V5-13:301'], 'driven: optimizationGate refusals (single-sample baseline, unobserved bottleneck) vs a real two-sample baseline, with the verdict recomputed from the measured medians'), { timeout: 300_000 }, () => {
    assertSentence('V5-13:301', SENTENCES['V5-13:301']);
    const d = benchSidesDrive();
    assert.deepEqual(d.gates.noBaseline, { allowed: false, missing: ['reproducible baseline (at least two recorded runs)'] }, 'plan-only claim with a single-sample baseline is refused');
    assert.deepEqual(d.gates.noBottleneck, { allowed: false, missing: ['bottleneck strip observed on the task trace'] }, 'unobserved bottleneck is refused');
    assert.deepEqual(d.gates.allowed, { allowed: true, missing: [] }, 'a real two-sample baseline with an observed stage is allowed');
    assert.equal(d.comparison.verdict, expectedVerdict(d), 'verdict bound to the real run medians');
    assert.equal(d.digestParity, true, 'one active canonical implementation: source and packed copy agree');
    writeRowArtifact('V5-13:301', { gates: d.gates, comparison: d.comparison, medians: d.medians, digestParity: d.digestParity });
  });

  it(rowTitle('V5-13:308', SENTENCES['V5-13:308'], 'driven: comparisonRecord gate refs bound to the real bench operationRefs (elapsedTime result + resourceUsage + repeatedWork)'), { timeout: 300_000 }, () => {
    assertSentence('V5-13:308', SENTENCES['V5-13:308']);
    const d = benchSidesDrive();
    assert.equal(d.record.gates.elapsedTime.result.baselineRef, d.records.source.operationRef);
    assert.equal(d.record.gates.elapsedTime.result.candidateRef, d.records.installed.operationRef);
    assert.equal(d.record.gates.resourceUsage.baselineRef, d.records.source.operationRef);
    assert.equal(d.record.gates.resourceUsage.candidateRef, d.records.installed.operationRef);
    assert.equal(d.record.gates.repeatedWork.baselineRef, d.records.source.operationRef);
    assert.equal(d.record.gates.repeatedWork.candidateRef, d.records.installed.operationRef);
    assert.match(d.records.source.operationRef, /^b42-lane7:op-source-/);
    assert.match(d.records.installed.operationRef, /^b42-lane7:op-installed-/);
    writeRowArtifact('V5-13:308', {
      operationRefs: { source: d.records.source.operationRef, installed: d.records.installed.operationRef },
      gates: {
        elapsedTime: d.record.gates.elapsedTime.result,
        resourceUsage: { baselineRef: d.record.gates.resourceUsage.baselineRef, candidateRef: d.record.gates.resourceUsage.candidateRef },
        repeatedWork: { baselineRef: d.record.gates.repeatedWork.baselineRef, candidateRef: d.record.gates.repeatedWork.candidateRef },
      },
    });
  });

  it(rowTitle('V5-13:309', SENTENCES['V5-13:309'], 'driven: chooseApproach over the real measured medians with a plan-only unmeasured option, plus partitionByWorkload scope and variability of the real samples'), { timeout: 300_000 }, () => {
    assertSentence('V5-13:309', SENTENCES['V5-13:309']);
    const d = benchSidesDrive();
    assert.equal(d.choice.rows.length, 3, 'real case selection covers both measured options and the plan-only option');
    const planRow = d.choice.rows.find((r) => r.name === 'plan-only-unmeasured-rewrite');
    assert.equal(planRow.eligible, false, 'the unmeasured plan-only option is not eligible');
    assert.ok(planRow.why.includes('end-to-end proof missing'));
    assert.ok(planRow.why.includes('total elapsed time not measured'));
    assert.equal(planRow.totalMs, 'UNKNOWN');
    assert.ok(d.choice.looksFasterButLost.includes('plan-only-unmeasured-rewrite'), 'a plan-only option that looks faster is named as lost');
    assert.equal(d.choice.chosen, expectedChosen(d), 'the measured winner is chosen');
    assert.equal(d.partition.included.length, 2, 'result scope: only comparable runs');
    assert.equal(d.variabilitySource.n, 2, 'case selection backed by repeated runs');
    writeRowArtifact('V5-13:309', { choice: d.choice, partition: { included: d.partition.included.map((r) => r.operationRef), excluded: d.partition.excluded }, variabilitySource: d.variabilitySource, medians: d.medians });
  });

  it(rowTitle('V5-13:310', SENTENCES['V5-13:310'], 'driven: fairComparison + compareRuns + reconcileInventories over the real bench run records on both sides'), { timeout: 300_000 }, () => {
    assertSentence('V5-13:310', SENTENCES['V5-13:310']);
    const d = benchSidesDrive();
    assert.deepEqual(d.fairness.fairPair, { fair: true, reasons: [] });
    assert.equal(d.comparison.verdict, expectedVerdict(d));
    assert.equal(d.comparison.deltaPct, expectedDeltaPct(d));
    assert.equal(d.inventories.parity, true, 'updater/provenance/superseded live paths keep their proof inventory');
    assert.equal(d.inventories.lost.length, 0);
    assert.equal(d.inventories.changed.length, 0);
    assert.equal(d.record.complete, true);
    writeRowArtifact('V5-13:310', { fairness: d.fairness.fairPair, comparison: d.comparison, inventories: { parity: d.inventories.parity, lost: d.inventories.lost, changed: d.inventories.changed }, recordComplete: d.record.complete });
  });

  it(rowTitle('V5-13:311', SENTENCES['V5-13:311'], 'driven: open speedClaim without a baseline, unfair configuration pair refusal, and real malformed-request error codes from the native-parity harness'), { timeout: 300_000 }, async () => {
    assertSentence('V5-13:311', SENTENCES['V5-13:311']);
    const d = benchSidesDrive();
    const np = await nativeParityDrive();
    assert.equal(d.openClaim.status, 'open', 'the unmeasured claim cannot reach a passing outcome');
    assert.equal(d.openClaim.prerequisite, 'capture a comparable baseline for the same workload');
    assert.deepEqual(d.fairness.configPair, { fair: false, reasons: ['configuration differs'] }, 'the unfair configuration pair is refused');
    const mr = np.report.malformedRequest;
    assert.ok(typeof mr.native.badJson === 'string' && mr.native.badJson.length > 0, 'real native error status captured (bad JSON)');
    assert.ok(typeof mr.native.unknownOp === 'string' && mr.native.unknownOp.length > 0, 'real native error status captured (unknown op)');
    assert.ok(typeof mr.native.missingRoot === 'string' && mr.native.missingRoot.length > 0, 'real native error status captured (missing root)');
    assert.ok(typeof mr.js.missingRoot === 'string' && mr.js.missingRoot.length > 0, 'real JS recovery status captured (missing root)');
    assert.ok(Number.isFinite(d.reproduction.devPct) && d.reproduction.devPct >= 0, 'recovery rerun names its deviation');
    writeRowArtifact('V5-13:311', { openClaim: d.openClaim, unfairConfig: d.fairness.configPair, malformedRequest: mr, reproduction: d.reproduction, parityReportStatus: { js: np.report.js.status, native: np.report.native.status } });
  });

  it(rowTitle('V5-13:312', SENTENCES['V5-13:312'], 'driven: Safe Patch corrective-change recheck with a fresh pre-edit row, consumed-row skip, and compareVerifierRuns/proofParity over distinct candidates'), { timeout: 300_000 }, async () => {
    assertSentence('V5-13:312', SENTENCES['V5-13:312']);
    const d = benchSidesDrive();
    const p = await postEditDrive();
    assert.equal(p.keepRecheck.status, 'ok', 'the corrective change is rechecked through a fresh pre-edit row');
    assert.equal(p.keepRecheck.delta.changedLines, 4, 'the recheck computes its own new delta');
    assert.equal(p.keepRecheck.delta.hunkCount, 1);
    assert.equal(p.keepRecheck.beforeHash, p.keepCold.beforeHash, 'recheck is grounded in the same rollback point');
    assert.notEqual(p.keepRecheck.afterHash, p.keepCold.afterHash, 'the new proof state differs from the invalidated one');
    assert.deepEqual(p.consumed, { status: 'skipped', reason: 'no-backup' }, 'the consumed post-edit row is never resurrected');
    assert.equal(p.manifestRows.filter((r) => r.event === 'post-edit' && r.file === 'src/keep.js').length, 2, 'both rechecks recorded their own manifest row');
    assert.equal(p.manifestRows.filter((r) => r.event === 'pre-edit').length, 3);
    assert.equal(d.verifierDiff.parity, true, 'recheck on a different candidate passes');
    assert.deepEqual(d.verifierSame, { parity: false, reasons: ['both runs are on the same candidate'] }, 'same-candidate reuse is refused');
    assert.equal(d.proof.parity, true);
    writeRowArtifact('V5-13:312', { keepRecheck: p.keepRecheck, keepCold: { beforeHash: p.keepCold.beforeHash, afterHash: p.keepCold.afterHash }, consumed: p.consumed, manifestRows: p.manifestRows, verifierDiff: d.verifierDiff, verifierSame: d.verifierSame, proof: d.proof });
  });
});
