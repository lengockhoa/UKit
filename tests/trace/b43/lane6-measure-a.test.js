// @test-size medium
// Batch-43 lane 6, file A — speed-control sweep V5-15:389..432 + V5-04:014/084 (class=measure).
// Every driving case asserts its numbers from the real drives in helpers-lane6.js: the real
// speed-compare gate suite over real index-core child processes plus the npm-packed installed
// copy, the real Safe Patch post-edit gate, the real native-parity harness, the real
// test-batches planner, the real dispatch-overlap journal + CLI, and real git worktree
// ownership queries. node:test (not vitest) — runs under `node --test`.
import { describe, it, after } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, SENTENCES, assertSentence, rowTitle, writeRowArtifact, teardownLane6Drives,
  benchSidesDrive, postEditDrive, nativeParityDrive, batchGatesDrive, ownershipDrive,
  dispatchDrive, inlineVsDelegateDrive,
} from './helpers-lane6.js';

const expectedVerdict = (d) => (d.medians.installed < d.medians.source ? 'faster' : d.medians.installed > d.medians.source ? 'slower' : 'equal');
const expectedDeltaPct = (d) => Math.round(((d.medians.installed - d.medians.source) / d.medians.source) * 1000) / 10;

describe('b43 lane 6 / file A — speed-control sweep (V5-15 + V5-04:014/084)', () => {
  after(teardownLane6Drives);

  it(rowTitle('V5-15:389', SENTENCES['V5-15:389'], 'driven: developer-verification spans (real Safe Patch gate) and release-verification runs (real bench gates + native-parity harness) each compared at an equivalent representative workload with measured time and resource effects'), { timeout: 300_000 }, async () => {
    assertSentence('V5-15:389', SENTENCES['V5-15:389']);
    const d = benchSidesDrive();
    const p = await postEditDrive();
    const np = await nativeParityDrive();
    assert.equal(d.fairness.fairPair.fair, true, 'the reported comparison runs against an equivalent (fair) representative workload');
    assert.equal(d.record.complete, true, 'time AND resource effects are both measured on the release-verification workload');
    assert.ok(d.record.gates.elapsedTime.result.baselineMs > 0 && d.record.gates.elapsedTime.result.candidateMs > 0, 'real reported time effect for release verification');
    assert.equal(d.record.gates.resourceUsage.status, 'measured', 'real reported resource effect for release verification');
    assert.equal(p.time.status, 'measured', 'the developer-verification workload (Safe Patch loop) carries its own measured time comparison');
    assert.ok(p.medians.changed > 0 && p.medians.untouched > 0, 'real developer-verification spans');
    assert.ok(Number.isFinite(np.parityMs) && np.parityMs > 0, 'real release-verification harness span (' + Math.round(np.parityMs) + 'ms)');
    assert.equal(np.report.js.status, 'measured');
    writeRowArtifact('V5-15:389', {
      releaseVerification: { fair: d.fairness.fairPair, recordComplete: d.record.complete, elapsedTime: d.record.gates.elapsedTime.result, resourceMetrics: d.resource.metrics, parityHarnessMs: np.parityMs },
      developerVerification: { time: p.time, medians: p.medians },
    });
  });

  it(rowTitle('V5-15:401', SENTENCES['V5-15:401'], 'driven: measured speedup bound to the real bench runs under equivalent outcome criteria, with a candidate lacking accepted evidence refused and a plan-only claim losing chooseApproach'), { timeout: 300_000 }, () => {
    assertSentence('V5-15:401', SENTENCES['V5-15:401']);
    const d = benchSidesDrive();
    assert.equal(d.comparison.verdict, expectedVerdict(d), 'the measured verdict follows the real medians, not a plan');
    assert.equal(d.comparison.deltaPct, expectedDeltaPct(d));
    assert.equal(d.notAccepted.verdict, 'not-accepted', 'outcome criteria are equivalent: a candidate without accepted evidence for the selected checks is refused');
    assert.equal(d.time.status, 'measured', 'the speedup claim carries a measured result at the claimed support level');
    assert.equal(d.time.result.baselineRef, d.records.source.operationRef, 'bound to the actual observed operation');
    assert.equal(d.choice.chosen, d.medians.source <= d.medians.installed ? 'source' : 'installed', 'the measured option wins');
    const planRow = d.choice.rows.find((r) => r.name === 'plan-only-unmeasured-rewrite');
    assert.equal(planRow.eligible, false, 'negative control: a plan-only claim is ineligible');
    assert.ok(planRow.why.includes('end-to-end proof missing') && planRow.why.includes('total elapsed time not measured'));
    assert.ok(d.choice.looksFasterButLost.includes('plan-only-unmeasured-rewrite'), 'the plan-only invented number never wins');
    assert.equal(d.record.complete, true);
    writeRowArtifact('V5-15:401', { comparison: d.comparison, notAccepted: d.notAccepted, time: d.time, choice: d.choice, recordComplete: d.record.complete });
  });

  it(rowTitle('V5-15:411', SENTENCES['V5-15:411'], 'driven: each sample ran live in its own fresh temp HOME with identical digests, a same-host rerun reproduces within tolerance, and a rerun off the recorded host/config is refused as a replay'), { timeout: 300_000 }, () => {
    assertSentence('V5-15:411', SENTENCES['V5-15:411']);
    const d = benchSidesDrive();
    assert.equal(d.distinctHomeCount, 4, 'supported live observation: every sample is a fresh live child in its own temp HOME');
    assert.equal(d.digestParity, true, 'the live samples produce identical real outputs');
    assert.ok(d.variabilitySource.n >= 2 && Number.isFinite(d.variabilitySource.spreadPct), 'real repeated live runs with measured variability');
    assert.equal(d.reproduction.reproduced, true, 'controlled replay: a rerun on the same host and configuration reproduces within tolerance');
    assert.ok(Number.isFinite(d.reproduction.devPct), 'the replay deviation is measured (' + d.reproduction.devPct + '%)');
    assert.equal(d.replayRefused.reproduced, false, 'a rerun off the recorded host/config is never counted as a replay');
    assert.equal(d.replayRefused.reason, 'rerun is not on the same host and configuration');
    assert.equal(d.time.status, 'measured', 'the reported speedup stays measured under equivalent outcome criteria');
    writeRowArtifact('V5-15:411', { distinctHomeCount: d.distinctHomeCount, digestParity: d.digestParity, variabilitySource: d.variabilitySource, reproduction: d.reproduction, replayRefused: d.replayRefused, timeStatus: d.time.status });
  });

  it(rowTitle('V5-15:413', SENTENCES['V5-15:413'], 'driven: platform and host recorded on the real records, the cache-state (mode) boundary named by capacityChanges, and configuration / workload / policy mismatches each refused with their exact reason'), { timeout: 300_000 }, () => {
    assertSentence('V5-15:413', SENTENCES['V5-15:413']);
    const d = benchSidesDrive();
    assert.equal(d.host.platform, process.platform, 'platform boundary recorded');
    assert.equal(d.host.arch, process.arch);
    assert.equal(d.records.source.host.platform, process.platform, 'the comparison records carry the platform boundary');
    assert.ok(d.capacity.changes.some((c) => c.what === 'cache-state'), 'mode boundary: the cold/warm cache-state change is named explicitly');
    assert.deepEqual(d.fairness.configPair, { fair: false, reasons: ['configuration differs'] }, 'configuration boundary refused');
    assert.deepEqual(d.fairness.workloadPair, { fair: false, reasons: ['workload differs'] }, 'workload scope boundary refused');
    assert.equal(d.fairness.policyPair.fair, false, 'policy boundary refused');
    assert.ok(d.fairness.policyPair.reasons.includes('task authorizations differ') && d.fairness.policyPair.reasons.includes('release criteria differ'), 'the policy refusal names authorization and release-criteria coverage');
    assert.equal(d.time.status, 'measured', 'the measured speedup is reported only inside the explicit boundary set');
    writeRowArtifact('V5-15:413', { host: d.host, capacityChanges: d.capacity.changes, fairness: { config: d.fairness.configPair, workload: d.fairness.workloadPair, policy: d.fairness.policyPair }, timeStatus: d.time.status });
  });

  it(rowTitle('V5-15:417', SENTENCES['V5-15:417'], 'driven: the installed bench child really resolved the npm-packed core at the shipped artifact version before its measured speedup is counted as installed-consumer evidence'), { timeout: 300_000 }, () => {
    assertSentence('V5-15:417', SENTENCES['V5-15:417']);
    const d = benchSidesDrive();
    assert.ok(d.installed.packMs > 0, 'npm pack really ran');
    assert.equal(d.installed.version, JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version, 'the packed artifact version equals the real source package version');
    assert.equal(d.installed.coreShipped, true, 'the packed copy ships the index core');
    assert.equal(d.installed.prebuildsShipped, true, 'the packed copy ships the prebuilds');
    assert.equal(d.samples.i0.core, d.installed.coreInstalled, 'actual caller resolution: the measured candidate executed the packed installed core');
    assert.notEqual(d.samples.i0.core, d.samples.s0.core, 'the installed caller differs from the source caller');
    assert.equal(d.time.status, 'measured');
    assert.equal(d.time.result.candidateRef, d.records.installed.operationRef, 'the measured speedup is bound to the installed-consumer operation');
    writeRowArtifact('V5-15:417', { installed: { version: d.installed.version, packMs: d.installed.packMs, coreShipped: d.installed.coreShipped, prebuildsShipped: d.installed.prebuildsShipped }, callerResolution: { installedCore: d.samples.i0.core, sourceCore: d.samples.s0.core }, candidateRef: d.time.result.candidateRef });
  });

  it(rowTitle('V5-15:418', SENTENCES['V5-15:418'], 'driven: the measured result links to the exact observed operations (baseline/candidate refs + claim naming the exact workload) while the genuine remaining dependency stays visible as an open gate with its exact prerequisite'), { timeout: 300_000 }, () => {
    assertSentence('V5-15:418', SENTENCES['V5-15:418']);
    const d = benchSidesDrive();
    assert.ok(d.time.claim.includes('18-file discover+strip workload'), 'the claim names the exact requirement the measurement establishes');
    assert.equal(d.time.result.baselineRef, d.records.source.operationRef, 'linked to the exact baseline operation');
    assert.equal(d.time.result.candidateRef, d.records.installed.operationRef, 'linked to the exact candidate operation');
    assert.equal(d.record.complete, true, 'the closed part of the comparison is fully measured');
    assert.equal(d.openClaim.status, 'open', 'the genuine remaining dependency (no baseline for the unbacked claim) is retained, not erased');
    assert.equal(d.openClaim.prerequisite, 'capture a comparable baseline for the same workload');
    assert.equal(d.partialRecord.complete, false, 'a record with an open gate never presents itself as complete');
    assert.ok(d.partialRecord.gates.resourceUsage.prerequisite.includes('BOTH sides'), 'the retained dependency keeps its exact prerequisite');
    writeRowArtifact('V5-15:418', { claim: d.time.claim, refs: { baseline: d.time.result.baselineRef, candidate: d.time.result.candidateRef }, recordComplete: d.record.complete, openClaim: d.openClaim, partialRecord: { complete: d.partialRecord.complete, prerequisite: d.partialRecord.gates.resourceUsage.prerequisite } });
  });

  it(rowTitle('V5-15:422', SENTENCES['V5-15:422'], 'driven: real git changed paths compared against the worktree binding and the owner-task authorized set, with the trace ledger verified untouched'), { timeout: 300_000 }, () => {
    assertSentence('V5-15:422', SENTENCES['V5-15:422']);
    const o = ownershipDrive();
    assert.equal(o.worktreeRoot, path.resolve(ROOT), 'worktree ownership: the real git binding resolves to this worktree root');
    assert.ok(/^[0-9a-f]{40}$/.test(o.head), 'the worktree binding sits on a real HEAD (' + o.head.slice(0, 12) + '…)');
    for (const p of o.authorized) assert.ok(o.mine.includes(p), 'owner-task file present among the changed paths: ' + p);
    for (const p of o.mine) {
      assert.ok(p.startsWith('tests/trace/b43/') || p.startsWith('docs/release/evidence/'), 'changed path stays in the lane-6 owned scope: ' + p);
    }
    assert.deepEqual(o.foreignLane6, [], 'no changed path is attributed to lane 6 outside the owner-task authorized set');
    assert.equal(o.ledgerUntouched, true, 'the trace ledger is never part of the lane changed-path set');
    writeRowArtifact('V5-15:422', { head: o.head, changedCount: o.changedCount, mine: o.mine, authorized: o.authorized, foreignLane6: o.foreignLane6, ledgerUntouched: o.ledgerUntouched });
  });

  it(rowTitle('V5-15:432', SENTENCES['V5-15:432'], 'driven: intended vs observed operation counts from the real child counters and the real test-batches plan, side effects confined to the scoped temp roots, and the shipped repeated-work gate measuring the duplication risk'), { timeout: 300_000 }, async () => {
    assertSentence('V5-15:432', SENTENCES['V5-15:432']);
    const d = benchSidesDrive();
    const b = await batchGatesDrive();
    assert.deepEqual(d.samples.s0.counts, { stripCalls: 18, discoverRuns: 1, files: 18 }, 'observed child operation counts match the intended workload recipe');
    assert.deepEqual(d.samples.i0.counts, { stripCalls: 18, discoverRuns: 1, files: 18 }, 'both sides observed the same intended counts');
    assert.equal(d.repeatedWork.status, 'measured', 'duplication is a meaningful risk and the shipped gate measures it');
    assert.equal(d.repeatedWork.verdict, 'equal', 'the same deterministic workload ran exactly once per sample on both sides');
    assert.equal(d.repeatedWork.totals.baseline, d.repeatedWork.totals.candidate);
    assert.deepEqual(b.planCheck, { missing: [], duplicated: [], extra: [] }, 'final scope audit: the real planner intended every lane file exactly once and observed exactly that');
    const planned = b.batches.flatMap((x) => x.files ?? []).sort();
    assert.deepEqual(planned, b.rels.slice().sort(), 'the observed plan covers exactly the intended lane files');
    assert.deepEqual(b.check1.changed, ['data/a.txt created'], 'the real guard names only my side effect');
    assert.equal(b.check1.changed.some((c) => c.startsWith('other/')), false, 'side effects outside the scoped write roots are none');
    assert.equal(d.samples.s0.discovered, 18, 'side-effect-free discovery observed the intended fixture');
    writeRowArtifact('V5-15:432', { intendedCounts: { stripCalls: 18, discoverRuns: 1, files: 18 }, observedCounts: { source: d.samples.s0.counts, installed: d.samples.i0.counts }, repeatedWork: d.repeatedWork, planCheck: b.planCheck, planned: planned, guardSideEffect: b.check1 });
  });

  it(rowTitle('V5-04:014', SENTENCES['V5-04:014'], 'driven: real child dispatches admitted only with unique write scopes and within the heavy-job budget, refused over-cap and on scope conflict, and the overlapped assignment is measurably useful'), { timeout: 300_000 }, async () => {
    assertSentence('V5-04:014', SENTENCES['V5-04:014']);
    const d = await dispatchDrive();
    const admittedScopes = d.concurrent.admissions.admitted.map((a) => a.scope);
    assert.equal(new Set(admittedScopes).size, admittedScopes.length, 'write scopes of parallel assignments are disjoint (one scope per admitted job)');
    assert.equal(d.concurrent.admissions.admitted.length, 8, 'all 8 independent jobs admitted');
    assert.ok(d.concurrent.admissions.refused.some((r) => r.reason === 'over-cap'), 'resource budget: the over-cap concurrent attempt is refused, not overlapped');
    assert.ok(d.concurrent.peakConcurrent >= 2 && d.concurrent.peakConcurrent <= 4, 'overlap stayed within the heavy-job budget (peak ' + d.concurrent.peakConcurrent + ')');
    assert.ok(d.walls.overlapped < d.walls.sequential, 'the overlap is useful: ' + Math.round(d.walls.overlapped) + 'ms < ' + Math.round(d.walls.sequential) + 'ms sequential');
    assert.equal(d.phaseClaim.status, 'measured', 'the useful overlap is established by the real measured comparison');
    assert.equal(d.phaseClaim.result.verdict, 'faster');
    assert.equal(d.pressure.expectedEffect.allJobsIntegrated, true, 'dependencies respected: the integrated result assembles only after every assigned job completes');
    writeRowArtifact('V5-04:014', { admissions: d.concurrent.admissions, peakConcurrent: d.concurrent.peakConcurrent, walls: d.walls, phaseClaim: d.phaseClaim, expectedEffect: d.pressure.expectedEffect });
  });

  it(rowTitle('V5-04:084', SENTENCES['V5-04:084'], 'driven: the identical tiny strip job measured inline vs through a real child process, with the real coordination overhead recorded and the measured comparison selecting direct work'), { timeout: 300_000 }, async () => {
    assertSentence('V5-04:084', SENTENCES['V5-04:084']);
    const d = await inlineVsDelegateDrive();
    assert.ok(d.inlineMs > 0 && d.delegateMs > 0, 'both paths really measured');
    assert.ok(d.overheadMs > 0, 'the avoidable coordination overhead of delegation is real and positive (' + Math.round(d.overheadMs) + 'ms)');
    assert.equal(d.childDigest, d.inlineDigest, 'both paths produce the identical stripped output (same job)');
    assert.ok(d.delegateMs > d.inlineMs, 'direct work is measured faster for this tiny job');
    assert.equal(d.choice.chosen, 'direct-inline', 'the measured comparison selects direct work when delegation only adds overhead');
    const loser = d.choice.rows.find((r) => r.name === 'delegate-child');
    assert.ok(loser.why.some((w) => w.includes('slower end to end')), 'the delegating option loses with its concrete measured reason');
    assert.equal(d.claim.status, 'measured');
    assert.equal(d.claim.result.verdict, 'slower', 'speedClaim measured the delegation penalty from the real spans');
    writeRowArtifact('V5-04:084', { inlineMs: d.inlineMs, delegateMs: d.delegateMs, childWorkMs: d.childWorkMs, overheadMs: d.overheadMs, choice: d.choice, claim: d.claim });
  });
});
