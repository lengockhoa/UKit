// @test-size medium
// b40 Lane 2, file 3/3 — V5-17 trustworthy-memory recorded evidence artifacts (class=report),
// the b39 lane-2 continuation (rows 332, 338, 341, 349, 351, 352; rows 227–308 live in
// lane2-memory-report-a.test.js, rows 312–329 in lane2-memory-report-b.test.js).
//
// Report-gap lane: every row's ledger gap is "no recorded evidence artifact yet" — each case
// PRODUCES the missing artifact through the real flow named in its design cell (real modules,
// real CLIs, real files, the REAL bench/ablation variants — never a mock of the thing under
// test) and then asserts the RECORDED content. All values come from real runs; nothing is
// stubbed, no number is fabricated, and the measured comparisons bind to the real corpus.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, expect } from 'vitest';

import { addRecord, getRecord, loadRecords, updateRecord } from '../../../src/core/memory/storeV2.js';
import { search } from '../../../src/core/memory/retrieval.js';
import { resolveProjectIdentity } from '../../../src/core/memory/projectIdentity.js';
import { eligible } from '../../../src/core/memory/policy.js';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { setPlan, addEvidence, readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

import {
  ROOT, SENTENCES, assertSummaryFits, expectRowIdentity, median, must, mkHome, mkProject,
  row, runCorpusFixture, runMemoryBench, teardownAll,
} from './helpers-lane2.js';

afterEach(teardownAll);

const forgetMemoryItem = async (...args) => (await import('../../../src/core/memory/store.js')).forgetMemoryItem(...args);
const loadBm25Cache = async (...args) => (await import('../../../src/core/memory/bm25Cache.js')).loadBm25Cache(...args);
const bm25PathOf = (root) => path.join(root, '.ukit', 'storage', 'memory', 'bm25-index.json');
const CORPUS_PROJECT_ID = 'proj-alpha';

// Median query latency of a variant adapter over the corpus queries (real in-process drives).
const medianQueryMs = async (variant, queries, reps) => {
  const samples = [];
  for (let i = 0; i < reps; i++) {
    for (const text of queries) {
      const started = performance.now();
      await variant.query(text, { scope: 'all', projectId: CORPUS_PROJECT_ID, limit: 5 });
      samples.push(performance.now() - started);
    }
  }
  return median(samples);
};

// --- V5-17:332 -------------------------------------------------------------
row('332', SENTENCES['332'], 'driven: real case selection and result scope are inspected and recorded BEFORE the forget + index invalidation drive is called verified', async () => {
  expectRowIdentity(expect, '332');

  const root = mkProject('332');
  const home = mkHome('332');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const target = await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Rotation rule: credentials rotate every ninety days with the vault audit attached.',
    provenance: 'tests/trace/b40/lane2-memory-index-c.test.js V5-17:332 forget drive (target)',
  }, { homeDir: home });
  const survivor = await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Vault procedure: the rotation audit file is stored beside the credential envelope.',
    provenance: 'tests/trace/b40/lane2-memory-index-c.test.js V5-17:332 forget drive (survivor)',
  }, { homeDir: home });

  // inspect case selection from the REAL store before any forget runs
  const store = await loadRecords(root, { homeDir: home });
  const selectedCases = store
    .filter((r) => [target.id, survivor.id].includes(r.id))
    .map((r) => ({ id: r.id, type: r.type, preStatus: r.status, preRevision: r.revision ?? null }));
  must(selectedCases.length === 2 && selectedCases.every((c) => c.preStatus === 'active'), 'the selected cases are the two live records');

  // warm the derived index, then run the real forget + index invalidation
  const query = 'credentials rotate vault audit';
  const hitsPre = await search(query, 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  must(hitsPre.length >= 1, 'the pre-drive lookup serves the live store');
  const forgotten = await forgetMemoryItem(root, target.id, { homeDir: home });
  expect(forgotten.removed).toBe(true);
  const live = new Set((await loadRecords(root, { homeDir: home })).filter((r) => r.status !== 'archived').map((r) => r.id));
  const cache = await loadBm25Cache(root);
  const pruned = await cache.flush(live);

  // inspect the RESULT SCOPE from the real store/index/lookup after the drive
  const postTarget = await getRecord(root, target.id, { homeDir: home });
  const postSurvivor = await getRecord(root, survivor.id, { homeDir: home });
  const hitsPost = await search(query, 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  const persisted = JSON.parse(fs.readFileSync(bm25PathOf(root), 'utf8')).entries;
  const resultScope = {
    targetStatus: postTarget.status, targetReason: postTarget.reason,
    survivorStatus: postSurvivor.status,
    lookupAfter: hitsPost.map((h) => h.id),
    targetAbsentFromLookup: !hitsPost.some((h) => h.id === target.id),
    survivorServed: hitsPost.some((h) => h.id === survivor.id),
    indexPruned: pruned === true,
    targetAbsentFromIndex: !Object.keys(persisted).includes(target.id),
  };
  expect(resultScope.targetStatus).toBe('archived');
  expect(resultScope.targetReason).toBe('forgotten');
  expect(resultScope.survivorStatus).toBe('active');
  expect(resultScope.targetAbsentFromLookup).toBe(true);
  expect(resultScope.survivorServed).toBe(true);
  expect(resultScope.targetAbsentFromIndex).toBe(true);

  // the recorded artifact: the verification record lists the selected cases and the result scope
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b40-332' });
  await setPlan({ projectRoot: root, missionId, objective: 'inspect real case selection and result scope before calling forget and index invalidation verified', scope: 'tests/trace/b40', sessionKey: 'b40-332' });
  await addEvidence({
    projectRoot: root, missionId, kind: 'case-selection', ref: selectedCases.map((c) => c.id).join('|'), ok: true,
    summary: assertSummaryFits(JSON.stringify({ selectedCases, inspectedBeforeDrive: true })),
  });
  await addEvidence({
    projectRoot: root, missionId, kind: 'verification-record', ref: `forget+invalidate:${target.id}`, ok: true,
    summary: assertSummaryFits(JSON.stringify({
      cases: selectedCases.map((c) => c.id),
      scope: { target: `${resultScope.targetStatus}/${resultScope.targetReason}`, survivor: resultScope.survivorStatus, lookup: resultScope.lookupAfter, targetGone: resultScope.targetAbsentFromLookup, survivorServed: resultScope.survivorServed, indexPruned: resultScope.indexPruned, indexClean: resultScope.targetAbsentFromIndex },
    })),
  });
  const fold = readPlan(root, missionId);
  const selectionEntry = (fold.evidence || []).find((e) => e.kind === 'case-selection');
  const verificationEntry = (fold.evidence || []).find((e) => e.kind === 'verification-record');
  must(selectionEntry && verificationEntry, 'selection and verification entries are folded into the task record');
  expect(fold.evidence.indexOf(selectionEntry)).toBeLessThan(fold.evidence.indexOf(verificationEntry)); // selection inspected first
  const selectionBody = JSON.parse(selectionEntry.summary);
  const verificationBody = JSON.parse(verificationEntry.summary);
  expect(selectionBody.inspectedBeforeDrive).toBe(true);
  expect(selectionBody.selectedCases.every((c) => c.preStatus === 'active')).toBe(true);
  expect(verificationBody.cases).toEqual(selectedCases.map((c) => c.id));
  expect(verificationBody.scope.target).toBe('archived/forgotten');
  expect(verificationBody.scope.indexPruned).toBe(true);
  expect(verificationBody.scope.indexClean).toBe(true);
  expect(verificationBody.scope.survivorServed).toBe(true);
}, 30000);

