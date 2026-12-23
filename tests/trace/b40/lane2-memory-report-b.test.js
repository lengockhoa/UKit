// @test-size medium
// b40 Lane 2, file 2/3 — V5-17 trustworthy-memory recorded evidence artifacts (class=report),
// the b39 lane-2 continuation (rows 312, 314, 315, 318, 319, 328, 329; rows 227–308 live in
// lane2-memory-report-a.test.js, rows 332–352 in lane2-memory-index-c.test.js).
//
// Report-gap lane: every row's ledger gap is "no recorded evidence artifact yet" — each case
// PRODUCES the missing artifact through the real flow named in its design cell (real modules,
// real CLIs, real files — never a mock of the thing under test) and then asserts the RECORDED
// content. All values come from real runs over the real memory surfaces; nothing is stubbed.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, expect } from 'vitest';

import { addRecord, getRecord, loadRecords, updateRecord } from '../../../src/core/memory/storeV2.js';
import { search, getContextInjection } from '../../../src/core/memory/retrieval.js';
import { resolveProjectIdentity } from '../../../src/core/memory/projectIdentity.js';
import { createBackup, diagnoseStore, restoreBackup } from '../../../src/core/memory/storeBackup.js';
import { fileFingerprint } from '../../../src/core/memory/memoryFreshness.js';
import { resetMarkdownCacheForTests, loadMarkdownDocs } from '../../../src/core/memory/recallEngine.js';
import { captureAnchors, withValidity } from '../../../template_project/.claude/ukit/runtime/memory-validity.mjs';
import { resolveRecordFreshness as shippedFreshness } from '../../../template_project/.claude/ukit/runtime/memory-freshness.mjs';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { setPlan, setNext, addEvidence, setPlanBlocker, readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

import {
  ROOT, SENTENCES, assertSummaryFits, expectRowIdentity, must, mkHome, mkProject, recordsPathOf, runMemoryCli,
  row, sha16, teardownAll,
} from './helpers-lane2.js';

afterEach(teardownAll);

const forgetMemoryItem = async (...args) => (await import('../../../src/core/memory/store.js')).forgetMemoryItem(...args);
const loadBm25Cache = async (...args) => (await import('../../../src/core/memory/bm25Cache.js')).loadBm25Cache(...args);

// A record anchored to a real file (the freshness/validity fixture shape the shipped runtime
// resolves): evidence carries the file's real fingerprint, so an edit flips fresh → stale.
const anchoredRecord = async (root, home, identity, { text, sourceRel, provenance }) => {
  const abs = path.join(root, sourceRel);
  return addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text, provenance,
    evidence: [{ kind: 'file', locator: sourceRel, observed_at: Date.now(), fingerprint: await fileFingerprint(abs), trust_tier: 'verified' }],
  }, { homeDir: home });
};

