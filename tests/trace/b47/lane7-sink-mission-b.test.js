/**
 * b47 lane 7 — file B (live class): V5-19 rows 380-392 (bounded sinks +
 * mission diagnosis trace), mixed grammar, one driving it() per row keyed
 * the FULL item id, over the real installed consumer.
 *
 * Drives: real observability segment store (typed io_eacces sink failure +
 * recovery), mission plan diagnosis (ready/blocked/stopped), telemetry
 * digest/status over seeded execution spans, mission guard permission
 * fixture, controlled replay of recorded diagnosis state, measured workload
 * comparisons, evidence artifacts v5-batch47-lane7-<rowid>.json.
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
  teardownLane7Drives,
  sinkErrorRecoveryDrive,
  diagnosisDrive,
  digestDrive,
  permissionFixtureDrive,
  resumeTraceDrive,
  diagnosisReplayDrive,
  workloadCompareDriveB,
  boundaryDriveB,
  expectationDriveB,
  preservedDriveB,
} from './helpers-lane7.js';

after(() => {
  teardownLane7Drives();
});

// 380 — error / wait / recovery status when bounded storage + delayed sinks cannot reach passing.
it(rowTitle('V5-19:380', SENTENCES['V5-19:380'], 'driven: read-only sink forces a typed io_eacces capture, wait window keeps work correct, recovery append with no duplicate records'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:380', SENTENCES['V5-19:380']);
  expectRowIdentity('V5-19:380');
  expectGapTie('V5-19:380');
  const drive = await sinkErrorRecoveryDrive();
  must(drive.sinkFailure.captured === true && drive.sinkFailure.reason === 'io_eacces', 'actual sink error status not captured');
  must(drive.waitLatenciesMs.length === 3 && drive.waitOk >= 2, 'wait window did not keep work correct during the outage');
  must(drive.recoveryAppendOk === true, 'recovery append failed');
  must(drive.duplicates === 0, 'recovery produced duplicate records');
  must(drive.recordIds === 2, 'unexpected record count after recovery');
  writeEvidence('V5-19:380', { drive });
  const back = readEvidence('V5-19:380');
  must(back.drive.sinkFailure.reason === 'io_eacces', 'evidence roundtrip lost the sink failure');
});

// 381 — diagnosis distinguishes stopped, blocked, and ready states.
it(rowTitle('V5-19:381', SENTENCES['V5-19:381'], 'driven: mission plan diagnosis distinguishes ready (milestone), blocked (blocker with cause+prerequisite) and stopped (owner STOP) states on the installed consumer'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:381', SENTENCES['V5-19:381']);
  expectRowIdentity('V5-19:381');
  expectGapTie('V5-19:381');
  const drive = await diagnosisDrive();
  must(drive.kinds.includes('milestone') && drive.kinds.includes('blocked') && drive.kinds.includes('stopped'), 'diagnosis did not distinguish the three states: ' + JSON.stringify(drive.kinds));
  must(drive.resumed === 'milestone', 'resume after clear not diagnosed as ready');
  must(Array.isArray(drive.blocked) && drive.blocked.some((b) => b.id === 'B1' && b.cause && b.prerequisite), 'blocked diagnosis lost cause/prerequisite');
  must(String(drive.stopped.reason || '').includes('owner STOP'), 'stopped diagnosis lost its reason');
  writeEvidence('V5-19:381', { drive });
  readEvidence('V5-19:381');
});

// 384 — digest shows real stopped status and the known job result.
it(rowTitle('V5-19:384', SENTENCES['V5-19:384'], 'driven: telemetry digest renders the real blocked span status and the known completed job result from seeded execution records'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:384', SENTENCES['V5-19:384']);
  expectRowIdentity('V5-19:384');
  expectGapTie('V5-19:384');
  const drive = await digestDrive();
  must(drive.blockedSpanId === 'span-b47-blocked' && drive.completedSpanId === 'span-b47-done', 'known job result spans missing');
  must(drive.digestMarkdown.includes('span-b47-blocked execution.blocked dur=12ms'), 'digest markdown lost the real blocked status');
  must(drive.digestMarkdown.includes('span-b47-done execution.completed dur=34ms'), 'digest markdown lost the known job result');
  must(drive.anomalyKinds.some((k) => String(k).startsWith('span_status_failed=')), 'digest anomalies missing span_status_failed');
  writeEvidence('V5-19:384', { drive });
  readEvidence('V5-19:384');
});

// 385 — genuine missing release permission in a safe fixture.
it(rowTitle('V5-19:385', SENTENCES['V5-19:385'], 'driven: mission guard exercises a genuine missing release permission (release-gate refusal, exit 1) in a safe preflight fixture; grant recorded'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:385', SENTENCES['V5-19:385']);
  expectRowIdentity('V5-19:385');
  expectGapTie('V5-19:385');
  const drive = await permissionFixtureDrive();
  must(drive.decisionBeforeGrant === 'not-eligible', 'permission fixture did not start not-eligible');
  must(drive.missingBeforeGrant.includes('release-grant'), 'the genuine missing release permission not named');
  must(drive.guardExit === 1, 'safe fixture did not refuse the unauthorized publish');
  must(drive.publishRan === false, 'a publish ran inside the safe fixture');
  must(drive.grantRecorded === true, 'owner grant not recorded');
  writeEvidence('V5-19:385', { drive });
  readEvidence('V5-19:385');
});

// 386 — supported resume traced to the material prerequisite change.
it(rowTitle('V5-19:386', SENTENCES['V5-19:386'], 'driven: resume traced to the material prerequisite change — blocker clear restores the ready milestone; sink permission restore restores the write path'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:386', SENTENCES['V5-19:386']);
  expectRowIdentity('V5-19:386');
  expectGapTie('V5-19:386');
  const drive = await resumeTraceDrive();
  must(drive.traces.mission.before === 'blocked' && drive.traces.mission.after === 'milestone', 'mission resume not traced to the blocker clear');
  must(drive.traces.mission.prerequisiteChange === 'blocker clear B2', 'mission prerequisite change not named');
  must(drive.traces.sink.before === 'io_eacces' && drive.traces.sink.after === 'append ok', 'sink resume not traced to the permission restore');
  must(drive.traces.sink.prerequisiteChange === 'chmod 0644 active.jsonl', 'sink prerequisite change not named');
  writeEvidence('V5-19:386', { drive });
  readEvidence('V5-19:386');
});

// 388 — live observation vs controlled replay for the diagnosis.
it(rowTitle('V5-19:388', SENTENCES['V5-19:388'], 'driven: fresh diagnosis process vs byte-identical controlled replay of the recorded state — distinguishable by fresh timestamps and a real process run'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:388', SENTENCES['V5-19:388']);
  expectRowIdentity('V5-19:388');
  expectGapTie('V5-19:388');
  const drive = await diagnosisReplayDrive();
  must(drive.replayByteIdentical === true, 'controlled replay not byte-identical to the recording');
  must(drive.live2At > drive.recordedAt, 'fresh observation not later than the recorded one');
  must(drive.liveMs > 0, 'fresh observation did not run a real process');
  must(drive.distinguished === true, 'live vs replay not distinguished');
  writeEvidence('V5-19:388', { drive });
  readEvidence('V5-19:388');
});

// 389 — time/resource effect of the diagnosis path vs representative workloads.
it(rowTitle('V5-19:389', SENTENCES['V5-19:389'], 'driven: diagnosis and digest runs measured against equivalent representative workloads (CLI probe baseline, status baseline)'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:389', SENTENCES['V5-19:389']);
  expectRowIdentity('V5-19:389');
  expectGapTie('V5-19:389');
  const drive = await workloadCompareDriveB();
  must(drive.baselineVersionMs.length === 3 && drive.diagnosisReadsMs.length === 3, 'representative workloads not fully measured (B)');
  must(drive.statusBaselineMs.length === 2 && drive.digestMs > 0, 'digest cost not measured against the status baseline');
  writeEvidence('V5-19:389', { drive });
  readEvidence('V5-19:389');
});

// 390 — explicit boundaries of platform, mode, configuration, policy coverage.
it(rowTitle('V5-19:390', SENTENCES['V5-19:390'], 'driven: platform, mode, configuration and policy boundaries of the diagnosis surface each produce a distinct recorded outcome'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:390', SENTENCES['V5-19:390']);
  expectRowIdentity('V5-19:390');
  expectGapTie('V5-19:390');
  const drive = await boundaryDriveB();
  const b = drive.boundaries;
  must(b.platform && b.platform.os, 'platform boundary not recorded (B)');
  must(/none active|"status":\s*"no-mission"/.test(String(b.modePlanless)), 'mode boundary (plan-less) not distinct (B)');
  must(String(b.configDisabled).includes('recording disabled'), 'configuration boundary (mission disabled) not distinct (B)');
  must(b.policyRefusal && b.policyRefusal.exit === 1, 'policy boundary not refused (B)');
  writeEvidence('V5-19:390', { drive });
  readEvidence('V5-19:390');
});

// 391 — expected diagnosis observations recorded BEFORE inspecting output.
it(rowTitle('V5-19:391', SENTENCES['V5-19:391'], 'driven: expected diagnosis observations recorded before inspection (clock-ordered), then met by the real drives'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:391', SENTENCES['V5-19:391']);
  expectRowIdentity('V5-19:391');
  expectGapTie('V5-19:391');
  const drive = await expectationDriveB();
  must(drive.expectations.recordedAt <= drive.inspectedAt, 'expectations not recorded before inspection (B)');
  must(drive.metAll === true, 'not every pre-recorded diagnosis expectation was met');
  must(drive.expectations.stoppedKind === 'stopped', 'pre-recorded stopped expectation wrong');
  writeEvidence('V5-19:391', { drive });
  readEvidence('V5-19:391');
});

// 392 — preserved relevant behavior in the diagnosis verification.
it(rowTitle('V5-19:392', SENTENCES['V5-19:392'], 'driven: preserved diagnosis state across fresh CLI processes — stopped state stands, store records and seeded bytes survive'), { timeout: 300_000 }, async () => {
  assertSentence('V5-19:392', SENTENCES['V5-19:392']);
  expectRowIdentity('V5-19:392');
  expectGapTie('V5-19:392');
  const drive = await preservedDriveB();
  must(drive.stoppedPersists === true, 'stopped state did not persist across a fresh process');
  must(drive.planPreserved === true, 'plan milestones not preserved');
  writeEvidence('V5-19:392', { drive });
  readEvidence('V5-19:392');
});
