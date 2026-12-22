// b47 lane3 — rows 11-20 (owner canonical state, authority precedence, STOP entry/propagation/
// late results/resume/dev-only applicability/no-progress recovery + dispatch records).
// Drives the real mission runtime (goals, controller leases, owner STOP, closure) and the
// real dispatch-record JSONL store in temp dirs/HOMEs.
import { it, after } from '../nodeTestCompat.mjs';
import {
  SENTENCES, rowTitle, must, teardownLane3Drives, writeRowArtifact, fsArtifactCheck,
  goalMod, stopDrive, closureDrive, recordDrive, decideDrive, gatewayDrive,
} from './helpers-lane3.js';

after(() => { teardownLane3Drives(); });

// V5-03:129 — owner keeps canonical state; other roles contribute scoped evidence
it(rowTitle('V5-03:129', SENTENCES['V5-03:129'], 'driven: real graph ownership — contributor evidence preserves canonical requirement text, frozen acceptance criteria and owner-only verified transitions'), { timeout: 300_000 }, async () => {
  const cl = await closureDrive();
  const v = cl.v;
  must(v.closable.total === 1 && v.closable.satisfied === 1, `owner canonical requirement set (${JSON.stringify(v.closable)})`);
  must(v.closable.prohibitionNotLive === true, 'restriction requirements must stay out of the live canonical set');
  must(v.evidenceAccepted === true, 'scoped contributor evidence must be accepted through the real recordEvidence path');
  must(v.contrib.acBefore === 'x.js verified' && v.contrib.acAfter === 'x.js verified', `contributor must not rewrite canonical AC text (${JSON.stringify(v.contrib)})`);
  must(v.contrib.reqTextBefore === v.contrib.reqTextAfter, 'contributor evidence must leave canonical requirement text unchanged');
  must(v.contrib.setStatusVerifiedFalse === true, 'setTaskStatus(verified) must be refused — verified transitions go through evidence only');
  must(v.freshProofAccepted === true, 'fresh owner-run proof must be accepted');
});

// V5-03:173 — reassess verification/release decisions when they expand callers, behavior or owner authority
it(rowTitle('V5-03:173', SENTENCES['V5-03:173'], 'driven: real staleness escalation — environment change, revision-changed recovery, receipt provenance binding and the release gate'), { timeout: 300_000 }, async () => {
  const cl = await closureDrive();
  const v = cl.v;
  must(v.stale.verdict === 'not-closable' && v.stale.staleIds.includes(cl.ids.r), `environment change must stale the closure (${JSON.stringify(v.stale)})`);
  must(v.restored.verdict === 'closable' && v.restored.auditOutcome === 'satisfied', `restored state must re-close (${JSON.stringify(v.restored)})`);
  must(v.recovery.recoveryCount >= 1 && v.recovery.provenRevision === 1 && v.recovery.currentRevision === 2, `revision-changed recovery ${JSON.stringify(v.recovery)}`);
  must(v.unboundRep.verdict === 'not-closable' && v.unboundRep.unverifiedReason === 'receipt-without-run-proof', `unbound receipt ${JSON.stringify(v.unboundRep)}`);
  must(v.releaseGate.releaseCode === 'release-receipt-missing' && v.releaseGate.releaseRequirement === cl.ids.r4, `release gate ${JSON.stringify(v.releaseGate)}`);
  const st = await stopDrive();
  must(st.v.dvFresh.valid === false && st.v.dvFresh.reasons.includes('task-revised'), `revision must reopen decision validity (${JSON.stringify(st.v.dvFresh)})`);
  must(st.v.dvCandidateChanged.valid === false && st.v.dvCandidateChanged.reasons.includes('candidate-changed'), `candidate-changed ${JSON.stringify(st.v.dvCandidateChanged)}`);
  must(st.v.dvTaskRevised.reasons.includes('task-revised'), `task-revised ${JSON.stringify(st.v.dvTaskRevised)}`);
  must(st.v.dvTaskCancelled.cancelApplied === true && st.v.dvTaskCancelled.taskStatus === 'cancelled' && st.v.dvTaskCancelled.reasons.includes('candidate-changed'), `cancelled task leaves the open graph and its decision stays stale (${JSON.stringify(st.v.dvTaskCancelled)})`);
  must(st.v.dvRequirementNotLive.valid === false && st.v.dvRequirementNotLive.reasons.includes('requirement-not-live'), `superseded requirement must invalidate the decision (${JSON.stringify(st.v.dvRequirementNotLive)})`);
});

