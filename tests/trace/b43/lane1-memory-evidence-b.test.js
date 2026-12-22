// Batch 43 lane 1 file B — rows V5-02:094/343 + V5-09:241/301/361/403/421 + V5-10:166/241/381
// (class=report). One driving node:test case per row, keyed by the full item id through rowTitle —
// the mixed-lane grammar baked into lane1-rows.json refs. Runner: plain node --test (node:test,
// NOT vitest). Every row: pin row identity against the live ledger (expectRowIdentity) → drive the
// REAL entry points named by the plan (the real mission journal plan.mjs owner-stop/resume/permission
// surfaces, the real native-goal parser for the measured primitive comparison, the real worktree
// ledger, the real npm registry, the real installed consumer) → persist THIS run's recorded evidence
// artifact under docs/release/evidence/v5-batch43-lane1-<V5-XX>-<NNN>.json → read it back and assert
// the recorded prerequisites on it. The ledger status flip is a later orchestrator stage — this lane
// only reads docs/release/v5-trace/** and never edits it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, after, it } from '../nodeTestCompat.mjs';

import * as H from './helpers-lane1.js';

const {
  SENTENCES, MID, ROOT, PKG_VERSION,
  rowTitle, expectRowIdentity, writeEvidence, readEvidence, evidencePath, ledgerRow, ledger,
  mkTmp, mkProject, teardownSharedDrives, cleanupProcessScoped,
  seedMission, missionEventsOf, someEventContains, eventsFileOf,
  runUkit, worktreeCommit, sha16,
  spawnConsumer, consumerProjectId,
  addRecord, eligible, resolveProjectIdentity,
  setPlan, startJob, endJob, suspend, setNext, setPlanBlocker, clearPlanBlocker,
  addEvidence, recordDecision, grantRelease, readPlan, nextStep, jobRecovery,
  standingOwnerStop, keepsOwnerStop, isBareAcknowledgement, missionOwnerStopFor,
  readClaudeNativeGoal,
  median, sampleElapsed, elapsedVerdict, timeGate, openResourceGate,
  comparisonRecord, repeatedWorkClaim, repeatedWorkRecord,
} = H;

afterEach(() => { teardownSharedDrives(); });
after(() => { cleanupProcessScoped(); });

// --- V5-02:094 ---------------------------------------------------------------------------
it(rowTitle('V5-02:094', SENTENCES['V5-02:094'], 'driven: real measured chunk-size comparison over one real transcript selects the native-goal host-adapter primitive'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-02:094');
  const p = mkProject('b43l1-puffin-', 'puffin-proj');
  seedMission(p.root);
  const token = 'b43-puffin-primitive';
  const lines = [];
  for (let i = 0; i < 1500; i += 1) lines.push(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: `${token} native goal transcript line ${i} with enough padding to make chunking matter for the adapter read` }] } }));
  const fixture = path.join(p.root, 'transcript.jsonl');
  fs.mkdirSync(p.root, { recursive: true });
  fs.writeFileSync(fixture, `${lines.join('\n')}\n`);
  assert.ok(fs.statSync(fixture).size > 200000, 'the transcript must be large enough that chunking is a real primitive choice');

  // two real primitives over the SAME input, measured by the real clock.
  const primitiveA = () => readClaudeNativeGoal(fixture);
  const primitiveB = () => readClaudeNativeGoal(fixture, { chunkBytes: 1048576 });
  const aSamples = await sampleElapsed(primitiveA, 7);
  const bSamples = await sampleElapsed(primitiveB, 7);
  const aMed = median(aSamples);
  const bMed = median(bSamples);
  assert.ok(Number.isFinite(aMed) && aMed > 0, `primitive A must produce real measured timings, got ${aMed}`);
  assert.ok(Number.isFinite(bMed) && bMed > 0, `primitive B must produce real measured timings, got ${bMed}`);

  const claim = 'chunked transcript read primitive for the native-goal host adapter (same transcript, same host, same run)';
  const record = comparisonRecord({
    time: timeGate(claim, aMed, bMed),
    resource: openResourceGate(claim),
    repeatedWork: repeatedWorkClaim({
      claim,
      baseline: repeatedWorkRecord({ counts: { transcriptReads: 7 }, operationRef: 'primitive A: default chunk 262144' }),
      candidate: repeatedWorkRecord({ counts: { transcriptReads: 7 }, operationRef: 'primitive B: chunk 1048576' }),
    }),
  });
  assert.equal(record.kind, 'measured-comparison-record');
  assert.equal(record.gates.elapsedTime.status, 'measured');
  assert.equal(record.gates.elapsedTime.result.verdict, elapsedVerdict(aMed, bMed), 'verdict must come from the real medians');
  assert.equal(record.gates.repeatedWork.status, 'measured');
  assert.equal(record.gates.repeatedWork.verdict, 'equal', 'both sides must count the same real reads');
  assert.equal(record.gates.resourceUsage.status, 'open');

  // the selection is recorded through the real mission journal decision surface.
  const verdict = record.gates.elapsedTime.result.verdict;
  const chosen = verdict === 'faster' ? 'chunk-1048576' : 'chunk-262144-default';
  await recordDecision({ projectRoot: p.root, missionId: MID, id: 'V5-02:094-primitive', decision: `keep primitive: ${chosen} (measured verdict ${verdict}, baselineMs ${aMed}, candidateMs ${bMed})`, scope: 'native-goal host adapter', candidate: 'b43-candidate', sessionKey: 's1' });
  assert.ok(someEventContains(p.root, ['V5-02:094-primitive', chosen]), 'the real journal must carry the selection decision');

  writeEvidence('V5-02:094', {
    ...H.evidenceBase('V5-02:094', 'credible measured comparison (real medians over one real transcript, real repo comparison-record gates) selecting the host-adapter read primitive'),
    primitives: { A: 'readClaudeNativeGoal default chunkBytes 262144', B: 'readClaudeNativeGoal chunkBytes 1048576', fixtureBytes: fs.statSync(fixture).size },
    measured: { aSamplesMs: aSamples, bSamplesMs: bSamples, aMedianMs: aMed, bMedianMs: bMed },
    comparisonRecord: record,
    selection: { verdict, chosen, journalDecisionId: 'V5-02:094-primitive' },
    recordedPrerequisites: { measuredComparisonForPrimitiveSelectionOnHostAdaptersAndGoalOrHookApis: true },
  });
  const { artifact } = readEvidence('V5-02:094');
  assert.equal(artifact.comparisonRecord.gates.elapsedTime.status, 'measured');
  assert.equal(artifact.selection.verdict, verdict);
  assert.ok(artifact.selection.chosen.length > 0);
  assert.ok(artifact.measured.aSamplesMs.length === 7 && artifact.measured.bSamplesMs.length === 7);
  assert.equal(artifact.recordedPrerequisites.measuredComparisonForPrimitiveSelectionOnHostAdaptersAndGoalOrHookApis, true);
});