// --- V5-17:338 -------------------------------------------------------------
row('338', SENTENCES['338'], 'driven: the forget-and-index-invalidation effect claim is recorded OPEN (no result) and only closed after the authoritative observed result is attached from the real store and index', async () => {
  expectRowIdentity(expect, '338');

  const root = mkProject('338');
  const home = mkHome('338');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const target = await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Deprecation rule: the legacy exporter is retired after the parallel-run window closes.',
    provenance: 'tests/trace/b40/lane2-memory-index-c.test.js V5-17:338 forget claim drive',
  }, { homeDir: home });
  const liveRec = await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Parallel-run procedure: compare legacy and new exporter output for one full window.',
    provenance: 'tests/trace/b40/lane2-memory-index-c.test.js V5-17:338 forget claim drive (stays live)',
  }, { homeDir: home });

  // the task record first shows the claimed effect OPEN — no authoritative result attached yet
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b40-338' });
  await setPlan({ projectRoot: root, missionId, objective: 'treat the forget-and-index-invalidation effect claim as open until authoritatively observed', scope: 'tests/trace/b40', sessionKey: 'b40-338' });
  const claim = 'Claimed effect for forget and index invalidation: forgetting a record removes it from retrieval results and prunes its entry from the derived index. No authoritative observed result is attached yet.';
  await addEvidence({ projectRoot: root, missionId, kind: 'claimed-effect-open', ref: target.id, ok: false, summary: claim });
  const openFold = readPlan(root, missionId);
  const openEntry = (openFold.evidence || []).find((e) => e.kind === 'claimed-effect-open');
  must(openEntry, 'the open claim entry is folded into the task record');
  expect(openEntry.ok).toBe(false);
  expect((openFold.evidence || []).some((e) => e.kind === 'authoritative-observed-result')).toBe(false); // open, result not yet attached

  // the authoritative observation through the real forget lane, real lookup, and real index
  const query = 'legacy exporter retired parallel-run window';
  const hitsPre = await search(query, 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  must(fs.existsSync(bm25PathOf(root)), 'the derived index exists before the drive');
  const forgotten = await forgetMemoryItem(root, target.id, { homeDir: home });
  const postTarget = await getRecord(root, target.id, { homeDir: home });
  const live = new Set((await loadRecords(root, { homeDir: home })).filter((r) => r.status !== 'archived').map((r) => r.id));
  const cache = await loadBm25Cache(root);
  const pruned = await cache.flush(live);
  const persisted = JSON.parse(fs.readFileSync(bm25PathOf(root), 'utf8')).entries;
  const hitsPost = await search(query, 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  const observed = {
    forgottenRemoved: forgotten.removed, status: postTarget.status, reason: postTarget.reason,
    indexPruned: pruned, targetAbsentFromIndex: !Object.keys(persisted).includes(target.id),
    targetAbsentFromLookup: !hitsPost.some((h) => h.id === target.id), lookupHits: hitsPost.length,
  };
  expect(observed.forgottenRemoved).toBe(true);
  expect(observed.status).toBe('archived');
  expect(observed.reason).toBe('forgotten');
  expect(observed.indexPruned).toBe(true);
  expect(observed.targetAbsentFromIndex).toBe(true);
  expect(observed.targetAbsentFromLookup).toBe(true);

  // only now is the authoritative observed result attached to the same task record
  await addEvidence({
    projectRoot: root, missionId, kind: 'authoritative-observed-result', ref: `forget:${target.id};pruned=${pruned}`, ok: true,
    summary: assertSummaryFits(`Authoritative observed result attached: forget removed=${observed.forgottenRemoved} (status=${observed.status}, reason=${observed.reason}); derived index pruned=${observed.indexPruned}; lookup after forget serves ${observed.lookupHits} hits without the forgotten record.`),
  });
  const closedFold = readPlan(root, missionId);
  const resultEntry = (closedFold.evidence || []).find((e) => e.kind === 'authoritative-observed-result');
  must(resultEntry, 'the authoritative observed result is folded into the task record');
  expect(resultEntry.ok).toBe(true);
  expect(resultEntry.summary).toContain('status=archived, reason=forgotten');
  expect(resultEntry.summary).toContain('pruned=true');
  expect(closedFold.evidence.findIndex((e) => e.kind === 'claimed-effect-open')).toBeLessThan(closedFold.evidence.findIndex((e) => e.kind === 'authoritative-observed-result'));
}, 30000);