// V5-03:261 — [Verify Authority precedence] exact source at the claimed support level
it(rowTitle('V5-03:261', SENTENCES['V5-03:261'], 'driven: exact authority labels proven from the real chain — gateway sources, controller holder, owner STOP prompt and native-goal fallback reason'), { timeout: 300_000 }, async () => {
  const st = await stopDrive();
  const v = st.v;
  must(v.goalStatusBefore.support.mode === 'ukit-continuation' && v.goalStatusBefore.support.continuationOwner === 'ukit-executor' && v.goalStatusBefore.support.fallbackReason === 'native-goal-not-probed', `exact support source labels (${JSON.stringify(v.goalStatusBefore.support)})`);
  must(v.controller.owner === 'S1' && v.controller.held === true, `controller holder source (${JSON.stringify(v.controller)})`);
  must(v.controller.foreignRefused && v.controller.foreignHolder.owner === 'S1', `foreign dispatch authority (${JSON.stringify(v.controller)})`);
  must(v.ownerStop.stopPromptId != null, `owner STOP bound to a real prompt id (${JSON.stringify(v.ownerStop)})`);
  must(v.ownerStop.ownerTrueAtStop === true, 'missionOwnerStopFor must read the bound session');
  const gw = await gatewayDrive();
  must(gw.v.defaultUrl.source === 'default' && gw.v.envSource.source === 'env' && gw.v.gatewayFileSource.source === 'gatewayDecision-json' && gw.v.configJsonSource.source === 'ukit-config-json', `exact gateway authority labels (${JSON.stringify(gw.v)})`);
  must(gw.v.status.apiKeySource === 'gatewayDecision-json' && gw.v.status.scheme === 'auth-token', `exact key authority (${JSON.stringify(gw.v.status)})`);
  const native = goalMod.goalSupport('omp', { available: true, verified: true, operation: 'goal-set', state: { status: 'active' } });
  must(native.mode === 'native' && native.continuationOwner === 'host-native-goal' && native.operation === 'goal-set', `native goal support labels (${JSON.stringify(native)})`);
  must(JSON.stringify(native.limits) === JSON.stringify(['ukit-never-sets-or-clears-the-native-goal', 'native-met-is-not-ukit-closure', 'native-state-read-at-activation-and-claude-stop']), `native limits (${JSON.stringify(native.limits)})`);
});

// V5-03:421 — correct effects with fewer avoidable decisions and interventions
it(rowTitle('V5-03:421', SENTENCES['V5-03:421'], 'driven: measured decision/interaction economy — zero-contact deterministic routing, deduped replay, settle-only-provably-dead reconcile, folding record store'), { timeout: 300_000 }, async () => {
  const dec = await decideDrive();
  must(dec.v.passthroughContacts === 0, 'deterministic routing must spend zero gateway contacts');
  must(dec.v.contacts === 1 && dec.v.unregistered.contacts === 0, `inferred routing contacts (${dec.v.contacts}/${dec.v.unregistered.contacts})`);
  must(dec.v.missingValidAnswer && dec.v.invalidAnswer, 'invalid gateway answers must not trigger retries');
  const st = await stopDrive();
  must(st.v.replay.dispatchRowsForT2 === 1, `replayed dispatch must not append a second row (${st.v.replay.dispatchRowsForT2})`);
  must(st.v.reconcile.sh1Settled === true && st.v.reconcile.sh2LeftRunning === true, `reconcile must settle only provably-dead jobs (${JSON.stringify(st.v.reconcile)})`);
  must(st.v.planJobs.jobs.filter((j) => ['dispatch-t1', 'bash-sh-1', 'bash-sh-2'].includes(j.jobId)).every((j) => j.status === 'cancelled'), `stop-attributed plan outcomes (${JSON.stringify(st.v.planJobs.jobs)})`);
  const rec = await recordDrive();
  must(rec.v.roundtrip.fileNeverRewritten === true && rec.v.roundtrip.rawLines === 3, `record store must fold observations without rewriting history (${JSON.stringify(rec.v.roundtrip)})`);
  must(rec.v.roundtrip.observedFolded === 0 && rec.v.roundtrip.rk1Observed === 'gpt-6-luna', `observed rows must fold onto the latest dispatch (${JSON.stringify(rec.v.roundtrip)})`);
  must(rec.v.missingTranscript.observedModel === 'UNKNOWN', `missing transcript must record UNKNOWN (${JSON.stringify(rec.v.missingTranscript)})`);
  const file = writeRowArtifact('V5-03:421', { surface: 'src/decision/runtimeDecide.js + mission/goal.mjs + runtime/dispatch-record.mjs', drive: 'decision/interaction economy measurement', measured: { contacts: { deterministic: dec.v.passthroughContacts, inferred: dec.v.contacts, unregistered: dec.v.unregistered.contacts }, replay: st.v.replay, reconcile: st.v.reconcile, records: rec.v.roundtrip } });
  must(fsArtifactCheck(file), 'artifact must exist on disk');
});

