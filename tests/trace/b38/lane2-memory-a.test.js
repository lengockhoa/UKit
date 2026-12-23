// @test-size medium
// b38 Lane 2, file 1/2 — V5-17 memory recorded evidence artifacts (class=report).
// Rows 041, 054, 061, 081, 098, 101, 115, 121, 128 (9 driving cases).
//
// Every case drives the REAL memory surfaces over throwaway temp roots/homes and records the
// evidence artifact the master sentence names (report class): baselines are built from real
// store bytes, real CLI output, real retrieval hits and real child-session continuations —
// never invented values. Identity + flip-safe gap ties come from helpers-lane2.js.
import { expect, it, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { addRecord, getRecord, updateRecord } from '../../../src/core/memory/storeV2.js';
import { search, getContextInjection } from '../../../src/core/memory/retrieval.js';
import { resolveProjectIdentity } from '../../../src/core/memory/projectIdentity.js';
import { forgetMemoryItem } from '../../../src/core/memory/store.js';
import { fileFingerprint } from '../../../src/core/memory/memoryFreshness.js';
import { bm25IndexPath } from '../../../src/core/memory/bm25Cache.js';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { setPlan, recordDecision, readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { resolveRecordFreshness as shippedFreshness } from '../../../template_project/.claude/ukit/runtime/memory-freshness.mjs';

import {
  MEMORY_CONFIG, ROOT, expectRowIdentity, mkHome, mkProject, mkTmp, must,
  recordsPathOf, runMemoryCli, runNodeChild, teardownAll, title,
} from './helpers-lane2.js';

afterEach(teardownAll);

const searchIn = (root, home, id, query, { limit = 10 } = {}) => search(query, 'all', limit, {
  projectRoot: root, projectId: id.projectId, projectAliases: id.aliases, homeDir: home,
});

it(title('041', 'driven: real memory v2 lanes over a temp-HOME store record the ownership-and-source baseline (canonical storage, writer, reader fields)'), async () => {
  expectRowIdentity(expect, '041');
  const home = mkHome('041');
  const root = mkProject('041');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const src = path.join(root, 'NOTES.md');
  fs.writeFileSync(src, 'the walrus rounding rule is authoritative for invoices\n');
  const fp = await fileFingerprint(src);
  const rec = await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b38-lane2',
    text: 'Invoices use the walrus rounding rule (authoritative).',
    provenance: 'tests/trace/b38/lane2-memory-a.test.js V5-17:041 ownership baseline',
    evidence: [{ kind: 'file', locator: 'NOTES.md', observed_at: 1, fingerprint: fp, trust_tier: 'verified' }],
  }, { homeDir: home });
  must(rec?.id, 'addRecord returned a record with an id');

  // canonical storage: the v2 records.json document really holds the record
  const storePath = recordsPathOf(root);
  must(fs.existsSync(storePath), 'v2 records.json written at the canonical location');
  const doc = JSON.parse(fs.readFileSync(storePath, 'utf8'));
  expect(doc.schemaVersion).toBe(2);
  expect(doc.records.some((r) => r.id === rec.id)).toBe(true);

  // writer fields survive the round trip through the real read path
  const read = await getRecord(root, rec.id, { homeDir: home });
  expect(read.text).toBe(rec.text);
  expect(read.type).toBe('procedure');
  expect(read.created_by).toBe('b38-lane2');
  expect(read.evidence[0].fingerprint).toBe(fp);
  expect(read.revision).toBe(1);
  expect(read.status).toBe('active');

  // retrieval path: the same canonical store answers a real query
  const hits = await searchIn(root, home, identity, 'walrus rounding invoices');
  expect(hits.some((h) => h.id === rec.id)).toBe(true);

  // the real CLI lanes read the same canonical store (one store, many lanes)
  const listed = await runMemoryCli(root, home, ['v2', 'list']);
  expect(listed).toContain(rec.id);
  expect(listed).toContain('procedure');
  const shownRec = JSON.parse(await runMemoryCli(root, home, ['v2', 'show', rec.id]));
  expect(shownRec.id).toBe(rec.id);
  expect(shownRec.text).toBe(rec.text);

  // the recorded baseline artifact the row names — current implementation + expected effect
  const baseline = {
    kind: 'memory-ownership-baseline', requirement: 'V5-17:041',
    canonicalStorage: { file: path.relative(root, storePath), schemaVersion: doc.schemaVersion, records: doc.records.length },
    writer: { entry: 'src/core/memory/storeV2.js addRecord -> mutateMemory op:add', fields: ['id', 'type', 'text', 'created_by', 'evidence', 'revision', 'status'] },
    reader: { entry: 'src/core/memory/storeV2.js getRecord/loadRecords + src/core/memory/retrieval.js search', fields: ['text', 'type', 'created_by', 'evidence[].fingerprint', 'revision', 'status'] },
    expectedEffect: 'one canonical v2 store answers the domain API, the BM25 retrieval lane and the CLI lanes identically',
    observed: { apiHit: true, retrievalHit: true, cliListHit: true, cliShowHit: true },
  };
  expect(baseline.observed).toEqual({ apiHit: true, retrievalHit: true, cliListHit: true, cliShowHit: true });
  expect(baseline.canonicalStorage.records).toBe(1);
}, 30000);

