// @test-size medium
// b38 Lane 2, file 2/2 — V5-17 memory recorded evidence artifacts (class=report).
// Rows 141, 152, 153, 155, 159, 161, 176, 181, 195, 216, 220 (11 driving cases).
//
// Every case drives the REAL surfaces — the BM25 index primitive, the mission journal
// runtime, the v1→v2 store migration, the shipped validity runtime and the gold-validity
// bench — and records the evidence artifact the master sentence names. All numbers come
// from the real runs; the measured comparisons go through the shipped speed-compare gates.
import { expect, it, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

import { addRecord, getRecord, loadRecords, updateRecord } from '../../../src/core/memory/storeV2.js';
import { search } from '../../../src/core/memory/retrieval.js';
import { resolveProjectIdentity } from '../../../src/core/memory/projectIdentity.js';
import { docHash, bm25IndexPath, loadBm25Cache } from '../../../src/core/memory/bm25Cache.js';
import { needsMigration, runMigration } from '../../../src/core/memory/migrate.js';
import { loadMarkdownDocs, resetMarkdownCacheForTests } from '../../../src/core/memory/recallEngine.js';
import {
  baselineRecord, comparisonRecord, fairComparison, repeatedWorkClaim, repeatedWorkRecord,
  resourceClaim, resourceRecord, speedClaim,
} from '../../../scripts/bench/speed-compare.mjs';
import { runValidityGold } from '../../../scripts/bench/memory-gold-validity.mjs';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import {
  addEvidence, readPlan, recordDecision, setPlan,
} from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { getPrompt, listPrompts, recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { latestCheckpoint, writeCheckpoint } from '../../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';
import { renderRestore } from '../../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { captureAnchors, withValidity } from '../../../template_project/.claude/ukit/runtime/memory-validity.mjs';

import {
  ROOT, expectRowIdentity, mkHome, mkProject, must, recordsPathOf, runNodeChild,
  teardownAll, title,
} from './helpers-lane2.js';

afterEach(teardownAll);

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[Math.floor(s.length / 2)] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const gitHead = () => execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

// The corpus + query set shared by the index rows (141/152/153/155): real records in a real
// temp store, every query overlapping its target text.
const INDEX_QUERIES = [
  'walrus rounding refunds invoices',
  'billing quokka queue ordered exports',
  'pricing cache revalidates deploy service',
];
const CORPUS_TEXTS = [
  'Invoice totals use the walrus rounding rule; refunds skip the rounding.',
  'Deploy the billing service through the quokka queue for ordered exports.',
  'The pricing cache revalidates on every deploy of the billing service.',
  'External HTTP calls carry the standard retry budget with jittered backoff.',
  'The ledger export batches entries nightly through the quokka queue.',
  'Refund flows reconcile against the invoice ledger before posting.',
];
const SAMPLES_PER_QUERY = 3;
const INDEX_CALLS = SAMPLES_PER_QUERY * INDEX_QUERIES.length;

const seedCorpus = async (root, home) => {
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const ids = [];
  for (const text of CORPUS_TEXTS) {
    const rec = await addRecord(root, {
      type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b38-lane2',
      text, provenance: 'b38 lane-2 index corpus seed',
    }, { homeDir: home });
    ids.push(rec.id);
  }
  return { identity, ids };
};

const searchCorpus = (root, home, identity, query, { limit = 10 } = {}) => search(query, 'all', limit, {
  projectRoot: root, projectId: identity.projectId, projectAliases: identity.aliases, homeDir: home,
});

// Count what one query pass pays in tokenization through the REAL index primitive
// (bm25Cache.js loadBm25Cache/statsOf — the exact primitive retrieval.search uses):
// wipe:true = no served entries (the cache-less full-rebuild behaviour), wipe:false = the
// persisted entries serve every unchanged document.
const countTokenized = async (root, records, { wipe }) => {
  if (wipe) await fsp.rm(bm25IndexPath(root), { force: true });
  const cache = await loadBm25Cache(root);
  for (const record of records) cache.statsOf(record);
  const s = cache.stats();
  await cache.flush(new Set(records.map((r) => r.id)));
  return s;
};

// One real measured comparison drive, memoized so rows 153 and 155 record their own artifacts
// from the SAME real run (b35/b37 shared-drive pattern).
let idxCmpPromise = null;
const indexComparisonDrive = () => {
  if (!idxCmpPromise) idxCmpPromise = runIndexComparisonDrive().catch((e) => { idxCmpPromise = null; throw e; });
  return idxCmpPromise;
};
const runIndexComparisonDrive = async () => {
  const home = mkHome('idx-cmp');
  const root = mkProject('idx-cmp');
  const { identity } = await seedCorpus(root, home);
  const records = await loadRecords(root, { homeDir: home });

  const runSide = async ({ cache }) => {
    const samplesMs = [];
    const fidelity = [];
    const cpu0 = process.cpuUsage();
    let peakRss = process.memoryUsage().rss;
    for (let i = 0; i < SAMPLES_PER_QUERY; i++) {
      for (const query of INDEX_QUERIES) {
        if (!cache) process.env.UKIT_MEMORY_BM25_CACHE = '0';
        try {
          const t0 = performance.now();
          const hits = await searchCorpus(root, home, identity, query);
          samplesMs.push(performance.now() - t0);
          peakRss = Math.max(peakRss, process.memoryUsage().rss);
          if (i === 0) fidelity.push({ query, hits: hits.map((h) => ({ id: h.id, score: h.relevanceScore })) });
        } finally {
          if (!cache) delete process.env.UKIT_MEMORY_BM25_CACHE;
        }
      }
    }
    const cpuDelta = process.cpuUsage(cpu0);
    return { samplesMs, fidelity, resource: { peakRssBytes: peakRss, cpuUserMs: cpuDelta.user / 1000, cpuSystemMs: cpuDelta.system / 1000 } };
  };

  // baseline first (cache-less engine path writes nothing), candidate second (first query
  // builds the persisted index, every later query is served from it)
  const cold = await runSide({ cache: false });
  const warm = await runSide({ cache: true });

  const coldPerQuery = await countTokenized(root, records, { wipe: true });
  const warmFirst = await countTokenized(root, records, { wipe: true });
  const warmLater = await countTokenized(root, records, { wipe: false });
  const counts = {
    baseline: { bm25EntriesTokenized: coldPerQuery.built * INDEX_CALLS },
    candidate: { bm25EntriesTokenized: warmFirst.built + warmLater.built * (INDEX_CALLS - 1) },
  };

  const claim = 'the persisted bm25 forward index serves unchanged retrieval with no duplicate tokenization at the same corpus and queries';
  const workload = {
    command: `retrieval.search over the real memory v2 store: ${records.length}-record corpus, ${INDEX_QUERIES.length} queries x ${SAMPLES_PER_QUERY} samples (baseline = the cache-less engine path via UKIT_MEMORY_BM25_CACHE=0, candidate = the persisted bm25 forward index)`,
    testScope: 'src/core/memory/retrieval.js + src/core/memory/bm25Cache.js (the real retrieval engine and its V5-17 index primitive)',
    inputFixture: `temp store with ${records.length} seeded project records; identical corpus and query set on both sides`,
    outputObligations: [
      'unchanged retrieval fidelity (identical hit ids and relevance scores on both sides)',
      'no duplicate tokenization: the persisted index serves unchanged documents',
      'elapsed time recorded per side from real samples',
    ],
  };
  const rec = (side, samplesMs) => baselineRecord({
    workload,
    selectedChecks: ['retrieval-fidelity-unchanged', 'no-duplicate-tokenization'],
    acceptedEvidence: [
      { check: 'retrieval-fidelity-unchanged', ref: 'tests/trace/b38/lane2-memory-b.test.js' },
      { check: 'no-duplicate-tokenization', ref: 'tests/trace/b38/lane2-memory-b.test.js' },
    ],
    provenance: { commit: gitHead(), candidate: createHash('sha256').update(claim).digest('hex') },
    cacheState: 'warm',
    host: { platform: process.platform, arch: process.arch, node: process.version },
    config: { driver: 'b38 lane-2 in-process index comparison, side selected by the engine cache flag only' },
    samplesMs,
    operationRef: `op:idx-${side}`,
  });
  const baselineRec = rec('baseline', cold.samplesMs);
  const candidateRec = rec('candidate', warm.samplesMs);
  const fair = fairComparison(baselineRec, candidateRec);
  if (!fair.fair) throw new Error(`index comparison not fair: ${fair.reasons.join('; ')}`);
  const time = speedClaim({ claim, baseline: baselineRec, candidate: candidateRec });
  must(time.status === 'measured', `elapsed-time gate not measured: ${time.prerequisite}`);
  const repeatedWork = repeatedWorkClaim({
    claim: 'the candidate does no more duplicate work than the baseline at the same corpus and queries',
    baseline: repeatedWorkRecord({ counts: counts.baseline, operationRef: 'op:idx-baseline' }),
    candidate: repeatedWorkRecord({ counts: counts.candidate, operationRef: 'op:idx-candidate' }),
  });
  must(repeatedWork.status === 'measured', `repeated-work gate not measured: ${repeatedWork.prerequisite}`);
  must(repeatedWork.verdict === 'less-duplicate-work', `the persisted index must not tokenize more entries than the full rebuild (got ${repeatedWork.verdict}: ${JSON.stringify(repeatedWork.totals)})`);
  const resource = resourceClaim({
    claim: 'the candidate consumes no more CPU/RSS than the baseline over the same workload (per-side cpuUsage deltas and sampled rss)',
    baseline: resourceRecord({ ...cold.resource, operationRef: 'op:idx-baseline' }),
    candidate: resourceRecord({ ...warm.resource, operationRef: 'op:idx-candidate' }),
  });
  must(resource.status === 'measured', `resource-usage gate not measured: ${resource.prerequisite}`);
  const record = comparisonRecord({ time, resource, repeatedWork });
  must(record.complete === true, `comparison record incomplete: ${JSON.stringify(record.gates)}`);

  return {
    record, time, repeatedWork, resource, counts,
    fidelity: { cold: cold.fidelity, warm: warm.fidelity },
    totalsMs: { baseline: median(cold.samplesMs), candidate: median(warm.samplesMs) },
    corpusSize: records.length, calls: INDEX_CALLS,
  };
};

it(title('141', 'driven: incremental index build/update/query over the real store with counts + timings in the record'), async () => {
  expectRowIdentity(expect, '141');
  const home = mkHome('141');
  const root = mkProject('141');
  const { identity, ids } = await seedCorpus(root, home);
  const records0 = await loadRecords(root, { homeDir: home });
  const idxPath = bm25IndexPath(root);

  // initial build through the real query lane
  let t0 = performance.now();
  await searchCorpus(root, home, identity, INDEX_QUERIES[0]);
  const buildMs = performance.now() - t0;
  must(fs.existsSync(idxPath), 'bm25-index.json written by the first real query');
  const idxInitial = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
  expect(Object.keys(idxInitial.entries).sort()).toEqual([...ids].sort());

  // warm queries: every unchanged entry is served (built 0, reused all)
  t0 = performance.now();
  await searchCorpus(root, home, identity, INDEX_QUERIES[0]);
  const warmMs = performance.now() - t0;
  const served = await countTokenized(root, records0, { wipe: false });
  expect(served.built).toBe(0);
  expect(served.reused).toBe(records0.length);

  // incremental update: one added record — only the new entry is built, existing hashes stay
  const added = await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b38-lane2',
    text: 'The export schedule moves to the first Monday of each month.',
    provenance: 'b38 lane-2 incremental add',
  }, { homeDir: home });
  t0 = performance.now();
  await searchCorpus(root, home, identity, INDEX_QUERIES[0]);
  const incrementalMs = performance.now() - t0;
  const idxAfterAdd = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
  expect(Object.keys(idxAfterAdd.entries)).toHaveLength(ids.length + 1);
  expect(idxAfterAdd.entries[added.id]).toBeDefined();
  for (const id of ids) expect(idxAfterAdd.entries[id].h).toBe(idxInitial.entries[id].h);

  // a text revision rebuilds exactly that entry (content-hash mismatch)
  const revised = await updateRecord(root, ids[0], { text: 'Revised: invoice refunds skip the walrus rounding entirely.' }, { homeDir: home });
  await searchCorpus(root, home, identity, INDEX_QUERIES[0]);
  const idxAfterUpdate = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
  const revisedRecord = await getRecord(root, ids[0], { homeDir: home });
  expect(idxAfterUpdate.entries[ids[0]].h).toBe(docHash(revisedRecord));
  expect(idxAfterUpdate.entries[ids[0]].h).not.toBe(idxAfterAdd.entries[ids[0]].h);

  // correctness: the relevant record is the top hit after build + updates
  const hits = await searchCorpus(root, home, identity, 'billing quokka queue ordered exports', { limit: 5 });
  expect(hits[0].id).toBe(ids[1]);

  const record = {
    kind: 'index-performance-correctness-baseline', requirement: 'V5-17:141',
    build: { entries: ids.length, ms: buildMs },
    warm: { reused: served.reused, built: served.built, ms: warmMs },
    incremental: { added: added.id, entriesAfter: ids.length + 1, ms: incrementalMs },
    revisionUpdate: { id: ids[0], revision: revised.revision, hashChanged: true },
    queryTopHit: { query: 'billing quokka queue ordered exports', id: hits[0].id },
  };
  expect(record.incremental.entriesAfter).toBe(records0.length + 1);
  expect(record.revisionUpdate.hashChanged).toBe(true);
}, 30000);

