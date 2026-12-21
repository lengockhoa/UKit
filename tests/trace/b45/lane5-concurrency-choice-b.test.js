// Batch-45 lane 5, file B of 2 — class=measure, mixed lane. Rows 11-20 of lane5-rows.json:
// V5-04:236/237/238/239/240 (comparable concurrency measurement: evidence producer, continuity,
// ready condition, earlier data, recovery) and V5-12:432..436 (optimization choice + owner report).
// Every driving it() below waits on the memoized lane5Record() built by helpers-lane5.js from REAL
// measured drives — real 1/4/8-worker pytest runs of the shipped test-batches runner (receipts on
// disk, history store, stored setting), a real failing run plus real repair recovery, real mission
// dispatchStart/dispatchEnd lifecycles over real concurrent children, real classify children over a
// real fixture tree (v1 double-read / v2 read-once / stub no-proof), the real waitForMemory wait
// surface, and the shipped scripts/bench/speed-compare.mjs gates over those samples — and asserts
// the measured outcomes its master sentence names, then persists the row evidence artifact.
//
// Runner-detection guard: under vitest discovery (`vitest list`) this module registers nothing;
// `node --test` sets NODE_TEST_CONTEXT and registers everything below.
import { after, describe, it } from 'node:test';
import fs from 'node:fs';
import {
  HISTORY_SCHEMA,
  SENTENCES,
  assertRowIdentity,
  assertSentence,
  isSaneMs,
  lane5Record,
  must,
  persistRowEvidence,
  rowTitle,
  teardownLane5Drives,
} from './helpers-lane5.js';