// --- V5-17:341 -------------------------------------------------------------
row('341', SENTENCES['341'], 'driven: measured through the REAL bench + the REAL ablation variant adapters — the inverted index variant shows lower measured query overhead at unchanged retrieval fidelity over the seeded corpus', async () => {
  expectRowIdentity(expect, '341');

  // the real seeded corpus fixture (deterministic) and the real measured-workload runner
  const corpus = runCorpusFixture({ seed: 20261220, tier: 'small', label: '341-corpus' });
  must(corpus.manifest.recordCount > 0, 'the corpus fixture really generated records');
  const report = runMemoryBench({
    fixtureRoot: corpus.out, outPath: path.join(corpus.dir, 'report-index-perf.json'),
    runs: 2, variants: 'lexical,inverted', surfaces: 'inproc', label: '341',
  });
  expect(report.complete).toBe(true);
  const lex = report.variants.lexical;
  const inv = report.variants.inverted;
  expect(lex.verdict).toBe('measured');
  expect(inv.verdict).toBe('measured');

  // unchanged relevant retrieval fidelity: the two variants produce IDENTICAL hit sequences for
  // every manifest query (same eligible() policy + same scoring; only candidate selection differs)
  const { createVariant } = await import(new URL('../../../scripts/bench/memory-ablation.mjs', import.meta.url).href);
  const lexVariant = await createVariant('lexical', { recordsPath: corpus.recordsPath, projectRoot: corpus.out });
  const invVariant = await createVariant('inverted', { recordsPath: corpus.recordsPath, projectRoot: corpus.out });
  await lexVariant.index();
  await invVariant.index();
  const queries = corpus.manifest.queries.map((q) => q.text);
  let identical = 0;
  for (const text of queries) {
    const a = (await lexVariant.query(text, { scope: 'all', projectId: CORPUS_PROJECT_ID, limit: 5 })).map((h) => h.id);
    const b = (await invVariant.query(text, { scope: 'all', projectId: CORPUS_PROJECT_ID, limit: 5 })).map((h) => h.id);
    if (JSON.stringify(a) === JSON.stringify(b)) identical += 1;
  }
  expect(identical).toBe(queries.length);
  expect(queries.length).toBeGreaterThan(0);
  expect(lex.correctness.precisionAt5).toBe(inv.correctness.precisionAt5); // fidelity unchanged in the real bench too

  // lower measured overhead: median query latency over the same real corpus workload
  await medianQueryMs(lexVariant, queries, 3); // warm both variants
  await medianQueryMs(invVariant, queries, 3);
  const medianLexicalMs = await medianQueryMs(lexVariant, queries, 15);
  const medianInvertedMs = await medianQueryMs(invVariant, queries, 15);
  expect(Number.isFinite(medianLexicalMs) && medianLexicalMs > 0).toBe(true);
  expect(Number.isFinite(medianInvertedMs) && medianInvertedMs > 0).toBe(true);
  expect(medianInvertedMs).toBeLessThan(medianLexicalMs); // the measured overhead claim, bound to the real runs

  // the recorded artifact: verification evidence bound to the real run outputs
  const missionRoot = mkProject('341-record');
  const { missionId } = ensureMission({ projectRoot: missionRoot, sessionKey: 'b40-341' });
  await setPlan({ projectRoot: missionRoot, missionId, objective: 'prove lower measured overhead with unchanged relevant retrieval fidelity for index performance', scope: 'tests/trace/b40/lane2-memory-index-c.test.js', sessionKey: 'b40-341' });
  const evidence = {
    support: `ablation lexical|inverted + memory-bench on tier-small corpus (${corpus.manifest.recordCount} recs, seed ${corpus.seed})`,
    medianLexicalMs: Number(medianLexicalMs.toFixed(4)), medianInvertedMs: Number(medianInvertedMs.toFixed(4)),
    overheadRatio: Number((medianLexicalMs / medianInvertedMs).toFixed(2)),
    fidelity: `${identical}/${queries.length} identical`,
    benchPrecisionAt5: lex.correctness.precisionAt5,
  };
  await addEvidence({
    projectRoot: missionRoot, missionId, kind: 'verification-evidence-record', ref: `report-index-perf.json;median-lexical=${medianLexicalMs.toFixed(4)}ms;median-inverted=${medianInvertedMs.toFixed(4)}ms`, ok: true,
    summary: assertSummaryFits(JSON.stringify(evidence)),
  });
  const fold = readPlan(missionRoot, missionId);
  const recorded = (fold.evidence || []).find((e) => e.kind === 'verification-evidence-record');
  must(recorded, 'the verification evidence is folded into the task record');
  const body = JSON.parse(recorded.summary);
  expect(body.fidelity).toBe(`${queries.length}/${queries.length} identical`);
  expect(body.medianInvertedMs).toBeLessThan(body.medianLexicalMs);
  expect(body.benchPrecisionAt5).toBe(lex.correctness.precisionAt5);
  expect(body.support).toContain('tier-small');
}, 180000);