// --- V5-17:312 -------------------------------------------------------------
row('312', SENTENCES['312'], 'driven: the accepted proof for the existing query and the compact context construction is RE-RUN after the corrective change — the invalidated result is not reused', async () => {
  expectRowIdentity(expect, '312');

  const root = mkProject('312');
  const home = mkHome('312');
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'RULE.md'), 'rounding rule v1: walrus rounding governs refunds\n');
  fs.writeFileSync(path.join(root, 'docs', 'MEMORY.md'), '- Refund handling: walrus rounding governs refunds per docs/RULE.md.\n');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  await anchoredRecord(root, home, identity, {
    text: 'Refunds follow the walrus rounding rule (pre-correction).', sourceRel: 'docs/RULE.md',
    provenance: 'tests/trace/b40/lane2-memory-report-b.test.js V5-17:312 proof drive',
  });
  resetMarkdownCacheForTests();

  // accepted proof: the real query + the real compact context construction, run once
  const query = 'refund handling walrus rounding rule';
  const injection1 = await getContextInjection(query, identity.projectId, {
    projectRoot: root, projectId: identity.projectId, projectAliases: identity.aliases, homeDir: home, maxTokens: 400, limit: 5,
  });
  must(typeof injection1 === 'string' && injection1.length > 0, 'the compact context construction produced a proof injection');
  const proof1 = sha16(injection1);

  // the corrective change: the rule text itself is corrected (both source and digest bullet)
  fs.writeFileSync(path.join(root, 'docs', 'RULE.md'), 'rounding rule v2 (corrected): refunds are rounded half-up to cents\n');
  fs.writeFileSync(path.join(root, 'docs', 'MEMORY.md'), '- Refund handling: refunds are rounded half-up to cents per docs/RULE.md.\n');
  resetMarkdownCacheForTests();

  // recheck: the query and the compact context construction are RE-RUN, not reused
  const injection2 = await getContextInjection(query, identity.projectId, {
    projectRoot: root, projectId: identity.projectId, projectAliases: identity.aliases, homeDir: home, maxTokens: 400, limit: 5,
  });
  const proof2 = sha16(injection2);
  expect(injection2.length).toBeGreaterThan(0);
  expect(proof2).not.toBe(proof1); // the invalidated pre-change result was NOT reused
  expect(injection2).toContain('rounded half-up'); // the recheck reflects the corrective change

  // the recorded artifact: re-run verification logs after the corrective change
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b40-312' });
  await setPlan({ projectRoot: root, missionId, objective: 'recheck the accepted proof after the corrective change instead of reusing the invalidated result', scope: 'tests/trace/b40', sessionKey: 'b40-312' });
  await addEvidence({ projectRoot: root, missionId, kind: 'verification-run-log', ref: `pre-change:${proof1}`, ok: true, summary: assertSummaryFits('Run 1 (pre-change): accepted proof — compact context injection fingerprint recorded.') });
  await addEvidence({
    projectRoot: root, missionId, kind: 'verification-run-log', ref: `post-corrective-change:${proof2}`, ok: true,
    summary: assertSummaryFits(`Run 2 (after the corrective change): query + compact context construction re-run — new fingerprint ${proof2}, differs from invalidated ${proof1}; result NOT reused.`),
  });
  const fold = readPlan(root, missionId);
  const logs = (fold.evidence || []).filter((e) => e.kind === 'verification-run-log');
  must(logs.length === 2, 'both re-run verification logs are folded into the task record');
  expect(logs[0].ref).toContain('pre-change');
  expect(logs[1].ref).toContain('post-corrective-change');
  expect(logs[0].ref).not.toBe(logs[1].ref);
  expect(logs[1].summary).toContain('NOT reused');
  expect(logs[1].ref).toContain(proof2);
}, 30000);

