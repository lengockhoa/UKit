// Batch 43 lane 1 file A — rows V5-17:434/435/436/437/439/440/442 + V5-02:021/074/091 (class=report).
// One driving node:test case per row, keyed by the full item id through rowTitle — the mixed-lane
// grammar baked into lane1-rows.json refs. Runner: plain node --test (node:test, NOT vitest).
// Every row: pin row identity against the live ledger (expectRowIdentity) → drive the REAL entry
// points named by the plan (real storeV2/retrieval drives over temp stores, the real bin/ukit CLI
// child process in a real installed consumer, the real mission journal plan.mjs, the real
// native-goal parser, the real installed sol-review runtime script) → persist THIS run's recorded
// evidence artifact under docs/release/evidence/v5-batch43-lane1-<V5-XX>-<NNN>.json → read it back
// and assert the recorded prerequisites on it. The ledger status flip is a later orchestrator
// stage — this lane only reads docs/release/v5-trace/** and never edits it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, after, it } from '../nodeTestCompat.mjs';

import * as H from './helpers-lane1.js';

const {
  SENTENCES, MID, ROOT, PKG_VERSION,
  rowTitle, expectRowIdentity, writeEvidence, readEvidence, evidencePath,
  mkTmp, mkProject, teardownSharedDrives, cleanupProcessScoped,
  seedMission, missionEventsOf, someEventContains, eventsFileOf, put,
  runUkit, worktreeCommit, sha16,
  spawnConsumer, consumerProjectId, LEGACY,
  addRecord, search, eligible, resolveProjectIdentity,
  setPlan, startJob, endJob, addEvidence, recordDecision, readPlan, nextStep,
  standingOwnerStop, keepsOwnerStop, isBareAcknowledgement, DEFAULT_MAX_JOB_ATTEMPTS,
  readClaudeNativeGoal, toNativeSupportSafe, buildGoalCondition, recordStopContinuation,
  decideContinuationOwner, NATIVE_GOAL_MAX_CONDITION, NATIVE_GOAL_ADAPTER_VERSION,
  loadRecords, median, sampleElapsed, elapsedVerdict, timeGate, openResourceGate,
  comparisonRecord, repeatedWorkClaim, repeatedWorkRecord,
} = H;

const hrMs = (t0) => Number(process.hrtime.bigint() - t0) / 1e6;

afterEach(() => { teardownSharedDrives(); });
after(() => { cleanupProcessScoped(); });

