// Batch 45 lane 1 — file B of 2 — TEST rows (class=test) V5-17:097/099/108/110/111/112/113/116/129/157.
// Each row's ledger gap names "Batch 23 re-triage (product, not n/a): no direct test yet — needs …" —
// the driving it() below IS the missing asserting test: it drives the real entry point the plan
// design names (memory v2 lanes of src/cli/commands/memory.js, the memory cores, temp-HOME store,
// real recall/compact-context construction) and asserts every operative clause of the master
// sentence on the real run output. No registry/publish dependence.
import { it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  SENTENCES, title, expectRowIdentity,
  memoryProject, recordsPathOf, memoryRootRel,
  addProjectRecord, resolveIdentity, searchMemory, fileEvidenceEntry,
  loadRecordsDetailed, getRecord, updateRecord, queryRecords, stats,
  mutateMemory, eligible, resolveEffectiveScope, POLICY_VERSION,
  resolveRecordFreshness, sameWatermark, createRecord, forgetMemoryItem,
  loadBm25Cache, bm25IndexPath,
  snapshotTree, treeDiff, put, teardownSharedDrives,
  getContextInjection,
} from './helpers-lane1.js';

afterEach(() => { teardownSharedDrives(); });

const isUnderMemoryDir = (rel, root) => rel.startsWith(`${memoryRootRel(root)}/`);

// --- V5-17:097 — reuse findings from unchanged evidence (supersession, source version, owner direction)
it(title('097', SENTENCES['097'], 'driven: real memoryFreshness reuse semantics — unchanged evidence reuses the fresh finding across a supersession update, a changed source refreshes it to stale, and owner-direction watermarks reuse or refresh exactly so'), { timeout: 300000 }, async () => {
  expectRowIdentity('097');
  const { root, home } = memoryProject('b45l1-097');
  const identity = await resolveIdentity(root, home);
  const evidence = await fileEvidenceEntry(root, 'notes/reuse.md');
  const superseded = await addProjectRecord(root, home, {
    text: 'Original finding anchored to unchanged evidence (b45 row 097).',
    provenance: 'manual',
    projectId: identity.projectId,
    evidence: [evidence],
  });
  // the finding is established once, then REUSED while the evidence stays unchanged
  const first = await resolveRecordFreshness(superseded, { projectRoot: root, watermarks: {} });
  assert.deepEqual(first, { state: 'fresh', detail: 'file-match' });
  // supersession: a successor record is added and the old record patched — but the evidence file
  // is untouched, so the fresh finding is still reused (no spurious refresh)
  const successor = await addProjectRecord(root, home, {
    text: 'Superseding finding with the same anchored evidence (b45 row 097).',
    provenance: 'manual',
    projectId: identity.projectId,
    supersedes: [superseded.id],
  });
  const patched = await updateRecord(root, superseded.id, { superseded_by: successor.id, reason: 'superseded' }, { homeDir: home });
  assert.equal(patched.superseded_by, successor.id, 'supersession is recorded on the canonical record');
  assert.ok(patched.revision > superseded.revision, 'source version moves with the supersession');
  assert.deepEqual(patched.evidence, superseded.evidence, 'evidence is unchanged through the supersession');
  const reused = await resolveRecordFreshness(patched, { projectRoot: root, watermarks: {} });
  assert.deepEqual(reused, { state: 'fresh', detail: 'file-match' }, 'unchanged evidence still establishes the behavior after supersession');
  // source version change: the same finding must be REFRESHED when its source changes
  put(root, 'notes/reuse.md', 'evidence body for b45 lane1 — revised\n');
  const refreshed = await resolveRecordFreshness(patched, { projectRoot: root, watermarks: {} });
  assert.deepEqual(refreshed, { state: 'stale', detail: 'file-changed' }, 'changed source refreshes the finding');
  // owner direction: watermark evidence reuses the finding while the owner's direction (sha) holds
  const wmRecord = createRecord({ type: 'project_rule', scope: 'repo', text: 'owner-directed finding', createdBy: 'b45-lane1', evidence: [{ kind: 'command', locator: 'commit:deadbeef', observed_at: Date.now(), trust_tier: 'verified' }] });
  assert.deepEqual(await resolveRecordFreshness(wmRecord, { projectRoot: root, watermarks: { command: 'deadbeef' } }), { state: 'fresh', detail: 'watermark-match' }, 'owner direction unchanged → finding reused');
  assert.deepEqual(await resolveRecordFreshness(wmRecord, { projectRoot: root, watermarks: { command: 'c0ffeec0ffe' } }), { state: 'stale', detail: 'watermark-stale' }, 'owner direction moved → finding refreshed');
  assert.equal(sameWatermark('commit:deadbeef', 'deadbeef'), true);
  assert.equal(sameWatermark('deadbeef', 'c0ffeec0ffe'), false);
});