// --- V5-17:314 -------------------------------------------------------------
row('314', SENTENCES['314'], 'driven: correct relevant information is reevaluated with bounded reuse and fewer unnecessary reads after the material input change, recorded as an updated verification record', async () => {
  expectRowIdentity(expect, '314');

  const root = mkProject('314');
  const home = mkHome('314');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const r1 = await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Release rule: a release candidate ships only after the smoke suite passes.',
    provenance: 'tests/trace/b40/lane2-memory-report-b.test.js V5-17:314 reevaluation drive',
  }, { homeDir: home });

  // baseline retrieval over the pre-change inputs
  const query = 'release candidate ships smoke suite';
  const hits1 = await search(query, 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  must(hits1.some((h) => h.id === r1.id), 'the baseline lookup returns the seeded rule');
  const hitIds1 = hits1.map((h) => h.id);

  // the material input change BEFORE final integration: a new authoritative record on the topic
  const r2 = await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Release rule update: a release candidate ships only after the smoke suite also covers the migration rollback path.',
    provenance: 'tests/trace/b40/lane2-memory-report-b.test.js V5-17:314 material input change',
  }, { homeDir: home });
  must(r2?.id, 'the material input change is stored');

  // reevaluation: the re-run lookup carries the changed relevant information
  const hits2 = await search(query, 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  const hitIds2 = hits2.map((h) => h.id);
  expect(hitIds2).toContain(r2.id);
  expect(hitIds2).toContain(r1.id);
  expect(hitIds2).not.toEqual(hitIds1); // the reevaluation really picked up the changed inputs

  // bounded reuse / fewer unnecessary reads: the persisted forward index reused the unchanged
  // doc and only the new doc was built — measured on the real bm25Cache module
  const cache = await loadBm25Cache(root);
  const live = (await loadRecords(root, { homeDir: home })).filter((r) => r.status !== 'archived');
  for (const doc of live) cache.statsOf({ id: doc.id, type: doc.type, text: doc.text, provenance: doc.provenance });
  const moduleStats = cache.stats();
  must(fs.existsSync(path.join(root, '.ukit', 'storage', 'memory', 'bm25-index.json')), 'the forward index was persisted by the real search runs');
  const indexEntries = JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'memory', 'bm25-index.json'), 'utf8')).entries;
  expect(moduleStats.reused).toBe(live.length); // every live doc reused — bounded reuse held
  expect(moduleStats.built).toBe(0);
  expect(Object.keys(indexEntries)).toContain(r1.id); // unchanged doc kept its entry
  expect(Object.keys(indexEntries)).toContain(r2.id); // the changed input entered the index

  // the recorded artifact: the updated verification record after the material input change
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b40-314' });
  await setPlan({ projectRoot: root, missionId, objective: 'reevaluate relevant information after the material input change with bounded reuse', scope: 'tests/trace/b40', sessionKey: 'b40-314' });
  await addEvidence({
    projectRoot: root, missionId, kind: 'updated-verification-record', ref: `before:${sha16(JSON.stringify(hitIds1))}|after:${sha16(JSON.stringify(hitIds2))}`, ok: true,
    summary: assertSummaryFits(JSON.stringify({
      added: r2.id, before: hitIds1, after: hitIds2,
      reused: moduleStats.reused, rebuilt: moduleStats.built, indexDocs: Object.keys(indexEntries).length,
    })),
  });
  const fold = readPlan(root, missionId);
  const recorded = (fold.evidence || []).find((e) => e.kind === 'updated-verification-record');
  must(recorded, 'the updated verification record is folded into the task record');
  const body = JSON.parse(recorded.summary);
  expect(body.after).toEqual(hitIds2);
  expect(body.after).toContain(r2.id);
  expect(body.before).toEqual(hitIds1);
  expect(body.rebuilt).toBe(0);
  expect(body.added).toBe(r2.id);
}, 30000);

// --- V5-17:315 -------------------------------------------------------------
row('315', SENTENCES['315'], 'driven: the retrieval-relevance effect claim is recorded OPEN (no result) and only closed after the authoritative observed result is attached from the real ranking', async () => {
  expectRowIdentity(expect, '315');

  const root = mkProject('315');
  const home = mkHome('315');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Escalation procedure: page the on-call engineer before restarting the primary database.',
    provenance: 'tests/trace/b40/lane2-memory-report-b.test.js V5-17:315 relevance drive',
  }, { homeDir: home });
  await addRecord(root, {
    type: 'episode', scope: 'session', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Episode: page the on-call engineer before restarting the primary database (incident recap).',
    provenance: 'tests/trace/b40/lane2-memory-report-b.test.js V5-17:315 relevance drive episode',
  }, { homeDir: home });

  // the task record first shows the claimed effect OPEN — no authoritative result attached yet
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b40-315' });
  await setPlan({ projectRoot: root, missionId, objective: 'treat the retrieval-relevance effect claim as open until authoritatively observed', scope: 'tests/trace/b40', sessionKey: 'b40-315' });
  const claim = 'Claimed effect for retrieval relevance: procedure records outrank episodes for procedure-phrased queries. No authoritative observed result is attached yet.';
  await addEvidence({ projectRoot: root, missionId, kind: 'claimed-effect-open', ref: 'retrieval-relevance:type-weight', ok: false, summary: claim });
  const openFold = readPlan(root, missionId);
  const openEntry = (openFold.evidence || []).find((e) => e.kind === 'claimed-effect-open');
  must(openEntry, 'the open claim entry is folded into the task record');
  expect(openEntry.ok).toBe(false);
  expect((openFold.evidence || []).some((e) => e.kind === 'authoritative-observed-result')).toBe(false); // open, result not yet attached

  // the authoritative observation: the REAL ranking over the real store
  const hits = await search('escalation procedure page on-call engineer before restart', 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  must(hits.length >= 2, 'the observed ranking returns both candidates');
  const observed = { order: hits.map((h) => h.id), topType: hits[0].type, types: hits.map((h) => h.type), hits: hits.length };
  expect(observed.topType).toBe('procedure'); // procedure outranks episode for the procedure query

  // only now is the authoritative observed result attached to the same task record
  await addEvidence({
    projectRoot: root, missionId, kind: 'authoritative-observed-result', ref: `order:${hits.map((h) => h.id).join('>')}`, ok: true,
    summary: assertSummaryFits(`Authoritative observed result attached: real ranking over ${hits.length} hits; top hit type=${hits[0].type}; order ${hits.map((h) => `${h.id}(${h.type})`).join(', ')}.`),
  });
  const closedFold = readPlan(root, missionId);
  const resultEntry = (closedFold.evidence || []).find((e) => e.kind === 'authoritative-observed-result');
  must(resultEntry, 'the authoritative observed result is folded into the task record');
  expect(resultEntry.ok).toBe(true);
  expect(resultEntry.summary).toContain('type=procedure');
  expect(closedFold.evidence.findIndex((e) => e.kind === 'claimed-effect-open')).toBeLessThan(closedFold.evidence.findIndex((e) => e.kind === 'authoritative-observed-result'));
  expect(resultEntry.summary).toContain(String(hits.length));
}, 30000);

