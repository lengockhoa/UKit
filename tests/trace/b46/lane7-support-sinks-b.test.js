// @test-serial
/**
 * b46 lane 7 — file B (rows 11-20 of lane7-rows.json: V5-19 x10).
 * Class=live: drives run the ordinary INSTALLED package (one real
 * `npm install -g` of the published latest shared by all rows) through
 * installed-module children and the real CLI over isolated HOMEs. Each row
 * owns EXACTLY ONE driving it(); drives are memoized and shared.
 */

import { it, after } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import {
  SENTENCES,
  assertSentence,
  rowTitle,
  expectRowIdentity,
  expectGapTie,
  writeEvidence,
  readEvidence,
  must,
  supportChainDrive,
  boundedSinkDrive,
  teardownLane7Drives,
} from './helpers-lane7.js';

after(() => {
  teardownLane7Drives();
});

it(rowTitle('V5-19:356', SENTENCES['V5-19:356'], 'driven: two CLI support exports of the same project matched structurally (same file set) with content delta after material change'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:356', SENTENCES['V5-19:356']);
  expectRowIdentity('V5-19:356');
  expectGapTie('V5-19:356');
  const drive = await supportChainDrive();
  must(drive.exportBytes.length === 2 && drive.exportBytes.every((b) => b > 0), 'support exports missing or empty');
  must(drive.bundleFiles >= 1 && drive.manifestRel, 'support bundle baseline missing a manifest');
  must(drive.changedRels >= 1, 'no content delta between baseline and recheck export');
  must(drive.secretLeakScan === false, 'support output leaked a scoped secret');
  writeEvidence('V5-19:356', { drive });
  const back = readEvidence('V5-19:356');
  assert.equal(back.drive.bundleFiles, drive.bundleFiles);
});

it(rowTitle('V5-19:357', SENTENCES['V5-19:357'], 'driven: typed capture — support-gate bypass rejection (redaction_version_missing) and all five resolveRunArtifact denials'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:357', SENTENCES['V5-19:357']);
  expectRowIdentity('V5-19:357');
  expectGapTie('V5-19:357');
  const drive = await supportChainDrive();
  must(drive.bypassReason === 'redaction_version_missing', 'unstamped record was not rejected by the support gate');
  const d = drive.accessDenials;
  must(d.unauthorized === 'unauthorized' && d.cross_run === 'cross_run' && d.redacted === 'redacted' && d.path_escape === 'path_escape' && d.missing === 'missing', 'typed access denials incomplete: ' + JSON.stringify(d));
  must(drive.ownerAccessOk[0] === true, 'authorized owner access could not reach its passing outcome');
  writeEvidence('V5-19:357', { drive });
  const back = readEvidence('V5-19:357');
  assert.equal(back.drive.bypassReason, 'redaction_version_missing');
});

it(rowTitle('V5-19:358', SENTENCES['V5-19:358'], 'driven: accepted access proof rechecked after the material change (fresh owner resolution) and fresh export diff'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:358', SENTENCES['V5-19:358']);
  expectRowIdentity('V5-19:358');
  expectGapTie('V5-19:358');
  const drive = await supportChainDrive();
  must(drive.ownerAccessOk.length === 2 && drive.ownerAccessOk[1] === true, 'access proof not rechecked after the material change');
  must(drive.changedRels >= 1, 'recheck export reused the baseline artifact (no diff)');
  writeEvidence('V5-19:358', { drive: { ownerAccessOk: drive.ownerAccessOk, changedRels: drive.changedRels, observedVersion: drive.observedVersion } });
  const back = readEvidence('V5-19:358');
  assert.equal(back.drive.ownerAccessOk[1], true);
});

it(rowTitle('V5-19:359', SENTENCES['V5-19:359'], 'driven: every gate runs through the ordinary installed path (installed-module children + installed CLI, npm -g consumer)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:359', SENTENCES['V5-19:359']);
  expectRowIdentity('V5-19:359');
  expectGapTie('V5-19:359');
  const drive = await supportChainDrive();
  must(typeof drive.redactionVersion === 'string' && drive.redactionVersion.length > 0, 'installed allowlist REDACTION_VERSION not observed');
  must(drive.appends === 14 && drive.sealedCount >= 1, 'installed write path not exercised');
  must(drive.cliRecords === null || drive.cliRecords >= 12, 'CLI read path over the installed store not exercised');
  writeEvidence('V5-19:359', { drive: { redactionVersion: drive.redactionVersion, appends: drive.appends, sealedCount: drive.sealedCount, cliRecords: drive.cliRecords, observedVersion: drive.observedVersion } });
  const back = readEvidence('V5-19:359');
  assert.ok(back.drive.redactionVersion.length > 0);
});

it(rowTitle('V5-19:360', SENTENCES['V5-19:360'], 'driven: material input change (second scoped secret + clean diagnostic) reevaluated with a fresh export — zero raw-secret leak'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:360', SENTENCES['V5-19:360']);
  expectRowIdentity('V5-19:360');
  expectGapTie('V5-19:360');
  const drive = await supportChainDrive();
  must(drive.secretLeakScan === false, 'reevaluated diagnostics leaked a scoped secret');
  must(drive.changedRels >= 1, 'material change not reflected in the reevaluated export');
  must(drive.exportBytes[1] > 0, 'recheck export empty');
  writeEvidence('V5-19:360', { drive: { exportBytes: drive.exportBytes, changedRels: drive.changedRels, redactionMarkerCount: drive.redactionMarkerCount, secretLeakScan: drive.secretLeakScan, observedVersion: drive.observedVersion } });
  const back = readEvidence('V5-19:360');
  assert.equal(back.drive.secretLeakScan, false);
});