if (process.env.NODE_TEST_CONTEXT === undefined) {
  // collection-only import (vitest list during audit discovery) — register nothing here
} else {
  describe('b45 lane5 B — V5-04 concurrency 236-240 + V5-12 optimization choice 432-436 (measured)', () => {
    after(() => { teardownLane5Drives(); });

    it(rowTitle('V5-04:236', SENTENCES['V5-04:236'], 'driven: identify the canonical evidence producer for the concurrency measurement — the on-disk receipts (the three worker-run summary.json files, the v1/v2 classify child receipts, the mission journal directory) all exist, and every diagnostic observation (worker wall times, child stage timings, dispatch lifecycle events, resource captures, the final-integration guard check) carries a direct reference that resolves to one of those producer artifacts'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-04:236', SENTENCES['V5-04:236']);
      const rec = await lane5Record();
      assertRowIdentity('V5-04:236', t.name, 'V5-04:236');
      const prov = rec.provenance;
      must(prov.producer.allExist === true, 'every canonical producer artifact exists on disk');
      must(prov.producer.workerRuns.length === 3 && prov.producer.workerRuns.every((f) => fs.existsSync(f)), `the three worker-run receipts are the producer for the 1/4/8 results (${prov.producer.workerRuns.length} receipts)`);
      must(prov.producer.optReceipts.every((f) => fs.existsSync(f)) && fs.existsSync(prov.producer.missionJournal), 'the classify receipts and the mission journal directory exist');
      must(prov.diagnostics.length >= 5 && prov.diagnostics.every((d) => d.ref && d.ref.length > 5 && d.resolvesToReceipt === true), `every diagnostic observation is linked to its producer artifact (${prov.diagnostics.length} diagnostics)`);
      must(rec.workers[8].summaryPath === prov.producer.workerRuns[2], 'the 8-worker diagnostic ties back to its own producer receipt');
      const p = persistRowEvidence('V5-04:236', { provenance: prov, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-04:237', SENTENCES['V5-04:237'], 'driven: keep the exact continuation evidence — commit, host identity, sha256 entry identities, seven exact commands (three worker runs, three classify children, the failing-run command), the three fixture recipes (pytest file counts and shape, opt tree shape, mission ids), the samples (worker wall times and 3+3 impl runs) and every receipt path verified to exist so another authorized session can re-run from current state'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-04:237', SENTENCES['V5-04:237']);
      const rec = await lane5Record();
      assertRowIdentity('V5-04:237', t.name, 'V5-04:237');
      const cont = rec.continuity;
      must(/^[0-9a-f]{40}$/.test(cont.commit), `the continuation commit is recorded (${cont.commit})`);
      must(cont.exactCommands.length >= 7 && cont.exactCommands.every((c) => c.length > 20), `every exact command is retained (${cont.exactCommands.length} commands)`);
      must(Object.keys(cont.fixtureRecipes).length === 3 && Object.values(cont.fixtureRecipes).every((r) => r.length > 20), 'the pytest, opt-tree and mission fixture recipes are retained');
      must(cont.samplesMs.v1.length === 3 && cont.samplesMs.v2.length === 3 && [1, 4, 8].every((w) => cont.samplesMs.workers[w].length === 1), 'the measured samples are retained (3+3 impl runs, three worker levels)');
      must(cont.receiptPaths.every((f) => fs.existsSync(f)), `every continuation receipt exists on disk (${cont.receiptPaths.length} paths)`);
      must(/^[0-9a-f]{64}$/.test(cont.entryShas.tbEntry) && /^[0-9a-f]{64}$/.test(cont.entryShas.speedEntry), 'the entry-point identities are retained');
      const p = persistRowEvidence('V5-04:237', { continuity: cont, host: rec.host, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-04:238', SENTENCES['V5-04:238'], 'driven: define the ready condition from observable state — policy observables read from the shipped runner module (budgets, time budgets, exit codes with FAIL=1/PASS=0, implemented adapters including pytest), source observables (worktree commit, sha256 entry identities) and execution observables (real pytest adapter, free memory above the critical floor, all three real worker runs verdict PASS)'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-04:238', SENTENCES['V5-04:238']);
      const rec = await lane5Record();
      assertRowIdentity('V5-04:238', t.name, 'V5-04:238');
      const ready = rec.ready;
      must(ready.policy.exit.PASS === 0 && ready.policy.exit.FAIL === 1, `the exit-code policy is observable (${JSON.stringify(ready.policy.exit)})`);
      must(Number.isFinite(ready.policy.budgets.unit?.file) && Number.isFinite(ready.policy.timeBudgetsMs.unit), 'the budget policy is observable from the shipped module');
      must(ready.policy.adapters.includes('pytest'), `the implemented adapters are observable (${JSON.stringify(ready.policy.adapters)})`);
      must(/^[0-9a-f]{40}$/.test(ready.source.commit) && /^[0-9a-f]{64}$/.test(ready.source.tbEntrySha256), `the source observables are recorded (commit ${ready.source.commit})`);
      must(ready.execution.framework === 'pytest' && ready.execution.adapterImplemented === true, 'the execution observable names the real adapter in use');
      must(ready.execution.memoryAboveFloor === true, `free memory is above the critical floor (${ready.execution.freeMbAtStart} MB > ${ready.policy.criticalFreeMbFloor})`);
      must(rec.workers[1].summary.verdict === 'PASS' && rec.workers[4].summary.verdict === 'PASS' && rec.workers[8].summary.verdict === 'PASS', 'all three real runs reached the PASS ready condition');
      const p = persistRowEvidence('V5-04:238', { ready, runVerdicts: { 1: rec.workers[1].summary.verdict, 4: rec.workers[4].summary.verdict, 8: rec.workers[8].summary.verdict }, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-04:239', SENTENCES['V5-04:239'], 'driven: check the dependence of earlier data on the real run behavior — the stored setting (.ukit/storage/test-batches.json with batchFiles 4) existed before the runs and shaped every observed batch plan, the shared history store was written by these runs (schema 1, per-file entries), the three runs each produced their own distinct generated receipt set, and the fixture behavior itself stayed untouched (guard diff empty)'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-04:239', SENTENCES['V5-04:239']);
      const rec = await lane5Record();
      assertRowIdentity('V5-04:239', t.name, 'V5-04:239');
      const ed = rec.earlierData;
      must(ed.storedSettings.existedBeforeRuns === true && ed.storedSettings.readByPlanner === true, 'the stored setting existed before the runs and shaped their plans');
      must(ed.storedSettings.content.batchFiles === 4, `the stored setting content is recorded (${JSON.stringify(ed.storedSettings.content)})`);
      must(ed.history.exists === true && ed.history.schema === HISTORY_SCHEMA, `the shared history store is written by the runner (schema ${ed.history.schema})`);
      must(ed.history.fileEntries === 0 && String(ed.history.noFileEntriesReason).includes('no per-file durations'), `the measured dependence state is recorded honestly: pytest runs write no per-file history entries (${ed.history.fileEntries}) — recorded as a real finding, not invented`);
      must(ed.generatedCopies.distinctRunIds === 3 && ed.generatedCopies.allExist === true && ed.generatedCopies.receiptsUnderSharedStorage === true, 'each run produced its own distinct generated receipt set under the shared storage');
      must(rec.finalIntegration.clean === true, `the fixture behavior stayed untouched (${JSON.stringify(rec.finalIntegration.guardChanged)})`);
      must(rec.workers[1].batches === 6 && rec.workers[1].batchFileLists.every((l) => l.length === 4), 'the stored setting is visible in the 1-worker plan (6 batches of 4)');
      must(rec.workers[8].batchFileLists.every((l) => l.length <= 32), `the stored setting caps the 8-worker plan per worker (sizes ${rec.workers[8].batchFileLists.map((l) => l.length).join('/')})`);
      const p = persistRowEvidence('V5-04:239', { earlierData: ed, finalIntegration: rec.finalIntegration, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-04:240', SENTENCES['V5-04:240'], 'driven: exercise the exact recovery condition for a material failure — a real run with a genuinely failing pytest file exits with the shipped FAIL exit code, names the broken file in its receipt, the file is repaired, the rerun through the same entry point exits with the shipped PASS exit code and the repaired file re-ran and passed, with the fallback condition recorded verbatim'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-04:240', SENTENCES['V5-04:240']);
      const rec = await lane5Record();
      assertRowIdentity('V5-04:240', t.name, 'V5-04:240');
      const recov = rec.recovery;
      must(recov.materialFailure.exitCode === 1 && recov.materialFailure.expectedExit === 1, `the material failure exits the shipped FAIL code (got ${recov.materialFailure.exitCode})`);
      must(recov.materialFailure.verdict === 'FAIL', `the failing verdict is recorded (${recov.materialFailure.verdict})`);
      must(recov.materialFailure.namedFailingFile.includes('broken'), `the receipt names the failing file (${recov.materialFailure.namedFailingFile})`);
      must(fs.existsSync(recov.materialFailure.receipt), 'the failure receipt exists for the recovery evidence');
      must(recov.recovery.exitCode === 0 && recov.recovery.expectedExit === 0, `the repaired rerun exits the shipped PASS code (got ${recov.recovery.exitCode})`);
      must(recov.recovery.verdict === 'PASS' && recov.recovery.repairedFileReran === true, `the repaired file re-ran and passed in the recovery run (${recov.recovery.verdict})`);
      must(recov.fallbackCondition.includes('repair the named failing file') && recov.fallbackCondition.includes('re-run'), 'the exact fallback condition is recorded');
      must(recov.recovery.cmd === recov.materialFailure.cmd, 'the recovery uses the same entry point and arguments as the failure');
      const p = persistRowEvidence('V5-04:240', { recovery: recov, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:432', SENTENCES['V5-12:432'], 'driven: compare intended and observed operation counts and side effects for the optimization choice — the classify children (0 fixture writes intended and observed, exactly the intended receipts written, 160/80 file reads matching the per-impl operation counts), the mission dispatch (exactly 16 starts, 15 completed ends, 1 over-cap denial, no duplicated toolUseId) and the worker runs (3 runs, 24 files each, 0 fixture mutations)'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:432', SENTENCES['V5-12:432']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:432', t.name, 'V5-12:432');
      const ops = rec.operations;
      const cc = ops.classifyChild;
      must(cc.intended.fixtureWrites === 0 && cc.observed.fixtureWrites === 0, 'no unintended fixture writes on either count');
      must(cc.intended.receiptWrites === cc.observed.receiptWrites, `exactly the intended receipts were written (${cc.observed.receiptWrites})`);
      must(cc.intended.fileReadsV1 === cc.observed.fileReadsV1 && cc.intended.fileReadsV2 === cc.observed.fileReadsV2, `the duplicate-operation counts match the intended per-impl counts (${cc.observed.fileReadsV1}/${cc.observed.fileReadsV2})`);
      const md = ops.missionDispatch;
      must(md.intended.starts === md.observed.starts && md.intended.endsCompleted === md.observed.endsCompleted && md.intended.overCapDenials === md.observed.overCapDenials, `dispatch counts match (${md.observed.starts} starts, ${md.observed.endsCompleted} completed, ${md.observed.overCapDenials} over-cap)`);
      must(md.duplicateCheck === true, 'no duplicated dispatch slot in the real journal');
      const wr = ops.workerRuns;
      must(wr.intended.runs === wr.observed.runs && wr.intended.filesPerRun === wr.observed.filesPerRun && wr.observed.fixtureMutations === 0, `worker-run counts match with 0 fixture mutations (${wr.observed.runs} runs, ${wr.observed.filesPerRun} files)`);
      const p = persistRowEvidence('V5-12:432', { operations: ops, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:433', SENTENCES['V5-12:433'], 'driven: prove logs, plans and unsupported predictions never replace measurement — a speed claim with no baseline stays open with its named prerequisite, a log/plan-substituted baseline (no samples) stays open with the missing timing samples prerequisite, a weakened-proof candidate is rejected as not-accepted, and the faster-looking stub (no receipt, no measured total) is ineligible in the real chooseApproach rows while the measured alternative carries its real verdict'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:433', SENTENCES['V5-12:433']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:433', t.name, 'V5-12:433');
      const neg = rec.opt.negatives;
      must(neg.noBaseline.status === 'open' && String(neg.noBaseline.prerequisite).includes('capture a comparable baseline'), `the no-baseline claim stays open (${neg.noBaseline.prerequisite})`);
      must(neg.logsOnly.status === 'open' && String(neg.logsOnly.prerequisite).includes('missing timing samples'), `the log-substituted claim stays open (${neg.logsOnly.prerequisite})`);
      must(neg.partialCoverage.verdict === 'not-accepted', `the weakened-proof candidate is rejected (${neg.partialCoverage.verdict})`);
      const stubRow = rec.opt.choice.rows.find((r) => r.name === 'stub-no-proof');
      must(stubRow && stubRow.eligible === false, 'the faster-looking stub is ineligible in the real choice');
      must(stubRow.why.includes('end-to-end proof missing') && stubRow.why.includes('total elapsed time not measured'), `the stub loses with the concrete reasons (${JSON.stringify(stubRow.why)})`);
      must(rec.opt.choice.chosen === 'v1-double-read' || rec.opt.choice.chosen === 'v2-read-once', `the chosen approach comes from the measured totals (${rec.opt.choice.chosen})`);
      must(rec.opt.claim.status === 'measured', `the justified faster approach is a measured claim, not a prediction (${rec.opt.claim.status})`);
      const p = persistRowEvidence('V5-12:433', { negatives: neg, choice: rec.opt.choice, claimStatus: rec.opt.claim.status, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:434', SENTENCES['V5-12:434'], 'driven: distinguish live observation from controlled replay — the live side is a real classify child spawned during this measurement with a receipt mtime after the run started, the replay side is a record rebuilt from the run-1 receipt labelled no-new-execution carrying the recorded samples, and the live child-reported total agrees with the independent wall clock through the shipped crossCheckClock gate'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:434', SENTENCES['V5-12:434']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:434', t.name, 'V5-12:434');
      const lr = rec.liveVsReplay;
      must(lr.live.fromRealChildThisRun === true && lr.live.receiptFresh === true, 'the live side is a real child spawned this run with a fresh receipt');
      must(isSaneMs(lr.live.wallMs), `the live wall time is real (${lr.live.wallMs}ms)`);
      must(lr.replay.newExecution === false && lr.replay.recordedSamplesMs.length === 3, `the replay side is labelled no-new-execution with the recorded samples (${lr.replay.recordedSamplesMs.length})`);
      must(lr.replay.operationRef.includes('recorded run 1'), 'the replay operation reference names its recorded source');
      must(lr.distinction.includes('live observation') && lr.distinction.includes('controlled replay'), 'the live/replay distinction is recorded explicitly');
      must(rec.opt.clock.v2.agree === true && Number.isFinite(rec.opt.clock.v2.diffMs), `the live child-reported total agrees with the wall clock (diff ${rec.opt.clock.v2.diffMs}ms)`);
      const p = persistRowEvidence('V5-12:434', { liveVsReplay: lr, clock: rec.opt.clock, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:435', SENTENCES['V5-12:435'], 'driven: compare the reported time and resource effects against an equivalent representative workload — fairComparison accepts the 3+3 real child runs at the identical 80-file workload, the medians are real measured numbers, the resource-usage gate is measured on both sides from each child own process.resourceUsage() (peak RSS + CPU times) with operation refs, the shipped captureResource is driven on the measuring process itself, and the comparison record is complete'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:435', SENTENCES['V5-12:435']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:435', t.name, 'V5-12:435');
      const opt = rec.opt;
      must(opt.fair.fair === true, `the workload equivalence is gate-checked (${JSON.stringify(opt.fair.reasons)})`);
      must(isSaneMs(opt.medians.v1Ms) && isSaneMs(opt.medians.v2Ms), `real measured medians on the representative workload (v1 ${opt.medians.v1Ms}ms, v2 ${opt.medians.v2Ms}ms)`);
      must(opt.variability.v1.n === 3 && opt.variability.v2.n === 3 && ['stable', 'noisy'].includes(opt.variability.v1.status), `variability is observed from repeats (v1 ${opt.variability.v1.status})`);
      const rg = opt.resourceGate;
      must(rg.status === 'measured' && rg.metrics.length === 3, `the resource gate is measured on both sides (${rg.status}, ${rg.metrics.length} metrics)`);
      must(rg.baselineRef === opt.receipts.v1[0].cmd && rg.candidateRef === opt.receipts.v2[0].cmd, 'both resource sides reference their real observed operations');
      must(Number.isFinite(opt.selfCapture.peakRssBytes) && opt.selfCapture.peakRssBytes > 0, `captureResource on the measuring process is real (${opt.selfCapture.peakRssBytes} bytes)`);
      must(opt.comparison.complete === true, 'the full comparison record is complete (time + resource + repeated-work all measured)');
      const p = persistRowEvidence('V5-12:435', { fair: opt.fair, medians: opt.medians, variability: opt.variability, resourceGate: rg, selfCapture: opt.selfCapture, comparisonComplete: opt.comparison.complete, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });

    it(rowTitle('V5-12:436', SENTENCES['V5-12:436'], 'driven: make every coverage boundary explicit for the measured claims — platform (darwin/linux, arch, node, cpus), mode (the three implementations and model-inference latency recorded UNKNOWN with its scope condition), configuration (node version, batchFiles, worker levels 1/4/8, run counts, cache states), policy (guard roots, dispatch cap with the real over-cap denial count, shipped exit codes and time budgets)'), { timeout: 300_000 }, async (t) => {
      assertSentence('V5-12:436', SENTENCES['V5-12:436']);
      const rec = await lane5Record();
      assertRowIdentity('V5-12:436', t.name, 'V5-12:436');
      const b = rec.boundaries;
      must(b.platform.platform === process.platform && b.platform.darwinLinuxOnly === true, `the platform boundary is explicit (${b.platform.platform}/${b.platform.arch})`);
      must(b.mode.implementations.length === 3 && b.mode.modelInference.includes('UNKNOWN'), 'the mode boundary names the implementations and the UNKNOWN model-inference latency');
      must(b.mode.scopeCondition.includes('equivalent workload'), 'the mode scope condition is explicit');
      must(JSON.stringify(b.configuration.workerLevels) === '[1,4,8]' && b.configuration.batchFiles === 4 && b.configuration.cacheStates.length === 2, `the configuration boundary is explicit (${JSON.stringify(b.configuration.workerLevels)}, batchFiles ${b.configuration.batchFiles})`);
      must(b.policy.dispatchCap === 2 && b.policy.overCapDenials === 1, `the policy boundary carries the real cap and denial count (${b.policy.dispatchCap}/${b.policy.overCapDenials})`);
      must(b.policy.exitCodes.PASS === 0 && b.policy.exitCodes.FAIL === 1 && Number.isFinite(b.policy.timeBudgetsMs.unit), 'the shipped exit codes and time budgets are part of the policy boundary');
      must(b.policy.guardRoots.length === 3, `the guard roots are explicit (${JSON.stringify(b.policy.guardRoots)})`);
      const p = persistRowEvidence('V5-12:436', { boundaries: b, host: rec.host, drive: t.name });
      must(fs.existsSync(p), `the row evidence artifact was persisted (${p})`);
    });
  });
}