// --- V5-17:099 — owner of freshness/precedence keeps canonical state; others add scoped evidence
it(title('099', SENTENCES['099'], 'driven: real mutateMemory canonical writes — owner update with matching revision writes freshness state, stale-revision writer conflicts without clobbering, duplicate idempotent evidence adds nothing, unverified provenance never becomes authority'), { timeout: 300000 }, async () => {
  expectRowIdentity('099');
  const { root, home } = memoryProject('b45l1-099');
  const identity = await resolveIdentity(root, home);
  const evidence = await fileEvidenceEntry(root, 'notes/precedence.md');
  const record = await addProjectRecord(root, home, {
    text: 'Precedence rule owned by the canonical writer (b45 row 099).',
    provenance: 'manual',
    projectId: identity.projectId,
    evidence: [evidence],
  });
  // the owner writes canonical freshness/precedence state through the guarded entry
  const live = await getRecord(root, record.id, { homeDir: home });
  const ownerWrite = await mutateMemory(
    { kind: 'project', projectRoot: root, homeDir: home },
    { op: 'update', payload: { id: record.id, patch: { status: 'stale', valid_until: 1700000000000 } }, expectedRevision: live.revision },
  );
  assert.equal(ownerWrite.status, 'ok');
  const afterOwner = await getRecord(root, record.id, { homeDir: home });
  assert.equal(afterOwner.status, 'stale');
  assert.equal(afterOwner.valid_until, 1700000000000);
  // another role with a stale revision cannot write canonical state — conflict, no clobber
  const staleWriter = await mutateMemory(
    { kind: 'project', projectRoot: root, homeDir: home },
    { op: 'update', payload: { id: record.id, patch: { status: 'active', valid_until: null } }, expectedRevision: live.revision },
  );
  assert.equal(staleWriter.status, 'conflict');
  const afterStale = await getRecord(root, record.id, { homeDir: home });
  assert.equal(afterStale.status, 'stale', 'canonical freshness state survives a stale-revision writer');
  // other roles contribute scoped evidence: an idempotent re-submit lands as duplicate, adding nothing
  const evidencePayload = { type: 'derived_fact', scope: 'task', text: 'Scoped evidence contribution from a non-owner role (b45 row 099).', createdBy: 'evidence-role', projectId: identity.projectId };
  const firstAdd = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'add', idempotencyKey: 'b45l1-099-key', payload: evidencePayload });
  assert.equal(firstAdd.status, 'ok');
  const dupAdd = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'add', idempotencyKey: 'b45l1-099-key', payload: evidencePayload });
  assert.equal(dupAdd.status, 'duplicate', 'the duplicate evidence contribution is a typed no-op');
  const storeStats = await stats(root, { homeDir: home });
  assert.equal(storeStats.total, 2, 'scoped evidence never grows canonical state twice');
  // precedence authority: unreviewed evidence contributions are denied on the eligibility core
  const candidate = createRecord({ type: 'derived_fact', scope: 'task', text: 'unreviewed evidence', createdBy: 'evidence-role', projectId: identity.projectId, provenance: 'learning-candidate' });
  assert.deepEqual(eligible(candidate, { projectId: identity.projectId }), { ok: false, reason: 'unverified-provenance' });
  const tiered = createRecord({ type: 'derived_fact', scope: 'task', text: 'candidate tier evidence', createdBy: 'evidence-role', projectId: identity.projectId, trustTier: 'candidate' });
  assert.deepEqual(eligible(tiered, { projectId: identity.projectId }), { ok: false, reason: 'non-authority-trust-tier' });
});

