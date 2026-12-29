// Batch 47 lane 1 — file A of 2 — TEST rows (class=test) V5-17:158/160/169/170/171/173/174/177/188/190.
// Each row's ledger gap names "Batch 23 re-triage (product, not n/a): no direct test yet — needs …" —
// the driving it() below IS the missing asserting test: it drives the real entry points the plan
// design names (memory v2 lanes of src/cli/commands/memory.js over the installed runtime, the
// memory cores, src/core/memory/{migrate,storeBackup}.js recovery lanes, temp project roots +
// temp HOMEs) and asserts every operative clause of the master sentence on the real run output.
// No registry/publish dependence, no network.
import { it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  SENTENCES, title, expectRowIdentity,
  memoryProject, recordsPathOf, memoryRootOf, memoryRootRel, mutationJournalPathOf, registryPathOf,
  fileEvidenceEntry, addProjectRecord, resolveIdentity, searchMemory, seedLegacyStore,
  loadRecordsDetailed, getRecord, queryRecords, stats, updateRecord,
  mutateMemory, eligible, resolveRecordFreshness,
  loadBm25Cache, bm25IndexPath, docHash,
  runMigration, needsMigration, createBackup, restoreBackup, diagnoseStore,
  snapshotTree, treeDiff, put, mkTmp, teardownSharedDrives,
  runUkit, hrNs, hrMs, ROOT, BIN,
} from './helpers-lane1.js';

afterEach(() => { teardownSharedDrives(); });

const isUnderMemoryDir = (rel, root) => rel.startsWith(`${memoryRootRel(root)}/`);

// --- V5-17:158 — reuse findings from unchanged evidence for incremental index build/update/queries
it(title('158', SENTENCES['158'], 'driven: real bm25 forward index over a seeded store — unchanged docs are reused while a new doc is built incrementally, a changed doc alone is rebuilt, queries stay identical, and freshness reuses the finding while the anchored source is unchanged and refreshes when it changes'), { timeout: 300_000 }, async () => {
  expectRowIdentity('158');
  const { root, home } = memoryProject('b47l1-158');
  const identity = await resolveIdentity(root, home);
  const evidence = await fileEvidenceEntry(root, 'notes/index-reuse.md');
  const docs = [];
  for (const word of ['koala', 'lemur', 'meerkat']) {
    docs.push(await addProjectRecord(root, home, {
      text: `Index reuse probe with unique ${word} wording (b47 row 158).`,
      provenance: 'manual',
      projectId: identity.projectId,
      evidence: docs.length === 0 ? [evidence] : undefined,
    }));
  }
  const idsOf = (hits) => hits.map((h) => h.id);
  // baseline: the real search builds and flushes the forward index, and the finding is established
  const hits1 = await searchMemory('koala', root, home);
  assert.ok(hits1.some((h) => h.id === docs[0].id), 'the koala record is served');
  assert.ok(fs.existsSync(bm25IndexPath(root)), 'the real search flushed the forward index');
  assert.deepEqual(await resolveRecordFreshness(docs[0], { projectRoot: root, watermarks: {} }), { state: 'fresh', detail: 'file-match' });
  // incremental build: adding ONE record builds only that doc; the 3 unchanged docs are reused
  const added = await addProjectRecord(root, home, {
    text: 'Index reuse probe with unique narwhal wording (b47 row 158).',
    provenance: 'manual',
    projectId: identity.projectId,
  });
  const docInputs = (await Promise.all([getRecord(root, docs[0].id, { homeDir: home }), getRecord(root, docs[1].id, { homeDir: home }), getRecord(root, docs[2].id, { homeDir: home }), Promise.resolve(added)]))
    .map((r) => ({ id: r.id, type: r.type, provenance: r.provenance, text: r.text }));
  const inc = await loadBm25Cache(root);
  for (const d of docInputs) inc.statsOf(d);
  assert.deepEqual(inc.stats(), { reused: 3, built: 1 }, 'incremental build reuses unchanged entries and builds only the new doc');
  await inc.flush(new Set(docInputs.map((d) => d.id)));
  // update: changing ONE record rebuilds exactly that doc and reuses the rest
  await updateRecord(root, docs[0].id, { text: `${docs[0].text} revised koala wording` }, { homeDir: home });
  docInputs[0] = { ...docInputs[0], text: `${docs[0].text} revised koala wording` };
  const upd = await loadBm25Cache(root);
  for (const d of docInputs) upd.statsOf(d);
  assert.deepEqual(upd.stats(), { reused: 3, built: 1 }, 'only the updated doc is rebuilt');
  assert.equal(docHash(docInputs[0]) !== docHash({ ...docInputs[0], text: docs[0].text }), true, 'content hash is the real change detector');
  // queries: unchanged evidence still establishes behavior — same hits before/after the index work
  assert.deepEqual(idsOf(await searchMemory('koala', root, home)), idsOf(hits1), 'koala query result is unchanged across incremental build + update');
  assert.ok((await searchMemory('narwhal', root, home)).some((h) => h.id === added.id), 'the incrementally built doc is queryable');
  const again = await loadBm25Cache(root);
  for (const d of docInputs) again.statsOf(d);
  assert.deepEqual(again.stats(), { reused: 4, built: 0 }, 'an unchanged index is reused, never rebuilt');
  // reuse vs refresh on the anchored finding: source unchanged → reused; source changed → refreshed
  const live0 = await getRecord(root, docs[0].id, { homeDir: home });
  assert.deepEqual(await resolveRecordFreshness(live0, { projectRoot: root, watermarks: {} }), { state: 'fresh', detail: 'file-match' }, 'the finding is reused while the anchored source is unchanged');
  put(root, 'notes/index-reuse.md', 'evidence body for b47 lane1 — revised\n');
  assert.deepEqual(await resolveRecordFreshness(live0, { projectRoot: root, watermarks: {} }), { state: 'stale', detail: 'file-changed' }, 'the finding is refreshed when the source changes');
});

