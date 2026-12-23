// @test-serial: it compares measured times
// @test-size medium
// b39 lane 7 — measured comparisons (proof parity + optimization choice workstream), V5-12 rows
// 405/406/428/430. Every case drives the REAL measured comparison its ledger gap names: the
// owner-grant wait identified independently at the real allocation-gate boundary, the data-scope
// separation between local timing and the real public-registry verification, the four captured
// fields with open measurements at their real scope through chooseApproach + optimizationGate +
// speedClaim, and the affected dependents verified on the integrated result before the choice is
// accepted.
import { describe, it, afterAll } from 'vitest';
import {
  title, expectRowIdentity, expectGapTie, teardownLane7Drives, parityDrive, optimizationDrive,
} from './helpers-lane7.js';

const L = 'b39 lane7 parity/optimization';

afterAll(teardownLane7Drives);

describe('b39 lane7 — measured comparisons: V5-12 proof parity + optimization choice workstream', () => {
  it(title('405', 'driven: owner-grant wait identified independently where observable — the real waitForMemory allocation gate with a real sleep below threshold (waitedMs > 0) measured in its own scope with its own operationRef, separately from the granted work run (ungated boundary shows waitedMs 0)'), { timeout: 300_000 }, async () => {
    expectRowIdentity('405', title('405', 'driven: owner-grant wait identified independently where observable — the real waitForMemory allocation gate with a real sleep below threshold (waitedMs > 0) measured in its own scope with its own operationRef, separately from the granted work run (ungated boundary shows waitedMs 0)'), L);
    expectGapTie('405', L);
    const d = await parityDrive();
    const g = d.grantWait;
    if (g.observed !== true || !(g.waitedMs > 0)) throw new Error(`the gated grant did not really wait: ${JSON.stringify(g)}`);
    if (g.freeMb !== 60) throw new Error(`the grant did not pass at the real threshold crossing: ${g.freeMb}`);
    if (g.operationRef !== 'op:grant-wait') throw new Error(`the grant wait carries no own operationRef: ${g.operationRef}`);
    if (!g.boundary.includes('waitForMemory')) throw new Error(`the wait is not attributed to the real grant boundary: ${g.boundary}`);
    if (g.ungatedWaitedMs !== 0) throw new Error(`the ungated boundary did not show waitedMs 0 (the wait must belong to the gate, not the work): ${g.ungatedWaitedMs}`);
    const w = d.workLeg;
    if (!(w.elapsedMs > 0) || w.units !== 12) throw new Error(`the granted work run is not a real measured run: ${JSON.stringify(w)}`);
    if (d.independent.separateRefs !== true || d.independent.notConflated !== true) throw new Error(`the grant wait and the work are conflated: ${JSON.stringify(d.independent)}`);
    if (d.grantRow.status !== 'measured' || !(d.grantRow.candidate.value > 0) || d.grantRow.baseline.value !== 0) throw new Error(`the grant-wait row is not measured: ${JSON.stringify(d.grantRow)}`);
    if (d.grantRow.baseline.operationRef !== 'op:grant-ungated') throw new Error(`the ungated boundary is not its own observed operation: ${d.grantRow.baseline.operationRef}`);
  });

  it(title('406', 'driven: data scope separation — local timing of the real digest batch and the real public npm registry verification (npm view) live in separate scopes with separate operationRefs, the registry run is excluded from the local comparison by the shipped partition gate, and the version parity is asserted'), { timeout: 300_000 }, async () => {
    expectRowIdentity('406', title('406', 'driven: data scope separation — local timing of the real digest batch and the real public npm registry verification (npm view) live in separate scopes with separate operationRefs, the registry run is excluded from the local comparison by the shipped partition gate, and the version parity is asserted'), L);
    expectGapTie('406', L);
    const d = await parityDrive();
    const s = d.dataScope;
    if (!s.localScope.operationRef || !s.registryScope.operationRef || s.localScope.operationRef === s.registryScope.operationRef) throw new Error(`the two scopes are not separately referenced: ${JSON.stringify({ local: s.localScope.operationRef, registry: s.registryScope.operationRef })}`);
    if (!s.registryScope.scope.includes('public npm registry') || !s.localScope.scope.includes('local timing')) throw new Error(`the scopes are not named: ${JSON.stringify({ local: s.localScope.scope, registry: s.registryScope.scope })}`);
    if (!s.registryScope.excludedFromLocalSamples) throw new Error('the registry latency is not excluded from the local timing samples');
    if (!(s.registryScope.latencyMs > 0)) throw new Error('the registry leg measured no real latency');
    if (!s.registryRunExcludedFromLocalComparison.includes('materially different workload')) throw new Error(`the shipped partition gate did not refuse the registry scope in the local comparison: ${s.registryRunExcludedFromLocalComparison}`);
    if (s.localScope.row.status !== 'measured' || !(s.localScope.samplesMs[0] > 0)) throw new Error(`the local timing leg is not a real measured run: ${JSON.stringify(s.localScope.row)}`);
    // The published version trails a candidate until it ships: parity must be reported as it is, never assumed.
    if (s.versionParity.matches !== (s.versionParity.registryVersion === s.versionParity.pkgVersion)) throw new Error(`the parity verdict contradicts the two versions: ${JSON.stringify(s.versionParity)}`);
  });

  it(title('428', 'driven: the four captured fields for the justified faster approach — actual candidate (chosen approach + fingerprint + loser why), host/environment, inputs, terminal result through chooseApproach + optimizationGate + speedClaim, with the unmeasured dimension stated as an open row (UNKNOWN) at its real scope'), { timeout: 300_000 }, async () => {
    expectRowIdentity('428', title('428', 'driven: the four captured fields for the justified faster approach — actual candidate (chosen approach + fingerprint + loser why), host/environment, inputs, terminal result through chooseApproach + optimizationGate + speedClaim, with the unmeasured dimension stated as an open row (UNKNOWN) at its real scope'), L);
    expectGapTie('428', L);
    const d = await optimizationDrive();
    const cap = d.captured;
    if (cap.candidate.chosen !== 'native-batched') throw new Error(`the actual candidate is not the measured winner: ${cap.candidate.chosen}`);
    if (!/^[0-9a-f]{64}$/.test(cap.candidate.fingerprint)) throw new Error(`the candidate fingerprint is not real: ${cap.candidate.fingerprint}`);
    if (!cap.candidate.loserWhy.some((w) => /^slower end to end \(/.test(w))) throw new Error(`the loser does not carry the concrete end-to-end observation: ${JSON.stringify(cap.candidate.loserWhy)}`);
    if (!cap.hostEnvironment.platform || !cap.hostEnvironment.node || !Number.isFinite(cap.hostEnvironment.loadavg1) || !Number.isFinite(cap.hostEnvironment.freeMb)) throw new Error(`the actual host/environment is not captured: ${JSON.stringify(cap.hostEnvironment)}`);
    if (cap.inputs.files !== 20 || cap.inputs.sampleCountPerApproach !== 2) throw new Error(`the actual inputs are not captured: ${JSON.stringify(cap.inputs)}`);
    if (cap.terminalResult.recordComplete !== true || !['faster', 'slower', 'equal'].includes(cap.terminalResult.verdict)) throw new Error(`the terminal result is not captured: ${JSON.stringify(cap.terminalResult)}`);
    if (cap.terminalResult.allChildrenExitedClean !== true) throw new Error('a measured child did not finish clean');
    if (cap.openMeasurements[0].value !== 'UNKNOWN' || !cap.openMeasurements[0].scope || !cap.openMeasurements[0].operationRef) throw new Error(`the open measurement is not stated at its real scope: ${JSON.stringify(cap.openMeasurements)}`);
    if (d.time.status !== 'measured' || d.time.verdict !== 'faster') throw new Error(`the speed claim is not a measured faster verdict: ${JSON.stringify(d.time)}`);
    if (d.gate.allowed !== true) throw new Error(`the optimization gate does not allow the measured choice: ${d.gate.missing.join('; ')}`);
    if (d.record.complete !== true) throw new Error(`the comparison record is incomplete: ${JSON.stringify(d.record.gates)}`);
    if (d.fingerprintsMatch !== true) throw new Error('the two approaches do not produce the identical fingerprint over the identical tree');
  });

  it(title('430', 'driven: affected dependents verified before accepting the choice — the shipped uve forwardClosure enumerates the real import edges into lib/native.mjs, each dependent is verified by a real run on the integrated result (identical digests, real uve module), and the acceptance predicate refuses an unverified dependent'), { timeout: 300_000 }, async () => {
    expectRowIdentity('430', title('430', 'driven: affected dependents verified before accepting the choice — the shipped uve forwardClosure enumerates the real import edges into lib/native.mjs, each dependent is verified by a real run on the integrated result (identical digests, real uve module), and the acceptance predicate refuses an unverified dependent'), L);
    expectGapTie('430', L);
    const d = await optimizationDrive();
    const dep = d.dependents;
    if (JSON.stringify(dep.order) !== JSON.stringify(['enumerate-dependents', 'verify-dependents', 'accept-choice'])) throw new Error(`the verification order is not enforced: ${JSON.stringify(dep.order)}`);
    if (!dep.enumeratedWith.includes('forwardClosure')) throw new Error(`the dependents were not enumerated with the shipped closure: ${dep.enumeratedWith}`);
    if (!dep.affected.includes('template_project/.claude/ukit/index/lib/index-core.mjs') || !dep.affected.includes('template_project/.claude/ukit/index/uve.mjs')) throw new Error(`the real affected dependents were not enumerated: ${JSON.stringify(dep.affected)}`);
    if (dep.checks.length !== 2 || !dep.checks.every((c) => c.verified === true)) throw new Error(`every affected dependent must verify on the integrated result: ${JSON.stringify(dep.checks)}`);
    if (!dep.checks[0].check.includes('identical digests')) throw new Error(`the index-core dependent check is not the real digest parity: ${dep.checks[0].check}`);
    if (!dep.checks[1].check.includes('real uve module')) throw new Error(`the uve dependent check is not a real run: ${dep.checks[1].check}`);
    if (dep.verifiedBeforeAccepting !== true) throw new Error('the choice was accepted before the dependents verified');
    if (dep.acceptedAfterVerification.chosen !== 'native-batched' || dep.acceptedAfterVerification.gateAllowed !== true || dep.acceptedAfterVerification.recordComplete !== true) throw new Error(`the acceptance does not rest on the measured record: ${JSON.stringify(dep.acceptedAfterVerification)}`);
    if (d.blockedGateMissing.length === 0 || !d.blockedGateMissing.some((m) => /two recorded runs/.test(m))) throw new Error(`the single-sample gate refusal is not recorded: ${JSON.stringify(d.blockedGateMissing)}`);
  });
});