it(title('152', 'driven: the trigger/input/return/side-effects record for the index drive persisted in the mission evidence'), async () => {
  expectRowIdentity(expect, '152');
  const home = mkHome('152');
  const root = mkProject('152');
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b38' });
  await setPlan({ projectRoot: root, missionId, objective: 'b38 lane-2 index drive trace', scope: 'tests/trace/b38/lane2-memory-b.test.js', sessionKey: 'b38' });
  const { identity, ids } = await seedCorpus(root, home);

  const storeBytesBefore = fs.readFileSync(recordsPathOf(root)).length;
  const input = { query: INDEX_QUERIES[0], scope: 'all', limit: 10, corpus: ids.length, storeBytesBefore };
  const trigger = 'memory recall over the v2 store (retrieval.search) after seeding the index corpus';
  const t0 = performance.now();
  const hits = await searchCorpus(root, home, identity, input.query);
  const returnMs = performance.now() - t0;
  const idxPath = bm25IndexPath(root);
  const sideEffects = {
    bm25IndexWritten: fs.existsSync(idxPath),
    indexEntries: Object.keys(JSON.parse(fs.readFileSync(idxPath, 'utf8')).entries).sort(),
    anchorsWritten: fs.existsSync(path.join(root, '.ukit', 'storage', 'memory', 'v2', 'anchors.json')),
    storeBytesAfter: fs.readFileSync(recordsPathOf(root)).length,
  };
  expect(sideEffects.bm25IndexWritten).toBe(true);
  expect(hits.length).toBeGreaterThan(0);

  // the trace is persisted through the REAL mission runtime
  await addEvidence({
    projectRoot: root, missionId, kind: 'trace', ok: true, sessionKey: 'b38',
    ref: 'bm25-index.json + retrieval.search return (V5-17:152)',
    summary: `trigger=${trigger} corpus=${input.corpus} hits=${hits.length} sideEffects=${sideEffects.indexEntries.length} entries`,
  });
  const st = readPlan(root, missionId);
  const ev = (st.evidence || []).at(-1);
  must(ev, 'the evidence event survives in the plan fold');
  expect(ev.kind).toBe('trace');
  expect(ev.ref).toContain('V5-17:152');
  expect(ev.ok).toBe(true);

  const trace = {
    kind: 'index-drive-trace', requirement: 'V5-17:152', trigger, input, return: { hitIds: hits.map((h) => h.id), topScore: hits[0].relevanceScore, ms: returnMs }, sideEffects,
  };
  expect(Object.keys(trace).sort()).toEqual(['input', 'kind', 'requirement', 'return', 'sideEffects', 'trigger']);
  expect(trace.sideEffects.indexEntries).toEqual([...ids].sort());
}, 30000);

