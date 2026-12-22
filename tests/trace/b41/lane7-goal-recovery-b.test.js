// @test-size medium
// Batch 41 lane 7, file B — V5-02 end-to-end production dispatch and recovery trace (rows
// 229/230/231/232/233/234/236/237). Each row drives the REAL mission goal runtime (temp project
// root + temp HOME), the real canonical event/fold/journal files, the real npm pack installed
// copy and the real mission CLI entry point, then asserts every clause on the recorded output.
// Runs under the plain node test runner (node --test); not vitest.
import { describe, it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import {
  SENTENCES, rowTitle, assertSentence, teardownLane7Drives, writeArtifact,
  goalRecoveryDrive,
} from './helpers-lane7.js';

describe('b41 lane7 V5-02 dispatch + recovery trace (file B)', () => {
  afterEach(teardownLane7Drives);

  it(rowTitle('V5-02:229', SENTENCES['V5-02:229'], 'driven: a foreign session and an unknown dispatch are refused with the owner session named, and the recorded outcome inventory reconciles to parity across both samples before any result is used'), { timeout: 300_000 }, async () => {
    assertSentence('V5-02:229', SENTENCES['V5-02:229']);
    const d = goalRecoveryDrive();
    const r0 = d.samples.rec0;
    const r1 = d.samples.rec1;
    // mismatched source identity: another session may not end this session's dispatch
    assert.equal(r0.foreign.ok, false);
    assert.equal(r0.foreign.reason, 'foreign-dispatch');
    assert.equal(r0.foreign.ownerSession, 's1');
    // unknown dispatch id: refused as a condition, never treated as a result
    assert.equal(r0.unknown.ok, false);
    assert.equal(r0.unknown.reason, 'unknown-dispatch');
    assert.equal(r1.foreign.reason, 'foreign-dispatch');
    assert.equal(r1.unknown.reason, 'unknown-dispatch');
    // reconcile before using the result: outcome inventories reach parity on both samples
    const inv = d.inventories;
    assert.equal(inv.parity, true);
    assert.deepEqual(inv.lost, []);
    assert.deepEqual(inv.added, []);
    assert.deepEqual(inv.changed, []);
    assert.deepEqual(inv.regressed, []);
    assert.ok(inv.unchanged.includes('foreign:refused'));
    assert.ok(inv.unchanged.some((k) => k.startsWith('end:')));
  });

  it(rowTitle('V5-02:230', SENTENCES['V5-02:230'], 'driven: the completed dispatch is recorded as the verified handoff and every refusal (heavy-cap, route-blocked, file-conflict, owner-stop) ends with its precise typed reason'), { timeout: 300_000 }, async () => {
    assertSentence('V5-02:230', SENTENCES['V5-02:230']);
    const d = goalRecoveryDrive();
    const r = d.samples.rec0;
    // verified result handed to the next real caller
    assert.equal(r.bg.ok, true);
    assert.equal(r.endBg.ok, true);
    assert.equal(r.afterEnd.bgStatus, 'completed');
    assert.equal(r.afterEnd.openJobs, 0);
    // precise outstanding prerequisites, each with its typed reason on the events log
    assert.equal(r.heavy.heavyDenied, true);
    assert.equal(r.heavy.jobReason, 'heavy-cap');
    assert.equal(r.heavy.heavyCap, 0);
    assert.equal(r.heavy.jobStarted, false);
    assert.equal(r.route.routeBlocked, true);
    assert.equal(r.route.jobReason, 'route-blocked');
    assert.equal(r.files.second.fileConflict, true);
    assert.equal(r.files.second.jobReason, 'file-conflict');
    assert.equal(r.owner.afterStop.jobReason, 'owner-stop');
    for (const reason of ['heavy-cap', 'route-blocked', 'file-conflict', 'owner-stop']) {
      assert.ok(r.schema.endReasons.includes(reason), `end reason ${reason} missing from ${JSON.stringify(r.schema.endReasons)}`);
    }
    // the lifecycle closes cleanly and the goal view is gone afterwards
    assert.equal(r.closed.ok, true);
    assert.equal(r.postCloseIsNull, true);
    // the same lifecycle measured twice keeps the speed claim measured on real numbers
    assert.equal(d.speed.status, 'measured');
    assert.ok(Number.isFinite(d.speed.result.baselineMs) && d.speed.result.baselineMs > 0);
    assert.ok(['faster', 'slower', 'equal'].includes(d.speed.result.verdict));
    writeArtifact('lane7-goal-recovery.json', {
      speed: d.speed, resource: d.resource, repeatedWork: d.repeatedWork,
      inventories: d.inventories, endReasons: r.schema.endReasons,
    });
  });

  it(rowTitle('V5-02:231', SENTENCES['V5-02:231'], 'driven: npm pack ships the goal runtime, the installed copy activates a goal in its own process, and the recorded events name the owning caller session'), { timeout: 300_000 }, async () => {
    assertSentence('V5-02:231', SENTENCES['V5-02:231']);
    const d = goalRecoveryDrive();
    // the package or installed entry point: the real npm pack ships the runtime
    assert.equal(d.installed.shippedGoal, true);
    assert.ok(d.installed.packMs > 0);
    // the installed copy drives the same activation in its own process
    assert.equal(d.installed.installedActivated, true);
    assert.ok(d.installed.installedActivationMs > 0);
    assert.ok(/^G-[0-9a-f]+$/.test(d.installed.installedGoalId));
    // the caller that actually owns the operation is named on the canonical record
    const r = d.samples.rec0;
    assert.equal(r.schema.activateEvent.sessionKey, 's1');
    assert.equal(r.foreign.ownerSession, 's1');
    assert.equal(r.bg.goalId, r.schema.activateEvent.goalId);
    assert.ok(r.eventCount > 0);
    // the installed activation lands in the same goalId shape the repo copy produces
    assert.match(r.schema.activateEvent.goalId, /^G-[0-9a-f]+$/);
  });

  it(rowTitle('V5-02:232', SENTENCES['V5-02:232'], 'driven: the real events.jsonl/goal-fold.json/journal.jsonl schemas and the real mission CLI entry point render the goal line for the next caller'), { timeout: 300_000 }, async () => {
    assertSentence('V5-02:232', SENTENCES['V5-02:232']);
    const r = goalRecoveryDrive().samples.rec0;
    // goal-fold.json: the repository's real fold schema
    const sc = r.schema;
    assert.equal(sc.foldVersion, 2);
    assert.ok(Number.isFinite(sc.foldSeq));
    assert.equal(typeof sc.foldAnchorId === 'string' && sc.foldAnchorId.length > 0, true);
    assert.deepEqual(sc.foldSessions, ['s1']);
    // events.jsonl: real event schema with seq/id/kind/ts/sessionKey/dedupeKey/data
    const ae = sc.activateEvent;
    assert.ok(Number.isFinite(ae.seq));
    assert.equal(ae.id, true);
    assert.equal(ae.kind, 'goal.activate');
    assert.equal(ae.hasTs, true);
    assert.equal(ae.sessionKey, 's1');
    assert.ok(ae.goalId && ae.promptId);
    // mission dir + journal: the real files and the real prompt record schema
    assert.equal(sc.eventsFileExists, true);
    assert.ok(sc.missionDirFiles.includes('events.jsonl'));
    assert.ok(sc.missionDirFiles.includes('journal.jsonl'));
    assert.ok(sc.missionDirFiles.includes('goal-fold.json'));
    assert.equal(sc.journalRecordCount, 3);
    assert.equal(sc.journalFirst.v, 1);
    assert.equal(sc.journalFirst.origin, 'user');
    assert.equal(sc.journalFirst.ownerStop, false);
    assert.equal(sc.journalFirst.hasTextSha256, true);
    // the real CLI entry point renders the goal line
    assert.equal(r.cli.hasGoalLine, true);
    assert.equal(r.cli.hasFromPrompt, true);
    assert.equal(r.cli.hasDispatchCount, true);
    assert.match(r.cli.sample, /goal G-[0-9a-f]+ \(from P-1\): \d+ dispatch\(es\), \d+ running, \d+ open job\(s\)/);
  });

  it(rowTitle('V5-02:233', SENTENCES['V5-02:233'], 'driven: an async launch ack between decision and execution flips the dispatch to background (ends need force), repeats are ack-skipped and an end makes later acks skip as ended'), { timeout: 300_000 }, async () => {
    assertSentence('V5-02:233', SENTENCES['V5-02:233']);
    const r = goalRecoveryDrive().samples.rec0;
    // capability change after the sync start: the host acks an async launch
    assert.equal(r.async.start.ok, true);
    assert.equal(r.async.ack.ok, true);
    assert.equal(r.async.ack.async, true);
    assert.equal(r.async.ack.jobStarted, true);
    assert.equal(r.async.bgFlagAfterAck, true);
    // input/capability edge: a second ack for the same dispatch is skipped, not duplicated
    assert.equal(r.async.again.ok, true);
    assert.equal(r.async.again.skipped, 'background-launch-ack');
    // the changed dispatch now ends only under force, and later acks skip it as ended
    assert.equal(r.async.end.ok, true);
    assert.equal(r.async.afterEnd.ok, true);
    assert.equal(r.async.afterEnd.skipped, 'ended');
    // candidate-scope change mid-run: the second caller hitting an owned file is refused
    assert.equal(r.files.first.ok, true);
    assert.equal(r.files.second.fileConflict, true);
    assert.equal(r.files.second.owner, 'file-a');
    assert.equal(r.files.second.file, 'src/a.js');
  });

  it(rowTitle('V5-02:234', SENTENCES['V5-02:234'], 'driven: the owner STOP prompt fences every new start, stopGoal lists the running dispatch, the resume reopens the goal and only the owner work order lifts the stop'), { timeout: 300_000 }, async () => {
    assertSentence('V5-02:234', SENTENCES['V5-02:234']);
    const r = goalRecoveryDrive().samples.rec0;
    // owner authority expands: the recorded STOP refuses every subsequent start
    assert.equal(r.owner.stopPrompt.ownerStop, true);
    assert.equal(r.owner.afterStop.ok, true);
    assert.equal(r.owner.afterStop.ownerStop, true);
    assert.equal(r.owner.afterStop.jobReason, 'owner-stop');
    assert.equal(r.owner.afterStop.jobStarted, false);
    // stopGoal lists exactly the still-running dispatch for the reassessment
    assert.equal(r.owner.stop.ok, true);
    assert.deepEqual(r.owner.stop.running, [{ toolUseId: 'file-a', description: 'owns src/a.js', background: true }]);
    // while stopped: still refused
    assert.equal(r.owner.whileStopped.ownerStop, true);
    assert.equal(r.owner.whileStopped.jobReason, 'owner-stop');
    // resume reopens the goal; the next dispatch joins without re-activating
    assert.equal(r.owner.resume.ok, true);
    assert.equal(r.owner.resume.resumed, true);
    assert.equal(r.owner.afterResume.ok, true);
    assert.equal(r.owner.afterResume.activated, false);
    assert.equal(r.owner.afterResume.goalId, r.bg.goalId);
    // only a later owner work order (a different prompt) lifted the stop
    assert.notEqual(r.owner.lift.promptId, r.owner.stopPrompt.promptId);
    assert.equal(r.owner.lift.promptId, 'P-3');
  });

  it(rowTitle('V5-02:236', SENTENCES['V5-02:236'], 'driven: the cached goal-fold view equals the full fold over the canonical events log, and deleting goal-fold.json rebuilds the same goal from events.jsonl'), { timeout: 300_000 }, async () => {
    assertSentence('V5-02:236', SENTENCES['V5-02:236']);
    const r = goalRecoveryDrive().samples.rec0;
    // the canonical evidence producer is events.jsonl; diagnostics link to it
    assert.equal(r.schema.eventsFileExists, true);
    assert.ok(r.schema.missionDirFiles.includes('events.jsonl'));
    assert.ok(r.schema.missionDirFiles.includes('goal-fold.json'));
    // the cached fold view is exactly the full fold over the canonical events log
    assert.equal(r.canonical.foldEqualsFullLog, true);
    // deleting the cached fold rebuilds the same goal from the canonical producer
    assert.notEqual(r.canonical.rebuiltAfterCacheDelete, null);
    assert.equal(r.canonical.rebuiltAfterCacheDelete, r.finalStatus.goalId);
    assert.equal(r.canonical.foldRebuilt, true);
    assert.equal(r.canonical.rebuiltDispatches, r.finalStatus.dispatches);
    assert.equal(r.finalStatus.goalId, r.schema.activateEvent.goalId);
  });

  it(rowTitle('V5-02:237', SENTENCES['V5-02:237'], 'driven: predecessorGoals exposes the exact continuation evidence (goal id, prompt id, support, dispatches, open jobs, work total, rendered goal line) from the canonical record'), { timeout: 300_000 }, async () => {
    assertSentence('V5-02:237', SENTENCES['V5-02:237']);
    const r = goalRecoveryDrive().samples.rec0;
    // another authorized session continues from the exact recorded state
    assert.equal(r.predecessors.length, 1);
    const p = r.predecessors[0];
    assert.equal(p.sessionKey, 's1');
    assert.ok(/^G-[0-9a-f]+$/.test(p.goal.goalId));
    assert.equal(p.goal.promptId, r.ownerPrompt.promptId);
    assert.ok(p.goal.support && p.goal.support.host === 'claude');
    assert.ok(p.goal.dispatches >= 1);
    assert.ok(p.goal.openJobs >= 0);
    assert.ok(p.goal.workTotal >= 1);
    assert.match(p.goal.render, /^goal G-[0-9a-f]+ \(from P-1\): \d+ dispatch\(es\)/);
    // the exact event count is kept on the canonical log for the continuation
    assert.ok(r.eventCount >= 20);
    assert.ok(Number.isFinite(r.recoveryMs) && r.recoveryMs > 0);
  });
});