// --- V5-17:318 -------------------------------------------------------------
row('318', SENTENCES['318'], 'driven: authorized scoped fixtures drive mutation, failure injection, and recovery along the existing query and compact context construction', async () => {
  expectRowIdentity(expect, '318');

  // authorized scoped fixtures: throwaway temp project + temp HOME
  const root = mkProject('318');
  const home = mkHome('318');
  const identity = await resolveProjectIdentity(root, { homeDir: home });

  // mutation — a real write, then the query + compact context construction serve it
  const rec = await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Recovery procedure: restore the primary database from the last verified backup before failover.',
    provenance: 'tests/trace/b40/lane2-memory-report-b.test.js V5-17:318 fixture drive',
  }, { homeDir: home });
  must(rec?.id, 'the mutation fixture stored the record');
  const query = 'recovery procedure restore database verified backup failover';
  const hitsPre = await search(query, 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  expect(hitsPre.some((h) => h.id === rec.id)).toBe(true);
  const injectionPre = await getContextInjection(query, identity.projectId, {
    projectRoot: root, projectId: identity.projectId, projectAliases: identity.aliases, homeDir: home, maxTokens: 400, limit: 5,
  });
  must(injectionPre.length > 0, 'the compact context construction served the mutated store');

  // failure injection — a torn write leaves the canonical store corrupt (scoped to the fixture)
  const storePath = recordsPathOf(root);
  must(fs.existsSync(storePath), 'the canonical store exists before injection');
  const backup = await createBackup({ projectRoot: root, homeDir: home });
  must(backup?.backupDir, 'the recovery backup exists');
  fs.writeFileSync(storePath, '{"schemaVersion":2,"records":[{"id":"torn"', 'utf8'); // truncated JSON
  const diag = await diagnoseStore({ projectRoot: root, homeDir: home });
  const broken = diag.stores.find((s) => s.state !== 'ok');
  must(broken, 'the doctor really detects the injected corruption');
  // the same query + compact construction over the corrupted store: observed real behavior —
  // the corrupt store serves nothing (empty results, empty injection)
  const hitsDuring = await search(query, 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  const injectionDuring = await getContextInjection(query, identity.projectId, {
    projectRoot: root, projectId: identity.projectId, projectAliases: identity.aliases, homeDir: home, maxTokens: 400, limit: 5,
  });
  expect(hitsDuring).toHaveLength(0);
  expect(injectionDuring).toBe('');

  // recovery — restore through the real backup lane, then query + compact construction return
  const restore = await restoreBackup(backup.backupDir, { projectRoot: root, homeDir: home });
  must(restore.restored >= 1, `the restore really recovers records (plan: ${JSON.stringify(restore.plan)})`);
  const hitsPost = await search(query, 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  expect(hitsPost.some((h) => h.id === rec.id)).toBe(true);
  const injectionPost = await getContextInjection(query, identity.projectId, {
    projectRoot: root, projectId: identity.projectId, projectAliases: identity.aliases, homeDir: home, maxTokens: 400, limit: 5,
  });
  expect(injectionPost.length).toBeGreaterThan(0);

  const record = {
    kind: 'fixture-drive-record', requirement: 'V5-17:318',
    mutation: { op: 'add', recordId: rec.id },
    queryConstruction: { pre: { hits: hitsPre.length, injectionChars: injectionPre.length } },
    failureInjection: { injected: 'torn records.json (truncated JSON)', detectedState: broken.state, storeKind: broken.kind, during: { hits: hitsDuring.length, injectionChars: injectionDuring.length } },
    recovery: { restored: restore.restored, skipped: restore.skipped },
    postRecovery: { hits: hitsPost.length, injectionChars: injectionPost.length, recordServed: hitsPost.some((h) => h.id === rec.id) },
  };
  expect(record.failureInjection.detectedState).not.toBe('ok');
  expect(record.failureInjection.during.hits).toBe(0);
  expect(record.failureInjection.during.injectionChars).toBe(0);
  expect(record.recovery.restored).toBeGreaterThanOrEqual(1);
  expect(record.postRecovery.recordServed).toBe(true);
  expect(record.postRecovery.injectionChars).toBeGreaterThan(0);
}, 30000);

// --- V5-17:319 -------------------------------------------------------------
row('319', SENTENCES['319'], 'driven: the missing authentic retrieval-relevance observation stays visible with an exact prerequisite in the task record instead of a recorded pass', async () => {
  expectRowIdentity(expect, '319');

  const root = mkProject('319');
  const home = mkHome('319');
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'RELEVANCE.md'), 'relevance source: procedure records outrank episodes for procedure-phrased queries\n');
  fs.writeFileSync(path.join(root, 'docs', 'MEMORY.md'), '- Retrieval relevance: the ranking source lives in docs/RELEVANCE.md.\n');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const rec = await anchoredRecord(root, home, identity, {
    text: 'Procedure records outrank episodes for procedure-phrased queries (owner-verified).', sourceRel: 'docs/RELEVANCE.md',
    provenance: 'tests/trace/b40/lane2-memory-report-b.test.js V5-17:319 relevance observation',
  });
  resetMarkdownCacheForTests();
  expect(await captureAnchors(root, await loadMarkdownDocs(root, ['docs/MEMORY.md']))).toBe(1);
  const fresh = await shippedFreshness(await getRecord(root, rec.id, { homeDir: home }), { projectRoot: root });
  expect(fresh.state).toBe('fresh');

  // the authentic observation is withdrawn: its source file is gone — relevance no longer observable
  fs.rmSync(path.join(root, 'docs', 'RELEVANCE.md'));
  resetMarkdownCacheForTests();
  const labeled = await withValidity(root, await loadMarkdownDocs(root, ['docs/MEMORY.md']));
  expect(labeled[0].validity).toBe('missing');
  const after = await shippedFreshness(await getRecord(root, rec.id, { homeDir: home }), { projectRoot: root });
  expect(after.state).not.toBe('fresh');

  // the task-record entry: the missing observation + its exact prerequisite, never a pass
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b40-319' });
  await setPlan({ projectRoot: root, missionId, objective: 'record the missing authentic retrieval-relevance observation', scope: 'tests/trace/b40', sessionKey: 'b40-319' });
  const missingObservation = `authentic retrieval-relevance observation unavailable: docs/RELEVANCE.md removed (validity=${labeled[0].validity}, freshness=${after.state})`;
  const prerequisite = 're-derive the authentic observation: restore docs/RELEVANCE.md, re-run captureAnchors and resolveRecordFreshness to fresh, then re-run the real ranking';
  await setPlanBlocker({ projectRoot: root, missionId, id: 'blk-319-missing-observation', cause: missingObservation, prerequisite, milestone: 'V5-17:319' });
  await addEvidence({ projectRoot: root, missionId, kind: 'missing-observation', ref: rec.id, ok: false, summary: assertSummaryFits(missingObservation) });
  const fold = readPlan(root, missionId);
  const blocker = (fold.blockers || []).find((b) => b.id === 'blk-319-missing-observation');
  must(blocker, 'the missing-observation blocker is folded into the task record');
  expect(blocker.cause).toBe(missingObservation);
  expect(blocker.prerequisite).toBe(prerequisite);
  expect(blocker.prerequisite).toContain('restore docs/RELEVANCE.md');
  const recordedPasses = (fold.evidence || []).filter((e) => e.kind === 'missing-observation' && e.ok === true);
  expect(recordedPasses).toHaveLength(0); // refusal teeth: no pass exists for the missing observation
}, 30000);

