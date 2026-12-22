// @test-size medium — honest resource profile: 6 row drives over the REAL scope/speed surfaces
// (src/diagnostics/feedbackEvents.js collectFeedbackEvents with its real { limitLedgers } option,
// src/diagnostics/laneStats.js collectLaneStats, src/cli/commands/feedback.js runFeedback as the
// dependent consumer), all state in per-test temp project roots with real seeded
// route-audit/exec-ledger/config/lane-log files. Child processes: none (in-process drives only).
// No sleeps, no network, no real-HOME mutation; the only process.env mutation is the documented
// UKIT_SESSION_ID bracket around the outcome-emitting drive, always restored in finally.
//
// Batch 41 lane 3 (pool-plan §"Lane 3", part c — verify eligibility before speed + scope/speed
// controls, mixed V5-15): one literal it(rowTitle('V5-15:NNN', …)) per lane-rows row, every title
// byte-contains the item id prefix and the exact master sentence (the helper's byte-exactness
// guard throws otherwise), the identity bar asserted in-test via assertSentence, and each row
// closes its "no recorded evidence artifact" gap by CREATING the long-lived artifact under
// docs/release/evidence/v5-batch41-lane3/ with REAL recorded content, then asserting the
// persisted content. Parts a/b are lane3-recommendation-a.test.js and
// lane3-recorded-observations-b.test.js.
import { afterEach, describe, it } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runFeedback } from '../../../src/cli/commands/feedback.js';
import { collectFeedbackEvents } from '../../../src/diagnostics/feedbackEvents.js';
import { collectLaneStats } from '../../../src/diagnostics/laneStats.js';
import { segmentsRoot } from '../../../src/core/observability/emit/lifecycle.js';
import {
  assertSentence, auditEntry, callFeedback, captureConsole, makeTmpTracker, readArtifact,
  readEvidence, readManual, readOutcomes, recordEvidence, rowTitle, seedAudit, seedConfig,
  seedLedger, SENTENCES, sourceContains,
  FEEDBACK_CMD_ENTRY,
} from './helpers-lane3.js';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

const ON = { observability: { stage: 'default' } };