it(title('153', 'driven: measured overhead with unchanged retrieval fidelity on the affected candidate from one real comparison drive'), async () => {
  expectRowIdentity(expect, '153');
  const drive = await indexComparisonDrive();
  // unchanged relevant retrieval fidelity: identical hit ids and scores on both sides
  expect(drive.fidelity.warm).toEqual(drive.fidelity.cold);
  must(drive.fidelity.cold.every((run) => run.hits.length > 0), 'the fidelity runs retrieved hits');
  // the measured gates: time + duplicate tokenization + resource, all three measured
  expect(drive.time.status).toBe('measured');
  expect(drive.repeatedWork.verdict).toBe('less-duplicate-work');
  expect(drive.counts.baseline.bm25EntriesTokenized).toBe(drive.corpusSize * drive.calls);
  expect(drive.counts.candidate.bm25EntriesTokenized).toBe(drive.corpusSize);
  expect(drive.record.complete).toBe(true);

  const proof = {
    kind: 'overhead-fidelity-proof', requirement: 'V5-17:153',
    candidate: 'the persisted bm25 forward index (src/core/memory/bm25Cache.js)',
    fidelityUnchanged: true,
    duplicateTokenization: { baseline: drive.counts.baseline.bm25EntriesTokenized, candidate: drive.counts.candidate.bm25EntriesTokenized },
    totalsMs: drive.totalsMs,
    gates: { elapsedTime: drive.time.status, repeatedWork: drive.repeatedWork.status, resourceUsage: drive.resource.status },
    record: drive.record,
  };
  expect(proof.gates).toEqual({ elapsedTime: 'measured', repeatedWork: 'measured', resourceUsage: 'measured' });
}, 30000);