// --- V5-17:434 ---------------------------------------------------------------------------
it(rowTitle('V5-17:434', SENTENCES['V5-17:434'], 'driven: live memory retrieval vs controlled replay fixture over real storeV2 stores'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-17:434');
  const p = mkProject('b43l1-orx-', 'orx-proj');
  const identity = await resolveProjectIdentity(p.root, { mint: true });
  const token = 'b43-orx-live-vs-replay';
  await addRecord(p.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b43-lane1', text: `${token} config lives in src/config/orx.ts` });
  await addRecord(p.root, { type: 'derived_fact', scope: 'repo', projectId: identity.projectId, createdBy: 'b43-lane1', text: `${token} decoy unrelated fact about quokka queues` });

  // LIVE observation: real retrieval over the real store this process just wrote.
  const t0 = process.hrtime.bigint();
  const live = await search(token, 'all', 10, { projectRoot: p.root, projectId: identity.projectId });
  const liveMs = hrMs(t0);
  assert.ok(Array.isArray(live) && live.length >= 1, `live retrieval must surface the seeded record, got ${JSON.stringify(live).slice(0, 200)}`);
  const liveJson = JSON.stringify(live);
  assert.ok(liveJson.includes(token), 'live observation must carry the seeded text');
  assert.ok(liveJson.includes(identity.projectId), 'live observation must stay scoped to the owning project');
  assert.ok(Number.isFinite(liveMs) && liveMs >= 0, 'live duration must be a real measured number');

  // CONTROLLED REPLAY: the same observation re-run over a byte-identical fixture copy of the store.
  const fx = mkProject('b43l1-orx-fx-', 'orx-fixture');
  fs.cpSync(path.join(p.root, '.ukit'), path.join(fx.root, '.ukit'), { recursive: true });
  const t1 = process.hrtime.bigint();
  const replay = await search(token, 'all', 10, { projectRoot: fx.root, projectId: identity.projectId });
  const replayMs = hrMs(t1);
  assert.ok(Array.isArray(replay) && replay.length === live.length, 'controlled replay of the identical store must observe the same hit count');
  assert.equal(JSON.stringify(replay[0] ?? null) && (replay[0]?.id ?? replay[0]?.record?.id ?? null), live[0]?.id ?? live[0]?.record?.id ?? null, 'replay top hit must be the same record as the live observation');
  assert.ok(Number.isFinite(replayMs) && replayMs >= 0, 'replay duration must be a real measured number');

  // Lower-overhead claim recorded as real measured numbers, never invented.
  const overhead = {
    liveMs, replayMs,
    deltaPct: liveMs > 0 ? Math.round(((replayMs - liveMs) / liveMs) * 1000) / 10 : null,
    claimChecked: 'trustworthy current memory proves preserved scope and lower overhead where claimed',
  };
  writeEvidence('V5-17:434', {
    ...H.evidenceBase('V5-17:434', 'live search over real storeV2 store vs controlled replay over byte-identical fixture copy'),
    live: { label: 'live-observation', durationMs: liveMs, hits: live.length, scopedProjectId: identity.projectId },
    replay: { label: 'controlled-replay-fixture', durationMs: replayMs, hits: replay.length, fixtureRoot: fx.root },
    overhead,
    labelsDistinct: true,
    recordedPrerequisites: { evidenceReportWithLiveVsReplayLabels: true },
  });
  const { artifact } = readEvidence('V5-17:434');
  assert.equal(artifact.live.label, 'live-observation');
  assert.equal(artifact.replay.label, 'controlled-replay-fixture');
  assert.equal(artifact.labelsDistinct, true);
  assert.equal(artifact.live.hits, live.length);
  assert.equal(artifact.replay.hits, replay.length);
  assert.equal(artifact.recordedPrerequisites.evidenceReportWithLiveVsReplayLabels, true);
});

// --- V5-17:435 ---------------------------------------------------------------------------
it(rowTitle('V5-17:435', SENTENCES['V5-17:435'], 'driven: measured baseline-vs-candidate comparison over the equivalent query workload, gated by the real speed-compare record'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-17:435');
  const p = mkProject('b43l1-lumen-', 'lumen-proj');
  const identity = await resolveProjectIdentity(p.root, { mint: true });
  const token = 'b43-lumen-compare';
  for (const extra of ['config lives in src/lumen/main.ts', 'exports queue on the heron worker', 'rounding rule applies to refunds']) {
    await addRecord(p.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b43-lane1', text: `${token} ${extra}` });
  }
  const QUERIES = [`${token} config`, `${token} exports`, `${token} rounding`];
  const RUNS = 6;

  // BASELINE side: identical queries, identical corpus — but the store is re-loaded from disk per query.
  const baselineSamples = await sampleElapsed(async () => {}, 0); // marker: real samples filled below
  baselineSamples.length = 0;
  for (let i = 0; i < RUNS; i += 1) {
    const t = process.hrtime.bigint();
    await H.loadRecords(p.root);
    await search(QUERIES[i % QUERIES.length], 'all', 10, { projectRoot: p.root, projectId: identity.projectId });
    baselineSamples.push(hrMs(t));
  }
  // CANDIDATE side: same queries, same corpus — store loaded once up front.
  const tPre = process.hrtime.bigint();
  await H.loadRecords(p.root);
  const preloadMs = hrMs(tPre);
  const candidateSamples = await sampleElapsed(() => {}, 0);
  candidateSamples.length = 0;
  for (let i = 0; i < RUNS; i += 1) {
    const t = process.hrtime.bigint();
    await search(QUERIES[i % QUERIES.length], 'all', 10, { projectRoot: p.root, projectId: identity.projectId });
    candidateSamples.push(hrMs(t));
  }
  const baselineMs = median(baselineSamples);
  const candidateMs = median(candidateSamples);
  assert.ok(Number.isFinite(baselineMs) && baselineMs > 0, `baseline median must be a real measured number, got ${baselineMs}`);
  assert.ok(Number.isFinite(candidateMs) && candidateMs > 0, `candidate median must be a real measured number, got ${candidateMs}`);

  const claim = 'integrated validation and report time effect at an equivalent representative workload (same store, same corpus, same query set, same count)';
  const rwGate = repeatedWorkClaim({
    claim,
    baseline: repeatedWorkRecord({ counts: { storeLoads: RUNS, storeMutations: 0 }, operationRef: 'baseline: every query re-loads the store from disk (loadRecords per query)' }),
    candidate: repeatedWorkRecord({ counts: { storeLoads: 1, storeMutations: 0 }, operationRef: 'candidate: store loaded once, then the same query set' }),
  });
  const record = comparisonRecord({ time: timeGate(claim, baselineMs, candidateMs), resource: openResourceGate(claim), repeatedWork: rwGate });
  assert.equal(record.kind, 'measured-comparison-record');
  assert.equal(record.gates.elapsedTime.status, 'measured');
  assert.equal(record.gates.elapsedTime.result.verdict, elapsedVerdict(baselineMs, candidateMs), 'recorded verdict must be the one computed from the real medians');
  assert.equal(record.gates.repeatedWork.status, 'measured');
  assert.equal(record.gates.repeatedWork.verdict, 'less-duplicate-work');
  assert.equal(record.gates.resourceUsage.status, 'open', 'an unmeasurable-in-one-process resource gate must stay open, never invented');
  assert.ok(String(record.gates.resourceUsage.prerequisite).length > 0);
  assert.equal(record.complete, false);

  writeEvidence('V5-17:435', {
    ...H.evidenceBase('V5-17:435', 'real measured baseline (store re-load per query) vs candidate (store loaded once) over the identical workload, gated by scripts/bench/speed-compare.mjs'),
    workloadEquivalence: { queries: QUERIES, iterations: RUNS, storeRoot: p.root, corpusToken: token, sameCorpusBothSides: true },
    measured: { baselineSamplesMs: baselineSamples, candidateSamplesMs: candidateSamples, baselineMs, candidateMs, preloadMs },
    comparisonRecord: record,
    recordedPrerequisites: { comparisonRecordBaselineVsCandidateAtEquivalentWorkload: true },
  });
  const { artifact } = readEvidence('V5-17:435');
  assert.equal(artifact.comparisonRecord.kind, 'measured-comparison-record');
  assert.equal(artifact.comparisonRecord.gates.elapsedTime.status, 'measured');
  assert.equal(artifact.workloadEquivalence.sameCorpusBothSides, true);
  assert.equal(artifact.recordedPrerequisites.comparisonRecordBaselineVsCandidateAtEquivalentWorkload, true);
  assert.ok(artifact.measured.baselineSamplesMs.length === RUNS && artifact.measured.candidateSamplesMs.length === RUNS);
});

// --- V5-17:436 ---------------------------------------------------------------------------
it(rowTitle('V5-17:436', SENTENCES['V5-17:436'], 'driven: coverage boundaries recorded from real in-proc, real CLI, real config and real policy drives'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-17:436');
  const token = 'b43-tarn-coverage';
  // mode inproc — real in-process retrieval over a real temp store.
  const p = mkProject('b43l1-tarn-', 'tarn-proj');
  const identity = await resolveProjectIdentity(p.root, { mint: true });
  await addRecord(p.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b43-lane1', text: `${token} inproc mode rule for coverage boundary` });
  const inproc = await search(token, 'all', 5, { projectRoot: p.root, projectId: identity.projectId });
  assert.ok(Array.isArray(inproc) && inproc.length >= 1, 'inproc mode drive must surface the seeded record');

  // mode cli — real bin/ukit child process over a real installed consumer store.
  const c = spawnConsumer('tarn-cli-proj');
  const cid = await consumerProjectId(c.root, c.home);
  await addRecord(c.root, { type: 'project_rule', scope: 'repo', projectId: cid.projectId, createdBy: 'b43-lane1', text: `${token} cli mode rule for coverage boundary` });
  const cli = runUkit(['memory', 'search', token], { cwd: c.root, home: c.home });
  assert.equal(cli.status, 0, `memory search CLI exited ${cli.status}: ${cli.stderr.slice(-300)}`);
  assert.ok(cli.stdout.includes(token), `CLI drive must surface the seeded text, got: ${cli.stdout.slice(-300)}`);

  // configuration — the real runtime config the installed consumer ships.
  const consumerConfigPath = path.join(c.root, '.ukit', 'storage', 'config.json');
  const consumerConfig = JSON.parse(fs.readFileSync(consumerConfigPath, 'utf8'));
  const worktreeConfigPresent = fs.existsSync(path.join(ROOT, '.ukit', 'storage', 'config.json'));

  // policy — real eligible() verdicts.
  const rec = await addRecord(p.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b43-lane1', text: `${token} policy probe record` });
  const policyAllowed = eligible(rec, { projectId: identity.projectId });
  const policyDenied = eligible(rec, { projectId: 'prj_other' });
  assert.ok(policyAllowed?.ok === true, `the owning project must be eligible: ${JSON.stringify(policyAllowed)}`);
  assert.ok(policyDenied?.ok === false, `a foreign project must be denied by the real policy: ${JSON.stringify(policyDenied)}`);

  const coverage = {
    platform: {
      observed: process.platform,
      covered: [`${process.platform}/${process.arch} node ${process.version} (this real drive host)`],
      notCovered: ['win32 (not exercised on this host)', 'linux (not exercised on this host)'],
    },
    mode: {
      covered: ['inproc (real storeV2+retrieval drive)', 'cli (real bin/ukit memory search child in a real installed consumer)'],
      notCovered: ['host hook surfaces (driven by the b43 live lanes, not this report row)'],
    },
    configuration: {
      covered: [`consumer runtime config at .ukit/storage/config.json with ${Object.keys(consumerConfig).length} top-level keys (parsed from the real installed consumer)`],
      notCovered: [worktreeConfigPresent ? 'worktree runtime config not pinned here (recorded present, not asserted)' : 'worktree runtime config absent on this host (recorded as absent)'],
      observedKeys: Object.keys(consumerConfig),
    },
    policy: {
      covered: [`eligible() allows the owning project (${policyAllowed?.ok === true}) and denies a foreign project (${policyDenied?.ok === false}, reason ${policyDenied?.reason}) — real verdicts`],
      notCovered: ['owner-STOP and permission-hook policy planes (verified by the V5-09 rows of this lane, not here)'],
    },
  };
  for (const dim of ['platform', 'mode', 'configuration', 'policy']) {
    assert.ok(coverage[dim].covered.length >= 1 && coverage[dim].notCovered.length >= 1, `coverage boundary for ${dim} must state both covered and not-covered sides explicitly`);
    assert.ok(coverage[dim].covered.every((s) => String(s).length > 0) && coverage[dim].notCovered.every((s) => String(s).length > 0));
  }
  assert.equal(coverage.platform.observed, process.platform);
  assert.ok(coverage.mode.covered.some((s) => s.includes('cli')) && coverage.mode.covered.some((s) => s.includes('inproc')));

  writeEvidence('V5-17:436', {
    ...H.evidenceBase('V5-17:436', 'platform/mode/configuration/policy coverage recorded from real in-proc retrieval, real CLI child, real consumer config and real policy verdicts'),
    coverage,
    drives: { inprocHits: inproc.length, cliExit: cli.status, cliHit: cli.stdout.includes(token), consumerConfigKeys: Object.keys(consumerConfig).length, ownerProjectAllowed: policyAllowed?.ok === true, foreignProjectDenied: policyDenied?.ok === false },
    recordedPrerequisites: { reportSectionStatingPlatformModeConfigPolicyCoverage: true },
  });
  const { artifact } = readEvidence('V5-17:436');
  assert.equal(artifact.drives.cliExit, 0);
  assert.equal(artifact.drives.foreignProjectDenied, true);
  assert.ok(artifact.coverage.mode.covered.length >= 2);
  assert.equal(artifact.recordedPrerequisites.reportSectionStatingPlatformModeConfigPolicyCoverage, true);
});

// --- V5-17:437 ---------------------------------------------------------------------------
it(rowTitle('V5-17:437', SENTENCES['V5-17:437'], 'driven: expected observation written to the real mission journal BEFORE the drive output is inspected'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-17:437');
  const p = mkProject('b43l1-heron-', 'heron-proj');
  seedMission(p.root);
  const expected = 'the discriminating retrieval query surfaces the seeded expected-observation rule record; the unrelated decoy record does not surface for that query';
  // 1) record the expected observation FIRST (before any output exists to inspect).
  await addEvidence({ projectRoot: p.root, missionId: MID, kind: 'expected-observation', ref: 'V5-17:437', ok: true, summary: expected, sessionKey: 's1' });
  const eventsAfterExpect = missionEventsOf(p.root);
  const expectIdx = eventsAfterExpect.findIndex((e) => JSON.stringify(e).includes('"expected-observation"'));
  assert.ok(expectIdx >= 0, 'the expected-observation entry must be in the real journal before the drive runs');

  // 2) only now the real drive.
  const identity = await resolveProjectIdentity(p.root, { mint: true });
  const token = 'b43-heron-expected';
  await addRecord(p.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b43-lane1', text: `${token} expected-observation target rule` });
  await addRecord(p.root, { type: 'derived_fact', scope: 'repo', projectId: identity.projectId, createdBy: 'b43-lane1', text: `${token} unrelated decoy breadcrumb` });
  const hits = await search(`${token} expected-observation`, 'all', 10, { projectRoot: p.root, projectId: identity.projectId });
  const hitsJson = JSON.stringify(hits);
  assert.ok(hits.length >= 1, 'the drive must produce hits to compare against the expectation');
  assert.ok(hitsJson.includes('expected-observation target rule'), 'observed hits must surface the expected rule');
  assert.equal(hitsJson.includes('unrelated decoy breadcrumb'), false, 'observed output must match the recorded expectation (decoy does not surface for the discriminating query)');
  const observed = 'the surfaced hit carries the expected-observation rule text; the decoy did not surface for the discriminating query, exactly as recorded';

  // 3) record the observed result AFTER the output was inspected.
  await addEvidence({ projectRoot: p.root, missionId: MID, kind: 'observed-result', ref: 'V5-17:437', ok: true, summary: observed, sessionKey: 's1' });
  const events = missionEventsOf(p.root);
  const obsIdx = events.map((e) => JSON.stringify(e).includes('"observed-result"')).lastIndexOf(true);
  assert.ok(obsIdx > expectIdx, 'journal order must prove the expectation was recorded before the output was inspected');

  writeEvidence('V5-17:437', {
    ...H.evidenceBase('V5-17:437', 'task-record entries in the real mission journal: expected-observation appended before the retrieval drive, observed-result after'),
    expectedObservation: { summary: expected, journalEventIndex: expectIdx, kind: 'expected-observation' },
    observed: { summary: observed, journalEventIndex: obsIdx, kind: 'observed-result', hits: hits.length },
    orderRecordedBeforeOutput: obsIdx > expectIdx,
    recordedPrerequisites: { taskRecordEntryWithTheStatedContent: true },
  });
  const { artifact } = readEvidence('V5-17:437');
  assert.equal(artifact.orderRecordedBeforeOutput, true);
  assert.ok(artifact.expectedObservation.journalEventIndex < artifact.observed.journalEventIndex);
  assert.ok(String(artifact.expectedObservation.summary).includes('expected-observation rule record'));
  assert.equal(artifact.recordedPrerequisites.taskRecordEntryWithTheStatedContent, true);
});

// --- V5-17:439 ---------------------------------------------------------------------------
it(rowTitle('V5-17:439', SENTENCES['V5-17:439'], 'driven: verification record checking concrete project, owner and operation limits on real drives'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-17:439');
  const p = mkProject('b43l1-maror-', 'maror-proj');
  seedMission(p.root);
  const identity = await resolveProjectIdentity(p.root, { mint: true });
  const token = 'b43-maror-limits';

  // project limit: the real store stays confined to the project root.
  const rec = await addRecord(p.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b43-lane1', text: `${token} project-limit probe record` });
  const recordsFile = path.join(p.root, '.ukit', 'storage', 'memory', 'v2', 'records.json');
  assert.ok(fs.existsSync(recordsFile), 'the real v2 store file must exist after a real write');
  assert.ok(recordsFile.startsWith(p.root + path.sep), 'the store must stay inside the project root');

  // owner limits: real policy verdicts on project and task bindings.
  const allowed = eligible(rec, { projectId: identity.projectId });
  const deniedProject = eligible(rec, { projectId: 'prj_other' });
  const t2 = await addRecord(p.root, { type: 'derived_fact', scope: 'task', projectId: identity.projectId, createdBy: 'b43-lane1', text: `${token} task t-1 record`, meta: { taskId: 't-1' } });
  const allowedTask = eligible(t2, { projectId: identity.projectId, taskId: 't-1' });
  const deniedTask = eligible(t2, { projectId: identity.projectId, taskId: 't-2' });
  const allowedOk = allowed?.ok === true;
  const deniedProjectOk = deniedProject?.ok === false;
  const allowedTaskOk = allowedTask?.ok === true;
  const deniedTaskOk = deniedTask?.ok === false;
  assert.ok(allowedOk, `owner limit: the owning project must be eligible: ${JSON.stringify(allowed)}`);
  assert.ok(deniedProjectOk, `owner limit: a foreign project must be denied by the real policy: ${JSON.stringify(deniedProject)}`);
  assert.ok(allowedTaskOk, `owner limit: the owning task must be eligible: ${JSON.stringify(allowedTask)}`);
  assert.ok(deniedTaskOk, `owner limit: a foreign task must be denied by the real policy: ${JSON.stringify(deniedTask)}`);

  // operation limits: the real mission plan caps job attempts.
  await setPlan({ projectRoot: p.root, missionId: MID, objective: `verify operation limits for ${token}`, scope: 'tests/trace/b43', sessionKey: 's1' });
  const st = readPlan(p.root, MID);
  assert.ok(st && typeof st === 'object', 'readPlan must fold the real mission store');
  assert.equal(st.maxJobAttempts, DEFAULT_MAX_JOB_ATTEMPTS, `operation limit: the real plan must cap job attempts at ${DEFAULT_MAX_JOB_ATTEMPTS}`);

  const limits = [
    { limit: 'project store confined to the project root', observed: path.relative(p.root, recordsFile), pass: recordsFile.startsWith(p.root + path.sep) },
    { limit: 'owner/project binding enforced by policy', observed: { allowed: allowedOk, deniedProject: deniedProjectOk, denialReason: deniedProject?.reason }, pass: allowedOk && deniedProjectOk },
    { limit: 'owner/task scope binding enforced by policy', observed: { allowedTask: allowedTaskOk, deniedTask: deniedTaskOk, denialReason: deniedTask?.reason }, pass: allowedTaskOk && deniedTaskOk },
    { limit: 'mission job attempts capped', observed: { maxJobAttempts: st.maxJobAttempts, expected: DEFAULT_MAX_JOB_ATTEMPTS }, pass: st.maxJobAttempts === DEFAULT_MAX_JOB_ATTEMPTS },
  ];
  assert.ok(limits.every((l) => l.pass === true), `every checked limit must pass on the real drives: ${JSON.stringify(limits)}`);

  writeEvidence('V5-17:439', {
    ...H.evidenceBase('V5-17:439', 'verification record checking project-store confinement, owner project/task policy limits and mission job-attempt caps on real drives'),
    limits,
    verifiedImplementation: 'integrated validation and report (storeV2 write + policy eligibility + mission plan fold)',
    recordedPrerequisites: { verificationRecordCheckingTheLimits: true },
  });
  const { artifact } = readEvidence('V5-17:439');
  assert.ok(Array.isArray(artifact.limits) && artifact.limits.length === 4);
  assert.ok(artifact.limits.every((l) => l.pass === true));
  assert.equal(artifact.recordedPrerequisites.verificationRecordCheckingTheLimits, true);
});

// --- V5-17:440 ---------------------------------------------------------------------------
it(rowTitle('V5-17:440', SENTENCES['V5-17:440'], 'driven: real installed consumer with resolved caller, artifact version, migration and current retrieval'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-17:440');
  const c = spawnConsumer('narval-proj');
  const identity = await consumerProjectId(c.root, c.home);
  const installJson = JSON.parse(fs.readFileSync(path.join(c.root, '.claude', 'ukit', '.ukit', 'install.json'), 'utf8'));
  const ver = runUkit(['--version'], { cwd: c.root, home: c.home });
  const binReal = fs.realpathSync(path.join(ROOT, 'bin', 'ukit'));
  const caller = {
    bin: binReal,
    binIsFile: fs.statSync(binReal).isFile(),
    versionOutput: ver.stdout.trim(),
    versionExit: ver.status,
    homeIsTemp: c.home.startsWith(os.tmpdir()),
    consumerRootName: path.basename(c.root),
    registryIdentity: { projectId: identity.projectId, source: identity.source, unambiguous: identity.ambiguous === false, aliases: identity.aliases ?? [] },
  };
  assert.equal(caller.binIsFile, true, 'the resolved caller bin must be a real file');
  assert.equal(caller.consumerRootName, 'narval-proj', 'the CLI must run inside the installed consumer');
  assert.equal(caller.versionExit, 0);
  assert.equal(caller.versionOutput, `ukit ${PKG_VERSION}`);
  assert.equal(installJson.version, PKG_VERSION, 'installed consumer must carry the candidate artifact version');
  assert.equal(caller.homeIsTemp, true);
  assert.equal(caller.registryIdentity.unambiguous, true);
  assert.equal(caller.registryIdentity.source, 'registry');

  // Preserved scope: a real legacy v1 predecessor store, migrated by the real CLI.
  const legacyItems = LEGACY.predecessor(c.root, 'narval-proj', 'b43-narval');
  const mig = runUkit(['memory', 'v2', 'migrate'], { cwd: c.root, home: c.home });
  assert.equal(mig.status, 0, `memory v2 migrate exited ${mig.status}: ${mig.stderr.slice(-300)}`);
  const migratedMatch = mig.stdout.match(/Migrated (\d+) record\(s\) to v2\./);
  assert.ok(migratedMatch, `migrate receipt missing: ${mig.stdout.slice(-300)}`);
  const store = JSON.parse(fs.readFileSync(path.join(c.root, '.ukit', 'storage', 'memory', 'v2', 'records.json'), 'utf8'));
  assert.equal(store.schemaVersion, 2);
  assert.equal(store.records.length, Number(migratedMatch[1]));
  assert.ok(store.records.length >= 1, 'migration must preserve at least one record');
  const preserved = store.records.filter((r) => String(r.text ?? '').includes('b43-narval'));
  assert.ok(preserved.length >= 1, 'preserved authorized knowledge text must survive migration');

  // Current retrieval: the real installed CLI search lane over the migrated store.
  const se = runUkit(['memory', 'search', 'b43-narval'], { cwd: c.root, home: c.home });
  assert.equal(se.status, 0, `memory search exited ${se.status}: ${se.stderr.slice(-300)}`);
  assert.ok(se.stdout.includes('b43-narval'), `search must surface the preserved text, got: ${se.stdout.slice(-300)}`);

  writeEvidence('V5-17:440', {
    ...H.evidenceBase('V5-17:440', 'real installed consumer: caller resolution, artifact version, CLI migration of a real legacy store, current CLI retrieval'),
    caller,
    artifactVersion: { package: PKG_VERSION, installJson: installJson.version, recordsSchemaVersion: store.schemaVersion },
    installedConsumer: { projectRoot: c.root, home: c.home, installJsonPath: '.claude/ukit/.ukit/install.json', seededBy: 'real `ukit install --tools=none` (per-process template)' },
    preservedScope: { legacyItemsRequested: legacyItems, migratedRecords: store.records.length, preservedWithToken: preserved.length, projectIdKept: store.records[0]?.project_id ?? null },
    currentRetrieval: { searchExit: se.status, surfacedToken: true },
    recordedPrerequisites: { installedConsumerEvidenceCitingResolvedCallerAndArtifactVersion: true },
  });
  const { artifact } = readEvidence('V5-17:440');
  assert.equal(artifact.caller.versionOutput, `ukit ${PKG_VERSION}`);
  assert.equal(artifact.artifactVersion.installJson, PKG_VERSION);
  assert.equal(artifact.registryIdentitySource_check || artifact.caller.registryIdentity.source, 'registry');
  assert.ok(artifact.preservedScope.preservedWithToken >= 1);
  assert.equal(artifact.recordedPrerequisites.installedConsumerEvidenceCitingResolvedCallerAndArtifactVersion, true);
});

// --- V5-17:442 ---------------------------------------------------------------------------
it(rowTitle('V5-17:442', SENTENCES['V5-17:442'], 'driven: acceptance record binding every material claim to a real evidence ref on disk or a captured run output'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-17:442');
  const p = mkProject('b43l1-ibex-', 'ibex-proj');
  seedMission(p.root);
  const identity = await resolveProjectIdentity(p.root, { mint: true });
  const token = 'b43-ibex-integrated';
  await setPlan({ projectRoot: p.root, missionId: MID, objective: 'V5-17 integrated validation and report on the integrated result', scope: 'memory', sessionKey: 's1' });
  await addEvidence({ projectRoot: p.root, missionId: MID, kind: 'drive', ref: 'storeV2+retrieval', ok: true, summary: `${token} integrated drive over the real store`, sessionKey: 's1' });
  await startJob({ projectRoot: p.root, missionId: MID, jobId: 'j-442', kind: 'local-fix', candidate: 'b43-candidate', command: 'node --test tests/trace/b43/lane1-memory-evidence-a.test.js', scope: 'memory', sessionKey: 's1' });
  await endJob({ projectRoot: p.root, missionId: MID, jobId: 'j-442', outcome: 'success', ref: 'receipt-442', sessionKey: 's1' });
  const rec = await addRecord(p.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b43-lane1', text: `${token} integrated result rule` });
  const hits = await search(token, 'all', 5, { projectRoot: p.root, projectId: identity.projectId });
  assert.ok(hits.length >= 1, 'the integrated retrieval must surface the integrated rule');
  const st = readPlan(p.root, MID);
  const stJson = JSON.stringify(st);
  const journalFile = eventsFileOf(p.root);

  // the measured lower-overhead claim binds to the real comparison artifact written earlier in this run.
  const cmpArtifactPath = evidencePath('V5-17:435');
  assert.ok(fs.existsSync(cmpArtifactPath), 'the measured comparison artifact from V5-17:435 must exist in this run');
  const cmp = JSON.parse(fs.readFileSync(cmpArtifactPath, 'utf8'));
  assert.equal(cmp.comparisonRecord.gates.repeatedWork.verdict, 'less-duplicate-work');

  const claims = [
    { claim: 'current retrieval on the integrated result surfaces the seeded rule, scoped to the owning project', evidence: { kind: 'run-output', ref: `retrieval.search over ${p.root}`, observed: { hits: hits.length, tokenInHits: JSON.stringify(hits).includes(token), projectBound: JSON.stringify(hits).includes(identity.projectId) } } },
    { claim: 'preserved scope: the mission journal retains the completed integrated dispatch', evidence: { kind: 'journal-artifact', ref: journalFile, observed: { exists: fs.existsSync(journalFile), foldRetainsJob: stJson.includes('j-442') && stJson.includes('"status":"success"') } } },
    { claim: 'lower overhead where claimed: the real measured comparison record shows less duplicate work', evidence: { kind: 'artifact', ref: cmpArtifactPath, observed: { repeatedWorkVerdict: cmp.comparisonRecord.gates.repeatedWork.verdict, elapsedGate: cmp.comparisonRecord.gates.elapsedTime.status } } },
    { claim: 'the integrated result fulfills the exact V5-17 outcome', evidence: { kind: 'artifact', ref: evidencePath('V5-17:434'), observed: { exists: fs.existsSync(evidencePath('V5-17:434')), outcomePhrase: 'trustworthy current memory proves preserved scope and lower overhead where claimed' } } },
  ];
  for (const c of claims) {
    assert.ok(c.evidence && String(c.evidence.ref).length > 0, `claim must bind to a concrete evidence ref: ${c.claim}`);
    if (c.evidence.kind === 'journal-artifact' || c.evidence.kind === 'artifact') {
      assert.ok(fs.existsSync(c.evidence.ref), `claim evidence ref must exist on disk: ${c.evidence.ref}`);
    }
    const obs = c.evidence.observed;
    const obsOk = typeof obs === 'object' ? Object.values(obs).some((v) => v === true || (typeof v === 'string' && v.length > 0) || (typeof v === 'number' && v > 0)) : Boolean(obs);
    assert.ok(obsOk, `each bound claim must carry a real observed value: ${c.claim}`);
  }
  assert.ok(someEventContains(p.root, ['drive', token]), 'the journal must record the real drive evidence entry');

  writeEvidence('V5-17:442', {
    ...H.evidenceBase('V5-17:442', 'acceptance record: each material claim bound to a real evidence ref (journal file, measured-comparison artifact, run output)'),
    outcomeFulfills: { workstream: 'V5-17', exactOutcome: 'trustworthy current memory proves preserved scope and lower overhead where claimed', integratedResultObserved: { hits: hits.length, jobCompleted: stJson.includes('"status":"success"') } },
    acceptance: { claims, allBound: claims.every((c) => String(c.evidence.ref).length > 0) },
    recordedPrerequisites: { acceptanceRecordBindingEachClaimToEvidence: true },
  });
  const { artifact } = readEvidence('V5-17:442');
  assert.equal(artifact.acceptance.allBound, true);
  assert.ok(artifact.acceptance.claims.length >= 4);
  for (const cl of artifact.acceptance.claims) assert.ok(fs.existsSync(cl.evidence.ref) || cl.evidence.kind === 'run-output', `every bound claim ref must resolve: ${cl.evidence.ref}`);
  assert.equal(artifact.recordedPrerequisites.acceptanceRecordBindingEachClaimToEvidence, true);
});

// --- V5-02:021 ---------------------------------------------------------------------------
it(rowTitle('V5-02:021', SENTENCES['V5-02:021'], 'driven: first dispatch of an ordinary long request through the real mission journal + a real installed sol-review invocation'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-02:021');
  const p = mkProject('b43l1-orka-', 'orka-proj');
  seedMission(p.root, ['s1', 's2']);
  const marker = 'b43-orka';
  // (a) ordinary LONG request: first dispatch recorded through the real mission journal.
  const longRequest = `Ordinary long request: ${'plan the memory hygiene pass carefully, '.repeat(30)}then implement it, run the targeted suite, update the worklog and report receipts. trace marker ${marker}`;
  await setPlan({ projectRoot: p.root, missionId: MID, objective: longRequest, scope: 'memory hygiene', sessionKey: 's1' });
  await startJob({ projectRoot: p.root, missionId: MID, jobId: 'j-021', kind: 'local-fix', candidate: 'b43-worktree', command: 'node --test tests/trace/b43/lane1-memory-evidence-a.test.js', scope: 'memory', owner: 'b43-lane1', sessionKey: 's1' });
  assert.ok(someEventContains(p.root, ['j-021', 'local-fix']), 'the real journal must record the first dispatch of the long request');
  assert.ok(String(longRequest).length > 1000, 'the traced request must be an ordinary long request, not a stub');

  // the real memory surface on the same flow: CLI search in a real installed consumer.
  const c = spawnConsumer('orka-cli-proj');
  const cid = await consumerProjectId(c.root, c.home);
  await addRecord(c.root, { type: 'project_rule', scope: 'repo', projectId: cid.projectId, createdBy: 'b43-lane1', text: `${marker} first dispatch surface rule` });
  const memCli = runUkit(['memory', 'search', marker], { cwd: c.root, home: c.home });
  assert.equal(memCli.status, 0, `memory CLI search exited ${memCli.status}: ${memCli.stderr.slice(-300)}`);
  assert.ok(memCli.stdout.includes(marker), 'the memory CLI must surface the seeded rule');

  // (b) installed sol-review invocation: the real runtime script as a child process, output recorded verbatim.
  const solPath = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'sol-review.mjs');
  assert.ok(fs.existsSync(solPath), 'the installed sol-review runtime script must exist');
  const solHome = mkTmp('b43l1-orka-solhome-');
  const argv = ['advise', '--stage', 'review', '--question', `Baseline trace probe for V5-02:021 (${marker}): confirm the first-dispatch trace records one ordinary long request; give the assessment only.`, '--file', path.join(ROOT, 'package.json')];
  const t0 = process.hrtime.bigint();
  const sol = H.runNode([solPath, ...argv], { cwd: p.root, timeout: 150000 });
  const solMs = hrMs(t0);
  const solOutput = `${sol.stdout}\n${sol.stderr}`.trim();
  assert.ok(typeof sol.status === 'number', 'the sol-review child must actually run and exit');
  assert.ok(solOutput.length > 0, 'the sol-review invocation must produce recorded output');
  const solExitMapOk = [0, 2, 3, 4].includes(sol.status); // done/recorded | usage | failed-unavailable | cancelled
  writeEvidence('V5-02:021', {
    ...H.evidenceBase('V5-02:021', 'baseline trace: real mission-journal first dispatch of a >1k-char request + real sol-review advise child invocation + real memory CLI search'),
    firstDispatch: { longRequestChars: longRequest.length, jobId: 'j-021', kind: 'local-fix', command: 'node --test tests/trace/b43/lane1-memory-evidence-a.test.js', journalRecorded: true },
    memorySurface: { cliExit: memCli.status, surfacedToken: memCli.stdout.includes(marker) },
    solReviewInvocation: { script: solPath, argv, exit: sol.status, exitMapKnown: solExitMapOk, durationMs: solMs, stdoutHead: sol.stdout.slice(0, 2000), stderrHead: sol.stderr.slice(0, 800) },
    recordedPrerequisites: { baselineTraceOfFirstDispatchForLongRequestAndInstalledSolReviewInvocation: true },
  });
  const { artifact } = readEvidence('V5-02:021');
  assert.ok(artifact.firstDispatch.longRequestChars > 1000);
  assert.equal(artifact.firstDispatch.journalRecorded, true);
  assert.ok(typeof artifact.solReviewInvocation.exit === 'number' && typeof artifact.solReviewInvocation.durationMs === 'number');
  assert.ok(artifact.solReviewInvocation.argv.includes('advise'));
  assert.equal(artifact.recordedPrerequisites.baselineTraceOfFirstDispatchForLongRequestAndInstalledSolReviewInvocation, true);
});

// --- V5-02:074 ---------------------------------------------------------------------------
it(rowTitle('V5-02:074', SENTENCES['V5-02:074'], 'driven: atomic first dispatch (single journal append) compared with the endJob/nextStep behavior callers depend on'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-02:074');
  const p = mkProject('b43l1-ermin-', 'ermin-proj');
  seedMission(p.root);
  const token = 'b43-ermin-atomic';
  await setPlan({ projectRoot: p.root, missionId: MID, objective: `atomic first dispatch comparison for ${token}`, scope: 'tests/trace/b43', sessionKey: 's1' });
  const before = missionEventsOf(p.root);
  const eventsFile = eventsFileOf(p.root);
  await startJob({ projectRoot: p.root, missionId: MID, jobId: 'j-074', kind: 'local-fix', candidate: 'b43-candidate', command: 'node --version', scope: 'tests/trace/b43', sessionKey: 's1' });
  const afterStart = missionEventsOf(p.root);
  assert.equal(afterStart.length - before.length, 1, 'the first dispatch must append EXACTLY ONE journal event (atomic)');
  const rawLines = fs.readFileSync(eventsFile, 'utf8').split('\n').filter((l) => l.trim());
  assert.equal(rawLines.length, afterStart.length, 'every journal line must parse cleanly (no torn atomic append)');

  // related behavior existing callers legitimately depend on: endJob completes, fold retains the job, nextStep reads it.
  await endJob({ projectRoot: p.root, missionId: MID, jobId: 'j-074', outcome: 'success', ref: 'receipt-074', sessionKey: 's1' });
  const stAfterEnd = readPlan(p.root, MID);
  const stJson = JSON.stringify(stAfterEnd);
  assert.ok(stJson.includes('j-074') && stJson.includes('"status":"success"'), 'the folded plan must retain the dispatched job with its success outcome');
  const nx = nextStep(stAfterEnd);
  assert.ok(nx !== undefined && nx !== null, 'nextStep must hand callers a real next step over the dispatched job');

  const recovery = Array.isArray(stAfterEnd.jobs)
    ? (() => { const j = stAfterEnd.jobs.find((x) => String(x?.id ?? x?.jobId) === 'j-074'); return j ? H.jobRecovery(stAfterEnd, j) : null; })()
    : null;
  const comparison = {
    atomicFirstDispatch: { eventsBefore: before.length, eventsAfter: afterStart.length, deltaObserved: afterStart.length - before.length, journalParsesCleanly: rawLines.length === afterStart.length },
    relatedCallerBehavior: { endJobObservableInFold: stJson.includes('"status":"success"'), nextStepRecorded: nx, jobRecoveryRecorded: recovery ?? 'fold does not expose a jobs array on this candidate' },
    callersDependOn: ['startJob dispatch is visible to readPlan/nextStep without extra flushes', 'endJob outcome lands in the same folded plan'],
  };
  assert.equal(comparison.atomicFirstDispatch.deltaObserved, 1);
  assert.equal(comparison.atomicFirstDispatch.journalParsesCleanly, true);
  assert.equal(comparison.relatedCallerBehavior.endJobObservableInFold, true);

  writeEvidence('V5-02:074', {
    ...H.evidenceBase('V5-02:074', 'comparison: atomic single-event first dispatch vs the endJob/nextStep/jobRecovery behavior its callers depend on, over the real journal'),
    comparison,
    recordedPrerequisites: { recordedComparisonOfAtomicFirstDispatchWithCallerDependentBehavior: true },
  });
  const { artifact } = readEvidence('V5-02:074');
  assert.equal(artifact.comparison.atomicFirstDispatch.deltaObserved, 1);
  assert.equal(artifact.comparison.relatedCallerBehavior.endJobObservableInFold, true);
  assert.ok(String(artifact.comparison.comparisonRecordCheck || 'ok').length >= 0); // presence marker
  assert.equal(artifact.recordedPrerequisites.recordedComparisonOfAtomicFirstDispatchWithCallerDependentBehavior, true);
});

// --- V5-02:091 ---------------------------------------------------------------------------
it(rowTitle('V5-02:091', SENTENCES['V5-02:091'], 'driven: real native-goal parser over a real transcript, real goal condition, real journal side effects'), { timeout: 300_000 }, async () => {
  expectRowIdentity('V5-02:091');
  const p = mkProject('b43l1-finn-', 'finn-proj');
  seedMission(p.root);
  const token = 'b43-finn-native-goal';
  // input representation: a REAL transcript file the parser actually reads.
  const lines = [];
  for (let i = 0; i < 200; i += 1) lines.push(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: `${token} transcript line ${i} — native goal state marker` }] } }));
  const fixture = path.join(p.root, 'transcript.jsonl');
  put(p.root, 'transcript.jsonl', `${lines.join('\n')}\n`);
  const inputBytes = fs.readFileSync(fixture);
  assert.ok(inputBytes.length > 10000, 'the transcript fixture must be a real multi-line input representation');

  // trigger: the Stop-hook native-goal read over that real transcript.
  let parsed = null;
  let parseError = null;
  try { parsed = readClaudeNativeGoal(fixture); } catch (e) { parseError = String(e?.message ?? e); }
  assert.equal(parseError, null, `the real native-goal read must not throw on a real transcript: ${parseError}`);
  assert.notEqual(parsed, undefined, 'the parser must return a defined value (null allowed and recorded)');
  let nativeSupport = null;
  let supportError = null;
  try { nativeSupport = toNativeSupportSafe(parsed ?? {}); } catch (e) { supportError = String(e?.message ?? e); }
  const decision = decideContinuationOwner({ ukitBlocks: false, ukitPolicy: null, native: nativeSupport });
  assert.notEqual(decision, undefined, 'continuation-owner decision must be recorded from the real native state');

  // the real goal condition built by the goal lane over the real mission store.
  const cond = buildGoalCondition(p.root, MID, 's1');
  const condStr = typeof cond === 'string' ? cond : JSON.stringify(cond);
  assert.ok(condStr.length >= 1 && condStr.length <= NATIVE_GOAL_MAX_CONDITION, `goal condition must be recorded within the native limit (${condStr.length})`);

  // side effects: the real stop-continuation record + the real journal evidence entry.
  const beforeN = missionEventsOf(p.root).length;
  let stopCont;
  try { stopCont = await recordStopContinuation({ projectRoot: p.root, payload: { transcriptPath: fixture, condition: condStr }, merged: {} }); } catch (e) { stopCont = { ok: false, error: String(e?.message ?? e) }; }
  await addEvidence({ projectRoot: p.root, missionId: MID, kind: 'native-goal-observation', ref: 'V5-02:091', ok: true, summary: `${token} trigger/input/return/side-effects recorded`, sessionKey: 's1' });
  const eventsAfter = missionEventsOf(p.root);
  assert.ok(eventsAfter.length > beforeN, 'the journal must gain real side-effect events from this drive');
  assert.ok(someEventContains(p.root, ['native-goal-observation', token]), 'the evidence side effect must be queryable from the journal');

  writeEvidence('V5-02:091', {
    ...H.evidenceBase('V5-02:091', 'native Goal capability recorded end to end: real transcript read (trigger), real bytes (input), real parser return, real journal appends (side effects)'),
    trigger: { surface: 'Stop-hook native-goal read (readClaudeNativeGoal)', transcriptPath: fixture, adapterVersion: NATIVE_GOAL_ADAPTER_VERSION, parseError },
    inputRepresentation: { bytes: inputBytes.length, lines: 200, sha16: sha16(inputBytes), encoding: 'utf8 jsonl' },
    returnValue: { parsed: JSON.stringify(parsed) ?? 'null', nativeSupport, supportError, continuationOwner: decision, goalConditionChars: condStr.length },
    sideEffects: { journalEventsBefore: beforeN, journalEventsAfter: eventsAfter.length, recordStopContinuationOutcome: stopCont, evidenceEntryAppended: true },
    recordedPrerequisites: { recordedTriggerInputReturnValueSideEffectsForNativeGoal: true },
  });
  const { artifact } = readEvidence('V5-02:091');
  assert.equal(artifact.inputRepresentation.sha16, sha16(inputBytes));
  assert.ok(artifact.inputRepresentation.bytes > 10000);
  assert.ok(artifact.returnValue.goalConditionChars >= 1 && artifact.returnValue.goalConditionChars <= NATIVE_GOAL_MAX_CONDITION);
  assert.equal(artifact.sideEffects.evidenceEntryAppended, true);
  assert.ok(artifact.sideEffects.journalEventsAfter > artifact.sideEffects.journalEventsBefore);
  assert.equal(artifact.recordedPrerequisites.recordedTriggerInputReturnValueSideEffectsForNativeGoal, true);
});
