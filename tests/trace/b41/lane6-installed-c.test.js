// @test-size medium
// @test-serial compares real wall times: the release suite runs it alone (scripts/release/core-plan.mjs)
// Batch-41 lane 6, file C — installed-entry + final-report rows (V5-18:401 411 412 413 421 430
// 433 434). Every driving case reads its numbers from a real drive executed by
// tests/trace/b41/helpers-lane6.js: the npm-pack installed copy (real CLI + live-vs-replay +
// installed-vs-repo timings + boundaries) and the final fidelity/speed report through the REAL
// scripts/bench/speed-compare.mjs gates. node:test (not vitest) — runs under `node --test`.
import { describe, it, after } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import {
  SENTENCES, assertSentence, title, installedCopyDrive, speedReportDrive, wholeWorkflowDrive,
  teardownLane6Drives,
} from './helpers-lane6.js';

describe('b41 lane 6 / file C — installed entry + final fidelity/speed report (V5-18:401 411 412 413 421 430 433 434)', () => {
  after(teardownLane6Drives);

  it(title('401', SENTENCES['401'], 'driven: npm-pack copy runs the real installed build-index.mjs CLI and indexes the identical tree to the identical artifact fingerprint as the repo CLI; plan-only claim refused'), { timeout: 300_000 }, async () => {
    assertSentence('401', SENTENCES['401']);
    const d = await installedCopyDrive();
    const w = await wholeWorkflowDrive();
    assert.equal(d.kind, 'installed-copy-record');
    // The entry really is the packaged copy (npm pack -> extracted package), not the repo file.
    assert.equal(d.installedEntryIsPackageCopy, true);
    assert.ok(d.installedEntry.includes('/package/'));
    // The real installed CLI ran (wall-clock measured from the child process) and produced the
    // canonical index shape (files/symbols/imports) at the same counts as the repo CLI.
    assert.ok(d.cli.installedWallMs > 0, `installed CLI wall ${d.cli.installedWallMs}`);
    assert.ok(d.cli.repoWallMs > 0);
    assert.equal(d.cli.counts.installed.files, d.cli.counts.repo.files);
    assert.deepEqual(d.cli.counts.installed, d.cli.counts.repo);
    // Canonical inspector + edit logic: identical tree -> identical artifact fingerprint.
    assert.equal(d.cli.canonical.fingerprintParity, true);
    assert.equal(d.cli.canonical.installedFingerprint, d.cli.canonical.repoFingerprint);
    // Negative control: a plan-only claim (no run) is refused by the shipped gate.
    assert.equal(w.planOnlyClaimRefused, true);
  });

  it(title('411', SENTENCES['411'], 'driven: installed-copy drive separates live observation (real mutation, disk digest verified) from controlled replay (no new content, 0 refreshed)'), { timeout: 300_000 }, async () => {
    assertSentence('411', SENTENCES['411']);
    const d = await installedCopyDrive();
    assert.equal(d.kind, 'installed-copy-record');
    // Cold live build through the installed entry: a real full build of the tree.
    assert.equal(d.liveVsReplay.coldLive.mode, 'full');
    assert.ok(d.liveVsReplay.coldLive.fileCount > 0);
    assert.ok(d.liveVsReplay.coldLive.ms > 0);
    // Controlled replay: same hints replayed with NO new content — nothing refreshed.
    assert.equal(d.liveVsReplay.controlledReplay.newContent, false);
    assert.equal(d.liveVsReplay.controlledReplay.refreshed, 0);
    assert.equal(d.liveVsReplay.controlledReplay.reused, d.liveVsReplay.coldLive.fileCount);
    // Live observation: a real mutation whose artifact digest was verified against the disk.
    assert.equal(d.liveVsReplay.liveAfterMutation.mode, 'incremental');
    assert.equal(d.liveVsReplay.liveAfterMutation.diskDigestVerified, true);
    assert.equal(d.liveVsReplay.liveAfterMutation.refreshed, 1);
    // Distinguished flags are recorded explicitly.
    assert.equal(d.liveVsReplay.distinguished.replayRefreshedNothing, true);
    assert.equal(d.liveVsReplay.distinguished.liveRefreshedChangedEntryOnly, true);
  });

  it(title('412', SENTENCES['412'], 'driven: installed-vs-repo timing drive at an equivalent workload records measured coldFullMs/peakRssBytes/cpuUserMs rows + resource gate from child resourceUsage'), { timeout: 300_000 }, async () => {
    assertSentence('412', SENTENCES['412']);
    const d = await installedCopyDrive();
    assert.equal(d.kind, 'installed-copy-record');
    // Equivalent representative workload on both sides (identical builder/tree/backend).
    assert.equal(d.measured.fair.fair, true);
    assert.ok(d.measured.treeRels >= 60);
    assert.ok(d.measured.medians.installed > 0, `installed median ${d.measured.medians.installed}`);
    assert.ok(d.measured.medians.repo > 0, `repo median ${d.measured.medians.repo}`);
    assert.equal(d.measured.time.status, 'measured');
    assert.ok(d.measured.samplesMs.installed.length === 2 && d.measured.samplesMs.repo.length === 2);
    // Every comparison row is measured from real runs on both sides (never 0/UNKNOWN).
    for (const k of ['coldFullMs', 'peakRssBytes', 'cpuUserMs']) {
      assert.equal(d.measured.rows[k].status, 'measured', `rows.${k}.status`);
      assert.ok(d.measured.rows[k].baseline.value > 0 && d.measured.rows[k].baseline.value !== 'UNKNOWN', `rows.${k}.baseline`);
      assert.ok(d.measured.rows[k].candidate.value > 0 && d.measured.rows[k].candidate.value !== 'UNKNOWN', `rows.${k}.candidate`);
    }
    // Resource gate measured from the children own resourceUsage.
    assert.equal(d.measured.resource.status, 'measured');
  });

  it(title('413', SENTENCES['413'], 'driven: installed entry records explicit platform/mode/configuration/policy boundaries (prebuild key, disabled reason, equal versions, request cap, tight maxBytes)'), { timeout: 300_000 }, async () => {
    assertSentence('413', SENTENCES['413']);
    const d = await installedCopyDrive();
    assert.equal(d.kind, 'installed-copy-record');
    // Platform boundary: real prebuild key + the resolved binary lives in the installed project.
    assert.ok(typeof d.boundaries.platform.prebuildKey === 'string' && d.boundaries.platform.prebuildKey.length > 0);
    assert.equal(d.boundaries.platform.resolvedBinUnderInstalledProject, true);
    assert.equal(d.boundaries.platform.manifestPlatform, `${process.platform}-${process.arch}`);
    // Mode boundary: native resolved; the disabled toggle resolves with the named reason.
    assert.equal(d.boundaries.mode.nativeResolved, true);
    assert.equal(d.boundaries.mode.jsDisabled, 'disabled');
    assert.ok(d.boundaries.mode.cliEnvUsed.includes('UKIT_NATIVE_BIN='));
    // Configuration boundary: manifest / installed package / repo versions all equal.
    assert.equal(d.boundaries.configuration.allEqual, true);
    assert.equal(d.boundaries.configuration.manifestVersion, d.boundaries.configuration.installedPkgVersion);
    assert.equal(d.boundaries.configuration.installedPkgVersion, d.boundaries.configuration.repoVersion);
    // Policy boundary: the request cap is enforced and the tight maxBytes maps to a null slot.
    assert.equal(d.boundaries.policy.maxRequestBytes, 64 * 1024 * 1024);
    assert.equal(d.boundaries.policy.oversizedRefused, 'payload-too-large');
    assert.equal(d.boundaries.policy.tightMaxBytesNullSlot, true);
  });

  it(title('421', SENTENCES['421'], 'driven: real speed-report drive proves snapshot fidelity (every artifact digest equals real disk bytes) and a complete measured before-after comparisonRecord'), { timeout: 300_000 }, async () => {
    assertSentence('421', SENTENCES['421']);
    const d = await speedReportDrive();
    assert.equal(d.kind, 'speed-report-record');
    // Correct snapshot behavior: every artifact digest equals the real on-disk content digest.
    assert.equal(d.snapshot.fidelityOk, true);
    assert.equal(d.snapshot.entries, d.treeRels);
    assert.deepEqual(d.snapshot.mismatches, []);
    assert.ok(d.snapshot.digestSource.includes('sha256'));
    // And the after-artifact still matches the disk through the real change absorption.
    assert.equal(d.afterSnapshot.fidelityOk, true);
    assert.deepEqual(d.afterSnapshot.mismatches, []);
    // Trustworthy before-after performance: the shipped comparisonRecord has every gate measured.
    assert.equal(d.record.complete, true);
    for (const k of ['elapsedTime', 'resourceUsage', 'repeatedWork']) {
      assert.equal(d.record.gates[k].status, 'measured', `gates.${k}.status`);
    }
    assert.equal(d.fair.fair, true);
    assert.equal(d.time.status, 'measured');
    assert.ok(d.medians.before > 0, `before median ${d.medians.before}`);
    assert.ok(d.medians.after > 0, `after median ${d.medians.after}`);
    assert.ok(d.repeatedWork.status === 'measured', `repeatedWork ${d.repeatedWork.status}`);
    assert.ok(d.resource.status === 'measured', `resource ${d.resource.status}`);
  });

  it(title('430', SENTENCES['430'], 'driven: acceptance gate verifies the changed entries refreshed before accepting, and a doctored plan dropping one dependent is refused'), { timeout: 300_000 }, async () => {
    assertSentence('430', SENTENCES['430']);
    const d = await speedReportDrive();
    assert.equal(d.kind, 'speed-report-record');
    // Affected dependents (the declared change set) verified before acceptance.
    assert.equal(d.acceptance.accepted, true);
    assert.deepEqual(d.acceptance.refreshedEntries, d.smallSet);
    assert.equal(d.smallSet.length, 2);
    // Negative control: a plan that drops one dependent is REFUSED with a named reason.
    assert.equal(d.acceptance.refused, true);
    assert.ok(/affected dependents not verified/.test(d.acceptance.refusalReason), `refusal ${d.acceptance.refusalReason}`);
    // The integrated result behind the acceptance is real: 0 stale artifacts after the change.
    assert.equal(d.afterSnapshot.fidelityOk, true);
  });

  it(title('433', SENTENCES['433'], 'driven: shipped gates refuse plan-only (open + prerequisite), prediction-only (UNKNOWN), log-only (throws on workload command required), and unverified snapshots'), { timeout: 300_000 }, async () => {
    assertSentence('433', SENTENCES['433']);
    const d = await speedReportDrive();
    assert.equal(d.kind, 'speed-report-record');
    const nc = d.negativeControls;
    // Plan-only: records with no samples cannot pass the speed gate — open with prerequisite.
    assert.equal(nc.planOnly.status, 'open');
    assert.ok(/missing timing samples|unmeasured/.test(nc.planOnly.prerequisite), `planOnly prerequisite ${nc.planOnly.prerequisite}`);
    // Prediction-only: a number without an observed operationRef stays UNKNOWN, never measured.
    assert.equal(nc.predictionOnly.status, 'open');
    assert.equal(nc.predictionOnly.baselineValue, 'UNKNOWN');
    assert.equal(nc.predictionOnly.candidateValue, 'UNKNOWN');
    // Log-only: a log line is not a record — the shipped gate throws on the missing workload.
    assert.equal(nc.logOnly.threw, true);
    assert.ok(/workload command required/.test(nc.logOnly.message), `logOnly message ${nc.logOnly.message}`);
    // Snapshot gate: an unverified snapshot refuses the report; the real snapshot passed.
    assert.equal(nc.snapshotGate.refusesUnverifiedSnapshot, true);
    assert.equal(nc.snapshotGate.realSnapshotFidelityOk, true);
  });

  it(title('434', SENTENCES['434'], 'driven: live rerun reproduces the recorded record within tolerance (reproduce check) while a replay without samples does NOT count as reproduced'), { timeout: 300_000 }, async () => {
    assertSentence('434', SENTENCES['434']);
    const d = await speedReportDrive();
    assert.equal(d.kind, 'speed-report-record');
    // Supported live observation: the fresh rerun reproduces the recorded record (shipped
    // reproduce() gate, 25% tolerance) with real positive medians on both sides.
    assert.ok(d.liveVsRecorded.recorded.medianMs > 0);
    assert.ok(d.liveVsRecorded.liveRerun.medianMs > 0);
    assert.equal(d.liveVsRecorded.recorded.operationRef, 'op:after-incremental-update');
    assert.equal(d.liveVsRecorded.liveRerun.operationRef, 'op:after-live-rerun');
    assert.equal(d.liveVsRecorded.reproduceCheck.reproduced, true);
    assert.ok(Number.isFinite(d.liveVsRecorded.reproduceCheck.devPct), `dev ${d.liveVsRecorded.reproduceCheck.devPct}`);
    // Controlled replay without fresh samples does NOT count as a reproduced observation.
    assert.equal(d.liveVsRecorded.replayWithoutSamples.reproduced, false);
    assert.equal(d.liveVsRecorded.replayWithoutSamples.reason, 'missing samples');
  });
});