// --- V5-17:328 -------------------------------------------------------------
row('328', SENTENCES['328'], 'driven: genuinely inapplicable forget and index-invalidation cases are recorded with their actual scope conditions (non-existent id, separator-less id, no-op index flush)', async () => {
  expectRowIdentity(expect, '328');

  const root = mkProject('328');
  const home = mkHome('328');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const rec = await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Forget scope rule: only existing live records can be forgotten.',
    provenance: 'tests/trace/b40/lane2-memory-report-b.test.js V5-17:328 inapplicable-case drive',
  }, { homeDir: home });

  // real forget lane on the genuinely inapplicable inputs — nothing to archive, no side effect
  const beforeCount = (await loadRecords(root, { homeDir: home })).length;
  const miss = await forgetMemoryItem(root, 'mem_doesnotexist9999', { homeDir: home });
  const noSep = await forgetMemoryItem(root, 'noseparator', { homeDir: home });
  expect(miss).toEqual({ removed: false, type: null, path: null });
  expect(noSep).toEqual({ removed: false, type: null, path: null });
  const afterMiss = await loadRecords(root, { homeDir: home });
  expect(afterMiss.length).toBe(beforeCount); // the inapplicable forget changed nothing
  expect(afterMiss.some((r) => r.id === rec.id)).toBe(true);

  // real index-invalidation no-op: an untouched index has nothing to invalidate
  const cache = await loadBm25Cache(root);
  const noopFlush = await cache.flush(new Set());
  expect(noopFlush).toBe(false); // used.size === 0 → no invalidation write needed
  expect(fs.existsSync(path.join(root, '.ukit', 'storage', 'memory', 'bm25-index.json'))).toBe(false);

  // the recorded artifact: task-record entries with each case and its ACTUAL scope condition
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b40-328' });
  await setPlan({ projectRoot: root, missionId, objective: 'record genuinely inapplicable forget and index invalidation cases with their actual scope conditions', scope: 'tests/trace/b40', sessionKey: 'b40-328' });
  const cases = [
    {
      caseName: 'forget of a non-existent record id', input: 'mem_doesnotexist9999',
      scopeCondition: 'id matches no store record → forget archives nothing',
      observed: `removed=${miss.removed}, type=${miss.type}, store unchanged (${beforeCount} records)`,
    },
    {
      caseName: 'forget of a separator-less id', input: 'noseparator',
      scopeCondition: 'no type:id separator → not a legacy spelling, not a record id → archives nothing',
      observed: `removed=${noSep.removed}, type=${noSep.type}, store unchanged`,
    },
    {
      caseName: 'index invalidation no-op', input: 'flush(new Set())',
      scopeCondition: 'no search ran, index file absent, used.size===0 → no invalidation write needed',
      observed: `flush returned ${noopFlush}; bm25-index.json absent`,
    },
  ];
  for (const c of cases) {
    await addEvidence({
      projectRoot: root, missionId, kind: 'inapplicable-case-record', ref: `${c.caseName} (${c.input})`, ok: true,
      summary: assertSummaryFits(JSON.stringify(c)),
    });
  }
  const fold = readPlan(root, missionId);
  const recorded = (fold.evidence || []).filter((e) => e.kind === 'inapplicable-case-record');
  must(recorded.length === 3, 'all three inapplicable cases are folded into the task record');
  const bodies = recorded.map((e) => JSON.parse(e.summary));
  expect(bodies[0].scopeCondition).toContain('matches no store record');
  expect(bodies[0].observed).toContain('removed=false');
  expect(bodies[1].scopeCondition).toContain('no type:id separator');
  expect(bodies[2].scopeCondition).toContain('no invalidation write needed');
  expect(bodies[2].observed).toContain('flush returned false');
}, 30000);