it(title('054', 'driven: the ownership record carries store fingerprint + revision + provenance; a fresh node session continues from current state'), async () => {
  expectRowIdentity(expect, '054');
  const home = mkHome('054');
  const root = mkProject('054');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const src = path.join(root, 'DECISION.md');
  fs.writeFileSync(src, 'quokka queue for exports: ordering guarantee\n');
  const rec = await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b38-lane2',
    text: 'Use quokka queue for exports (ordering).',
    provenance: 'tests/trace/b38/lane2-memory-a.test.js V5-17:054 exact-evidence bundle',
    evidence: [{ kind: 'file', locator: 'DECISION.md', observed_at: Date.now(), fingerprint: await fileFingerprint(src), trust_tier: 'verified' }],
  }, { homeDir: home });

  // the exact evidence bundle: source fingerprint, revision, provenance, store fingerprint
  const storeFingerprint = createHash('sha256').update(fs.readFileSync(recordsPathOf(root))).digest('hex');
  const bundle = {
    recordId: rec.id,
    sourceFingerprint: rec.evidence[0].fingerprint,
    revision: rec.revision,
    provenance: rec.provenance,
    storeFingerprint,
  };
  expect(bundle.sourceFingerprint).toBe(await fileFingerprint(src)); // re-derivable from disk
  expect(bundle.revision).toBe(1);
  expect(String(bundle.provenance)).toContain('V5-17:054');

  // ANOTHER authorized session: a fresh node process continues from CURRENT state through the
  // real read path (storeV2.getRecord + retrieval.search) and reproduces the exact evidence.
  const child = runNodeChild(`
    (async () => {
      const { getRecord } = await import(${JSON.stringify(new URL('../../../src/core/memory/storeV2.js', import.meta.url).href)});
      const { search } = await import(${JSON.stringify(new URL('../../../src/core/memory/retrieval.js', import.meta.url).href)});
      const root = process.env.B38_ROOT, home = process.env.B38_HOME;
      const rec = await getRecord(root, process.env.B38_ID, { homeDir: home });
      const hits = await search('quokka queue exports', 'all', 5, { projectRoot: root, projectId: process.env.B38_PID, projectAliases: JSON.parse(process.env.B38_ALIASES), homeDir: home });
      process.stdout.write(JSON.stringify({
        found: Boolean(rec), text: rec?.text ?? null, revision: rec?.revision ?? null,
        provenance: rec?.provenance ?? null, evidenceFingerprint: rec?.evidence?.[0]?.fingerprint ?? null,
        topHitId: hits[0]?.id ?? null,
      }));
    })().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
  `, { B38_ROOT: root, B38_HOME: home, B38_ID: rec.id, B38_PID: identity.projectId, B38_ALIASES: JSON.stringify(identity.aliases) });
  expect(child.found).toBe(true);
  expect(child.text).toBe(rec.text);
  expect(child.provenance).toBe(bundle.provenance);
  expect(child.evidenceFingerprint).toBe(bundle.sourceFingerprint);
  expect(child.topHitId).toBe(rec.id);

  // persisted handoff state: the store document itself carries the bundle for the next session
  const persistedRec = JSON.parse(fs.readFileSync(recordsPathOf(root), 'utf8')).records.find((r) => r.id === rec.id);
  expect(persistedRec.provenance).toContain('V5-17:054');
  expect(persistedRec.revision).toBe(bundle.revision);
}, 30000);