// --- V5-17:160 — owner of index performance/correctness keeps canonical state; others scoped evidence
it(title('160', SENTENCES['160'], 'driven: real mutateMemory + bm25 invalidation over a seeded store — the owner revision-guarded write lands canonically, a stale writer conflicts without clobbering, duplicate evidence is a typed no-op, candidate scope never gains authority, and only the owner forget invalidates the index entry'), { timeout: 300_000 }, async () => {
  expectRowIdentity('160');
  const { root, home } = memoryProject('b47l1-160');
  const identity = await resolveIdentity(root, home);
  const evidence = await fileEvidenceEntry(root, 'notes/owner-index.md');
  const recA = await addProjectRecord(root, home, {
    text: 'Owner index probe with jaguar wording (b47 row 160).',
    provenance: 'manual',
    projectId: identity.projectId,
    evidence: [evidence],
  });
  const recB = await addProjectRecord(root, home, {
    text: 'Sibling index probe with panther wording (b47 row 160).',
    provenance: 'manual',
    projectId: identity.projectId,
    type: 'derived_fact',
  });
  assert.ok((await searchMemory('jaguar', root, home)).some((h) => h.id === recA.id), 'served before the owner write');
  assert.ok(fs.existsSync(bm25IndexPath(root)), 'the forward index exists');
  // the owner writes canonical state through the revision-guarded entry
  const live = await getRecord(root, recA.id, { homeDir: home });
  const ownerWrite = await mutateMemory(
    { kind: 'project', projectRoot: root, homeDir: home },
    { op: 'update', payload: { id: recA.id, patch: { status: 'stale' } }, expectedRevision: live.revision },
  );
  assert.equal(ownerWrite.status, 'ok');
  assert.equal((await getRecord(root, recA.id, { homeDir: home })).status, 'stale');
  // another role with a stale revision cannot write canonical state — conflict, no clobber
  const staleWriter = await mutateMemory(
    { kind: 'project', projectRoot: root, homeDir: home },
    { op: 'update', payload: { id: recA.id, patch: { status: 'active' } }, expectedRevision: live.revision },
  );
  assert.equal(staleWriter.status, 'conflict');
  assert.equal((await getRecord(root, recA.id, { homeDir: home })).status, 'stale', 'canonical state survives the stale writer');
  // other roles contribute scoped evidence only: an idempotent duplicate adds nothing canonical
  const payload = { type: 'derived_fact', scope: 'task', text: 'Scoped evidence contribution for the index owner lane (b47 row 160).', createdBy: 'evidence-role', projectId: identity.projectId };
  const first = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'add', idempotencyKey: 'b47l1-160-key', payload });
  assert.equal(first.status, 'ok');
  const dup = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'add', idempotencyKey: 'b47l1-160-key', payload });
  assert.equal(dup.status, 'duplicate');
  assert.equal((await stats(root, { homeDir: home })).total, 3, 'the duplicate contribution added nothing to canonical state');
  // candidate scope never gains index authority: unreviewed tier is denied and never served
  const candidateVerdict = eligible({ ...recA, trust_tier: 'candidate' }, { projectId: identity.projectId });
  assert.deepEqual(candidateVerdict, { ok: false, reason: 'non-authority-trust-tier' });
  const foreignVerdict = eligible({ ...recA, project_id: 'prj_foreign0000000' }, { projectId: identity.projectId });
  assert.deepEqual(foreignVerdict, { ok: false, reason: 'project-mismatch' });
  // index correctness is owner-owned: the owner forget retires the record AND invalidates its index entry
  const forgotten = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'forget', payload: { id: recA.id } });
  assert.equal(forgotten.status, 'ok');
  // the next real query is when the derived index reconciles: the retired record leaves recall,
  // and its terms leave the persisted forward index with that flush
  assert.ok(!((await searchMemory('jaguar', root, home)).some((h) => h.id === recA.id)), 'the retired record leaves recall');
  assert.ok((await searchMemory('panther', root, home)).some((h) => h.id === recB.id), 'the sibling stays served');
  const indexDoc = JSON.parse(fs.readFileSync(bm25IndexPath(root), 'utf8'));
  assert.ok(indexDoc.entries, 'index document parsed');
  assert.equal(indexDoc.entries[recA.id], undefined, 'the forgotten record left the derived index');
  assert.notEqual(indexDoc.entries[recB.id], undefined, 'the sibling index entry survives');
});