it(rowTitle('V5-19:361', SENTENCES['V5-19:361'], 'driven: bounded storage probe (tiny caps, typed append outcomes, bytes<=cap OR disabled) plus read-only-CLI correctness during the sink failure'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:361', SENTENCES['V5-19:361']);
  expectRowIdentity('V5-19:361');
  expectGapTie('V5-19:361');
  const drive = await boundedSinkDrive();
  must(drive.bounded.appends === 8 && drive.bounded.okCount >= 1, 'bounded probe did not append');
  must(drive.bounded.liveBytes <= 2400 || drive.bounded.retentionDisabled === true, 'storage not bounded under the tiny caps');
  must(drive.sinkFailure.cliExitDuringReadOnly === 0, 'read-only CLI surface failed during the sink failure');
  must(drive.expectations.recordedAt <= drive.inspectedAt, 'expectations recorded after inspection');
  writeEvidence('V5-19:361', { drive });
  const back = readEvidence('V5-19:361');
  assert.ok(back.drive.bounded.liveBytes <= 2400 || back.drive.bounded.retentionDisabled === true);
});

it(rowTitle('V5-19:363', SENTENCES['V5-19:363'], 'driven: sink forced unavailable (chmod 0500) — typed io_eacces captured, then restore and recovery append'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:363', SENTENCES['V5-19:363']);
  expectRowIdentity('V5-19:363');
  expectGapTie('V5-19:363');
  const drive = await boundedSinkDrive();
  must(drive.sinkFailure.reason === 'io_eacces', 'forced sink failure was not captured as typed io_eacces');
  must(drive.sinkFailure.recoveryAppendOk === true, 'append did not recover after the sink was restored');
  must(drive.duplicatesAfterRecovery === 0, 'recovery duplicated records');
  writeEvidence('V5-19:363', { drive: { sinkFailure: drive.sinkFailure, duplicatesAfterRecovery: drive.duplicatesAfterRecovery, observedVersion: drive.observedVersion } });
  const back = readEvidence('V5-19:363');
  assert.equal(back.drive.sinkFailure.reason, 'io_eacces');
});

it(rowTitle('V5-19:366', SENTENCES['V5-19:366'], 'driven: recovery avoids bulk duplicate records — post-recovery ids unique, partial-tail recovery drops exactly the uncommitted row'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:366', SENTENCES['V5-19:366']);
  expectRowIdentity('V5-19:366');
  expectGapTie('V5-19:366');
  const drive = await boundedSinkDrive();
  must(drive.duplicatesAfterRecovery === 0, 'bulk duplicates after sink-failure recovery');
  must(drive.tailRecovery.droppedBytes > 0 && drive.tailRecovery.droppedLines === 1, 'partial tail not dropped exactly once: ' + JSON.stringify(drive.tailRecovery));
  must(drive.tailRecovery.prefixByteExact === true && drive.tailRecovery.metaRecovered === true, 'recovery rewrote the prefix or lost the meta stamp');
  writeEvidence('V5-19:366', { drive });
  const back = readEvidence('V5-19:366');
  assert.equal(back.drive.duplicatesAfterRecovery, 0);
});

it(rowTitle('V5-19:368', SENTENCES['V5-19:368'], 'driven: bounded-storage expectations recorded before inspection (recordedAt < inspectedAt, full expectation block persisted)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:368', SENTENCES['V5-19:368']);
  expectRowIdentity('V5-19:368');
  expectGapTie('V5-19:368');
  const drive = await boundedSinkDrive();
  must(drive.expectations && drive.expectations.recordedAt, 'expectations block missing');
  must(drive.expectations.recordedAt <= drive.inspectedAt, 'expectations were not recorded before inspection');
  must(drive.expectations.sinkFailureReason === 'io_eacces' && drive.expectations.boundedInvariant.startsWith('bytes <= maxTotalBytes'), 'expected observations incomplete');
  writeEvidence('V5-19:368', { drive: { expectations: drive.expectations, inspectedAt: drive.inspectedAt, observedVersion: drive.observedVersion } });
  const back = readEvidence('V5-19:368');
  assert.ok(back.drive.expectations.recordedAt <= back.drive.inspectedAt);
});

it(rowTitle('V5-19:369', SENTENCES['V5-19:369'], 'driven: preserved relevant behavior — quarantined segment never deleted, surviving records read back with original payload notes'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:369', SENTENCES['V5-19:369']);
  expectRowIdentity('V5-19:369');
  expectGapTie('V5-19:369');
  const drive = await boundedSinkDrive();
  must(drive.quarantine.preservedBytes === true && drive.quarantine.sealedName, 'corrupt sealed segment not preserved into quarantine');
  must(drive.preservedNotes >= 1, 'surviving records not read back');
  must(drive.sinkFailure.recoveryAppendOk === true, 'preserved recovery behavior missing');
  writeEvidence('V5-19:369', { drive });
  const back = readEvidence('V5-19:369');
  assert.equal(back.drive.quarantine.preservedBytes, true);
});
