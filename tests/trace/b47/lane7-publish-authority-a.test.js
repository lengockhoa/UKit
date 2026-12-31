/**
 * b47 lane 7 — file A (live class): V5-11 rows 380-394 (publish authority /
 * uncertain publishing acknowledgment), mixed grammar, one driving it() per
 * row keyed the FULL item id, over the real installed consumer.
 *
 * Drives: real npm registry reads, real `npm install -g` of the published
 * package, mission plan/guard CLI on isolated HOMEs, a local replay channel
 * for the controlled-replay row, measured workload comparisons, evidence
 * artifacts v5-batch47-lane7-<rowid>.json.
 */

import { it, after } from '../nodeTestCompat.mjs';

import {
  SENTENCES,
  must,
  assertSentence,
  rowTitle,
  expectRowIdentity,
  expectGapTie,
  writeEvidence,
  readEvidence,
  registryFacts,
  teardownLane7Drives,
  authorityErrorDrive,
  publishAckDrive,
  identityDrive,
  liveReplayDrive,
  workloadCompareDrive,
  boundaryDrive,
  expectationDrive,
  preservedDrive,
  limitsDrive,
  callerVersionDrive,
} from './helpers-lane7.js';

after(() => {
  teardownLane7Drives();
});

// 380 — error / wait / recovery status when the publication authority cannot reach passing.
it(rowTitle('V5-11:380', SENTENCES['V5-11:380'], 'driven: impossible-pin error captured verbatim, three measured wait reads, recovery read + guard refusal status through the installed CLI'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:380', SENTENCES['V5-11:380']);
  expectRowIdentity('V5-11:380');
  expectGapTie('V5-11:380');
  const drive = await authorityErrorDrive();
  must(drive.errorCaptured === true, 'impossible-pin error not captured');
  must(drive.errorStderrHead.length > 0, 'npm error text empty');
  must(Array.isArray(drive.waitLatenciesMs) && drive.waitLatenciesMs.length === 3, 'wait window not three measured reads');
  must(drive.waitReadsOk >= 2, 'wait window reads failed');
  must(drive.recoveryReadOk === true, 'recovery read failed');
  must(drive.guardCliExit === 1, 'guard CLI did not refuse (exit ' + drive.guardCliExit + ')');
  must(typeof drive.guardReason === 'string' && drive.guardReason.length > 0, 'guard refusal reason empty');
  writeEvidence('V5-11:380', { drive });
  const back = readEvidence('V5-11:380');
  must(back.drive.errorCaptured === true, 'evidence roundtrip lost the error capture');
});

// 381 — committed effect detected WITHOUT a redundant publication.
it(rowTitle('V5-11:381', SENTENCES['V5-11:381'], 'driven: intent -> receipt -> release recorded once; duplicate release detected as already recorded; reconcile binds the live registry (already-published, never republish)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:381', SENTENCES['V5-11:381']);
  expectRowIdentity('V5-11:381');
  expectGapTie('V5-11:381');
  const drive = await publishAckDrive();
  must(drive.intermediateNextStep === 'reconcile-mutation', 'unreceipted intent not diagnosed: ' + drive.intermediateNextStep);
  must(drive.releaseExit === 0, 'first release failed');
  must(drive.duplicateReleaseExit === 0 && drive.duplicateText.includes('already recorded'), 'duplicate release not detected as already recorded');
  must(drive.reconcileExit === 0 && drive.publishDecision === 'already-published', 'reconcile did not report already-published');
  must(drive.reconcileText.includes('already-published'), 'reconcile text lost the decision');
  writeEvidence('V5-11:381', { drive });
  readEvidence('V5-11:381');
});

// 386 — exact observed version, channel, artifact identity.
it(rowTitle('V5-11:386', SENTENCES['V5-11:386'], 'driven: observed version, latest channel and artifact identity (dist tarball/shasum/integrity/fileCount) recorded from the live registry and the installed copy'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:386', SENTENCES['V5-11:386']);
  expectRowIdentity('V5-11:386');
  expectGapTie('V5-11:386');
  const drive = await identityDrive();
  const facts = registryFacts();
  must(drive.observedVersion === facts.latest, 'observed version not the registry latest');
  must(drive.channel === 'latest', 'channel not recorded as latest');
  must(drive.tarball.startsWith('https://registry.npmjs.org/'), 'tarball identity missing');
  must(/^[0-9a-f]{40}$/.test(drive.shasum), 'shasum identity missing');
  must(String(drive.integrity).startsWith('sha512-'), 'integrity identity missing');
  must(drive.installedVersion === facts.latest && drive.cliVersion === facts.latest, 'installed copy identity mismatch');
  writeEvidence('V5-11:386', { drive });
  readEvidence('V5-11:386');
});

// 388 — live observation vs controlled replay, distinguished by source.
it(rowTitle('V5-11:388', SENTENCES['V5-11:388'], 'driven: live npmjs observation vs controlled replay served verbatim from a local channel — identical artifact identity, distinguishable source'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:388', SENTENCES['V5-11:388']);
  expectRowIdentity('V5-11:388');
  expectGapTie('V5-11:388');
  const drive = await liveReplayDrive();
  must(drive.liveChannel === 'registry.npmjs.org (live fetch)', 'live observation not from the real registry');
  must(drive.replayUrl.includes('127.0.0.1'), 'controlled replay not served from the local loopback channel');
  must(drive.replayHits >= 1, 'npm never consulted the local replay channel');
  must(drive.replaySource.includes('recorded packument bytes'), 'replay not serving the recorded packument bytes');
  must(drive.sameIdentity === true, 'replay artifact identity diverged');
  must(drive.liveMs > 0 && drive.replayMs > 0, 'live and replay runs were not real measured runs');
  writeEvidence('V5-11:388', { drive });
  readEvidence('V5-11:388');
});