// --- V5-17:169 — handoff state + original master links hand off result or precise prerequisite
it(title('169', SENTENCES['169'], 'driven: real mutation-journal + record lineage over a seeded store — an idempotency-key replay hands the original verified write back to the next caller, supersession keeps the original master links on both records, and unknown ids hand back precise typed prerequisites'), { timeout: 300_000 }, async () => {
  expectRowIdentity('169');
  const { root, home } = memoryProject('b47l1-169');
  const identity = await resolveIdentity(root, home);
  // handoff state: the mutation journal records the applied write for the next caller
  const payload = { type: 'project_rule', scope: 'repo', text: 'Handoff state probe record with original master wording (b47 row 169).', createdBy: 'b47-lane1', projectId: identity.projectId };
  const first = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'add', idempotencyKey: 'b47l1-169-key', payload });
  assert.equal(first.status, 'ok');
  const journal = JSON.parse(fs.readFileSync(mutationJournalPathOf(root), 'utf8'));
  assert.equal(journal.entries['b47l1-169-key'].recordId, first.record.id, 'the journal carries the applied record id as handoff state');
  // the next real caller replaying the same key receives the SAME verified record, not a new write
  const replay = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'add', idempotencyKey: 'b47l1-169-key', payload });
  assert.equal(replay.status, 'duplicate');
  assert.equal(replay.record.id, first.record.id, 'the journal hands the original verified result back');
  assert.equal(replay.record.text, payload.text);
  // original master links: supersession links both records to each other through the real schema
  const successor = await addProjectRecord(root, home, {
    text: 'Superseding record with refreshed master wording (b47 row 169).',
    provenance: 'manual',
    projectId: identity.projectId,
    supersedes: [first.record.id],
  });
  assert.deepEqual(successor.supersedes, [first.record.id], 'the successor carries the original master link');
  const patched = await updateRecord(root, first.record.id, { superseded_by: successor.id, reason: 'superseded' }, { homeDir: home });
  assert.equal(patched.superseded_by, successor.id, 'the original record carries the forward link');
  assert.ok(patched.revision > first.record.revision, 'the source version moves with the supersession');
  assert.equal(patched.text, first.record.text, 'lineage metadata only — the original record body is not rewritten');
  // the next caller consumes the linked set through the real read cores
  const viaGet = await getRecord(root, first.record.id, { homeDir: home });
  assert.equal(viaGet.superseded_by, successor.id);
  const viaQuery = await queryRecords(root, { projectId: identity.projectId, homeDir: home });
  assert.deepEqual(viaQuery.map((r) => r.id).sort(), [first.record.id, successor.id].sort(), 'the linked lineage is served to the next caller');
  assert.ok((await searchMemory('superseding', root, home)).some((h) => h.id === successor.id), 'recall serves the successor');
  // precise outstanding prerequisite: unknown ids and empty stores are typed, never guessed
  const unknown = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'forget', payload: { id: 'mem_000000000000' } });
  assert.equal(unknown.status, 'not-found');
  const unknownUpdate = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'update', payload: { id: 'mem_000000000000', patch: { text: 'nope' } } });
  assert.equal(unknownUpdate.status, 'not-found');
  const { root: empty, home: emptyHome } = memoryProject('b47l1-169empty');
  await resolveIdentity(empty, emptyHome);
  assert.deepEqual(await queryRecords(empty, { homeDir: emptyHome }), [], 'an empty store hands a precise empty result');
});

