// @test-size medium
// @test-serial
// b39 lane 7 — measured comparisons (measurement hygiene / repeatability workstream), V5-12 rows
// 381/388/389/391. Every case drives the REAL measured comparison its ledger gap names: the same
// fixed workload re-run on the same host/config with recorded inputs through the shipped reproduce
// gate, live vs controlled-replay vs fixture labels, the representative-workload partition gate,
// and the expected observation pre-registered before the re-run output is inspected.
import { describe, it, afterAll } from 'vitest';
import {
  title, expectRowIdentity, expectGapTie, teardownLane7Drives, repeatabilityDrive,
} from './helpers-lane7.js';

const L = 'b39 lane7 repeatability';

afterAll(teardownLane7Drives);

describe('b39 lane7 — measured comparisons: V5-12 measurement hygiene / repeatability workstream', () => {
  it(title('381', 'driven: re-run on the same host/config with the recorded inputs — the identical 48-file tree digested twice through real per-side children, the shipped reproduce gate passes within tolerance, a different-config re-run is refused, and both runs real numbers live in one measured row'), { timeout: 300_000 }, async () => {
    expectRowIdentity('381', title('381', 'driven: re-run on the same host/config with the recorded inputs — the identical 48-file tree digested twice through real per-side children, the shipped reproduce gate passes within tolerance, a different-config re-run is refused, and both runs real numbers live in one measured row'), L);
    expectGapTie('381', L);
    const d = await repeatabilityDrive();
    if (d.recordedInputs.fileCount !== 48 || !/^[0-9a-f]{64}$/.test(d.recordedInputs.treeDigest)) throw new Error(`the recorded inputs are not real: ${JSON.stringify(d.recordedInputs)}`);
    if (d.bothRunsRow.status !== 'measured' || !(d.bothRunsRow.baseline.value > 0) || !(d.bothRunsRow.candidate.value > 0)) throw new Error(`both runs real numbers are not in one measured row: ${JSON.stringify(d.bothRunsRow)}`);
    if (d.bothRunsRow.baseline.operationRef !== 'op:repeat-run-a' || d.bothRunsRow.candidate.operationRef !== 'op:repeat-run-b') throw new Error(`the measured row does not reference both real runs: ${JSON.stringify(d.bothRunsRow)}`);
    if (d.reproduceResult.reproduced !== true) throw new Error(`the re-run did not reproduce the reported comparison: ${JSON.stringify(d.reproduceResult)}`);
    if (d.reproduceResult.devPct === null || d.reproduceResult.devPct > 40) throw new Error(`the recorded deviation is outside the recorded tolerance: ${JSON.stringify(d.reproduceResult)}`);
    if (d.refusedReproduceReason !== 'rerun is not on the same host and configuration') throw new Error(`the different-config re-run was not refused by the shipped gate: ${d.refusedReproduceReason}`);
    if (d.fabricatedRefused.status !== 'open') throw new Error(`a sampleless claim was not left open: ${JSON.stringify(d.fabricatedRefused)}`);
    if (d.resource.status !== 'measured') throw new Error(`the resource effect across repeat runs is not measured: ${JSON.stringify(d.resource)}`);
    if (d.counts.runA.files !== 48 || d.counts.runB.files !== 48) throw new Error(`the repeat runs did not really digest the recorded inputs: ${JSON.stringify(d.counts)}`);
  });

  it(title('388', 'driven: live vs controlled replay vs fixture labels on the record — run A labeled live (first observation), run B labeled controlled-replay (same recorded inputs re-run), the inputs labeled fixture, and labeling the re-run live is refused by the label rule'), { timeout: 300_000 }, async () => {
    expectRowIdentity('388', title('388', 'driven: live vs controlled replay vs fixture labels on the record — run A labeled live (first observation), run B labeled controlled-replay (same recorded inputs re-run), the inputs labeled fixture, and labeling the re-run live is refused by the label rule'), L);
    expectGapTie('388', L);
    const d = await repeatabilityDrive();
    const labels = d.labels;
    if (labels.runA.label !== 'live' || labels.runA.ruleCheck.ok !== true) throw new Error(`run A is not honestly labeled live: ${JSON.stringify(labels.runA)}`);
    if (labels.runB.label !== 'controlled-replay' || labels.runB.ruleCheck.ok !== true) throw new Error(`run B is not honestly labeled controlled-replay: ${JSON.stringify(labels.runB)}`);
    if (labels.inputs.label !== 'fixture') throw new Error(`the deterministic fixture inputs are not labeled fixture: ${JSON.stringify(labels.inputs)}`);
    if (!labels.runA.basis.includes('first observation') || !labels.runB.basis.includes('re-run')) throw new Error(`the label bases do not distinguish the two runs: ${JSON.stringify({ a: labels.runA.basis, b: labels.runB.basis })}`);
    if (labels.mislabeledLiveRefused === null || !labels.mislabeledLiveRefused.includes('controlled-replay')) throw new Error(`labeling the re-run live was not refused: ${labels.mislabeledLiveRefused}`);
    if (labels.runA.operationRef === labels.runB.operationRef) throw new Error('the labeled runs are not two real distinct observations');
  });

  it(title('389', 'driven: representative-workload comparison — the reported time/resource effect is computed only from the two runs comparable with the representative workload, and the materially different run (different command) is excluded by the shipped partition gate with its rationale'), { timeout: 300_000 }, async () => {
    expectRowIdentity('389', title('389', 'driven: representative-workload comparison — the reported time/resource effect is computed only from the two runs comparable with the representative workload, and the materially different run (different command) is excluded by the shipped partition gate with its rationale'), L);
    expectGapTie('389', L);
    const d = await repeatabilityDrive();
    const rep = d.representative;
    if (JSON.stringify(rep.includedRefs) !== JSON.stringify(['op:repeat-run-a', 'op:repeat-run-b'])) throw new Error(`the representative partition did not include exactly the two comparable runs: ${JSON.stringify(rep.includedRefs)}`);
    if (rep.excluded.length !== 1 || rep.excluded[0].operationRef !== 'op:repeat-other-workload') throw new Error(`the non-representative run was not excluded: ${JSON.stringify(rep.excluded)}`);
    if (!/materially different workload: command/.test(rep.excluded[0].rationale)) throw new Error(`the exclusion rationale does not name the real difference: ${rep.excluded[0].rationale}`);
    if (rep.effectsFromIncludedRunsOnly !== true) throw new Error('the reported effects do not come only from the representative-workload runs');
    if (rep.reportedEffects.time.status !== 'measured') throw new Error(`the reported time effect is not measured: ${JSON.stringify(rep.reportedEffects.time)}`);
    if (rep.reportedEffects.resourceStatus !== 'measured') throw new Error(`the reported resource effect is not measured: ${rep.reportedEffects.resourceStatus}`);
    if (rep.workload.command !== d.recordedInputs.treeDigest && !rep.workload.inputFixture.includes(d.recordedInputs.treeDigest)) throw new Error('the representative workload does not name the recorded inputs');
  });

  it(title('391', 'driven: expected observation for measurement hygiene pre-registered before the re-run output is inspected — same host/config, unchanged recorded inputs, reproduced within the pre-registered tolerance; a wrong pre-registered host expectation fails the same predicate'), { timeout: 300_000 }, async () => {
    expectRowIdentity('391', title('391', 'driven: expected observation for measurement hygiene pre-registered before the re-run output is inspected — same host/config, unchanged recorded inputs, reproduced within the pre-registered tolerance; a wrong pre-registered host expectation fails the same predicate'), L);
    expectGapTie('391', L);
    const d = await repeatabilityDrive();
    const e = d.expectedObservation;
    if (e.preRegistered.registeredBeforeRerunInspected !== true) throw new Error('the hygiene expectation was not registered before the re-run output was inspected');
    if (e.preRegistered.sameHost !== true || e.preRegistered.sameConfig !== true || e.preRegistered.inputsUnchanged !== true) throw new Error(`the pre-registered hygiene expectation is not concrete: ${JSON.stringify(e.preRegistered)}`);
    if (e.preRegistered.reproduced !== true || e.preRegistered.tolerancePct !== 40) throw new Error(`the pre-registered reproduce expectation is not concrete: ${JSON.stringify(e.preRegistered)}`);
    if (e.matched !== true) throw new Error('the observed hygiene did not match the pre-registered expectation');
    if (e.wrongExpectationFails !== true) throw new Error('the hygiene predicate has no teeth: a wrong pre-registered host expectation did not fail it');
    // The matched observation is the real one (same recorded digest, real reproduce result).
    if (d.variability.runA === 'unobserved' || d.variability.runB === 'unobserved') throw new Error(`the repeat runs left no real variability observation: ${JSON.stringify(d.variability)}`);
  });
});