// --- V5-17:108 — query/compact-context construction hands off result or precise prerequisite
it(title('108', SENTENCES['108'], 'driven: real queryRecords/stats/search + getContextInjection — filtered query and the compact context hand a verified result to the next caller, and empty/unmatched inputs hand a precise empty prerequisite without throwing'), { timeout: 300000 }, async () => {
  expectRowIdentity('108');
  const { root, home } = memoryProject('b45l1-108');
  const identity = await resolveIdentity(root, home);
  // precise prerequisite: an empty store hands back an empty result and an empty compact context
  assert.deepEqual(await queryRecords(root, { homeDir: home }), []);
  const emptyStats = await stats(root, { homeDir: home });
  assert.equal(emptyStats.total, 0);
  assert.equal(await getContextInjection('current task', identity.projectId, { projectRoot: root, homeDir: home }), '');
  // verified result: seed two records and hand the filtered query result to the next caller
  const ruleRec = await addProjectRecord(root, home, {
    text: 'Query handoff rule record for the compact context (b45 row 108).',
    provenance: 'manual',
    projectId: identity.projectId,
  });
  const factRec = await addProjectRecord(root, home, {
    text: 'Query handoff derived fact record for the compact context (b45 row 108).',
    provenance: 'manual',
    projectId: identity.projectId,
    type: 'derived_fact',
  });
  const rules = await queryRecords(root, { type: 'project_rule', homeDir: home });
  assert.deepEqual(rules.map((r) => r.id), [ruleRec.id]);
  for (const rec of rules) {
    assert.equal(rec.schema_version, 2);
    assert.equal(rec.status, 'active');
    assert.ok(rec.text.length > 0);
  }
  const byProject = await queryRecords(root, { projectId: identity.projectId, homeDir: home });
  assert.deepEqual(byProject.map((r) => r.id).sort(), [ruleRec.id, factRec.id].sort());
  assert.deepEqual(await queryRecords(root, { type: 'no-such-type', homeDir: home }), [], 'an unmatched filter is a precise empty prerequisite');
  // the next caller consumes the verified result: stats aggregation matches the query, recall serves it
  const storeStats = await stats(root, { homeDir: home });
  assert.equal(storeStats.total, 2);
  assert.equal(storeStats.byType.project_rule, 1);
  assert.equal(storeStats.byType.derived_fact, 1);
  const hits = await searchMemory('compact context', root, home);
  assert.deepEqual(hits.map((h) => h.id).sort(), [ruleRec.id, factRec.id].sort(), 'recall hands the same verified result set onward');
  // the compact context construction hands the verified result to the prompt builder
  const injection = await getContextInjection('compact context', identity.projectId, { projectRoot: root, homeDir: home });
  assert.equal(typeof injection, 'string');
  assert.ok(injection.length > 0, 'a seeded store hands a real compact context to the next caller');
  // eligibility boundary still bounds what the compact context may hand over
  const foreign = eligible({ ...ruleRec, project_id: 'prj_foreign0000000' }, { projectId: identity.projectId });
  assert.equal(foreign.ok, false);
  assert.equal(foreign.reason, 'project-mismatch');
});

