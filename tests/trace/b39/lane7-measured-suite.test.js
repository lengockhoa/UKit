// @test-serial: it compares measured times
// @test-size medium
// b39 lane 7 — measured comparisons (test-suite workstream), V5-12 rows 308/312/313/314.
// Every case drives the REAL measured comparison its ledger gap names: the same fixture suite
// measured per-file vs batched through the shipped comparator gates, a corrective fixture change
// re-checked from fresh samples only, the ordinary installed path (npm pack -> extracted package),
// and a material composition change re-evaluated before use.
import { describe, it, afterAll } from 'vitest';
import {
  title, expectRowIdentity, expectGapTie, teardownLane7Drives, suiteMeasuredDrive,
} from './helpers-lane7.js';

const L = 'b39 lane7 suite';

afterAll(teardownLane7Drives);

describe('b39 lane7 — measured comparisons: V5-12 test-suite workstream', () => {
  it(title('308', 'driven: measured same-suite record — the identical real fixture suite executed one node child per unit (baseline) vs one batched run (candidate), every unit passing on both modes, the pair measured through comparisonRecord with the direct reference to the actual observed operation on every value'), { timeout: 300_000 }, async () => {
    expectRowIdentity('308', title('308', 'driven: measured same-suite record — the identical real fixture suite executed one node child per unit (baseline) vs one batched run (candidate), every unit passing on both modes, the pair measured through comparisonRecord with the direct reference to the actual observed operation on every value'), L);
    expectGapTie('308', L);
    const d = await suiteMeasuredDrive();
    const leg = d.legA;
    if (leg.record.complete !== true) throw new Error(`the same-suite comparison record is not complete: ${JSON.stringify(leg.record.gates)}`);
    if (leg.row.status !== 'measured') throw new Error(`the suite cost row is not measured: ${JSON.stringify(leg.row)}`);
    if (!(leg.row.baseline.value > 0) || !(leg.row.candidate.value > 0)) throw new Error(`the suite cost row carries non-real timings: ${JSON.stringify(leg.row)}`);
    if (!leg.row.baseline.operationRef || !leg.row.candidate.operationRef) throw new Error('a suite cost value carries no direct reference to the actual observed operation');
    if (leg.time.status !== 'measured' || !leg.time.verdict) throw new Error(`the elapsed-time gate is not a measured verdict: ${leg.time.status}`);
    // Equivalent required coverage + reliable outcomes on BOTH modes of the real suite.
    const ref = leg.directReference;
    if (ref.coverageEquivalence.perFileCovered !== ref.coverageEquivalence.batchedCovered) throw new Error(`coverage is not equivalent across modes: ${JSON.stringify(ref.coverageEquivalence)}`);
    if (!(ref.coverageEquivalence.units === 10)) throw new Error(`the real suite is not the recorded 10 units: ${ref.coverageEquivalence.units}`);
    if (!ref.outcomesReliable.perFileAllPass || !ref.outcomesReliable.batchedAllPass) throw new Error(`outcomes are not reliable on both modes: ${JSON.stringify(ref.outcomesReliable)}`);
    if (!ref.observedOperationRefs.every(Boolean) || !ref.workloadCommand.includes('SAME fixture suite')) throw new Error(`the direct reference does not name the actual observed operation: ${JSON.stringify(ref)}`);
    // The real per-mode execution shape, counted by the driver itself.
    if (leg.counts['per-file'].nodeStarts !== 10 || leg.counts.batched.nodeStarts !== 1) throw new Error(`the runner shapes were not really executed: ${JSON.stringify(leg.counts)}`);
    if (!(leg.totalsMs.batched < leg.totalsMs['per-file'])) throw new Error(`the batched run is not actually cheaper end to end: ${JSON.stringify(leg.totalsMs)}`);
    if (!leg.record.gates.resourceUsage || leg.record.gates.resourceUsage.status !== 'measured' || !leg.record.gates.repeatedWork || leg.record.gates.repeatedWork.status !== 'measured') throw new Error('a comparison gate is not measured');
  });

  it(title('312', 'driven: corrective fixture change — the accepted proof covers runner/fixtures/measured resources, the change invalidates the fixture digest, the stale result is refused by the workload partition gate, and the re-check records its own fresh samples, refs and re-measured resources'), { timeout: 300_000 }, async () => {
    expectRowIdentity('312', title('312', 'driven: corrective fixture change — the accepted proof covers runner/fixtures/measured resources, the change invalidates the fixture digest, the stale result is refused by the workload partition gate, and the re-check records its own fresh samples, refs and re-measured resources'), L);
    expectGapTie('312', L);
    const d = await suiteMeasuredDrive();
    const r = d.recheck;
    if (r.corrective.beforeDigest === r.corrective.afterDigest) throw new Error('the corrective change did not really change the fixture digest');
    if (!r.corrective.change.includes('corrected expected constant')) throw new Error(`the corrective change is not a real fixture edit: ${r.corrective.change}`);
    if (!/materially different workload: inputFixture/.test(r.staleRefusedByWorkloadGate)) throw new Error(`the invalidated pre-change result was not refused by the workload gate: ${r.staleRefusedByWorkloadGate}`);
    if (r.refsDiffer !== true) throw new Error('the re-checked proof reused the invalidated operation refs');
    if (r.freshSamplesDiffer !== true) throw new Error('the re-checked proof reused the invalidated numbers instead of fresh samples');
    const covers = r.freshCovers;
    if (!covers.runner.includes('fresh') || !covers.fixtures.includes(r.corrective.afterDigest)) throw new Error(`the fresh proof does not cover the re-measured runner/fixtures: ${JSON.stringify(covers)}`);
    if (covers.measuredResources !== 'measured') throw Error(`the measured-resources leg was not re-measured after the change: ${covers.measuredResources}`);
    if (!['faster', 'slower', 'equal'].includes(r.freshVerdict)) throw new Error(`the fresh re-run did not produce a real measured verdict: ${r.freshVerdict}`);
    // The fresh refs are the re-checked run's own — never the stale ones.
    if (r.freshRefs.some((ref) => r.staleRefs.includes(ref))) throw new Error(`a fresh ref collides with a stale ref: ${JSON.stringify({ fresh: r.freshRefs, stale: r.staleRefs })}`);
  });

  it(title('313', 'driven: ordinary installed path — npm pack over the repo, the extracted package tree drives the installed template runner own suite classification + memory feedback gates, with the installed-package URL and the artifact version parity asserted'), { timeout: 300_000 }, async () => {
    expectRowIdentity('313', title('313', 'driven: ordinary installed path — npm pack over the repo, the extracted package tree drives the installed template runner own suite classification + memory feedback gates, with the installed-package URL and the artifact version parity asserted'), L);
    expectGapTie('313', L);
    const d = await suiteMeasuredDrive();
    const ins = d.installed;
    if (!ins.importedUrl.startsWith('file://') || !ins.importedUrl.includes('/package/')) throw new Error(`the gates did not import the extracted package entry: ${ins.importedUrl}`);
    if (ins.classify.declaredMedium !== 'integration') throw new Error(`the installed suite classifier did not honor the declared @test-size header: ${ins.classify.declaredMedium}`);
    if (ins.classify.configOverride !== 'app-heavy') throw new Error(`the installed classifier did not honor project config categories: ${ins.classify.configOverride}`);
    if (ins.classify.pathHeuristic !== 'unit') throw new Error(`the installed classifier lost its path heuristic: ${ins.classify.pathHeuristic}`);
    if (!ins.classify.budgetForMedium || ins.classify.budgetForMedium.file !== 20) throw new Error(`the installed medium budget is not the shipped integration budget: ${JSON.stringify(ins.classify.budgetForMedium)}`);
    if (!(ins.memoryFeedback.probeMb > 0) || ins.memoryFeedback.alloc.ok !== true || ins.memoryFeedback.alloc.freeMb !== ins.memoryFeedback.probeMb) throw new Error(`the installed memory feedback gate did not really run: ${JSON.stringify(ins.memoryFeedback)}`);
    if (ins.memoryFeedback.rssMarker !== 1234) throw new Error(`the installed measured-resources marker did not parse: ${ins.memoryFeedback.rssMarker}`);
    if (ins.versionParity.installedPkgVersion !== ins.versionParity.repoVersion) throw new Error(`the installed copy is not the repo artifact: ${JSON.stringify(ins.versionParity)}`);
    if (!ins.packaging.templateRunnerShipped || !ins.packaging.prebuildsManifestShipped) throw new Error(`packaging behavior was not really exercised: ${JSON.stringify(ins.packaging)}`);
  });

  it(title('314', 'driven: material input change (suite composition) re-evaluated before final integration — fresh per-file vs batched samples over the changed composition, full coverage of the new composition on both modes, its own operation refs, and the reevaluated pair recorded before use'), { timeout: 300_000 }, async () => {
    expectRowIdentity('314', title('314', 'driven: material input change (suite composition) re-evaluated before final integration — fresh per-file vs batched samples over the changed composition, full coverage of the new composition on both modes, its own operation refs, and the reevaluated pair recorded before use'), L);
    expectGapTie('314', L);
    const d = await suiteMeasuredDrive();
    const r = d.reevaluated;
    if (r.beforeUse !== true) throw new Error('the reevaluated claim is not recorded as measured before use');
    if (!r.changedInput.includes('u08') || !r.changedInput.includes('v00')) throw new Error(`the material input change does not name the changed composition: ${r.changedInput}`);
    if (JSON.stringify(r.compositionA) === JSON.stringify(r.compositionB)) throw new Error('the material input did not really change');
    if (r.legARefs.some((ref) => r.legBRefs.includes(ref))) throw new Error('the reevaluated leg reused the pre-change operation refs instead of its own fresh samples');
    if (r.coverageEquivalence.perFileCovered !== 10 || r.coverageEquivalence.batchedCovered !== 10 || r.coverageEquivalence.units !== 10) throw new Error(`the changed composition was not fully covered on both modes: ${JSON.stringify(r.coverageEquivalence)}`);
    if (!r.outcomesReliable.perFileAllPass || !r.outcomesReliable.batchedAllPass) throw new Error(`outcomes are not reliable on the changed composition: ${JSON.stringify(r.outcomesReliable)}`);
    if (!(r.totalsMs.batched > 0) || !(r.totalsMs['per-file'] > 0)) throw new Error(`the reevaluated totals are not real timings: ${JSON.stringify(r.totalsMs)}`);
    if (!['faster', 'slower', 'equal'].includes(r.verdict)) throw new Error(`the changed-composition gate is not a measured verdict: ${r.verdict}`);
    if (r.resourceStatus !== 'measured') throw new Error(`the reevaluated resource gate is not measured: ${r.resourceStatus}`);
  });
});