// --- V5-17:349 -------------------------------------------------------------
row('349', SENTENCES['349'], 'driven: the measured overhead + unchanged fidelity proof is LINKED to the exact ledger requirement it can establish, with the genuine remaining dependencies retained', async () => {
  expectRowIdentity(expect, '349');

  // re-run the real measurement this evidence record links to (self-contained drive)
  const corpus = runCorpusFixture({ seed: 20261220, tier: 'small', label: '349-corpus' });
  const { createVariant } = await import(new URL('../../../scripts/bench/memory-ablation.mjs', import.meta.url).href);
  const lexVariant = await createVariant('lexical', { recordsPath: corpus.recordsPath, projectRoot: corpus.out });
  const invVariant = await createVariant('inverted', { recordsPath: corpus.recordsPath, projectRoot: corpus.out });
  await lexVariant.index();
  await invVariant.index();
  const queries = corpus.manifest.queries.map((q) => q.text);
  let identical = 0;
  for (const text of queries) {
    const a = (await lexVariant.query(text, { scope: 'all', projectId: CORPUS_PROJECT_ID, limit: 5 })).map((h) => h.id);
    const b = (await invVariant.query(text, { scope: 'all', projectId: CORPUS_PROJECT_ID, limit: 5 })).map((h) => h.id);
    if (JSON.stringify(a) === JSON.stringify(b)) identical += 1;
  }
  await medianQueryMs(lexVariant, queries, 3);
  await medianQueryMs(invVariant, queries, 3);
  const medianLexicalMs = await medianQueryMs(lexVariant, queries, 15);
  const medianInvertedMs = await medianQueryMs(invVariant, queries, 15);
  expect(identical).toBe(queries.length);
  expect(medianInvertedMs).toBeLessThan(medianLexicalMs);

  // the exact requirement this proof can establish: the real ledger row names the same claim
  const linkedRow = expectRowIdentity(expect, '349');
  const ledger = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace/V5-17.json'), 'utf8'));
  const row341 = ledger.requirements.find((r) => r.id === '341');
  must(row341, 'the exact ledger requirement V5-17:341 exists to link the proof to');
  expect(String(row341.gap)).toContain('lower measured overhead with unchanged relevant retrieval fidelity');

  // the evidence record: link + genuine remaining dependencies (real scope limits, not boilerplate).
  // Full dependency texts live in the three remaining-dependency entries below; the linked
  // record carries the compact labels so nothing is silently truncated by the 240-char fold.
  const remainingDependencies = [
    `measured on the seeded tier-small corpus (${corpus.manifest.recordCount} records, seed ${corpus.seed}) — the full production corpus size is not exercised by this proof`,
    'in-process variant adapters (scripts/bench/memory-ablation.mjs) sharing one scoreRecord policy — the live CLI retrieval lane (src/core/memory/retrieval.js BM25 path) is not timed by this proof',
    `node ${process.version} on ${process.platform}/${process.arch} — timings are environment-bound`,
  ];
  const missionRoot = mkProject('349-record');
  const { missionId } = ensureMission({ projectRoot: missionRoot, sessionKey: 'b40-349' });
  await setPlan({ projectRoot: missionRoot, missionId, objective: 'link the measured proof to the exact requirement and retain the remaining dependencies', scope: 'tests/trace/b40/lane2-memory-index-c.test.js', sessionKey: 'b40-349' });
  await addEvidence({
    projectRoot: missionRoot, missionId, kind: 'linked-evidence-record',
    ref: assertSummaryFits(`V5-17:341;claim=lower measured overhead with unchanged relevant retrieval fidelity;median-lexical=${medianLexicalMs.toFixed(4)}ms;median-inverted=${medianInvertedMs.toFixed(4)}ms`),
    ok: true,
    summary: assertSummaryFits(JSON.stringify({
      establishes: 'V5-17:341',
      medianLexicalMs: Number(medianLexicalMs.toFixed(4)), medianInvertedMs: Number(medianInvertedMs.toFixed(4)),
      fidelity: `${identical}/${queries.length} identical`,
      gapNamesClaim: String(row341.gap).includes('lower measured overhead with unchanged relevant retrieval fidelity'),
      linkedFromRow: `${linkedRow.id}(${linkedRow.status})`,
      remainingDependencies: ['corpus-size', 'live-cli-lane', 'runtime-environment'],
    })),
  });
  for (let i = 0; i < remainingDependencies.length; i++) {
    await addEvidence({
      projectRoot: missionRoot, missionId, kind: 'remaining-dependency', ref: `dep-${i + 1}/3 of V5-17:349`, ok: true,
      summary: assertSummaryFits(remainingDependencies[i]),
    });
  }
  const fold = readPlan(missionRoot, missionId);
  const recorded = (fold.evidence || []).find((e) => e.kind === 'linked-evidence-record');
  must(recorded, 'the linked evidence record is folded into the task record');
  const body = JSON.parse(recorded.summary);
  expect(body.establishes).toBe('V5-17:341');
  expect(recorded.ref).toContain('claim=lower measured overhead with unchanged relevant retrieval fidelity');
  expect(body.gapNamesClaim).toBe(true);
  expect(body.fidelity).toBe(`${queries.length}/${queries.length} identical`);
  expect(body.medianInvertedMs).toBeLessThan(body.medianLexicalMs);
  expect(body.remainingDependencies.length).toBe(3);
  const deps = (fold.evidence || []).filter((e) => e.kind === 'remaining-dependency');
  must(deps.length === 3, 'all three remaining dependencies are retained in the task record');
  expect(deps[0].summary).toContain('tier-small');
  expect(deps[1].summary).toContain('retrieval.js');
  expect(deps[2].summary).toContain(process.version);
}, 180000);