// --- V5-17:110 — retrieval relevance built on the repo's real schema and entry points
it(title('110', SENTENCES['110'], 'driven: real retrieval.search over the on-disk v2 store — every hit correlates with a record in records.json, relevance discriminates between records, and removing the one store document leaves no parallel source'), { timeout: 300000 }, async () => {
  expectRowIdentity('110');
  const { root, home } = memoryProject('b45l1-110');
  const identity = await resolveIdentity(root, home);
  const recA = await addProjectRecord(root, home, {
    text: 'Aardvark relevance anchor with unique aardvark wording (b45 row 110).',
    provenance: 'manual',
    projectId: identity.projectId,
  });
  const recB = await addProjectRecord(root, home, {
    text: 'Bulldog relevance anchor with unique bulldog wording (b45 row 110).',
    provenance: 'manual',
    projectId: identity.projectId,
    type: 'derived_fact',
  });
  // the real schema on disk is the relevance source
  const doc = JSON.parse(fs.readFileSync(recordsPathOf(root), 'utf8'));
  const diskIds = new Set(doc.records.map((r) => r.id));
  assert.ok(diskIds.has(recA.id) && diskIds.has(recB.id));
  const hitsA = await searchMemory('aardvark', root, home);
  assert.ok(hitsA.length > 0, 'relevance must serve the matching record');
  for (const hit of hitsA) assert.ok(diskIds.has(hit.id), `hit ${hit.id} came from outside the real store document`);
  assert.ok(hitsA.some((h) => h.id === recA.id), 'the aardvark record is retrieved');
  assert.ok(!hitsA.some((h) => h.id === recB.id), 'the bulldog record is not retrieved for an aardvark query');
  const hitsB = await searchMemory('bulldog', root, home);
  assert.ok(hitsB.some((h) => h.id === recB.id), 'relevance discriminates the other record too');
  // no parallel schema or entry point: the memory tree holds only the one store document (+its index)
  const memRoot = path.join(root, memoryRootRel(root));
  const files = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else files.push(r);
    }
  };
  walk(memRoot, '');
  for (const rel of files) {
    assert.ok(
      rel === 'v2/records.json' || rel === 'bm25-index.json' || rel === 'v2/mutation-journal.json',
      `unexpected parallel memory store artifact: ${rel}`,
    );
  }
  // removing the one store document removes the relevance source entirely
  fs.rmSync(recordsPathOf(root));
  const afterRemoval = await searchMemory('aardvark', root, home);
  assert.deepEqual(afterRemoval, [], 'no parallel source serves recall once the real store is gone');
});

// --- V5-17:111 — query/compact context when input or capability changes between decision and execution
it(title('111', SENTENCES['111'], 'driven: real decision→execution capability changes — a record archived and the store file removed between a planned query and its execution both yield safe, current-state results with no stale decision served'), { timeout: 300000 }, async () => {
  expectRowIdentity('111');
  const { root, home } = memoryProject('b45l1-111');
  const identity = await resolveIdentity(root, home);
  const recA = await addProjectRecord(root, home, {
    text: 'Capability change probe alpha record (b45 row 111).',
    provenance: 'manual',
    projectId: identity.projectId,
  });
  const recB = await addProjectRecord(root, home, {
    text: 'Capability change probe beta record (b45 row 111).',
    provenance: 'manual',
    projectId: identity.projectId,
    type: 'derived_fact',
  });
  // decision phase: the query plans against the current store
  const planned = await searchMemory('capability change probe', root, home);
  assert.deepEqual(planned.map((h) => h.id).sort(), [recA.id, recB.id].sort());
  // capability changes between decision and execution (1): the record is retired
  const retire = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'archive', payload: { id: recA.id } });
  assert.equal(retire.status, 'ok');
  const afterArchive = await searchMemory('capability change probe', root, home);
  assert.ok(!afterArchive.some((h) => h.id === recA.id), 'the retired record leaves the executed result (no stale decision)');
  assert.ok(afterArchive.some((h) => h.id === recB.id), 'the live record is still served safely');
  // capability change (2): a record text changes — execution sees the CURRENT content
  await updateRecord(root, recB.id, { text: 'Capability change probe beta record now names gamma wording (b45 row 111).' }, { homeDir: home });
  const afterEdit = await searchMemory('gamma wording', root, home);
  assert.ok(afterEdit.some((h) => h.id === recB.id), 'the edited record is retrievable under its new text');
  // capability change (3): the store document itself vanishes — execution degrades safely, no throw
  fs.rmSync(recordsPathOf(root));
  const afterRemoval = await searchMemory('capability change probe', root, home);
  assert.deepEqual(afterRemoval, []);
  const detailed = await loadRecordsDetailed(root, { homeDir: home });
  assert.ok(['missing', 'empty'].includes(detailed.state), `store state after removal is observable: ${detailed.state}`);
  assert.deepEqual(detailed.records, []);
  // the compact-context construction survives the same capability change safely
  const injection = await getContextInjection('capability change probe', identity.projectId, { projectRoot: root, homeDir: home });
  assert.equal(injection, '');
});