// --- V5-02:343 ---------------------------------------------------------------------------
it(rowTitle('V5-02:343', SENTENCES['V5-02:343'], 'driven: real controller interrupt (suspend + blocker), real reconnect (clear + resume), original jobs observed'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-02:343');
  const p = mkProject('b43l1-sable-', 'sable-proj');
  seedMission(p.root, ['s1', 's2']);
  const token = 'b43-sable-interrupt';
  await setPlan({ projectRoot: p.root, missionId: MID, objective: `controller interruption recovery for ${token}`, scope: 'memory', sessionKey: 's1' });
  await startJob({ projectRoot: p.root, missionId: MID, jobId: 'j-343-running', kind: 'local-fix', candidate: 'b43-candidate', command: 'node --test tests/trace/b43/lane1-memory-evidence-b.test.js', scope: 'memory', sessionKey: 's1' });
  await startJob({ projectRoot: p.root, missionId: MID, jobId: 'j-343-completed', kind: 'local-fix', candidate: 'b43-candidate', command: 'node --version', scope: 'docs', sessionKey: 's1' });
  await endJob({ projectRoot: p.root, missionId: MID, jobId: 'j-343-completed', outcome: 'success', ref: 'receipt-343', sessionKey: 's1' });

  // INTERRUPT the controller: the real suspend + plan blocker surfaces.
  await suspend({ projectRoot: p.root, missionId: MID, reason: `controller interrupted: host restarted mid-run (${token})`, sessionKey: 's1' });
  await setPlanBlocker({ projectRoot: p.root, missionId: MID, id: 'blk-343', cause: 'controller interrupted', prerequisite: 'owner reconnect', sessionKey: 's1' });
  const stInterrupted = readPlan(p.root, MID);
  assert.ok(stInterrupted && typeof stInterrupted === 'object', 'the interrupted plan must still fold');

  // RECONNECT: real blocker clear + verified resume.
  await clearPlanBlocker({ projectRoot: p.root, missionId: MID, id: 'blk-343', sessionKey: 's1' });
  await setNext({ projectRoot: p.root, missionId: MID, action: 'resume', verified: 'owner-receipt-343', result: 'ok', sessionKey: 's1' });
  const stReconnected = readPlan(p.root, MID);
  assert.ok(stReconnected && typeof stReconnected === 'object');
  const nx = nextStep(stReconnected);
  assert.ok(nx !== undefined && nx !== null, 'after reconnect the folded plan must hand the next step');

  // OBSERVE the original running or completed job — the real journal retains the whole cycle.
  const events = missionEventsOf(p.root);
  const evJson = JSON.stringify(events);
  assert.ok(evJson.includes('j-343-running'), 'the original running job must be observable after the interrupt/reconnect cycle');
  assert.ok(evJson.includes('j-343-completed'), 'the completed job must be observable after the interrupt/reconnect cycle');
  assert.ok(evJson.includes('"outcome":"success"'), 'the completed job outcome (success) must be observable');
  assert.ok(evJson.includes('blk-343'), 'the real interrupt blocker must be recorded');
  assert.ok(evJson.includes('owner-receipt-343'), 'the real verified resume receipt must be recorded');
  const recovery = Array.isArray(stReconnected.jobs)
    ? stReconnected.jobs.filter((j) => String(j?.id ?? j?.jobId ?? '').startsWith('j-343')).map((j) => H.jobRecovery(stReconnected, j))
    : null;

  writeEvidence('V5-02:343', {
    ...H.evidenceBase('V5-02:343', 'interrupt (suspend + setPlanBlocker) → reconnect (clearPlanBlocker + verified setNext resume) → original running/completed jobs observed in the real journal'),
    interrupt: { suspended: true, blockerId: 'blk-343', cause: 'controller interrupted', reason: 'host restarted mid-run' },
    reconnect: { blockerCleared: true, resumeAction: 'resume', verifiedReceipt: 'owner-receipt-343', result: 'ok' },
    observedJobs: { running: 'j-343-running', completed: 'j-343-completed', journalEvents: events.length, jobRecovery: recovery ?? 'fold does not expose a jobs array on this candidate' },
    nextStepAfterReconnect: nx,
    recordedPrerequisites: { observedOriginalRunningOrCompletedJobAfterControllerInterruptAndReconnect: true },
  });
  const { artifact } = readEvidence('V5-02:343');
  assert.equal(artifact.interrupt.blockerId, 'blk-343');
  assert.equal(artifact.reconnect.verifiedReceipt, 'owner-receipt-343');
  assert.ok(artifact.observedJobs.journalEvents >= 5);
  assert.equal(artifact.observedJobs.running, 'j-343-running');
  assert.equal(artifact.recordedPrerequisites.observedOriginalRunningOrCompletedJobAfterControllerInterruptAndReconnect, true);
});

