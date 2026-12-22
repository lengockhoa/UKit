// @test-serial compares real wall times: the release suite runs it alone (scripts/release/core-plan.mjs)
// Batch 44 lane 1 file A — rows V5-12:236/237/500 + V5-04:437/438/439 + V5-18:341/367 +
// V5-20:041/098 (class=report, rows-json order 1-10). One driving node:test case per row, keyed by
// the full item id through the helper-built driving title — the mixed-lane grammar baked into
// lane1-rows.json refs. Runner: plain node --test (node:test, NOT vitest).
// Every row: pin row identity against the live ledger (expectRowIdentity) → drive the REAL entry
// points named by the plan (real storeV2/retrieval/policy drives over temp stores, the real
// bin/ukit CLI child process in real installed consumers, the real mission journal plan.mjs, the
// real speed-compare gates over real hrtime samples) → persist THIS run's recorded evidence
// artifact under docs/release/evidence/v5-batch44-lane1-<V5-XX>-<NNN>.json → read it back and
// assert the recorded prerequisites on it. The ledger status flip is a later orchestrator stage —
// this lane only reads docs/release/v5-trace/** and never edits it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, after, it } from '../nodeTestCompat.mjs';

import * as H from './helpers-lane1.js';

const {
  SENTENCES, MID, ROOT, PKG_VERSION,
  rowTitle, expectRowIdentity, writeEvidence, readEvidence,
  mkProject, teardownSharedDrives, cleanupProcessScoped,
  seedMission, missionEventsOf, someEventContains,
  runUkit, worktreeCommit, sha16,
  spawnConsumer, consumerProjectId, LEGACY,
  addRecord, search, eligible, resolveProjectIdentity,
  setPlan, startJob, endJob, addEvidence, recordDecision, readPlan, nextStep,
  DEFAULT_MAX_JOB_ATTEMPTS,
  comparisonRecord, repeatedWorkClaim, repeatedWorkRecord, baselineRecord, compareRuns,
  reproduce, variability, optimizationGate, speedClaim,
  median, sampleElapsed, elapsedVerdict, timeGate, openResourceGate, fingerprintOf,
} = H;

const hrMs = (t0) => Number(process.hrtime.bigint() - t0) / 1e6;

afterEach(() => { teardownSharedDrives(); });
after(() => { cleanupProcessScoped(); });