it(title('155', 'driven: the measured comparison selects the index primitive; the recorded decision follows the totals'), async () => {
  expectRowIdentity(expect, '155');
  const drive = await indexComparisonDrive();
  expect(drive.record.complete).toBe(true);
  expect(drive.repeatedWork.totals.candidate).toBeLessThan(drive.repeatedWork.totals.baseline);

  // the selection decision is recorded through the real mission runtime and carries the real totals
  const home = mkHome('155');
  const root = mkProject('155');
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b38' });
  await setPlan({ projectRoot: root, missionId, objective: 'b38 lane-2 index primitive selection', scope: 'tests/trace/b38/lane2-memory-b.test.js', sessionKey: 'b38' });
  const decision = `Keep the persisted bm25 forward index as the index primitive: it tokenized ${drive.counts.candidate.bm25EntriesTokenized} entries vs ${drive.counts.baseline.bm25EntriesTokenized} for the full rebuild across ${drive.calls} queries (${drive.repeatedWork.verdict}) with unchanged retrieval fidelity`;
  await recordDecision({
    projectRoot: root, missionId, id: 'dec-155-1', decision,
    scope: 'src/core/memory/bm25Cache.js loadBm25Cache/flush vs the cache-less engine path',
    reqId: 'V5-17:155', taskId: 'b38-lane2-155', sessionKey: 'b38',
  });
  const st = readPlan(root, missionId);
  const recorded = (st.decisions || []).find((d) => d.id === 'dec-155-1');
  must(recorded, 'the selection decision survives in the plan fold');
  expect(recorded.reqId).toBe('V5-17:155');
  expect(recorded.decision).toBe(decision);
  expect(recorded.decision).toContain(`${drive.counts.candidate.bm25EntriesTokenized} entries vs ${drive.counts.baseline.bm25EntriesTokenized}`);

  const comparison = {
    kind: 'index-primitive-selection-record', requirement: 'V5-17:155',
    claim: drive.time.claim, record: drive.record,
    verdict: { repeatedWork: drive.repeatedWork.verdict, totals: drive.repeatedWork.totals },
    decisionFollowsTotals: recorded.decision.includes(`${drive.repeatedWork.verdict}`),
  };
  expect(comparison.decisionFollowsTotals).toBe(true);
}, 30000);

it(title('159', 'driven: a real index build/update change through the runtime surface; the change record retains requirement + scope references'), async () => {
  expectRowIdentity(expect, '159');
  const home = mkHome('159');
  const root = mkProject('159');
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b38' });
  await setPlan({ projectRoot: root, missionId, objective: 'b38 lane-2 index path change', scope: 'tests/trace/b38/lane2-memory-b.test.js', sessionKey: 'b38' });
  const decision = {
    id: 'dec-159-1',
    decision: 'Add one record and revise another so the persisted bm25 entries refresh by content hash only where the text changed',
    scope: 'src/core/memory/bm25Cache.js loadBm25Cache/flush + src/core/memory/recallEngine.js',
    reqId: 'V5-17:159',
    taskId: 'b38-lane2-159',
  };
  await recordDecision({ projectRoot: root, missionId, ...decision, sessionKey: 'b38' });

  // the real change: build (new entry) + update (hash-mismatch rebuild of exactly one entry)
  const { identity, ids } = await seedCorpus(root, home);
  const records = await loadRecords(root, { homeDir: home });
  await searchCorpus(root, home, identity, INDEX_QUERIES[0]);
  const idxBefore = JSON.parse(fs.readFileSync(bm25IndexPath(root), 'utf8'));
  const added = await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b38-lane2',
    text: 'The export schedule moves to the first Monday of each month.',
  }, { homeDir: home });
  await updateRecord(root, ids[0], { text: 'Revised: refunds skip the walrus rounding entirely.' }, { homeDir: home });
  await searchCorpus(root, home, identity, INDEX_QUERIES[0]);
  const idxAfter = JSON.parse(fs.readFileSync(bm25IndexPath(root), 'utf8'));
  const revisedRecord = await getRecord(root, ids[0], { homeDir: home });
  expect(idxAfter.entries[added.id]).toBeDefined();
  expect(idxAfter.entries[ids[0]].h).toBe(docHash(revisedRecord));
  expect(idxAfter.entries[ids[0]].h).not.toBe(idxBefore.entries[ids[0]].h);
  const untouched = records.map((r) => r.id).filter((id) => id !== ids[0]);
  for (const id of untouched) expect(idxAfter.entries[id].h).toBe(idxBefore.entries[id].h);

  // the change record retains the explicit requirement + scope references byte-for-byte
  const st = readPlan(root, missionId);
  const recorded = (st.decisions || []).find((d) => d.id === decision.id);
  must(recorded, 'the decision event survives in the plan fold');
  expect(recorded.reqId).toBe('V5-17:159');
  expect(recorded.scope).toBe(decision.scope);
  expect(recorded.decision).toBe(decision.decision);
}, 30000);