// --- V5-17:170 — handoff state + master links reached from the package entry to the owning caller
it(title('170', SENTENCES['170'], 'driven: real installed-entry trace — package bin → bin/ukit → cli index → commands/memory.js → mutateMemory/storeV2/storeBackup verified from the sources, a real `memory v2 show` child drive returning the owning caller record, and a real `memory restore --dry-run` child drive consuming the same handoff plan'), { timeout: 300_000 }, async () => {
  expectRowIdentity('170');
  // source references: package → installed entry point → the caller that owns the operation
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.bin.ukit, 'bin/ukit');
  assert.ok(fs.existsSync(BIN), 'the package entry point exists');
  assert.match(fs.readFileSync(BIN, 'utf8'), /from '\.\.\/src\/cli\/index\.js'/);
  const cliSrc = fs.readFileSync(path.join(ROOT, 'src', 'cli', 'index.js'), 'utf8');
  assert.match(cliSrc, /^  memory: \(\) => import\('\.\/commands\/memory\.js'\),$/m);
  assert.match(cliSrc, /\(await load\.memory\(\)\)\.runMemory\(\{/);
  assert.match(cliSrc, /command === 'memory'/);
  const memSrc = fs.readFileSync(path.join(ROOT, 'src', 'cli', 'commands', 'memory.js'), 'utf8');
  assert.match(memSrc, /from '\.\.\/\.\.\/core\/memory\/storeV2\.js'/);
  assert.match(memSrc, /from '\.\.\/\.\.\/core\/memory\/mutateMemory\.js'/);
  assert.match(memSrc, /from '\.\.\/\.\.\/core\/memory\/storeBackup\.js'/);
  // real lineage + backup state in-process, then reached through the installed entry point
  const { root, home } = memoryProject('b47l1-170');
  const identity = await resolveIdentity(root, home);
  const orig = await addProjectRecord(root, home, { text: 'Entry trace original master record (b47 row 170).', provenance: 'manual', projectId: identity.projectId });
  const successor = await addProjectRecord(root, home, { text: 'Entry trace successor record (b47 row 170).', provenance: 'manual', projectId: identity.projectId, supersedes: [orig.id] });
  await updateRecord(root, orig.id, { superseded_by: successor.id, reason: 'superseded' }, { homeDir: home });
  const { backupDir } = await createBackup({ projectRoot: root, homeDir: home });
  // the installed entry point reaches the owning caller (storeV2 getRecord): identical canonical doc
  const shown = runUkit(['memory', 'v2', 'show', orig.id], { cwd: root, home });
  assert.equal(shown.status, 0, `memory v2 show failed: ${(shown.stderr || shown.stdout).slice(-300)}`);
  const shownRecord = JSON.parse(shown.stdout);
  const owned = await getRecord(root, orig.id, { homeDir: home });
  assert.deepEqual(shownRecord, owned, 'the CLI read returns exactly the owning caller canonical record');
  assert.equal(shownRecord.superseded_by, successor.id, 'the original master link survives the installed entry point');
  // the installed entry point consumes the same handoff state: restore dry-run plan through the CLI
  const dry = runUkit(['memory', 'restore', '--dry-run', backupDir], { cwd: root, home });
  assert.equal(dry.status, 0, `memory restore dry-run failed: ${(dry.stderr || dry.stdout).slice(-300)}`);
  assert.match(dry.stdout, /restore dry-run: \d+ plan entr/);
  const ownedPlan = await restoreBackup(backupDir, { projectRoot: root, homeDir: home, dryRun: true });
  assert.ok(ownedPlan.plan.length >= 1, 'the owning caller (restoreBackup) computes the same handoff plan');
  for (const entry of ownedPlan.plan) assert.ok(typeof entry.kind === 'string' && typeof entry.action === 'string', 'plan entries carry kind/action');
  // the owning caller for mutations is the guarded write entry the CLI lanes call into
  const mut = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'update', payload: { id: orig.id, patch: { status: 'stale' } }, expectedRevision: owned.revision });
  assert.equal(mut.status, 'ok', 'the owning caller applies the canonical write');
});

// --- V5-17:171 — task recovery built on the repo's real schema and entry points
it(title('171', SENTENCES['171'], 'driven: real backup/restore + doctor over a temp store — the backup manifest is the shipped schema, a corrupt records.json is diagnosed and quarantined by the real recovery path, restore brings back exactly the backed-up records, and every write stays inside the runtime memory tree'), { timeout: 300_000 }, async () => {
  expectRowIdentity('171');
  const { root, home } = memoryProject('b47l1-171');
  const identity = await resolveIdentity(root, home);
  const recs = [];
  for (const word of ['otter', 'beaver']) {
    recs.push(await addProjectRecord(root, home, { text: `Recovery probe record with ${word} wording (b47 row 171).`, provenance: 'manual', projectId: identity.projectId }));
  }
  // real schema + entry point: the shipped backup manifest at its documented location
  const { backupDir, manifest } = await createBackup({ projectRoot: root, homeDir: home });
  assert.ok(backupDir.startsWith(memoryRootOf(root) === undefined ? '' : path.join(root, memoryRootRel(root))), 'the default backup lands inside the runtime memory tree');
  assert.equal(Number.isFinite(manifest.version), true, 'manifest carries the shipped version field');
  const storeEntry = manifest.stores.find((s) => s.kind === 'project');
  assert.equal(storeEntry.state, 'ok');
  assert.equal(storeEntry.recordCount, 2);
  assert.ok(storeEntry.sha256 && storeEntry.file, 'the manifest pins the backed-up store bytes');
  assert.equal(fs.existsSync(path.join(backupDir, 'manifest.json')), true);
  const onDiskManifest = JSON.parse(fs.readFileSync(path.join(backupDir, 'manifest.json'), 'utf8'));
  assert.deepEqual(onDiskManifest.stores, manifest.stores, 'the manifest on disk is the one real recovery schema');
  // recovery input observable: a corrupt store is diagnosed (never silently dropped)
  fs.writeFileSync(recordsPathOf(root), 'corrupt{{{not json at all');
  const diag = await diagnoseStore({ projectRoot: root, homeDir: home });
  const corruptStore = diag.stores.find((s) => s.kind === 'project');
  assert.equal(corruptStore.state, 'corrupt', `diagnosed state: ${corruptStore.state}`);
  assert.match(String(corruptStore.hint), /restore from a backup/);
  // the real restore entry point recovers the records across the corruption
  const restored = await restoreBackup(backupDir, { projectRoot: root, homeDir: home });
  assert.equal(restored.restored, 2, `restore count: ${JSON.stringify(restored.plan)}`);
  const backIds = (await queryRecords(root, { projectId: identity.projectId, homeDir: home })).map((r) => r.id).sort();
  assert.deepEqual(backIds, recs.map((r) => r.id).sort(), 'exactly the backed-up records came back');
  const diagAfter = await diagnoseStore({ projectRoot: root, homeDir: home });
  assert.equal(diagAfter.stores.find((s) => s.kind === 'project').state, 'ok', 'the store is healthy again after recovery');
  // no parallel schema or entry point: every recovery artifact stayed in the runtime memory tree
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
      rel === 'v2/records.json' || rel.startsWith('backups/') || rel.startsWith('v2/quarantine/') || rel === 'v2/anchors.json' || rel === 'v2/mutation-journal.json',
      `unexpected parallel recovery artifact: ${rel}`,
    );
  }
});