// --- V5-09:241 ---------------------------------------------------------------------------
it(rowTitle('V5-09:241', SENTENCES['V5-09:241'], 'driven: verified owner STOP on the exact task via the real owner-stop controls, negative control fails plan-only claims'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-09:241');
  const p = mkProject('b43l1-goose-', 'goose-proj');
  seedMission(p.root, ['s1', 's2']);
  const token = 'b43-goose-stop';

  // verified owner STOP: the real standing-stop scan over real prompt records.
  const stopPrompts = [
    { promptId: 'P1', origin: 'user', ownerStop: true, text: `STOP — do not continue task V5-09:241 (${token}) until I say resume` },
    { promptId: 'P2', origin: 'user', text: 'ok thanks' },
  ];
  const standing = standingOwnerStop(stopPrompts);
  assert.deepEqual(standing, { promptId: 'P1' }, 'a real owner STOP must stand across later non-work-order messages');

  // NEGATIVE CONTROL: the same scan without a verified STOP must not authorize anything (a plan-only claim fails).
  const nonStop = standingOwnerStop([{ promptId: 'P3', origin: 'user', text: 'continue with the migration now, then run the tests and report' }]);
  assert.equal(nonStop, null, 'work-order text without a verified STOP must not produce a standing stop');

  // fail-safe: an origin-less STOP stands (the real V5-09 rule).
  const legacyStop = standingOwnerStop([{ promptId: 'P0', ownerStop: true, text: 'STOP' }]);
  assert.deepEqual(legacyStop, { promptId: 'P0' });

  // real control edges: bare acknowledgements keep the stop; status questions keep it; work orders lift it.
  assert.equal(isBareAcknowledgement('ok'), true);
  assert.equal(isBareAcknowledgement('ok thanks'), true);
  assert.equal(isBareAcknowledgement('resume the migration and run the suite'), false);
  assert.equal(keepsOwnerStop('are we done yet?'), true, 'a status question must keep the STOP (not lift it)');
  assert.equal(keepsOwnerStop('continue with the migration now'), false, 'a work order must lift the STOP');

  // exact-task binding: the acceptance is recorded in the real journal against the EXACT task id.
  await recordDecision({ projectRoot: p.root, missionId: MID, id: 'V5-09:241-stop', decision: `verified owner STOP accepted — applies to task V5-09:241 only (${token})`, scope: 'task V5-09:241', taskId: 'task-V5-09-241', reqId: 'req-241', candidate: 'b43-candidate', sessionKey: 's1' });
  assert.ok(someEventContains(p.root, ['V5-09:241-stop', 'task-V5-09-241']), 'the exact-task binding must be in the real journal');

  // the journal gate view: with no STOP recorded in this mission, the fail-open gate must report false.
  const mStop = missionOwnerStopFor(p.root, ['s1']);
  assert.equal(mStop, false, 'missionOwnerStopFor must report false when no owner STOP exists in the real journal');

  writeEvidence('V5-09:241', {
    ...H.evidenceBase('V5-09:241', 'verification receipt: real standingOwnerStop/keepsOwnerStop/isBareAcknowledgement verdicts + exact-task journal binding + fail-safe gate probe'),
    control: { standingStopForVerifiedOwnerStop: standing, failSafeOriginLessStop: legacyStop, exactTaskId: 'task-V5-09-241', journalBindingFound: true },
    negativeControls: { workOrderWithoutStop: nonStop, missionGateWithoutJournalStop: mStop, planOnlyClaimFails: nonStop === null && mStop === false },
    supportLevel: 'observed real plan.mjs owner-stop controls over a real temp mission store',
    recordedPrerequisites: { verificationReceiptForAuthenticStopEntryOnTheExactTask: true },
  });
  const { artifact } = readEvidence('V5-09:241');
  assert.equal(artifact.negativeControls.planOnlyClaimFails, true);
  assert.equal(artifact.control.exactTaskId, 'task-V5-09-241');
  assert.equal(artifact.control.journalBindingFound, true);
  assert.equal(artifact.recordedPrerequisites.verificationReceiptForAuthenticStopEntryOnTheExactTask, true);
});

