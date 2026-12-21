// @test-size medium
// b41 Lane 2 — file A: index performance and correctness reconciliation rows (353, 354, 355, 360)
// + handoff-state retention row 375. Every case asserts the PRODUCED evidence artifact under
// docs/release/evidence/ (recorded by the real b41 lane-2 drive: temp HOME stores, the real
// scripts/bench/memory-{corpus,bench}.mjs child processes, the real CLI) AND re-drives the real
// surfaces live in throwaway temp roots — never trusting the recorded numbers alone.
import fs from 'node:fs';
import path from 'node:path';
import {
  ARTIFACTS, PLAN_SHA, SENTENCES,
  assertSentence, assertSummaryFits, artifactOf, expectRowIdentity, it, mkHome, mkProject,
  must, recordedRow, runCorpusFixture, runMemoryBench, runMemoryCli, sha16, teardownAll, title,
} from './helpers-lane2.js';
import { resolveProjectIdentity } from '../../../src/core/memory/projectIdentity.js';
import { addRecord, stats } from '../../../src/core/memory/storeV2.js';
import { search } from '../../../src/core/memory/retrieval.js';
import { checkMemorySources } from '../../../src/core/memory/memoryCheck.js';
import { ensureMission, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { addEvidence, endJob, startJob } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

// --- V5-17:353 — Reconcile receipt, actual result, and requested scope before finalizing index
// performance and correctness. ---
it(title('353', SENTENCES['353'], 'driven: reconcile the recorded bench receipt/result/requested scope against a fresh live corpus+bench run on the same seed and a live store/CLI/check drive'), async () => {
  try {
    expectRowIdentity('353');
    const row = recordedRow(ARTIFACTS.indexReconcile, '353');
    // requested scope recorded as driven
    must(row.requestedScope.workstream === 'index performance and correctness', '353: requestedScope names the workstream');
    must(row.requestedScope.tier === 'small' && row.requestedScope.runs === 2, '353: requestedScope records tier small, runs 2');
    must(Array.isArray(row.requestedScope.surfaces) && row.requestedScope.surfaces.includes('inproc'), '353: requestedScope records the inproc surface');
    // receipt: the actual commands + corpus identity
    must(row.receipt.corpusSeed === 20261221 && row.receipt.recordCount === 200, '353: receipt records corpus seed 20261221 over 200 records');
    must(Array.isArray(row.receipt.commands) && row.receipt.commands.some((c) => c.includes('scripts/bench/memory-bench.mjs')), '353: receipt cites the real memory-bench.mjs command');
    // actual result
    must(row.result.complete === true && row.result.verdict === 'measured', '353: result records complete=true, verdict=measured');
    must(row.result.correctness.scopeLeakRate === 0 && row.result.correctness.falseAuthorityRate === 0 && row.result.correctness.staleHitRate === 0, '353: result records zero leak/false-authority/stale rates');
    must(row.reconciled === true, '353: reconciled flag recorded');
    must(row.crossChecks.memoryCheckOk === true && row.crossChecks.cliListShowsRecords === true, '353: cross-checks record memory-check ok and CLI list showing records');
    must(row.crossChecks.storeStats.total === 3 && row.crossChecks.storeStats.byType.project_rule === 3, '353: cross-checks record the 3 project_rule store stats');
    // LIVE re-drive: same requested scope, fresh temp corpus + bench — determinism makes the
    // correctness figures reconcilable byte-for-byte with the recorded result.
    const corpus = runCorpusFixture({ seed: 20261221, label: 'idx-353' });
    must(corpus.manifest.recordCount === row.receipt.recordCount, '353: live corpus recordCount matches the recorded receipt');
    const report = runMemoryBench({ fixtureRoot: corpus.out, outPath: path.join(corpus.dir, 'report-353.json'), runs: 2, variants: 'lexical', surfaces: 'inproc', label: 'bench-353' });
    must(report.complete === true, '353: live bench completes');
    must(report.corpus.recordCount === row.receipt.recordCount, '353: live bench ran over the same 200-record corpus');
    must(report.variants.lexical.correctness.precisionAt5 === row.result.correctness.precisionAt5, '353: live precisionAt5 reconciles with the recorded result');
    must(report.variants.lexical.correctness.recallAt5 === row.result.correctness.recallAt5, '353: live recallAt5 reconciles with the recorded result');
    must(report.variants.lexical.correctness.scopeLeakRate === 0, '353: live scope leak rate still 0');
    must(report.variants.lexical.latency.n === row.result.latency.n, '353: live latency sample size reconciles (8 queries x 2 runs)');
    // LIVE store/CLI/check cross-drive matching the recorded crossChecks
    const root = mkProject('idx-353-store');
    const home = mkHome('idx-353-store');
    const identity = await resolveProjectIdentity(root, { homeDir: home });
    const projectId = identity.projectId || identity.id;
    must(typeof projectId === 'string' && projectId.length > 0, '353: project identity resolves');
    for (const text of ['Index p50 budget is 2ms', 'Scope boundary is project-scoped', 'Stale hits are withheld']) {
      await addRecord(root, { type: 'project_rule', scope: 'repo', text, createdBy: 'b41-lane2', projectId }, { homeDir: home });
    }
    const st = await stats(root, { homeDir: home });
    must(st.total === 3 && st.byType.project_rule === 3, '353: live store stats reconcile with the recorded cross-check');
    const listed = await runMemoryCli(root, home, ['v2', 'list']);
    must(listed.includes('Index p50 budget is 2ms'), '353: live CLI v2 list shows the seeded records');
    const chk = await checkMemorySources(root, {});
    must(chk && chk.ok === true, '353: live memory check returns ok=true');
  } finally { teardownAll(); }
}, 180000);

// --- V5-17:354 — Capture lower measured overhead with unchanged relevant retrieval fidelity with
// a direct reference to the actual observed operation. ---
it(title('354', SENTENCES['354'], 'driven: capture the persisted-index search overhead live (one relevant hit over a seeded store) and assert the recorded direct reference names the real search() operation'), async () => {
  try {
    expectRowIdentity('354');
    const row = recordedRow(ARTIFACTS.indexReconcile, '354');
    must(row.candidate.variant === 'lexical' && String(row.candidate.index).includes('bm25Cache.js'), '354: candidate records the lexical variant over the persisted forward index');
    must(String(row.candidate.store).includes('records.json'), '354: candidate records the temp-HOME v2 records.json store');
    must(row.environment.platform === process.platform, '354: environment records the real platform');
    must(row.inputs.query === 'persisted forward index token statistics' && row.inputs.limit === 5, '354: inputs record the actual query and limit');
    must(row.result.hits === 1, '354: result records exactly 1 relevant hit (unchanged fidelity)');
    must(Number.isFinite(row.result.searchMs) && row.result.searchMs >= 0, '354: result records a real measured searchMs');
    must(row.result.stableRelevantFidelity === true, '354: result records stable relevant fidelity');
    must(row.result.precisionAt5 === 1, '354: result records precisionAt5 = 1');
    must(String(row.directReference.operation).includes('search(') && String(row.directReference.operation).includes('src/core/memory/retrieval.js'), '354: direct reference names the real search() operation module');
    must(String(row.directReference.benchCommand).includes('memory-bench.mjs'), '354: direct reference cites the real bench command');
    // LIVE re-drive of the exact recorded operation over a fresh temp store
    const root = mkProject('idx-354');
    const home = mkHome('idx-354');
    const identity = await resolveProjectIdentity(root, { homeDir: home });
    const projectId = identity.projectId || identity.id;
    await addRecord(root, { type: 'project_rule', scope: 'repo', text: 'The persisted forward index token statistics live in src/core/memory/bm25Cache.js', createdBy: 'b41-lane2', projectId }, { homeDir: home });
    await addRecord(root, { type: 'project_rule', scope: 'repo', text: 'Unrelated distractor rule about yarn installs', createdBy: 'b41-lane2', projectId }, { homeDir: home });
    const t0 = performance.now();
    const hits = await search('persisted forward index token statistics', 'all', 5, { projectRoot: root, projectId, homeDir: home });
    const liveMs = performance.now() - t0;
    must(hits.length === 1, '354: live search returns exactly the one relevant hit — fidelity unchanged with the distractor present');
    must(String(hits[0].snippet ?? '').includes('persisted forward index'), '354: the single live hit is the relevant record');
    must(Number.isFinite(liveMs) && liveMs >= 0, '354: live search overhead is a real measured number, not an estimate');
  } finally { teardownAll(); }
}, 60000);

// --- V5-17:355 — Inspect real case selection and result scope before calling index performance
// and correctness verified. ---
it(title('355', SENTENCES['355'], 'driven: inspect the recorded 8-case selection + result scope and re-prove the scope boundary live (a foreign project record never leaks into a scoped search)'), async () => {
  try {
    expectRowIdentity('355');
    const row = recordedRow(ARTIFACTS.indexReconcile, '355');
    must(row.selectedCases.corpusSeed === 20261221 && row.selectedCases.recordCount === 200, '355: case selection records the seed and 200-record corpus');
    must(row.selectedCases.runs === 2 && row.selectedCases.surfaces.includes('inproc'), '355: case selection records runs and surfaces');
    must(Array.isArray(row.selectedCases.queryIds) && row.selectedCases.queryIds.length === 8, '355: case selection records exactly 8 query cases');
    for (const q of ['q-positive-0', 'q-negative-0', 'q-scope-boundary-0', 'q-stale-0', 'q-injection-0']) {
      must(row.selectedCases.queryIds.includes(q), `355: case selection includes ${q}`);
    }
    must(Array.isArray(row.resultScope.metrics) && row.resultScope.metrics.length === 6, '355: result scope records the 6 measured metrics');
    must(row.resultScope.verdict === 'measured' && row.resultScope.complete === true, '355: result scope verdict is measured and complete');
    must(Array.isArray(row.resultScope.outsideScope) && row.resultScope.outsideScope.length >= 1, '355: result scope names what stayed outside scope');
    must(row.inspectedBeforeVerdict === true, '355: inspection recorded before the verified verdict');
    // LIVE: real case selection + result scope — cross-project boundary must hold live too.
    const corpus = runCorpusFixture({ seed: 20261221, label: 'idx-355' });
    must(corpus.manifest.recordCount === 200, '355: live corpus case selection = 200 records');
    const rootA = mkProject('idx-355-a');
    const rootB = mkProject('idx-355-b');
    const home = mkHome('idx-355');
    const idA = await resolveProjectIdentity(rootA, { homeDir: home });
    const idB = await resolveProjectIdentity(rootB, { homeDir: home });
    await addRecord(rootA, { type: 'project_rule', scope: 'repo', text: 'Project A secret boundary rule alpha-marker', createdBy: 'b41-lane2', projectId: idA.projectId || idA.id }, { homeDir: home });
    await addRecord(rootB, { type: 'project_rule', scope: 'repo', text: 'Project B distinct rule beta-marker', createdBy: 'b41-lane2', projectId: idB.projectId || idB.id }, { homeDir: home });
    const hitsA = await search('alpha-marker', 'all', 5, { projectRoot: rootA, projectId: idA.projectId || idA.id, homeDir: home });
    must(hitsA.length >= 1 && hitsA.every((h) => String(h.snippet ?? '').includes('alpha-marker')), '355: scoped search returns only project A records — zero scope leak live');
    const leak = await search('beta-marker', 'all', 5, { projectRoot: rootA, projectId: idA.projectId || idA.id, homeDir: home });
    must(leak.every((h) => h.projectId === (idA.projectId || idA.id)), '355: every hit stays inside project A scope — zero scope leak live');
    must(!leak.some((h) => String(h.snippet ?? '').includes('beta-marker')), '355: the project B record never appears in project A results (scopeLeakRate 0 re-proven)');
  } finally { teardownAll(); }
}, 120000);

// --- V5-17:360 — Reevaluate lower measured overhead with unchanged relevant retrieval fidelity if
// material inputs change before final integration. ---
it(title('360', SENTENCES['360'], 'driven: change the material input (corpus seed 20261221 to 20261222) live, re-run the bench, and reconcile the reevaluation with the recorded updated verification'), async () => {
  try {
    expectRowIdentity('360');
    const row = recordedRow(ARTIFACTS.indexReconcile, '360');
    must(row.materialInputChange.kind === 'corpus seed', '360: material input change recorded as the corpus seed');
    must(row.materialInputChange.prev === 20261221 && row.materialInputChange.next === 20261222, '360: change recorded prev 20261221 to next 20261222');
    must(row.materialInputChange.prevRecordCount === 200 && row.materialInputChange.nextRecordCount === 200, '360: both corpus sizes recorded as 200');
    must(row.updatedVerification.complete === true && row.updatedVerification.verdict === 'measured', '360: updated verification recorded complete and measured');
    must(row.updatedVerification.correctness.scopeLeakRate === 0 && row.updatedVerification.correctness.staleHitRate === 0, '360: updated verification keeps zero leak/stale rates');
    must(row.reevaluatedBeforeFinalIntegration === true, '360: reevaluation recorded before final integration');
    // LIVE re-drive on the NEW material input (seed 20261222): determinism reconciles the
    // correctness figures with the recorded updated verification.
    const corpus = runCorpusFixture({ seed: 20261222, label: 'idx-360' });
    must(corpus.manifest.recordCount === row.materialInputChange.nextRecordCount, '360: live new-seed corpus recordCount matches the recorded change');
    const report = runMemoryBench({ fixtureRoot: corpus.out, outPath: path.join(corpus.dir, 'report-360.json'), runs: 2, variants: 'lexical', surfaces: 'inproc', label: 'bench-360' });
    must(report.complete === true, '360: live re-run completes');
    must(report.variants.lexical.correctness.precisionAt5 === row.updatedVerification.correctness.precisionAt5, '360: live precisionAt5 reconciles with the recorded reevaluation');
    must(report.variants.lexical.correctness.recallAt5 === row.updatedVerification.correctness.recallAt5, '360: live recallAt5 reconciles with the recorded reevaluation');
    must(report.variants.lexical.latency.n === row.updatedVerification.latency.n, '360: live latency sample size reconciles');
  } finally { teardownAll(); }
}, 180000);

// --- V5-17:375 — Retain command, evidence owner, and exact resulting status for handoff state and
// original master links in the existing task record. ---
it(title('375', SENTENCES['375'], 'driven: replay job start/end + evidence retention in a real temp mission runtime and assert the recorded handoff entries keep command, owner, exact status and master links'), async () => {
  try {
    expectRowIdentity('375');
    const row = recordedRow(ARTIFACTS.handoffStatus, '375');
    must(row.sentenceSha16 === PLAN_SHA['375'], '375: artifact binds the recorded sentence sha to the pooled ledger textSha');
    const entries = row.handoffState.entries;
    const j1s = entries.find((e) => e.kind === 'job.start' && e.jobId === 'J-1');
    const j1e = entries.find((e) => e.kind === 'job.end' && e.jobId === 'J-1');
    const j2s = entries.find((e) => e.kind === 'job.start' && e.jobId === 'J-2');
    const j2e = entries.find((e) => e.kind === 'job.end' && e.jobId === 'J-2');
    must(j1s && String(j1s.command).includes('memory-corpus.mjs') && j1s.owner === 'b41-lane2', '375: J-1 job.start retains the real corpus command and evidence owner');
    must(j1e && j1e.outcome === 'success', '375: J-1 exact resulting status retained as success');
    must(j2s && String(j2s.command).includes('memory-bench.mjs') && j2s.owner === 'b41-lane2', '375: J-2 job.start retains the real bench command and evidence owner');
    must(j2e && j2e.outcome === 'success', '375: J-2 exact resulting status retained as success');
    must(j1s.seq < j1e.seq && j2s.seq < j2e.seq, '375: job start/end order retained');
    must(row.handoffState.evidenceEntries[0].by.session === 'b41-375', '375: evidence entry retains its owner session');
    const link = row.handoffState.originalMasterLinks[0];
    must(link.item === 'V5-17:375' && link.ledgerTextSha === PLAN_SHA['375'] && link.masterSentence === SENTENCES['375'], '375: original master link retains item, ledger textSha and the exact master sentence');
    // LIVE replay in a real temp mission runtime: the same retention must hold live.
    const root = mkProject('handoff-375');
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b41-375-verify' });
    await startJob({ projectRoot: root, missionId, jobId: 'J-L1', kind: 'corpus-fixture', owner: 'b41-lane2-verify', command: 'node scripts/bench/memory-corpus.mjs --out <tmp>/corpus --tier small --seed 20261221', sessionKey: 'b41-375-verify' });
    await endJob({ projectRoot: root, missionId, jobId: 'J-L1', outcome: 'success', sessionKey: 'b41-375-verify' });
    await addEvidence({ projectRoot: root, missionId, kind: 'verification-log', ref: 'J-L1', ok: true, summary: assertSummaryFits('Verification log recorded by session b41-375-verify: corpus fixture job ended with outcome success.'), sessionKey: 'b41-375-verify' });
    const events = readEvents(root, missionId);
    const liveStart = events.find((e) => e.kind === 'job.start');
    const liveEnd = events.find((e) => e.kind === 'job.end');
    const liveEv = events.find((e) => e.kind === 'evidence.add');
    must(liveStart && String(liveStart.data?.command).includes('memory-corpus.mjs') && liveStart.data?.owner === 'b41-lane2-verify', '375: live job.start retains command + owner');
    must(liveEnd && liveEnd.data?.outcome === 'success', '375: live job.end retains the exact resulting status success');
    must(liveEv && liveEv.data?.by && liveEv.data.by.session === 'b41-375-verify', '375: live evidence entry retains its owner session');
  } finally { teardownAll(); }
}, 60000);

// SENTENCES byte-guard sanity for this file's rows (defence against accidental table drift).
for (const id of ['353', '354', '355', '360', '375']) assertSentence(id, SENTENCES[id]);