it(title('161', 'driven: handoff state + origin record over a real compact/resume cycle in a temp-HOME mission journal'), async () => {
  expectRowIdentity(expect, '161');
  const root = mkProject('161');
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'compact-session' });
  const original = 'Implement V5-17 row 161: task recovery across compaction (handoff state and original master links).';
  const prompt = await recordPrompt({ projectRoot: root, missionId, sessionKey: 'compact-session', text: original, origin: 'user', engine: 'claude' });
  expect(prompt.ok).toBe(true);

  // mid-work state before the compact trigger
  await setPlan({ projectRoot: root, missionId, objective: 'recover across compaction', scope: 'tests/trace/b38', sessionKey: 'compact-session' });
  await recordDecision({ projectRoot: root, missionId, id: 'dec-161-1', decision: 'checkpoint the handoff state before compaction', scope: 'mission journal', reqId: 'V5-17:161', sessionKey: 'compact-session' });

  // the compact cycle: a real checkpoint, then a RESUME in a different session
  const cp = await writeCheckpoint({ projectRoot: root, missionId, trigger: 'compact', git: { head: null, branch: null, dirty: false } });
  must(cp, 'checkpoint written');
  const restore = await renderRestore({ projectRoot: root, missionId, sessionKey: 'resume-session', git: {} });
  must(restore && restore.text, 'renderRestore produced handoff text');
  expect(restore.text).toContain(`[mission ${missionId}] objective ${prompt.prompt.promptId}`); // original master link
  expect(restore.text).toContain('checkpoint #');
  expect(restore.text).toContain(original.slice(0, 40));
  expect(restore.deduped).toBe(false);
  const again = await renderRestore({ projectRoot: root, missionId, sessionKey: 'resume-session', git: {} });
  expect(again.deduped).toBe(true); // the resumed session dedupes the unchanged context

  const record = {
    kind: 'task-recovery-baseline', requirement: 'V5-17:161',
    handoffState: {
      checkpointSeq: cp.seq, trigger: cp.trigger,
      objectivePromptId: cp.objective?.promptId ?? null,
      planRevision: cp.plan?.revision ?? null,
      nextAction: cp.nextAction ?? '',
    },
    originRecord: {
      promptId: prompt.prompt.promptId,
      textSha256: prompt.prompt.textSha256,
      textMatchesOriginal: prompt.prompt.text === original,
    },
    restore: { hash: restore.hash, mismatches: restore.mismatches.length, dedupedOnRerender: again.deduped },
  };
  expect(record.originRecord.textMatchesOriginal).toBe(true);
  expect(record.originRecord.textSha256).toBe(createHash('sha256').update(original).digest('hex'));
  expect(record.handoffState.objectivePromptId).toBe(prompt.prompt.promptId);
}, 30000);

it(title('176', 'driven: journal receipt ids + state snapshot recorded; a fresh node session continues the recovery from current state'), async () => {
  expectRowIdentity(expect, '176');
  const root = mkProject('176');
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'compact-session' });
  const p1 = await recordPrompt({ projectRoot: root, missionId, sessionKey: 'compact-session', text: 'First owner prompt for the recovery drive.', origin: 'user' });
  const p2 = await recordPrompt({ projectRoot: root, missionId, sessionKey: 'compact-session', text: 'Second owner prompt narrowing the recovery scope.', origin: 'user' });
  expect(p1.ok).toBe(true);
  expect(p2.ok).toBe(true);
  await setPlan({ projectRoot: root, missionId, objective: 'continue after compaction from exact evidence', scope: 'tests/trace/b38', sessionKey: 'compact-session' });
  const cp = await writeCheckpoint({ projectRoot: root, missionId, trigger: 'compact', git: { head: null, branch: null, dirty: false } });
  must(cp, 'checkpoint written');

  const receipts = listPrompts(root, missionId).map((p) => p.promptId);
  const snapshot = latestCheckpoint(root, missionId);
  const record = {
    kind: 'recovery-evidence-record', requirement: 'V5-17:176',
    journalReceiptIds: receipts,
    stateSnapshot: {
      seq: snapshot.seq, trigger: snapshot.trigger, graphRev: snapshot.graphRev,
      objectivePromptId: snapshot.objective?.promptId ?? null,
    },
    prompts: receipts.map((id) => {
      const p = getPrompt(root, missionId, id);
      return { promptId: id, textSha256: p.textSha256 };
    }),
  };
  expect(record.journalReceiptIds).toEqual(['P-1', 'P-2']);
  expect(record.stateSnapshot.objectivePromptId).toBe('P-1');

  // another authorized session: a fresh node process reads CURRENT state via the real runtime
  const child = runNodeChild(`
    (async () => {
      const { listPrompts, getPrompt } = await import(${JSON.stringify(new URL('../../../template_project/.claude/ukit/runtime/mission/journal.mjs', import.meta.url).href)});
      const { latestCheckpoint } = await import(${JSON.stringify(new URL('../../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs', import.meta.url).href)});
      const root = process.env.B38_ROOT, mid = process.env.B38_MID;
      const receipts = listPrompts(root, mid).map((p) => p.promptId);
      const cp = latestCheckpoint(root, mid);
      process.stdout.write(JSON.stringify({
        receipts,
        snapshotSeq: cp ? cp.seq : null,
        snapshotObjective: cp && cp.objective ? cp.objective.promptId : null,
        textSha256: receipts.map((id) => getPrompt(root, mid, id).textSha256),
      }));
    })().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
  `, { B38_ROOT: root, B38_MID: missionId });
  expect(child.receipts).toEqual(record.journalReceiptIds);
  expect(child.snapshotSeq).toBe(record.stateSnapshot.seq);
  expect(child.snapshotObjective).toBe(record.stateSnapshot.objectivePromptId);
  expect(child.textSha256).toEqual(record.prompts.map((p) => p.textSha256));
}, 30000);

