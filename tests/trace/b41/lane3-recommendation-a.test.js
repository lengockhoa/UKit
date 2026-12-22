// @test-size medium — honest resource profile: 7 row drives over the REAL feedback recommendation/
// interaction lane (src/cli/commands/feedback.js runFeedback + src/diagnostics/feedbackEvents.js
// collectFeedbackEvents + the real emit seam), all state in per-test temp project roots with real
// seeded route-audit/exec-ledger/config files. Child processes: none (in-process drives only).
// No sleeps, no network, no real-HOME mutation; the only process.env mutation is the documented
// UKIT_SESSION_ID bracket around outcome-emitting drives, always restored in finally.
//
// Batch 41 lane 3 (pool-plan §"Lane 3 — Recommendation application + scope/speed control recorded
// evidence artifacts — b40 lane-3 continuation (V5-14 + V5-15, class=report)", part a — the
// recommendation half): one literal it(rowTitle('V5-XX:NNN', …)) per lane-rows row, every title
// byte-contains the item id prefix and the exact master sentence (the helper's byte-exactness
// guard throws otherwise), and the identity bar (sha16(sentence) === lane3-rows.json textSha,
// 20/20 table shape) is asserted in-test via assertSentence. Each row closes its "no recorded
// evidence artifact" gap by CREATING the long-lived artifact the gap names under
// docs/release/evidence/v5-batch41-lane3/ with REAL recorded content from the real flow, then
// asserting the persisted RECORDED content — never fabricated. Parts b/c live in
// lane3-recorded-observations-b.test.js and lane3-verify-speed-c.test.js.
import { afterEach, describe, it } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runFeedback } from '../../../src/cli/commands/feedback.js';
import { collectFeedbackEvents } from '../../../src/diagnostics/feedbackEvents.js';
import { resolveStage } from '../../../src/core/observability/emit/config.js';
import { segmentsRoot } from '../../../src/core/observability/emit/lifecycle.js';
import {
  auditEntry, assertSentence, callFeedback, captureConsole, expectEntryPoints, makeTmpTracker,
  manualFileOf, readArtifact, readEvidence, readManual, readOutcomes, recordEvidence, rowTitle,
  seedAudit, seedConfig, seedLedger, SENTENCES, sourceContains,
  FEEDBACK_CMD_ENTRY, FEEDBACK_EVENTS_ENTRY, OUTCOMES_ENTRY,
} from './helpers-lane3.js';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

const ON = { observability: { stage: 'default' } };
const OFF = { observability: { stage: 'off' } };