it(title('061', 'driven: same project moved keeps its identity; a real git clone is denied and leaves the original store untouched'), async () => {
  expectRowIdentity(expect, '061');
  const home = mkHome('061');
  const base = path.join(mkTmp('061'), 'probe');
  fs.mkdirSync(path.join(base, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(base, 'package.json'), JSON.stringify({ name: 'identity-probe' }));
  fs.writeFileSync(path.join(base, '.ukit', 'storage', 'config.json'), JSON.stringify(MEMORY_CONFIG));
  const git = (...args) => execFileSync('git', ['-C', base, ...args], { encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 'b38@example.invalid');
  git('config', 'user.name', 'b38 lane2');
  fs.writeFileSync(path.join(base, 'A.md'), 'identity source file\n');
  git('add', '.');
  git('commit', '-q', '-m', 'identity probe seed');

  const idA = await resolveProjectIdentity(base, { homeDir: home, mint: true });
  must(idA.projectId, 'project A minted an identity');
  const recA = await addRecord(base, {
    type: 'procedure', scope: 'repo', projectId: idA.projectId, createdBy: 'b38-lane2',
    text: 'Moved projects keep their memory identity.',
  }, { homeDir: home });
  const storeBefore = fs.readFileSync(recordsPathOf(base));

  // MOVE (supported relocation): the same project renamed to a new path rebinds its identity
  const moved = `${base}-moved`;
  fs.renameSync(base, moved);
  const idB = await resolveProjectIdentity(moved, { homeDir: home, mint: true });
  expect(idB.projectId).toBe(idA.projectId);
  expect(idB.source).toBe('registry'); // the repo-local stamp + alias rebind, not a fresh mint
  expect(fs.readFileSync(recordsPathOf(moved)).equals(storeBefore)).toBe(true);

  // CLONE (a real git clone): identity is denied for the copy; the original stays untouched
  const cloneDir = `${moved}-clone`;
  execFileSync('git', ['clone', '-q', moved, cloneDir], { encoding: 'utf8' });
  const idC = await resolveProjectIdentity(cloneDir, { homeDir: home, mint: true });
  expect(idC.projectId).toBeNull();
  expect(idC.source).toBe('alias');
  expect(idC.ambiguous).toBe(true);
  expect(fs.readFileSync(recordsPathOf(moved)).equals(storeBefore)).toBe(true);

  // the recorded per-case binding
  const record = {
    kind: 'project-move-clone-baseline', requirement: 'V5-17:061',
    moved: { projectId: idB.projectId, source: idB.source, sameIdentity: idB.projectId === idA.projectId, storeFollowedProject: true },
    cloned: { source: idC.source, ambiguous: idC.ambiguous, identityDenied: idC.projectId === null, originalStoreUntouched: true },
    originalRecordStillResolvable: recA.id,
  };
  expect(record.moved.sameIdentity).toBe(true);
  expect(record.cloned.identityDenied).toBe(true);
}, 30000);

it(title('081', 'driven: the shipped freshness runtime over real store writes records the supersession/source-version/owner-direction baseline'), async () => {
  expectRowIdentity(expect, '081');
  const home = mkHome('081');
  const root = mkProject('081');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const src = path.join(root, 'RULE.md');
  fs.writeFileSync(src, 'freshness baseline source v1\n');
  const base = await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b38-lane2',
    text: 'Baseline decision: cache revalidation follows the source fingerprint.',
    provenance: 'V5-17:081 freshness baseline',
    evidence: [{ kind: 'file', locator: 'RULE.md', observed_at: 1, fingerprint: await fileFingerprint(src), trust_tier: 'verified' }],
  }, { homeDir: home });
  const candidate = await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b38-lane2',
    text: 'Superseding decision: revalidation follows the source fingerprint and the revision.',
    provenance: 'V5-17:081 superseding candidate',
  }, { homeDir: home });

  // precedence recorded on the store through the real update path (supersession)
  await updateRecord(root, base.id, { status: 'archived', superseded_by: candidate.id, reason: 'superseded' }, { homeDir: home });
  const archived = await getRecord(root, base.id, { homeDir: home });
  expect(archived.superseded_by).toBe(candidate.id);
  expect(archived.reason).toBe('superseded');
  expect(archived.revision).toBe(2); // source version bumped by the real change

  // the SHIPPED runtime resolver (.claude/ukit/runtime/memory-freshness.mjs) over real store writes
  const fresh = await shippedFreshness({ ...archived, status: 'active', superseded_by: null, reason: null }, { projectRoot: root });
  expect(fresh.state).toBe('fresh');
  fs.writeFileSync(src, 'freshness baseline source v2 — changed\n');
  const stale = await shippedFreshness({ ...archived, status: 'active', superseded_by: null, reason: null }, { projectRoot: root });
  expect(stale.state).toBe('stale');
  const unknown = await shippedFreshness(
    { id: 'r-x', type: 'decision', evidence: [{ kind: 'command', locator: 'abc1234', observed_at: 1 }] },
    { projectRoot: root },
  );
  expect(unknown.state).toBe('unknown');
  expect(unknown.detail).toBe('watermark-missing');

  // owner direction: a verified record governs; superseded text does not answer anymore
  const hits = await searchIn(root, home, identity, 'superseding decision revalidation revision');
  const hit = hits.find((h) => h.id === candidate.id);
  must(hit, 'the superseding record is retrievable');
  expect(hit.trustTier).toBe('verified');
  expect(hit.authority).toBe('governing');

  const baseline = {
    kind: 'freshness-precedence-baseline', requirement: 'V5-17:081',
    runtime: '.claude/ukit/runtime/memory-freshness.mjs resolveRecordFreshness',
    freshness: { fresh: fresh.state, stale: stale.state, unknown: unknown.state, unknownDetail: unknown.detail },
    supersession: { archivedId: base.id, supersededBy: archived.superseded_by, reason: archived.reason },
    sourceVersion: { revisionAfterChange: archived.revision },
    ownerDirection: { trustTier: hit.trustTier, authority: hit.authority },
  };
  expect(baseline.freshness).toEqual({ fresh: 'fresh', stale: 'stale', unknown: 'unknown', unknownDetail: 'watermark-missing' });
  expect(baseline.supersession.supersededBy).toBe(candidate.id);
}, 30000);