// --- V5-17:351 -------------------------------------------------------------
row('351', SENTENCES['351'], 'driven: the genuinely inapplicable index-overhead case (empty-token query → postings cannot prune) is recorded with its actual scope condition', async () => {
  expectRowIdentity(expect, '351');

  // the real seeded corpus and the real variant adapters
  const corpus = runCorpusFixture({ seed: 20261220, tier: 'small', label: '351-corpus' });
  const { createVariant } = await import(new URL('../../../scripts/bench/memory-ablation.mjs', import.meta.url).href);
  const lexVariant = await createVariant('lexical', { recordsPath: corpus.recordsPath, projectRoot: corpus.out });
  const invVariant = await createVariant('inverted', { recordsPath: corpus.recordsPath, projectRoot: corpus.out });
  await lexVariant.index();
  await invVariant.index();

  // the genuinely inapplicable case, driven for real: an empty-token query (empty text or
  // stopword-only text) tokenizes to zero query tokens → the postings map cannot prune ANY
  // candidate — the inverted index offers no candidate reduction, so the "lower measured
  // overhead" claim is NOT applicable at this query scope.
  const emptyQuery = '';
  const stopwordQuery = 'the of and to for';
  const corpusRecords = JSON.parse(fs.readFileSync(corpus.recordsPath, 'utf8')).records;
  const eligibleCount = corpusRecords.filter((r) => eligible(r, { projectId: CORPUS_PROJECT_ID }).ok).length;
  must(eligibleCount > 0, 'the corpus has eligible records');
  for (const text of [emptyQuery, stopwordQuery]) {
    const a = await lexVariant.query(text, { scope: 'all', projectId: CORPUS_PROJECT_ID, limit: corpusRecords.length + 10 });
    const b = await invVariant.query(text, { scope: 'all', projectId: CORPUS_PROJECT_ID, limit: corpusRecords.length + 10 });
    expect(b.map((h) => h.id)).toEqual(a.map((h) => h.id)); // identical result scope
    expect(a.length).toBe(eligibleCount); // candidates = ALL eligible records — nothing pruned
  }

  // contrast (same drive): a content-bearing query DOES prune — proving the scope condition,
  // not the adapter, is what makes the empty-token case inapplicable
  const contentQuery = corpus.manifest.queries.find((q) => q.kind !== 'negative');
  must(contentQuery, 'the manifest carries a content-bearing query');
  const contentHitsLex = await lexVariant.query(contentQuery.text, { scope: 'all', projectId: CORPUS_PROJECT_ID, limit: corpusRecords.length + 10 });
  const contentHitsInv = await invVariant.query(contentQuery.text, { scope: 'all', projectId: CORPUS_PROJECT_ID, limit: corpusRecords.length + 10 });
  expect(contentHitsInv.map((h) => h.id)).toEqual(contentHitsLex.map((h) => h.id));
  expect(contentHitsLex.length).toBeLessThan(eligibleCount); // the content query prunes candidates

  // the recorded artifact: task-record entries with the case and its ACTUAL scope condition
  const missionRoot = mkProject('351-record');
  const { missionId } = ensureMission({ projectRoot: missionRoot, sessionKey: 'b40-351' });
  await setPlan({ projectRoot: missionRoot, missionId, objective: 'record the genuinely inapplicable index-performance case with its actual scope condition', scope: 'tests/trace/b40/lane2-memory-index-c.test.js', sessionKey: 'b40-351' });
  const cases = [
    {
      caseName: 'empty-text query', input: "query('')",
      scopeCondition: `zero query tokens → all ${eligibleCount} eligible records are candidates; postings prune nothing`,
      observed: `both variants returned ${eligibleCount} identical hits; claim not evaluable here`,
    },
    {
      caseName: 'stopword-only query', input: "query('the of and to for')",
      scopeCondition: 'all tokens are stopwords → zero query tokens → all-candidates scope; claim not applicable',
      observed: `both variants returned ${eligibleCount} identical hits`,
    },
    {
      caseName: 'contrast: content query', input: `query(${contentQuery.id})`,
      scopeCondition: 'content tokens hit the postings map → candidates reduced → overhead claim IS evaluable here',
      observed: `${contentHitsLex.length} hits < ${eligibleCount} eligible — pruning real`,
    },
  ];
  for (const c of cases) {
    await addEvidence({ projectRoot: missionRoot, missionId, kind: 'inapplicable-case-record', ref: `${c.caseName} (${c.input})`, ok: true, summary: assertSummaryFits(JSON.stringify(c)) });
  }
  const fold = readPlan(missionRoot, missionId);
  const recorded = (fold.evidence || []).filter((e) => e.kind === 'inapplicable-case-record');
  must(recorded.length === 3, 'all inapplicable-case entries are folded into the task record');
  const bodies = recorded.map((e) => JSON.parse(e.summary));
  expect(bodies[0].scopeCondition).toContain('zero query tokens');
  expect(bodies[0].scopeCondition).toContain('prune nothing');
  expect(bodies[1].scopeCondition).toContain('stopword');
  expect(bodies[2].scopeCondition).toContain('overhead claim IS evaluable');
  expect(bodies[2].observed).toContain(`< ${eligibleCount}`);
}, 120000);