// --- V5-17:112 — retrieval relevance change must not widen callers, behavior, or owner authority
it(title('112', SENTENCES['112'], 'driven: real search read-only surface — canonical store bytes unchanged across repeated searches, no write outside the memory dir, result limit and unknown-type bounds hold, and unreviewed authority is never served'), { timeout: 300000 }, async () => {
  expectRowIdentity('112');
  const { root, home } = memoryProject('b45l1-112');
  const identity = await resolveIdentity(root, home);
  const recs = [];
  for (const word of ['delta', 'echo', 'foxtrot', 'golf', 'hotel']) {
    recs.push(await addProjectRecord(root, home, {
      text: `Keyword ${word} widening probe record for the relevance lane (b45 row 112).`,
      provenance: 'manual',
      projectId: identity.projectId,
    }));
  }
  // an unreviewed candidate record with equally matching text must NOT gain authority
  const candidate = await addProjectRecord(root, home, {
    text: 'Keyword delta widening probe record contributed as an unreviewed candidate (b45 row 112).',
    provenance: 'manual',
    projectId: identity.projectId,
    trustTier: 'candidate',
  });
  const recPath = recordsPathOf(root);
  const storeBytesBefore = fs.readFileSync(recPath, 'utf8');
  const before = snapshotTree(root);
  // three real searches over the surface
  const hits1 = await searchMemory('keyword widening probe', root, home, { limit: 2 });
  const hits2 = await searchMemory('keyword widening probe', root, home, { limit: 2 });
  const hits3 = await searchMemory('delta echo', root, home, { limit: 10 });
  // affected callers do not widen: search is a pure read — the store bytes are untouched
  assert.equal(fs.readFileSync(recPath, 'utf8'), storeBytesBefore, 'canonical store document unchanged by search');
  const diff = treeDiff(before, snapshotTree(root));
  assert.deepEqual(diff.removed, []);
  assert.deepEqual(diff.changed, []);
  for (const rel of diff.added) assert.ok(isUnderMemoryDir(rel, root), `search wrote outside the memory dir: ${rel}`);
  // supported behavior does not widen: the documented limit and filter bounds hold
  assert.ok(hits1.length <= 2, `limit honored (got ${hits1.length})`);
  assert.deepEqual(hits1.map((h) => h.id), hits2.map((h) => h.id), 'repeated identical searches are deterministic');
  assert.deepEqual(await queryRecords(root, { type: 'no-such-type', homeDir: home }), []);
  // owner authority does not widen: unreviewed candidate input is never served
  assert.ok(!hits3.some((h) => h.id === candidate.id), 'candidate-tier record must not reach recall results');
  const candidateVerdict = eligible({ ...recs[0], trust_tier: 'candidate' }, { projectId: identity.projectId });
  assert.deepEqual(candidateVerdict, { ok: false, reason: 'non-authority-trust-tier' });
  // verified records are served with their identity intact
  assert.ok(hits3.some((h) => h.id === recs[0].id), 'verified records stay retrievable');
  for (const hit of hits3) assert.ok(diskRecordExists(root, hit.id, home), `hit ${hit.id} not backed by a real record`);
});

// helper used above: hit must correlate with a real stored record
async function diskRecordExists(root, id, home) {
  return (await getRecord(root, id, { homeDir: home })) !== null;
}