it(title('098', 'driven: a real freshness/precedence change through the runtime surface; the change record retains requirement + scope references'), async () => {
  expectRowIdentity(expect, '098');
  const home = mkHome('098');
  const root = mkProject('098');
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b38' });
  await setPlan({ projectRoot: root, missionId, objective: 'b38 lane-2 freshness/precedence change', scope: 'tests/trace/b38/lane2-memory-a.test.js', sessionKey: 'b38' });
  const decision = {
    id: 'dec-098-1',
    decision: 'Bump the source version and record supersession precedence on the freshness baseline record',
    scope: 'src/core/memory/memoryFreshness.js + src/core/memory/storeV2.js updateRecord',
    reqId: 'V5-17:098',
    taskId: 'b38-lane2-098',
  };
  await recordDecision({ projectRoot: root, missionId, ...decision, sessionKey: 'b38' });

  // the real surface change: source version (revision) + precedence (superseded_by) on a real record
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const rec = await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b38-lane2',
    text: 'pre-change text', provenance: 'V5-17:098 change drive',
  }, { homeDir: home });
  const superseder = await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b38-lane2',
    text: 'the superseding owner direction', provenance: 'V5-17:098 change drive',
  }, { homeDir: home });
  const changed = await updateRecord(root, rec.id, {
    text: 'post-change text', superseded_by: superseder.id, reason: 'superseded',
  }, { homeDir: home });
  expect(changed.revision).toBe(2);
  expect(changed.superseded_by).toBe(superseder.id);

  // the change record retains the explicit requirement + scope references byte-for-byte
  const st = readPlan(root, missionId);
  const recorded = (st.decisions || []).find((d) => d.id === decision.id);
  must(recorded, 'the decision event survives in the plan fold');
  expect(recorded.reqId).toBe('V5-17:098');
  expect(recorded.scope).toBe(decision.scope);
  expect(recorded.decision).toBe(decision.decision);
  expect(recorded.taskId).toBe(decision.taskId);
}, 30000);