// --- V5-17:352 -------------------------------------------------------------
row('352', SENTENCES['352'], 'driven: command, evidence owner, and exact resulting status for the incremental index build, update, and queries are retained in the task record', async () => {
  expectRowIdentity(expect, '352');

  const root = mkProject('352');
  const home = mkHome('352');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const r1 = await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Index rule: the forward index serves unchanged documents without recomputing token statistics.',
    provenance: 'tests/trace/b40/lane2-memory-index-c.test.js V5-17:352 incremental index drive',
  }, { homeDir: home });
  const r2 = await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Index procedure: a document edit refreshes only that document lazily on the next query.',
    provenance: 'tests/trace/b40/lane2-memory-index-c.test.js V5-17:352 incremental index drive',
  }, { homeDir: home });

  // phase 1 — incremental BUILD: no index file exists; the first real query builds it
  expect(fs.existsSync(bm25PathOf(root))).toBe(false);
  const buildQuery = 'forward index serves unchanged documents token statistics';
  const buildHits = await search(buildQuery, 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  must(buildHits.length >= 1, 'the build-phase query returns hits');
  must(fs.existsSync(bm25PathOf(root)), 'the real build phase persisted the forward index');
  const builtEntries = Object.keys(JSON.parse(fs.readFileSync(bm25PathOf(root), 'utf8')).entries);
  expect(builtEntries).toContain(r1.id);
  expect(builtEntries).toContain(r2.id);

  // phase 2 — incremental UPDATE: edit one document; only that document's entry refreshes
  const hashBefore = JSON.parse(fs.readFileSync(bm25PathOf(root), 'utf8')).entries[r1.id].h;
  await updateRecord(root, r2.id, { text: 'Index procedure v2: a document edit refreshes only that document lazily on the next real query (updated).' }, { homeDir: home });
  const updateQuery = 'document edit refreshes lazily next real query updated';
  const updateHits = await search(updateQuery, 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  must(updateHits.length >= 1, 'the update-phase query returns hits');
  const afterUpdate = JSON.parse(fs.readFileSync(bm25PathOf(root), 'utf8')).entries;
  expect(afterUpdate[r1.id].h).toBe(hashBefore); // the unchanged doc was NOT rebuilt
  const { docHash } = await import('../../../src/core/memory/bm25Cache.js');
  const updatedRec = await getRecord(root, r2.id, { homeDir: home });
  expect(afterUpdate[r2.id].h).toBe(docHash({ type: updatedRec.type, provenance: updatedRec.provenance === 'exec-ledger' ? 1 : 0, text: updatedRec.text })); // the edited doc's entry matches its new content hash

  // phase 3 — queries: every live doc is served from the index with zero rebuilds
  const cache = await loadBm25Cache(root);
  const live = (await loadRecords(root, { homeDir: home })).filter((r) => r.status !== 'archived');
  for (const doc of live) cache.statsOf({ id: doc.id, type: doc.type, text: doc.text, provenance: doc.provenance });
  const moduleStats = cache.stats();
  expect(moduleStats.reused).toBe(live.length); // all live docs reused — zero unnecessary rebuilds
  expect(moduleStats.built).toBe(0);

  // the recorded artifact: task-record entries retaining command, evidence owner, exact status
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b40-352' });
  await setPlan({ projectRoot: root, missionId, objective: 'retain command, evidence owner, and exact resulting status for the incremental index build, update, and queries', scope: 'tests/trace/b40/lane2-memory-index-c.test.js', sessionKey: 'b40-352' });
  const entries = [
    {
      command: `search(${JSON.stringify(buildQuery)}) — build phase (no index file before)`,
      evidenceOwner: 'b40-lane2 (b40-352)',
      resultingStatus: `index built: ${builtEntries.length} entries (${builtEntries.sort().join(', ')})`,
    },
    {
      command: `updateRecord(${r2.id}, text) + search — update phase`,
      evidenceOwner: 'b40-lane2 (b40-352)',
      resultingStatus: `${r2.id} hash refreshed; ${r1.id} hash unchanged (${hashBefore.slice(0, 8)}…) — only the edited doc rebuilt`,
    },
    {
      command: `loadBm25Cache().statsOf() over ${live.length} live docs — query phase`,
      evidenceOwner: 'b40-lane2 (b40-352)',
      resultingStatus: `reused=${moduleStats.reused}, rebuilt=${moduleStats.built} — zero rebuilds on queries`,
    },
  ];
  for (const e of entries) {
    await addEvidence({ projectRoot: root, missionId, kind: 'index-phase-record', ref: assertSummaryFits(`${e.command} — ${e.evidenceOwner} — ${e.resultingStatus}`), ok: true, summary: assertSummaryFits(JSON.stringify(e)) });
  }
  const fold = readPlan(root, missionId);
  const retained = (fold.evidence || []).filter((e) => e.kind === 'index-phase-record');
  must(retained.length === 3, 'all three index-phase entries are folded into the task record');
  const bodies = retained.map((e) => JSON.parse(e.summary));
  for (const body of bodies) {
    must(body.command && body.evidenceOwner && body.resultingStatus, 'each retained entry carries command + evidence owner + exact resulting status');
  }
  expect(bodies[0].resultingStatus).toContain(`index built: ${builtEntries.length} entries`);
  expect(bodies[1].resultingStatus).toContain('only the edited doc rebuilt');
  expect(bodies[2].resultingStatus).toContain(`reused=${moduleStats.reused}, rebuilt=${moduleStats.built}`);
}, 30000);