// V5-09:041 — [Implement Authentic STOP entry] owner control path, native hooks, task runtime
it(rowTitle('V5-09:041', SENTENCES['V5-09:041'], 'driven: real STOP entry — owner prompt binds the mission, goal activates with recorded support, and owner STOP kills a live dispatch attempt'), { timeout: 300_000 }, async () => {
  const st = await stopDrive();
  const v = st.v;
  must(v.ownerStop.ownerTrueAtStop === true, `STOP prompt must bind the mission owner control path (${JSON.stringify(v.ownerStop)})`);
  must(v.t1.ok === true && v.t1.goalActivated === true, `goal activation through dispatchStart (${JSON.stringify(v.t1)})`);
  must(v.goalStatusBefore.support.mode === 'ukit-continuation' && v.goalStatusBefore.support.fallbackReason === 'native-goal-not-probed', `task runtime support (${JSON.stringify(v.goalStatusBefore.support)})`);
  must(v.t4OwnerStop.ownerStop === true && v.t4OwnerStop.jobStarted === false && v.t4OwnerStop.jobReason === 'owner-stop', `dispatch under standing STOP (${JSON.stringify(v.t4OwnerStop)})`);
  must(v.t4Recorded.status === 'killed' && v.t4Recorded.endReason === 'owner-stop', `killed dispatch record (${JSON.stringify(v.t4Recorded)})`);
  must(v.goalStatusStopped.stoppedCheckpoint === true && v.goalStatusStopped.runningStopRequested === true, `durable STOP state in goal status (${JSON.stringify(v.goalStatusStopped)})`);
  const native = goalMod.goalSupport('omp', null);
  must(native.mode === 'ukit-continuation' && native.continuationOwner === 'ukit-executor' && native.operation === 'dispatchStart', `unprobed native hook falls back to ukit continuation (${JSON.stringify(native)})`);
});

// V5-09:061 — [Implement Propagation to owned branches] scheduler, review, background operations
it(rowTitle('V5-09:061', SENTENCES['V5-09:061'], 'driven: real propagation — background dispatch jobs, async launch ack, stale-dispatch detection across revision bumps and fenced scheduler entry'), { timeout: 300_000 }, async () => {
  const st = await stopDrive();
  const v = st.v;
  must(v.t1.jobStarted === true, `background dispatch must start a tracked job (${JSON.stringify(v.t1)})`);
  must(v.asynced.async === true && v.asynced.jobStarted === true, `dispatchAsync launch ack (${JSON.stringify(v.asynced)})`);
  must(v.jobs.sh1.started === true && v.jobs.sh2.started === true, `jobStart tracked both operations (${JSON.stringify(v.jobs)})`);
  must(v.stale.count >= 1 && v.stale.launchedRevision === 1 && v.stale.currentRevision === 2, `stale dispatches after revision bump (${JSON.stringify(v.stale)})`);
  must(v.controller.fencedDispatch.ok === false && v.controller.fencedDispatch.controllerHeld === true, `fenced scheduler entry under a foreign controller (${JSON.stringify(v.controller)})`);
  must(v.stop.runningBgFlagged === true && v.stop.runningCount === 3, `stop must propagate to all running branches (${JSON.stringify(v.stop)})`);
  must(v.goalStatusStopped.dispatchCount === 4, `stop-rejected dispatch recorded in the branch list (${v.goalStatusStopped.dispatchCount})`);
  must(v.planJobs.t3Exists === true && v.planJobs.sh1Exists === true && v.planJobs.sh2Exists === true, `plan jobs for background ops (${JSON.stringify(v.planJobs)})`);
});