it(title('101', 'driven: the real query + compact-context construction over a seeded corpus records the retrieval-relevance baseline'), async () => {
  expectRowIdentity(expect, '101');
  const home = mkHome('101');
  const root = mkProject('101');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const corpus = [
    ['procedure', 'Deploy the billing service through the quokka queue for ordered exports.'],
    ['project_rule', 'Invoice totals use the walrus rounding rule; refunds skip it.'],
    ['episode', 'Migrated the walrus rounding helper into billing/export.js today.'],
    ['procedure', 'The pricing cache revalidates on every deploy of the service.'],
    ['project_rule', 'All external HTTP calls carry the standard retry budget.'],
  ];
  const ids = [];
  for (const [type, text] of corpus) {
    const rec = await addRecord(root, { type, scope: 'repo', projectId: identity.projectId, createdBy: 'b38-lane2', text, provenance: 'V5-17:101 corpus seed' }, { homeDir: home });
    ids.push(rec.id);
  }

  const queries = [
    ['walrus rounding rule refunds', 1],
    ['quokka queue ordered exports billing', 0],
    ['pricing cache revalidates deploy', 3],
  ];
  const relevance = [];
  for (const [query, wantIdx] of queries) {
    const hits = await searchIn(root, home, identity, query, { limit: 5 });
    must(hits.length > 0, `query "${query}" returns hits`);
    expect(hits[0].id).toBe(ids[wantIdx]); // the relevant record is the top hit
    relevance.push({ query, topId: hits[0].id, topScore: hits[0].relevanceScore, matched: corpus[wantIdx][1] });
  }

  // compact context construction over the same corpus
  const injection = await getContextInjection(
    'prepare the invoice refund flow for the billing service',
    identity.projectId,
    { projectRoot: root, projectId: identity.projectId, projectAliases: identity.aliases, homeDir: home, maxTokens: 400, limit: 5 },
  );
  must(typeof injection === 'string' && injection.length > 0, 'getContextInjection produced a compact context');
  expect(injection).toContain('walrus rounding rule');

  const baseline = {
    kind: 'retrieval-relevance-baseline', requirement: 'V5-17:101',
    corpusSize: corpus.length,
    perQuery: relevance,
    compactContext: { entry: 'src/core/memory/retrieval.js getContextInjection', chars: injection.length, carriesRelevantText: injection.includes('walrus rounding rule') },
  };
  expect(baseline.perQuery).toHaveLength(3);
  expect(baseline.compactContext.carriesRelevantText).toBe(true);
}, 30000);

