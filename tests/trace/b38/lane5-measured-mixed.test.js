// @test-size medium
// b38 lane 5 — measured comparisons, mixed workstream rows (V5-13 resource controls +
// native replacement, V5-04 dispatch overlap, V5-14 interaction counts).
// Every case drives the REAL measured comparison its ledger gap names (b37 lane-6
// measured-spares continuation): per-row identity binding (sha16(master sentence) === ledger
// textSha), flip-safe gap ties, and the actual measurement.
import { describe, it, afterAll } from 'vitest';
import {
  rowTitle, expectRowIdentity, expectGapTie, teardownLane5Drives,
  resourceControlsDrive, nativeReplacementDrive, dispatchOverlapDrive, interactionCountDrive,
} from './helpers-lane5.js';

const L = 'b38 lane5';

afterAll(teardownLane5Drives);

describe('b38 lane5 — measured comparisons (V5-13 resource controls / native replacement, V5-04 dispatch overlap, V5-14 interaction counts)', () => {
  it(rowTitle('V5-13:149', 'driven: measured resource controls — real captureResource record plus every named refusal (missing fields, bad value, missing side, half-measured pair), the wait-for-memory exhausted/sufficient/no-gate outcomes, and supported-input-preserved after recovery, each checked against its exact message'), { timeout: 120_000 }, async () => {
    expectRowIdentity('V5-13', '149', rowTitle('V5-13:149', 'driven: measured resource controls — real captureResource record plus every named refusal (missing fields, bad value, missing side, half-measured pair), the wait-for-memory exhausted/sufficient/no-gate outcomes, and supported-input-preserved after recovery, each checked against its exact message'), L);
    expectGapTie('V5-13', '149', L);
    const d = await resourceControlsDrive();
    // Real positive capture first (supported input preserved by the improvement).
    if (!(d.realCapture.peakRssBytes > 0) || !(d.realCapture.cpuUserMs >= 0)) throw new Error(`captureResource did not produce a real measured record: ${JSON.stringify(d.realCapture)}`);
    if (d.refusals.brokenUsage !== 'process.resourceUsage() fields missing') throw new Error(`the missing-field refusal message changed: ${d.refusals.brokenUsage}`);
    if (d.refusals.badField !== 'resource field peakRssBytes must be a measured non-negative number') throw new Error(`the bad-value refusal message changed: ${d.refusals.badField}`);
    if (d.refusals.missingSide !== 'capture resource usage (peak RSS + CPU time via process.resourceUsage()) for BOTH sides') throw new Error(`the missing-side prerequisite changed: ${d.refusals.missingSide}`);
    if (d.refusals.halfMeasured !== 'resource usage not measured on every side: cpuSystemMs') throw new Error(`the half-measured refusal changed: ${d.refusals.halfMeasured}`);
    if (d.allocation.exhausted.ok !== false || d.allocation.exhausted.freeMb !== 10) throw new Error(`the exhausted wait did not report its real probe reading: ${JSON.stringify(d.allocation.exhausted)}`);
    if (d.allocation.sufficient.ok !== true) throw new Error('the sufficient wait did not pass');
    if (d.allocation.noGate.ok !== true || d.allocation.noGate.waitedMs !== 0) throw new Error(`the no-gate wait is not an immediate pass: ${JSON.stringify(d.allocation.noGate)}`);
    if (!(d.availableMemoryMb > 0)) throw new Error('availableMemoryMb did not produce a real reading');
    if (d.fallbackMb !== 3072) throw new Error(`the injected fallback did not use its freemem reading: ${d.fallbackMb}`);
    if (d.timeMarkers.bsd !== 1234 || d.timeMarkers.gnu !== 2048 * 1024) throw new Error(`the time RSS parser markers changed: ${JSON.stringify(d.timeMarkers)}`);
    if (d.timeMarkerNull !== null) throw new Error('a non-RSS sample was parsed as a time RSS reading');
    if (!d.supportedInputPreserved.preserved) throw new Error('the supported-input-preserved check failed after recovery');
    if (!d.attribution.preserved) throw new Error(`attribution refs were not preserved through captureResource -> resourceClaim -> comparisonRow: ${JSON.stringify(d.attribution)}`);
  });

  it(rowTitle('V5-13:151', 'driven: measured attribution — scoped in-flight work keeps its original controller through the whole resource chain (controller string flows into captureResource, resourceClaim, comparisonRow, repeatedWork record + claim)'), { timeout: 120_000 }, async () => {
    expectRowIdentity('V5-13', '151', rowTitle('V5-13:151', 'driven: measured attribution — scoped in-flight work keeps its original controller through the whole resource chain (controller string flows into captureResource, resourceClaim, comparisonRow, repeatedWork record + claim)'), L);
    expectGapTie('V5-13', '151', L);
    const d = await resourceControlsDrive();
    const a = d.attribution;
    if (a.controller !== 'b38-lane5-resource-controls') throw new Error(`the original controller string changed: ${a.controller}`);
    if (!a.preserved) throw new Error(`attribution not preserved end to end: ${JSON.stringify(a)}`);
    if (!a.baselineRef.endsWith('op:ctrl-attrib-base') || !a.candidateRef.endsWith('op:ctrl-attrib-cand')) throw new Error(`the operation refs do not carry the original controller: ${JSON.stringify({ baselineRef: a.baselineRef, candidateRef: a.candidateRef })}`);
    if (a.row.status !== 'measured') throw new Error('the attributed comparison row is not measured');
    if (a.repeatedWorkRecord.operationRef !== `${a.controller}:op:ctrl-work-base` || a.repeatedWorkRecord.kind !== 'repeated-work') throw new Error(`the attributed repeated-work record lost its operationRef: ${JSON.stringify(a.repeatedWorkRecord)}`);
    if (a.repeatedWorkClaim.status !== 'measured' || a.repeatedWorkClaim.baselineRef !== a.repeatedWorkRecord.operationRef) throw new Error(`the attributed repeated-work claim is not measured under the original refs: ${JSON.stringify(a.repeatedWorkClaim)}`);
    if (!a.claimsOriginalController) throw new Error('the measured claims do not name the original controller');
  });

  it(rowTitle('V5-13:161', 'driven: measured inventory — current implementation and expected effect of the native candidate + superseded runtime recorded from REAL files (prebuilds manifest protocol, NATIVE_OPS, installed manifest, identical fingerprints), operationRef on the records'), { timeout: 300_000 }, async () => {
    expectRowIdentity('V5-13', '161', rowTitle('V5-13:161', 'driven: measured inventory — current implementation and expected effect of the native candidate + superseded runtime recorded from REAL files (prebuilds manifest protocol, NATIVE_OPS, installed manifest, identical fingerprints), operationRef on the records'), L);
    expectGapTie('V5-13', '161', L);
    const d = await nativeReplacementDrive();
    const inv = d.inventory;
    if (inv.installedManifestProtocol !== 1) throw new Error(`the installed manifest protocol changed: ${inv.installedManifestProtocol}`);
    if (!Array.isArray(inv.ops) || !['discover', 'hash', 'grep', 'strip', 'impact'].every((op) => inv.ops.includes(op))) throw new Error(`NATIVE_OPS changed: ${JSON.stringify(inv.ops)}`);
    if (!/identical digest fingerprints/.test(inv.expectedEffect)) throw new Error(`the expected effect of the substitution is not identical fingerprints: ${inv.expectedEffect}`);
    if (!/hashFileContent/.test(inv.supersededRuntime)) throw new Error(`the superseded runtime entry point changed: ${inv.supersededRuntime}`);
    if (inv.operationRef !== 'op:native-inventory') throw new Error(`the inventory record lost its operationRef: ${inv.operationRef}`);
    if (!d.parity.fingerprintsMatch) throw new Error('the expected effect was not measured: the two runtimes do not produce identical fingerprints');
  });

  it(rowTitle('V5-13:162', 'driven: measured profile — end-to-end cost profiled BEFORE substitution (n>=2 real timings, finite median>0, order profile->parity) recorded through the shipped comparator with the profile operationRef'), { timeout: 300_000 }, async () => {
    expectRowIdentity('V5-13', '162', rowTitle('V5-13:162', 'driven: measured profile — end-to-end cost profiled BEFORE substitution (n>=2 real timings, finite median>0, order profile->parity) recorded through the shipped comparator with the profile operationRef'), L);
    expectGapTie('V5-13', '162', L);
    const d = await nativeReplacementDrive();
    const p = d.profileBefore;
    if (!Array.isArray(p.samplesMs) || p.samplesMs.length < 2) throw new Error(`the end-to-end profile is not backed by at least two real timings: ${JSON.stringify(p.samplesMs)}`);
    if (!p.samplesMs.every((s) => Number.isFinite(s) && s > 0)) throw new Error(`the profile timings are not real positive measurements: ${JSON.stringify(p.samplesMs)}`);
    if (!(p.medianMs > 0)) throw new Error(`the profile median is not a finite positive number: ${p.medianMs}`);
    if (!Array.isArray(p.order) || p.order.join(',') !== 'profile,parity') throw new Error(`the measured order is not profile-before-parity: ${JSON.stringify(p.order)}`);
    if (p.operationRef !== 'op:pre-substitution-profile') throw new Error(`the profile record lost its operationRef: ${p.operationRef}`);
    if (!(p.n >= 2) || p.status === 'unobserved' || p.status === 'single-sample') throw new Error(`the shipped variability gate rejected the profile: n=${p.n}, status=${p.status}`);
  });

  it(rowTitle('V5-13:165', 'driven: measured rewiring — supported callers proven live and mapped to the one owner (runNativeOp), caller set asserted from real files, protocol version carried'), { timeout: 300_000 }, async () => {
    expectRowIdentity('V5-13', '165', rowTitle('V5-13:165', 'driven: measured rewiring — supported callers proven live and mapped to the one owner (runNativeOp), caller set asserted from real files, protocol version carried'), L);
    expectGapTie('V5-13', '165', L);
    const d = await nativeReplacementDrive();
    const w = d;
    if (!w.ownerProvenLive) throw new Error('the one owner (runNativeOp) is not proven live by a real measured op');
    if (!Array.isArray(w.rewireMap) || !w.rewireMap.every((e) => e.owner === 'lib/native.mjs')) throw new Error(`the rewire map does not route every supported caller through the one owner: ${JSON.stringify(w.rewireMap)}`);
    if (w.rewireMap.map((e) => e.caller).sort().join(',') !== 'lib/index-core.mjs,test-batches.mjs,uve.mjs') throw new Error(`the rewire map callers changed: ${w.rewireMap.map((e) => e.caller).join(', ')}`);
    if (w.callers.join(', ') !== 'lib/index-core.mjs, lib/native.mjs, test-batches.mjs, uve.mjs') throw new Error(`the supported caller set changed: ${w.callers.join(', ')}`);
    if (!w.callers.includes('lib/native.mjs')) throw new Error('the owner itself is not in the proven-live caller set');
  });

  it(rowTitle('V5-13:167', 'driven: measured retirement — parity first (0 mismatches, full cover, failure parity), then the previous live implementation retired to fallback (jsFallbackNeeded 0, live contract string, nowRole) recorded on the real files'), { timeout: 300_000 }, async () => {
    expectRowIdentity('V5-13', '167', rowTitle('V5-13:167', 'driven: measured retirement — parity first (0 mismatches, full cover, failure parity), then the previous live implementation retired to fallback (jsFallbackNeeded 0, live contract string, nowRole) recorded on the real files'), L);
    expectGapTie('V5-13', '167', L);
    const d = await nativeReplacementDrive();
    const r = d.retire;
    if (d.parity.mismatches !== 0) throw new Error(`parity did not reach zero mismatches before retirement: ${d.parity.mismatches}`);
    if (d.parity.covered !== d.parity.files) throw new Error(`coverage is not full: ${d.parity.covered}/${d.parity.files}`);
    if (d.failureParity.js === 'digest-fabricated' || d.failureParity.native === 'digest-fabricated') throw new Error('failure parity was not proven before retirement');
    if (r.jsFallbackNeeded !== 0) throw new Error(`the JS reference is still needed after retirement: ${r.jsFallbackNeeded} files`);
    if (!r.contract.includes('One native batch when available; any miss falls to the JS reference')) throw new Error('the index-core live contract string (one native batch, any miss falls to the JS reference) is not intact');
    if (!/fallback/.test(r.nowRole)) throw new Error(`the retired implementation role changed: ${r.nowRole}`);
    if (!d.inventory || !d.profileBefore || !d.parity || !r) throw new Error('the retirement record bundle is missing one of its measured parts');
  });

  it(rowTitle('V5-04:228', 'driven: measured dispatch comparison at equivalent workload — the same 8-unit project driven at 1/4/8 concurrent AI dispatches through the real mission journal + dispatch-overlap bench, every recorded peak/concurrency asserted from disk events'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-04', '228', rowTitle('V5-04:228', 'driven: measured dispatch comparison at equivalent workload — the same 8-unit project driven at 1/4/8 concurrent AI dispatches through the real mission journal + dispatch-overlap bench, every recorded peak/concurrency asserted from disk events'), L);
    expectGapTie('V5-04', '228', L);
    const d = await dispatchOverlapDrive();
    for (const w of [1, 4, 8]) {
      const s = d.shapes[String(w)];
      if (!s) throw new Error(`the workers=${w} leg is missing from the measured comparison`);
      if (s.peakConcurrent !== w) throw new Error(`the workers=${w} leg did not measure peakConcurrent ${w}: ${s.peakConcurrent}`);
      if (s.completed !== 8) throw new Error(`the workers=${w} leg did not complete all 8 units: ${s.completed}`);
      if (s.units !== 8) throw new Error(`the workers=${w} leg is not the equivalent 8-unit workload: ${s.units}`);
      if (s.schemaChecked !== true) throw new Error(`the workers=${w} leg did not schema-check its journal events`);
      if (typeof s.missionId !== 'string' || !s.missionId) throw new Error(`the workers=${w} leg lost its real mission id`);
    }
    if (d.shapes['8'].units !== 8) throw new Error(`the driven project is not the equivalent 8-unit workload: ${d.shapes['8'].units}`);
    const inv228 = d.invalidation;
    if (inv228.overCapDenied !== 1) throw new Error(`the invalidation record did not capture exactly one over-cap denial after the comparison: ${inv228.overCapDenied}`);
    if (inv228.completedUnchanged !== 8) throw new Error(`the candidate/requirement/environment change altered the completed set: ${inv228.completedUnchanged}`);
    if (inv228.deniedToolUseId !== 'over-cap-9') throw new Error(`the invalidation record lost the denied dispatch identity: ${inv228.deniedToolUseId}`);
    if (inv228.deniedStatus !== 'over-cap') throw new Error(`the invalidation record lost the denial end reason: ${inv228.deniedStatus}`);
    if (!inv228.detectorTeeth || inv228.detectorTeeth.length < 2) throw new Error(`the invalidation conditions of the overlap claim were not asserted on a real capacity change: ${JSON.stringify(inv228.detectorTeeth)}`);
  });

  it(rowTitle('V5-04:230', 'driven: measured dispatch comparison — over-cap denial recorded on the real journal (9th dispatch denied, completed unchanged, capacityChanges detector teeth on a synthetic load/ram change)'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-04', '230', rowTitle('V5-04:230', 'driven: measured dispatch comparison — over-cap denial recorded on the real journal (9th dispatch denied, completed unchanged, capacityChanges detector teeth on a synthetic load/ram change)'), L);
    expectGapTie('V5-04', '230', L);
    const d = await dispatchOverlapDrive();
    const inv = d.invalidation;
    if (inv.overCapDenied !== 1) throw new Error(`the over-cap denial was not recorded exactly once: ${inv.overCapDenied}`);
    if (inv.completedUnchanged !== 8) throw new Error(`the denial changed the completed set: ${inv.completedUnchanged}`);
    if (inv.deniedToolUseId !== 'over-cap-9') throw new Error(`the denied dispatch is not the 9th: ${inv.deniedToolUseId}`);
    if (inv.deniedStatus !== 'over-cap') throw new Error(`the denial end reason is not over-cap: ${inv.deniedStatus}`);
    if (!inv.detectorTeeth || inv.detectorTeeth.length < 2) throw new Error(`the capacityChanges detector has no teeth on synthetic capacity changes: ${JSON.stringify(inv.detectorTeeth)}`);
    const h230 = d.handoff;
    if (h230.completed !== 3 || h230.stillOpen !== 1) throw new Error(`the run record did not hand off 3 completed + 1 still open to the next real caller: ${h230.completed}/${h230.stillOpen}`);
    if (!h230.outstanding || h230.outstanding.toolUseId !== 'h-3-outstanding' || h230.outstanding.status !== 'open') throw new Error(`the handoff did not carry the precise outstanding prerequisite: ${JSON.stringify(h230.outstanding)}`);
    if (!Array.isArray(h230.verified) || h230.verified.length !== 3 || !h230.verified.every((v) => v.status === 'completed')) throw new Error(`the handoff did not hand off the verified result: ${JSON.stringify(h230.verified)}`);
    if (h230.idempotentReread !== true) throw new Error('the next real caller could not re-read the handoff record idempotently');
  });

  it(rowTitle('V5-04:232', 'driven: measured dispatch comparison — mid-flight kill + cross-session handoff recorded on the real journal (killed interval keeps its open interval, 3/4 completed with 1 still open across the resumed mission, re-read idempotent)'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-04', '232', rowTitle('V5-04:232', 'driven: measured dispatch comparison — mid-flight kill + cross-session handoff recorded on the real journal (killed interval keeps its open interval, 3/4 completed with 1 still open across the resumed mission, re-read idempotent)'), L);
    expectGapTie('V5-04', '232', L);
    const d = await dispatchOverlapDrive();
    const mf = d.midFlight;
    if (mf.starts !== 9) throw new Error(`the mid-flight leg did not start its 9 dispatches: ${mf.starts}`);
    if (mf.killedStatus !== 'killed') throw new Error(`the killed interval did not keep its status: ${mf.killedStatus}`);
    if (!(mf.overCapDenied >= 1)) throw new Error(`the mid-flight leg lost its over-cap accounting: ${mf.overCapDenied}`);
    if (mf.dispatchedCap !== 8) throw new Error(`the cap was not enforced at 8: ${mf.dispatchedCap}`);
    const h = d.handoff;
    if (h.completed !== 3 || h.stillOpen !== 1) throw new Error(`the cross-session handoff did not carry 3 completed + 1 still open: ${h.completed}/${h.stillOpen}`);
    if (!h.outstanding || h.outstanding.toolUseId !== 'h-3-outstanding' || h.outstanding.status !== 'open') throw new Error(`the outstanding interval is not recorded with its description: ${JSON.stringify(h.outstanding)}`);
    if (!Array.isArray(h.verified) || h.verified.length !== 3 || !h.verified.every((v) => v.status === 'completed')) throw new Error(`the resumed mission did not verify 3 completed units: ${JSON.stringify(h.verified)}`);
    if (h.idempotentReread !== true) throw new Error('the journal re-read is not idempotent');
    const sc232 = d.schema;
    if (sc232.syntheticEvents !== 0) throw new Error(`the measurement did not run purely on the repository's real schema: ${sc232.syntheticEvents} synthetic events`);
    if (sc232.journalOnly !== true) throw new Error('the measurement did not use the repository real journal entry points');
    for (const w of [1, 4, 8]) {
      if (sc232.eventsParsed[String(w)] !== 16) throw new Error(`the workers=${w} leg did not parse its real journal events field by field: ${sc232.eventsParsed[String(w)]}`);
      if (d.shapes[String(w)].schemaChecked !== true) throw new Error(`the workers=${w} measurement did not check the real event schema`);
      if (!(Number.isFinite(d.shapes[String(w)].peakHeldMs) && d.shapes[String(w)].peakHeldMs > 0)) throw new Error(`the workers=${w} measurement lost its real bench output: ${d.shapes[String(w)].peakHeldMs}`);
    }
  });

  it(rowTitle('V5-04:233', 'driven: measured dispatch comparison — every interval parsed from the REAL journal schema (v1 events, seq/id/ts/missionId/kind, no synthetic events), bench output asserted field by field'), { timeout: 240_000 }, async () => {
    expectRowIdentity('V5-04', '233', rowTitle('V5-04:233', 'driven: measured dispatch comparison — every interval parsed from the REAL journal schema (v1 events, seq/id/ts/missionId/kind, no synthetic events), bench output asserted field by field'), L);
    expectGapTie('V5-04', '233', L);
    const d = await dispatchOverlapDrive();
    const sc = d.schema;
    if (sc.syntheticEvents !== 0) throw new Error(`the bench saw synthetic events it did not parse from the journal: ${sc.syntheticEvents}`);
    if (sc.journalOnly !== true) throw new Error('the bench output is not journal-only');
    for (const w of [1, 4, 8]) {
      if (sc.eventsParsed[String(w)] !== 16) throw new Error(`the workers=${w} leg did not parse its 16 journal events: ${sc.eventsParsed[String(w)]}`);
      if (d.shapes[String(w)].schemaChecked !== true) throw new Error(`the workers=${w} journal event schema was not checked field by field`);
      if (!(Number.isFinite(d.shapes[String(w)].peakHeldMs) && d.shapes[String(w)].peakHeldMs > 0)) throw new Error(`the workers=${w} bench did not measure a positive peak-held duration: ${d.shapes[String(w)].peakHeldMs}`);
    }
    const mf233 = d.midFlight;
    if (mf233.starts !== 9) throw new Error(`the mid-flight drive did not start its 9 dispatches: ${mf233.starts}`);
    if (mf233.killedStatus !== 'killed') throw new Error(`the capability change between decision and execution did not keep the killed interval's real status: ${mf233.killedStatus}`);
    if (!(mf233.overCapDenied >= 1)) throw new Error(`the input change between decision and execution lost its over-cap accounting: ${mf233.overCapDenied}`);
    if (mf233.dispatchedCap !== 8) throw new Error(`the changed capability was not re-enforced against the 8 cap: ${mf233.dispatchedCap}`);
  });

  it(rowTitle('V5-14:202', 'driven: measured before/after interaction comparison at equivalent workload — two equivalent feature tasks driven through the real feedback lane, before/after manual + outcome rows read from disk, the pair recorded through the shipped comparator'), { timeout: 180_000 }, async () => {
    expectRowIdentity('V5-14', '202', rowTitle('V5-14:202', 'driven: measured before/after interaction comparison at equivalent workload — two equivalent feature tasks driven through the real feedback lane, before/after manual + outcome rows read from disk, the pair recorded through the shipped comparator'), L);
    expectGapTie('V5-14', '202', L);
    const d = await interactionCountDrive();
    if (d.before.manualRows !== 1 || d.before.outcomeRecords !== 1) throw new Error(`the before side did not record its real interaction: ${JSON.stringify(d.before)}`);
    if (d.after.manualRows !== 2 || d.after.outcomeRecords !== 2) throw new Error(`the after side did not record its real interaction: ${JSON.stringify(d.after)}`);
    if (d.deltas.manualRows !== 1 || d.deltas.outcomeRecords !== 1) throw new Error(`the measured deltas are not the real before/after difference: ${JSON.stringify(d.deltas)}`);
    if (d.row.status !== 'measured') throw new Error(`the interaction comparison row is not measured: ${JSON.stringify(d.row)}`);
    if (!(d.row.baseline.value > 0) || !(d.row.candidate.value > 0)) throw new Error(`the interaction comparison values are not real counts: ${JSON.stringify(d.row)}`);
    if (!/target file only/.test(d.equivalence.changedInput)) throw new Error(`the two tasks are not equivalent at the named workload: ${JSON.stringify(d.equivalence)}`);
  });

  it(rowTitle('V5-14:403', 'driven: measured counter comparison — user turns / provider calls / actual operations counted from the real disk rows and asserted consistent with each other and with the outcome payload (verdict/kind/source, feedback text never enters the payload)'), { timeout: 180_000 }, async () => {
    expectRowIdentity('V5-14', '403', rowTitle('V5-14:403', 'driven: measured counter comparison — user turns / provider calls / actual operations counted from the real disk rows and asserted consistent with each other and with the outcome payload (verdict/kind/source, feedback text never enters the payload)'), L);
    expectGapTie('V5-14', '403', L);
    const d = await interactionCountDrive();
    const c = d.counters;
    for (const k of ['userTurns', 'providerCalls', 'actualOperations']) {
      if (!(c[k] >= 1)) throw new Error(`the ${k} counter was not really measured: ${c[k]}`);
    }
    if (d.countersConsistent !== true) throw new Error(`the counters are not consistent with each other and the disk rows: ${JSON.stringify(c)}`);
    if (c.userTurns !== d.after.manualRows || c.providerCalls !== d.after.outcomeRecords) throw new Error('the counters do not match the measured disk rows');
    if (d.outcomePayload.verdict !== 'rejected' || d.outcomePayload.kind !== 'user-correction' || d.outcomePayload.source !== 'ukit-feedback') throw new Error(`the recorded outcome payload shape changed: ${JSON.stringify(d.outcomePayload)}`);
    if (d.textLeaked) throw new Error('the feedback text entered the observed payload');
    if (!d.manualTargets.named) throw new Error('the manual rows do not name their target files');
  });
});