// --- V5-17:173 — recovery change must not widen callers, behavior, or owner authority
it(title('173', SENTENCES['173'], 'driven: real recovery guards — a dry-run writes nothing, an unknown backup dir is a typed skip, a tampered backup file is skipped before any write, doctor is strictly read-only, an unknown op is rejected, and a repeated restore adds nothing'), { timeout: 300_000 }, async () => {
  expectRowIdentity('173');
  const { root, home } = memoryProject('b47l1-173');
  const identity = await resolveIdentity(root, home);
  for (const word of ['heron', 'stork', 'ibis']) {
    await addProjectRecord(root, home, { text: `No-widening recovery probe with ${word} wording (b47 row 173).`, provenance: 'manual', projectId: identity.projectId });
  }
  const { backupDir } = await createBackup({ projectRoot: root, homeDir: home });
  const storeBytes = fs.readFileSync(recordsPathOf(root), 'utf8');
  // affected callers do not widen: a dry-run computes the plan and writes NOTHING anywhere
  const before = snapshotTree(root);
  const dry = await restoreBackup(backupDir, { projectRoot: root, homeDir: home, dryRun: true });
  assert.ok(dry.plan.length >= 1 && dry.restored === 0, 'the dry-run plan is advisory only');
  assert.deepEqual(treeDiff(before, snapshotTree(root)), { added: [], removed: [], changed: [] }, 'dry-run must not write any file');
  // supported behavior does not widen: unknown backup dir → one typed skip, canonical untouched
  const unknown = await restoreBackup(path.join(root, 'no-such-backup'), { projectRoot: root, homeDir: home });
  assert.deepEqual(unknown.plan, [{ kind: 'manifest', action: 'skip', reason: 'manifest-missing-or-invalid' }]);
  assert.equal(fs.readFileSync(recordsPathOf(root), 'utf8'), storeBytes);
  // tampered backup file: verified against the manifest sha and skipped before any write
  const tampered = mkTmp('b47l1-173-tampered-');
  fs.cpSync(backupDir, tampered, { recursive: true });
  const backupFileName = fs.readdirSync(tampered).find((f) => f !== 'manifest.json');
  fs.writeFileSync(path.join(tampered, backupFileName), '{"records": "tampered"');
  const tam = await restoreBackup(tampered, { projectRoot: root, homeDir: home });
  assert.ok(tam.plan.some((e) => e.action === 'skip'), `tampered backup must be skipped: ${JSON.stringify(tam.plan)}`);
  assert.equal(fs.readFileSync(recordsPathOf(root), 'utf8'), storeBytes, 'a tampered backup never touches canonical state');
  // owner authority does not widen: doctor is strictly read-only over the same tree
  const beforeDoctor = snapshotTree(root);
  const diag = await diagnoseStore({ projectRoot: root, homeDir: home });
  assert.equal(diag.stores.find((s) => s.kind === 'project').state, 'ok');
  assert.deepEqual(treeDiff(beforeDoctor, snapshotTree(root)), { added: [], removed: [], changed: [] }, 'doctor wrote nothing');
  // the write gate stays narrow: an unknown op is a typed rejection, not a new lane
  const bogus = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'bogus-op', payload: {} });
  assert.equal(bogus.status, 'rejected');
  assert.equal(bogus.reason, 'unknown-op:bogus-op');
  // a repeated real restore over the intact store is idempotent: nothing new becomes canonical
  const again = await restoreBackup(backupDir, { projectRoot: root, homeDir: home });
  assert.equal(again.restored, 0, `idempotent restore added nothing: ${JSON.stringify(again.plan)}`);
  const liveIds = (await queryRecords(root, { homeDir: home })).map((r) => r.id).sort();
  assert.equal(liveIds.length, 3, 'the canonical record count is unchanged by the repeat');
});