it(title('115', 'driven: corpus fingerprint + query set + scores recorded; a fresh node session reproduces the same retrieval from current state'), async () => {
  expectRowIdentity(expect, '115');
  const home = mkHome('115');
  const root = mkProject('115');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const corpus = [
    'Invoice totals use the walrus rounding rule; refunds skip it.',
    'Deploy the billing service through the quokka queue for ordered exports.',
    'The pricing cache revalidates on every deploy of the service.',
  ];
  for (const text of corpus) {
    await addRecord(root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b38-lane2', text, provenance: 'V5-17:115 corpus seed' }, { homeDir: home });
  }
  const querySet = ['walrus rounding refunds', 'quokka queue ordered exports'];
  const run = async () => {
    const out = [];
    for (const q of querySet) {
      const hits = await searchIn(root, home, identity, q, { limit: 5 });
      out.push(hits.map((h) => ({ id: h.id, score: h.relevanceScore })));
    }
    return out;
  };
  const parentRun = await run();
  must(parentRun.every((perQuery) => perQuery.length > 0), 'both queries retrieve hits in this session');

  const corpusFingerprint = createHash('sha256').update(fs.readFileSync(recordsPathOf(root))).digest('hex');

  // another authorized session: a fresh node process over CURRENT state reproduces the scores
  const child = runNodeChild(`
    (async () => {
      const { createHash } = require('node:crypto');
      const fs = require('node:fs');
      const { search } = await import(${JSON.stringify(new URL('../../../src/core/memory/retrieval.js', import.meta.url).href)});
      const root = process.env.B38_ROOT, home = process.env.B38_HOME;
      const querySet = JSON.parse(process.env.B38_QUERIES);
      const hits = [];
      for (const q of querySet) {
        const res = await search(q, 'all', 5, { projectRoot: root, projectId: process.env.B38_PID, projectAliases: JSON.parse(process.env.B38_ALIASES), homeDir: home });
        hits.push(res.map((h) => ({ id: h.id, score: h.relevanceScore })));
      }
      const fingerprint = createHash('sha256').update(fs.readFileSync(root + '/.ukit/storage/memory/v2/records.json')).digest('hex');
      process.stdout.write(JSON.stringify({ hits, fingerprint }));
    })().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
  `, { B38_ROOT: root, B38_HOME: home, B38_QUERIES: JSON.stringify(querySet), B38_PID: identity.projectId, B38_ALIASES: JSON.stringify(identity.aliases) });
  expect(child.fingerprint).toBe(corpusFingerprint);
  expect(child.hits).toEqual(parentRun);

  const record = {
    kind: 'retrieval-evidence-record', requirement: 'V5-17:115',
    corpusFingerprint, querySet, scores: parentRun,
    continuedByFreshSession: child.hits.length === querySet.length && child.fingerprint === corpusFingerprint,
  };
  expect(record.continuedByFreshSession).toBe(true);
  expect(Object.keys(record)).toEqual(expect.arrayContaining(['corpusFingerprint', 'querySet', 'scores']));
}, 30000);

it(title('121', 'driven: authorized forget through the real memory command; derived-cache invalidation observed and recorded'), async () => {
  expectRowIdentity(expect, '121');
  const home = mkHome('121');
  const root = mkProject('121');
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const keep = await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b38-lane2',
    text: 'Keep: the walrus rounding rule governs invoices.', provenance: 'V5-17:121 keep',
  }, { homeDir: home });
  const gone = await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b38-lane2',
    text: 'Deprecated: the lava queue must not be used anymore.', provenance: 'V5-17:121 forget target',
  }, { homeDir: home });

  // the first real query builds the derived BM25 index containing both docs
  await searchIn(root, home, identity, 'walrus lava queue');
  const idxPath = bm25IndexPath(root);
  must(fs.existsSync(idxPath), 'bm25-index.json derived index written');
  const idxBefore = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
  expect(Object.keys(idxBefore.entries).sort()).toEqual([keep.id, gone.id].sort());

  // authorized forget through the REAL memory command lane
  const out = await runMemoryCli(root, home, ['forget', gone.id]);
  expect(out).toContain(`Forgot ${gone.id}`);
  const forgotten = await getRecord(root, gone.id, { homeDir: home });
  expect(forgotten.status).toBe('archived');
  expect(forgotten.reason).toBe('forgotten');

  // derived-cache invalidation observed: the forgotten doc's entry leaves the index
  await searchIn(root, home, identity, 'walrus lava queue');
  const idxAfter = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
  expect(idxAfter.entries[gone.id]).toBeUndefined();
  expect(idxAfter.entries[keep.id]).toBeDefined();
  const afterForget = await searchIn(root, home, identity, 'deprecated lava queue', { limit: 5 });
  expect(afterForget.some((h) => h.id === gone.id)).toBe(false);

  const record = {
    kind: 'forget-invalidation-baseline', requirement: 'V5-17:121',
    authorizedForget: { id: gone.id, via: 'ukit memory forget (runMemory)', status: forgotten.status, reason: forgotten.reason },
    derivedCache: {
      file: path.relative(root, idxPath),
      before: Object.keys(idxBefore.entries).sort(),
      after: Object.keys(idxAfter.entries).sort(),
      invalidated: [gone.id],
    },
  };
  expect(record.derivedCache.invalidated).toEqual([gone.id]);
  expect(record.derivedCache.after).toEqual([keep.id]);
}, 30000);

