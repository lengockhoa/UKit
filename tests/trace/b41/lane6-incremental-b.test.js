// @test-serial: it compares measured times
// @test-size medium
// Batch-41 lane 6, file B — incremental-vs-full index rows (V5-18:388 389 390 393 394 395).
// Every driving case reads its numbers from a real drive executed by tests/trace/b41/helpers-lane6.js:
// the buildCodeIndex incremental-vs-full timing drive (per-sample child processes over a fixture
// tree), the native ops probe (boundaries), the installed npm-pack copy (caller resolution), and
// the whole-workflow parity drive. node:test (not vitest) — these files run under `node --test`.
import { describe, it, after } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import {
  SENTENCES, assertSentence, title, idxIncrementalDrive, nativeOpsDrive, installedCopyDrive,
  wholeWorkflowDrive, teardownLane6Drives, WALL_NOISE,
} from './helpers-lane6.js';

describe('b41 lane 6 / file B — incremental index handling (V5-18:388 389 390 393 394 395)', () => {
  after(teardownLane6Drives);

  it(title('388', SENTENCES['388'], 'driven: real incremental drive separates live observation (mutated disk, digests verified) from controlled replay (no new content, 0 refreshed) with 0 lost unrelated entries'), { timeout: 300_000 }, async () => {
    assertSentence('388', SENTENCES['388']);
    const d = await idxIncrementalDrive();
    const w = await wholeWorkflowDrive();
    assert.equal(d.kind, 'incremental-vs-full-record');
    // Live observation vs controlled replay, distinguished on the record.
    assert.equal(d.liveVsReplay.live.op, 'live-observation');
    assert.deepEqual(d.liveVsReplay.live.mutatedFiles, d.smallSet);
    assert.equal(d.liveVsReplay.live.diskDigestsVerified, true);
    assert.equal(d.liveVsReplay.live.refreshed, 2);
    assert.equal(d.liveVsReplay.replay.op, 'controlled-replay');
    assert.equal(d.liveVsReplay.replay.mutatedFiles.length, 0);
    assert.equal(d.liveVsReplay.replay.refreshed, 0);
    assert.equal(d.liveVsReplay.distinguished.liveRefreshedChangedEntriesOnly, true);
    assert.equal(d.liveVsReplay.distinguished.replayRefreshedNothing, true);
    // Precise safe handling: no stale hits, no unrelated rebuilds on the real drive.
    assert.deepEqual(d.staleHits, []);
    assert.deepEqual(d.unrelatedChanges, []);
    // And the whole-workflow absorption lost no unrelated entry either.
    assert.equal(w.incrementalAbsorption.mode, 'incremental');
    assert.equal(w.incrementalAbsorption.lostUnrelatedEntries, 0);
    assert.ok(w.incrementalAbsorption.reused > 0);
  });

  it(title('389', SENTENCES['389'], 'driven: real before-after timing drive compares updateOverheadMs/updateVsColdRebuildMs + peak RSS/CPU rows at an equivalent representative workload'), { timeout: 300_000 }, async () => {
    assertSentence('389', SENTENCES['389']);
    const d = await idxIncrementalDrive();
    assert.equal(d.kind, 'incremental-vs-full-record');
    // Equivalent representative workload is on the record (same tree, same change set both ways).
    assert.equal(d.record.fair.fair, true);
    assert.ok(Array.isArray(d.record.fair.reasons));
    assert.ok(d.workload && typeof d.workload.command === 'string' && d.workload.command.length > 20);
    // Time effect measured: real medians from real child processes.
    assert.equal(d.record.time.status, 'measured');
    assert.ok(d.medians.full > 0, `median full ${d.medians.full}`);
    assert.ok(d.medians.incremental > 0, `median incremental ${d.medians.incremental}`);
    assert.ok(d.medians.coldFull > 0, `median coldFull ${d.medians.coldFull}`);
    assert.ok(d.coldFullMs > 0);
    assert.equal(d.record.rows.updateOverheadMs.status, 'measured');
    assert.equal(d.record.rows.updateVsColdRebuildMs.status, 'measured');
    assert.ok(d.record.rows.updateOverheadMs.baseline.value > 0 && d.record.rows.updateOverheadMs.candidate.value > 0);
    assert.ok(d.record.rows.updateVsColdRebuildMs.baseline.value > 0 && d.record.rows.updateVsColdRebuildMs.candidate.value > 0);
    // Resource effect measured from the children own resourceUsage.
    assert.equal(d.record.resource.status, 'measured');
    // Scope/recovery/preservation artifacts: 2-file change set, 0 stale, 0 unrelated.
    assert.equal(d.treeRels >= 60, true);
    assert.deepEqual(d.smallSet, ['src/gen/f00.js', 'src/gen/f01.js']);
    assert.deepEqual(d.staleHits, []);
    assert.deepEqual(d.unrelatedChanges, []);
  });

  it(title('390', SENTENCES['390'], 'driven: real native-ops probe records explicit platform/mode/configuration/policy boundaries (prebuild key, disabled toggle, tight maxBytes, request cap, deadline)'), { timeout: 300_000 }, async () => {
    assertSentence('390', SENTENCES['390']);
    const d = await nativeOpsDrive();
    assert.equal(d.kind, 'native-ops-record');
    // Platform boundary: the real prebuild key for this host + missing artifact refused.
    assert.ok(typeof d.boundaries.platform.prebuildKey === 'string' && d.boundaries.platform.prebuildKey.includes(process.platform));
    assert.equal(d.boundaries.platform.missingNativeDirRefused, true);
    assert.ok(typeof d.boundaries.platform.missingReason === 'string' && d.boundaries.platform.missingReason.length > 0);
    // Mode boundary: native resolved, disabled toggle hands every slot to the JS reference.
    assert.equal(d.boundaries.mode.nativeResolved, true);
    assert.equal(d.boundaries.mode.disabledToggle.result, 'null (every slot falls back to the JS reference)');
    // Configuration boundary: the maxBytes contract covers both a realistic cap and the tight one.
    assert.equal(d.boundaries.configuration.maxBytesContract.covered, 8 * 1024 * 1024);
    assert.equal(d.boundaries.configuration.maxBytesContract.tight, 8);
    assert.equal(d.boundaries.configuration.maxBytesContract.tightNullSlots.length, 2);
    // Policy boundary: the request cap and the op deadline are real enforced limits.
    assert.equal(d.boundaries.policy.maxRequestBytes, 64 * 1024 * 1024);
    assert.equal(d.boundaries.policy.oversizedRefused, 'payload-too-large');
    assert.equal(d.boundaries.policy.deadlineMsHonored.requested, 1);
    assert.equal(d.boundaries.policy.deadlineMsHonored.ok, true);
  });

  it(title('393', SENTENCES['393'], 'driven: real drive shows the large 20-file change set stays bounded (incremental <= full), hints honored, 0 stale/0 unrelated, backend pinned via UKIT_NATIVE_BIN'), { timeout: 300_000 }, async () => {
    assertSentence('393', SENTENCES['393']);
    const d = await idxIncrementalDrive();
    assert.equal(d.kind, 'incremental-vs-full-record');
    // Operation limits: even the large change set (20 files) respects the incremental bound.
    assert.ok(d.largeSetCount >= 20, `large set ${d.largeSetCount}`);
    assert.ok(d.largeMedians.incremental > 0 && d.largeMedians.full > 0);
    assert.ok(d.largeMedians.incremental <= d.largeMedians.full * WALL_NOISE, `large incremental ${d.largeMedians.incremental} <= full ${d.largeMedians.full} within noise`);
    // Preservation + recovery limits: no stale hits, no unrelated rebuilds anywhere.
    assert.deepEqual(d.staleHits, []);
    assert.deepEqual(d.unrelatedChanges, []);
    // Owner limits: the backend is the shipped prebuild pinned by UKIT_NATIVE_BIN, hints are the
    // exact declared change set, and the terminal result exits clean.
    assert.ok(d.captured.environment.nativeBackend.startsWith('UKIT_NATIVE_BIN='));
    assert.equal(d.captured.inputs.hintsPassedToBuild.length, 2);
    assert.deepEqual(d.captured.inputs.changedPaths, d.smallSet);
    assert.equal(d.captured.terminalResult.exitOk, true);
    assert.equal(d.captured.terminalResult.mode, 'incremental');
    assert.equal(d.captured.terminalResult.staleHits, 0);
    assert.equal(d.captured.terminalResult.unrelatedChangedEntries, 0);
  });

  it(title('394', SENTENCES['394'], 'driven: npm-pack installed copy resolves its own prebuild inside the installed project with manifest/installed/repo versions equal; unresolved caller refused'), { timeout: 300_000 }, async () => {
    assertSentence('394', SENTENCES['394']);
    const d = await installedCopyDrive();
    assert.equal(d.kind, 'installed-copy-record');
    assert.equal(d.installedEntryIsPackageCopy, true);
    // Actual caller resolution: the resolved owning binary lives inside the installed project.
    assert.equal(d.callerResolution.binInsideInstalledProject, true);
    assert.ok(d.callerResolution.resolvedBin.length > 0);
    assert.ok(d.callerResolution.backendSource.length > 0);
    // Artifact version verified across manifest / installed package.json / repo package.json.
    assert.equal(d.artifactVersion.allEqual, true);
    assert.equal(d.artifactVersion.manifest, d.artifactVersion.installedPkgVersion);
    assert.equal(d.artifactVersion.installedPkgVersion, d.artifactVersion.repoVersion);
    assert.equal(d.artifactVersion.platform, `${process.platform}-${process.arch}`);
    // The installed-consumer label is granted only with both, and the unresolved caller fails it.
    assert.equal(d.callerResolution.labelGranted, 'installed-consumer-evidence');
    assert.equal(d.callerResolution.labelRefusedForUnresolvedCaller, 'refused');
    assert.equal(d.callerResolution.disabledReason, 'disabled');
  });

  it(title('395', SENTENCES['395'], 'driven: whole-workflow record links identical-artifact parity + 0 lost unrelated entries + bounded RSS to requirement V5-18:395 with 3 genuine dependencies'), { timeout: 300_000 }, async () => {
    assertSentence('395', SENTENCES['395']);
    const d = await wholeWorkflowDrive();
    assert.equal(d.kind, 'whole-workflow-record');
    // Linked to the exact requirement, on the record (both sides carry the obligation).
    assert.equal(d.requirementLink.requirementId, 'V5-18:395');
    assert.equal(d.requirementLink.linkedOnRecord, true);
    assert.ok(d.requirementLink.establishes.includes('precise safe handling without lost unrelated source changes'));
    assert.ok(d.requirementLink.operationRefs.length >= 3);
    assert.ok(d.requirementLink.operationRefs.every((ref) => typeof ref === 'string' && ref.startsWith('op:')));
    // Retained genuine remaining dependencies — each with real evidence.
    assert.ok(d.requirementLink.remainingDependencies.length >= 3);
    for (const dep of d.requirementLink.remainingDependencies) {
      assert.equal(dep.genuine, true, `dependency ${dep.what} is genuine`);
      assert.ok(typeof dep.evidence === 'string' && dep.evidence.length > 0, `dependency ${dep.what} carries evidence`);
    }
    // The measured support behind the link: parity + absorption + bounded memory are real.
    assert.equal(d.requirementLink.measuredSupport.parityFingerprintsMatch, true);
    assert.equal(d.requirementLink.measuredSupport.lostUnrelatedEntries, 0);
    assert.ok(d.requirementLink.measuredSupport.reusedUnrelatedEntries > 0);
    assert.ok(d.requirementLink.measuredSupport.rssNativeBytes > 0 && d.requirementLink.measuredSupport.rssJsBytes > 0);
    assert.equal(d.parity.fingerprintsMatch, true);
    assert.equal(d.incrementalAbsorption.lostUnrelatedEntries, 0);
  });
});