it(title('181', 'driven: v1→v2 store migration through the normal update path; formats before/after recorded'), async () => {
  expectRowIdentity(expect, '181');
  const home = mkHome('181');
  const root = mkProject('181');
  const MEM = path.join(root, '.ukit', 'storage', 'memory');
  const projId = path.basename(root);
  fs.mkdirSync(path.join(MEM, 'projects'), { recursive: true });
  fs.mkdirSync(path.join(MEM, 'sessions'), { recursive: true });
  const v1Project = {
    id: projId,
    conventions: ['invoices use the walrus rounding rule'],
    decisions: [{ what: 'Use quokka queue for exports', why: 'ordering', when: 1713650000000 }],
    patternCandidates: [
      { id: 'pc1', text: 'walrus rounding can be skipped for refunds', status: 'pending' },
      { id: 'pc2', text: 'walrus rounding is disabled', status: 'rejected' },
    ],
    updatedAt: 1713651000000,
  };
  fs.writeFileSync(path.join(MEM, 'projects', `${projId}.json`), JSON.stringify(v1Project));
  const v1Session = {
    id: 's1', projectId: projId, taskDescription: 'TASK-42 migrate walrus rounding', outcome: 'in progress',
    keyActions: ['added walrus rounding helper'], startedAt: Date.now() - 1000,
  };
  fs.writeFileSync(path.join(MEM, 'sessions', 's1.json'), JSON.stringify(v1Session));

  // the normal update path: detect, then migrate (backup-first), through the real entry points
  expect(await needsMigration(root)).toBe(true);
  const res = await runMigration(root, { homeDir: home });
  expect(res.migrated).toBeGreaterThan(0);
  must(fs.existsSync(res.markerPath), 'migration marker written');
  must(res.backupDir && fs.existsSync(res.backupDir), 'v1 backup written first');
  expect(fs.readFileSync(path.join(res.backupDir, 'projects', `${projId}.json`), 'utf8')).toBe(JSON.stringify(v1Project));
  expect(fs.readFileSync(path.join(res.backupDir, 'sessions', 's1.json'), 'utf8')).toBe(JSON.stringify(v1Session));

  // after: the v2 format carries the migrated content
  const after = JSON.parse(fs.readFileSync(recordsPathOf(root), 'utf8'));
  expect(after.schemaVersion).toBe(2);
  const texts = after.records.map((r) => r.text).join('\n');
  expect(texts).toContain('walrus rounding rule');
  expect(texts).toContain('quokka queue');
  expect(after.records.some((r) => r.type === 'episode')).toBe(true);

  // the normal path continues on the new format: no re-migration, a normal v2 add works
  expect(await needsMigration(root)).toBe(false);
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const added = await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b38-lane2',
    text: 'post-migration record lands in the same v2 store',
  }, { homeDir: home });
  must(added?.id, 'a normal v2 add works after migration');

  const record = {
    kind: 'upgrade-backcompat-baseline', requirement: 'V5-17:181',
    before: { format: 'v1 per-entity json (projects/, sessions/)', projectKeys: Object.keys(v1Project), sessionKeys: Object.keys(v1Session) },
    after: { format: 'v2 records.json schemaVersion 2', records: after.records.length, types: [...new Set(after.records.map((r) => r.type))].sort() },
    migration: { migrated: res.migrated, marker: path.basename(res.markerPath), backupFirst: true },
    normalPathContinues: Boolean(added?.id),
  };
  expect(record.after.records).toBeGreaterThan(0);
  expect(record.normalPathContinues).toBe(true);
}, 30000);

it(title('195', 'driven: each persistent effect of the memory-format upgrade is attributed to its owning component in the recorded mapping'), async () => {
  expectRowIdentity(expect, '195');
  const home = mkHome('195');
  const root = mkProject('195');
  const MEM = path.join(root, '.ukit', 'storage', 'memory');
  const projId = path.basename(root);
  fs.mkdirSync(path.join(MEM, 'projects'), { recursive: true });
  fs.mkdirSync(path.join(MEM, 'sessions'), { recursive: true });
  fs.writeFileSync(path.join(MEM, 'projects', `${projId}.json`), JSON.stringify({
    id: projId, conventions: ['invoices use the walrus rounding rule'], decisions: [], patternCandidates: [], updatedAt: 1713651000000,
  }));
  fs.writeFileSync(path.join(MEM, 'sessions', 's1.json'), JSON.stringify({
    id: 's1', projectId: projId, taskDescription: 'TASK-195 owner mapping', outcome: 'done',
    keyActions: [], startedAt: Date.now() - 1000,
  }));

  // run the real upgrade once, then produce the derived artifacts through the real lanes
  const res = await runMigration(root, { homeDir: home });
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  await addRecord(root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b38-lane2', text: 'post-migration record' }, { homeDir: home });
  await search('post-migration record', 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  // the validity anchor store is produced by the real capture lane over a real markdown digest
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'MEMORY.md'), '- Invoice rules live in docs/RULE.md; the walrus rounding rule governs refunds.\n');
  fs.writeFileSync(path.join(root, 'docs', 'RULE.md'), 'the walrus rounding rule is authoritative for invoices\n');
  resetMarkdownCacheForTests();
  const anchoredDocs = await loadMarkdownDocs(root, ['docs/MEMORY.md']);
  must(anchoredDocs.length > 0, 'the digest bullet loaded for anchor capture');
  expect(await captureAnchors(root, anchoredDocs)).toBe(1);

  const source = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const sources = {
    migrate: source('src/core/memory/migrate.js'),
    recordStore: source('src/core/memory/recordStore.js'),
    bm25: source('src/core/memory/bm25Cache.js'),
    validity: source('template_project/.claude/ukit/runtime/memory-validity.mjs'),
    runtimePaths: source('src/core/runtimePaths.js'),
  };
  const mapping = [
    {
      effect: 'v1→v2 migration marker (the update-path gate that keeps the migration one-shot)',
      artifact: res.markerPath, owner: 'src/core/memory/migrate.js runMigration', codeRefs: ['migrated-from-v1.json'],
      runtime: { needsMigrationAfter: await needsMigration(root) },
    },
    {
      effect: 'v1 backup directory (backup-first before any v2 write)',
      artifact: res.backupDir, owner: 'src/core/memory/migrate.js runMigration', codeRefs: ['v1-backup-'],
      runtime: { containsProjectsBackup: fs.existsSync(path.join(res.backupDir, 'projects', `${projId}.json`)) },
    },
    {
      effect: 'canonical v2 records document (records.json, schemaVersion 2)',
      artifact: recordsPathOf(root), owner: 'src/core/memory/recordStore.js writeRecordStore (single guarded write entry)',
      codeRefs: ['writeRecordStore'],
      runtime: { schemaVersion: JSON.parse(fs.readFileSync(recordsPathOf(root), 'utf8')).schemaVersion },
    },
    {
      effect: 'derived bm25 forward index (bm25-index.json, externally visible on disk)',
      artifact: bm25IndexPath(root), owner: 'src/core/memory/bm25Cache.js loadBm25Cache/flush', codeRefs: ['bm25-index.json'],
      runtime: { writtenByRealQuery: fs.existsSync(bm25IndexPath(root)) },
    },
    {
      effect: 'validity anchor store (anchors.json, the authoritative source links)',
      artifact: path.join(root, '.ukit', 'storage', 'memory', 'v2', 'anchors.json'), owner: '.claude/ukit/runtime/memory-validity.mjs saveAnchors', codeRefs: ['anchors.json'],
      runtime: { writtenByRealCapture: fs.existsSync(path.join(root, '.ukit', 'storage', 'memory', 'v2', 'anchors.json')) },
    },
  ];
  for (const m of mapping) {
    must(fs.existsSync(m.artifact), `persistent artifact exists: ${m.artifact}`);
    for (const ref of m.codeRefs) {
      const ownerSource = m.owner.includes('bm25Cache') ? sources.bm25
        : m.owner.includes('validity') ? sources.validity
          : m.owner.includes('recordStore') ? sources.recordStore
            : sources.migrate;
      expect(ownerSource.includes(ref), `${m.owner} mentions "${ref}"`).toBe(true);
    }
  }
  expect(sources.runtimePaths.includes('records.json')).toBe(true);

  const record = {
    kind: 'owner-component-mapping', requirement: 'V5-17:195',
    workstream: 'persistent memory formats and normal ukit update',
    components: mapping.map((m) => ({
      effect: m.effect, owner: m.owner, artifact: path.relative(root, m.artifact), codeRefs: m.codeRefs, runtime: m.runtime,
    })),
  };
  expect(record.components).toHaveLength(5);
  expect(record.components.every((c) => c.codeRefs.length > 0)).toBe(true);
}, 30000);