it(title('128', 'driven: a real authorized-control/cache change through the runtime surface; the change record retains requirement + scope references'), async () => {
  expectRowIdentity(expect, '128');
  const home = mkHome('128');
  const root = mkProject('128');
  const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b38' });
  await setPlan({ projectRoot: root, missionId, objective: 'b38 lane-2 authorized-control change', scope: 'tests/trace/b38/lane2-memory-a.test.js', sessionKey: 'b38' });
  const decision = {
    id: 'dec-128-1',
    decision: 'Archive the deprecated queue record through forgetMemoryItem and let the derived index flush drop it',
    scope: 'src/core/memory/store.js forgetMemoryItem + src/core/memory/bm25Cache.js flush',
    reqId: 'V5-17:128',
    taskId: 'b38-lane2-128',
  };
  await recordDecision({ projectRoot: root, missionId, ...decision, sessionKey: 'b38' });

  // the real change: authorized control (forget) + derived-cache update
  const identity = await resolveProjectIdentity(root, { homeDir: home });
  const keep = await addRecord(root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'b38-lane2',
    text: 'Keep: the retry budget governs external calls.', provenance: 'V5-17:128 keep',
  }, { homeDir: home });
  const gone = await addRecord(root, {
    type: 'procedure', scope: 'repo', projectId: identity.projectId, createdBy: 'b38-lane2',
    text: 'Deprecated: the lava queue must not be used anymore.', provenance: 'V5-17:128 forget target',
  }, { homeDir: home });
  await searchIn(root, home, identity, 'retry lava queue');
  const idxBefore = JSON.parse(fs.readFileSync(bm25IndexPath(root), 'utf8'));
  const result = await forgetMemoryItem(root, gone.id, { homeDir: home });
  expect(result.removed).toBe(true);
  const rec = await getRecord(root, gone.id, { homeDir: home });
  expect(rec.status).toBe('archived');
  expect(rec.reason).toBe('forgotten');
  await searchIn(root, home, identity, 'retry lava queue');
  const idxAfter = JSON.parse(fs.readFileSync(bm25IndexPath(root), 'utf8'));
  expect(idxAfter.entries[gone.id]).toBeUndefined();
  expect(idxAfter.entries[keep.id]).toBeDefined();

  // the change record retains the explicit requirement + scope references byte-for-byte
  const st = readPlan(root, missionId);
  const recorded = (st.decisions || []).find((d) => d.id === decision.id);
  must(recorded, 'the decision event survives in the plan fold');
  expect(recorded.reqId).toBe('V5-17:128');
  expect(recorded.scope).toBe(decision.scope);
  expect(recorded.decision).toBe(decision.decision);
}, 30000);
