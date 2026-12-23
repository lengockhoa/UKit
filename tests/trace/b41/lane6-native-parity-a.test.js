// @test-serial: it compares measured times
// @test-size medium
// Batch-41 lane 6, file A — native parser / index primitive / integration-boundary rows (V5-18:375
// 376 377 378 379 380). Every driving case reads its numbers from a real drive executed by
// tests/trace/b41/helpers-lane6.js: the parity harness (scripts/bench/native-parity.mjs), the
// Rust trace harness (scripts/bench/native-rust-trace.mjs, --skip-bench), the native ops probe
// over real prebuilt artifacts, and the whole-workflow parity drive. node:test (not vitest) —
// these files run under `node --test`.
import { describe, it, after } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import {
  SENTENCES, assertSentence, title, nativeOpsDrive, parityBenchDrive, rustTraceDrive,
  wholeWorkflowDrive, teardownLane6Drives,
} from './helpers-lane6.js';

describe('b41 lane 6 / file A — native parser + index primitives + integration boundary (V5-18:375 376 377 378 379 380)', () => {
  after(teardownLane6Drives);

  it(title('375', SENTENCES['375'], 'driven: real nativeOps drive retains command + evidence owner + exact measured status per boundary and the parity harness command'), { timeout: 300_000 }, async () => {
    assertSentence('375', SENTENCES['375']);
    const d = await nativeOpsDrive();
    const p = await parityBenchDrive();
    assert.equal(d.kind, 'native-ops-record');
    // Retained, per boundary: command, evidence owner, exact resulting status.
    for (const k of ['nativeParser', 'indexPrimitive', 'integrationBoundary']) {
      const r = d.retained[k];
      assert.ok(r, `retained.${k} present on the record`);
      assert.ok(typeof r.command === 'string' && r.command.length > 20, `retained.${k}.command is a real command line (${k})`);
      assert.equal(r.evidenceOwner, 'tests/trace/b41/helpers-lane6.js', `retained.${k}.evidenceOwner`);
    }
    // Exact resulting status for the parser (strip) and the primitive (hash): measured from real
    // per-side child processes, never assumed.
    assert.equal(d.retained.nativeParser.resultingStatus.op, 'strip');
    assert.equal(d.retained.nativeParser.resultingStatus.status, 'measured');
    assert.equal(d.retained.nativeParser.resultingStatus.rowStatus, 'measured');
    assert.equal(d.retained.nativeParser.resultingStatus.sides.native, 'measured');
    assert.equal(d.retained.nativeParser.resultingStatus.sides.js, 'measured');
    assert.ok(d.retained.nativeParser.resultingStatus.medianMs.native > 0);
    assert.ok(d.retained.nativeParser.resultingStatus.medianMs.js > 0);
    assert.equal(d.retained.indexPrimitive.resultingStatus.op, 'hash');
    assert.equal(d.retained.indexPrimitive.resultingStatus.status, 'measured');
    assert.equal(d.retained.indexPrimitive.resultingStatus.rowStatus, 'measured');
    assert.ok(d.retained.indexPrimitive.resultingStatus.medianMs.native > 0);
    assert.ok(d.retained.indexPrimitive.resultingStatus.medianMs.js > 0);
    // Integration boundary: the existing task record retains the real harness command that ran
    // (the retained entry keeps the templated command; the receipt carries the actual tmp path).
    assert.ok(typeof p.command === 'string' && p.command.includes('native-parity.mjs'));
    assert.ok(d.retained.integrationBoundary.command.startsWith('node scripts/bench/native-parity.mjs'));
    assert.ok(p.command.includes('--runs 2') && p.command.includes('--out'));
    assert.ok(p.command.startsWith(d.retained.integrationBoundary.command.split(' --out ')[0]));
    assert.ok(typeof p.outReceipt === 'string' && p.outReceipt.length > 0);
  });

  it(title('376', SENTENCES['376'], 'driven: real rust-trace run reconciles wrote/bytes/recordedAt receipt + --skip-bench --runs 3 scope against the measured result'), { timeout: 300_000 }, async () => {
    assertSentence('376', SENTENCES['376']);
    const d = await rustTraceDrive();
    assert.equal(d.kind, 'rust-trace-record');
    // Receipt reconciles with the actual result: the harness really wrote the evidence file.
    assert.equal(d.receipt.wrote, true);
    assert.ok(d.receipt.bytes > 0, `receipt bytes ${d.receipt.bytes}`);
    assert.ok(!Number.isNaN(Date.parse(d.receipt.recordedAt)));
    assert.ok(typeof d.receipt.cargo === 'string' && d.receipt.cargo.length > 0);
    assert.ok(typeof d.receipt.ukitVersion === 'string' && d.receipt.ukitVersion.length > 0);
    // Requested scope matches the actual result: --skip-bench (no bench roots) + --runs 3.
    assert.equal(d.scope.skipBench, true);
    assert.equal(d.scope.runs, 3);
    assert.ok(d.command.includes('--skip-bench') && d.command.includes('--runs 3'));
    // The result is real: three cargo fixtures built AND tested, indexed on both backends.
    for (const k of ['standalone', 'workspace', 'mixed']) {
      assert.equal(d.fixtures[k].cargo.cargoBuildExit, 0, `fixtures.${k}.cargoBuildExit`);
      assert.equal(d.fixtures[k].cargo.cargoTestExit, 0, `fixtures.${k}.cargoTestExit`);
      assert.ok(d.fixtures[k].cargo.cargoTestsPassed > 0, `fixtures.${k}.cargoTestsPassed`);
      assert.equal(d.fixtures[k].indexBuild.exitJs, 0);
      assert.equal(d.fixtures[k].indexBuild.exitNative, 0);
    }
  });

  it(title('377', SENTENCES['377'], 'driven: real whole-workflow drive captures parity fingerprints + bounded peak RSS + a direct operationRef reference to the observed run'), { timeout: 300_000 }, async () => {
    assertSentence('377', SENTENCES['377']);
    const d = await wholeWorkflowDrive();
    assert.equal(d.kind, 'whole-workflow-record');
    // Parity: the JS reference and the native backend produce identical artifacts.
    assert.equal(d.parity.fingerprintsMatch, true);
    assert.equal(d.parity.native, d.parity.js);
    // Bounded memory, measured from the children own resourceUsage.
    assert.ok(d.rss.js > 0 && d.rss.native > 0, `rss js=${d.rss.js} native=${d.rss.native}`);
    assert.ok(d.rss.native <= d.rss.js * 1.5, `native peak RSS ${(d.rss.native / 1048576).toFixed(0)}MB stays within 1.5x js ${(d.rss.js / 1048576).toFixed(0)}MB`);
    // Direct reference to the actual observed operation on the record.
    assert.equal(d.observedOperation.operationRef, 'op:parity-production-native');
    assert.equal(d.observedOperation.directReferenceOnRecord, true);
    assert.ok(d.observedOperation.warmupRecordedMs > 0);
    assert.ok(Array.isArray(d.observedOperation.steadyStateSamplesMs) && d.observedOperation.steadyStateSamplesMs.length >= 2);
    assert.ok(d.observedOperation.steadyStateSamplesMs.every((ms) => ms > 0));
    assert.equal(d.observedOperation.fingerprintOfArtifacts, d.parity.native);
    assert.ok(d.medians.native > 0 && d.medians.js > 0);
  });

  it(title('378', SENTENCES['378'], 'driven: real rust-trace decision selects the hot case from measured profiles (existing native op) with scoped result and named residual'), { timeout: 300_000 }, async () => {
    assertSentence('378', SENTENCES['378']);
    const d = await rustTraceDrive();
    assert.equal(d.kind, 'rust-trace-record');
    // Real case selection: the hot spot comes from the measured JS profile and is an existing
    // native op (discover/hash/grep/strip) — not a fabricated case.
    assert.equal(d.decision.hotSpot.isExistingNativeOp, true);
    assert.ok(['discover', 'hash', 'grep', 'strip'].includes(d.decision.hotSpot.nativeOp), `hotOp ${d.decision.hotSpot.nativeOp}`);
    assert.ok(d.decision.hotSpot.inclusiveMs > 0);
    assert.ok(d.decision.hotSpot.shareOfSampled > 0 && d.decision.hotSpot.shareOfSampled <= 1);
    // Result scope: the residual hot spot is named with a real frame and category, and the
    // choice is derived only from the measurements.
    assert.equal(d.decision.residual.category, 'js-cpu');
    assert.ok(d.decision.residual.selfMs > 0);
    assert.ok(d.decision.residual.frame.length > 0);
    assert.equal(d.decision.derivedOnlyFromMeasurements, true);
    assert.equal(d.decision.newNativeReplacement, 'none');
    assert.ok(typeof d.decision.rationale === 'string' && d.decision.rationale.length > 40);
    assert.equal(d.scope.skipBench, true);
    assert.ok(d.coldBuildWallMs.jsMedianMs > 0 && d.coldBuildWallMs.nativeMedianMs > 0 && d.coldBuildWallMs.speedup > 0);
    assert.ok(d.platform && typeof d.platform.prebuildKey === 'string' && d.platform.prebuildKey.length > 0);
  });

  it(title('379', SENTENCES['379'], 'driven: real hash/strip parity on the CRLF-unicode variation file + parity-harness identical verdict match the JS baseline on both boundaries'), { timeout: 300_000 }, async () => {
    assertSentence('379', SENTENCES['379']);
    const d = await nativeOpsDrive();
    const p = await parityBenchDrive();
    assert.equal(d.kind, 'native-ops-record');
    // Behavior matched to its baseline: native parser (strip) and index primitive (hash) outputs
    // are byte-identical to the JS reference, including the CRLF/unicode/comment-like variation.
    assert.equal(d.parity.hashMatches, true);
    assert.equal(d.parity.stripMatches, true);
    // The measured comparison rows are real timings from both sides (never 0/UNKNOWN).
    assert.equal(d.measured.hash.row.status, 'measured');
    assert.equal(d.measured.strip.row.status, 'measured');
    assert.ok(d.measured.hash.medianMs.native > 0 && d.measured.hash.medianMs.js > 0);
    assert.ok(d.measured.strip.medianMs.native > 0 && d.measured.strip.medianMs.js > 0);
    // Integration boundary matched to its baseline: the parity harness measured the native
    // backend identical to the JS reference on the labeled set.
    assert.equal(p.report.parity.identical, true);
    assert.ok(p.timings.jsColdIndexMedianMs > 0 && p.timings.nativeColdMedianMs > 0);
    assert.ok(p.timings.boundaryOverheadMs >= 0);
  });

  it(title('380', SENTENCES['380'], 'driven: real error-path probe captures verbatim bad-request/unknown-op/root-unavailable/payload-cap/deadline statuses and named recovery modes'), { timeout: 300_000 }, async () => {
    assertSentence('380', SENTENCES['380']);
    const d = await nativeOpsDrive();
    assert.equal(d.kind, 'native-ops-record');
    // Actual error statuses captured verbatim from the real prebuilt binary.
    assert.equal(d.errors.badJson.failed, true);
    assert.equal(d.errors.badJson.code, 'bad-request');
    assert.equal(d.errors.unknownOp.failed, true);
    assert.equal(d.errors.unknownOp.code, 'unknown-op');
    assert.equal(d.errors.missingRoot.failed, true);
    assert.equal(d.errors.missingRoot.code, 'root-unavailable');
    // Actual wait status: the 1ms operation deadline resolves fast with ok=false.
    assert.equal(d.errors.deadlineWait.requestedMs, 1);
    assert.equal(d.errors.deadlineWait.ok, false);
    assert.ok(d.errors.deadlineWait.resolvedMs < 10_000, `deadline resolved in ${d.errors.deadlineWait.resolvedMs}ms`);
    // Policy limit: oversized request refused with the named reason and the real cap.
    assert.equal(d.errors.payloadTooLarge.reason, 'payload-too-large');
    assert.equal(d.errors.payloadTooLarge.capBytes, 64 * 1024 * 1024);
    // Recovery statuses: disabled backend falls back to the JS reference; corrupt artifact
    // forces the bounded full path with a named rejection.
    assert.equal(d.errors.disabledRecovery.env, 'UKIT_NATIVE=0');
    assert.equal(d.errors.disabledRecovery.nativeResult, 'null');
    assert.equal(d.errors.disabledRecovery.jsFallback, 'index-core reference path');
    assert.equal(d.errors.corruptArtifactRecovery.mode, 'full');
    assert.ok(typeof d.errors.corruptArtifactRecovery.reason === 'string' && d.errors.corruptArtifactRecovery.reason.length > 0);
    // The Rust inspector choice records its actual outcome honestly (no invented replacement).
    const r = await rustTraceDrive();
    assert.equal(r.decision.newNativeReplacement, 'none');
    assert.ok(Array.isArray(r.findings) && r.findingsCount >= 0);
  });
});