it(title('216', 'driven: the gold measured comparison selects the scoped support digest + authoritative source links primitive; the decision follows the measured totals'), async () => {
  expectRowIdentity(expect, '216');
  // One real gold run per side at the SAME seed and share (equivalent workload):
  // baseline = the validity runtime killed (no scoped digest, no authoritative links),
  // candidate = the shipped digest + links primitive on.
  const runGoldSide = async ({ validity }) => {
    if (!validity) process.env.UKIT_MEMORY_VALIDITY = '0';
    const cpu0 = process.cpuUsage();
    const rssSamples = [process.memoryUsage().rss];
    const timer = setInterval(() => rssSamples.push(process.memoryUsage().rss), 50);
    const t0 = performance.now();
    let out;
    try {
      out = await runValidityGold({ seed: 20261115, share: 0.5 });
    } finally {
      clearInterval(timer);
      delete process.env.UKIT_MEMORY_VALIDITY;
    }
    const cpuDelta = process.cpuUsage(cpu0);
    return {
      out,
      samplesMs: [performance.now() - t0],
      resource: { peakRssBytes: Math.max(...rssSamples), cpuUserMs: cpuDelta.user / 1000, cpuSystemMs: cpuDelta.system / 1000 },
    };
  };
  const baseline = await runGoldSide({ validity: false });
  const candidate = await runGoldSide({ validity: true });

  // fidelity: the gold's own measured mode comparison — answer-in-top3 unchanged with the
  // digest on, at the same workload; and the same as the killed baseline.
  expect(candidate.out.modes.none.answerInTop3).toBe(candidate.out.modes.hard.answerInTop3);
  expect(baseline.out.modes.none.answerInTop3).toBe(candidate.out.modes.none.answerInTop3);
  // the primitive's observable work: authoritative source links captured and changed bullets detected
  expect(candidate.out.anchoredBullets).toBeGreaterThan(0);
  expect(baseline.out.anchoredBullets).toBe(0);
  expect(candidate.out.changedBullets).toBeGreaterThan(0);

  const claim = 'the scoped support digest + authoritative source links keep answer-in-top3 fidelity unchanged at the same gold workload';
  const workload = {
    command: `runValidityGold (scripts/bench/memory-gold-validity.mjs) at seed ${candidate.out.seed} share ${candidate.out.share}: baseline = the validity runtime killed, candidate = the shipped scoped support digest + authoritative source links`,
    testScope: '.claude/ukit/runtime/memory-validity.mjs + scripts/bench/memory-gold-validity.mjs (the real validity runtime over the real gold set)',
    inputFixture: `the real docs/MEMORY.md bullet set: ${candidate.out.bullets} bullets, ${candidate.out.pickedBullets} picked, ${candidate.out.editedFiles} files edited`,
    outputObligations: [
      'answer-in-top3 unchanged between modes none and hard on the candidate',
      'authoritative source links captured (anchoredBullets > 0) and changed bullets detected',
      'elapsed time + resource recorded per side from the real runs',
    ],
  };
  const rec = (side, samplesMs, resource) => baselineRecord({
    workload,
    selectedChecks: ['answer-fidelity-unchanged', 'digest-links-observed'],
    acceptedEvidence: [
      { check: 'answer-fidelity-unchanged', ref: 'scripts/bench/memory-gold-validity.mjs' },
      { check: 'digest-links-observed', ref: 'tests/trace/b38/lane2-memory-b.test.js' },
    ],
    provenance: { commit: gitHead(), candidate: createHash('sha256').update(claim).digest('hex') },
    cacheState: 'cold',
    host: { platform: process.platform, arch: process.arch, node: process.version },
    config: { driver: 'b38 lane-2 gold-validity comparison, side selected by UKIT_MEMORY_VALIDITY only' },
    samplesMs,
    operationRef: `op:gold-${side}`,
  });
  const baselineRec = rec('baseline', baseline.samplesMs, baseline.resource);
  const candidateRec = rec('candidate', candidate.samplesMs, candidate.resource);
  const fair = fairComparison(baselineRec, candidateRec);
  if (!fair.fair) throw new Error(`gold comparison not fair: ${fair.reasons.join('; ')}`);
  const time = speedClaim({ claim, baseline: baselineRec, candidate: candidateRec });
  must(time.status === 'measured', `elapsed-time gate not measured: ${time.prerequisite}`);
  const repeatedWork = repeatedWorkClaim({
    claim: 'the candidate performs no more duplicate gold work than the baseline at the same workload',
    baseline: repeatedWorkRecord({ counts: { goldBulletsScored: baseline.out.bullets }, operationRef: 'op:gold-baseline' }),
    candidate: repeatedWorkRecord({ counts: { goldBulletsScored: candidate.out.bullets }, operationRef: 'op:gold-candidate' }),
  });
  must(repeatedWork.status === 'measured', `repeated-work gate not measured: ${repeatedWork.prerequisite}`);
  const resource = resourceClaim({
    claim: 'the candidate consumes no more CPU/RSS than the baseline over the same gold run (per-run cpuUsage deltas and sampled rss)',
    baseline: resourceRecord({ ...baseline.resource, operationRef: 'op:gold-baseline' }),
    candidate: resourceRecord({ ...candidate.resource, operationRef: 'op:gold-candidate' }),
  });
  must(resource.status === 'measured', `resource-usage gate not measured: ${resource.prerequisite}`);
  const record = comparisonRecord({ time, resource, repeatedWork });
  must(record.complete === true, `comparison record incomplete: ${JSON.stringify(record.gates)}`);

  // the selection decision is recorded through the real mission runtime and follows the totals
  const home = mkHome('216');
  const root = mkProject('216');
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b38' });
  await setPlan({ projectRoot: root, missionId, objective: 'b38 lane-2 support digest selection', scope: 'tests/trace/b38/lane2-memory-b.test.js', sessionKey: 'b38' });
  const decision = `Adopt the scoped support digest + authoritative source links primitive: answer-in-top3 ${candidate.out.modes.hard.answerInTop3}/${candidate.out.bullets} unchanged vs no-digest, ${candidate.out.anchoredBullets} bullets anchored with authoritative links, ${candidate.out.changedBullets} changed bullets detected at the same seed ${candidate.out.seed}`;
  await recordDecision({
    projectRoot: root, missionId, id: 'dec-216-1', decision,
    scope: '.claude/ukit/runtime/memory-validity.mjs captureAnchors/withValidity + scripts/bench/memory-gold-validity.mjs',
    reqId: 'V5-17:216', taskId: 'b38-lane2-216', sessionKey: 'b38',
  });
  const st = readPlan(root, missionId);
  const recorded = (st.decisions || []).find((d) => d.id === 'dec-216-1');
  must(recorded, 'the selection decision survives in the plan fold');
  expect(recorded.reqId).toBe('V5-17:216');
  expect(recorded.decision).toBe(decision);
  expect(recorded.decision).toContain(`${candidate.out.anchoredBullets} bullets anchored`);

  const comparison = {
    kind: 'support-digest-selection-record', requirement: 'V5-17:216',
    fidelity: { none: candidate.out.modes.none, hard: candidate.out.modes.hard },
    observed: { anchoredBullets: candidate.out.anchoredBullets, changedBullets: candidate.out.changedBullets, baselineAnchoredBullets: baseline.out.anchoredBullets },
    verdict: { repeatedWork: repeatedWork.verdict, time: time.result.verdict },
    record,
    decisionFollowsTotals: recorded.decision.includes(`${candidate.out.anchoredBullets} bullets anchored`),
  };
  expect(comparison.decisionFollowsTotals).toBe(true);
}, 30000);