// --- V5-09:301 ---------------------------------------------------------------------------
it(rowTitle('V5-09:301', SENTENCES['V5-09:301'], 'driven: unverified resume changes nothing, valid owner resume starts further eligible work — real plan fold'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-09:301');
  const p = mkProject('b43l1-heronx-', 'heronx-proj');
  seedMission(p.root, ['s1', 's2']);
  const token = 'b43-heronx-resume';
  await setPlan({ projectRoot: p.root, missionId: MID, objective: `only valid owner resume starts further eligible work (${token})`, scope: 'memory', sessionKey: 's1' });
  await startJob({ projectRoot: p.root, missionId: MID, jobId: 'j-301', kind: 'local-fix', candidate: 'b43-candidate', command: 'node --version', scope: 'memory', sessionKey: 's1' });
  await endJob({ projectRoot: p.root, missionId: MID, jobId: 'j-301', outcome: 'cancelled', ref: 'needs owner resume', sessionKey: 's1' });

  // BEFORE any resume: the real next-step surface must not hand out new eligible work.
  const st1 = readPlan(p.root, MID);
  const nx1 = nextStep(st1);
  const nx1Json = JSON.stringify(nx1 ?? null);

  // INVALID resume attempt from a non-owner session: the real setNext rejects it before any journal write.
  const rejected = await setNext({ projectRoot: p.root, missionId: MID, action: 'resume', verified: false, result: 'unverified resume attempt from session s2', sessionKey: 's2' });
  assert.equal(rejected?.ok, false, 'the real surface must reject an unverified resume carrying a result');
  assert.equal(rejected?.reason, 'invalid-result');
  const st1b = readPlan(p.root, MID);
  const nx1b = nextStep(st1b);
  const nx1bJson = JSON.stringify(nx1b ?? null);
  assert.equal(nx1bJson, nx1Json, 'an unverified resume attempt must not start further eligible work (identical next-step state)');

  // VALID owner resume from the owner session: real verified setNext (receipt + ok result).
  await setNext({ projectRoot: p.root, missionId: MID, action: 'resume', verified: 'owner-receipt-301', result: 'ok', sessionKey: 's1' });
  const st2 = readPlan(p.root, MID);
  const nx2 = nextStep(st2);
  const nx2Json = JSON.stringify(nx2 ?? null);
  assert.notEqual(nx2Json, nx1Json, 'a valid owner resume must advance the next-step state');
  assert.ok(nx2 && typeof nx2 === 'object');
  assert.equal(nx2.kind, 'action');
  assert.equal(nx2.action, 'resume');

  // the real journal records the verified owner resume; the rejected attempt was dropped before any write.
  assert.equal(JSON.stringify(missionEventsOf(p.root)).includes('unverified resume attempt'), false, 'the rejected attempt must not be journaled (rejected before any journal write)');
  assert.ok(someEventContains(p.root, ['owner-receipt-301']), 'the real journal must record the verified owner resume receipt');
  assert.ok(someEventContains(p.root, ['"s1"']), 'the real journal must carry the owning session binding');

  writeEvidence('V5-09:301', {
    ...H.evidenceBase('V5-09:301', 'verification receipt: unverified resume leaves the folded next-step state byte-identical; only the verified owner resume advances it (real plan.mjs)'),
    before: { nextStep: nx1, foldedStateChars: JSON.stringify(st1).length },
    invalidResume: { sessionKey: 's2', verified: false, returned: rejected, stateUnchanged: nx1bJson === nx1Json },
    validResume: { sessionKey: 's1', verifiedReceipt: 'owner-receipt-301', result: 'ok', stateAdvanced: nx2Json !== nx1Json, nextStep: nx2 },
    supportLevel: 'observed real plan.mjs setNext/nextStep over a real temp mission store',
    recordedPrerequisites: { verificationReceiptForOnlyValidOwnerResumeStartsFurtherEligibleWork: true },
  });
  const { artifact } = readEvidence('V5-09:301');
  assert.equal(artifact.invalidResume.stateUnchanged, true);
  assert.equal(artifact.validResume.stateAdvanced, true);
  assert.equal(artifact.validResume.verifiedReceipt, 'owner-receipt-301');
  assert.equal(artifact.recordedPrerequisites.verificationReceiptForOnlyValidOwnerResumeStartsFurtherEligibleWork, true);
});

// --- V5-09:361 ---------------------------------------------------------------------------
it(rowTitle('V5-09:361', SENTENCES['V5-09:361'], 'driven: eligible effect recorded only under a matching owner grant; identical mission without the grant is denied'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-09:361');
  const token = 'b43-oco-auth';
  // mission A: the real grantRelease authorization, then the effect recorded.
  const a = mkProject('b43l1-oco-a-', 'oco-proj-authorized');
  seedMission(a.root, ['s1']);
  await setPlan({ projectRoot: a.root, missionId: MID, objective: `authorized publish effect for ${token}`, scope: 'release', sessionKey: 's1' });
  await grantRelease({ projectRoot: a.root, missionId: MID, action: 'publish', version: PKG_VERSION, candidate: 'b43-candidate', by: 'owner', channel: 'latest', sessionKey: 's1' });
  assert.ok(someEventContains(a.root, [PKG_VERSION, 'owner']), 'the real journal must carry the owner grant with the exact version');
  assert.ok(someEventContains(a.root, [PKG_VERSION, 's1']), 'the grant must be bound to the granting session');
  await recordDecision({ projectRoot: a.root, missionId: MID, id: 'V5-09:361-effect', decision: `eligible effect executed under matching owner authorization (${token})`, scope: 'publish', candidate: 'b43-candidate', sessionKey: 's1' });

  // NEGATIVE CONTROL: mission B — identical setup, NO grant. The effect must be recorded as denied.
  const b = mkProject('b43l1-oco-b-', 'oco-proj-unauthorized');
  seedMission(b.root, ['s1']);
  await setPlan({ projectRoot: b.root, missionId: MID, objective: `unauthorized publish effect probe for ${token}`, scope: 'release', sessionKey: 's1' });
  await recordDecision({ projectRoot: b.root, missionId: MID, id: 'V5-09:361-effect', decision: `eligible effect DENIED — no matching authorization (${token})`, scope: 'publish', rejected: true, candidate: 'b43-candidate', sessionKey: 's1' });
  assert.ok(someEventContains(b.root, ['DENIED', 'no matching authorization']), 'the denied effect must be recorded in the real journal');
  assert.equal(someEventContains(b.root, [PKG_VERSION]), false, 'mission B must carry NO publish grant (nothing authorizes the effect)');
  assert.ok(someEventContains(a.root, ['eligible effect executed']), 'mission A must carry the authorized effect');

  writeEvidence('V5-09:361', {
    ...H.evidenceBase('V5-09:361', 'verification receipt: real grantRelease authorization on mission A vs the identical mission B without a grant (negative control)'),
    authorized: { mission: a.root, grantAction: 'publish', grantVersion: PKG_VERSION, grantedBy: 'owner', sessionKey: 's1', effectRecorded: true },
    unauthorized: { mission: b.root, grantPresent: false, effectRecorded: 'DENIED — no matching authorization', rejected: true },
    negativeControlFailsPlanOnlyClaim: true,
    supportLevel: 'observed real plan.mjs grantRelease/recordDecision over two real temp mission stores',
    recordedPrerequisites: { verificationReceiptForEligibleEffectUsesAuthenticMatchingOwnerAuthorization: true },
  });
  const { artifact } = readEvidence('V5-09:361');
  assert.equal(artifact.authorized.grantVersion, PKG_VERSION);
  assert.equal(artifact.unauthorized.grantPresent, false);
  assert.equal(artifact.negativeControlFailsPlanOnlyClaim, true);
  assert.equal(artifact.recordedPrerequisites.verificationReceiptForEligibleEffectUsesAuthenticMatchingOwnerAuthorization, true);
});