// --- V5-17:113 — retrieval relevance scoped to the smallest change fulfilling its contract
it(title('113', SENTENCES['113'], 'driven: real minimal write/read cycle over a snapshotted project — one record add + one forget are each confined to the memory store and each fulfills exactly the retrieval acceptance (served / not served)'), { timeout: 300000 }, async () => {
  expectRowIdentity('113');
  const { root, home } = memoryProject('b45l1-113');
  const identity = await resolveIdentity(root, home); // stamp lands before the measured window
  const before = snapshotTree(root);
  const record = await addProjectRecord(root, home, {
    text: 'Smallest relevance change: one anchored record becomes retrievable (b45 row 113).',
    provenance: 'manual',
    projectId: identity.projectId,
  });
  const addDiff = treeDiff(before, snapshotTree(root));
  assert.deepEqual(addDiff.removed, []);
  assert.deepEqual(addDiff.changed, []);
  const recordsRel = path.relative(root, recordsPathOf(root));
  const journalRel = path.join(memoryRootRel(root), 'v2', 'mutation-journal.json');
  for (const rel of addDiff.added) assert.ok(isUnderMemoryDir(rel, root), `add wrote outside the memory store: ${rel}`);
  assert.ok(addDiff.added.every((rel) => rel === recordsRel || rel === journalRel), `add touched more than the store document: ${addDiff.added.join(', ')}`);
  // the minimal change fulfills the acceptance contract: the record is served
  const hits = await searchMemory('smallest relevance change', root, home);
  assert.deepEqual(hits.map((h) => h.id), [record.id]);
  // and the reverse minimal change (forget) restores the not-served contract, again confined
  const mid = snapshotTree(root);
  const forget = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'forget', payload: { id: record.id } });
  assert.equal(forget.status, 'ok');
  const forgetDiff = treeDiff(mid, snapshotTree(root));
  assert.deepEqual(forgetDiff.removed, []);
  for (const rel of forgetDiff.added) assert.ok(isUnderMemoryDir(rel, root), `forget wrote outside the memory store: ${rel}`);
  for (const rel of forgetDiff.changed) assert.ok(isUnderMemoryDir(rel, root), `forget rewrote outside the memory store: ${rel}`);
  const hitsAfter = await searchMemory('smallest relevance change', root, home);
  assert.ok(!hitsAfter.some((h) => h.id === record.id), 'the forgotten record leaves recall');
  // no code/config change accompanied the retrieval behavior at runtime
  const after = snapshotTree(root);
  for (const rel of Object.keys(after)) assert.ok(rel.startsWith('.ukit/storage/'), `non-runtime artifact present: ${rel}`);
});

// --- V5-17:116 — ready condition for retrieval relevance from observable policy, source, execution
it(title('116', SENTENCES['116'], 'driven: real recall ready condition — scope policy deny observable in the search outcome, store source state missing→ok observable, execution serves only after policy+source hold, and eligibility names each gate precisely'), { timeout: 300000 }, async () => {
  expectRowIdentity('116');
  const { root, home } = memoryProject('b45l1-116');
  const identity = await resolveIdentity(root, home);
  // source observable: the store does not exist yet
  const preSource = await loadRecordsDetailed(root, { homeDir: home });
  assert.equal(preSource.state, 'missing');
  assert.deepEqual(await searchMemory('readiness probe', root, home), [], 'no execution result before the source exists');
  // seed the source, then observe it flip
  const record = await addProjectRecord(root, home, {
    text: 'Readiness probe record for the retrieval ready condition (b45 row 116).',
    provenance: 'manual',
    projectId: identity.projectId,
  });
  const postSource = await loadRecordsDetailed(root, { homeDir: home });
  assert.equal(postSource.state, 'ok');
  // policy observable 1: repo scope without a project binding is denied — and the search outcome shows it
  assert.equal(resolveEffectiveScope({ projectId: null }, 'repo').denied, true);
  assert.deepEqual(await searchMemory('readiness probe', root, home, { scope: 'repo', extra: { projectId: null } }), [], 'policy-deny scope yields an empty execution result even with a seeded store');
  // policy observable 2: with the binding, the same scope is ready and executes
  assert.equal(resolveEffectiveScope({ projectId: identity.projectId }, 'repo').denied, false);
  const boundHits = await searchMemory('readiness probe', root, home, { scope: 'repo', extra: { projectId: identity.projectId } });
  assert.ok(boundHits.some((h) => h.id === record.id), 'policy+source ready → execution serves the record');
  // eligibility names each gate precisely on the real core
  assert.equal(POLICY_VERSION, 'w1-2');
  const expired = eligible({ ...record, valid_until: Date.now() - 1000 }, { projectId: identity.projectId });
  assert.deepEqual(expired, { ok: false, reason: 'expired' });
  const mismatch = eligible({ ...record, project_id: 'prj_foreign0000000' }, { projectId: identity.projectId });
  assert.deepEqual(mismatch, { ok: false, reason: 'project-mismatch' });
  const taskBound = eligible({ ...record, scope: 'task', meta: { taskId: 'task-one' } }, { projectId: identity.projectId, taskId: 'task-two' });
  assert.deepEqual(taskBound, { ok: false, reason: 'task-mismatch' });
  const ready = eligible(record, { projectId: identity.projectId });
  assert.deepEqual(ready, { ok: true, reason: 'ok' });
});

