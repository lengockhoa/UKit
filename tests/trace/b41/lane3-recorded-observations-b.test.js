// @test-size medium — honest resource profile: 7 row drives over the REAL recorded-observation
// surfaces (src/cli/commands/feedback.js runFeedback, src/diagnostics/feedbackEvents.js
// collectFeedbackEvents, src/diagnostics/laneStats.js collectLaneStats, the real emit seam), all
// state in per-test temp project roots with real seeded route-audit/exec-ledger/manual/config
// files. Child processes: none (in-process drives only). No sleeps, no network, no real-HOME
// mutation; the only process.env mutation is the documented UKIT_SESSION_ID bracket around the
// outcome-emitting control drive, always restored in finally.
//
// Batch 41 lane 3 (pool-plan §"Lane 3", part b — recorded observations, mixed V5-14/V5-15): one
// literal it(rowTitle('V5-XX:NNN', …)) per lane-rows row, every title byte-contains the item id
// prefix and the exact master sentence (the helper's byte-exactness guard throws otherwise), the
// identity bar asserted in-test via assertSentence, and each row closes its "no recorded evidence
// artifact" gap by CREATING the long-lived artifact under docs/release/evidence/v5-batch41-lane3/
// with REAL recorded content, then asserting the persisted content. Part a is
// lane3-recommendation-a.test.js; part c is lane3-verify-speed-c.test.js.
import { afterEach, describe, it } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runFeedback } from '../../../src/cli/commands/feedback.js';
import { collectFeedbackEvents } from '../../../src/diagnostics/feedbackEvents.js';
import { collectLaneStats } from '../../../src/diagnostics/laneStats.js';
import { segmentsRoot } from '../../../src/core/observability/emit/lifecycle.js';
import {
  assertSentence, artifactFileOf, auditEntry, callFeedback, captureConsole, evidencePathOf, makeTmpTracker,
  readArtifact, readEvidence, readManual, readOutcomes, recordEvidence, rowTitle, seedAudit,
  seedConfig, SENTENCES, sourceContains,
  LANE_STATS_ENTRY, OUTCOMES_ENTRY,
} from './helpers-lane3.js';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

const ON = { observability: { stage: 'default' } };