// --- V5-17:174 — recovery scoped to the smallest change fulfilling the acceptance contract
it(title('174', SENTENCES['174'], 'driven: real restore over a snapshotted project — after a store wipe the one restore writes only the store document and brings back exactly the backed-up records with their texts, touching nothing outside the runtime memory tree'), { timeout: 300_000 }, async () => {
  expectRowIdentity('174');
  const { root, home } = memoryProject('b47l1-174');
  const identity = await resolveIdentity(root, home); // identity stamp lands BEFORE the measured window
  const seeded = [];
  for (const word of ['crane', 'rail', 'skua']) {
    seeded.push(await addProjectRecord(root, home, { text: `Smallest recovery probe with ${word} wording (b47 row 174).`, provenance: 'manual', projectId: identity.projectId }));
  }
  const { backupDir } = await createBackup({ projectRoot: root, homeDir: home });
  // the damage: the whole v2 store document is lost
  fs.rmSync(recordsPathOf(root));
  assert.equal((await loadRecordsDetailed(root, { homeDir: home })).state, 'missing');
  // the smallest actual change: one restore, snapshotted
  const before = snapshotTree(root);
  const result = await restoreBackup(backupDir, { projectRoot: root, homeDir: home });
  assert.equal(result.restored, 3, `restore count: ${JSON.stringify(result.plan)}`);
  const diff = treeDiff(before, snapshotTree(root));
  assert.deepEqual(diff.removed, [], 'the recovery removes nothing');
  assert.deepEqual(diff.changed, [], 'the recovery rewrites nothing');
  const recordsRel = path.relative(root, recordsPathOf(root));
  for (const rel of diff.added) {
    assert.ok(isUnderMemoryDir(rel, root) || rel.startsWith(`${memoryRootRel(root)}/v2/quarantine/`), `recovery wrote outside the memory store: ${rel}`);
  }
  assert.ok(diff.added.includes(recordsRel), 'the store document is part of the minimal change');
  // the one change fulfills the acceptance contract: exactly the backed-up records, with content
  const back = await Promise.all(seeded.map((r) => getRecord(root, r.id, { homeDir: home })));
  for (let i = 0; i < back.length; i += 1) {
    assert.equal(back[i].text, seeded[i].text, `restored text for ${seeded[i].id}`);
    assert.equal(back[i].project_id, identity.projectId);
  }
  const live = await queryRecords(root, { projectId: identity.projectId, homeDir: home });
  assert.deepEqual(live.map((r) => r.id).sort(), seeded.map((r) => r.id).sort());
  // no code/config change accompanied the recovery at runtime
  const after = snapshotTree(root);
  for (const rel of Object.keys(after)) {
    assert.ok(rel.startsWith('.ukit/storage/') || rel.startsWith('.ukit/'), `non-runtime artifact present: ${rel}`);
  }
});