// V5-09:081 — [Implement Late results and observed effects] ownership + reconciliation
it(rowTitle('V5-09:081', SENTENCES['V5-09:081'], 'driven: late result attribution to the launching owner, observed-model join in the real JSONL store and reconciliation that keeps unknown jobs live'), { timeout: 300_000 }, async () => {
  const st = await stopDrive();
  const v = st.v;
  must(v.lateAttribution.ownerSession === 'S1' && v.lateAttribution.endedBy === 'S2', `late jobEnd must attribute to the launching owner (${JSON.stringify(v.lateAttribution)})`);
  must(v.planJobs.jobs.find((j) => j.jobId === 'bash-sh-2')?.status === 'cancelled' && v.planJobs.jobs.find((j) => j.jobId === 'bash-sh-2')?.reported === 'success', `late result of a stop-requested job lands cancelled while reporting success (${JSON.stringify(v.planJobs.jobs)})`);
  must(v.reconcile.sh1Settled === true && v.reconcile.sh1EndedAfter === true, `dead child reconciled (${JSON.stringify(v.reconcile)})`);
  must(v.reconcile.sh2LeftRunning === true, 'unknown-liveness jobs must stay running until proven dead');
  must(v.t2End.ackSkipped === 'background-launch-ack' && v.t2End.ok === true && v.t2End.status === 'completed' && v.t2End.stopRequested === true, `genuine late completion kept under stop request (${JSON.stringify(v.t2End)})`);
  must(v.t1End.skipped === 'background-launch-ack' && v.t1End.forcedOk === true, `background launch-ack vs forced end (${JSON.stringify(v.t1End)})`);
  must(v.planJobs.t1Reported === 'success' && v.planJobs.jobs.find((j) => j.jobId === 'dispatch-t1')?.status === 'cancelled', `plan job outcome vs reported (${JSON.stringify(v.planJobs)})`);
  const rec = await recordDrive();
  must(rec.v.roundtrip.rk1Observed === 'gpt-6-luna' && rec.v.roundtrip.rk2Observed === 'claude-sonnet', `observed effects join the right dispatch row (${JSON.stringify(rec.v.roundtrip)})`);
  must(rec.v.audit.lane === 'handoff' && rec.v.audit.inlineNull === true && rec.v.audit.noOrchNull === true, `audit-entry adapter (${JSON.stringify(rec.v.audit)})`);
  must(rec.v.auditWritten.wrote === true && rec.v.auditWritten.joined === 'gpt-6-luna', `audit records fold into the same store (${JSON.stringify(rec.v.auditWritten)})`);
});

// V5-09:101 — [Implement Explicit resume and migrations] durable STOP state, upgrade, current controller
it(rowTitle('V5-09:101', SENTENCES['V5-09:101'], 'driven: durable STOP across fold rebuilds, generation-fenced takeover, resume refusal that keeps the standing STOP durable, and a fresh goal id after close'), { timeout: 300_000 }, async () => {
  const st = await stopDrive();
  const v = st.v;
  must(v.fold.exists === true && v.foldRebuild.dispatchStatusesMatch === true && v.foldRebuild.foldRewritten === true, `fold rebuild from the event log (${JSON.stringify(v.foldRebuild)})`);
  must(v.controller.gen1 === 1 && v.controller.staleGenRefused === true, `generation fence on stale acquire (${JSON.stringify(v.controller)})`);
  must(v.takeover.tookOver === true && v.takeover.generation === 2 && v.takeover.owner === 'S2', `expired-lease takeover (${JSON.stringify(v.takeover)})`);
  must(v.resumeRefused.resumed === false && v.resumeRefused.stillStopped === true, `fenced resume must leave STOP state intact (${JSON.stringify(v.resumeRefused)})`);
  must(v.release.released === true && v.release.heldAfterRelease === true && v.release.activeAfterRelease === false, `controller release keeps the record with heartbeat 0 (${JSON.stringify(v.release)})`);
  must(v.resume.ok === true && v.resume.resumed === false && v.resume.stopCleared === false, `explicit resume cannot clear a standing owner STOP — it stays durable (${JSON.stringify(v.resume)})`);
  must(v.ownerStop.workOrderLifts === true && v.ownerStop.ownerFalseAfterLift === true, `owner work order lifts STOP (${JSON.stringify(v.ownerStop)})`);
  must(v.ownerStop.restopPromptId != null && v.ownerStop.ownerTrueAgain === true, 'a fresh STOP re-binds the standing stop');
  must(v.close.closed === true && v.close.goalIdChanged === true && v.close.stopSurvivesNewGoal === true, `close then new goal keeps durable STOP (${JSON.stringify(v.close)})`);
});