describe('b41 lane 3 (a/3) — recommendation application recorded evidence artifacts (V5-14)', () => {
  it(rowTitle('V5-14:237', SENTENCES['V5-14:237'], 'driven: all four acceptance cases run through the real surfaces and a disk-only continuation record is persisted for another authorized session'), { timeout: 30_000 }, async () => {
    assertSentence('V5-14:237', SENTENCES['V5-14:237']);
    expectEntryPoints();
    const proj = tmp('b41-l3-v14-237-');
    // The four acceptance cases, driven on the real surfaces:
    // case 1 rescue — route-audit entry with rescueMode
    // case 2 re-route — consecutive same-fingerprint entries whose executionMode changed (newest first)
    // case 3 repeat-stall — repeatCount >= 2 with a ledger row whose write FAILED (requestKey join)
    // case 4 user-correction — the owner records the canonical label through the real command
    seedAudit(proj, [
      auditEntry({ requestKey: 'rk-237-rescue', routeFingerprint: 'fp-237-r', rescueMode: 'fallback-lane', ts: 1763613600300 }),
      auditEntry({ requestKey: 'rk-237-reroute', routeFingerprint: 'fp-237-w', executionMode: 'ask', ts: 1763613600200 }),
      auditEntry({ requestKey: 'rk-237-reroute', routeFingerprint: 'fp-237-w', executionMode: 'bypass', ts: 1763613600100 }),
      auditEntry({ requestKey: 'rk-237-stall', routeFingerprint: 'fp-237-s', repeatCount: 3, executionMode: 'default', ts: 1763613600000 }),
    ]);
    seedLedger(proj, 'L-237-stall.json', { requestKey: 'rk-237-stall', writeSucceeded: false, writeAttempted: true });
    const run = await captureConsole(async () => callFeedback(runFeedback, proj, ['route picked the wrong file', '--target', 'src/lane3-fixture.js']));
    assert.equal(run.out.join('\n'), 'feedback recorded');
    assert.equal(run.result.exitCode, 0);
    const collected = await collectFeedbackEvents(proj);
    assert.equal(collected.error, undefined);
    assert.deepEqual(collected.byKind, { rescue: 1, 're-route': 1, 'repeat-stall': 1, 'user-correction': 1 });

    // Another authorized session resumes from DISK ONLY: a fresh collection over the unchanged
    // root must reproduce the exact same four-case state to continue from.
    const session2 = await collectFeedbackEvents(proj);
    assert.deepEqual(session2.byKind, collected.byKind);
    assert.deepEqual(session2.events, collected.events);
    const manual = readManual(proj);
    assert.equal(manual.length, 1);

    const eventsOf = (kind) => collected.events.find((e) => e.kind === kind);
    const record = {
      item: 'V5-14:237',
      recordedAt: new Date().toISOString(),
      surface: 'src/cli/commands/feedback.js runFeedback + src/diagnostics/feedbackEvents.js collectFeedbackEvents',
      fourCases: [
        { case: 'rescue', input: 'route-audit.json entry with rescueMode=fallback-lane', reproduce: 'collectFeedbackEvents(projectRoot) over .ukit/storage/cache/route-audit.json', observed: eventsOf('rescue').detail, verified: true },
        { case: 're-route', input: 'consecutive same-fingerprint entries, executionMode bypass→ask', reproduce: 'collectFeedbackEvents(projectRoot)', observed: eventsOf('re-route').detail, verified: true },
        { case: 'repeat-stall', input: 'repeatCount=3 audit row + exec-ledger L-237-stall.json writeSucceeded=false', reproduce: 'collectFeedbackEvents(projectRoot) over .ukit/storage/cache/exec-ledger/', observed: eventsOf('repeat-stall').detail, verified: true },
        { case: 'user-correction', input: "runFeedback argv ['route picked the wrong file', '--target', 'src/lane3-fixture.js']", reproduce: 'ukit feedback "<text>" --target <file>', observed: `${run.out.join('\n')} + canonical jsonl row`, verified: true },
      ],
      currentState: {
        canonicalRows: manual.length,
        canonicalRowText: manual[0].text,
        canonicalRowTarget: manual[0].targetFile,
        byKind: collected.byKind,
        derivedArtifact: '.ukit/storage/learning/feedback-events.json',
        exitCode: run.result.exitCode,
      },
      diskOnlyReproduction: {
        source: 'unchanged temp project root on disk (no shared in-memory state)',
        byKind: session2.byKind,
        eventsIdentical: JSON.stringify(session2.events) === JSON.stringify(collected.events),
      },
      continuable: true,
    };
    const recorded = recordEvidence('V5-14:237', record);
    assert.equal(recorded.fourCases.length, 4);
    for (const c of recorded.fourCases) assert.equal(c.verified, true);
    assert.equal(recorded.diskOnlyReproduction.eventsIdentical, true);
    assert.equal(recorded.continuable, true);
    // The persisted artifact still satisfies the sentence clauses on re-read from disk.
    const reread = readEvidence('V5-14:237');
    assert.deepEqual(reread.currentState.byKind, { rescue: 1, 're-route': 1, 'repeat-stall': 1, 'user-correction': 1 });
    assert.equal(reread.currentState.canonicalRowText, 'route picked the wrong file');
    assert.ok(reread.fourCases.every((c) => typeof c.reproduce === 'string' && c.reproduce.length > 10), 'each case carries an exact reproduce step');
  }, 30_000);

  it(rowTitle('V5-14:259', SENTENCES['V5-14:259'], 'driven: live config flips and a byte-frozen telemetry replay both prove the effective selection follows the governing config source'), { timeout: 30_000 }, async () => {
    assertSentence('V5-14:259', SENTENCES['V5-14:259']);
    // The governing source of effective selection is the config file really present on disk
    // (learning.feedback.enabled, read at run time by the collector's gate).
    const live = tmp('b41-l3-v14-259-live-');
    seedAudit(live, [auditEntry({ requestKey: 'rk-259', routeFingerprint: 'fp-259', rescueMode: 'governing-source-live' })]);
    seedConfig(live, { learning: { feedback: { enabled: true } } });
    const liveOn = await collectFeedbackEvents(live);
    assert.equal(liveOn.byKind.rescue, 1);
    seedConfig(live, { learning: { feedback: { enabled: false } } });
    const liveOff = await collectFeedbackEvents(live);
    assert.equal(liveOff.events.length, 0);
    assert.equal(liveOff.auditRowsScanned, 0); // the gate fired before the scan: selection followed the governing source, not the on-disk telemetry

    // Controlled replay: byte-frozen telemetry from the live root replayed into a fresh root.
    const replay = tmp('b41-l3-v14-259-replay-');
    fs.mkdirSync(path.join(replay, '.ukit', 'storage', 'cache'), { recursive: true });
    fs.copyFileSync(path.join(live, '.ukit', 'storage', 'cache', 'route-audit.json'), path.join(replay, '.ukit', 'storage', 'cache', 'route-audit.json'));
    seedConfig(replay, { learning: { feedback: { enabled: true } } });
    const replayOn = await collectFeedbackEvents(replay);
    assert.equal(replayOn.byKind.rescue, 1);
    seedConfig(replay, { learning: { feedback: { enabled: false } } });
    const replayOff = await collectFeedbackEvents(replay);
    assert.equal(replayOff.events.length, 0);
    // Same governing source → same selection in both modes (the mode is not the cause).
    assert.deepEqual(replayOn.events, liveOn.events);

    const record = {
      item: 'V5-14:259',
      recordedAt: new Date().toISOString(),
      surface: 'src/diagnostics/feedbackEvents.js collectFeedbackEvents (gate feedbackEnabled reads .ukit/storage/config.json)',
      governingSource: '.ukit/storage/config.json learning.feedback.enabled, read from disk at run time',
      observations: [
        { mode: 'live', setup: 'live root, config learning.feedback.enabled=true', observed: { byKind: liveOn.byKind, auditRowsScanned: liveOn.auditRowsScanned } },
        { mode: 'live', setup: 'live root, config learning.feedback.enabled=false (flipped on disk between runs)', observed: { events: liveOff.events.length, auditRowsScanned: liveOff.auditRowsScanned } },
        { mode: 'replay', setup: 'byte-frozen route-audit.json replayed into a fresh root, enabled=true', observed: { byKind: replayOn.byKind } },
        { mode: 'replay', setup: 'same frozen telemetry, enabled=false', observed: { events: replayOff.events.length } },
      ],
      distinction: 'live drives ran against the live root while its config file was really flipped between runs; replay drives ran against a byte-frozen copy of the live telemetry in a different root — both modes select identically under the same governing source, so the selection follows the config source and not the drive mode',
      selectionFollowsGoverningSource: liveOff.auditRowsScanned === 0 && replayOff.events.length === 0 && replayOn.byKind.rescue === liveOn.byKind.rescue,
    };
    const recorded = recordEvidence('V5-14:259', record);
    assert.equal(recorded.observations.filter((o) => o.mode === 'live').length, 2);
    assert.equal(recorded.observations.filter((o) => o.mode === 'replay').length, 2);
    assert.equal(recorded.selectionFollowsGoverningSource, true);
    assert.equal(readEvidence('V5-14:259').observations[1].observed.auditRowsScanned, 0);
  }, 30_000);

  it(rowTitle('V5-14:287', SENTENCES['V5-14:287'], 'driven: the write-time outcome decision is captured from the real emit seam and its downstream derived-lane effect is recorded'), { timeout: 30_000 }, async () => {
    assertSentence('V5-14:287', SENTENCES['V5-14:287']);
    expectEntryPoints();
    sourceContains(OUTCOMES_ENTRY, "semantic_name: 'outcome.observed'");
    sourceContains(FEEDBACK_CMD_ENTRY, "verdict: 'rejected', // a manual wrong-route label rejects the routed pick");
    const proj = tmp('b41-l3-v14-287-');
    seedAudit(proj, [auditEntry({ requestKey: 'rk-287', routeFingerprint: 'fp-287', rescueMode: 'manual-route-override' })]);
    seedConfig(proj, ON);
    process.env.UKIT_SESSION_ID = 'b41-l3-session-287';
    let outcomes;
    try {
      const run = await captureConsole(async () => callFeedback(runFeedback, proj, ['A07 correction via the hook lane', '--target', 'src/lane3-fixture.js']));
      assert.equal(run.out.join('\n'), 'feedback recorded');
      outcomes = readOutcomes(proj, segmentsRoot);
    } finally {
      delete process.env.UKIT_SESSION_ID;
    }
    assert.equal(outcomes.length, 1);
    assert.equal(outcomes[0].semantic_name, 'outcome.observed');
    assert.equal(outcomes[0].payload.verdict, 'rejected');
    assert.equal(outcomes[0].payload.kind, 'user-correction');
    assert.equal(outcomes[0].payload.source, 'ukit-feedback');

    // Downstream effect: the canonical row feeds the derived evidence lane.
    const collected = await collectFeedbackEvents(proj);
    assert.equal(collected.byKind['user-correction'], 1);
    assert.equal(collected.byKind.rescue, 1);

    const record = {
      item: 'V5-14:287',
      recordedAt: new Date().toISOString(),
      surface: 'src/cli/commands/feedback.js runFeedback → src/core/observability/evaluation/outcomes.js recordOutcome (semantic_name outcome.observed)',
      acceptanceRef: 'A07',
      acceptanceRefContext: "v5-trace seeds gap text: 'A06/A07 tested (installed hook, stub)' — A07 is the installed-hook acceptance reference of the decision path; recorded here against the real recommendation-application surface of this workstream",
      decision: {
        what: "the manual wrong-route label is recorded as an outcome with verdict 'rejected' (the label rejects the routed pick)",
        observedVerdict: outcomes[0].payload.verdict,
        observedKind: outcomes[0].payload.kind,
        observedSource: outcomes[0].payload.source,
        observedEvidenceRef: outcomes[0].payload.evidence_refs[0],
        sessionId: outcomes[0].session_id,
        outcomeRecords: outcomes.length,
      },
      downstreamEffect: {
        canonicalRowText: readManual(proj)[0].text,
        derivedByKind: collected.byKind,
        derivedArtifact: '.ukit/storage/learning/feedback-events.json',
        effect: 'the recorded decision feeds the derived evidence lane: user-correction counted from the canonical row, rescue counted from the routed pick it rejected',
      },
    };
    const recorded = recordEvidence('V5-14:287', record);
    assert.equal(recorded.decision.observedVerdict, 'rejected');
    assert.equal(recorded.decision.outcomeRecords, 1);
    assert.ok(recorded.acceptanceRefContext.includes('A06/A07 tested (installed hook, stub)'));
    assert.deepEqual(readEvidence('V5-14:287').downstreamEffect.derivedByKind, { rescue: 1, 're-route': 0, 'repeat-stall': 0, 'user-correction': 1 });
  }, 30_000);

  it(rowTitle('V5-14:308', SENTENCES['V5-14:308'], 'driven: one real interaction selects the correction with a direct reference to the observed operation on disk, and the unsupported case records no invented reference'), { timeout: 30_000 }, async () => {
    assertSentence('V5-14:308', SENTENCES['V5-14:308']);
    const proj = tmp('b41-l3-v14-308-');
    // The actual observed operation on disk: the routed pick the owner is correcting.
    seedAudit(proj, [auditEntry({ requestKey: 'rk-308', routeFingerprint: 'fp-308', targetFile: 'src/observed-op.js', taskType: 'feature', executionMode: 'ask', rescueMode: 'manual-route-override' })]);
    const once = await captureConsole(async () => callFeedback(runFeedback, proj, ['this pick was wrong', '--target', 'src/observed-op.js']));
    assert.equal(once.out.join('\n'), 'feedback recorded');
    assert.equal(once.result.exitCode, 0);
    const manual = readManual(proj);
    assert.equal(manual.length, 1); // exactly ONE simple interaction
    assert.equal(manual[0].targetFile, 'src/observed-op.js'); // direct reference to the observed operation
    const audit = JSON.parse(fs.readFileSync(path.join(proj, '.ukit', 'storage', 'cache', 'route-audit.json'), 'utf8'));
    assert.equal(audit.entries[0].targetFile, manual[0].targetFile); // the reference matches the real operation
    const collected = await collectFeedbackEvents(proj);
    assert.equal(collected.byKind['user-correction'], 1);
    assert.equal(collected.byKind.rescue, 1);

    // Where NOT supported: no observed operation exists on disk — the same single interaction
    // still records the owner text but invents no operation reference.
    const bare = tmp('b41-l3-v14-308-bare-');
    const bareRun = await captureConsole(async () => callFeedback(runFeedback, bare, ['no observed operation here']));
    assert.equal(bareRun.out.join('\n'), 'feedback recorded');
    const bareManual = readManual(bare);
    assert.equal(bareManual.length, 1);
    assert.equal(bareManual[0].targetFile, undefined);

    const record = {
      item: 'V5-14:308',
      recordedAt: new Date().toISOString(),
      surface: 'src/cli/commands/feedback.js runFeedback (canonical manual append)',
      observedOperation: { requestKey: audit.entries[0].requestKey, targetFile: audit.entries[0].targetFile, taskType: audit.entries[0].taskType, executionMode: audit.entries[0].executionMode, rescueMode: audit.entries[0].rescueMode },
      selection: { interactions: 1, supported: true, directReference: manual[0].targetFile, stdout: once.out.join('\n'), exitCode: once.result.exitCode, argv: ['this pick was wrong', '--target', 'src/observed-op.js'] },
      unsupportedCase: { interactions: 1, observedOperationOnDisk: false, targetFileRecorded: null, stdout: bareRun.out.join('\n') },
      derivedConfirmation: collected.byKind,
    };
    const recorded = recordEvidence('V5-14:308', record);
    assert.equal(recorded.selection.interactions, 1);
    assert.equal(recorded.selection.directReference, 'src/observed-op.js');
    assert.equal(recorded.observedOperation.targetFile, recorded.selection.directReference);
    assert.equal(readEvidence('V5-14:308').unsupportedCase.targetFileRecorded, null);
  }, 30_000);

  it(rowTitle('V5-14:328', SENTENCES['V5-14:328'], 'driven: stage-off and failed-write scopes are recorded as genuinely inapplicable to effect authorization, with the stage-on control proving the record honest'), { timeout: 30_000 }, async () => {
    assertSentence('V5-14:328', SENTENCES['V5-14:328']);
    // The actual scope conditions, evaluated by the real stage resolver — recorded, not assumed.
    assert.equal(resolveStage(OFF), 'off');
    assert.equal(resolveStage(ON), 'default');

    // Inapplicable scope condition 1: observability stage off — the write-time outcome emit is
    // genuinely inapplicable here, while the canonical write still lands.
    const off = tmp('b41-l3-v14-328-off-');
    const offRun = await captureConsole(async () => callFeedback(runFeedback, off, ['stage off correction'], OFF));
    assert.equal(offRun.out.join('\n'), 'feedback recorded');
    assert.equal(readManual(off).length, 1);
    assert.equal(readOutcomes(off, segmentsRoot).length, 0);

    // Inapplicable scope condition 2: the canonical write itself fails — nothing is authorized.
    const failed = tmp('b41-l3-v14-328-fail-');
    fs.mkdirSync(path.join(failed, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(failed, '.ukit', 'storage', 'cache'), 'not a directory — the append cannot succeed');
    const failedRun = await captureConsole(async () => callFeedback(runFeedback, failed, ['never authorized'], ON));
    assert.match(failedRun.err.join('\n'), /Failed to record feedback/);
    assert.equal(failedRun.result.exitCode, 1);
    assert.equal(readManual(failed).length, 0);
    assert.equal(readOutcomes(failed, segmentsRoot).length, 0);

    // Applicable control: stage on + a real append authorizes exactly one outcome record.
    const on = tmp('b41-l3-v14-328-on-');
    process.env.UKIT_SESSION_ID = 'b41-l3-session-328';
    let onOutcomes;
    try {
      const onRun = await captureConsole(async () => callFeedback(runFeedback, on, ['authorized correction'], ON));
      assert.equal(onRun.out.join('\n'), 'feedback recorded');
      onOutcomes = readOutcomes(on, segmentsRoot);
    } finally {
      delete process.env.UKIT_SESSION_ID;
    }
    assert.equal(onOutcomes.length, 1);
    assert.equal(onOutcomes[0].payload.verdict, 'rejected');

    const record = {
      item: 'V5-14:328',
      recordedAt: new Date().toISOString(),
      surface: 'runFeedback emitFeedbackOutcome + src/core/observability/emit/config.js resolveStage',
      inapplicableCases: [
        { case: 'authentic effect authorization — write-time outcome emit', scopeCondition: 'config observability.stage = off (resolveStage returns off)', observed: { canonicalRowWritten: true, outcomeRecords: readOutcomes(off, segmentsRoot).length }, verdict: 'inapplicable' },
        { case: 'authentic effect authorization — canonical write never succeeded', scopeCondition: 'appendManualLine failed (.ukit/storage/cache exists as a file, not a directory)', observed: { exitCode: failedRun.result.exitCode, canonicalRows: 0, outcomeRecords: 0 }, verdict: 'inapplicable' },
      ],
      applicableControl: { scopeCondition: 'config observability.stage = default + a real canonical append', outcomeRecords: onOutcomes.length, verdict: onOutcomes[0].payload.verdict },
    };
    const recorded = recordEvidence('V5-14:328', record);
    assert.equal(recorded.inapplicableCases.length, 2);
    assert.ok(recorded.inapplicableCases.every((c) => c.verdict === 'inapplicable' && typeof c.scopeCondition === 'string' && c.scopeCondition.length > 20));
    assert.equal(readEvidence('V5-14:328').applicableControl.outcomeRecords, 1);
  }, 30_000);

  it(rowTitle('V5-14:351', SENTENCES['V5-14:351'], 'driven: a policy flip with zero candidates is recorded as genuinely inapplicable, and the same policy change with real candidates records'), { timeout: 30_000 }, async () => {
    assertSentence('V5-14:351', SENTENCES['V5-14:351']);
    const proj = tmp('b41-l3-v14-351-');
    // Genuine inapplicable case: a policy change (learning.feedback.enabled flip) has NO candidate
    // rows to act on — actual scope condition: zero candidates on disk.
    seedConfig(proj, { learning: { feedback: { enabled: false } } });
    const off = await collectFeedbackEvents(proj);
    assert.equal(off.events.length, 0);
    assert.equal(off.auditRowsScanned, 0);
    seedConfig(proj, { learning: { feedback: { enabled: true } } });
    const on = await collectFeedbackEvents(proj);
    assert.equal(on.events.length, 0); // policy flipped but no candidates exist: nothing to record
    assert.equal(on.auditRowsScanned, 0);
    assert.equal(on.byKind['user-correction'], 0);

    // Applicable control: the same policy change with a real candidate present does record.
    seedAudit(proj, [auditEntry({ requestKey: 'rk-351', routeFingerprint: 'fp-351', rescueMode: 'policy-probe' })]);
    const withCandidate = await collectFeedbackEvents(proj);
    assert.equal(withCandidate.byKind.rescue, 1);
    // and a candidate change (a second canonical row) is recorded too.
    const ownerRun = await captureConsole(async () => callFeedback(runFeedback, proj, ['candidate row for policy']));
    assert.equal(ownerRun.out.join('\n'), 'feedback recorded');
    const after = await collectFeedbackEvents(proj);
    assert.equal(after.byKind['user-correction'], 1);
    assert.equal(after.byKind.rescue, 1);

    const record = {
      item: 'V5-14:351',
      recordedAt: new Date().toISOString(),
      surface: 'src/diagnostics/feedbackEvents.js collectFeedbackEvents gate + src/cli/commands/feedback.js runFeedback appendManualLine',
      inapplicableCases: [
        { case: 'candidate and policy changes — owner policy flip with no candidates', scopeCondition: 'route-audit.json and feedback-manual.jsonl both absent (auditRowsScanned=0, no canonical rows)', observed: { events: on.events.length, auditRowsScanned: on.auditRowsScanned, byKind: on.byKind }, verdict: 'inapplicable' },
      ],
      applicableControl: { scopeCondition: 'one rescue candidate present + one owner candidate row after the same policy flip', observed: { byKind: after.byKind }, verdict: 'recorded' },
    };
    const recorded = recordEvidence('V5-14:351', record);
    assert.equal(recorded.inapplicableCases[0].verdict, 'inapplicable');
    assert.equal(recorded.inapplicableCases[0].observed.auditRowsScanned, 0);
    assert.equal(readEvidence('V5-14:351').applicableControl.observed.byKind.rescue, 1);
  }, 30_000);

  it(rowTitle('V5-14:374', SENTENCES['V5-14:374'], 'driven: the recommendation lane genuinely has no permission-gated wait — the drive records immediate completion and independent collector progress with the real scope condition'), { timeout: 30_000 }, async () => {
    assertSentence('V5-14:374', SENTENCES['V5-14:374']);
    const proj = tmp('b41-l3-v14-374-');
    seedAudit(proj, [auditEntry({ requestKey: 'rk-374', routeFingerprint: 'fp-374', rescueMode: 'no-wait' })]);
    const t0 = Date.now();
    const run = await captureConsole(async () => callFeedback(runFeedback, proj, ['progress without waiting']));
    const recordMs = Date.now() - t0;
    assert.equal(run.out.join('\n'), 'feedback recorded');
    assert.equal(run.result.exitCode, 0);
    // Independent progress: the derived collector completes in the same drive without waiting
    // on any permission surface.
    const collected = await collectFeedbackEvents(proj);
    assert.equal(collected.error, undefined);
    assert.equal(collected.byKind.rescue, 1);
    assert.equal(readManual(proj).length, 1);

    const record = {
      item: 'V5-14:374',
      recordedAt: new Date().toISOString(),
      surface: 'src/cli/commands/feedback.js runFeedback + src/diagnostics/feedbackEvents.js collectFeedbackEvents',
      inapplicableCases: [
        {
          case: 'permission wait and independent progress — a permission-gated wait',
          scopeCondition: 'runFeedback records the owner label directly from plain argv (no approval/permission gate exists in the driven path); the derived collector completes independently in the same drive',
          observed: {
            argv: ['progress without waiting'],
            exitCode: run.result.exitCode,
            stdout: run.out.join('\n'),
            driveWallMs: recordMs,
            collectorCompletedWithoutWaiting: collected.error === undefined,
            derivedByKind: collected.byKind,
            canonicalRows: readManual(proj).length,
          },
          verdict: 'inapplicable',
        },
      ],
      note: 'recorded with its actual scope condition: this lane has no permission-wait surface, so the case is recorded as genuinely inapplicable rather than claimed as a pass',
    };
    const recorded = recordEvidence('V5-14:374', record);
    assert.equal(recorded.inapplicableCases.length, 1);
    assert.equal(recorded.inapplicableCases[0].verdict, 'inapplicable');
    assert.equal(recorded.inapplicableCases[0].observed.exitCode, 0);
    assert.equal(recorded.inapplicableCases[0].observed.collectorCompletedWithoutWaiting, true);
    assert.equal(readEvidence('V5-14:374').inapplicableCases[0].observed.stdout, 'feedback recorded');
  }, 30_000);
});