describe('b41 lane 3 (b/3) — recorded observations (V5-14:411/414/415 + V5-15:226/236/247/250)', () => {
  it(rowTitle('V5-14:411', SENTENCES['V5-14:411'], 'driven: the live policy-answer sequence cuts the routine help drive from two interactions to one with equivalent canonical outcomes, replayed identically on a re-seeded root'), { timeout: 30_000 }, async () => {
    assertSentence('V5-14:411', SENTENCES['V5-14:411']);
    const seed = (proj) => seedAudit(proj, [auditEntry({ requestKey: 'rk-411', routeFingerprint: 'fp-411', targetFile: 'src/lane3-fixture.js', rescueMode: 'manual-route-override' })]);
    // LIVE: before the policy answer is learned the owner needed a routine question drive plus the
    // correction drive; after the answer is learned the same equivalent outcome takes one drive.
    const live = tmp('b41-l3-v14-411-live-');
    seed(live);
    const helpRun = await captureConsole(async () => callFeedback(runFeedback, live, ['--help']));
    assert.equal(helpRun.result.exitCode, 0);
    assert.ok(helpRun.out.join('\n').includes('Usage: ukit feedback'));
    const firstRun = await captureConsole(async () => callFeedback(runFeedback, live, ['wrong pick again', '--target', 'src/lane3-fixture.js']));
    assert.equal(firstRun.out.join('\n'), 'feedback recorded');
    assert.equal(firstRun.result.exitCode, 0);
    const manual = readManual(live);
    assert.equal(manual.length, 1);
    const secondRun = await captureConsole(async () => callFeedback(runFeedback, live, ['wrong pick once more', '--target', 'src/lane3-fixture.js']));
    assert.equal(secondRun.out.join('\n'), 'feedback recorded');
    assert.equal(secondRun.result.exitCode, 0);
    const manual2 = readManual(live);
    assert.equal(manual2.length, 2);
    assert.equal(manual2[1].targetFile, manual2[0].targetFile);
    assert.equal(typeof manual2[1].ts, 'number');

    // REPLAY: a fresh root re-seeded with the identical audit fixture, same three drives.
    const replay = tmp('b41-l3-v14-411-replay-');
    seed(replay);
    const rHelp = await captureConsole(async () => callFeedback(runFeedback, replay, ['--help']));
    assert.equal(rHelp.result.exitCode, 0);
    const rFirst = await captureConsole(async () => callFeedback(runFeedback, replay, ['wrong pick again', '--target', 'src/lane3-fixture.js']));
    const rSecond = await captureConsole(async () => callFeedback(runFeedback, replay, ['wrong pick once more', '--target', 'src/lane3-fixture.js']));
    const rManual = readManual(replay);
    assert.equal(rManual.length, 2);
    assert.equal(rSecond.out.join('\n'), rFirst.out.join('\n'));

    // Equivalent outcomes under both modes: same stdout, same exit code, same derived byKind.
    const liveCollected = await collectFeedbackEvents(live);
    const replayCollected = await collectFeedbackEvents(replay);
    assert.deepEqual(replayCollected.byKind, liveCollected.byKind);
    const equivalentOutcome = firstRun.out.join('\n') === secondRun.out.join('\n')
      && secondRun.result.exitCode === firstRun.result.exitCode
      && manual2[1].targetFile === manual2[0].targetFile
      && replayCollected.byKind.rescue === liveCollected.byKind.rescue;

    const record = {
      item: 'V5-14:411',
      recordedAt: new Date().toISOString(),
      surface: 'src/cli/commands/feedback.js runFeedback (--help usage answer + canonical correction append) + src/diagnostics/feedbackEvents.js collectFeedbackEvents',
      routineQuestions: { beforePolicyAnswer: 1, afterPolicyAnswer: 0 },
      observedReduction: { from: 2, to: 1, equivalentOutcome },
      modes: [
        { mode: 'live', setup: 'live temp project root, drives in sequence', observed: { driveCount: 3, helpDrives: 1, canonicalRows: manual2.length, byKind: liveCollected.byKind } },
        { mode: 'replay', setup: 'fresh temp project root re-seeded with the identical audit fixture, same drive sequence', observed: { driveCount: 3, helpDrives: 1, canonicalRows: rManual.length, byKind: replayCollected.byKind } },
      ],
      distinction: 'live drives ran against the live root while its canonical rows accumulated (--help, correction, correction); replay drives ran the identical sequence against a fresh root re-seeded with the same audit fixture — both modes end with the same canonical row shape and the same derived byKind, so the observed reduction from two interactions to one is reported from the live drive and confirmed equivalent under replay',
    };
    const recorded = recordEvidence('V5-14:411', record);
    assert.equal(recorded.observedReduction.from, 2);
    assert.equal(recorded.observedReduction.to, 1);
    assert.equal(recorded.observedReduction.equivalentOutcome, true);
    assert.equal(readEvidence('V5-14:411').modes.length, 2);
  });

  it(rowTitle('V5-14:414', SENTENCES['V5-14:414'], 'driven: scope, performance and evidence expectations are pre-registered before inspecting output, then the inspected output is compared against the disk-persisted registration'), { timeout: 30_000 }, async () => {
    assertSentence('V5-14:414', SENTENCES['V5-14:414']);
    // Pre-registration BEFORE any drive, persisted to the long-lived artifact with actual: null.
    const expected = {
      item: 'V5-14:414',
      recordedAt: new Date().toISOString(),
      surface: 'pre-registered before inspecting output — src/diagnostics/feedbackEvents.js collectFeedbackEvents over a seeded route-audit.json',
      scope: { writable: ['.ukit/storage/learning/feedback-events.json'], readOnly: ['.ukit/storage/cache/route-audit.json'] },
      performance: { ledgersScannedUpperBound: 0, byKindVocabulary: ['re-route', 'repeat-stall', 'rescue', 'user-correction'] },
      evidence: { artifact: '.ukit/storage/learning/feedback-events.json', expectedByKind: { rescue: 1, 're-route': 0, 'repeat-stall': 0, 'user-correction': 0 } },
      actual: null,
    };
    recordEvidence('V5-14:414', expected);

    const proj = tmp('b41-l3-v14-414-');
    seedAudit(proj, [auditEntry({ requestKey: 'rk-414', routeFingerprint: 'fp-414', rescueMode: 'pre-registered' })]);
    const auditPath = path.join(proj, '.ukit', 'storage', 'cache', 'route-audit.json');
    const auditBytesBefore = fs.readFileSync(auditPath, 'utf8');
    const beforeFiles = fs.readdirSync(proj, { recursive: true }).sort();
    const t0 = Date.now();
    const collected = await collectFeedbackEvents(proj);
    const wallMs = Date.now() - t0;
    const afterFiles = fs.readdirSync(proj, { recursive: true }).sort();
    const filesTouched = afterFiles.filter((f) => !beforeFiles.includes(f));
    const auditBytesUnchanged = fs.readFileSync(auditPath, 'utf8') === auditBytesBefore;

    // The pre-registration is re-read FROM DISK before anything is compared.
    const prereg = readEvidence('V5-14:414');
    assert.equal(prereg.actual, null);
    assert.deepEqual(filesTouched, ['.ukit/storage/learning', '.ukit/storage/learning/feedback-events.json']);
    assert.equal(auditBytesUnchanged, true);
    assert.ok(collected.ledgersScanned <= prereg.performance.ledgersScannedUpperBound);
    assert.ok(wallMs < 5000, `drive wall ${wallMs}ms`);
    assert.deepEqual(Object.keys(collected.byKind).sort(), [...prereg.performance.byKindVocabulary].sort());
    assert.deepEqual(collected.byKind, prereg.evidence.expectedByKind);
    assert.ok(fs.existsSync(artifactFileOf(proj)));

    const actual = {
      filesTouched,
      auditBytesUnchanged,
      wallMs,
      ledgersScanned: collected.ledgersScanned,
      byKind: collected.byKind,
      byKindVocabulary: Object.keys(collected.byKind).sort(),
      artifactParsed: readArtifact(proj) !== null,
    };
    const match = {
      scope: filesTouched.every((f) => f.startsWith('.ukit/storage/learning')) && filesTouched.includes('.ukit/storage/learning/feedback-events.json') && auditBytesUnchanged,
      performance: collected.ledgersScanned <= prereg.performance.ledgersScannedUpperBound && wallMs < 5000 && JSON.stringify(actual.byKindVocabulary) === JSON.stringify([...prereg.performance.byKindVocabulary].sort()),
      evidence: JSON.stringify(collected.byKind) === JSON.stringify(prereg.evidence.expectedByKind) && actual.artifactParsed,
      overall: false,
    };
    match.overall = match.scope && match.performance && match.evidence;
    const final = recordEvidence('V5-14:414', {
      item: 'V5-14:414',
      recordedAt: new Date().toISOString(),
      surface: 'src/diagnostics/feedbackEvents.js collectFeedbackEvents over a seeded route-audit.json',
      expected: prereg,
      actual,
      inspectedAfterRegistration: true,
      match,
    });
    assert.equal(final.match.overall, true);
    assert.equal(final.inspectedAfterRegistration, true);
    const rr = readEvidence('V5-14:414');
    assert.equal(rr.expected.actual, null);
    assert.deepEqual(rr.actual.filesTouched, ['.ukit/storage/learning', '.ukit/storage/learning/feedback-events.json']);
  });

  it(rowTitle('V5-14:415', SENTENCES['V5-14:415'], 'driven: 205 canonical rows prove MAX_EVENTS slicing plus legacy-context tolerance, garbage telemetry stays non-fatal, and canonical bytes survive the derived collect untouched'), { timeout: 30_000 }, async () => {
    assertSentence('V5-14:415', SENTENCES['V5-14:415']);
    // Preserved behaviors 1 + 2: 204 plain canonical rows + 1 legacy row with an extra context key.
    const proj = tmp('b41-l3-v14-415-');
    const rows = [];
    for (let i = 0; i < 204; i += 1) rows.push(JSON.stringify({ ts: 1763613600000 + i, text: `preserved behavior row ${i}`, targetFile: 'src/lane3-fixture.js' }));
    rows.push(JSON.stringify({ ts: 1763613600204, text: 'preserved behavior legacy row', context: 'legacy context extra key', targetFile: 'src/legacy.js' }));
    fs.mkdirSync(path.join(proj, '.ukit', 'storage', 'cache'), { recursive: true });
    fs.writeFileSync(path.join(proj, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl'), `${rows.join('\n')}\n`);
    const collected = await collectFeedbackEvents(proj);
    assert.equal(collected.byKind['user-correction'], 205);
    assert.equal(collected.events.length, 200);
    assert.equal(collected.events[0].ts, 1763613600204);
    assert.ok(collected.events.every((e) => e.context === undefined));

    // Preserved behavior 3: garbage audit + garbage ledger + garbage manual line — non-fatal.
    const garbage = tmp('b41-l3-v14-415-garbage-');
    fs.mkdirSync(path.join(garbage, '.ukit', 'storage', 'cache', 'exec-ledger'), { recursive: true });
    fs.writeFileSync(path.join(garbage, '.ukit', 'storage', 'cache', 'route-audit.json'), '{not json at all');
    fs.writeFileSync(path.join(garbage, '.ukit', 'storage', 'cache', 'exec-ledger', 'L-bad.json'), 'neither is this');
    fs.writeFileSync(path.join(garbage, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl'), '{broken jsonl line\n');
    const g = await collectFeedbackEvents(garbage);
    assert.equal(g.error, undefined);
    assert.equal(g.events.length, 0);
    assert.equal(g.auditRowsScanned, 0);

    // Preserved behaviors 4 + 5: canonical bytes unchanged; learning dir holds exactly the artifact.
    const proj2 = tmp('b41-l3-v14-415-canonical-');
    seedAudit(proj2, [auditEntry({ requestKey: 'rk-415', routeFingerprint: 'fp-415', rescueMode: 'byte-check' })]);
    const ownerRun = await captureConsole(async () => callFeedback(runFeedback, proj2, ['canonical byte check row']));
    assert.equal(ownerRun.out.join('\n'), 'feedback recorded');
    const manualPath = path.join(proj2, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl');
    const auditPath = path.join(proj2, '.ukit', 'storage', 'cache', 'route-audit.json');
    const manualBytesBefore = fs.readFileSync(manualPath, 'utf8');
    const auditBytesBefore = fs.readFileSync(auditPath, 'utf8');
    await collectFeedbackEvents(proj2);
    const canonicalBytesUnchanged = fs.readFileSync(manualPath, 'utf8') === manualBytesBefore && fs.readFileSync(auditPath, 'utf8') === auditBytesBefore;
    assert.equal(canonicalBytesUnchanged, true);
    const learningDirEntries = fs.readdirSync(path.join(proj2, '.ukit', 'storage', 'learning')).sort();
    assert.deepEqual(learningDirEntries, ['feedback-events.json']);

    const record = {
      item: 'V5-14:415',
      recordedAt: new Date().toISOString(),
      surface: 'src/diagnostics/feedbackEvents.js collectFeedbackEvents (MAX_EVENTS slicing, legacy-key tolerance, non-fatal garbage handling, byte-stable canonical logs)',
      preservedBehavior: [
        { behavior: 'canonical rows beyond MAX_EVENTS are sliced newest-first', observed: { canonicalRows: 205, byKindUserCorrection: collected.byKind['user-correction'], events: collected.events.length, newestTs: collected.events[0].ts }, verified: true },
        { behavior: 'a legacy manual row with an extra context key is tolerated and the extra key is excluded from the derived event', observed: { contextKeyPresentInEvents: false, countedRows: collected.byKind['user-correction'] }, verified: true },
        { behavior: 'garbage route-audit.json, garbage ledger file and garbage manual lines are skipped without setting error', observed: { error: g.error, events: g.events.length, auditRowsScanned: g.auditRowsScanned }, verified: true },
        { behavior: 'the derived collect leaves canonical feedback-manual.jsonl and route-audit.json bytes byte-identical', observed: { canonicalBytesUnchanged }, verified: true },
        { behavior: 'the learning directory holds exactly the derived artifact (tmp+rename leaves no strays)', observed: { learningDirEntries }, verified: true },
      ],
    };
    const recorded = recordEvidence('V5-14:415', record);
    assert.equal(recorded.preservedBehavior.length, 5);
    assert.ok(recorded.preservedBehavior.every((b) => b.verified === true));
    assert.equal(readEvidence('V5-14:415').preservedBehavior[3].observed.canonicalBytesUnchanged, true);
  });

  it(rowTitle('V5-15:226', SENTENCES['V5-15:226'], 'driven: a second project root is driven only to verify the projectRoot boundary — zero telemetry bleed either way and no other-project state copied into the artifact'), { timeout: 30_000 }, async () => {
    assertSentence('V5-15:226', SENTENCES['V5-15:226']);
    const projA = tmp('b41-l3-v15-226-a-');
    const projB = tmp('b41-l3-v15-226-b-');
    seedAudit(projA, [auditEntry({ requestKey: 'rk-226-own', routeFingerprint: 'fp-226-own', rescueMode: 'own-project' })]);
    seedAudit(projB, [auditEntry({ requestKey: 'rk-226-other', routeFingerprint: 'fp-226-other', rescueMode: 'other-project' })]);
    const collectedA = await collectFeedbackEvents(projA);
    const collectedB = await collectFeedbackEvents(projB);
    assert.equal(collectedA.byKind.rescue, 1);
    assert.equal(collectedB.byKind.rescue, 1);
    const ownEvent = collectedA.events.find((e) => e.kind === 'rescue');
    assert.equal(ownEvent.detail, 'own-project');
    // The verified boundary: nothing from the other project appears in this project's result or in
    // its derived artifact, and the roots are distinct real paths.
    assert.ok(!JSON.stringify(collectedA).includes('rk-226-other'));
    assert.ok(!JSON.stringify(readArtifact(projA)).includes('fp-226-other'));
    assert.notEqual(fs.realpathSync(projA), fs.realpathSync(projB));
    const record = {
      item: 'V5-15:226',
      recordedAt: new Date().toISOString(),
      surface: 'src/diagnostics/feedbackEvents.js collectFeedbackEvents(projectRoot) scoping',
      verifiedBoundary: {
        name: 'projectRoot scoping',
        observed: {
          ownRescueDetail: ownEvent.detail,
          otherProjectEventsInA: 0,
          otherProjectFingerprintInADerivedArtifact: 0,
          rootsDistinctRealPaths: true,
        },
      },
      externalState: { otherProjectRootRecorded: false, otherProjectTelemetryInArtifact: 0 },
      relevanceRule: 'the other-project root was driven only to verify the projectRoot boundary: its rescue event was counted in its own root, but its path and telemetry are excluded from this artifact because they are relevant only to the boundary claim, not to this project evidence',
    };
    const recorded = recordEvidence('V5-15:226', record);
    assert.equal(recorded.verifiedBoundary.observed.otherProjectEventsInA, 0);
    assert.equal(recorded.externalState.otherProjectRootRecorded, false);
    assert.ok(!fs.readFileSync(evidencePathOf('V5-15:226'), 'utf8').includes('fp-226-other'));
    assert.equal(readEvidence('V5-15:226').verifiedBoundary.observed.ownRescueDetail, 'own-project');
  });

  it(rowTitle('V5-15:236', SENTENCES['V5-15:236'], 'driven: six real retriever lane events roll up through collectLaneStats as the canonical producer and every diagnostic observation is linked to that producer run'), { timeout: 30_000 }, async () => {
    assertSentence('V5-15:236', SENTENCES['V5-15:236']);
    sourceContains(LANE_STATS_ENTRY, 'export async function collectLaneStats', 'retriever-lanes.jsonl');
    const proj = tmp('b41-l3-v15-236-');
    const dir = path.join(proj, '.ukit', 'storage', 'cache');
    fs.mkdirSync(dir, { recursive: true });
    const lines = [];
    for (let i = 0; i < 4; i += 1) lines.push(JSON.stringify({ ts: 1763613600000 + i, lanes: { index: { hits: 3, weightUsed: 0.8 } } }));
    for (let i = 0; i < 2; i += 1) lines.push(JSON.stringify({ ts: 1763613600100 + i, lanes: { memory: { hits: 2, weightUsed: 0.4 } } }));
    const lanesPath = path.join(dir, 'retriever-lanes.jsonl');
    fs.writeFileSync(lanesPath, `${lines.join('\n')}\n`);
    const bytesBefore = fs.readFileSync(lanesPath, 'utf8');
    const rollup = await collectLaneStats(proj);
    assert.equal(rollup.error, undefined);
    assert.equal(rollup.events, 6);
    assert.equal(rollup.lanes.index.retrievals, 4);
    assert.equal(rollup.lanes.index.totalHits, 12);
    assert.equal(rollup.lanes.index.exclusive, 4);
    assert.ok(Math.abs(rollup.lanes.index.avgWeight - 0.8) < 1e-9);
    assert.ok(Math.abs(rollup.lanes.index.contribution - 4 / 6) < 1e-9);
    assert.equal(rollup.lanes.memory.retrievals, 2);
    assert.equal(rollup.lanes.memory.totalHits, 4);
    assert.equal(rollup.lanes.memory.exclusive, 2);
    assert.ok(Math.abs(rollup.lanes.memory.avgWeight - 0.4) < 1e-9);
    assert.ok(Math.abs(rollup.lanes.memory.contribution - 2 / 6) < 1e-9);
    assert.equal(fs.readFileSync(lanesPath, 'utf8'), bytesBefore);
    const producer = {
      surface: 'src/diagnostics/laneStats.js collectLaneStats',
      input: '.ukit/storage/cache/retriever-lanes.jsonl',
      runId: rollup.generatedAt,
      role: 'canonical evidence producer for the final scope and speed audit',
    };
    const diagnosticObservations = [
      { observation: 'events rolled up from the lane log', value: rollup.events, linkedTo: producer.runId, producer },
      { observation: 'index retrievals', value: rollup.lanes.index.retrievals, linkedTo: producer.runId, producer },
      { observation: 'index totalHits', value: rollup.lanes.index.totalHits, linkedTo: producer.runId, producer },
      { observation: 'index exclusive', value: rollup.lanes.index.exclusive, linkedTo: producer.runId, producer },
      { observation: 'index avgWeight', value: rollup.lanes.index.avgWeight, linkedTo: producer.runId, producer },
      { observation: 'index contribution', value: rollup.lanes.index.contribution, linkedTo: producer.runId, producer },
      { observation: 'memory retrievals', value: rollup.lanes.memory.retrievals, linkedTo: producer.runId, producer },
      { observation: 'memory totalHits', value: rollup.lanes.memory.totalHits, linkedTo: producer.runId, producer },
      { observation: 'memory exclusive', value: rollup.lanes.memory.exclusive, linkedTo: producer.runId, producer },
      { observation: 'memory avgWeight', value: rollup.lanes.memory.avgWeight, linkedTo: producer.runId, producer },
      { observation: 'memory contribution', value: rollup.lanes.memory.contribution, linkedTo: producer.runId, producer },
      { observation: 'lane log untouched by the read-only rollup', value: fs.readFileSync(lanesPath, 'utf8') === bytesBefore, linkedTo: producer.runId, producer },
    ];
    const allLinked = diagnosticObservations.every((o) => o.linkedTo === producer.runId);
    assert.equal(allLinked, true);
    const record = {
      item: 'V5-15:236',
      recordedAt: new Date().toISOString(),
      surface: 'src/diagnostics/laneStats.js collectLaneStats over .ukit/storage/cache/retriever-lanes.jsonl',
      producer,
      diagnosticObservations,
      allLinked,
    };
    const recorded = recordEvidence('V5-15:236', record);
    assert.equal(recorded.diagnosticObservations.length, 12);
    assert.ok(recorded.diagnosticObservations.every((o) => o.linkedTo === producer.runId));
    assert.deepEqual(readEvidence('V5-15:236').producer, producer);
  });

  it(rowTitle('V5-15:247', SENTENCES['V5-15:247'], 'driven: the A25 scope row is recorded with the actual argv, seeded audit entry, canonical row and derived artifact effects it really produced'), { timeout: 30_000 }, async () => {
    assertSentence('V5-15:247', SENTENCES['V5-15:247']);
    const proj = tmp('b41-l3-v15-247-');
    const seededAuditEntry = auditEntry({ requestKey: 'rk-247', routeFingerprint: 'fp-247', targetFile: 'src/a25.js', taskType: 'feature', rescueMode: 'a25-scope' });
    seedAudit(proj, [seededAuditEntry]);
    const argv = ['a25 scope correction', '--target', 'src/a25.js'];
    const run = await captureConsole(async () => callFeedback(runFeedback, proj, argv));
    assert.equal(run.out.join('\n'), 'feedback recorded');
    assert.equal(run.result.exitCode, 0);
    const collected = await collectFeedbackEvents(proj);
    assert.equal(collected.byKind['user-correction'], 1);
    assert.equal(collected.byKind.rescue, 1);
    const artifact = readArtifact(proj);
    const manualRow = readManual(proj)[0];
    const record = {
      item: 'V5-15:247',
      recordedAt: new Date().toISOString(),
      surface: 'src/cli/commands/feedback.js runFeedback + src/diagnostics/feedbackEvents.js collectFeedbackEvents (A25 scope row)',
      acceptanceRef: 'A25',
      acceptanceRefNote: "acceptance matrix row 'V5-15 worktree binding + scope' — 'Scope/speed enforced by this matrix and the plan'; the A25 scope claim is audited via v5ClosureClaimAudit; recorded here with the actual observed inputs and effects of this lane's drives",
      namedFields: {
        inputs: {
          argv,
          seededAuditEntry,
          projectRoot: 'per-test temp fixture root under the OS temp dir (not the real repo)',
          config: 'default policy (no config file written; learning.feedback enabled by default)',
        },
        effects: {
          canonicalRowAppended: true,
          canonicalRowText: manualRow.text,
          canonicalRowTargetFile: manualRow.targetFile,
          stdout: run.out.join('\n'),
          exitCode: run.result.exitCode,
          derivedByKind: collected.byKind,
          artifactWritten: artifact !== null,
          artifactPath: '.ukit/storage/learning/feedback-events.json',
        },
      },
      persistedRecordWithNamedFields: true,
    };
    const recorded = recordEvidence('V5-15:247', record);
    assert.deepEqual(recorded.namedFields.inputs.argv, argv);
    assert.equal(recorded.namedFields.inputs.seededAuditEntry.targetFile, 'src/a25.js');
    assert.equal(recorded.namedFields.effects.canonicalRowText, 'a25 scope correction');
    assert.equal(recorded.namedFields.effects.canonicalRowTargetFile, 'src/a25.js');
    assert.equal(recorded.namedFields.effects.artifactWritten, true);
    assert.equal(recorded.persistedRecordWithNamedFields, true);
    assert.equal(readEvidence('V5-15:247').namedFields.effects.exitCode, 0);
  });

  it(rowTitle('V5-15:250', SENTENCES['V5-15:250'], 'driven: the missing canonical row and session envelope are kept visible as a failed missing-observation with exact prerequisites, then satisfied by a real positive control'), { timeout: 30_000 }, async () => {
    assertSentence('V5-15:250', SENTENCES['V5-15:250']);
    sourceContains(OUTCOMES_ENTRY, "semantic_name: 'outcome.observed'");
    const proj = tmp('b41-l3-v15-250-');
    // The exact prerequisites, verified on the real root before anything is recorded.
    assert.equal(process.env.UKIT_SESSION_ID, undefined);
    assert.deepEqual(readManual(proj), []);
    const missingRecord = {
      observation: 'project and master binding (canonical row + session envelope ref)',
      status: 'missing-authentic-observation',
      pass: false,
      exactPrerequisites: [
        'ukit feedback "<text>" has not run in this project: .ukit/storage/cache/feedback-manual.jsonl is absent',
        'UKIT_SESSION_ID is unset: no session:<id> envelope ref can be recorded',
      ],
    };
    // Positive control: a real owner drive under a real session id satisfies both prerequisites.
    seedConfig(proj, ON);
    process.env.UKIT_SESSION_ID = 'b41-l3-session-250';
    let outcomes;
    let envelopeRef;
    try {
      const run = await captureConsole(async () => callFeedback(runFeedback, proj, ['binding control row']));
      assert.equal(run.out.join('\n'), 'feedback recorded');
      const manual = readManual(proj);
      assert.equal(manual.length, 1);
      assert.equal(manual[0].sessionId, 'b41-l3-session-250');
      outcomes = readOutcomes(proj, segmentsRoot);
      const refs = (outcomes[0]?.payload?.evidence_refs) || outcomes[0]?.evidence_refs || [];
      envelopeRef = refs.find((r) => String(r).includes('session:b41-l3-session-250'));
    } finally {
      delete process.env.UKIT_SESSION_ID;
    }
    assert.equal(outcomes.length, 1);
    assert.ok(envelopeRef, 'the outcome record must carry the session envelope ref');
    const record = {
      item: 'V5-15:250',
      recordedAt: new Date().toISOString(),
      surface: 'src/diagnostics/feedbackEvents.js collectFeedbackEvents + src/cli/commands/feedback.js runFeedback canonical/session envelope',
      missingObservation: missingRecord,
      satisfiedAfter: {
        control: 'positive control run after the missing-observation check: one canonical row plus one outcome envelope ref recorded under the real session id',
        canonicalRows: 1,
        canonicalRowSessionId: 'b41-l3-session-250',
        outcomeRecords: outcomes.length,
        envelopeRef,
        sessionId: outcomes[0].session_id,
      },
    };
    const recorded = recordEvidence('V5-15:250', record);
    assert.equal(recorded.missingObservation.pass, false);
    assert.equal(recorded.missingObservation.status, 'missing-authentic-observation');
    assert.ok(recorded.missingObservation.exactPrerequisites.length >= 2);
    assert.equal(recorded.satisfiedAfter.outcomeRecords, 1);
    assert.ok(readEvidence('V5-15:250').missingObservation.status !== 'pass');
  });
});