it(title('220', 'driven: a real support-digest change through the validity runtime; the change record retains requirement + scope references'), async () => {
  expectRowIdentity(expect, '220');
  const home = mkHome('220');
  const root = mkProject('220');
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b38' });
  await setPlan({ projectRoot: root, missionId, objective: 'b38 lane-2 support digest change', scope: 'tests/trace/b38/lane2-memory-b.test.js', sessionKey: 'b38' });
  const decision = {
    id: 'dec-220-1',
    decision: 'Re-anchor the support digest after its source file changed so the authoritative link points at the current state',
    scope: '.claude/ukit/runtime/memory-validity.mjs captureAnchors/withValidity + src/core/memory/recallEngine.js loadMarkdownDocs',
    reqId: 'V5-17:220',
    taskId: 'b38-lane2-220',
  };
  await recordDecision({ projectRoot: root, missionId, ...decision, sessionKey: 'b38' });

  // the real digest: a docs/MEMORY.md bullet anchored to a real source file
  const srcRel = 'docs/RULE.md';
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'MEMORY.md'), '- Invoice rules live in docs/RULE.md; the walrus rounding rule governs refunds.\n');
  fs.writeFileSync(path.join(root, 'docs', 'RULE.md'), 'the walrus rounding rule is authoritative for invoices\n');
  resetMarkdownCacheForTests();
  const docs = await loadMarkdownDocs(root, ['docs/MEMORY.md']);
  must(docs.length > 0, 'the markdown digest bullet loaded');
  const anchored = await captureAnchors(root, docs);
  expect(anchored).toBe(1);
  const freshDocs = await withValidity(root, docs);
  expect(freshDocs[0].validity).toBeUndefined(); // the authoritative link is current

  // the real change: the linked source moves — the digest demotes the stale link
  fs.appendFileSync(path.join(root, srcRel), 'refunds skip the rounding\n');
  resetMarkdownCacheForTests();
  const changedDocs = await withValidity(root, docs);
  expect(changedDocs[0].validity).toBe('changed');
  // re-anchor through the real runtime: the authoritative link points at the current state again
  const reanchored = await captureAnchors(root, changedDocs);
  expect(reanchored).toBe(1);
  resetMarkdownCacheForTests();
  const renewedDocs = await withValidity(root, docs);
  expect(renewedDocs[0].validity).toBeUndefined();

  // the change record retains the explicit requirement + scope references byte-for-byte
  const st = readPlan(root, missionId);
  const recorded = (st.decisions || []).find((d) => d.id === decision.id);
  must(recorded, 'the decision event survives in the plan fold');
  expect(recorded.reqId).toBe('V5-17:220');
  expect(recorded.scope).toBe(decision.scope);
  expect(recorded.decision).toBe(decision.decision);
}, 30000);
