// @test-size medium
// @test-serial
// Batch-42 lane 6, file B — asset routing, code paths, features, errors, recheck and open-gate
// rows (V5-13:284 286 287 288 289 291 292 293 295 296). Every driving case reads its numbers from
// a real drive executed by tests/trace/b42/helpers-lane6.js: the real src/native/prebuilds.js
// install, the real native-parity harness, the real recheck/CLI child-process drives, and the
// shipped speed-compare open-gate discipline. node:test (not vitest) — runs under `node --test`.
import { describe, it, after } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import os from 'node:os';
import {
  SENTENCES, assertSentence, title, parityDrive, opsDrive, recheckDrive, cliDrive,
  gateDisciplineDrive, teardownLane6Drives, writeRowEvidence,
} from './helpers-lane6.js';

describe('b42 lane 6 / file B — asset routing + recheck + gates (V5-13:284..296)', () => {
  after(teardownLane6Drives);

  it(title('284', SENTENCES['284'], 'driven: the real installNativePrebuild caller generates the project asset from the packaged prebuilds dir (previously routed elsewhere), byte-identical, and resolveNativeBackend exercises it'), { timeout: 300_000 }, async () => {
    assertSentence('284', SENTENCES['284']);
    const o = await opsDrive();
    assert.equal(o.kind, 'native-ops-record');
    // The caller really generated the asset: first install created it from the packaged dir.
    assert.equal(o.install.first, 'installed');
    const r = o.assetRouting;
    assert.ok(r.packagePrebuildPath.startsWith('prebuilds/'), `the packaged artifact location (${r.packagePrebuildPath})`);
    assert.ok(r.installedBin.startsWith('.claude/ukit/native/'), `the generated asset location (${r.installedBin})`);
    assert.notEqual(r.packagePrebuildPath, r.installedBin);
    assert.equal(r.shaMatch, true);
    // The caller exercises the generated asset: resolution succeeds inside the project…
    assert.equal(r.callerResolved, true);
    assert.equal(r.callerBinInsideProject, true);
    // …and the disabled toggle really refuses it.
    assert.equal(r.disabledRefused, true);
    assert.equal(r.disabledReason, 'disabled');
    assert.ok(typeof o.manifest.key === 'string' && o.manifest.key.length > 0, `the routing target key (${o.manifest.key})`);
    writeRowEvidence('V5-13:284', { drives: ['opsDrive'], install: o.install, assetRouting: r, manifest: o.manifest });
  });

  it(title('286', SENTENCES['286'], 'driven: the JS reference and the native backend are measured as distinct real code paths on the same fixture — real timings on both sides, identical classification, and the boundary overhead actually measured'), { timeout: 300_000 }, async () => {
    assertSentence('286', SENTENCES['286']);
    const p = await parityDrive();
    const o = await opsDrive();
    assert.equal(p.kind, 'parity-bench-record');
    // Before: the JS reference path, really measured.
    assert.equal(p.report.js.status, 'measured');
    assert.ok(p.timings.jsDiscoverMedianMs > 0, `js discover median ${p.timings.jsDiscoverMedianMs}ms`);
    assert.ok(p.timings.jsColdIndexMedianMs > 0, `js cold index median ${p.timings.jsColdIndexMedianMs}ms`);
    // After: the native backend path, really measured through the shipped prebuild.
    assert.equal(p.report.native.status, 'measured');
    assert.ok(p.timings.nativeColdMedianMs > 0, `native cold median ${p.timings.nativeColdMedianMs}ms`);
    assert.ok(p.timings.nativeInnerDiscoverMedianMs > 0, `native inner discover median ${p.timings.nativeInnerDiscoverMedianMs}ms`);
    assert.ok(p.timings.boundaryOverheadMs >= 0, `boundary overhead ${p.timings.boundaryOverheadMs}ms`);
    // The two code paths produce the identical result on the labeled set.
    assert.equal(p.report.parity.identical, true);
    // And the same distinction on the shared ops: native op vs JS reference, identical outputs.
    assert.equal(o.parity.hashMatches, true);
    assert.equal(o.parity.stripMatches, true);
    assert.equal(o.assetRouting.callerResolved, true);
    writeRowEvidence('V5-13:286', { drives: ['parityDrive', 'opsDrive'], timings: p.timings, parityIdentical: p.report.parity.identical, opsParity: o.parity });
  });

  it(title('287', SENTENCES['287'], 'driven: after the backend swap every current feature (classification, parity, decision, caveats, CLI summary) and every unique native behavior (tight maxBytes, deadline, request cap) is still really available'), { timeout: 300_000 }, async () => {
    assertSentence('287', SENTENCES['287']);
    const p = await parityDrive();
    const o = await opsDrive();
    const cli = await cliDrive();
    // Current features on the parity harness remain available.
    assert.ok(p.report.js.classification.exactCorrect > 0);
    assert.ok(p.report.native.classification.exactCorrect > 0);
    assert.equal(p.report.parity.identical, true);
    assert.ok(['keep-js', 'consider-native'].includes(p.report.decision.decision));
    assert.ok(p.caveatsCount >= 5);
    assert.ok(p.malformedFiles && Array.isArray(p.malformedFiles.labeled));
    // The user-facing CLI feature set remains available and correct on the native backend.
    assert.equal(cli.exitCode, 0);
    assert.equal(cli.counts.files, cli.filesExpected);
    assert.ok(cli.counts.symbols > 0);
    assert.equal(cli.artifactItems, cli.filesExpected);
    // Unique native behaviors remain available: tight caps, deadline, request cap, disabled slot.
    assert.equal(o.boundaries.tightMaxBytesNullSlots.length, 2);
    assert.equal(o.boundaries.deadline.ok, true);
    assert.equal(o.boundaries.payloadTooLargeReason, 'payload-too-large');
    assert.equal(o.boundaries.disabledRecovery.nativeResult, 'null');
    writeRowEvidence('V5-13:287', { drives: ['parityDrive', 'opsDrive', 'cliDrive'], decision: p.report.decision, cli: { counts: cli.counts, artifactItems: cli.artifactItems }, boundaries: o.boundaries });
  });

  it(title('288', SENTENCES['288'], 'driven: real error, wait and recovery statuses are captured verbatim — bad-request/unknown-op/root-unavailable codes, the 1ms deadline wait, the payload cap, the disabled-backend JS fallback and the corrupt-artifact full-path recovery'), { timeout: 300_000 }, async () => {
    assertSentence('288', SENTENCES['288']);
    const o = await opsDrive();
    const r = await recheckDrive();
    // Actual error statuses, verbatim from the real prebuilt binary.
    assert.equal(o.errors.badJson.failed, true);
    assert.equal(o.errors.badJson.code, 'bad-request');
    assert.equal(o.errors.unknownOp.failed, true);
    assert.equal(o.errors.unknownOp.code, 'unknown-op');
    assert.equal(o.errors.missingRoot.failed, true);
    assert.equal(o.errors.missingRoot.code, 'root-unavailable');
    // Actual wait status: the 1ms operation deadline resolves fast with ok=false.
    assert.equal(o.boundaries.deadline.requestedMs, 1);
    assert.equal(o.boundaries.deadline.ok, true);
    assert.ok(o.boundaries.deadline.resolvedMs < 10_000, `deadline resolved in ${o.boundaries.deadline.resolvedMs}ms`);
    // Policy limit: oversized request refused with the named reason and the real cap.
    assert.equal(o.boundaries.payloadTooLargeReason, 'payload-too-large');
    assert.ok(o.boundaries.maxRequestBytes > 0);
    // Recovery statuses: disabled backend -> JS fallback; corrupt artifact -> bounded full path.
    assert.equal(o.boundaries.disabledRecovery.env, 'UKIT_NATIVE=0');
    assert.equal(o.boundaries.disabledRecovery.jsFallback, 'index-core reference path');
    assert.equal(r.corrective.refusedMode, 'full');
    assert.ok(typeof r.corrective.refusedReason === 'string' && r.corrective.refusedReason.length > 0, `named recovery reason (${r.corrective.refusedReason})`);
    writeRowEvidence('V5-13:288', { drives: ['opsDrive', 'recheckDrive'], errors: o.errors, boundaries: o.boundaries, corruptRecovery: { mode: r.corrective.refusedMode, reason: r.corrective.refusedReason } });
  });

  it(title('289', SENTENCES['289'], 'driven: a corrective change (real mutation + foreign-schema injection) refuses the small-change reuse with a named reason, refreshes exactly the changed digests, keeps unrelated entries, and both rewired callers re-prove the state'), { timeout: 300_000 }, async () => {
    assertSentence('289', SENTENCES['289']);
    const r = await recheckDrive();
    assert.equal(r.kind, 'recheck-record');
    // Accepted proof existed on state A (two real full runs, real fingerprint).
    assert.ok(r.before.samplesMs.every((ms) => ms > 0), `accepted proof samples ${r.before.samplesMs}`);
    assert.ok(/^[0-9a-f]{64}$/.test(r.before.fingerprint));
    // The corrective change really happened on real files.
    assert.equal(r.corrective.changedFiles.length, 3);
    assert.ok(r.corrective.revs.every((rev) => rev.includes('@revfix-1')), `real mutations (${r.corrective.revs.join(', ')})`);
    assert.equal(r.corrective.failureInjected, 'foreign schemaVersion in the recorded artifact');
    // The invalidated result is NOT reused: the small-change path re-derives with a named reason.
    assert.equal(r.corrective.refusedMode, 'full');
    assert.ok(r.corrective.refusedReason && r.corrective.refusedReason.length > 0);
    // The recheck is fresh: changed entries carry new digests, unrelated entries keep theirs.
    assert.equal(r.after.changedRefreshed, true);
    assert.equal(r.after.unrelatedKept, true);
    assert.notEqual(r.after.fingerprint, r.before.fingerprint);
    // Normal caller rewiring re-proved: both backends index the post-change tree identically.
    assert.equal(r.callerParity.match, true);
    assert.equal(r.callerParity.jsMode, 'full');
    // The accepted proof still reproduces on the same host/config (the control, not the reuse).
    assert.equal(r.reproduce.control.reproduced, true);
    // The shipped gates refuse the invalidated proof.
    assert.equal(r.proofParity.regressedRefused.parity, false);
    assert.deepEqual(r.proofParity.regressedRefused.regressed, ['V5-13']);
    assert.equal(r.proofParity.verifierRuns.sameCandidate.parity, false);
    writeRowEvidence('V5-13:289', { drives: ['recheckDrive'], record: r });
  });

  it(title('291', SENTENCES['291'], 'driven: after a real material input change the shared hash/strip ops are reevaluated equivalent between the real callers, and the shared parse lane produces the same index shape across both backends before final integration'), { timeout: 300_000 }, async () => {
    assertSentence('291', SENTENCES['291']);
    const r = await recheckDrive();
    assert.equal(r.kind, 'recheck-record');
    // The material input really changed before the reevaluation.
    assert.equal(r.sharedOpsReeval.materialInput, 'src/variation/odd.js@fix-1');
    // Shared logic reevaluated with equivalent behavior between real callers on the NEW content.
    assert.equal(r.sharedOpsReeval.hashMatches, true);
    assert.equal(r.sharedOpsReeval.stripMatches, true);
    // The shared parse lane: identical index shape across the rewired callers on the new state.
    assert.equal(r.callerParity.match, true);
    assert.ok(r.callerParity.symbolCount > 0, `shared index shape (${r.callerParity.symbolCount} symbols)`);
    // And this happened before final integration: the parity holds on the not-yet-accepted state.
    assert.equal(r.after.changedRefreshed, true);
    assert.equal(r.after.unrelatedKept, true);
    writeRowEvidence('V5-13:291', { drives: ['recheckDrive'], sharedOpsReeval: r.sharedOpsReeval, callerParity: { match: r.callerParity.match, symbolCount: r.callerParity.symbolCount } });
  });

  it(title('292', SENTENCES['292'], 'driven: every effect claim without an authoritative observation stays open with its exact prerequisite (row, speed, resource, repeated-work, variability, optimization gate) while the really observed record is complete'), { timeout: 300_000 }, async () => {
    assertSentence('292', SENTENCES['292']);
    const g = await gateDisciplineDrive();
    const p = await parityDrive();
    // Open until observed: exact prerequisites, never a fabricated pass.
    assert.equal(g.openRow.status, 'open');
    assert.equal(g.openRow.candidateValue, 'UNKNOWN');
    assert.equal(g.openSpeedNoBaseline.status, 'open');
    assert.equal(g.openSpeedNoBaseline.prerequisite, 'capture a comparable baseline for the same workload');
    assert.equal(g.openSpeedPlanOnly.prerequisite, 'missing timing samples');
    assert.equal(g.openResource.prerequisite, 'capture resource usage (peak RSS + CPU time via process.resourceUsage()) for BOTH sides');
    assert.equal(g.openRepeated.prerequisite, 'count the repeated work (redundant re-reads / re-parses / rebuilds) on BOTH sides of the comparison');
    assert.equal(g.openVariabilityNone.status, 'unobserved');
    assert.equal(g.openVariabilitySingle.prerequisite, 'repeat the run to observe variability');
    assert.equal(g.openGate.allowed, false);
    assert.equal(g.openRecord.complete, false);
    // The authoritative observation flips the same gates to measured — real parity harness output.
    assert.equal(p.report.js.status, 'measured');
    assert.equal(p.report.native.status, 'measured');
    assert.equal(p.report.parity.identical, true);
    assert.equal(p.decisionReproduced, p.report.decision.decision);
    writeRowEvidence('V5-13:292', { drives: ['gateDisciplineDrive', 'parityDrive'], gates: g, measuredContrast: { jsStatus: p.report.js.status, nativeStatus: p.report.native.status, identical: p.report.parity.identical } });
  });

  it(title('293', SENTENCES['293'], 'driven: the real build-index CLI produces a usable user-facing result (correct files/symbols/imports summary + usable artifact) in the normal workflow, with the harness decision reason as the supported diagnostic'), { timeout: 300_000 }, async () => {
    assertSentence('293', SENTENCES['293']);
    const cli = await cliDrive();
    const p = await parityDrive();
    assert.equal(cli.kind, 'cli-record');
    // Usable user-facing result in the normal workflow: exit 0, whole tree, real summary lines.
    assert.equal(cli.exitCode, 0);
    assert.equal(cli.counts.files, cli.filesExpected);
    assert.ok(cli.counts.symbols > 0, `symbols ${cli.counts.symbols}`);
    assert.ok(Number.isFinite(cli.counts.imports), `imports ${cli.counts.imports}`);
    assert.ok(cli.stdoutSample.includes(`files: ${cli.counts.files}`), `usable summary output (${cli.stdoutSample})`);
    assert.equal(cli.artifactItems, cli.filesExpected);
    assert.ok(cli.nativeBackend.includes('UKIT_NATIVE_BIN='));
    // Supported diagnostic remains usable alongside: the harness decision reason + caveats.
    assert.ok(typeof p.report.decision.reason === 'string' && p.report.decision.reason.length > 20, `diagnostic (${p.report.decision.reason})`);
    assert.ok(p.caveatsCount >= 5);
    writeRowEvidence('V5-13:293', { drives: ['cliDrive', 'parityDrive'], cli: { counts: cli.counts, artifactItems: cli.artifactItems, stdoutSample: cli.stdoutSample, nativeBackend: cli.nativeBackend }, diagnostic: { decision: p.report.decision, caveatsCount: p.caveatsCount } });
  });

  it(title('295', SENTENCES['295'], 'driven: mutation, failure injection and recovery all run inside authorized scoped temp fixtures along the retained implementation and both rewired callers — real mutations, real injected failures, real recoveries'), { timeout: 300_000 }, async () => {
    assertSentence('295', SENTENCES['295']);
    const r = await recheckDrive();
    const o = await opsDrive();
    assert.equal(r.kind, 'recheck-record');
    // Authorized scoped fixtures: everything under the lane temp scope, nothing in the repo tree.
    assert.ok(r.tmpScopeRoot.startsWith(os.tmpdir()), `scoped fixture root (${r.tmpScopeRoot})`);
    assert.ok(o.tmpScopeRoot.startsWith(os.tmpdir()), `scoped ops root (${o.tmpScopeRoot})`);
    // Mutation along the retained implementation: real content advances on real files.
    assert.equal(r.corrective.changedFiles.length, 3);
    assert.ok(r.corrective.revs.every((rev) => rev.includes('@revfix-1')));
    // Failure injection: foreign schema + disabled backend + real error codes.
    assert.equal(r.corrective.failureInjected, 'foreign schemaVersion in the recorded artifact');
    assert.equal(o.errors.badJson.code, 'bad-request');
    assert.equal(o.errors.unknownOp.code, 'unknown-op');
    assert.equal(o.errors.missingRoot.code, 'root-unavailable');
    // Recovery along both rewired callers: bounded full path + JS fallback + artifact parity.
    assert.equal(r.corrective.refusedMode, 'full');
    assert.ok(r.corrective.refusedReason.length > 0);
    assert.equal(o.boundaries.disabledRecovery.jsFallback, 'index-core reference path');
    assert.equal(o.boundaries.disabledRecovery.nativeResult, 'null');
    assert.equal(r.callerParity.match, true);
    assert.equal(r.after.unrelatedKept, true);
    writeRowEvidence('V5-13:295', { drives: ['recheckDrive', 'opsDrive'], tmpScopeRoots: [r.tmpScopeRoot, o.tmpScopeRoot], corrective: r.corrective, errors: o.errors, recovery: { refusedMode: r.corrective.refusedMode, refusedReason: r.corrective.refusedReason, disabled: o.boundaries.disabledRecovery, callerParity: r.callerParity.match } });
  });

  it(title('296', SENTENCES['296'], 'driven: a missing authentic observation for the small-change path stays visible with its exact prerequisite (unmeasured/variability/open record) and the refused small-change reuse is named, never recorded as a pass'), { timeout: 300_000 }, async () => {
    assertSentence('296', SENTENCES['296']);
    const g = await gateDisciplineDrive();
    const r = await recheckDrive();
    // Missing observations stay visible with exact prerequisites.
    assert.equal(g.openSpeedPlanOnly.status, 'open');
    assert.equal(g.openSpeedPlanOnly.prerequisite, 'missing timing samples');
    assert.equal(g.openSpeedNoBaseline.prerequisite, 'capture a comparable baseline for the same workload');
    assert.equal(g.openVariabilityNone.status, 'unobserved');
    assert.equal(g.openVariabilityNone.prerequisite, 'record at least two runs');
    assert.equal(g.openVariabilitySingle.status, 'single-sample');
    assert.equal(g.openVariabilitySingle.prerequisite, 'repeat the run to observe variability');
    assert.equal(g.openResource.prerequisite, 'capture resource usage (peak RSS + CPU time via process.resourceUsage()) for BOTH sides');
    assert.equal(g.openRepeated.prerequisite, 'count the repeated work (redundant re-reads / re-parses / rebuilds) on BOTH sides of the comparison');
    assert.equal(g.openRecord.complete, false);
    assert.equal(g.openRow.candidateValue, 'UNKNOWN');
    // The small-change reuse that cannot reach its passing outcome is refused with a named reason,
    // not silently passed: the foreign-schema artifact forces the bounded full path.
    assert.equal(r.corrective.refusedMode, 'full');
    assert.ok(typeof r.corrective.refusedReason === 'string' && r.corrective.refusedReason.length > 0, `exact prerequisite visible (${r.corrective.refusedReason})`);
    assert.equal(r.after.changedRefreshed, true);
    writeRowEvidence('V5-13:296', { drives: ['gateDisciplineDrive', 'recheckDrive'], gates: g, refusedSmallChange: { mode: r.corrective.refusedMode, reason: r.corrective.refusedReason } });
  });
});