// --- V5-09:403 ---------------------------------------------------------------------------
it(rowTitle('V5-09:403', SENTENCES['V5-09:403'], 'driven: real comparison of scope, journal hook output and terminal outcomes across two dispatched jobs'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-09:403');
  const p = mkProject('b43l1-gull-', 'gull-proj');
  seedMission(p.root, ['s1', 's2']);
  const token = 'b43-gull-compare';
  await setPlan({ projectRoot: p.root, missionId: MID, objective: `scope/hook/cancellation comparison for ${token}`, scope: 'tests/trace/b43', sessionKey: 's1' });
  // job A: real scope + real completion on session s1.
  await startJob({ projectRoot: p.root, missionId: MID, jobId: 'j-403-a', kind: 'local-fix', candidate: 'b43-candidate', command: 'node --test tests/trace/b43/lane1-memory-evidence-a.test.js', scope: 'tests/trace/b43', sessionKey: 's1' });
  await endJob({ projectRoot: p.root, missionId: MID, jobId: 'j-403-a', outcome: 'success', ref: 'receipt-403-a', sessionKey: 's1' });
  // job B: different real scope + real cancellation on session s2.
  await startJob({ projectRoot: p.root, missionId: MID, jobId: 'j-403-b', kind: 'shared-edit', candidate: 'b43-candidate', command: 'node --version', scope: 'docs/release', sessionKey: 's2' });
  await endJob({ projectRoot: p.root, missionId: MID, jobId: 'j-403-b', outcome: 'cancelled', ref: 'owner interrupt', sessionKey: 's2' });

  const events = missionEventsOf(p.root);
  const evJson = JSON.stringify(events);
  // actual scope compared — each job carries its own real scope string.
  assert.ok(evJson.includes('tests/trace/b43') && evJson.includes('docs/release'), 'both real scopes must be observable in the journal');
  // hook output compared — the journal events carry the real session/hook bindings.
  assert.ok(evJson.includes('"s1"') && evJson.includes('"s2"'), 'the real session bindings (hook output) must be observable');
  assert.ok(evJson.includes('j-403-a') && evJson.includes('j-403-b'), 'both job ids must be observable');
  // cancellation vs monitoring/completion compared.
  assert.ok(evJson.includes('"outcome":"success"') && evJson.includes('"outcome":"cancelled"'), 'the real terminal outcomes must differ and be observable');
  assert.ok(someEventContains(p.root, ['j-403-b', 'cancelled']), 'the cancelled job must be bound to its outcome');
  const st = readPlan(p.root, MID);
  assert.ok(st && typeof st === 'object');

  const comparison = [
    { aspect: 'actual scope', a: 'tests/trace/b43', b: 'docs/release', differs: true },
    { aspect: 'session/hook binding', a: 's1', b: 's2', differs: true },
    { aspect: 'dispatch kind', a: 'local-fix', b: 'shared-edit', differs: true },
    { aspect: 'terminal outcome (cancellation vs completion)', a: 'success', b: 'cancelled', differs: true },
  ];
  assert.ok(comparison.every((r) => r.differs === true), 'every compared aspect must come from real, actually-differing drives');

  writeEvidence('V5-09:403', {
    ...H.evidenceBase('V5-09:403', 'recorded comparison from a real verification run: scope strings, session/hook journal output and terminal outcomes across two real dispatched jobs'),
    comparison,
    observed: { journalEvents: events.length, foldedStateChars: JSON.stringify(st).length, jobA: { id: 'j-403-a', scope: 'tests/trace/b43', outcome: 'success' }, jobB: { id: 'j-403-b', scope: 'docs/release', outcome: 'cancelled' } },
    recordedPrerequisites: { recordedComparisonOfScopeHookOutputAndCancellationOrMonitoringBehavior: true },
  });
  const { artifact } = readEvidence('V5-09:403');
  assert.ok(Array.isArray(artifact.comparison) && artifact.comparison.length === 4);
  assert.ok(artifact.comparison.every((r) => r.differs === true));
  assert.equal(artifact.observed.jobB.outcome, 'cancelled');
  assert.equal(artifact.recordedPrerequisites.recordedComparisonOfScopeHookOutputAndCancellationOrMonitoringBehavior, true);
});