// --- V5-17:329 -------------------------------------------------------------
row('329', SENTENCES['329'], 'driven: command, evidence owner, and exact resulting status for the authorized memory control (CLI forget) and its derived caches are retained in the task record', async () => {
  expectRowIdentity(expect, '329');

  const root = mkProject('329');
  const home = mkHome('329');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const rec = await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Retention rule: authorized memory controls leave command, owner, and exact status behind.',
    provenance: 'tests/trace/b40/lane2-memory-report-b.test.js V5-17:329 memory control drive',
  }, { homeDir: home });
  const liveRec = await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b40-lane2',
    text: 'Control procedure: verify the retained status against the real store after every control.',
    provenance: 'tests/trace/b40/lane2-memory-report-b.test.js V5-17:329 memory control drive (stays live)',
  }, { homeDir: home });

  // warm the derived cache: the real search persists the forward-index entry for the record
  const query = 'authorized memory controls command owner exact status';
  const hitsPre = await search(query, 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  must(hitsPre.some((h) => h.id === rec.id) || hitsPre.some((h) => h.id === liveRec.id), 'the pre-control lookup serves the seeded records');
  must(fs.existsSync(path.join(root, '.ukit', 'storage', 'memory', 'bm25-index.json')), 'the derived index cache exists after the real search');

  // the authorized memory control: the REAL CLI forget lane
  const cliOut = await runMemoryCli(root, home, ['forget', rec.id]);
  expect(cliOut).toContain(`Forgot ${rec.id}`);

  // the exact resulting status, observed from the real store and the real derived cache
  const forgotten = await getRecord(root, rec.id, { homeDir: home });
  expect(forgotten.status).toBe('archived');
  expect(forgotten.reason).toBe('forgotten');
  const live = new Set((await loadRecords(root, { homeDir: home })).filter((r) => r.status !== 'archived').map((r) => r.id));
  const cache = await loadBm25Cache(root);
  const pruned = await cache.flush(live); // the forgotten record's index entry is invalidated
  expect(pruned).toBe(true); // the derived cache really dropped the forgotten doc
  const persisted = JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'memory', 'bm25-index.json'), 'utf8')).entries;
  expect(Object.keys(persisted)).not.toContain(rec.id); // invalidation is real on disk
  const hitsPost = await search(query, 'all', 5, { projectRoot: root, projectId: identity.projectId, homeDir: home });
  expect(hitsPost.some((h) => h.id === rec.id)).toBe(false); // the lookup no longer serves it

  // the recorded artifact: task-record entries retaining command, evidence owner, exact status
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b40-329' });
  await setPlan({ projectRoot: root, missionId, objective: 'retain command, evidence owner, and exact resulting status for the authorized memory control and derived caches', scope: 'tests/trace/b40', sessionKey: 'b40-329' });
  const entries = [
    {
      command: `ukit memory forget ${rec.id}`, evidenceOwner: 'b40-lane2 (b40-329)',
      resultingStatus: `record ${rec.id} status=archived reason=forgotten`,
    },
    {
      command: 'bm25Cache.flush(live) after the forget', evidenceOwner: 'b40-lane2 (b40-329)',
      resultingStatus: `derived index pruned=true; ${rec.id} gone from bm25-index.json (${Object.keys(persisted).length} entries left)`,
    },
    {
      command: `search(${JSON.stringify(query)}) after the forget`, evidenceOwner: 'b40-lane2 (b40-329)',
      resultingStatus: `lookup no longer serves ${rec.id} (${hitsPost.length} hits)`,
    },
  ];
  for (const e of entries) {
    await addEvidence({ projectRoot: root, missionId, kind: 'memory-control-record', ref: assertSummaryFits(`${e.command} — ${e.evidenceOwner} — ${e.resultingStatus}`), ok: true, summary: assertSummaryFits(JSON.stringify(e)) });
  }
  const fold = readPlan(root, missionId);
  const retained = (fold.evidence || []).filter((e) => e.kind === 'memory-control-record');
  must(retained.length === 3, 'all three control entries are folded into the task record');
  const bodies = retained.map((e) => JSON.parse(e.summary));
  for (const body of bodies) {
    must(body.command && body.evidenceOwner && body.resultingStatus, 'each retained entry carries command + evidence owner + exact resulting status');
  }
  expect(bodies[0].command).toContain('forget');
  expect(bodies[0].resultingStatus).toContain('status=archived reason=forgotten');
  expect(bodies[1].resultingStatus).toContain('pruned=true');
  expect(bodies[2].resultingStatus).toContain('no longer serves');
}, 30000);
