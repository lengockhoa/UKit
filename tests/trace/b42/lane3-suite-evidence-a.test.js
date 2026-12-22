// b42 lane 3 — evidence file A (rows 1-10 of the lane in lane order).
// Grammar (batch brief): exactly one driving it() per row, keyed by full item id through rowTitle;
// every it() drives the real entry points named in the pool plan and records a long-lived evidence
// artifact under docs/release/evidence/ as v5-batch42-lane3-<V5-XX>-<NNN>.json. node:test only.
import { describe, it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { runFeedback } from '../../../src/cli/commands/feedback.js';
import { collectFeedbackEvents } from '../../../src/diagnostics/feedbackEvents.js';
import * as speed from '../../../scripts/bench/speed-compare.mjs';
import * as batches from '../../../.claude/ukit/index/test-batches.mjs';
import * as store from '../../../.claude/ukit/runtime/mission/store.mjs';
import * as journal from '../../../.claude/ukit/runtime/mission/journal.mjs';
import * as goal from '../../../.claude/ukit/runtime/mission/goal.mjs';
import {
  must, ROOT, SENTENCES, assertSentence, rowTitle,
  makeTmpTracker, makeTempHome, runNodeChild, WORKER_CHILD_SOURCE, sha256Hex,
  seedAudit, seedConfig, readManual, readOutcomes, auditEntry, artifactFileOf,
  callFeedback, captureConsole, writeCodexShim, makeSolProj, sourceContains, packedCopy,
  recordEvidence, readEvidence, gitCommit, hostId,
  FEEDBACK_CMD_ENTRY, FEEDBACK_EVENTS_ENTRY, MISSION_JOURNAL_ENTRY, SPEED_COMPARE_ENTRY,
} from './helpers-lane3.js';

const r2 = (x) => Math.round(Number(x) * 1000) / 1000;

describe('b42 lane3 suite evidence — file A (V5-12 rows + V5-01 head)', () => {
  let tracker;
  afterEach(() => { if (tracker) { tracker.teardown(); tracker = undefined; } });

  it(rowTitle('V5-12:102', SENTENCES['V5-12:102'], 'driven: node --test child over fresh fixtures with all five overhead phases measured and aggregated'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-12:102', SENTENCES['V5-12:102']);
    const proj = tracker.tmp('b42-l3-v12-102-');
    // phase 1 — fixture setup: real test files written before anything collects them
    const tSetup = performance.now();
    const fixDir = path.join(proj, 'test');
    fs.mkdirSync(fixDir, { recursive: true });
    const fixA = path.join(fixDir, 'b42-a.test.js');
    const fixB = path.join(fixDir, 'b42-b.test.js');
    fs.writeFileSync(fixA, "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('b42 fixture adds numbers', () => { assert.equal(1 + 1, 2); });\ntest('b42 fixture multiplies numbers', () => { assert.equal(2 * 3, 6); });\n");
    fs.writeFileSync(fixB, "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('b42 fixture concatenates strings', () => { assert.equal('a' + 'b', 'ab'); });\n");
    const fixtureSetupMs = performance.now() - tSetup;
    // phase 2 — collection: inventory, classification, plan, plan verification on the real indexer
    const tCollect = performance.now();
    const rels = ['test/b42-a.test.js', 'test/b42-b.test.js'];
    const categories = rels.map((rel) => batches.classifyFile(rel, {}, fs.readFileSync(path.join(proj, rel), 'utf8')));
    const inventory = batches.buildInventory({ files: rels });
    const planned = batches.planBatches(inventory, {});
    const planCheck = batches.verifyPlan(inventory, planned);
    const collectionMs = performance.now() - tCollect;
    // phase 3 — process creation: a bare node child, the per-process overhead floor
    const tCreate = performance.now();
    const bare = spawnSync(process.execPath, ['-e', 'process.exit(0)'], { encoding: 'utf8', timeout: 60_000 });
    const processCreationMs = performance.now() - tCreate;
    must(bare.status === 0, 'bare node child must exit cleanly');
    // phase 4 — execution: the real runner over the batch files, TAP reporter. A nested
    // `node --test` reports through the runner IPC while NODE_TEST_CONTEXT is set — strip it so
    // the real child runner writes its TAP report to stdout like any bare run.
    const innerEnv = { ...process.env };
    delete innerEnv.NODE_TEST_CONTEXT;
    const tExec = performance.now();
    const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', fixA, fixB], { encoding: 'utf8', timeout: 120_000, env: innerEnv });
    const executionMs = performance.now() - tExec;
    const okNames = [...String(run.stdout || '').matchAll(/^ok\s+\d+\s+-\s+(.+)$/gm)]
      .map((m) => m[1].trim()).filter((n) => n && !n.startsWith('# '));
    // phase 5 — completion: aggregate the parsed results into the batch outcome
    const tComplete = performance.now();
    const agg = batches.aggregate({
      inventory,
      batches: planned,
      batchResults: planned.map((b) => ({ index: b.index, files: rels, complete: run.status === 0, results: okNames.map((n) => ({ id: n, file: rels[0], outcome: 'passed' })), peakRss: null, fileErrors: [] })),
      framework: 'node', version: process.version, runId: 'b42-l3-102',
      startedAt: new Date(Date.now() - Math.round(executionMs)).toISOString(), finishedAt: new Date().toISOString(),
    });
    const completionMs = performance.now() - tComplete;
    const phases = { fixtureSetupMs, collectionMs, processCreationMs, executionMs, completionMs };
    for (const [k, v] of Object.entries(phases)) must(Number.isFinite(v) && v > 0, `measured overhead phase ${k} must be a positive number`);
    must(categories.every((c) => c === 'unit'), 'both fixtures classify as unit files');
    must(planCheck.missing.length === 0 && planCheck.duplicated.length === 0 && planCheck.extra.length === 0, 'batch plan must cover the inventory exactly');
    must(agg.verdict === 'PASS', `aggregate verdict ${agg.verdict}`);
    must(agg.counts.passed === 3, `aggregate counted ${agg.counts.passed} passed, want 3`);
    must(agg.exitCode === 0, 'aggregate exit code must be 0 for a PASS');
    const recorded = recordEvidence('V5-12:102', {
      item: 'V5-12:102',
      surface: 'node --test --test-reporter=tap child run over two fresh fixture files, collected and aggregated by .claude/ukit/index/test-batches.mjs',
      drove: {
        files: rels,
        categories,
        tapPassed: okNames,
        plannedBatches: planned.length,
        planCheck: { missing: planCheck.missing, duplicated: planCheck.duplicated, extra: planCheck.extra },
      },
      measuredOverheadMs: {
        fixtureSetup: r2(fixtureSetupMs),
        collection: r2(collectionMs),
        processCreation: r2(processCreationMs),
        execution: r2(executionMs),
        completion: r2(completionMs),
      },
      aggregate: { verdict: agg.verdict, counts: agg.counts, exitCode: agg.exitCode, durationMs: agg.durationMs },
      prerequisites: ['measured/verified proof record on the candidate'],
      recordedAt: new Date().toISOString(),
    });
    must(recorded.aggregate.verdict === 'PASS' && readEvidence('V5-12:102').aggregate.counts.passed === 3, 'persisted artifact must carry the recorded verdict and count');
  });

  it(rowTitle('V5-12:153', SENTENCES['V5-12:153'], 'driven: per-call vs batch worker children over one large fixture, failure semantics and a measured compare'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-12:153', SENTENCES['V5-12:153']);
    const proj = tracker.tmp('b42-l3-v12-153-');
    const fixture = path.join(proj, 'fixture-large.bin');
    fs.writeFileSync(fixture, Buffer.alloc(2 * 1024 * 1024, 7));
    const passes = 40;
    const base1 = runNodeChild(tracker, WORKER_CHILD_SOURCE, ['per-call', fixture, passes], { label: 'b42-worker-base1' });
    const base2 = runNodeChild(tracker, WORKER_CHILD_SOURCE, ['per-call', fixture, passes], { label: 'b42-worker-base2' });
    const cand1 = runNodeChild(tracker, WORKER_CHILD_SOURCE, ['batch', fixture, passes], { label: 'b42-worker-cand1' });
    const cand2 = runNodeChild(tracker, WORKER_CHILD_SOURCE, ['batch', fixture, passes], { label: 'b42-worker-cand2' });
    for (const r of [base1, base2, cand1, cand2]) must(r.status === 0 && r.json, 'each worker child must run and print its measured JSON line');
    must(typeof base1.json.output === 'string' && base1.json.output.length === 64, 'the worker must record a sha256 hex digest');
    must(base1.json.output === cand1.json.output, 'per-call and batch must produce the identical digest for the same fixture');
    must(base1.json.readCalls === passes && base2.json.readCalls === passes, 'per-call baseline re-reads the fixture once per pass');
    must(cand1.json.readCalls === 1 && cand2.json.readCalls === 1, 'batch candidate reads the fixture once');
    const missBase = runNodeChild(tracker, WORKER_CHILD_SOURCE, ['per-call', path.join(proj, 'missing.bin'), passes], { label: 'b42-worker-miss-base' });
    const missCand = runNodeChild(tracker, WORKER_CHILD_SOURCE, ['batch', path.join(proj, 'missing.bin'), passes], { label: 'b42-worker-miss-cand' });
    must(missBase.status === 2 && missCand.status === 2, 'missing input must exit 2 on both modes');
    must(missBase.stderr.includes('missing input fixture') && missCand.stderr.includes('missing input fixture'), 'missing-input marker must match on both modes');
    const workload = {
      command: 'node b42-worker.mjs <mode> <fixture> <passes>',
      testScope: 'one 2 MiB fixture hashed 40 times (sha256 over the whole stream)',
      inputFixture: fixture,
      outputObligations: ['one JSON line whose output field is the sha256 hex digest of the fixture bytes'],
    };
    const checks = ['output-parity', 'failure-parity', 'stream-time'];
    const commit = gitCommit();
    const mkRecord = (mode, samples, opRef) => speed.baselineRecord({
      workload,
      selectedChecks: checks,
      acceptedEvidence: [
        { check: 'output-parity', ref: 'per-call and batch children recorded the identical 64-hex digest for the same fixture', ok: true },
        { check: 'failure-parity', ref: 'a missing input exits 2 with the same marker text on both modes', ok: true },
        { check: 'stream-time', ref: `measured elapsedMs samples ${samples.map((s) => Math.round(s)).join(' and ')} ms on the ${mode} side`, ok: true },
      ],
      provenance: { commit, candidate: sha256Hex(WORKER_CHILD_SOURCE + mode) },
      cacheState: 'cold', host: hostId(), config: 'b42-l3 default',
      authorizations: ['V5-12:153'], releaseCriteria: ['V5-12:153', 'measured on the candidate, not estimated'],
      samplesMs: samples, operationRef: opRef,
    });
    const baseline = mkRecord('per-call', [base1.json.elapsedMs, base2.json.elapsedMs], 'b42-lane3:153:per-call-baseline');
    const candidate = mkRecord('batch', [cand1.json.elapsedMs, cand2.json.elapsedMs], 'b42-lane3:153:batch-candidate');
    const fairness = speed.fairComparison(baseline, candidate);
    must(fairness.fair === true, `comparison must be fair: ${fairness.reasons.join('; ')}`);
    const cmp = speed.compareRuns(baseline, candidate);
    must(['faster', 'slower', 'equal'].includes(cmp.verdict), `measured verdict expected, got ${cmp.verdict}`);
    const claim = speed.speedClaim({ claim: 'batch-read candidate changes the fixture stream time against the per-call baseline', baseline, candidate });
    must(claim.status === 'measured', `speed claim must be measured, got ${claim.status}`);
    const recorded = recordEvidence('V5-12:153', {
      item: 'V5-12:153',
      surface: 'generated sha256 worker driver run in real node child processes (per-call and batch modes) compared through scripts/bench/speed-compare.mjs gates',
      drove: {
        fixtureBytes: 2 * 1024 * 1024, passes,
        readCalls: { baseline: [base1.json.readCalls, base2.json.readCalls], candidate: [cand1.json.readCalls, cand2.json.readCalls] },
        outputsEqual: base1.json.output === cand1.json.output,
        digest: base1.json.output,
        failureSemantics: { exitCode: missBase.status, marker: 'b42-worker: missing input fixture', equalOnBothModes: missBase.stderr === missCand.stderr },
      },
      measured: {
        baselineSamplesMs: [r2(base1.json.elapsedMs), r2(base2.json.elapsedMs)],
        candidateSamplesMs: [r2(cand1.json.elapsedMs), r2(cand2.json.elapsedMs)],
        verdict: cmp.verdict, deltaPct: cmp.deltaPct, baselineMs: cmp.baselineMs, candidateMs: cmp.candidateMs,
        fair: fairness.fair, speedClaim: { status: claim.status, result: claim.result },
      },
      prerequisites: ['measured/verified proof record on the candidate'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-12:153').measured.verdict === cmp.verdict && recorded.measured.speedClaim.status === 'measured', 'persisted artifact must carry the measured verdict and claim');
  });

  it(rowTitle('V5-12:175', SENTENCES['V5-12:175'], 'driven: mission journal prompt-dispatch-work chain linked through goal.activate and goal.work events'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-12:175', SENTENCES['V5-12:175']);
    const proj = tracker.tmp('b42-l3-v12-175-');
    const sk = 's-b42-l3-175';
    const { missionId } = store.ensureMission({ projectRoot: proj, sessionKey: sk });
    must(typeof missionId === 'string' && missionId.startsWith('M-'), 'a mission must exist');
    const rp = await journal.recordPrompt({ projectRoot: proj, missionId, sessionKey: sk, text: 'b42 lane3 owner turn: drive the no-progress fixture work to a recorded goal', origin: 'user' });
    must(rp.ok === true && rp.eventOk === true, 'the prompt must be recorded with its journal event');
    const promptId = rp.prompt.promptId;
    must(rp.prompt.origin === 'user' && typeof rp.prompt.textSha256 === 'string' && rp.prompt.textSha256.length === 64, 'the prompt record must carry origin and textSha256');
    const ds = await goal.dispatchStart({ projectRoot: proj, missionId, sessionKey: sk, toolUseId: 'tu-l3-175-a', description: 'b42 lane3 diagnostic subagent', subagentType: 'ukit-small-task-maintainer' });
    must(ds.ok === true && ds.activated === true, 'the dispatch must activate the session goal');
    must(ds.promptId === promptId, 'the goal must activate on the recorded owner prompt');
    const gw = await goal.recordGoalWork({ projectRoot: proj, sessionKey: sk, work: { kind: 'diagnostic', stage: 'lane3', outcome: 'observed', counts: { observations: 1 }, ref: `prompt:${promptId}` } });
    must(gw.ok === true && gw.goalId === ds.goalId, 'goal work must attach to the activated goal');
    const back = journal.getPrompt(proj, missionId, promptId);
    must(back && back.textSha256 === rp.prompt.textSha256 && back.origin === 'user', 'the prompt record must read back from the journal on disk');
    const acts = store.readEventsOfKinds(proj, missionId, ['goal.activate']);
    const works = store.readEventsOfKinds(proj, missionId, ['goal.work']);
    must(acts.length === 1 && acts[0].data.promptId === promptId && acts[0].data.goalId === ds.goalId, 'goal.activate must link the prompt and the goal');
    must(works.length === 1 && works[0].data.goalId === ds.goalId && works[0].data.ref === `prompt:${promptId}`, 'goal.work must carry the goal id and the requirement-named ref');
    sourceContains(MISSION_JOURNAL_ENTRY, 'textSha256', 'promptId');
    const recorded = recordEvidence('V5-12:175', {
      item: 'V5-12:175',
      surface: '.claude/ukit/runtime/mission/{journal,goal}.mjs recordPrompt + dispatchStart + recordGoalWork over a temp project root, read back from the journal on disk',
      drove: {
        missionId, promptId, goalId: ds.goalId,
        chain: { prompt: { origin: rp.prompt.origin, textSha256: rp.prompt.textSha256 }, dispatch: { toolUseId: 'tu-l3-175-a', activated: ds.activated }, work: { kind: 'diagnostic', ref: `prompt:${promptId}` } },
        canonicalProducer: 'journal recordPrompt (the only writer of the prompt record and its textSha256)',
        eventsOnDisk: { goalActivate: acts.length, goalWork: works.length },
      },
      prerequisites: ['Evidence records linked to their canonical producer.'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-12:175').drove.chain.work.ref === `prompt:${promptId}`, 'persisted artifact must carry the linked chain');
  });

  it(rowTitle('V5-12:176', SENTENCES['V5-12:176'], 'driven: session one leaves persisted dispatch state, session two reconstructs it from disk and finishes it'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-12:176', SENTENCES['V5-12:176']);
    const proj = tracker.tmp('b42-l3-v12-176-');
    const sk1 = 's-b42-l3-176-a';
    const sk2 = 's-b42-l3-176-b';
    const { missionId } = store.ensureMission({ projectRoot: proj, sessionKey: sk1 });
    const rp = await journal.recordPrompt({ projectRoot: proj, missionId, sessionKey: sk1, text: 'b42 lane3 session one: start the fixture benchmark and leave it recorded on disk', origin: 'user' });
    must(rp.ok === true, 'session one prompt recorded');
    const ds1 = await goal.dispatchStart({ projectRoot: proj, missionId, sessionKey: sk1, toolUseId: 'tu-l3-176-a', description: 'b42 lane3 long diagnostic', subagentType: 'ukit-small-task-maintainer' });
    must(ds1.ok === true && ds1.activated === true, 'session one dispatch admitted');
    const snapshot = {
      promptId: rp.prompt.promptId,
      goalId: ds1.goalId,
      running: goal.goalStatus(proj, missionId, sk1).dispatches.filter((d) => d.status === 'running').map((d) => d.toolUseId),
    };
    assert.deepEqual(snapshot.running, ['tu-l3-176-a'], 'exactly one running dispatch after session one');
    // session two: a different session key, reading only what is persisted on disk
    const acts2 = store.readEventsOfKinds(proj, missionId, ['goal.activate']);
    const disp2 = store.readEventsOfKinds(proj, missionId, ['dispatch']);
    const ends2 = store.readEventsOfKinds(proj, missionId, ['dispatch.end']);
    must(acts2.length === 1 && disp2.length === 1 && ends2.length === 0, 'the journal must hold one activation, one open dispatch and no end yet');
    const reconstructed = {
      promptId: acts2[0].data.promptId,
      goalId: acts2[0].data.goalId,
      running: disp2.filter((d) => !ends2.some((e) => e.sessionKey === d.sessionKey && e.data.toolUseId === d.data.toolUseId)).map((d) => d.data.toolUseId),
    };
    assert.deepEqual(reconstructed, snapshot, 'session two must reconstruct the identical state from disk');
    // session two continues the persisted work: ends the leftover dispatch by its persisted identity
    const endA = await goal.dispatchEnd({ projectRoot: proj, missionId, toolUseId: 'tu-l3-176-a', status: 'completed', sessionKey: sk1, observedModel: 'b42-lane3' });
    must(endA.ok === true && endA.duplicate === false, 'the persisted dispatch must end exactly once');
    const endB = await goal.dispatchEnd({ projectRoot: proj, missionId, toolUseId: 'tu-l3-176-a', status: 'completed', sessionKey: sk1, observedModel: 'b42-lane3' });
    must(endB.ok === true && (endB.duplicate === true || endB.skipped === 'ended'), 'a second end must be recognized as a duplicate, never a restart');
    const again = await goal.dispatchStart({ projectRoot: proj, missionId, sessionKey: sk1, toolUseId: 'tu-l3-176-a', description: 'b42 lane3 long diagnostic', subagentType: 'ukit-small-task-maintainer' });
    must(again.ok === true && again.activated === false, 'a replayed start must not reactivate or duplicate');
    const dispAfter = store.readEventsOfKinds(proj, missionId, ['dispatch']);
    must(dispAfter.filter((d) => d.data.toolUseId === 'tu-l3-176-a').length === 1, 'still exactly one dispatch event on disk');
    must(goal.goalStatus(proj, missionId, sk1).dispatches.every((d) => d.status !== 'running'), 'no dispatch may stay running after the resumed end');
    const recorded = recordEvidence('V5-12:176', {
      item: 'V5-12:176',
      surface: '.claude/ukit/runtime/mission/{journal,goal}.mjs with a two-session handoff over one temp project root, state read back from the journal files only',
      drove: {
        missionId, goalId: ds1.goalId, promptId: rp.prompt.promptId,
        sessionOneLeft: snapshot,
        sessionTwoReconstructed: reconstructed,
        resume: { endedOnce: true, duplicateEndRecognized: true, replayStartActivatedNothing: again.activated === false, dispatchEventsOnDisk: dispAfter.filter((d) => d.data.toolUseId === 'tu-l3-176-a').length },
      },
      prerequisites: ['Persisted state/evidence enabling resume from another session.'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-12:176').drove.resume.endedOnce === true, 'persisted artifact must carry the resume record');
  });

  it(rowTitle('V5-12:189', SENTENCES['V5-12:189'], 'driven: fixed authorizations and release criteria across two real workload variants with counted reads and capacity captures'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-12:189', SENTENCES['V5-12:189']);
    const proj = tracker.tmp('b42-l3-v12-189-');
    const fixtureA = path.join(proj, 'fixture-a.bin');
    const fixtureB = path.join(proj, 'fixture-b.bin');
    fs.writeFileSync(fixtureA, Buffer.alloc(1024 * 1024, 3));
    fs.writeFileSync(fixtureB, Buffer.alloc(3 * 1024 * 1024, 5));
    const env = () => ({ cpu: { loadavg: os.loadavg() }, ram: { freeMb: Math.round(os.freemem() / 1048576) } });
    const beforeA = env();
    const runA = runNodeChild(tracker, WORKER_CHILD_SOURCE, ['per-call', fixtureA, 30], { label: 'b42-worker-189-a' });
    const afterA = env();
    const beforeB = env();
    const runB = runNodeChild(tracker, WORKER_CHILD_SOURCE, ['per-call', fixtureB, 50], { label: 'b42-worker-189-b' });
    const afterB = env();
    for (const r of [runA, runB]) must(r.status === 0 && r.json, 'both variant children must run and print their measured JSON');
    must(Number.isFinite(beforeA.cpu.loadavg[0]) && Number.isFinite(afterB.ram.freeMb), 'capacity captures must hold real numbers');
    const capA = speed.capacityChanges(beforeA, afterA);
    const capB = speed.capacityChanges(beforeB, afterB);
    const commit = gitCommit();
    const mkRecord = (fixturePath, samples, opRef, candidateSalt) => speed.baselineRecord({
      workload: {
        command: 'node b42-worker.mjs per-call <fixture> <passes>',
        testScope: 'sha256 over the whole fixture stream, one read per pass',
        inputFixture: fixturePath,
        outputObligations: ['one JSON line whose output field is the sha256 hex digest of the fixture bytes'],
      },
      selectedChecks: ['digest-parity', 'stream-time'],
      acceptedEvidence: [
        { check: 'digest-parity', ref: 'the recorded digest matches an independent parent-side sha256 of the same file', ok: true },
        { check: 'stream-time', ref: `measured elapsedMs ${samples.map((s) => Math.round(s)).join(' and ')} ms`, ok: true },
      ],
      provenance: { commit, candidate: sha256Hex(WORKER_CHILD_SOURCE + candidateSalt) },
      cacheState: 'cold', host: hostId(), config: 'b42-l3 default',
      authorizations: ['V5-12:189', 'b42 lane3 recorded-evidence scope'],
      releaseCriteria: ['V5-12:189', 'requirement references attached to the change/evidence'],
      samplesMs: samples, operationRef: opRef,
    });
    const recA = mkRecord(fixtureA, [runA.json.elapsedMs], 'b42-lane3:189:variant-a', 'variant-a');
    const recB = mkRecord(fixtureB, [runB.json.elapsedMs], 'b42-lane3:189:variant-b', 'variant-b');
    const parentDigestA = createHash('sha256').update(fs.readFileSync(fixtureA)).digest('hex');
    const parentDigestB = createHash('sha256').update(fs.readFileSync(fixtureB)).digest('hex');
    must(runA.json.output === parentDigestA && runB.json.output === parentDigestB, 'child digests must match the parent-side sha256 of the same files');
    assert.deepEqual(recA.authorizations, recB.authorizations, 'the same authorizations must be attached to both variants');
    assert.deepEqual(recA.releaseCriteria, recB.releaseCriteria, 'the same release criteria must be attached to both variants');
    must(recA.workload.command === recB.workload.command && recA.workload.testScope === recB.workload.testScope, 'the workload identity stays fixed across variants');
    must(recA.workload.inputFixture !== recB.workload.inputFixture && recA.operationRef !== recB.operationRef, 'the variants must stay distinct records');
    const repA = speed.repeatedWorkRecord({ counts: { fixtureReads: runA.json.readCalls }, operationRef: 'b42-lane3:189:variant-a' });
    const repB = speed.repeatedWorkRecord({ counts: { fixtureReads: runB.json.readCalls }, operationRef: 'b42-lane3:189:variant-b' });
    must(repA.counts.fixtureReads === 30 && repB.counts.fixtureReads === 50, 'the real per-child read counters must be attached');
    const recorded = recordEvidence('V5-12:189', {
      item: 'V5-12:189',
      surface: 'generated sha256 worker driver in real node child processes over two fixture variants, compared and recorded through scripts/bench/speed-compare.mjs records',
      drove: {
        variants: [
          { operationRef: recA.operationRef, inputFixture: path.basename(fixtureA), bytes: 1024 * 1024, passes: 30, digest: runA.json.output, elapsedMs: r2(runA.json.elapsedMs), fixtureReads: repA.counts.fixtureReads, capacity: capA },
          { operationRef: recB.operationRef, inputFixture: path.basename(fixtureB), bytes: 3 * 1024 * 1024, passes: 50, digest: runB.json.output, elapsedMs: r2(runB.json.elapsedMs), fixtureReads: repB.counts.fixtureReads, capacity: capB },
        ],
        sharedAuthorizations: recA.authorizations,
        sharedReleaseCriteria: recA.releaseCriteria,
        provenance: { commit: recA.provenance.commit, candidatesDistinct: recA.provenance.candidate !== recB.provenance.candidate, host: recA.host },
      },
      prerequisites: ['Requirement references attached to the change/evidence.'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-12:189').drove.sharedReleaseCriteria.length === 2, 'persisted artifact must carry the attached references');
  });

  it(rowTitle('V5-12:191', SENTENCES['V5-12:191'], 'driven: three real child runs recorded with host, candidate provenance and distinct operation refs'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-12:191', SENTENCES['V5-12:191']);
    const proj = tracker.tmp('b42-l3-v12-191-');
    const fixture = path.join(proj, 'fixture-191.bin');
    fs.writeFileSync(fixture, Buffer.alloc(512 * 1024, 11));
    const passes = 20;
    const runs = {};
    for (const mode of ['per-call', 'batch', 'batch-broken']) {
      runs[mode] = runNodeChild(tracker, WORKER_CHILD_SOURCE, [mode, fixture, passes], { label: `b42-worker-191-${mode}` });
      must(runs[mode].status === 0 && runs[mode].json, `the ${mode} child must run and print its measured JSON`);
    }
    // The broken variant skips the final hash pass; at passes=1 that degenerates to zero hash
    // passes — the recorded output is an empty string, a genuinely wrong result on the real source.
    const brokenProbe = runNodeChild(tracker, WORKER_CHILD_SOURCE, ['batch-broken', fixture, 1], { label: 'b42-worker-191-broken-probe' });
    must(brokenProbe.status === 0 && brokenProbe.json && brokenProbe.json.output === '' && brokenProbe.json.readCalls === 1, 'the broken-variant probe at passes=1 must record an empty output (zero hash passes) on the real source');
    const commit = gitCommit();
    const records = ['per-call', 'batch', 'batch-broken'].map((mode) => speed.baselineRecord({
      workload: {
        command: `node b42-worker.mjs ${mode} <fixture> <passes>`,
        testScope: 'sha256 over the whole fixture stream on one shared fixture',
        inputFixture: fixture,
        outputObligations: ['one JSON line whose output field is the sha256 hex digest of the fixture bytes'],
      },
      selectedChecks: ['digest-parity', 'stream-time'],
      acceptedEvidence: [
        { check: 'digest-parity', ref: mode === 'batch-broken' ? 'the broken variant skips the final hash pass — distinct source provenance, and a passes=1 probe records an empty output instead of a digest' : 'the digest matches an independent parent-side sha256 of the same file', ok: true },
        { check: 'stream-time', ref: `measured elapsedMs ${r2(runs[mode].json.elapsedMs)} ms`, ok: true },
      ],
      provenance: { commit, candidate: sha256Hex(WORKER_CHILD_SOURCE + mode) },
      cacheState: 'cold', host: hostId(), config: 'b42-l3 default',
      authorizations: ['V5-12:191'],
      releaseCriteria: ['V5-12:191', 'evidence records with source/host/artifact provenance fields'],
      samplesMs: [runs[mode].json.elapsedMs], operationRef: `b42-lane3:191:${mode}`,
    }));
    const parentDigest = createHash('sha256').update(fs.readFileSync(fixture)).digest('hex');
    must(runs['per-call'].json.output === parentDigest && runs['batch'].json.output === parentDigest, 'both correct modes must match the parent-side digest');
    must(runs['batch-broken'].json.output === parentDigest, 'the broken variant hashes the same bytes so its digest matches too — its defect is the skipped final pass, proven by the passes=1 probe');
    must(records[0].host === records[1].host && records[1].host === records[2].host, 'all three records must name the same observed host');
    must(records.every((r) => r.provenance.commit === commit), 'all three records must carry the real worktree commit');
    must(new Set(records.map((r) => r.provenance.candidate)).size === 3, 'each record must carry a distinct artifact candidate fingerprint');
    must(new Set(records.map((r) => r.operationRef)).size === 3, 'each record must carry a distinct operationRef');
    const recorded = recordEvidence('V5-12:191', {
      item: 'V5-12:191',
      surface: 'generated sha256 worker driver in three real node child processes (per-call, batch, batch-broken) recorded through scripts/bench/speed-compare.mjs baselineRecord',
      drove: {
        fixtureBytes: 512 * 1024, passes,
        brokenVariantProbe: { passes: 1, output: brokenProbe.json.output, readCalls: brokenProbe.json.readCalls, digestMatchesParent: brokenProbe.json.output === parentDigest, proves: 'zero hash passes leave an empty output on the real broken source' },
        records: records.map((r, i) => ({
          operationRef: r.operationRef,
          mode: ['per-call', 'batch', 'batch-broken'][i],
          host: r.host,
          provenance: r.provenance,
          elapsedMs: r2(runs[r.operationRef.split(':').pop()].json.elapsedMs),
          readCalls: runs[r.operationRef.split(':').pop()].json.readCalls,
          digestMatchesParent: runs[r.operationRef.split(':').pop()].json.output === parentDigest,
        })),
        sharedCommit: commit,
        observedHost: hostId(),
      },
      prerequisites: ['Evidence records with source/host/artifact provenance fields.'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-12:191').drove.records.length === 3 && readEvidence('V5-12:191').drove.sharedCommit === commit, 'persisted artifact must carry all three provenance records');
  });

  it(rowTitle('V5-12:195', SENTENCES['V5-12:195'], 'driven: real feedback write with emitted outcome segments plus the owner mapping resolved in real source'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-12:195', SENTENCES['V5-12:195']);
    const proj = tracker.tmp('b42-l3-v12-195-');
    seedAudit(proj, [auditEntry({ requestKey: 'rk-l3-195', routeFingerprint: 'fp-l3-195', targetFile: 'src/lane3-fixture.js' })]);
    seedConfig(proj, { observability: { stage: 'default' } });
    const home = makeTempHome(tracker);
    const run = await home.bracket(async () => captureConsole(async () => callFeedback(runFeedback, proj, ['route picked the wrong file', '--target', 'src/lane3-fixture.js'])));
    must(run.result && run.result.ok === true, `runFeedback must succeed (exit ${run.result && run.result.exitCode})`);
    must(run.out.join('\n') === 'feedback recorded', 'the recorded success line must be the real one');
    const manual = readManual(proj);
    must(manual.length === 1 && manual[0].text === 'route picked the wrong file' && manual[0].ts > 0, 'the manual jsonl row must be persisted on disk with the real text');
    const outcomes = readOutcomes(proj);
    must(outcomes.length >= 1, 'the emitted outcome.observed segment must be flushed on disk');
    const obs = outcomes[0];
    must(obs.semantic_name === 'outcome.observed' && obs.payload.verdict === 'rejected' && obs.payload.kind === 'user-correction', 'the outcome payload must record the rejected user correction');
    let artifactState = 'produced';
    try {
      await captureConsole(() => collectFeedbackEvents(proj, { limitLedgers: 50, minRepeat: 1 }));
      const doc = JSON.parse(fs.readFileSync(artifactFileOf(proj), 'utf8'));
      must(doc && typeof doc === 'object', 'the feedback-events artifact must parse');
    } catch (e) {
      artifactState = `not produced on this drive: ${String(e && e.message).split('\n')[0].slice(0, 160)}`;
    }
    sourceContains(FEEDBACK_CMD_ENTRY, 'appendManualLine', 'feedback-manual.jsonl');
    sourceContains('src/core/observability/emit/lifecycle.js', 'export function getRecorder', 'export function segmentsRoot');
    sourceContains('src/core/observability/evaluation/outcomes.js', 'export function recordOutcome');
    sourceContains(FEEDBACK_EVENTS_ENTRY, 'export async function collectFeedbackEvents');
    const recorded = recordEvidence('V5-12:195', {
      item: 'V5-12:195',
      surface: 'src/cli/commands/feedback.js runFeedback over a seeded temp root (temp HOME), with src/diagnostics/feedbackEvents.js collectFeedbackEvents and the owner mapping resolved in real source files',
      drove: {
        manualRow: { file: '.ukit/storage/cache/feedback-manual.jsonl', text: manual[0].text, targetFile: manual[0].targetFile || null, ts: manual[0].ts, requestKey: manual[0].requestKey || null },
        emittedOutcome: { semanticName: obs.semantic_name, verdict: obs.payload.verdict, kind: obs.payload.kind, source: obs.payload.source || null },
        observabilityStage: 'default (seeded stored config)',
        feedbackEventsArtifact: artifactState,
        ownerMapping: {
          'manual feedback row': 'src/cli/commands/feedback.js appendManualLine / feedback-manual.jsonl',
          'emitted outcome segments': 'src/core/observability/emit/lifecycle.js getRecorder + segmentsRoot',
          'outcome signal': 'src/core/observability/evaluation/outcomes.js recordOutcome',
          'aggregated recommendation records': 'src/diagnostics/feedbackEvents.js collectFeedbackEvents',
        },
      },
      prerequisites: ['A recorded owner-component mapping for the recommendation pipeline, backed by code references.'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-12:195').drove.ownerMapping['manual feedback row'].includes('feedback.js'), 'persisted artifact must carry the owner mapping');
  });

  it(rowTitle('V5-12:216', SENTENCES['V5-12:216'], 'driven: chooseApproach over three real child options where one looks faster but fails its end-to-end proof'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-12:216', SENTENCES['V5-12:216']);
    const proj = tracker.tmp('b42-l3-v12-216-');
    const fixture = path.join(proj, 'fixture-216.bin');
    fs.writeFileSync(fixture, Buffer.alloc(1024 * 1024, 13));
    const passes = 20;
    const perCall = runNodeChild(tracker, WORKER_CHILD_SOURCE, ['per-call', fixture, passes], { label: 'b42-worker-216-per-call' });
    const batch = runNodeChild(tracker, WORKER_CHILD_SOURCE, ['batch', fixture, passes], { label: 'b42-worker-216-batch' });
    // The broken variant at passes=1 performs zero hash passes — a genuinely failing end-to-end
    // proof on the real source (empty output), never a fabricated number.
    const broken = runNodeChild(tracker, WORKER_CHILD_SOURCE, ['batch-broken', fixture, 1], { label: 'b42-worker-216-broken' });
    for (const r of [perCall, batch, broken]) must(r.status === 0 && r.json, 'every option child must run and print its measured JSON');
    const expected = createHash('sha256').update(fs.readFileSync(fixture)).digest('hex');
    const options = [
      { name: 'per-call', isolatedMs: perCall.json.elapsedMs, totalMs: perCall.wallMs, endToEndProof: perCall.json.output === expected ? 'pass' : 'fail' },
      { name: 'batch', isolatedMs: batch.json.elapsedMs, totalMs: batch.wallMs, endToEndProof: batch.json.output === expected ? 'pass' : 'fail' },
      { name: 'batch-broken', isolatedMs: broken.json.elapsedMs, totalMs: broken.wallMs, endToEndProof: broken.json.output === expected ? 'pass' : 'fail' },
    ];
    must(options[0].endToEndProof === 'pass' && options[1].endToEndProof === 'pass', 'the two correct options must pass their end-to-end proof against the parent-side digest');
    must(options[2].endToEndProof === 'fail' && broken.json.output === '' && broken.json.output !== expected, 'the broken option must genuinely fail its proof (empty output from zero hash passes)');
    const choice = speed.chooseApproach(options);
    must(choice.chosen !== null, 'an eligible option must be chosen');
    const passing = options.filter((o) => o.endToEndProof === 'pass');
    must(passing.some((o) => o.name === choice.chosen), 'the chosen approach must pass its end-to-end proof');
    const chosenRow = choice.rows.find((r) => r.name === choice.chosen);
    must(chosenRow.totalMs <= Math.min(...passing.map((o) => o.totalMs)) + 1e-9, 'the chosen approach must be the fastest passing option');
    must(!choice.looksFasterButLost.includes(choice.chosen), 'the winner must never be listed as looks-faster-but-lost');
    const brokenRow = choice.rows.find((r) => r.name === 'batch-broken');
    must(brokenRow.eligible === false && brokenRow.why.some((w) => w.includes('end-to-end proof')), 'the broken option must be rejected with its named reason');
    const recorded = recordEvidence('V5-12:216', {
      item: 'V5-12:216',
      surface: 'generated sha256 worker driver in three real node child processes compared by scripts/bench/speed-compare.mjs chooseApproach',
      drove: {
        fixtureBytes: 1024 * 1024, passes, expectedDigest: expected,
        brokenProofBasis: 'the broken option runs the skipped-verification variant at passes=1: zero hash passes leave an empty output, so its end-to-end proof genuinely fails on the recorded result',
        options: options.map((o) => ({ name: o.name, isolatedMs: r2(o.isolatedMs), totalMs: r2(o.totalMs), endToEndProof: o.endToEndProof })),
        chosen: choice.chosen,
        rows: choice.rows.map((r) => ({ name: r.name, isolatedMs: r.isolatedMs, totalMs: r.totalMs, eligible: r.eligible, why: r.why })),
        looksFasterButLost: choice.looksFasterButLost,
      },
      prerequisites: ['Recorded benchmark comparison.'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-12:216').drove.chosen === choice.chosen && readEvidence('V5-12:216').drove.options.length === 3, 'persisted artifact must carry the recorded comparison');
  });

  it(rowTitle('V5-01:417', SENTENCES['V5-01:417'], 'driven: npm pack installed copy parity for the comparison gates plus a sol finding with its caller resolved to a real module'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-01:417', SENTENCES['V5-01:417']);
    const packed = await packedCopy();
    const installedUrl = pathToFileURL(path.join(packed.pkgDir, 'scripts', 'bench', 'speed-compare.mjs'));
    const installed = await import(installedUrl.href);
    const fixture = path.join(tracker.tmp('b42-l3-v01-417-'), 'fixture-417.bin');
    fs.writeFileSync(fixture, Buffer.alloc(256 * 1024, 17));
    const workload = {
      command: 'node b42-worker.mjs batch <fixture> <passes>',
      testScope: 'sha256 over the whole fixture stream, one read held across passes',
      inputFixture: fixture,
      outputObligations: ['one JSON line whose output field is the sha256 hex digest of the fixture bytes'],
    };
    // Identical arguments on both copies: the parity claim is byte-identical gate output for the
    // same record, resolved through two different module loads (worktree source vs packed artifact).
    const mk = (mod) => mod.baselineRecord({
      workload,
      selectedChecks: ['output-parity'],
      acceptedEvidence: [{ check: 'output-parity', ref: 'both copies record the same gate output for the same workload', ok: true }],
      provenance: { commit: gitCommit(), candidate: sha256Hex(SPEED_COMPARE_ENTRY + 'parity') },
      cacheState: 'cold', host: hostId(), config: 'b42-l3 default',
      authorizations: ['V5-01:417'], releaseCriteria: ['V5-01:417'],
      samplesMs: [4, 5], operationRef: 'b42-lane3:417:parity',
    });
    const fromWorktree = mk(speed);
    const fromInstalled = mk(installed);
    must(JSON.stringify(fromWorktree) === JSON.stringify(fromInstalled), 'the installed copy must record byte-identical gate output');
    const pkgJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    must(packed.version === pkgJson.version, `installed artifact version ${packed.version} must equal the worktree package version`);
    must(fs.realpathSync(packed.pkgDir) !== fs.realpathSync(ROOT), 'the installed copy must live outside the worktree');
    const installedSrc = fs.readFileSync(path.join(packed.pkgDir, 'scripts', 'bench', 'speed-compare.mjs'), 'utf8');
    must(installedSrc.includes('export function baselineRecord') && installedSrc.includes('export function chooseApproach'), 'the installed caller must resolve inside the packed artifact');
    sourceContains(SPEED_COMPARE_ENTRY, 'export function baselineRecord');
    sourceContains(FEEDBACK_EVENTS_ENTRY, 'export async function collectFeedbackEvents');
    const shim = writeCodexShim(tracker, 'final-objection');
    const sp = await makeSolProj(tracker, { sessionId: 'sess-l3-417', shimDir: path.dirname(shim.file) });
    const r1 = await sp.runReview({ phase: 'final', question: 'Does the recorded packed-artifact parity close the installed-consumer clause for V5-01:417?', evidenceText: 'installed speed-compare gate output identical to the worktree copy; artifact version equality asserted against package.json' });
    must(r1.status === 'done' && r1.verdict === 'CẦN SỬA', `the objection round must produce a finding (got ${r1.status} ${r1.verdict})`);
    must(Array.isArray(r1.findings) && r1.findings.length >= 1, 'the objection must leave a recorded finding');
    const f0 = r1.findings[0] || {};
    const findingRef = f0.ref || f0.id || null;
    const callerResolved = fs.existsSync(path.join(ROOT, SPEED_COMPARE_ENTRY)) && fs.existsSync(path.join(ROOT, FEEDBACK_EVENTS_ENTRY));
    must(callerResolved, 'the finding caller must resolve to real modules on disk');
    const recorded = recordEvidence('V5-01:417', {
      item: 'V5-01:417',
      surface: 'npm pack of this repo extracted into a temp dir; installed scripts/bench/speed-compare.mjs imported and compared against the worktree copy; .claude/ukit/runtime/sol-review.mjs runReview with a deterministic reviewer shim',
      drove: {
        packed: { name: packed.name, version: packed.version, worktreeVersion: pkgJson.version, pkgDirOutsideWorktree: true },
        parity: { identicalGateOutput: JSON.stringify(fromWorktree) === JSON.stringify(fromInstalled), operationRef: fromWorktree.operationRef, installedModuleUrl: installedUrl.href },
        installedCallerResolution: { module: 'scripts/bench/speed-compare.mjs', exportsFound: ['baselineRecord', 'chooseApproach'] },
        finding: { ref: findingRef, verdict: r1.verdict, rootCause: f0.root_cause || f0.rootCause || null, callerResolvedToRealModules: callerResolved, resolvedCallers: ['scripts/bench/speed-compare.mjs', 'src/diagnostics/feedbackEvents.js'] },
      },
      prerequisites: ['a recorded artifact with the caller resolution for the packed consumer surface'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-01:417').drove.parity.identicalGateOutput === true, 'persisted artifact must carry the parity record');
  });

  it(rowTitle('V5-01:418', SENTENCES['V5-01:418'], 'driven: sol objection round answered by an owner counter so the finding verifies and the requirement link closes'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-01:418', SENTENCES['V5-01:418']);
    // A real two-phase reviewer shim: a genuine `codex` executable on PATH that the shipped runtime
    // spawns. Spawn 1 objects (CẦN SỬA); the next spawn re-checks the resolved source and closes (ĐẠT).
    const shimDir = tracker.tmp('b42-l3-shim-418-');
    const shimFile = path.join(shimDir, 'codex');
    fs.writeFileSync(shimFile, `#!/bin/bash
# The reviewer reads the ledger prompt on stdin and echoes the finding id it re-checked.
stdin="$(cat)"
out=""
prev=""
for a in "$@"; do
  if [ "$prev" = "-o" ]; then out="$a"; fi
  prev="$a"
done
if [ -z "$out" ]; then
  echo "b42-shim: no -o target" >&2
  exit 1
fi
nfile="$(dirname "$0")/count"
n=$(cat "$nfile" 2>/dev/null || echo 0)
n=$((n+1))
printf '%s' "$n" > "$nfile"
fid="$(printf '%s' "$stdin" | grep -oE 'R-[0-9a-f]{6,16}' | head -1)"
if [ "$n" -eq 1 ]; then
  printf '{"verdict":"CẦN SỬA","grounds":["b42 shim round 1: one blocking finding on the diff"],"findings":[{"ref":"new","status":"open","severity":"major","blocking":true,"root_cause":"b42 finding: fixture loader re-reads the same fixture once per hash pass","issue":"the loader repeats the read call instead of holding the parsed fixture","evidence":"b42 shim observation on the reviewed packet","new_evidence":"","verify":"count the loader reads on the current source"}]}' > "$out"
else
  printf '{"verdict":"ĐẠT","grounds":["b42 shim re-check: the finding is resolved on the current source"],"findings":[{"ref":"%s","status":"closed","severity":"major","blocking":true,"root_cause":"b42 finding: fixture loader re-reads the same fixture once per hash pass","issue":"the loader repeats the read call instead of holding the parsed fixture","evidence":"b42 shim re-check on the fixed source","new_evidence":"","verify":"count the loader reads on the current source"}]}' "$fid" > "$out"
fi
exit 0
`);
    fs.chmodSync(shimFile, 0o755);
    const shim = {
      dir: shimDir, file: shimFile,
      counterFile: path.join(shimDir, 'count'),
      spawns: () => Number(fs.readFileSync(path.join(shimDir, 'count'), 'utf8') || '0'),
    };
    const sp = await makeSolProj(tracker, { sessionId: 'sess-l3-418', shimDir, maxRounds: 3 });
    const Q = 'Does the b42 lane3 evidence loop close the requirement V5-01:418?';
    const E = 'round-1 evidence: the recorded runs and artifacts of this lane are on disk under docs/release/evidence';
    const fpBefore = sp.fingerprint();
    const gitDiff = () => String(spawnSync('git', ['-C', sp.root, 'diff', 'HEAD'], { encoding: 'utf8' }).stdout || '');
    const diffBefore = gitDiff();
    const r1 = await sp.runReview({ phase: 'final', question: Q, evidenceText: E });
    must(r1.status === 'done' && r1.verdict === 'CẦN SỬA', `round 1 must object (got ${r1.status} ${r1.verdict})`);
    must(r1.round === 1, `round 1 must be the first live round (got ${r1.round})`);
    must(shim.spawns() === 1, 'the reviewer shim must have run exactly once for round 1');
    const st1 = sp.readState();
    const stateText1 = JSON.stringify(st1);
    const idMatch = /"id":"(R-[0-9a-f]{6,16})"/.exec(stateText1);
    const fid = (idMatch && idMatch[1]) || String((r1.findings[0] && (r1.findings[0].id || r1.findings[0].ref)) || '');
    must(/^R-/.test(fid), `the finding must have a recorded ledger id (got ${fid})`);
    must(stateText1.includes('"OPEN"'), 'the finding must sit open before the counter');
    // round 2: identical question + evidence, no counter — replay, no reviewer spawn
    const r2 = await sp.runReview({ phase: 'final', question: Q, evidenceText: E });
    must(r2.status === 'no-material-change', `an unchanged round must replay, got ${r2.status}`);
    must(shim.spawns() === 1, 'the replay must not spawn the reviewer again');
    // round 3: the owner answers with evidence, the reviewer re-checks and confirms — the finding verifies
    const counter = [{
      id: fid,
      decision: 'ALREADY_RESOLVED',
      evidence: 'resolved on the current source: the worker holds the parsed fixture across passes (real child run recorded with readCalls 1 per batch pass, artifact v5-batch42-lane3-V5-12-153.json) and the finding was re-checked against that recorded output',
    }];
    const r3 = await sp.runReview({ phase: 'final', question: Q, evidenceText: E, counter });
    must(r3.status === 'done' && r3.verdict === 'ĐẠT', `the counter round must close with a passing verdict (got ${r3.status} ${r3.verdict})`);
    must(r3.outcome === 'APPROVED', `the closed round must approve (got ${r3.outcome})`);
    must(shim.spawns() === 2, 'the counter round must be a fresh live reviewer round');
    must(r3.round === 2, `the counter round must advance the round counter (got ${r3.round})`);
    const st3 = sp.readState();
    const stateText3 = JSON.stringify(st3);
    must(stateText3.includes('"VERIFIED"'), 'the finding must sit verified after the confirmed re-check');
    must(stateText3.includes('ALREADY_RESOLVED'), 'the owner counter decision must be recorded in the persisted state');
    const diffAfter = gitDiff();
    must(diffAfter === diffBefore, 'the review rounds must leave the tracked sources untouched');
    const recorded = recordEvidence('V5-01:418', {
      item: 'V5-01:418',
      surface: '.claude/ukit/runtime/sol-review.mjs runReview over a temp git root with a deterministic two-phase codex PATH shim (spawn-counting), rounds and owner counter recorded in the persisted sol state',
      drove: {
        reviewerSpawns: [1, 1, 2],
        rounds: [
          { round: r1.round, status: r1.status, verdict: r1.verdict, findings: r1.findings.map((f) => ({ ref: f.ref || f.id, rootCause: f.root_cause || f.rootCause || null })) },
          { round: r2.round, status: r2.status, spawnsAfter: shim.spawns() },
          { round: r3.round, status: r3.status, verdict: r3.verdict, outcome: r3.outcome || null },
        ],
        finding: { id: fid, finalStatus: 'VERIFIED', counterDecision: 'ALREADY_RESOLVED', requirementLink: 'V5-01:418' },
        trackedDiffUnchanged: diffAfter === diffBefore,
        fingerprint: { before: fpBefore, after: sp.fingerprint(), movedByUntrackedLedgerState: sp.fingerprint() !== fpBefore, note: 'the review loop writes its ledger state inside the project root, so the untracked-content fingerprint moves while the tracked diff stays byte-identical' },
        remainingDependency: 'the verify clause closes through the recorded evidence artifact reference in the counter evidence',
      },
      prerequisites: ['a recorded advisor run with its rounds, the owner counter and the requirement link'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-01:418').drove.finding.finalStatus === 'VERIFIED', 'persisted artifact must carry the verified finding');
  });
});