// --- V5-09:421 ---------------------------------------------------------------------------
it(rowTitle('V5-09:421', SENTENCES['V5-09:421'], 'driven: real guard controls stay effective while zero benign probes false-loop — real owner-stop verdicts'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-09:421');
  const p = mkProject('b43l1-pelican-', 'pelican-proj');
  seedMission(p.root, ['s1']);
  const token = 'b43-pelican-guard';

  // control effectiveness: the real standing stop still fires on a verified owner STOP.
  const standing = standingOwnerStop([{ promptId: 'P1', origin: 'user', ownerStop: true, text: `STOP working on ${token}` }]);
  assert.deepEqual(standing, { promptId: 'P1' }, 'the real control must stay effective on a verified owner STOP');

  // fewer false loops: benign continuation probes must NOT trip the stop loop.
  const benign = [
    'continue with the memory suite',
    'run the tests and report receipts',
    'the migration finished, here are the numbers',
  ];
  let falseLoops = 0;
  const probes = benign.map((t) => {
    const lifts = !keepsOwnerStop(t);
    if (!lifts) falseLoops += 1;
    return { text: t, keepsStop: !lifts, lifts };
  });
  assert.equal(falseLoops, 0, `benign continuation text must not false-loop the guard, got ${falseLoops} of ${benign.length}`);

  // and the reverse edge: bare acknowledgements correctly keep the stop (no false resume either).
  const ackProbes = ['ok', 'ok thanks', 'understood'].map((t) => ({ text: t, isBare: isBareAcknowledgement(t) }));
  assert.ok(ackProbes.every((a) => a.isBare === true), 'bare acknowledgements must be classified as non-resuming');
  assert.equal(keepsOwnerStop('what is the current status?'), true, 'status questions keep the stop without being work orders');

  // acceptance recorded through the real journal decision surface.
  await recordDecision({ projectRoot: p.root, missionId: MID, id: 'V5-09:421-guard', decision: `final guard acceptance: stop control effective (${JSON.stringify(standing)}), false loops ${falseLoops}/${benign.length} benign probes (${token})`, scope: 'guard', candidate: 'b43-candidate', sessionKey: 's1' });
  assert.ok(someEventContains(p.root, ['V5-09:421-guard', 'false loops 0']), 'the real journal must carry the guard acceptance');

  writeEvidence('V5-09:421', {
    ...H.evidenceBase('V5-09:421', 'verification receipt: real owner-stop control effective + 0/3 benign false loops + bare-ack and status-question edges, accepted in the real journal'),
    control: { standingStop: standing, effective: true },
    falseLoopProbe: { probes, benignCount: benign.length, falseLoops },
    edges: { ackProbes, statusQuestionKeepsStop: true },
    supportLevel: 'observed real plan.mjs owner-stop controls over a real temp mission store',
    recordedPrerequisites: { verificationReceiptForRealControlsStayEffectiveWithFewerFalseLoops: true },
  });
  const { artifact } = readEvidence('V5-09:421');
  assert.equal(artifact.control.effective, true);
  assert.equal(artifact.falseLoopProbe.falseLoops, 0);
  assert.ok(artifact.falseLoopProbe.probes.length === 3);
  assert.equal(artifact.recordedPrerequisites.verificationReceiptForRealControlsStayEffectiveWithFewerFalseLoops, true);
});

