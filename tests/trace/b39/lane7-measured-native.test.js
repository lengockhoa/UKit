// @test-serial: it compares measured times
// @test-size medium
// b39 lane 7 — measured comparisons (native/deterministic workstream), V5-12 rows 348/349/350/351.
// Every case drives the REAL measured comparison its ledger gap names: old (per-file JS reference)
// vs new (native batch) over the identical 320-file tree with behavior/failure parity, the
// installed-copy caller resolution + artifact version that gates the installed-consumer label, the
// requirement link with genuine remaining dependencies, a contract-covered material variation, and
// the genuinely inapplicable empty-workload case.
import { describe, it, afterAll } from 'vitest';
import {
  title, expectRowIdentity, expectGapTie, teardownLane7Drives, nativeDeterministicDrive,
} from './helpers-lane7.js';

const L = 'b39 lane7 native';

afterAll(teardownLane7Drives);

describe('b39 lane7 — measured comparisons: V5-12 native/deterministic workstream', () => {
  it(title('348', 'driven: measured old vs new run with behavior/failure parity through the shipped comparator gates (320-file real tree, per-side child processes), gated by actual caller resolution + artifact version on the installed copy before any installed-consumer evidence'), { timeout: 300_000 }, async () => {
    expectRowIdentity('348', title('348', 'driven: measured old vs new run with behavior/failure parity through the shipped comparator gates (320-file real tree, per-side child processes), gated by actual caller resolution + artifact version on the installed copy before any installed-consumer evidence'), L);
    expectGapTie('348', L);
    const d = await nativeDeterministicDrive();
    if (!d.record.complete) throw new Error(`the measured old vs new comparison record is incomplete: ${JSON.stringify(d.record.gates)}`);
    if (d.verdict !== 'faster') throw new Error(`the measured verdict is not faster (js ${Math.round(d.totalsMs.js)} ms vs native ${Math.round(d.totalsMs.native)} ms): ${d.verdict}`);
    if (!(d.totalsMs.native < d.totalsMs.js)) throw new Error('the native batch is not actually faster than the JS reference');
    if (!d.parity.fingerprintsMatch) throw new Error(`behavior parity failed: ${JSON.stringify(d.parity)}`);
    if (!d.failureParity.noFabricatedDigest) throw new Error(`failure parity failed: ${JSON.stringify(d.failureParity)}`);
    for (const side of ['baseline', 'candidate']) {
      if (d.samplesMs[side].length !== 2 || !d.samplesMs[side].every((s) => Number.isFinite(s) && s > 0)) throw new Error(`the ${side} samples are not two real positive timings: ${JSON.stringify(d.samplesMs[side])}`);
    }
    if (d.counts.baseline.boundaryCrossings !== 0 || d.counts.candidate.boundaryCrossings !== 1) throw new Error(`the boundary-crossing counts are not the real runner shapes: ${JSON.stringify(d.counts)}`);
    // The installed-consumer gate: actual caller resolution + artifact version BEFORE the label.
    const cr = d.callerResolution;
    if (!cr.installedEntryIsPackageCopy) throw new Error(`the caller resolution did not use the installed package copy: ${cr.installedEntry}`);
    if (!cr.binInsideInstalledProject) throw new Error(`the resolved owning binary is not inside the installed project: ${cr.resolvedBin}`);
    if (!cr.artifactVersion.allEqual) throw new Error(`the artifact version does not match across manifest/installed copy/repo: ${JSON.stringify(cr.artifactVersion)}`);
    if (cr.label.granted !== 'installed-consumer-evidence') throw new Error(`the installed-consumer label was not granted on resolved caller + version: ${cr.label.granted}`);
    if (cr.label.refusedForUnresolvedCaller !== 'refused' || cr.label.disabledReason !== 'disabled') throw new Error(`the unresolved caller did not fail the label: ${JSON.stringify(cr.label)}`);
  });

  it(title('349', 'driven: requirement link on the measured record — the comparison workload names requirement V5-12:349 in its output obligations on both sides, the retained dependencies are genuine (prebuild binary, JS fallback) with real evidence, and the dependency-free claim is refused'), { timeout: 300_000 }, async () => {
    expectRowIdentity('349', title('349', 'driven: requirement link on the measured record — the comparison workload names requirement V5-12:349 in its output obligations on both sides, the retained dependencies are genuine (prebuild binary, JS fallback) with real evidence, and the dependency-free claim is refused'), L);
    expectGapTie('349', L);
    const d = await nativeDeterministicDrive();
    const link = d.requirementLink;
    if (link.requirementId !== 'V5-12:349') throw new Error(`the link does not name the exact requirement: ${link.requirementId}`);
    if (!link.linkedOnRecord) throw new Error('the measured improvement is not linked to the exact requirement on the record');
    if (!link.linkedThrough.includes('outputObligations')) throw new Error(`the link mechanism is not the real workload obligations: ${link.linkedThrough}`);
    if (link.operationRefs.length !== 2 || new Set(link.operationRefs).size !== 2) throw new Error(`the link does not span both sides of the measured comparison: ${JSON.stringify(link.operationRefs)}`);
    if (link.establishes.length < 40) throw new Error(`the established claim is not concrete: ${link.establishes}`);
    if (link.remainingDependencies.length !== 2) throw new Error(`the genuine remaining dependencies are not both retained: ${JSON.stringify(link.remainingDependencies)}`);
    if (!link.remainingDependencies.every((dep) => dep.genuine && dep.evidence.length > 0)) throw new Error(`a retained dependency lacks real evidence: ${JSON.stringify(link.remainingDependencies)}`);
    if (d.dependencyFreeClaimRefused !== true) throw new Error('the dependency-free claim was not refused — the JS fallback leg really exists');
    // The measured improvement the link points at is the real one.
    if (d.record.complete !== true || d.verdict !== 'faster') throw new Error(`the linked improvement is not the measured record: ${d.record.complete}/${d.verdict}`);
  });

  it(title('350', 'driven: material input variation (maxBytes) and capability variation (backend disabled) on the profiled native boundary over the real workload — too-large slot maps to null for the JS reference, every covered slot matches the JS reference, disabled backend returns null'), { timeout: 300_000 }, async () => {
    expectRowIdentity('350', title('350', 'driven: material input variation (maxBytes) and capability variation (backend disabled) on the profiled native boundary over the real workload — too-large slot maps to null for the JS reference, every covered slot matches the JS reference, disabled backend returns null'), L);
    expectGapTie('350', L);
    const d = await nativeDeterministicDrive();
    const v = d.variation;
    if (!v.boundary.includes('native.mjs nativeHashFiles')) throw new Error(`the profiled boundary is not the real one: ${v.boundary}`);
    if (!v.contract.includes('too-large') || !v.contract.includes('null')) throw new Error(`the contract is not stated: ${v.contract}`);
    if (v.runs.length !== 2) throw new Error(`the material input variation did not run both maxBytes settings: ${JSON.stringify(v.runs)}`);
    const [normal, tight] = v.runs;
    if (normal.maxBytes !== 262144 || normal.nullSlots.length !== 0 || normal.covered !== 5) throw new Error(`the covered-input baseline variation is wrong: ${JSON.stringify(normal)}`);
    if (tight.maxBytes !== 1024 || tight.nullSlots.join(',') !== 'src/big.js' || tight.covered !== 4) throw new Error(`the tight-maxBytes variation did not map the too-large slot to null per the contract: ${JSON.stringify(tight)}`);
    if (v.capabilityVariation.nativeReturnedNull !== true || v.capabilityVariation.env !== 'UKIT_NATIVE=0') throw new Error(`the capability variation did not really disable the backend: ${JSON.stringify(v.capabilityVariation)}`);
    if (v.capabilityVariation.disabledReason !== 'disabled') throw new Error(`the disabled backend reason is not the real one: ${v.capabilityVariation.disabledReason}`);
    if (!(v.capabilityVariation.elapsedMs > 0)) throw new Error('the capability-variation run measured no real elapsed time');
    if (v.behaviorPerContract !== true) throw new Error(`the variation behavior does not match the contract: ${JSON.stringify(v)}`);
    if (v.jsReferenceParityOnEveryCoveredSlot !== true) throw new Error('a covered slot digest differs from the JS reference');
  });

  it(title('351', 'driven: genuinely inapplicable case — the empty workload (zero files) really carries no digest units for either side, recorded with its actual scope condition (files.length === 0) and left an open row (UNKNOWN) because the shipped gate refuses a verdict there'), { timeout: 300_000 }, async () => {
    expectRowIdentity('351', title('351', 'driven: genuinely inapplicable case — the empty workload (zero files) really carries no digest units for either side, recorded with its actual scope condition (files.length === 0) and left an open row (UNKNOWN) because the shipped gate refuses a verdict there'), L);
    expectGapTie('351', L);
    const d = await nativeDeterministicDrive();
    const ina = d.inapplicable;
    if (ina.applicable !== false) throw new Error('the empty workload is not honestly recorded as inapplicable');
    if (!ina.scopeCondition.includes('files.length === 0')) throw new Error(`the actual scope condition is not recorded: ${ina.scopeCondition}`);
    if (ina.evidence.nativeEmptyListResult !== 'null') throw new Error(`the empty workload did not really produce the contract null (no work units): ${ina.evidence.nativeEmptyListResult}`);
    if (ina.evidence.jsHashOps !== 0 || ina.evidence.bothCompletedWithoutError !== true) throw new Error(`the inapplicable-case evidence is not real: ${JSON.stringify(ina.evidence)}`);
    if (ina.gateTooth.speedClaimStatus !== 'open' || !/missing timing samples/.test(ina.gateTooth.prerequisite)) throw new Error(`the shipped gate did not refuse a verdict on the inapplicable workload: ${JSON.stringify(ina.gateTooth)}`);
    if (ina.openRow.status !== 'open' || ina.openRow.baseline.value !== 'UNKNOWN') throw new Error(`the inapplicable case is not an honest open row: ${JSON.stringify(ina.openRow)}`);
    if (ina.openRow.baseline.operationRef !== 'op:empty-js' || ina.openRow.candidate.operationRef !== 'op:empty-native') throw new Error(`the open row does not reference the actually observed (empty) operations: ${JSON.stringify(ina.openRow)}`);
  });
});