// 389 — time/resource effect compared against equivalent representative workloads.
it(rowTitle('V5-11:389', SENTENCES['V5-11:389'], 'driven: acknowledgment diagnosis + registry-bound reconcile measured against equivalent representative workloads (CLI probe baseline, bare npm view baseline)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:389', SENTENCES['V5-11:389']);
  expectRowIdentity('V5-11:389');
  expectGapTie('V5-11:389');
  const drive = await workloadCompareDrive();
  must(drive.baselineVersionMs.length === 3 && drive.diagnosisReadsMs.length === 3 && drive.bareViewMs.length === 3, 'representative workloads not fully measured');
  must(drive.reconcileMs > 0, 'registry-bound reconcile not measured');
  must(drive.bounds.diag > 0 && drive.bounds.reconcile > 0, 'bounds not recorded');
  writeEvidence('V5-11:389', { drive });
  readEvidence('V5-11:389');
});

// 390 — explicit boundaries of platform, mode, configuration, policy coverage.
it(rowTitle('V5-11:390', SENTENCES['V5-11:390'], 'driven: platform, mode, configuration and policy boundaries of the acknowledgment surface each produce a distinct recorded outcome'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:390', SENTENCES['V5-11:390']);
  expectRowIdentity('V5-11:390');
  expectGapTie('V5-11:390');
  const drive = await boundaryDrive();
  const b = drive.boundaries;
  must(b.platform && b.platform.os, 'platform boundary not recorded');
  must(/none active|"status":\s*"no-mission"/.test(String(b.modePlanless)), 'mode boundary (plan-less) not distinct');
  must(String(b.configDisabled).includes('recording disabled'), 'configuration boundary (mission disabled) not distinct');
  must(b.policyRefusal && b.policyRefusal.exit === 1, 'policy boundary (unauthorized publish) not refused');
  writeEvidence('V5-11:390', { drive });
  readEvidence('V5-11:390');
});

// 391 — expected observation recorded BEFORE inspecting the output.
it(rowTitle('V5-11:391', SENTENCES['V5-11:391'], 'driven: expected acknowledgment observations recorded before inspection (clock-ordered), then met by the real drive'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:391', SENTENCES['V5-11:391']);
  expectRowIdentity('V5-11:391');
  expectGapTie('V5-11:391');
  const drive = await expectationDrive();
  must(drive.expectations.recordedAt <= drive.inspectedAt, 'expectations not recorded before inspection');
  must(drive.metAll === true, 'not every pre-recorded expectation was met');
  must(drive.expectations.publishDecision === 'already-published', 'pre-recorded publish decision wrong');
  writeEvidence('V5-11:391', { drive });
  readEvidence('V5-11:391');
});

// 392 — preserved relevant behavior in the verification.
it(rowTitle('V5-11:392', SENTENCES['V5-11:392'], 'driven: preserved acknowledgment state across fresh CLI processes — release, receipt resolution and seeded bytes survive'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:392', SENTENCES['V5-11:392']);
  expectRowIdentity('V5-11:392');
  expectGapTie('V5-11:392');
  const drive = await preservedDrive();
  must(drive.releasePreserved === true, 'recorded release not preserved');
  must(drive.receiptResolved === true, 'receipt resolution not preserved');
  must(drive.markerPreserved === true, 'seeded bytes not preserved');
  must(drive.journalAlive === true, 'journal capture not preserved after acknowledgment');
  writeEvidence('V5-11:392', { drive });
  readEvidence('V5-11:392');
});

// 393 — concrete project, owner and operation limits.
it(rowTitle('V5-11:393', SENTENCES['V5-11:393'], 'driven: project (invalid plan input), owner (maintainer scope, grant bound to one version) and operation (bounded timeout) limits enforced'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:393', SENTENCES['V5-11:393']);
  expectRowIdentity('V5-11:393');
  expectGapTie('V5-11:393');
  const drive = await limitsDrive();
  const lim = drive.limits;
  must(lim.invalidPlanRefused !== 0, 'invalid plan input accepted');
  must(lim.maintainerScope === 'ngockhoale', 'owner scope not bound to the registry maintainer');
  must(Array.isArray(lim.missingBeforeGrant) && lim.missingBeforeGrant.includes('release-grant'), 'release-grant limit not named before the grant');
  must(!lim.missingAfterGrant.includes('release-grant'), 'grant not bound to the exact version');
  must(lim.boundedReadOk === true && lim.boundedReadMs === 60000, 'bounded operation limit not exercised');
  writeEvidence('V5-11:393', { drive });
  readEvidence('V5-11:393');
});

// 394 — actual caller resolution and artifact version before treating as evidence.
it(rowTitle('V5-11:394', SENTENCES['V5-11:394'], 'driven: real bin symlink resolved into the installed package tree; installed artifact version hard-pinned to the published version before evidence is stamped'), { timeout: 300_000 }, async () => {
  assertSentence('V5-11:394', SENTENCES['V5-11:394']);
  expectRowIdentity('V5-11:394');
  expectGapTie('V5-11:394');
  const drive = await callerVersionDrive();
  const facts = registryFacts();
  must(drive.callerInsidePkgRoot === true, 'caller resolution escaped the installed package');
  must(drive.resolvedCaller.includes('/lib/node_modules/@ngockhoale/ukit/'), 'resolved caller not in the installed tree');
  must(drive.artifactVersion === facts.latest && drive.cliVersion === facts.latest, 'artifact version not hard-pinned to the published version');
  writeEvidence('V5-11:394', { drive });
  readEvidence('V5-11:394');
});