// V5-09:121 — [Implement Development-only applicability] completion evaluator + Playbook/master conditions
it(rowTitle('V5-09:121', SENTENCES['V5-09:121'], 'driven: real completion evaluator — dev-only proof closes, release intent opens gates, historic-only mentions stay non-blocking'), { timeout: 300_000 }, async () => {
  const cl = await closureDrive();
  const v = cl.v;
  must(v.closable.verdict === 'closable' && v.closable.status === 'ok', `dev-only work with real proof must be closable (${JSON.stringify(v.closable)})`);
  must(v.closable.auditOutcome === 'satisfied' && v.closable.auditKinds.includes('test'), `completion evaluator consumes the audit trail (${JSON.stringify(v.closable)})`);
  must(v.unboundRep.verdict === 'not-closable', 'unbound receipts must fail the evaluator');
  must(v.releaseGate.releaseCode === 'release-receipt-missing', `release intent must open the release gate (${JSON.stringify(v.releaseGate)})`);
  must(v.releaseGate.itemsMentionRelease === true, 'release requirement must surface in the blocking items');
  must(v.historic.applicable === false && v.historic.reason === 'historic-release-mention' && v.historic.requirement === cl.ids.r5, `historic-only release mention (${JSON.stringify(v.historic)})`);
  must(v.dropped.droppedIds.includes(cl.ids.r6) && v.dropped.droppedReason === 'deferred-without-reason', `deferred without reason is dropped (${JSON.stringify(v.dropped)})`);
  must(v.deferred.deferredIds.includes(cl.ids.r6) && v.deferred.droppedAfterReason.length === 0, `reasoned deferral keeps the requirement deferred without dropping (${JSON.stringify(v.deferred)})`);
  must(v.checkpoint.factMentionsVerified === true && v.checkpoint.factSrc.startsWith('test:'), `checkpoint facts carry evidence provenance (${JSON.stringify(v.checkpoint)})`);
  must(v.checkpointKeep.latestSeq === 6 && v.checkpointKeep.latestTrigger === 'test-6' && v.checkpointKeep.keepConstant === 5, `checkpoints keep the latest 5 (${JSON.stringify(v.checkpointKeep)})`);
});

// V5-09:141 — [Implement No-progress recovery] Stop-hook reentry + continuation owner
it(rowTitle('V5-09:141', SENTENCES['V5-09:141'], 'driven: real recovery — reconcile-only-dead, guarded reentry after refusal, explicit resume that cannot override a standing owner STOP, and STOP lifted only by owner work orders'), { timeout: 300_000 }, async () => {
  const st = await stopDrive();
  const v = st.v;
  must(v.reconcile.sh1Settled === true && v.reconcile.sh2LeftRunning === true, `Stop-hook reconcile settles only proven-dead work (${JSON.stringify(v.reconcile)})`);
  must(v.controller.fencedDispatch.ok === false && v.resumeRefused.resumed === false, `refused reentry must not corrupt state (${JSON.stringify(v.controller)})`);
  must(v.resume.resumed === false && v.resume.stopCleared === false, `explicit resume reentry keeps the standing owner STOP (${JSON.stringify(v.resume)})`);
  must(v.ownerStop.bareAckKeeps === true && v.ownerStop.questionKeeps === true && v.ownerStop.prohibitionKeeps === true, `non-work owner messages must keep STOP standing (${JSON.stringify(v.ownerStop)})`);
  must(v.ownerStop.workOrderLifts === true, `only an owner work order lifts STOP (${JSON.stringify(v.ownerStop)})`);
  must(v.close.stopSurvivesNewGoal === true, `STOP survives a closed-and-reopened goal (${JSON.stringify(v.close)})`);
  const cl = await closureDrive();
  must(cl.v.recovery.recoveryCount >= 1 && cl.v.recovery.steeredBy != null, `no-progress recovery records steering provenance (${JSON.stringify(cl.v.recovery)})`);
  must(cl.v.replayRefused.accepted === false && cl.v.replayRefused.rejection === 'replayed-stale-evidence', `stale replay refused on reentry (${JSON.stringify(cl.v.replayRefused)})`);
  must(cl.v.freshProofAccepted === true, 'fresh proof accepted after recovery');
});