// --- V5-17:177 — ready condition for recovery from observable policy, source, and execution state
it(title('177', SENTENCES['177'], 'driven: real recovery readiness observables — store state missing→ok→corrupt from diagnoseStore/loadRecordsDetailed, the dry-run plan observable before any write, the backup manifest state observable, and restore executes only when source+plan hold'), { timeout: 300_000 }, async () => {
  expectRowIdentity('177');
  const { root, home } = memoryProject('b47l1-177');
  const identity = await resolveIdentity(root, home);
  // execution state observable BEFORE anything exists: no store yet
  assert.equal((await loadRecordsDetailed(root, { homeDir: home })).state, 'missing');
  const diagEmpty = await diagnoseStore({ projectRoot: root, homeDir: home });
  assert.equal(diagEmpty.stores.find((s) => s.kind === 'project').state, 'missing');
  // source observable: backup of a missing store is state=missing with no file pinned
  const emptyBackup = await createBackup({ projectRoot: root, homeDir: home, outDir: mkTmp('b47l1-177-out-') });
  assert.equal(emptyBackup.manifest.stores.find((s) => s.kind === 'project').state, 'missing');
  assert.equal(emptyBackup.manifest.stores.find((s) => s.kind === 'project').file, null);
  // seed the source, then observe every state flip
  for (const word of ['tern', 'gull']) {
    await addProjectRecord(root, home, { text: `Readiness recovery probe with ${word} wording (b47 row 177).`, provenance: 'manual', projectId: identity.projectId });
  }
  assert.equal((await loadRecordsDetailed(root, { homeDir: home })).state, 'ok');
  const { backupDir, manifest } = await createBackup({ projectRoot: root, homeDir: home });
  assert.equal(manifest.stores.find((s) => s.kind === 'project').state, 'ok');
  assert.equal(manifest.stores.find((s) => s.kind === 'project').recordCount, 2);
  // policy observable: the dry-run plan is readable before any write and names the merge
  const dry = await restoreBackup(backupDir, { projectRoot: root, homeDir: home, dryRun: true });
  const dryEntry = dry.plan.find((e) => e.kind === 'project');
  assert.ok(dryEntry, 'the project store has an observable plan entry');
  assert.notEqual(dryEntry.action, 'skip', `a healthy backup is ready: ${JSON.stringify(dryEntry)}`);
  if (dryEntry.records !== undefined) assert.equal(dryEntry.records, 2);
  // corrupt execution state observable, with the precise recovery hint
  fs.writeFileSync(recordsPathOf(root), 'broken{{{');
  const diagCorrupt = await diagnoseStore({ projectRoot: root, homeDir: home });
  assert.equal(diagCorrupt.stores.find((s) => s.kind === 'project').state, 'corrupt');
  // a tampered backup observable refuses (skip) — readiness demands an untampered source
  const tampered = mkTmp('b47l1-177-tampered-');
  fs.cpSync(backupDir, tampered, { recursive: true });
  const bakFile = fs.readdirSync(tampered).find((f) => f !== 'manifest.json');
  fs.writeFileSync(path.join(tampered, bakFile), '{"tampered": true');
  const tamDry = await restoreBackup(tampered, { projectRoot: root, homeDir: home, dryRun: true });
  assert.ok(tamDry.plan.some((e) => e.action === 'skip'), `tampered source refused in plan: ${JSON.stringify(tamDry.plan)}`);
  // with source (untampered backup) + plan + observed corrupt state all holding, restore executes
  const restored = await restoreBackup(backupDir, { projectRoot: root, homeDir: home });
  assert.equal(restored.restored, 2, `restore count: ${JSON.stringify(restored.plan)}`);
  assert.equal((await diagnoseStore({ projectRoot: root, homeDir: home })).stores.find((s) => s.kind === 'project').state, 'ok');
  assert.equal((await queryRecords(root, { projectId: identity.projectId, homeDir: home })).length, 2);
});

// --- V5-17:188 — persistent memory formats + normal ukit update reuse findings from unchanged evidence
it(title('188', SENTENCES['188'], 'driven: real installed-runtime update path — a seeded v2 store survives `ukit install --tools=none` byte-identically, the CLI still consumes the format afterwards, and freshness reuses findings while anchored sources are unchanged and refreshes when they change'), { timeout: 300_000 }, async () => {
  expectRowIdentity('188');
  const { root, home } = memoryProject('b47l1-188');
  const identity = await resolveIdentity(root, home);
  const evidence = await fileEvidenceEntry(root, 'notes/format-persist.md');
  const record = await addProjectRecord(root, home, {
    text: 'Format persistence probe with penguin wording (b47 row 188).',
    provenance: 'manual',
    projectId: identity.projectId,
    evidence: [evidence],
  });
  // findings established BEFORE the update path runs
  assert.deepEqual(await resolveRecordFreshness(record, { projectRoot: root, watermarks: {} }), { state: 'fresh', detail: 'file-match' });
  const recordsBytesBefore = fs.readFileSync(recordsPathOf(root), 'utf8');
  // the REAL normal update path over the installed runtime (offline, tools=none)
  const inst = runUkit(['install', '--tools=none'], { cwd: root, home, timeout: 240000 });
  assert.equal(inst.status, 0, `ukit install failed: ${(inst.stderr || inst.stdout).slice(-300)}`);
  // the persistent format is unchanged: same bytes, same schema, same records
  assert.equal(fs.readFileSync(recordsPathOf(root), 'utf8'), recordsBytesBefore, 'the persistent memory format survives the normal update path byte-identically');
  const doc = JSON.parse(fs.readFileSync(recordsPathOf(root), 'utf8'));
  assert.equal(doc.schemaVersion ?? doc.schema_version, 2);
  assert.equal(doc.records.length, 1);
  // the installed caller still consumes the format
  const listed = runUkit(['memory', 'v2', 'list'], { cwd: root, home });
  assert.equal(listed.status, 0, `memory v2 list failed: ${(listed.stderr || listed.stdout).slice(-300)}`);
  assert.ok(listed.stdout.includes(record.id), 'the installed CLI still reads the persistent store');
  const shown = runUkit(['memory', 'v2', 'show', record.id], { cwd: root, home });
  assert.equal(shown.status, 0);
  assert.equal(JSON.parse(shown.stdout).schema_version, 2);
  // reuse: the finding from unchanged evidence is reused after the update path
  const live = await getRecord(root, record.id, { homeDir: home });
  assert.deepEqual(await resolveRecordFreshness(live, { projectRoot: root, watermarks: {} }), { state: 'fresh', detail: 'file-match' }, 'unchanged evidence still establishes the behavior after the update path');
  // refresh: when the source changes, the same finding is refreshed
  put(root, 'notes/format-persist.md', 'evidence body for b47 lane1 — revised after install\n');
  assert.deepEqual(await resolveRecordFreshness(live, { projectRoot: root, watermarks: {} }), { state: 'stale', detail: 'file-changed' }, 'changed evidence refreshes the finding');
  // and the registry-backed identity is equally persistent across the update
  const again = await resolveIdentity(root, home);
  assert.equal(again.projectId, identity.projectId);
  assert.equal(again.source, 'registry');
});