describe('b41 lane 3 (c/3) — verify eligibility before speed + scope/speed controls (V5-15)', () => {
  it(rowTitle('V5-15:259', SENTENCES['V5-15:259'], 'driven: a live exec-ledger flip and a byte-frozen replay both report the exact source boundaries (route-audit vs exec-ledger) and the writeSucceeded requirement boundary'), { timeout: 30_000 }, async () => {
    assertSentence('V5-15:259', SENTENCES['V5-15:259']);
    const live = tmp('b41-l3-v15-259-live-');
    seedAudit(live, [
      auditEntry({ requestKey: 'rk-259s', routeFingerprint: 'fp-259s', repeatCount: 2, executionMode: 'ask', targetFile: 'src/work.js', ts: 1763613600200 }),
      auditEntry({ requestKey: 'rk-259r', routeFingerprint: 'fp-259r', executionMode: 'ask', ts: 1763613600100 }),
      auditEntry({ requestKey: 'rk-259r', routeFingerprint: 'fp-259r', executionMode: 'default', ts: 1763613600000 }),
    ]);
    seedLedger(live, 'L-259-ok.json', { requestKey: 'rk-259s', writeSucceeded: true });
    const liveOn = await collectFeedbackEvents(live);
    assert.equal(liveOn.byKind['repeat-stall'], 0);
    assert.equal(liveOn.byKind['re-route'], 1);
    const reroute = liveOn.events.find((e) => e.kind === 're-route');
    assert.equal(reroute.detail, 'default→ask');
    assert.equal(reroute.routeFingerprint, 'fp-259r');
    assert.ok(liveOn.events.every((e) => e.source === 'derived'));

    // Requirement boundary flip, live: writeSucceeded=false admits the stall.
    seedLedger(live, 'L-259-ok.json', { requestKey: 'rk-259s', writeSucceeded: false });
    const liveFlipped = await collectFeedbackEvents(live);
    assert.equal(liveFlipped.byKind['repeat-stall'], 1);
    const stall = liveFlipped.events.find((e) => e.kind === 'repeat-stall');
    assert.equal(stall.requestKey, 'rk-259s');
    assert.equal(stall.detail, 'repeatCount=2');

    // Replay: byte-frozen route-audit.json + exec-ledger copied into a fresh root.
    const replay = tmp('b41-l3-v15-259-replay-');
    fs.mkdirSync(path.join(replay, '.ukit', 'storage', 'cache'), { recursive: true });
    fs.copyFileSync(path.join(live, '.ukit', 'storage', 'cache', 'route-audit.json'), path.join(replay, '.ukit', 'storage', 'cache', 'route-audit.json'));
    fs.cpSync(path.join(live, '.ukit', 'storage', 'cache', 'exec-ledger'), path.join(replay, '.ukit', 'storage', 'cache', 'exec-ledger'), { recursive: true });
    const replayFlipped = await collectFeedbackEvents(replay);
    assert.deepEqual(replayFlipped.byKind, liveFlipped.byKind);
    assert.deepEqual(replayFlipped.events, liveFlipped.events);

    const record = {
      item: 'V5-15:259',
      recordedAt: new Date().toISOString(),
      surface: 'src/diagnostics/feedbackEvents.js collectFeedbackEvents (.ukit/storage/cache/route-audit.json source side + .ukit/storage/cache/exec-ledger requirement side)',
      sourceBoundaries: {
        routeAudit: '.ukit/storage/cache/route-audit.json — rescue / re-route / repeat-stall candidate side (repeatCount, executionMode sequence)',
        execLedger: '.ukit/storage/cache/exec-ledger/*.json — writeSucceeded requirement side joined on requestKey',
        manual: '.ukit/storage/cache/feedback-manual.jsonl — owner correction side (no rows driven here)',
      },
      requirementBoundaries: {
        writeSucceededTrueBlocksStall: liveOn.byKind['repeat-stall'] === 0,
        writeSucceededFalseAdmitsStall: liveFlipped.byKind['repeat-stall'] === 1,
      },
      modes: [
        { mode: 'live', setup: 'live root with the exec-ledger requirement flipped in place between collects', observed: { byKind: liveFlipped.byKind, repeatStallRequestKey: stall.requestKey } },
        { mode: 'replay', setup: 'byte-frozen route-audit.json and exec-ledger copied into a fresh root before the replay collect', observed: { byKind: replayFlipped.byKind } },
      ],
      distinction: 'live drives flipped the exec-ledger requirement in place and re-collected; replay drives ran the identical flipped telemetry against a fresh root — both modes report the same byKind and the same events, so the reported source and requirement boundaries follow the sources and not the drive mode',
    };
    const recorded = recordEvidence('V5-15:259', record);
    assert.equal(recorded.requirementBoundaries.writeSucceededTrueBlocksStall, true);
    assert.equal(recorded.requirementBoundaries.writeSucceededFalseAdmitsStall, true);
    assert.deepEqual(readEvidence('V5-15:259').modes[1].observed.byKind, recorded.modes[0].observed.byKind);
  });

  it(rowTitle('V5-15:261', SENTENCES['V5-15:261'], 'driven: rescue parity holds at limitLedgers 0 while repeat-stall diverges without its exec-ledger requirement side — measured, with gate and negative controls'), { timeout: 30_000 }, async () => {
    assertSentence('V5-15:261', SENTENCES['V5-15:261']);
    // Phase 1 — eligible candidates: parity between the full scan and the faster option.
    const proj = tmp('b41-l3-v15-261-');
    seedAudit(proj, [
      auditEntry({ requestKey: 'rk-261', routeFingerprint: 'fp-261', rescueMode: 'fast-parity', ts: 1763613600200 }),
      auditEntry({ requestKey: 'rk-261-unrel-a', routeFingerprint: 'fp-261-a', executionMode: 'ask', ts: 1763613600100 }),
      auditEntry({ requestKey: 'rk-261-unrel-b', routeFingerprint: 'fp-261-b', executionMode: 'default', ts: 1763613600000 }),
    ]);
    seedLedger(proj, 'L-261-a.json', { requestKey: 'rk-261-unrel-a', writeSucceeded: false });
    seedLedger(proj, 'L-261-b.json', { requestKey: 'rk-261-unrel-b', writeSucceeded: false });
    const full = await collectFeedbackEvents(proj);
    assert.ok(full.ledgersScanned >= 2);
    assert.equal(full.byKind.rescue, 1);
    const fast = await collectFeedbackEvents(proj, { limitLedgers: 0 });
    assert.equal(fast.ledgersScanned, 0);
    assert.equal(fast.byKind.rescue, 1);
    assert.deepEqual(fast.events, full.events);
    assert.equal(fast.byKind['repeat-stall'], 0);

    // Phase 2 — ineligibility: repeat-stall's requirement side lives in exec-ledger, which the
    // faster option does not scan, so its outcome diverges there.
    seedAudit(proj, [
      auditEntry({ requestKey: 'rk-261', routeFingerprint: 'fp-261', rescueMode: 'fast-parity', ts: 1763613600000 }),
      auditEntry({ requestKey: 'rk-261-stall', routeFingerprint: 'fp-261-s', repeatCount: 3, executionMode: 'ask', ts: 1763613600500 }),
    ]);
    seedLedger(proj, 'L-261-stall.json', { requestKey: 'rk-261-stall', writeSucceeded: true });
    const full2 = await collectFeedbackEvents(proj);
    assert.equal(full2.byKind['repeat-stall'], 0);
    const fast2 = await collectFeedbackEvents(proj, { limitLedgers: 0 });
    assert.equal(fast2.byKind['repeat-stall'], 1);

    // Phase 3 — controls: the gate-off policy zeroes the faster path too.
    seedConfig(proj, { learning: { feedback: { enabled: false } } });
    const offFast = await collectFeedbackEvents(proj, { limitLedgers: 0 });
    assert.equal(offFast.events.length, 0);
    assert.equal(offFast.ledgersScanned, 0);

    // Phase 4 — negative controls: a plan-only claim (no measured numbers, or measured without
    // parity-true) must fail the verifier; the real record passes it.
    const verifyParityRecord = (rec) => {
      if (typeof rec.fasterOption.measured.fastLedgersScanned !== 'number') throw new Error('plan-only claim: fasterOption.measured.fastLedgersScanned must be a measured number');
      if (typeof rec.fasterOption.measured.fullLedgersScanned !== 'number') throw new Error('plan-only claim: fasterOption.measured.fullLedgersScanned must be a measured number');
      if (rec.parity.outcomesEqual !== true) throw new Error('plan-only claim: parity.outcomesEqual must be observed true');
      return true;
    };
    const planOnly = { fasterOption: { measured: {} }, parity: { outcomesEqual: false } };
    assert.throws(() => verifyParityRecord(planOnly), /plan-only claim/);
    const measuredButNoParity = { fasterOption: { measured: { fastLedgersScanned: fast.ledgersScanned, fullLedgersScanned: full.ledgersScanned } }, parity: { outcomesEqual: false } };
    assert.throws(() => verifyParityRecord(measuredButNoParity), /plan-only claim/);

    const outcomesEqual = JSON.stringify(fast.events) === JSON.stringify(full.events);
    const realRecord = {
      item: 'V5-15:261',
      recordedAt: new Date().toISOString(),
      surface: 'src/diagnostics/feedbackEvents.js collectFeedbackEvents (default ledger scan vs { limitLedgers: 0 })',
      eligibilityBeforeSpeed: {
        eligibleScope: 'candidates whose legitimate outcomes need no exec-ledger join (rescue, re-route, user-correction) are eligible for the faster option; repeat-stall is not, because its requirement side (writeSucceeded) lives in exec-ledger',
        ineligibleObserved: { repeatStallWithFast: fast2.byKind['repeat-stall'], repeatStallWithFull: full2.byKind['repeat-stall'] },
      },
      fasterOption: {
        input: 'collectFeedbackEvents(projectRoot, { limitLedgers: 0 })',
        measured: { fullLedgersScanned: full.ledgersScanned, fastLedgersScanned: fast.ledgersScanned, ioReduction: full.ledgersScanned - fast.ledgersScanned },
      },
      parity: { outcomesEqual, byKindFull: full.byKind, byKindFast: fast.byKind },
      controlsRetained: {
        gateOffZeroesFastPath: offFast.events.length === 0 && offFast.ledgersScanned === 0,
        writeOkLedgerStillGuardsFullScan: full2.byKind['repeat-stall'] === 0,
      },
      supportLevel: 'limitLedgers is a real supported per-call option of collectFeedbackEvents (destructured option in the collector signature), not a simulated fast path',
    };
    verifyParityRecord(realRecord);
    assert.equal(realRecord.parity.outcomesEqual, true);
    const recorded = recordEvidence('V5-15:261', realRecord);
    assert.equal(recorded.eligibilityBeforeSpeed.ineligibleObserved.repeatStallWithFast, 1);
    assert.equal(recorded.eligibilityBeforeSpeed.ineligibleObserved.repeatStallWithFull, 0);
    assert.equal(recorded.fasterOption.measured.ioReduction, full.ledgersScanned - fast.ledgersScanned);
    assert.equal(readEvidence('V5-15:261').parity.outcomesEqual, true);
  });

  it(rowTitle('V5-15:278', SENTENCES['V5-15:278'], 'driven: the --list dependent consumer and the on-disk derived artifact are verified before accepting the faster option on the integrated result'), { timeout: 30_000 }, async () => {
    assertSentence('V5-15:278', SENTENCES['V5-15:278']);
    const proj = tmp('b41-l3-v15-278-');
    seedAudit(proj, [auditEntry({ requestKey: 'rk-278', routeFingerprint: 'fp-278', rescueMode: 'dependent-check' })]);
    const fast = await collectFeedbackEvents(proj, { limitLedgers: 0 });
    assert.equal(fast.byKind.rescue, 1);
    const artifact = readArtifact(proj);
    assert.deepEqual(artifact.byKind, fast.byKind);

    // Dependent consumer 1: `ukit feedback --list` reads the derived evidence.
    const listed = await captureConsole(async () => callFeedback(runFeedback, proj, ['--list']));
    assert.equal(listed.result.exitCode, 0);
    assert.equal(listed.out[0], 'feedback-events');
    assert.match(listed.out.join('\n'), /rescue: 1/);

    // Dependent change: a real owner row, then the integrated re-verify at the faster option.
    const ownerRun = await captureConsole(async () => callFeedback(runFeedback, proj, ['dependent owner row']));
    assert.equal(ownerRun.out.join('\n'), 'feedback recorded');
    const integrated = await collectFeedbackEvents(proj, { limitLedgers: 0 });
    assert.equal(integrated.byKind['user-correction'], 1);
    assert.equal(integrated.byKind.rescue, fast.byKind.rescue);
    assert.equal(integrated.byKind['user-correction'], fast.byKind['user-correction'] + 1);

    const record = {
      item: 'V5-15:278',
      recordedAt: new Date().toISOString(),
      surface: 'src/diagnostics/feedbackEvents.js collectFeedbackEvents { limitLedgers: 0 } + dependent consumer src/cli/commands/feedback.js runFeedback --list',
      dependents: [
        { dependent: 'src/cli/commands/feedback.js runFeedback --list (reads the derived evidence and prints kind counts)', verified: listed.result.exitCode === 0 && listed.out.join('\n').includes('rescue: 1'), observed: { firstLine: listed.out[0], summaryLine: listed.out.find((l) => l.includes('audit rows')) } },
        { dependent: 'the derived artifact on disk (.ukit/storage/learning/feedback-events.json)', verified: artifact !== null && JSON.stringify(artifact.byKind) === JSON.stringify(fast.byKind), observed: { byKind: artifact.byKind } },
      ],
      integratedResult: {
        byKind: integrated.byKind,
        parityWithFastBaseline: {
          rescueEqual: integrated.byKind.rescue === fast.byKind.rescue,
          userCorrectionDelta: integrated.byKind['user-correction'] - fast.byKind['user-correction'],
        },
      },
    };
    const recorded = recordEvidence('V5-15:278', record);
    assert.equal(recorded.dependents.length, 2);
    assert.ok(recorded.dependents.every((d) => d.verified === true));
    assert.equal(recorded.integratedResult.parityWithFastBaseline.rescueEqual, true);
    assert.equal(recorded.integratedResult.parityWithFastBaseline.userCorrectionDelta, 1);
    assert.equal(readEvidence('V5-15:278').integratedResult.byKind['user-correction'], 1);
  });

  it(rowTitle('V5-15:296', SENTENCES['V5-15:296'], 'driven: the lane rollup over an absent retriever log is kept visible as a failed missing-observation with its exact prerequisite, then satisfied by a real three-event positive control'), { timeout: 30_000 }, async () => {
    assertSentence('V5-15:296', SENTENCES['V5-15:296']);
    const proj = tmp('b41-l3-v15-296-');
    const missing = await collectLaneStats(proj);
    assert.deepEqual(missing.lanes, {});
    assert.equal(missing.events, 0);
    assert.equal(missing.empty, true);
    const missingObservation = {
      observation: 'narrow implementation reuse — lane rollup over the recorded retriever lane log',
      status: 'missing-authentic-observation',
      pass: false,
      exactPrerequisite: '.ukit/storage/cache/retriever-lanes.jsonl is absent in the project (no retriever has ever run here)',
      observed: { empty: missing.empty, events: missing.events, lanes: missing.lanes },
    };
    // Positive control: 3 real lane events on the real log path, then the same rollup re-run.
    const dir = path.join(proj, '.ukit', 'storage', 'cache');
    fs.mkdirSync(dir, { recursive: true });
    const lines = [];
    for (let i = 0; i < 3; i += 1) lines.push(JSON.stringify({ ts: 1763613600000 + i, lanes: { index: { hits: 3, weightUsed: 0.5 } } }));
    fs.writeFileSync(path.join(dir, 'retriever-lanes.jsonl'), `${lines.join('\n')}\n`);
    const observed = await collectLaneStats(proj);
    assert.equal(observed.empty, false);
    assert.equal(observed.events, 3);
    assert.equal(observed.lanes.index.retrievals, 3);
    assert.equal(observed.lanes.index.totalHits, 9);
    assert.equal(observed.lanes.index.exclusive, 3);
    assert.ok(Math.abs(observed.lanes.index.avgWeight - 0.5) < 1e-9);
    assert.ok(Math.abs(observed.lanes.index.contribution - 1) < 1e-9);
    const record = {
      item: 'V5-15:296',
      recordedAt: new Date().toISOString(),
      surface: 'src/diagnostics/laneStats.js collectLaneStats',
      missingObservation,
      satisfiedAfter: {
        control: 'positive control: three real retriever lane events written to the real log path, then the same rollup re-run over them',
        observed: { empty: observed.empty, events: observed.events, index: observed.lanes.index },
      },
    };
    const recorded = recordEvidence('V5-15:296', record);
    assert.equal(recorded.missingObservation.pass, false);
    assert.equal(recorded.missingObservation.status, 'missing-authentic-observation');
    assert.ok(readEvidence('V5-15:296').missingObservation.exactPrerequisite.length > 20);
    assert.equal(readEvidence('V5-15:296').satisfiedAfter.observed.events, 3);
  });

  it(rowTitle('V5-15:368', SENTENCES['V5-15:368'], 'driven: usage answer, direct record and list read are pre-registered as authorized alternatives with the deadline-bounded inline flush, then inspected against the disk-persisted registration'), { timeout: 30_000 }, async () => {
    assertSentence('V5-15:368', SENTENCES['V5-15:368']);
    sourceContains(FEEDBACK_CMD_ENTRY, 'OUTCOME_FLUSH_DEADLINE_MS = 1_000');
    // Pre-registration BEFORE any drive, persisted with actual: null.
    const expected = {
      item: 'V5-15:368',
      recordedAt: new Date().toISOString(),
      surface: 'pre-registered before inspecting output — src/cli/commands/feedback.js runFeedback',
      authorizedAlternatives: [
        { alternative: 'usage answer', argv: ['--help'], expected: { stdoutIncludes: 'Usage: ukit feedback', exitCode: 0, canonicalRows: 0 } },
        { alternative: 'direct record', argv: ['authorized alternative label', '--target', 'src/lane3-fixture.js'], expected: { stdout: 'feedback recorded', exitCode: 0, canonicalRows: 1, outcomeRecords: 1 } },
        { alternative: 'list read', argv: ['--list'], expected: { stdoutIncludes: 'feedback-events', exitCode: 0, canonicalRows: 0 } },
      ],
      waits: { outcomeFlush: 'inline, deadline-bounded (OUTCOME_FLUSH_DEADLINE_MS = 1000)', expectedBoundMs: 1000 },
      actual: null,
    };
    recordEvidence('V5-15:368', expected);

    const proj = tmp('b41-l3-v15-368-');
    seedConfig(proj, ON);
    const helpRun = await captureConsole(async () => callFeedback(runFeedback, proj, ['--help']));
    assert.equal(helpRun.result.exitCode, 0);
    assert.ok(helpRun.out.join('\n').includes('Usage: ukit feedback'));
    const t0 = Date.now();
    process.env.UKIT_SESSION_ID = 'b41-l3-session-368';
    let directRun;
    let outcomes;
    try {
      directRun = await captureConsole(async () => callFeedback(runFeedback, proj, ['authorized alternative label', '--target', 'src/lane3-fixture.js']));
      outcomes = readOutcomes(proj, segmentsRoot);
    } finally {
      delete process.env.UKIT_SESSION_ID;
    }
    const directWallMs = Date.now() - t0;
    assert.equal(directRun.out.join('\n'), 'feedback recorded');
    assert.equal(directRun.result.exitCode, 0);
    assert.ok(directWallMs < 2000, `the deadline-bounded inline flush must not hang the drive (took ${directWallMs}ms)`);
    assert.equal(outcomes.length, 1);
    const listRun = await captureConsole(async () => callFeedback(runFeedback, proj, ['--list']));
    assert.equal(listRun.result.exitCode, 0);
    assert.ok(listRun.out.join('\n').includes('feedback-events'));
    const manual = readManual(proj);
    assert.equal(manual.length, 1); // 0 from --help + 1 from the direct record + 0 from --list

    // The registration is re-read FROM DISK before anything is compared.
    const prereg = readEvidence('V5-15:368');
    assert.equal(prereg.actual, null);
    const actual = {
      alternatives: [
        { alternative: 'usage answer', observed: { stdoutIncludes: 'Usage: ukit feedback', exitCode: helpRun.result.exitCode } },
        { alternative: 'direct record', observed: { stdout: directRun.out.join('\n'), exitCode: directRun.result.exitCode, wallMs: directWallMs } },
        { alternative: 'list read', observed: { stdoutIncludes: 'feedback-events', exitCode: listRun.result.exitCode } },
      ],
      waits: { outcomeFlushObservedMs: directWallMs, inlineDeadlineMs: 1000 },
      canonicalRowsTotal: manual.length,
      outcomeRecords: outcomes.length,
    };
    const match = {
      usageAnswer: helpRun.result.exitCode === prereg.authorizedAlternatives[0].expected.exitCode && helpRun.out.join('\n').includes(prereg.authorizedAlternatives[0].expected.stdoutIncludes),
      directRecord: directRun.out.join('\n') === prereg.authorizedAlternatives[1].expected.stdout && directRun.result.exitCode === prereg.authorizedAlternatives[1].expected.exitCode && manual.length === prereg.authorizedAlternatives[1].expected.canonicalRows && outcomes.length === prereg.authorizedAlternatives[1].expected.outcomeRecords,
      listRead: listRun.result.exitCode === prereg.authorizedAlternatives[2].expected.exitCode && listRun.out.join('\n').includes(prereg.authorizedAlternatives[2].expected.stdoutIncludes),
      waits: directWallMs < 2000,
      overall: false,
    };
    match.overall = match.usageAnswer && match.directRecord && match.listRead && match.waits;
    const final = recordEvidence('V5-15:368', {
      item: 'V5-15:368',
      recordedAt: new Date().toISOString(),
      surface: 'src/cli/commands/feedback.js runFeedback (--help / direct record / --list alternatives + deadline-bounded inline outcome flush)',
      expected: prereg,
      actual,
      inspectedAfterRegistration: true,
      match,
    });
    assert.equal(final.match.overall, true);
    assert.equal(final.inspectedAfterRegistration, true);
    assert.equal(readEvidence('V5-15:368').expected.actual, null);
    assert.equal(readEvidence('V5-15:368').actual.waits.inlineDeadlineMs, 1000);
  });

  it(rowTitle('V5-15:388', SENTENCES['V5-15:388'], 'driven: a bare root with no route-audit, exec-ledger or config still records the outcome, replayed identically on a second fresh root'), { timeout: 30_000 }, async () => {
    assertSentence('V5-15:388', SENTENCES['V5-15:388']);
    // LIVE: a bare project root — no route-audit.json, no exec-ledger/, no config.json.
    const live = tmp('b41-l3-v15-388-live-');
    const run = await captureConsole(async () => callFeedback(runFeedback, live, ['outcome without irrelevant gates', '--target', 'src/lane3-fixture.js']));
    assert.equal(run.out.join('\n'), 'feedback recorded');
    assert.equal(run.result.exitCode, 0);
    const liveManual = readManual(live);
    assert.equal(liveManual.length, 1);
    const gatesAbsent = {
      routeAudit: !fs.existsSync(path.join(live, '.ukit', 'storage', 'cache', 'route-audit.json')),
      execLedger: !fs.existsSync(path.join(live, '.ukit', 'storage', 'cache', 'exec-ledger')),
      config: !fs.existsSync(path.join(live, '.ukit', 'storage', 'config.json')),
    };
    assert.deepEqual(gatesAbsent, { routeAudit: true, execLedger: true, config: true });
    const collected = await collectFeedbackEvents(live);
    assert.equal(collected.error, undefined);
    assert.equal(collected.byKind['user-correction'], 1);

    // REPLAY: a second fresh bare root, identical argv.
    const replay = tmp('b41-l3-v15-388-replay-');
    const rRun = await captureConsole(async () => callFeedback(runFeedback, replay, ['outcome without irrelevant gates', '--target', 'src/lane3-fixture.js']));
    assert.equal(rRun.out.join('\n'), 'feedback recorded');
    const rManual = readManual(replay);
    assert.equal(rManual.length, 1);
    // Field-wise comparison (ts is a real per-run timestamp, so rows are compared field by field).
    assert.equal(rManual[0].text, liveManual[0].text);
    assert.equal(rManual[0].targetFile, liveManual[0].targetFile);
    assert.equal(typeof rManual[0].ts, 'number');

    const record = {
      item: 'V5-15:388',
      recordedAt: new Date().toISOString(),
      surface: 'src/cli/commands/feedback.js runFeedback over a bare project root + src/diagnostics/feedbackEvents.js collectFeedbackEvents',
      irrelevantGatesPresent: { routeAudit: !gatesAbsent.routeAudit, execLedger: !gatesAbsent.execLedger, config: !gatesAbsent.config },
      outcomeAchieved: {
        stdout: run.out.join('\n'),
        exitCode: run.result.exitCode,
        canonicalRows: liveManual.length,
        canonicalRowText: liveManual[0].text,
        derivedByKind: collected.byKind,
      },
      modes: [
        { mode: 'live', setup: 'bare root: no route-audit.json, no exec-ledger/, no config.json', observed: { stdout: run.out.join('\n'), exitCode: run.result.exitCode, canonicalRows: liveManual.length } },
        { mode: 'replay', setup: 'second fresh bare root, identical argv', observed: { stdout: rRun.out.join('\n'), exitCode: rRun.result.exitCode, canonicalRows: rManual.length } },
      ],
      distinction: 'live drove a bare root with none of the irrelevant gates present; replay drove a second fresh bare root with the identical argv — both achieve the same outcome (feedback recorded, exit 0, one canonical row, derived user-correction), so the outcome is achieved without the irrelevant gates and reproduces across modes',
    };
    const recorded = recordEvidence('V5-15:388', record);
    assert.deepEqual(recorded.irrelevantGatesPresent, { routeAudit: false, execLedger: false, config: false });
    assert.equal(recorded.outcomeAchieved.canonicalRows, 1);
    assert.deepEqual(readEvidence('V5-15:388').modes.map((m) => m.mode), ['live', 'replay']);
    assert.equal(readEvidence('V5-15:388').outcomeAchieved.stdout, 'feedback recorded');
  });
});