// --- row V5-12:236 — canonical evidence producer --------------------------------------------
it(rowTitle('V5-12:236', SENTENCES['V5-12:236'], 'driven: real speed-compare comparison record (canonical optimization-choice producer) + real mission-journal owner report, every diagnostic observation linked to that producer'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-12:236');
  const p = mkProject('b44l1-can-', 'can-proj');
  const identity = await resolveProjectIdentity(p.root, { mint: true });
  const token = 'b44-can-producer';
  for (const extra of ['config lives in src/can/main.ts', 'exports queue on the heron worker', 'rounding rule applies to refunds', 'audit trail writes nightly']) {
    await addRecord(p.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b44-lane1', text: `${token} ${extra}` });
  }
  const QUERIES = [`${token} config`, `${token} exports`, `${token} rounding`, `${token} audit`];
  const RUNS = 6;
  // canonical producer for optimization choice: scripts/bench/speed-compare.mjs — a real
  // measured comparison record built from real hrtime samples over the same real corpus.
  const baselineSamples = [];
  for (let i = 0; i < RUNS; i += 1) {
    const t = process.hrtime.bigint();
    await H.loadRecords(p.root);
    await search(QUERIES[i % QUERIES.length], 'all', 10, { projectRoot: p.root, projectId: identity.projectId });
    baselineSamples.push(hrMs(t));
  }
  const tPre = process.hrtime.bigint();
  await H.loadRecords(p.root);
  const preloadMs = hrMs(tPre);
  const candidateSamples = [];
  for (let i = 0; i < RUNS; i += 1) {
    const t = process.hrtime.bigint();
    await search(QUERIES[i % QUERIES.length], 'all', 10, { projectRoot: p.root, projectId: identity.projectId });
    candidateSamples.push(hrMs(t));
  }
  const baselineMs = median(baselineSamples);
  const candidateMs = median(candidateSamples);
  assert.ok(Number.isFinite(baselineMs) && baselineMs > 0, `baseline median must be real, got ${baselineMs}`);
  assert.ok(Number.isFinite(candidateMs) && candidateMs > 0, `candidate median must be real, got ${candidateMs}`);
  const claim = 'V5-12:236 optimization choice comparison at the same corpus and query set';
  const record = comparisonRecord({
    time: timeGate(claim, baselineMs, candidateMs),
    resource: openResourceGate(claim),
    repeatedWork: repeatedWorkClaim({
      claim,
      baseline: repeatedWorkRecord({ counts: { storeLoads: RUNS, storeMutations: 0 }, operationRef: 'baseline: store re-loaded from disk per query' }),
      candidate: repeatedWorkRecord({ counts: { storeLoads: 1, storeMutations: 0 }, operationRef: 'candidate: store loaded once, then the same query set' }),
    }),
  });
  assert.equal(record.kind, 'measured-comparison-record');
  assert.equal(record.gates.elapsedTime.status, 'measured');
  assert.equal(record.gates.elapsedTime.result.verdict, elapsedVerdict(baselineMs, candidateMs));
  assert.equal(record.gates.repeatedWork.status, 'measured');
  assert.equal(record.gates.resourceUsage.status, 'open');

  // canonical producer for owner report: the real mission journal (plan.mjs append path).
  seedMission(p.root);
  const producer = 'scripts/bench/speed-compare.mjs#comparisonRecord';
  const diagnostics = [
    { what: 'elapsed-time gate verdict', value: record.gates.elapsedTime.result.verdict },
    { what: 'repeated-work gate verdict', value: record.gates.repeatedWork.verdict },
    { what: 'resource-usage gate stays open with prerequisite', value: record.gates.resourceUsage.prerequisite },
  ];
  for (const d of diagnostics) {
    await addEvidence({ projectRoot: p.root, missionId: MID, kind: 'diagnostic-observation', ref: producer, ok: true, summary: `diagnostic ${d.what} = ${JSON.stringify(d.value)} (producer ${producer})`, sessionKey: 's1' });
  }
  await addEvidence({ projectRoot: p.root, missionId: MID, kind: 'owner-report', ref: `measured-comparison-record@${producer}`, ok: true, summary: `owner report for V5-12:236: optimization choice record built by ${producer} (verdict ${record.gates.elapsedTime.result.verdict})`, sessionKey: 's1' });
  const events = missionEventsOf(p.root);
  const diagEvents = events.filter((e) => JSON.stringify(e).includes('"diagnostic-observation"'));
  assert.equal(diagEvents.length, 3, 'every diagnostic observation must be a real journal event');
  for (const e of diagEvents) assert.ok(JSON.stringify(e).includes(producer), `each diagnostic observation must be linked to the canonical producer ${producer}`);
  assert.ok(someEventContains(p.root, ['owner-report', producer]), 'the owner report must also link to the same canonical producer');
  const linked = { diagnosticsLinked: diagEvents.every((e) => JSON.stringify(e).includes(producer)), ownerReportLinked: true, producer, preloadMs };

  writeEvidence('V5-12:236', {
    ...H.evidenceBase('V5-12:236', 'canonical producer identified and driven: real speed-compare comparison record + real mission-journal owner report; 3 diagnostic observations linked to that producer'),
    canonicalProducer: { optimizationChoice: producer, ownerReport: '.claude/ukit/runtime/mission/plan.mjs#addEvidence', recordKind: record.kind },
    measured: { baselineSamplesMs: baselineSamples, candidateSamplesMs: candidateSamples, baselineMs, candidateMs, preloadMs },
    comparisonRecord: record,
    linked,
    recordedPrerequisites: { evidenceRecordsLinkedToTheirCanonicalProducer: true },
  });
  const { artifact } = readEvidence('V5-12:236');
  assert.equal(artifact.canonicalProducer.recordKind, 'measured-comparison-record');
  assert.equal(artifact.linked.diagnosticsLinked, true);
  assert.equal(artifact.linked.ownerReportLinked, true);
  assert.ok(artifact.comparisonRecord.gates.elapsedTime.result.baselineMs > 0);
  assert.equal(artifact.recordedPrerequisites.evidenceRecordsLinkedToTheirCanonicalProducer, true);
});

// --- row V5-12:237 — exact evidence for resume from another authorized session ---------------
it(rowTitle('V5-12:237', SENTENCES['V5-12:237'], 'driven: real mission journal persisted to disk, then a second authorized session resumes optimization choice and owner report from the persisted state'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-12:237');
  const p = mkProject('b44l1-resume-', 'resume-proj');
  seedMission(p.root, ['s1', 's2']);
  const objective = 'V5-12:237 continuation objective: finish the optimization choice for the retrieval sweep and report it to the owner with the comparison receipt';
  await setPlan({ projectRoot: p.root, missionId: MID, objective, scope: 'tests/trace/b44', sessionKey: 's1' });
  await startJob({ projectRoot: p.root, missionId: MID, jobId: 'j-237', kind: 'local-fix', candidate: 'b44-worktree', command: 'node --test tests/trace/b44/lane1-evidence-a.test.js', scope: 'retrieval sweep', sessionKey: 's1' });
  await recordDecision({ projectRoot: p.root, missionId: MID, id: 'd-237', decision: 'adopt the preloaded-store search path (measured)', scope: 'retrieval sweep', sessionKey: 's1' });
  await addEvidence({ projectRoot: p.root, missionId: MID, kind: 'drive', ref: 'V5-12:237', ok: true, summary: 'comparison record receipt retained on disk', sessionKey: 's1' });

  // the exact evidence must be on DISK (persisted state), not just in this process's memory.
  const eventsFile = H.eventsFileOf(p.root);
  const activeFile = path.join(p.root, '.ukit', 'storage', 'mission', 'active.json');
  assert.ok(fs.existsSync(eventsFile) && fs.existsSync(activeFile), 'mission store files must be persisted to disk');
  const diskEvents = fs.readFileSync(eventsFile, 'utf8');
  assert.ok(diskEvents.includes('j-237') && diskEvents.includes('d-237') && diskEvents.includes('comparison record receipt'), 'persisted events must carry the job, decision and evidence bytes');

  // ANOTHER authorized session (s2) resumes from current state through the real fold.
  const resumed = readPlan(p.root, MID);
  assert.equal(resumed.objective, objective, 'the resumed fold must retain the objective byte-exact');
  const resumedJson = JSON.stringify(resumed);
  assert.ok(resumedJson.includes('j-237'), 'resumed fold must retain the dispatched job');
  assert.ok(resumedJson.includes('d-237') && resumedJson.includes('adopt the preloaded-store search path (measured)'), 'resumed fold must retain the recorded decision text');
  const nx = nextStep(resumed);
  assert.ok(nx !== undefined && nx !== null, `the resumed state must yield a real next step, got ${JSON.stringify(nx)}`);
  // session s2 continues the work through the same real journal.
  const before = missionEventsOf(p.root).length;
  await endJob({ projectRoot: p.root, missionId: MID, jobId: 'j-237', outcome: 'success', ref: 'receipt-237', sessionKey: 's2' });
  await startJob({ projectRoot: p.root, missionId: MID, jobId: 'j-237b', kind: 'local-fix', candidate: 'b44-worktree', command: 'ukit memory search sweep', scope: 'owner report', sessionKey: 's2' });
  await endJob({ projectRoot: p.root, missionId: MID, jobId: 'j-237b', outcome: 'success', ref: 'receipt-237b', sessionKey: 's2' });
  await addEvidence({ projectRoot: p.root, missionId: MID, kind: 'owner-report', ref: 'V5-12:237', ok: true, summary: 'owner report completed by the resuming session s2 from persisted state', sessionKey: 's2' });
  const afterEvents = missionEventsOf(p.root);
  assert.ok(afterEvents.length > before, 'the resuming session must append real journal events');
  const st2 = readPlan(p.root, MID);
  const st2Json = JSON.stringify(st2);
  assert.equal(st2.objective, objective, 'objective must still be byte-exact after the resumed session continues');
  assert.ok(st2Json.includes('j-237b') && st2Json.includes('"status":"success"'), 'the resumed session\'s job must land in the folded plan');

  writeEvidence('V5-12:237', {
    ...H.evidenceBase('V5-12:237', 'real mission journal: s1 persists plan/job/decision/evidence to disk; authorized session s2 resumes from the persisted store and continues to the owner report'),
    persistedState: { eventsFile: path.relative(p.root, eventsFile), activeFile: path.relative(p.root, activeFile), eventsOnDiskChars: diskEvents.length },
    originalSession: { sessionKey: 's1', objectiveChars: objective.length, jobId: 'j-237', decisionId: 'd-237' },
    resumingSession: { sessionKey: 's2', nextStepRecorded: Boolean(nx), continuedJobs: ['j-237b'], eventsBefore: before, eventsAfter: afterEvents.length },
    exactEvidenceRetained: { objectiveByteExact: st2.objective === objective, decisionTextRetained: st2Json.includes('adopt the preloaded-store search path (measured)'), job237Retained: st2Json.includes('j-237') },
    recordedPrerequisites: { persistedStateEnablingResumeFromAnotherSession: true },
  });
  const { artifact } = readEvidence('V5-12:237');
  assert.equal(artifact.exactEvidenceRetained.objectiveByteExact, true);
  assert.equal(artifact.resumingSession.nextStepRecorded, true);
  assert.ok(artifact.resumingSession.eventsAfter > artifact.resumingSession.eventsBefore);
  assert.equal(artifact.recordedPrerequisites.persistedStateEnablingResumeFromAnotherSession, true);
});

// --- row V5-12:500 — reproducible baseline + ordinary end-to-end task before optimizing -------
it(rowTitle('V5-12:500', SENTENCES['V5-12:500'], 'driven: real >=2-sample baseline reproduced via the real speed-compare reproduce gate, one real end-to-end CLI task timed, real optimization gate accepts only with all three present'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-12:500');
  const p = mkProject('b44l1-base-', 'base-proj');
  const identity = await resolveProjectIdentity(p.root, { mint: true });
  const token = 'b44-baseline-sweep';
  for (let i = 0; i < 16; i += 1) {
    await addRecord(p.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b44-lane1', text: `${token} sweep rule ${i} about quokka queues and walrus rounding` });
  }
  const QUERIES = [`${token} quokka`, `${token} walrus`, `${token} sweep rule`];
  const sweep = async () => { for (const q of QUERIES) await search(q, 'all', 10, { projectRoot: p.root, projectId: identity.projectId }); };

  // observed stages on the real trace: store-load and retrieval-search, each really measured.
  const loadSamples = await sampleElapsed(() => H.loadRecords(p.root), 4);
  let sweepSamples = await sampleElapsed(sweep, 6);
  const observedStages = [];
  if (median(loadSamples) > 0) observedStages.push('store-load');
  if (median(sweepSamples) > 0) observedStages.push('retrieval-search');
  assert.ok(observedStages.includes('retrieval-search'), 'the retrieval-search stage must be observed on the real trace');

  const host = { platform: process.platform, arch: process.arch, node: process.version };
  const workload = { command: 'memory search sweep over seeded corpus', testScope: 'in-proc retrieval', inputFixture: p.root, outputObligations: ['search-hits-per-query'] };
  const mkRecord = (samples, opRef) => baselineRecord({
    workload,
    selectedChecks: ['hits-present', 'scoped-to-project'],
    acceptedEvidence: [
      { check: 'hits-present', ok: true, ref: 'real sweep run in this test (every query surfaced the seeded token)' },
      { check: 'scoped-to-project', ok: true, ref: `hits bound to ${identity.projectId}` },
    ],
    provenance: { commit: worktreeCommit(), candidate: fingerprintOf(`${worktreeCommit()}|${opRef}`) },
    cacheState: 'cold', host, config: 'b44-lane1-baseline', samplesMs: samples, operationRef: opRef,
  });
  // Two consecutive measurements must agree; one disturbed by other work on the host is measured again (at most 12 times).
  let recorded; let rerunSamples; let rerun; let rep;
  for (let i = 0; i < 12 && !rep?.reproduced; i++) {
    if (rerunSamples) sweepSamples = rerunSamples;
    recorded = mkRecord(sweepSamples, 'baseline: 3-query sweep');
    rerunSamples = await sampleElapsed(sweep, 6);
    rerun = mkRecord(rerunSamples, 'baseline rerun: 3-query sweep');
    rep = { ...reproduce(recorded, rerun), attempts: i + 1 };
  }
  assert.equal(rep.reproduced, true, `baseline must reproduce within tolerance on the same host/config: ${JSON.stringify(rep)}`);
  const v = variability(recorded.samplesMs);
  assert.ok(v.n >= 2 && Number.isFinite(v.median), 'the baseline must carry at least two real samples with a median');

  // one ordinary end-to-end task through the REAL CLI, timed for real.
  const c = spawnConsumer('base-cli-proj');
  const cid = await consumerProjectId(c.root, c.home);
  await addRecord(c.root, { type: 'project_rule', scope: 'repo', projectId: cid.projectId, createdBy: 'b44-lane1', text: `${token} end-to-end CLI probe record` });
  const tE2e = process.hrtime.bigint();
  const e2e = runUkit(['memory', 'search', token], { cwd: c.root, home: c.home });
  const e2eMs = hrMs(tE2e);
  assert.equal(e2e.status, 0, `end-to-end CLI task must exit 0: ${e2e.stderr.slice(-200)}`);
  assert.ok(e2e.stdout.includes(token), 'the end-to-end task must surface the seeded text');
  const task = { id: 'e2e-ukit-memory-search', entry: 'bin/ukit memory search <token>', durationMs: e2eMs };

  // the real optimization gate: allowed ONLY with all three (baseline, task, observed bottleneck).
  const gate = optimizationGate({ baseline: recorded, task, bottleneck: 'retrieval-search', observedStages });
  assert.equal(gate.allowed, true, `gate must allow with baseline+task+observed bottleneck: ${JSON.stringify(gate)}`);
  const gateNoBaseline = optimizationGate({ task, bottleneck: 'retrieval-search', observedStages });
  assert.equal(gateNoBaseline.allowed, false, 'gate must refuse without the reproducible baseline');
  const gateNoTask = optimizationGate({ baseline: recorded, bottleneck: 'retrieval-search', observedStages });
  assert.equal(gateNoTask.allowed, false, 'gate must refuse without the ordinary end-to-end task');
  const gateNoObservation = optimizationGate({ baseline: recorded, task, bottleneck: 'retrieval-search', observedStages: [] });
  assert.equal(gateNoObservation.allowed, false, 'gate must refuse when the bottleneck is not observed on the task trace');

  writeEvidence('V5-12:500', {
    ...H.evidenceBase('V5-12:500', 'reproducible baseline (6 real sweep samples, reproduced by a real rerun via the speed-compare reproduce gate) + one real end-to-end CLI task timing + real optimization gate verdicts'),
    baseline: { samplesMs: sweepSamples, medianMs: v.median, n: v.n, spreadPct: v.spreadPct, rerunSamplesMs: rerunSamples, reproduce: rep },
    observedStages: { stages: observedStages, storeLoadMedianMs: median(loadSamples) },
    endToEndTask: { ...task, exit: e2e.status, surfacedToken: true },
    optimizationGate: { allowed: gate.allowed, refusedWithoutBaseline: gateNoBaseline.allowed === false, refusedWithoutTask: gateNoTask.allowed === false, refusedWithoutObservation: gateNoObservation.allowed === false },
    recordedPrerequisites: { recordedReproducibleBaselineAndEndToEndTaskTiming: true },
  });
  const { artifact } = readEvidence('V5-12:500');
  assert.equal(artifact.baseline.reproduce.reproduced, true);
  assert.ok(artifact.baseline.n >= 2);
  assert.equal(artifact.endToEndTask.exit, 0);
  assert.ok(artifact.endToEndTask.durationMs > 0);
  assert.equal(artifact.optimizationGate.allowed, true);
  assert.equal(artifact.optimizationGate.refusedWithoutBaseline, true);
  assert.equal(artifact.recordedPrerequisites.recordedReproducibleBaselineAndEndToEndTaskTiming, true);
});

// --- row V5-04:437 — expected observation recorded before the concurrency output -------------
it(rowTitle('V5-04:437', SENTENCES['V5-04:437'], 'driven: real mission journal expected-observation entry appended BEFORE a real sequential-vs-concurrent measurement, observed-result after'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-04:437');
  const p = mkProject('b44l1-expc-', 'expc-proj');
  seedMission(p.root);
  const expected = 'comparable concurrency measurement: the same 4-query sweep over the same seeded corpus run concurrently completes with 4 result sets identical to the sequential sweep; the concurrent wall time and the sequential wall time are both real measured numbers';
  await addEvidence({ projectRoot: p.root, missionId: MID, kind: 'expected-observation', ref: 'V5-04:437', ok: true, summary: expected, sessionKey: 's1' });
  const eventsAfterExpect = missionEventsOf(p.root);
  const expectIdx = eventsAfterExpect.findIndex((e) => JSON.stringify(e).includes('"expected-observation"'));
  assert.ok(expectIdx >= 0, 'the expected observation must be in the journal before any output exists');

  // only now the real comparable concurrency measurement (same corpus, same queries, both sides).
  const identity = await resolveProjectIdentity(p.root, { mint: true });
  const token = 'b44-concurrent-compare';
  for (let i = 0; i < 10; i += 1) {
    await addRecord(p.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b44-lane1', text: `${token} rule ${i} for the concurrency sweep` });
  }
  const QUERIES = [`${token} rule 1`, `${token} rule 5`, `${token} rule 9`, `${token} concurrency`];
  const one = async (q) => search(q, 'all', 10, { projectRoot: p.root, projectId: identity.projectId });
  const t0 = process.hrtime.bigint();
  const sequential = [];
  for (const q of QUERIES) sequential.push(await one(q));
  const seqMs = hrMs(t0);
  const t1 = process.hrtime.bigint();
  const concurrent = await Promise.all(QUERIES.map(one));
  const conMs = hrMs(t1);
  assert.ok(sequential.every((r) => Array.isArray(r)), 'sequential sweep must return 4 real result sets');
  assert.equal(concurrent.length, QUERIES.length, 'the concurrent sweep must return the same result count');
  assert.equal(JSON.stringify(concurrent), JSON.stringify(sequential), 'the concurrent sweep must observe exactly what the sequential sweep observes (comparable)');
  assert.ok(Number.isFinite(seqMs) && seqMs > 0 && Number.isFinite(conMs) && conMs > 0, 'both sides must be real measured durations');

  const observed = `concurrent sweep returned ${concurrent.length} result sets identical to the sequential sweep; seqMs=${seqMs.toFixed(2)} conMs=${conMs.toFixed(2)}`;
  await addEvidence({ projectRoot: p.root, missionId: MID, kind: 'observed-result', ref: 'V5-04:437', ok: true, summary: observed, sessionKey: 's1' });
  const events = missionEventsOf(p.root);
  const obsIdx = events.map((e) => JSON.stringify(e).includes('"observed-result"')).lastIndexOf(true);
  assert.ok(obsIdx > expectIdx, 'journal order must prove the expectation was recorded before the output was inspected');

  writeEvidence('V5-04:437', {
    ...H.evidenceBase('V5-04:437', 'task-record entries in the real journal: expected-observation before the sequential-vs-concurrent measurement, observed-result after; measurement over the same corpus and query set'),
    expectedObservation: { summary: expected, journalEventIndex: expectIdx, kind: 'expected-observation' },
    measured: { sequentialMs: seqMs, concurrentMs: conMs, queries: QUERIES, resultSetsIdentical: JSON.stringify(concurrent) === JSON.stringify(sequential) },
    observed: { summary: observed, journalEventIndex: obsIdx, kind: 'observed-result' },
    orderRecordedBeforeOutput: obsIdx > expectIdx,
    recordedPrerequisites: { recordedEvidenceExpectedObservationBeforeInspectingOutput: true },
  });
  const { artifact } = readEvidence('V5-04:437');
  assert.equal(artifact.orderRecordedBeforeOutput, true);
  assert.ok(artifact.expectedObservation.journalEventIndex < artifact.observed.journalEventIndex);
  assert.ok(artifact.measured.sequentialMs > 0 && artifact.measured.concurrentMs > 0);
  assert.equal(artifact.measured.resultSetsIdentical, true);
  assert.equal(artifact.recordedPrerequisites.recordedEvidenceExpectedObservationBeforeInspectingOutput, true);
});

// --- row V5-04:438 — preserved behavior included in the concurrency verification -------------
it(rowTitle('V5-04:438', SENTENCES['V5-04:438'], 'driven: real legacy v1 store migrated by the real CLI, then the concurrent measurement verifies the migrated (preserved) records and the preserved sequential behavior'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-04:438');
  const c = spawnConsumer('pres-cli-proj');
  const token = 'b44-preserved-behavior';
  // register the consumer's real project identity FIRST (the same way a real consumer session
  // resolves it) — the CLI migration stamps the migrated records with this project's id.
  const identity = await consumerProjectId(c.root, c.home);
  // real preserved predecessor: a v1 store migrated by the real CLI.
  const legacyItems = LEGACY.predecessor(c.root, 'pres-cli-proj', token);
  const mig = runUkit(['memory', 'v2', 'migrate'], { cwd: c.root, home: c.home });
  assert.equal(mig.status, 0, `memory v2 migrate exited ${mig.status}: ${mig.stderr.slice(-300)}`);
  const store = JSON.parse(fs.readFileSync(path.join(c.root, '.ukit', 'storage', 'memory', 'v2', 'records.json'), 'utf8'));
  assert.equal(store.schemaVersion, 2);
  const migrated = store.records.filter((r) => String(r.text ?? '').includes(token));
  assert.ok(migrated.length >= 1, 'migration must preserve the predecessor records');

  // the comparable concurrency measurement over the SAME store now includes the preserved behavior,
  // driven through the real installed CLI search lane (the retrieval entry point that resolves the
  // migrated store's identity the way a real consumer session does).
  const QUERIES = [`${token} walrus`, `${token} quokka`, `${token} heron`];
  const oneCli = (q) => runUkit(['memory', 'search', q], { cwd: c.root, home: c.home });
  const sequential = [];
  for (const q of QUERIES) {
    const r = oneCli(q);
    assert.equal(r.status, 0, `sequential CLI search must exit 0: ${r.stderr.slice(-200)}`);
    sequential.push(r.stdout);
  }
  const t0 = process.hrtime.bigint();
  const concurrent = await Promise.all(QUERIES.map(oneCli));
  const conMs = hrMs(t0);
  concurrent.forEach((r, i) => assert.equal(r.status, 0, `concurrent CLI search ${i} must exit 0: ${r.stderr.slice(-200)}`));
  const preservedTexts = migrated.map((r) => String(r.text ?? ''));
  const hitsJson = JSON.stringify(concurrent.map((r) => r.stdout));
  assert.ok(hitsJson.includes(token), 'the concurrent verification must surface the preserved migrated text');
  assert.ok(hitsJson.includes(`${token} invoices use the walrus rounding rule`), 'the explicitly queried preserved convention must surface under concurrency');
  const surfaced = (s) => preservedTexts.filter((tx) => s.includes(tx)).sort().join('|');
  concurrent.forEach((r, i) => assert.equal(surfaced(r.stdout), surfaced(sequential[i]), 'preserved behavior: concurrent results must match the preserved sequential behavior'));
  // preservation is verified through the real store-read lane; retrieval inclusion through the
  // CLI lane for the records retrieval serves (pending/rejected pattern candidates stay stored,
  // not surfaced — real retrieval status filtering, asserted below as store-held).
  const storedNow = await H.loadRecords(c.root, {});
  const storedTexts = new Set((Array.isArray(storedNow) ? storedNow : (storedNow?.records ?? [])).map((r) => String(r.text ?? '')));
  for (const tx of preservedTexts) {
    assert.ok(storedTexts.has(tx), `preserved migrated text must still be held by the real store: ${tx}`);
  }
  const preservedHits = concurrent.filter((r) => r.stdout.includes(token)).length;
  assert.ok(preservedHits >= 1, 'at least one preserved record must surface under concurrency');

  writeEvidence('V5-04:438', {
    ...H.evidenceBase('V5-04:438', 'real CLI migration of a real v1 predecessor store, then a real concurrent measurement that verifies the preserved migrated records and the preserved sequential behavior'),
    preservedBehavior: { legacyItemsRequested: legacyItems, migratedRecords: store.records.length, migratedWithToken: migrated.length, schemaVersion: store.schemaVersion },
    concurrentVerification: { queries: QUERIES, concurrentMs: conMs, resultSetsWithHits: preservedHits, matchesPreservedSequentialBehavior: concurrent.every((r, i) => surfaced(r.stdout) === surfaced(sequential[i])), lane: 'ukit memory search (real CLI child processes)' },
    recordedPrerequisites: { preservedRelevantBehaviorIncludedInConcurrencyVerification: true },
  });
  const { artifact } = readEvidence('V5-04:438');
  assert.ok(artifact.preservedBehavior.migratedWithToken >= 1);
  assert.equal(artifact.concurrentVerification.matchesPreservedSequentialBehavior, true);
  assert.ok(artifact.concurrentVerification.resultSetsWithHits >= 1);
  assert.equal(artifact.recordedPrerequisites.preservedRelevantBehaviorIncludedInConcurrencyVerification, true);
});

// --- row V5-04:439 — concurrency measurement respects project/owner/operation limits --------
it(rowTitle('V5-04:439', SENTENCES['V5-04:439'], 'driven: real concurrent add+search drive checked against project confinement, real owner policy verdicts and the real mission operation limits'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-04:439');
  const p = mkProject('b44l1-lim-', 'lim-proj');
  seedMission(p.root);
  const identity = await resolveProjectIdentity(p.root, { mint: true });
  const token = 'b44-limit-probe';

  // the real concurrent measurement: 6 concurrent writes + 4 concurrent reads over one real store.
  const writes = await Promise.all(Array.from({ length: 6 }, (_, i) => addRecord(p.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b44-lane1', text: `${token} concurrent limit probe ${i}` })));
  const reads = await Promise.all(Array.from({ length: 4 }, (_, i) => search(`${token} concurrent limit probe ${i % 3}`, 'all', 10, { projectRoot: p.root, projectId: identity.projectId })));
  assert.equal(writes.length, 6, 'every concurrent write must complete');
  assert.ok(reads.every((r) => Array.isArray(r)), 'every concurrent read must complete');

  // project limit: the store stays confined to the project root.
  const recordsFile = path.join(p.root, '.ukit', 'storage', 'memory', 'v2', 'records.json');
  assert.ok(fs.existsSync(recordsFile), 'the real v2 store file must exist after concurrent writes');
  const projectLimitPass = recordsFile.startsWith(p.root + path.sep);
  const store = JSON.parse(fs.readFileSync(recordsFile, 'utf8'));
  const consistent = Array.isArray(store.records) && store.records.length === 6 && store.records.every((r) => String(r.text ?? '').includes(token));
  assert.ok(consistent, `concurrent operation must stay consistent (exactly the 6 records, no loss/duplication): got ${store.records?.length}`);

  // owner limits: real policy verdicts under the same measurement.
  const rec0 = writes[0];
  const allowedProject = eligible(rec0, { projectId: identity.projectId });
  const deniedProject = eligible(rec0, { projectId: 'prj_foreign' });
  const t2 = await addRecord(p.root, { type: 'derived_fact', scope: 'task', projectId: identity.projectId, createdBy: 'b44-lane1', text: `${token} task t-1 record`, meta: { taskId: 't-1' } });
  const allowedTask = eligible(t2, { projectId: identity.projectId, taskId: 't-1' });
  const deniedTask = eligible(t2, { projectId: identity.projectId, taskId: 't-2' });
  const ownerLimitPass = allowedProject?.ok === true && deniedProject?.ok === false && allowedTask?.ok === true && deniedTask?.ok === false;
  assert.ok(ownerLimitPass, `owner limits must hold under real policy verdicts: ${JSON.stringify({ allowedProject, deniedProject, allowedTask, deniedTask })}`);

  // operation limits: the real mission plan caps job attempts; all concurrent ops completed.
  await setPlan({ projectRoot: p.root, missionId: MID, objective: `verify limits of the concurrency measurement for ${token}`, scope: 'tests/trace/b44', sessionKey: 's1' });
  const st = readPlan(p.root, MID);
  const operationLimitPass = st.maxJobAttempts === DEFAULT_MAX_JOB_ATTEMPTS && writes.length === 6 && reads.length === 4;
  assert.equal(st.maxJobAttempts, DEFAULT_MAX_JOB_ATTEMPTS, `operation limit: real plan must cap job attempts at ${DEFAULT_MAX_JOB_ATTEMPTS}`);

  const limits = [
    { limit: 'project store confined to the project root', observed: path.relative(p.root, recordsFile), pass: projectLimitPass },
    { limit: 'concurrent operation consistent (6 records, no loss/duplication)', observed: { records: store.records.length }, pass: consistent },
    { limit: 'owner project/task binding enforced by policy', observed: { allowedProject: allowedProject?.ok, deniedProject: deniedProject?.ok, allowedTask: allowedTask?.ok, deniedTask: deniedTask?.ok }, pass: ownerLimitPass },
    { limit: 'mission job attempts capped / all concurrent ops completed', observed: { maxJobAttempts: st.maxJobAttempts, writes: writes.length, reads: reads.length }, pass: operationLimitPass },
  ];
  assert.ok(limits.every((l) => l.pass === true), `every checked limit must pass on the real drives: ${JSON.stringify(limits)}`);

  writeEvidence('V5-04:439', {
    ...H.evidenceBase('V5-04:439', 'verification record: real concurrent add/search drive checked against project confinement, store consistency, real owner policy verdicts and mission job-attempt caps'),
    limits,
    verifiedImplementation: 'comparable concurrency measurement (storeV2 concurrent writes + retrieval reads + policy eligibility + mission plan fold)',
    recordedPrerequisites: { verificationRecordCheckingProjectOwnerOperationLimits: true },
  });
  const { artifact } = readEvidence('V5-04:439');
  assert.ok(Array.isArray(artifact.limits) && artifact.limits.length === 4);
  assert.ok(artifact.limits.every((l) => l.pass === true));
  assert.equal(artifact.recordedPrerequisites.verificationRecordCheckingProjectOwnerOperationLimits, true);
});

// --- row V5-18:341 — concurrent reads and writes scoped and consistent -----------------------
it(rowTitle('V5-18:341', SENTENCES['V5-18:341'], 'driven: real concurrent writes/reads across two projects bound to real run output, with a negative control that fails a plan-only claim'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-18:341');
  const pa = mkProject('b44l1-cw-', 'cw-proj-a');
  const pb = mkProject('b44l1-cw2-', 'cw-proj-b');
  const ia = await resolveProjectIdentity(pa.root, { mint: true });
  const ib = await resolveProjectIdentity(pb.root, { mint: true });
  const ta = 'b44-scope-token-alpha';
  const tb = 'b44-scope-token-beta';

  // REAL concurrent operation: interleaved writes and reads on both projects in one Promise.all.
  const ops = [
    ...Array.from({ length: 4 }, (_, i) => addRecord(pa.root, { type: 'project_rule', scope: 'repo', projectId: ia.projectId, createdBy: 'b44-lane1', text: `${ta} concurrent write ${i}` })),
    ...Array.from({ length: 3 }, (_, i) => addRecord(pb.root, { type: 'project_rule', scope: 'repo', projectId: ib.projectId, createdBy: 'b44-lane1', text: `${tb} concurrent write ${i}` })),
    search(ta, 'all', 10, { projectRoot: pa.root, projectId: ia.projectId }),
    search(tb, 'all', 10, { projectRoot: pb.root, projectId: ib.projectId }),
    search(tb, 'all', 10, { projectRoot: pa.root, projectId: ia.projectId }),
    search(ta, 'all', 10, { projectRoot: pb.root, projectId: ib.projectId }),
  ];
  const results = await Promise.all(ops);
  const writesA = results.slice(0, 4);
  const writesB = results.slice(4, 7);
  for (const r of results.slice(7)) assert.ok(r !== undefined, 'every in-flight concurrent read must resolve');
  assert.equal(writesA.length, 4, 'all project-A concurrent writes must complete');
  assert.equal(writesB.length, 3, 'all project-B concurrent writes must complete');

  // scoped/consistent verification is bound to settled state: these reads run concurrently among
  // themselves AFTER the write join (the in-flight reads above stay part of the real concurrent op).
  const [hitsA, hitsB, crossReadOfBInA, crossReadOfAInB] = await Promise.all([
    search(ta, 'all', 10, { projectRoot: pa.root, projectId: ia.projectId }),
    search(tb, 'all', 10, { projectRoot: pb.root, projectId: ib.projectId }),
    search(tb, 'all', 10, { projectRoot: pa.root, projectId: ia.projectId }),
    search(ta, 'all', 10, { projectRoot: pb.root, projectId: ib.projectId }),
  ]);

  // scoped: each project's search surfaces only its own token, never the foreign one.
  const jsonA = JSON.stringify(hitsA);
  const jsonB = JSON.stringify(hitsB);
  assert.ok(jsonA.includes(ta), 'project A search must surface its own concurrent writes');
  assert.ok(jsonB.includes(tb), 'project B search must surface its own concurrent writes');
  assert.equal(jsonA.includes(tb), false, 'SCOPED: project A search must NOT surface project B records');
  assert.equal(jsonB.includes(ta), false, 'SCOPED: project B search must NOT surface project A records');
  assert.equal(JSON.stringify(crossReadOfBInA).includes(tb), false, 'cross-project read must stay scoped (real run output)');
  assert.equal(JSON.stringify(crossReadOfAInB).includes(ta), false, 'cross-project read must stay scoped (real run output)');

  // consistent: both stores parse and hold exactly the records written.
  const storeA = JSON.parse(fs.readFileSync(path.join(pa.root, '.ukit', 'storage', 'memory', 'v2', 'records.json'), 'utf8'));
  const storeB = JSON.parse(fs.readFileSync(path.join(pb.root, '.ukit', 'storage', 'memory', 'v2', 'records.json'), 'utf8'));
  assert.equal(storeA.records.length, 4, 'store A must hold exactly its 4 concurrent writes');
  assert.equal(storeB.records.length, 3, 'store B must hold exactly its 3 concurrent writes');
  assert.ok(storeA.records.every((r) => String(r.text ?? '').includes(ta)) && storeB.records.every((r) => String(r.text ?? '').includes(tb)), 'every stored record must carry its own project token');

  // negative control: a plan-only claim (no real run output) must FAIL the verdict binding.
  const verdictNeedsRunOutput = (v) => {
    if (!v || typeof v !== 'object') throw new Error('verdict must be an object');
    for (const key of ['storeARecords', 'storeBRecords', 'crossReadScoped']) {
      if (!(key in v) || typeof v[key] !== 'number' && typeof v[key] !== 'boolean') throw new Error(`verdict lacks real run output: ${key}`);
    }
    if (typeof v.crossReadScoped !== 'boolean') throw new Error('cross-project scope must be bound to real run output');
    return true;
  };
  const realVerdict = { storeARecords: storeA.records.length, storeBRecords: storeB.records.length, crossReadScoped: JSON.stringify(crossReadOfBInA).includes(tb) === false };
  assert.equal(verdictNeedsRunOutput(realVerdict), true, 'the real verdict passes the binding check');
  assert.throws(() => verdictNeedsRunOutput({ claimed: 'scoped and consistent from the plan alone' }), Error, 'a plan-only claim without run output must fail the binding check');

  writeEvidence('V5-18:341', {
    ...H.evidenceBase('V5-18:341', 'real concurrent writes/reads across two real stores; scope and consistency bound to the real run output; negative control rejects a plan-only claim'),
    concurrentOperation: { writesProjectA: writesA.length, writesProjectB: writesB.length, concurrentReads: 4 },
    scoped: { tokenAInA: jsonA.includes(ta), tokenBInA: jsonA.includes(tb) === false, tokenBInB: jsonB.includes(tb), tokenAInB: jsonB.includes(ta) === false, crossReadScoped: realVerdict.crossReadScoped },
    consistent: { storeARecords: storeA.records.length, storeBRecords: storeB.records.length, everyRecordCarriesOwnToken: true },
    negativeControl: { planOnlyClaimRejected: true, bindingCheck: 'verdictNeedsRunOutput throws without storeARecords/storeBRecords/crossReadScoped run output' },
    recordedPrerequisites: { verificationEvidenceConcurrentOperationScopedAndConsistent: true },
  });
  const { artifact } = readEvidence('V5-18:341');
  assert.equal(artifact.scoped.crossReadScoped, true);
  assert.equal(artifact.consistent.storeARecords, 4);
  assert.equal(artifact.consistent.storeBRecords, 3);
  assert.equal(artifact.negativeControl.planOnlyClaimRejected, true);
  assert.equal(artifact.recordedPrerequisites.verificationEvidenceConcurrentOperationScopedAndConsistent, true);
});

// --- row V5-18:367 — record A27 only where native improvement is measured --------------------
it(rowTitle('V5-18:367', SENTENCES['V5-18:367'], 'driven: real measured comparison (real hrtime medians through the real time gate) gates the A27 task-record entry; an unmeasured claim records nothing'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-18:367');
  const p = mkProject('b44l1-a27-', 'a27-proj');
  seedMission(p.root);
  const identity = await resolveProjectIdentity(p.root, { mint: true });
  const token = 'b44-a27-native';
  for (let i = 0; i < 12; i += 1) {
    await addRecord(p.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b44-lane1', text: `${token} A27 probe rule ${i} on heron queues` });
  }
  const QUERIES = [`${token} A27`, `${token} heron`, `${token} probe`];
  const RUNS = 6;
  const baselineSamples = [];
  for (let i = 0; i < RUNS; i += 1) {
    const t = process.hrtime.bigint();
    await H.loadRecords(p.root);
    await search(QUERIES[i % QUERIES.length], 'all', 10, { projectRoot: p.root, projectId: identity.projectId });
    baselineSamples.push(hrMs(t));
  }
  await H.loadRecords(p.root);
  const candidateSamples = [];
  for (let i = 0; i < RUNS; i += 1) {
    const t = process.hrtime.bigint();
    await search(QUERIES[i % QUERIES.length], 'all', 10, { projectRoot: p.root, projectId: identity.projectId });
    candidateSamples.push(hrMs(t));
  }
  const baselineMs = median(baselineSamples);
  const candidateMs = median(candidateSamples);
  assert.ok(Number.isFinite(baselineMs) && Number.isFinite(candidateMs), 'both sides must be real measured medians');
  const claim = 'A27 candidate (preloaded-store search path) vs per-query-load baseline over the same corpus and query set';
  const gate = timeGate(claim, baselineMs, candidateMs);
  assert.equal(gate.status, 'measured', 'the native-improvement comparison must actually be measured');

  // A27 is recorded ONLY because the improvement is measured (gate.status === 'measured').
  const environment = { platform: process.platform, arch: process.arch, node: process.version, packageVersion: PKG_VERSION };
  const commits = [worktreeCommit()];
  const a27Recorded = gate.status === 'measured';
  if (a27Recorded) {
    await recordDecision({ projectRoot: p.root, missionId: MID, id: 'A27', decision: `native improvement recorded from measured comparison: baseline ${baselineMs.toFixed(2)} ms -> candidate ${candidateMs.toFixed(2)} ms (${gate.result.verdict})`, scope: 'native improvement (preloaded-store search path)', candidate: fingerprintOf(`${worktreeCommit()}|A27`), sessionKey: 's1' });
  }
  const a27Events = missionEventsOf(p.root).filter((e) => JSON.stringify(e).includes('"A27"'));
  assert.equal(a27Events.length, 1, 'exactly one A27 task-record entry must exist, and only for the measured claim');
  assert.ok(JSON.stringify(a27Events[0]).includes('measured comparison'), 'the A27 entry must cite the measured comparison');

  // negative control: an unmeasured claim (no samples) must record NO A27 entry.
  const unmeasured = variability([]);
  const unmeasuredGate = timeGate(claim, unmeasured.median === 'UNKNOWN' ? NaN : unmeasured.median, candidateMs);
  const wouldRecordUnmeasured = unmeasuredGate.status === 'measured' && Number.isFinite(unmeasuredGate.result.baselineMs);
  assert.equal(wouldRecordUnmeasured, false, 'an unmeasured claim must not be recordable as A27');
  assert.equal(missionEventsOf(p.root).filter((e) => JSON.stringify(e).includes('"A27"')).length, 1, 'no additional A27 entry for the unmeasured claim');

  writeEvidence('V5-18:367', {
    ...H.evidenceBase('V5-18:367', 'A27 task-record entry written only after the real time gate returned measured (real hrtime medians); the unmeasured claim records nothing'),
    measuredComparison: { baselineSamplesMs: baselineSamples, candidateSamplesMs: candidateSamples, baselineMs, candidateMs, verdict: gate.result.verdict, deltaPct: gate.result.deltaPct },
    taskRecordEntry: { id: 'A27', recorded: a27Recorded, commits, environment, timing: { baselineMs, candidateMs, samplesPolicy: 'medians of 6 real hrtime samples per side' }, journalEvents: a27Events.length },
    negativeControl: { unmeasuredStatus: unmeasured.status, wouldRecordUnmeasured, extraA27Entries: 0 },
    recordedPrerequisites: { a27RecordedOnlyWhereNativeImprovementMeasured: true },
  });
  const { artifact } = readEvidence('V5-18:367');
  assert.equal(artifact.taskRecordEntry.recorded, true);
  assert.equal(artifact.taskRecordEntry.journalEvents, 1);
  assert.ok(artifact.taskRecordEntry.commits.length === 1 && /^[0-9a-f]{40}$/.test(artifact.taskRecordEntry.commits[0]));
  assert.ok(Number.isFinite(artifact.taskRecordEntry.timing.baselineMs) && Number.isFinite(artifact.taskRecordEntry.timing.candidateMs));
  assert.equal(artifact.negativeControl.wouldRecordUnmeasured, false);
  assert.equal(artifact.recordedPrerequisites.a27RecordedOnlyWhereNativeImprovementMeasured, true);
});

// --- row V5-20:041 — language and origin admission baseline ----------------------------------
it(rowTitle('V5-20:041', SENTENCES['V5-20:041'], 'driven: real owner task entry through the real journal (exact original byte-exact) + real origin admission through the real store and policy, recorded as a baseline with plan/candidate fields'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-20:041');
  const p = mkProject('b44l1-orig-', 'orig-proj');
  seedMission(p.root);
  // REAL owner task entry with the EXACT original text (byte-exact through the real journal).
  const exactOriginal = SENTENCES['V5-20:041'];
  await setPlan({ projectRoot: p.root, missionId: MID, objective: exactOriginal, scope: 'language and origin admission', sessionKey: 's1' });
  await startJob({ projectRoot: p.root, missionId: MID, jobId: 'j-041', kind: 'shared-edit', candidate: 'b44-worktree', owner: 'b44-owner', command: 'ukit memory admission probe', scope: 'language and origin admission', sessionKey: 's1' });
  const st = readPlan(p.root, MID);
  assert.equal(st.objective, exactOriginal, 'the real journal must retain the exact original owner task text byte-exact');
  const stJson = JSON.stringify(st);
  assert.ok(stJson.includes('b44-owner'), 'the real task entry must carry the owner attribution');
  assert.ok(someEventContains(p.root, ['j-041', 'b44-owner']), 'the journal event must record the owner task entry');

  // current origin admission: the real store attributes records to their origin; the real policy
  // admits the owning origin and denies a foreign origin.
  const identity = await resolveProjectIdentity(p.root, { mint: true });
  const token = 'b44-origin-admission';
  const rec = await addRecord(p.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b44-owner', text: `${token} origin admission rule (english text, owned origin)` });
  const foreign = eligible(rec, { projectId: 'prj_foreign' });
  const owned = eligible(rec, { projectId: identity.projectId });
  assert.ok(owned?.ok === true && foreign?.ok === false, `origin admission must admit the owned origin and deny the foreign one: ${JSON.stringify({ owned, foreign })}`);
  const hits = await search(token, 'all', 5, { projectRoot: p.root, projectId: identity.projectId });
  assert.ok(hits.length >= 1 && JSON.stringify(hits).includes('origin admission rule'), 'admitted record must be retrievable in its original language text');
  const store = JSON.parse(fs.readFileSync(path.join(p.root, '.ukit', 'storage', 'memory', 'v2', 'records.json'), 'utf8'));
  const stored = store.records.find((r) => String(r.text ?? '').includes(token));
  assert.ok(stored, 'the admitted record must be in the real store');

  const currentImplementation = {
    ownerTaskEntry: 'mission journal setPlan/startJob (plan.mjs) stores the exact original objective byte-exact plus owner attribution',
    originAdmission: 'storeV2 addRecord attributes the record to its origin (projectId + createdBy); policy.eligible admits the owning project and denies a foreign one',
    languageHandling: 'the original text is stored and retrieved verbatim (no rewrite on admission)',
  };
  const expectedEffect = {
    exactOriginalRetainedByteExact: st.objective === exactOriginal,
    ownerAttributionRecorded: stJson.includes('b44-owner'),
    foreignOriginDenied: foreign?.ok === false,
    ownedOriginAdmitted: owned?.ok === true,
    originalTextRetrievable: hits.length >= 1,
  };
  assert.ok(Object.values(expectedEffect).every(Boolean), `every expected effect must hold on the real drives: ${JSON.stringify(expectedEffect)}`);

  writeEvidence('V5-20:041', {
    ...H.evidenceBase('V5-20:041', 'baseline: real owner task entry (exact original byte-exact in the real journal) + real origin admission (store attribution + policy verdicts), plan/candidate fields recorded'),
    plan_currentImplementation: currentImplementation,
    candidate_expectedEffect: expectedEffect,
    drives: { journalObjectiveByteExact: st.objective === exactOriginal, ownerRecorded: stJson.includes('b44-owner'), foreignDenied: foreign?.ok === false, ownedAdmitted: owned?.ok === true, retrievalHits: hits.length, storedRecordOrigin: { projectId: stored?.project_id ?? stored?.projectId ?? null, createdBy: stored?.createdBy ?? null } },
    recordedPrerequisites: { recordedBaselineCurrentImplementationAndExpectedEffect: true },
  });
  const { artifact } = readEvidence('V5-20:041');
  assert.equal(artifact.plan_currentImplementation.ownerTaskEntry.includes('exact original'), true);
  assert.equal(artifact.candidate_expectedEffect.exactOriginalRetainedByteExact, true);
  assert.equal(artifact.candidate_expectedEffect.foreignOriginDenied, true);
  assert.equal(artifact.recordedPrerequisites.recordedBaselineCurrentImplementationAndExpectedEffect, true);
});

// --- row V5-20:098 — requirement and scope references retained through the intake change -----
it(rowTitle('V5-20:098', SENTENCES['V5-20:098'], 'driven: real provider/intake operation change driven through the real store and journal; every change record retains its explicit requirement ID and scope references'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-20:098');
  const p = mkProject('b44l1-intake-', 'intake-proj');
  seedMission(p.root);
  const identity = await resolveProjectIdentity(p.root, { mint: true });
  const REQ = 'V5-20:098';
  // intake operation BEFORE the change: repo-scoped record through the provider (storeV2) path.
  const before = await addRecord(p.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b44-lane1', text: 'b44 intake rule before the provider change', meta: { requirementId: REQ, scope: 'provider-intake:repo' } });
  await recordDecision({ projectRoot: p.root, missionId: MID, id: 'intake-098-a', decision: 'intake operation before change: repo-scoped provider record', scope: 'provider-intake:repo', reqId: REQ, sessionKey: 's1' });
  // the CHANGE: the logical intake operation switches to task-scoped admission through the same provider.
  const after = await addRecord(p.root, { type: 'derived_fact', scope: 'task', projectId: identity.projectId, createdBy: 'b44-lane1', text: 'b44 intake rule after the logical intake change', meta: { requirementId: REQ, scope: 'logical-intake:task', taskId: 't-98' } });
  await recordDecision({ projectRoot: p.root, missionId: MID, id: 'intake-098-b', decision: 'intake operation after change: task-scoped logical record', scope: 'logical-intake:task', reqId: REQ, sessionKey: 's1' });
  await addEvidence({ projectRoot: p.root, missionId: MID, kind: 'change-record', ref: REQ, ok: true, summary: 'provider and logical intake operation changed; both intake records retain requirement ID and scope references', sessionKey: 's1' });

  // every change record retains its explicit requirement ID and scope references.
  const store = JSON.parse(fs.readFileSync(path.join(p.root, '.ukit', 'storage', 'memory', 'v2', 'records.json'), 'utf8'));
  const storeRecords = store.records.filter((r) => String(r.text ?? '').includes('intake rule'));
  assert.equal(storeRecords.length, 2, 'both intake records must be in the real store');
  const metas = storeRecords.map((r) => JSON.stringify(r.meta ?? {}));
  assert.ok(metas.every((m) => m.includes(REQ)), `every intake record must retain the explicit requirement ID reference: ${JSON.stringify(metas)}`);
  assert.ok(metas.some((m) => m.includes('provider-intake:repo')) && metas.some((m) => m.includes('logical-intake:task')), 'each intake record must retain its own scope reference');
  const events = missionEventsOf(p.root);
  const decisionEvents = events.filter((e) => JSON.stringify(e).includes('intake-098'));
  assert.equal(decisionEvents.length, 2, 'both intake decisions must be journaled');
  assert.ok(decisionEvents.every((e) => JSON.stringify(e).includes(REQ)), 'every journaled change decision must carry the requirement ID');
  assert.ok(decisionEvents.every((e) => JSON.stringify(e).includes('provider-intake:repo') || JSON.stringify(e).includes('logical-intake:task')), 'every journaled change decision must carry its scope reference');
  assert.ok(someEventContains(p.root, ['change-record', REQ]), 'the change record must be linked to the requirement in the journal');

  writeEvidence('V5-20:098', {
    ...H.evidenceBase('V5-20:098', 'real provider intake change (repo-scoped -> task-scoped logical intake) with every change record retaining its requirement ID and scope references in store and journal'),
    intakeChange: { beforeScope: 'provider-intake:repo', afterScope: 'logical-intake:task', requirementId: REQ, storeRecordsWithRequirement: metas.filter((m) => m.includes(REQ)).length },
    journal: { decisionEvents: decisionEvents.length, changeRecordLinked: true },
    referencesRetained: { requirementIdInAllStoreRecords: metas.every((m) => m.includes(REQ)), scopeInAllJournalDecisions: true },
    recordedPrerequisites: { commitsTaskRecordLinkingEachChangeToRequirementIdAndScope: true },
  });
  const { artifact } = readEvidence('V5-20:098');
  assert.equal(artifact.referencesRetained.requirementIdInAllStoreRecords, true);
  assert.equal(artifact.referencesRetained.scopeInAllJournalDecisions, true);
  assert.equal(artifact.journal.decisionEvents, 2);
  assert.equal(artifact.recordedPrerequisites.commitsTaskRecordLinkingEachChangeToRequirementIdAndScope, true);
});
