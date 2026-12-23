// @test-serial
/**
 * b46 lane 7 — file A (rows 1-10 of lane7-rows.json: V5-11 x10).
 * Class=live: real registry reads, real `npm install -g` of the published
 * package into clean temp prefixes, installed-consumer drives, isolated
 * HOMEs. Each row owns EXACTLY ONE driving it(); drives are memoized and
 * shared across rows.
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
  provenanceBaselineDrive,
  errorWaitRecoveryDrive,
  provenanceRecheckDrive,
  authorityDrive,
  authorityWaitDrive,
  teardownLane7Drives,
} from './helpers-lane7.js';

after(() => {
  teardownLane7Drives();
});

it(rowTitle('V5-11:355', SENTENCES['V5-11:355'], 'driven: two independent npm -g installs of the resolved published latest compared (real case selection + result scope)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:355', SENTENCES['V5-11:355']);
  expectRowIdentity('V5-11:355');
  expectGapTie('V5-11:355');
  const drive = await provenanceBaselineDrive();
  must(drive.installMs.every((ms) => ms >= 0), 'install measurements missing');
  must(drive.inventoryFiles > 20, 'real case scope too small to count as an install inventory');
  must(drive.exits.npmView === 0 && drive.exits.statusA === 0 && drive.exits.statusB === 0, 'native-exit verifier scope incomplete');
  must(drive.distFileCount > 0 && typeof drive.distShasum === 'string', 'package provenance (dist) not inspected');
  writeEvidence('V5-11:355', { drive });
  const back = readEvidence('V5-11:355');
  assert.equal(back.drive.inventoryFiles, drive.inventoryFiles);
});

it(rowTitle('V5-11:356', SENTENCES['V5-11:356'], 'driven: native-exit verifier, review surface and package provenance matched to the second-install baseline'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:356', SENTENCES['V5-11:356']);
  expectRowIdentity('V5-11:356');
  expectGapTie('V5-11:356');
  const drive = await provenanceBaselineDrive();
  must(drive.exits.versionA === 0 && drive.exits.versionB === 0, 'ukit --version native exit not matched on both installs');
  must(drive.installMs.length === 2 && drive.installMs[0] >= 0 && drive.installMs[1] >= 0, 'baseline requires two installs');
  must(drive.distFileCount > 0, 'registry dist.fileCount missing for provenance match');
  must(typeof drive.distShasum === 'string' && drive.distShasum.length === 40, 'dist.shasum not a sha1 hex string');
  writeEvidence('V5-11:356', { drive: { observedVersion: drive.observedVersion, inventoryFiles: drive.inventoryFiles, distFileCount: drive.distFileCount, distShasum: drive.distShasum, exits: drive.exits } });
  const back = readEvidence('V5-11:356');
  assert.equal(back.drive.distFileCount, drive.distFileCount);
});

it(rowTitle('V5-11:357', SENTENCES['V5-11:357'], 'driven: impossible-pin npm view error captured verbatim, three measured wait reads, recovery read + empty-project status'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:357', SENTENCES['V5-11:357']);
  expectRowIdentity('V5-11:357');
  expectGapTie('V5-11:357');
  const drive = await errorWaitRecoveryDrive();
  must(drive.errorCaptured && drive.errorStderrHead.length > 0, 'actual error status was not captured');
  must(drive.waitLatenciesMs.length === 3 && drive.waitLatenciesMs.every((ms) => ms >= 0), 'wait reads not measured');
  must(drive.waitReadsOk >= 2 && drive.recoveryReadOk, 'recovery status not reached after the error');
  must(drive.emptyProjectStatusExit === 0, 'installed-path status did not stay correct without a store');
  writeEvidence('V5-11:357', { drive });
  const back = readEvidence('V5-11:357');
  assert.equal(back.drive.errorCaptured, true);
});

it(rowTitle('V5-11:358', SENTENCES['V5-11:358'], 'driven: predecessor proof, real downgrade then reinstall of the selected artifact, fresh recomputed proof'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:358', SENTENCES['V5-11:358']);
  expectRowIdentity('V5-11:358');
  expectGapTie('V5-11:358');
  const drive = await provenanceRecheckDrive();
  must(drive.predecessor && drive.latest && drive.predecessor !== drive.latest, 'corrective change (version move) did not happen');
  must(drive.changedEntries > 0, 'recheck proof reused: inventory unchanged across the version move');
  must(drive.recheckReadOk, 'fresh registry recheck read failed');
  writeEvidence('V5-11:358', { drive });
  const back = readEvidence('V5-11:358');
  assert.equal(back.drive.changedEntries > 0, true);
});

it(rowTitle('V5-11:359', SENTENCES['V5-11:359'], 'driven: every native probe runs the ordinary installed path (npm -g prefix consumer, installed bin + CLI)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:359', SENTENCES['V5-11:359']);
  expectRowIdentity('V5-11:359');
  expectGapTie('V5-11:359');
  const drive = await provenanceBaselineDrive();
  must(drive.inventoryFiles > 20, 'installed path not exercised (inventory missing)');
  must(drive.exits.versionA === 0 && drive.exits.statusA === 0, 'installed CLI probes did not run on the installed path');
  const err = await errorWaitRecoveryDrive();
  must(err.emptyProjectStatusExit === 0, 'installed-path status probe missing');
  writeEvidence('V5-11:359', { drive: { observedVersion: drive.observedVersion, inventoryFiles: drive.inventoryFiles, installedProbes: drive.exits } });
  const back = readEvidence('V5-11:359');
  assert.ok(back.drive.installedProbes);
});

it(rowTitle('V5-11:360', SENTENCES['V5-11:360'], 'driven: reevaluation of the selected published artifact after the material input change (predecessor -> latest reinstall)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:360', SENTENCES['V5-11:360']);
  expectRowIdentity('V5-11:360');
  expectGapTie('V5-11:360');
  const drive = await provenanceRecheckDrive();
  must(drive.inv2Files > 20, 'reevaluated artifact inventory missing');
  must(drive.changedEntries > 0, 'material change produced no reevaluated difference');
  must(drive.latest && drive.installMs.length === 2, 'reevaluation did not reinstall the selected artifact');
  writeEvidence('V5-11:360', { drive });
  const back = readEvidence('V5-11:360');
  assert.equal(back.drive.changedEntries > 0, true);
});

it(rowTitle('V5-11:361', SENTENCES['V5-11:361'], 'driven: publication authority — maintainers bind to the owner scope, impossible-version controls fail, exact published candidate installs pinned'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:361', SENTENCES['V5-11:361']);
  expectRowIdentity('V5-11:361');
  expectGapTie('V5-11:361');
  const drive = await authorityDrive();
  must(Array.isArray(drive.maintainers) && drive.maintainers.length > 0, 'no publication authority (maintainers empty)');
  must(JSON.stringify(drive.maintainers).includes('ngockhoale'), 'maintainers do not bind to the owner scope');
  must(drive.impossibleViewExit !== 0 && drive.impossibleInstallExit !== 0, 'negative controls did not fail');
  must(drive.pinnedVersion === drive.observedVersion, 'pinned install not the exact published candidate');
  must(typeof drive.distIntegrity === 'string' && drive.distIntegrity.length > 0, 'registry integrity metadata missing');
  writeEvidence('V5-11:361', { drive: { expectations: drive.expectations, inspectedAt: drive.inspectedAt, maintainers: drive.maintainers, impossibleViewExit: drive.impossibleViewExit, impossibleInstallExit: drive.impossibleInstallExit, pinnedVersion: drive.pinnedVersion, distIntegrity: drive.distIntegrity, observedVersion: drive.observedVersion } });
  const back = readEvidence('V5-11:361');
  assert.equal(back.drive.pinnedVersion, drive.pinnedVersion);
});

it(rowTitle('V5-11:366', SENTENCES['V5-11:366'], 'driven: mid-wait availability samples (npm view + installed package tree) during a real ukit update authority wait'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:366', SENTENCES['V5-11:366']);
  expectRowIdentity('V5-11:366');
  expectGapTie('V5-11:366');
  const drive = await authorityWaitDrive();
  must(drive.sampleCount >= 1, 'no availability sample was taken during the authority wait');
  must(drive.samples.every((s) => s.viewOk && s.treeCount > 0), 'source or package availability lapsed mid-wait: ' + JSON.stringify(drive.samples));
  must(drive.updateExit === 0, 'authority wait drive did not complete');
  writeEvidence('V5-11:366', { drive });
  const back = readEvidence('V5-11:366');
  assert.ok(back.drive.sampleCount >= 1);
});

it(rowTitle('V5-11:368', SENTENCES['V5-11:368'], 'driven: authority expectations recorded before inspection (recordedAt < inspectedAt, clock-ordered evidence)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:368', SENTENCES['V5-11:368']);
  expectRowIdentity('V5-11:368');
  expectGapTie('V5-11:368');
  const drive = await authorityDrive();
  must(drive.expectations && drive.expectations.recordedAt, 'expectations block missing');
  must(drive.expectations.recordedAt <= drive.inspectedAt, 'expectations were not recorded before inspection');
  must(drive.expectations.maintainerScope === 'ngockhoale' && drive.expectations.pinEqualsInstalled === true, 'expected observations incomplete');
  writeEvidence('V5-11:368', { drive: { expectations: drive.expectations, inspectedAt: drive.inspectedAt, observedVersion: drive.observedVersion } });
  const back = readEvidence('V5-11:368');
  assert.ok(back.drive.expectations.recordedAt <= back.drive.inspectedAt);
});

it(rowTitle('V5-11:369', SENTENCES['V5-11:369'], 'driven: preserved relevant behavior after the authority wait — seeded project settings byte-preserved, installed CLI still answers'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:369', SENTENCES['V5-11:369']);
  expectRowIdentity('V5-11:369');
  expectGapTie('V5-11:369');
  const drive = await authorityWaitDrive();
  must(drive.settingsPreserved === true, 'preserved behavior violated: settings mutated');
  must(drive.outputVersion && drive.updateExit === 0, 'post-wait installed behavior not verified');
  // The drive itself asserts the update completed under the seeded project
  // (full stdout, both current and pre-5.2.83 CLI wordings accepted); the
  // preserved-behavior evidence is the byte-equal settings + working CLI.
  must(drive.updateCompleted === true, 'preserved behavior (no project refresh) not observed');
  must(drive.updateStdoutHead.includes('UKit'), 'update transcript not captured for evidence');
  writeEvidence('V5-11:369', { drive });
  const back = readEvidence('V5-11:369');
  assert.equal(back.drive.settingsPreserved, true);
});