// --- V5-17:190 — upgrade/backward-compat owner keeps canonical state; others scoped evidence
it(title('190', SENTENCES['190'], 'driven: real v1→v2 migration over seeded legacy stores — the dry-run plans without writing, the owner migrate lands canonical records through the guarded restore op with a v1 backup, a rerun is a typed no-op, a corrupt legacy file stays fail-closed, and stale writers conflict'), { timeout: 300_000 }, async () => {
  expectRowIdentity('190');
  const { root, home } = memoryProject('b47l1-190');
  seedLegacyStore(root);
  assert.equal(await needsMigration(root), true, 'legacy content is observable before migration');
  // the upgrade plan is computed WITHOUT any canonical write (owner-only policy, dry-run)
  const before = snapshotTree(root);
  const dry = await runMigration(root, { dryRun: true, homeDir: home });
  assert.equal(dry.migrated, 9, `planned records: ${dry.migrated}`);
  assert.equal(dry.corruptFiles, 0);
  for (const entry of dry.plan) {
    assert.equal(typeof entry.id, 'string');
    assert.equal(typeof entry.source, 'string');
    assert.ok(['add', 'skip', 'conflict', 'tombstoned'].includes(entry.action), `plan action ${entry.action}`);
  }
  assert.deepEqual(treeDiff(before, snapshotTree(root)), { added: [], removed: [], changed: [] }, 'a dry-run writes nothing — only the owner migrates');
  // the owner migration: canonical records land through the guarded restore op, legacy is backed up
  const real = await runMigration(root, { homeDir: home });
  assert.equal(real.migrated, 9, `migrated: ${real.migrated}`);
  assert.ok(real.backupDir && fs.existsSync(real.backupDir), 'the legacy store is backed up before the upgrade write');
  assert.ok(fs.existsSync(real.markerPath), 'the migration marker is written when no corrupt file remains');
  const marker = JSON.parse(fs.readFileSync(real.markerPath, 'utf8'));
  assert.equal(marker.counts.total, 9);
  const restored = await queryRecords(root, { homeDir: home });
  assert.equal(restored.length, 9, 'canonical state now holds exactly the migrated records');
  for (const rec of restored) {
    assert.equal(rec.schema_version, 2, 'migrated records carry the real v2 schema');
    assert.equal(rec.created_by, 'migration');
    assert.match(String(rec.provenance), /^legacy:/);
  }
  assert.equal(await needsMigration(root), false, 'needsMigration flips off after the owner write');
  // a rerun is a typed no-op (marker short-circuit): the upgrade is never applied twice
  const rerun = await runMigration(root, { homeDir: home });
  assert.deepEqual({ migrated: rerun.migrated, skipped: rerun.skipped, plan: rerun.plan }, { migrated: 0, skipped: 0, plan: [] });
  assert.deepEqual((await queryRecords(root, { homeDir: home })).map((r) => r.id).sort(), restored.map((r) => r.id).sort(), 'a rerun adds nothing canonical');
  // other roles cannot clobber canonical state: a stale-revision writer conflicts
  const live = await getRecord(root, restored[0].id, { homeDir: home });
  const stale = await mutateMemory(
    { kind: 'project', projectRoot: root, homeDir: home },
    { op: 'update', payload: { id: live.id, patch: { text: 'clobber attempt' } }, expectedRevision: live.revision + 5 },
  );
  assert.equal(stale.status, 'conflict');
  assert.equal((await getRecord(root, live.id, { homeDir: home })).text, live.text);
  // a corrupt legacy file keeps the upgrade fail-closed: marker NOT written, needsMigration stays true
  const { root: corruptRoot, home: corruptHome } = memoryProject('b47l1-190corrupt');
  put(corruptRoot, path.join('.ukit', 'storage', 'memory', 'projects', 'broken.json'), '{not json at all');
  const corruptRes = await runMigration(corruptRoot, { homeDir: corruptHome });
  assert.equal(corruptRes.corruptFiles, 1);
  assert.deepEqual(corruptRes.corrupt, ['broken.json']);
  assert.equal(fs.existsSync(corruptRes.markerPath), false, 'the marker is never written over a corrupt remainder');
  assert.equal(await needsMigration(corruptRoot), true, 'the corrupt remainder is never silently abandoned');
});