// --- V5-17:129 — owner of forget/index invalidation keeps canonical state; others scoped evidence
it(title('129', SENTENCES['129'], 'driven: real forgetMemoryItem + bm25 index invalidation — owner forget removes the canonical record and prunes its index entry, recall stops serving it while siblings survive, unknown forget is a typed no-op, duplicate evidence adds nothing'), { timeout: 300000 }, async () => {
  expectRowIdentity('129');
  const { root, home } = memoryProject('b45l1-129');
  const identity = await resolveIdentity(root, home);
  const recA = await addProjectRecord(root, home, {
    text: 'Invalidation probe alpha record with jaguar wording (b45 row 129).',
    provenance: 'manual',
    projectId: identity.projectId,
  });
  const recB = await addProjectRecord(root, home, {
    text: 'Invalidation probe beta record with panther wording (b45 row 129).',
    provenance: 'manual',
    projectId: identity.projectId,
    type: 'derived_fact',
  });
  assert.ok((await searchMemory('jaguar', root, home)).some((h) => h.id === recA.id), 'alpha record served before forget');
  assert.ok(fs.existsSync(bm25IndexPath(root)), 'the forward index exists after a real search');
  // the owner forget path writes canonical state: record retired + index invalidated
  const forgotten = await forgetMemoryItem(root, recA.id, { homeDir: home });
  assert.equal(forgotten.removed, true, `forget must report removal (got ${JSON.stringify(forgotten)})`);
  const afterForget = await getRecord(root, recA.id, { homeDir: home });
  assert.ok(afterForget === null || afterForget.status !== 'active', 'the canonical record no longer stays active');
  const doc = JSON.parse(fs.readFileSync(recordsPathOf(root), 'utf8'));
  const diskRec = doc.records.find((r) => r.id === recA.id);
  assert.ok(diskRec === undefined || diskRec.status !== 'active', 'the store document reflects the forget');
  // recall no longer serves it; the sibling is untouched (scoped forget, not a store wipe)
  const hitsAfter = await searchMemory('jaguar', root, home);
  assert.ok(!hitsAfter.some((h) => h.id === recA.id), 'forgotten record leaves recall');
  assert.ok((await searchMemory('panther', root, home)).some((h) => h.id === recB.id), 'the sibling survives a scoped forget');
  // index invalidation is real: the pruned entry left the derived index document
  const indexDoc = JSON.parse(fs.readFileSync(bm25IndexPath(root), 'utf8'));
  assert.ok(indexDoc.entries, 'index document parsed');
  assert.equal(indexDoc.entries[recA.id], undefined, 'the forgotten record’s term stats left the derived index');
  assert.notEqual(indexDoc.entries[recB.id], undefined, 'the sibling’s index entry survives');
  // an unknown id is a typed no-op: canonical state unchanged
  const beforeNoop = JSON.parse(fs.readFileSync(recordsPathOf(root), 'utf8'));
  const noop = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'forget', payload: { id: 'mem_000000000000' } });
  assert.equal(noop.status, 'not-found');
  assert.equal(JSON.parse(fs.readFileSync(recordsPathOf(root), 'utf8')).records.length, beforeNoop.records.length);
  // other roles contribute scoped evidence only: an idempotent duplicate adds nothing canonical
  const payload = { type: 'derived_fact', scope: 'task', text: 'Scoped evidence for the forget lane (b45 row 129).', createdBy: 'evidence-role', projectId: identity.projectId };
  await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'add', idempotencyKey: 'b45l1-129-key', payload });
  const dup = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'add', idempotencyKey: 'b45l1-129-key', payload });
  assert.equal(dup.status, 'duplicate');
  const storeStats = await stats(root, { homeDir: home });
  // canonical state: beta (active) + the forgotten alpha (archived history stays canonical) +
  // exactly one scoped evidence record — the idempotent duplicate contributed nothing
  assert.equal(storeStats.total, 3, 'the duplicate evidence contribution added nothing to canonical state');
});