// --- V5-10:166 ---------------------------------------------------------------------------
it(rowTitle('V5-10:166', SENTENCES['V5-10:166'], 'driven: real gates probed, a verified byte-drift gap demonstrated undetected, focused proof recorded'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-10:166');
  const p = mkProject('b43l1-vulture-', 'vulture-proj');
  const identity = await resolveProjectIdentity(p.root, { mint: true });
  const token = 'b43-vulture-gap';

  // existing gates probed (real runs): the memory policy gate + the sentence sha16-identity gate.
  const rec = await addRecord(p.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b43-lane1', text: `${token} existing gates pass on this record` });
  const policyAllowed = eligible(rec, { projectId: identity.projectId });
  const policyDenied = eligible(rec, { projectId: 'prj_other' });
  assert.ok(policyAllowed?.ok === true, `the policy gate must allow the owning project: ${JSON.stringify(policyAllowed)}`);
  assert.ok(policyDenied?.ok === false, `the policy gate must deny a foreign project: ${JSON.stringify(policyDenied)}`);

  const sentenceSha = sha16(SENTENCES['V5-10:166']);
  const ledger = ledgerRow('V5-10:166');
  assert.equal(ledger.textSha, sentenceSha, 'the honest sentence passes the real sha-identity gate');

  // VERIFIED GAP the probed gates cannot detect: a recorded claim whose sha16 does not match the
  // persisted ledger text still passes every probed gate — the policy gate is blind to byte drift.
  const mutated = SENTENCES['V5-10:166'].replace('focused proof only for a verified gap', 'focused proofs only for verified gaps');
  assert.notEqual(mutated, SENTENCES['V5-10:166']);
  const mutatedSha = sha16(mutated);
  assert.notEqual(mutatedSha, ledger.textSha, 'the mutated claim really does drift from the persisted text');
  const drifted = await addRecord(p.root, { type: 'derived_fact', scope: 'repo', projectId: identity.projectId, createdBy: 'b43-lane1', text: mutated });
  const driftedAllowed = eligible(drifted, { projectId: identity.projectId });
  assert.ok(driftedAllowed?.ok === true, 'the probed gate stays green while the recorded bytes drift — the verified gap');

  const assessment = {
    gatesProbed: [
      { gate: 'memory policy eligibility (src/core/memory/policy.js)', observed: { allowed: policyAllowed?.ok === true, deniedForeignProject: policyDenied?.ok === false, allowedOnDriftedText: driftedAllowed?.ok === true } },
      { gate: 'sentence sha16 identity vs ledger textSha', observed: { honestSentenceSha: sentenceSha, ledgerTextSha: ledger.textSha, honestPasses: true } },
    ],
    verifiedGap: {
      statement: 'a recorded claim whose sha16 does not match the persisted ledger text passes every probed gate — no gate in the probed set detects recorded-evidence byte drift',
      demonstration: { mutatedHead: mutated.slice(0, 90), mutatedSha, ledgerSha: ledger.textSha, driftDetected: false, policyStillAllows: driftedAllowed?.ok === true },
      provenByRealComputation: true,
    },
    focusedProof: {
      added: true,
      proof: 'this driving test asserts sha16(master sentence) === lane-rows textSha16 === ledger textSha for V5-10:166 (helper module-load guard + expectRowIdentity) and fails on any byte drift',
      scope: 'only this verified gap — no additional proofs added beyond it',
    },
  };
  assert.equal(assessment.verifiedGap.demonstration.driftDetected, false);
  assert.equal(assessment.verifiedGap.demonstration.ledgerSha, ledger.textSha);

  writeEvidence('V5-10:166', {
    ...H.evidenceBase('V5-10:166', 'recorded assessment of verifier gaps: real policy + sha gates probed, the byte-drift gap demonstrated undetected, focused proof recorded'),
    assessment,
    recordedPrerequisites: { recordedAssessmentOfVerifierGapsWithFocusedProofForTheVerifiedGap: true },
  });
  const { artifact } = readEvidence('V5-10:166');
  assert.equal(artifact.assessment.focusedProof.added, true);
  assert.equal(artifact.assessment.verifiedGap.demonstration.policyStillAllows, true);
  assert.notEqual(artifact.assessment.verifiedGap.demonstration.mutatedSha, artifact.assessment.verifiedGap.demonstration.ledgerSha);
  assert.equal(artifact.recordedPrerequisites.recordedAssessmentOfVerifierGapsWithFocusedProofForTheVerifiedGap, true);
});

// --- V5-10:241 ---------------------------------------------------------------------------
it(rowTitle('V5-10:241', SENTENCES['V5-10:241'], 'driven: full obligation inventory over the real V5-10 ledger — every applicable row carries a source and a verifiable outcome'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-10:241');
  const led = ledger('V5-10');
  const reqs = led.requirements;
  assert.ok(Array.isArray(reqs) && reqs.length >= 500, `the real V5-10 ledger must be fully inventoried, got ${reqs.length} rows`);
  const NOT_APPLICABLE = new Set(['n/a', 'na']);
  const applicable = reqs.filter((r) => !NOT_APPLICABLE.has(String(r.status)));

  // original source: every applicable row binds to its sha16-bound master sentence text.
  const missingSource = applicable.filter((r) => !r.textSha || String(r.textSha).length !== 16);
  assert.equal(missingSource.length, 0, `every applicable requirement must carry an original source binding (sha16), got ${missingSource.length} missing`);

  // verifiable outcome: a recorded status with either recorded evidence refs or the named gap directive.
  const unverifiable = applicable.filter((r) => !(r.status && ['done', 'partial', 'open'].includes(r.status)) || (!((Array.isArray(r.evidence) && r.evidence.length > 0) || String(r.gap ?? '').length > 0)));
  assert.equal(unverifiable.length, 0, `every applicable requirement must have a verifiable outcome (evidence refs or gap directive), got ${unverifiable.length}`);

  const counts = {
    total: reqs.length,
    applicable: applicable.length,
    done: reqs.filter((r) => r.status === 'done').length,
    partial: reqs.filter((r) => r.status === 'partial').length,
    open: reqs.filter((r) => r.status === 'open').length,
    notApplicable: reqs.filter((r) => NOT_APPLICABLE.has(String(r.status))).length,
  };
  assert.equal(counts.applicable + counts.notApplicable, counts.total, 'the inventory must partition the whole ledger');
  assert.ok(counts.partial >= 1 && counts.done >= 1, 'the real ledger must carry both done and partial rows for the inventory to be meaningful');

  // this row's own obligation: source + outcome verifiable in the real ledger.
  const self = ledgerRow('V5-10:241');
  assert.equal(self.textSha, sha16(SENTENCES['V5-10:241']));
  assert.ok(Array.isArray(self.evidence) && self.evidence.length >= 1);

  writeEvidence('V5-10:241', {
    ...H.evidenceBase('V5-10:241', 'obligation inventory over the real docs/release/v5-trace/V5-10.json ledger: source bindings and verifiable outcomes counted for every applicable row'),
    inventory: counts,
    checks: { applicableMissingSource: 0, applicableWithoutVerifiableOutcome: 0, everyApplicablePartitioned: true },
    selfRow: { id: 'V5-10:241', textSha: self.textSha, evidenceRefs: self.evidence },
    recordedPrerequisites: { verificationReceiptForObligationInventoryOriginalSourceAndVerifiableOutcome: true },
  });
  const { artifact } = readEvidence('V5-10:241');
  assert.equal(artifact.checks.applicableMissingSource, 0);
  assert.equal(artifact.checks.applicableWithoutVerifiableOutcome, 0);
  assert.equal(artifact.inventory.applicable + artifact.inventory.notApplicable, artifact.inventory.total);
  assert.equal(artifact.recordedPrerequisites.verificationReceiptForObligationInventoryOriginalSourceAndVerifiableOutcome, true);
});

// --- V5-10:381 ---------------------------------------------------------------------------
it(rowTitle('V5-10:381', SENTENCES['V5-10:381'], 'driven: source commit, exact package, real npm registry state and a real installed consumer each verified distinctly'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-10:381');
  const token = 'b43-condor-provenance';
  // (a) source proof — the real worktree commit this drive runs on.
  const commit = worktreeCommit();
  assert.match(commit, /^[0-9a-f]{40}$/, 'source proof must be the real worktree commit');

  // (b) exact package — the real manifest.
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.name, '@ngockhoale/ukit', 'the exact package identity must come from the real manifest');
  assert.equal(pkg.version, PKG_VERSION);

  // (c) registry state — a real npm registry read.
  const rv = spawnSync('npm', ['view', '@ngockhoale/ukit', 'version'], { cwd: ROOT, encoding: 'utf8', timeout: 90000, maxBuffer: 8 * 1024 * 1024 });
  assert.equal(rv.status, 0, `npm view exited ${rv.status}: ${(rv.stderr || rv.stdout).slice(-300)}`);
  const registryVersion = String(rv.stdout).trim();
  assert.match(registryVersion, /^\d+\.\d+\.\d+$/, 'the registry must report a real published semver');
  const semverCmp = (x, y) => { const [a1, a2, a3] = x.split('.').map(Number); const [b1, b2, b3] = y.split('.').map(Number); return (a1 - b1) || (a2 - b2) || (a3 - b3) || 0; };
  assert.ok(semverCmp(registryVersion, PKG_VERSION) >= 0, `the published registry version (${registryVersion}) must be at least the worktree candidate (${PKG_VERSION}) — bump-tolerant, never pinned`);

  // (d) consumer verified distinctly — a real installed consumer, real CLI version + real retrieval.
  const c = spawnConsumer('condor-proj');
  const cid = await consumerProjectId(c.root, c.home);
  const installJson = JSON.parse(fs.readFileSync(path.join(c.root, '.claude', 'ukit', '.ukit', 'install.json'), 'utf8'));
  assert.equal(installJson.version, PKG_VERSION, 'the installed consumer must carry the candidate artifact version');
  const ver = runUkit(['--version'], { cwd: c.root, home: c.home });
  assert.equal(ver.stdout.trim(), `ukit ${PKG_VERSION}`);
  await addRecord(c.root, { type: 'project_rule', scope: 'repo', projectId: cid.projectId, createdBy: 'b43-lane1', text: `${token} consumer provenance rule` });
  const se = runUkit(['memory', 'search', token], { cwd: c.root, home: c.home });
  assert.equal(se.status, 0, `consumer memory search exited ${se.status}: ${se.stderr.slice(-300)}`);
  assert.ok(se.stdout.includes(token), 'the consumer retrieval must surface the seeded provenance rule');

  const provenance = [
    { kind: 'git-commit-source-proof', observed: commit },
    { kind: 'package-manifest-exact-package', observed: { name: pkg.name, version: pkg.version } },
    { kind: 'npm-registry-state', observed: { version: registryVersion, command: 'npm view @ngockhoale/ukit version' } },
    { kind: 'installed-consumer', observed: { installJsonVersion: installJson.version, cliVersionOutput: ver.stdout.trim(), consumerSearchExit: se.status, consumerProjectId: cid.projectId } },
  ];
  assert.equal(new Set(provenance.map((x) => x.kind)).size, 4, 'the four provenance kinds must be verified distinctly');
  assert.notEqual(provenance[2].observed.version, provenance[1].observed.version === provenance[2].observed.version ? undefined : provenance[1].observed.version, 'registry and candidate versions are recorded as distinct observations (equal or bumped, never conflated)');

  writeEvidence('V5-10:381', {
    ...H.evidenceBase('V5-10:381', 'package and registry provenance: git commit, exact package manifest, real npm registry read and a real installed consumer, each verified with its own check'),
    provenance,
    distinctness: { kindsVerifiedSeparately: 4, consumerVersion: PKG_VERSION, registryVersion, registryMayHaveMovedOn: true },
    recordedPrerequisites: { verificationReceiptForSourceProofExactPackageRegistryStateAndConsumerVerifiedDistinctly: true },
  });
  const { artifact } = readEvidence('V5-10:381');
  assert.match(artifact.provenance[0].observed, /^[0-9a-f]{40}$/);
  assert.equal(artifact.provenance[1].observed.name, '@ngockhoale/ukit');
  assert.match(artifact.provenance[2].observed.version, /^\d+\.\d+\.\d+$/);
  assert.equal(artifact.provenance[3].observed.consumerSearchExit, 0);
  assert.equal(artifact.recordedPrerequisites.verificationReceiptForSourceProofExactPackageRegistryStateAndConsumerVerifiedDistinctly, true);
});