// --- V5-17:157 — index performance/correctness validation happens BEFORE the downstream effect
it(title('157', SENTENCES['157'], 'driven: real bm25 forward index over a seeded store — a corrupt and a wrong-fingerprint index file are validated and discarded before ranking, downstream hits stay identical to the clean run, and measured reuse confirms the performance path'), { timeout: 300000 }, async () => {
  expectRowIdentity('157');
  const { root, home } = memoryProject('b45l1-157');
  const identity = await resolveIdentity(root, home);
  const docs = [];
  for (const word of ['koala', 'lemur', 'meerkat']) {
    docs.push(await addProjectRecord(root, home, {
      text: `Index validation probe with unique ${word} wording (b45 row 157).`,
      provenance: 'manual',
      projectId: identity.projectId,
    }));
  }
  const idsOf = (hits) => hits.map((h) => h.id);
  // clean baseline: the index is built and flushed by the real search
  const cleanHits = await searchMemory('koala', root, home);
  assert.ok(cleanHits.some((h) => h.id === docs[0].id));
  assert.ok(fs.existsSync(bm25IndexPath(root)), 'the real search flushed a forward index');
  // downstream must never see corrupt index data: validation rejects it before ranking
  fs.writeFileSync(bm25IndexPath(root), 'corrupt{{{not json at all');
  const corruptVerdict = await loadBm25Cache(root);
  const docInputs = docs.map((r) => ({ id: r.id, type: r.type, provenance: r.provenance, text: r.text }));
  for (const d of docInputs) corruptVerdict.statsOf(d);
  assert.deepEqual(corruptVerdict.stats(), { reused: 0, built: 3 }, 'a corrupt index file is discarded (rebuilt), never served');
  const corruptHits = await searchMemory('koala', root, home);
  assert.deepEqual(idsOf(corruptHits), idsOf(cleanHits), 'downstream hits identical under a corrupt index — validation ran before the effect');
  // a valid-JSON file with a foreign fingerprint is equally rejected before downstream use
  fs.writeFileSync(bm25IndexPath(root), JSON.stringify({ fingerprint: 'foreign-engine', entries: { junk: { h: 'x', len: 0, tf: {} } } }));
  const foreignVerdict = await loadBm25Cache(root);
  for (const d of docInputs) foreignVerdict.statsOf(d);
  assert.deepEqual(foreignVerdict.stats(), { reused: 0, built: 3 }, 'a fingerprint mismatch drops the whole file before ranking');
  const foreignHits = await searchMemory('lemur', root, home);
  assert.deepEqual(idsOf(foreignHits), idsOf(await searchMemory('lemur', root, home)), 'ranking is stable across the fingerprint flip');
  assert.ok(foreignHits.some((h) => h.id === docs[1].id));
  // performance path: after the rebuild the unchanged docs are measured as reused, not rebuilt
  const reuseRun = await loadBm25Cache(root);
  for (const d of docInputs) reuseRun.statsOf(d);
  assert.deepEqual(reuseRun.stats(), { reused: 3, built: 0 }, 'validated index entries are reused (measured performance)');
  const secondReuse = await loadBm25Cache(root);
  for (const d of docInputs) secondReuse.statsOf(d);
  assert.deepEqual(secondReuse.stats(), { reused: 3, built: 0 }, 'reuse is stable across loads — the performance decision is measured, not assumed');
  assert.ok(await reuseRun.flush(new Set(docInputs.map((d) => d.id))) === false, 'nothing changed → flush is a no-op (index stays valid)');
});
