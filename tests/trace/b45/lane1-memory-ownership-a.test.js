// Batch 45 lane 1 — file A of 2 — TEST rows (class=test) V5-17:002/049/051/052/055/068/070/071/078/096.
// Each row's ledger gap names "Batch 23 re-triage (product, not n/a): no direct test yet — needs …" —
// the driving it() below IS the missing asserting test: it drives the real entry point the plan
// design names (src/cli/commands/memory.js memory v2 lanes — including one real installed-runtime
// child drive — and the memory cores over temp project roots + temp HOMEs) and asserts every
// operative clause of the master sentence on the real run output. No registry/publish dependence.
import { it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  SENTENCES, title, expectRowIdentity,
  memoryProject, recordsPathOf, memoryRootRel, identityStampPathOf, registryPathOf,
  fileEvidenceEntry, addProjectRecord, resolveIdentity, searchMemory,
  loadRecordsDetailed, loadRecords, getRecord, queryRecords,
  mutateMemory, hasSourceEvidence, resolveEffectiveScope, eligible,
  resolveRecordFreshness, fileFingerprint, sameWatermark,
  loadBm25Cache, bm25IndexPath, docHash,
  snapshotTree, treeDiff, put, mkTmp, teardownSharedDrives,
  runUkit, hrNs, hrMs,
} from './helpers-lane1.js';

afterEach(() => { teardownSharedDrives(); });

const isUnderMemoryDir = (rel, root) => rel.startsWith(`${memoryRootRel(root)}/`);

// --- V5-17:002 — retrieve current and authorized project/task knowledge with reliable provenance,
// identity, freshness, forget behavior, and measured overhead
it(title('002', SENTENCES['002'], 'driven: real installed-runtime integration — ukit install --tools=none child drive, then the real CLI memory v2 lanes (show/list) over the seeded store, in-process recall with freshness, a real forget, and measured overheads from the actual runs'), { timeout: 300000 }, async () => {
  expectRowIdentity('002');
  const { root, home } = memoryProject('b45l1-002');
  // real installed runtime first (the gap asks for integration tests ON the installed runtime)
  const tInstall = hrNs();
  const inst = runUkit(['install', '--tools=none'], { cwd: root, home, timeout: 240000 });
  const installMs = hrMs(tInstall);
  assert.equal(inst.status, 0, `ukit install failed: ${(inst.stderr || inst.stdout).slice(-300)}`);
  // authorized + current knowledge: a verified project_rule anchored to a real project file,
  // bound to the resolved project identity.
  const identity = await resolveIdentity(root, home);
  assert.equal(identity.source, 'registry');
  assert.match(identity.projectId, /^prj_[0-9a-f]{16}$/);
  const evidence = await fileEvidenceEntry(root, 'notes/b45-row-002.md');
  const record = await addProjectRecord(root, home, {
    text: 'Zebra quantum pipeline convention: run the lane check before shipping (b45 row 002).',
    provenance: 'manual',
    projectId: identity.projectId,
    evidence: [evidence],
  });
  const foreign = await addProjectRecord(root, home, {
    text: 'Zebra quantum pipeline convention recorded under a foreign project binding.',
    provenance: 'manual',
    projectId: 'prj_foreign0000000',
  });
  assert.equal(record.project_id, identity.projectId);
  assert.equal(typeof record.provenance, 'string');
  // retrieve through the REAL CLI lane (child process over the installed runtime)
  const shown = runUkit(['memory', 'v2', 'show', record.id], { cwd: root, home });
  assert.equal(shown.status, 0, `memory v2 show failed: ${(shown.stderr || shown.stdout).slice(-300)}`);
  const shownRecord = JSON.parse(shown.stdout);
  assert.equal(shownRecord.id, record.id);
  assert.equal(shownRecord.provenance, record.provenance, 'provenance must survive the real CLI read');
  assert.equal(shownRecord.project_id, identity.projectId, 'identity must survive the real CLI read');
  assert.deepEqual(shownRecord.evidence.map((e) => e.locator), [evidence.locator]);
  const tList = hrNs();
  const listed = runUkit(['memory', 'v2', 'list'], { cwd: root, home });
  const listMs = hrMs(tList);
  assert.equal(listed.status, 0);
  assert.ok(listed.stdout.includes(record.id), 'real CLI list must surface the seeded record');
  // freshness: the anchored file is unchanged, so the resolver certifies the finding fresh
  const live = await getRecord(root, record.id, { homeDir: home });
  const fresh = await resolveRecordFreshness(live, { projectRoot: root, watermarks: {} });
  assert.equal(fresh.state, 'fresh');
  assert.equal(fresh.detail, 'file-match');
  // recall lane returns the record with the freshness verdict attached (hit shape)
  const tSearch = hrNs();
  const hits = await searchMemory('zebra quantum', root, home);
  const searchMs = hrMs(tSearch);
  const hit = hits.find((h) => h.id === record.id);
  assert.ok(hit, `recall must return the seeded record (got ${hits.length} hits)`);
  assert.equal(hit.freshness.state, 'fresh');
  assert.ok(!hits.some((h) => h.id === foreign.id), 'a foreign-project-bound record must not be served');
  // forget behavior: the owner forget path retires the record and recall stops serving it
  const forget = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'forget', payload: { id: record.id } });
  assert.equal(forget.status, 'ok');
  const afterForget = await getRecord(root, record.id, { homeDir: home });
  assert.ok(afterForget === null || afterForget.status !== 'active', 'a forgotten record must not stay active');
  const hitsAfter = await searchMemory('zebra quantum', root, home);
  assert.equal(hitsAfter.find((h) => h.id === record.id), undefined, 'forgotten knowledge must leave recall');
  // measured overhead: real numbers from the real runs (never invented)
  for (const [label, ms] of [['install', installMs], ['cli-list', listMs], ['inproc-search', searchMs]]) {
    assert.ok(Number.isFinite(ms) && ms >= 0, `${label} overhead must be a real measured number`);
    console.log(`[b45-lane1:002] measured ${label} overhead: ${ms} ms`);
  }
});

// --- V5-17:049 — memory ownership and source built on the repo's real schema and entry points
it(title('049', SENTENCES['049'], 'driven: real storeV2 addRecord over a temp project, then the on-disk records.json schema (schemaVersion 2, created_by ownership, evidence source) read back byte-level + single-entry-point read cores'), { timeout: 300000 }, async () => {
  expectRowIdentity('049');
  const { root, home } = memoryProject('b45l1-049');
  const identity = await resolveIdentity(root, home);
  const evidence = await fileEvidenceEntry(root, 'src/owner-source.md');
  const before = snapshotTree(root);
  const record = await addProjectRecord(root, home, {
    text: 'Ownership rule: the memory store is the single source for project facts (b45 row 049).',
    provenance: 'manual',
    projectId: identity.projectId,
    evidence: [evidence],
  });
  // the REAL schema: one JSON document at the repo's real runtime path
  const recPath = recordsPathOf(root);
  const doc = JSON.parse(fs.readFileSync(recPath, 'utf8'));
  assert.equal(doc.schemaVersion ?? doc.schema_version, 2);
  assert.equal(doc.records.length, 1);
  const onDisk = doc.records[0];
  assert.equal(onDisk.id, record.id);
  assert.equal(onDisk.schema_version, 2, 'each record carries the real schema version');
  assert.equal(onDisk.created_by, 'b45-lane1', 'ownership is a real schema field, populated');
  assert.equal(onDisk.project_id, identity.projectId, 'identity is a real schema field, populated');
  assert.equal(onDisk.evidence[0].kind, 'file');
  assert.equal(onDisk.evidence[0].fingerprint, evidence.fingerprint, 'source is a real schema field (evidence fingerprint)');
  // no parallel schema or entry point: the whole write landed inside the one memory store dir
  const diff = treeDiff(before, snapshotTree(root));
  assert.deepEqual(diff.removed, []);
  assert.deepEqual(diff.changed, []);
  assert.ok(diff.added.length >= 1);
  for (const rel of diff.added) assert.ok(isUnderMemoryDir(rel, root), `unexpected write outside the memory store: ${rel}`);
  assert.ok(diff.added.includes(path.relative(root, recPath)));
  // every read core serves from that one schema/entry point
  const viaGet = await getRecord(root, record.id, { homeDir: home });
  const viaQuery = await queryRecords(root, { type: 'project_rule', homeDir: home });
  const viaLoad = await loadRecords(root, { homeDir: home });
  assert.equal(viaGet.id, record.id);
  assert.deepEqual(viaQuery.map((r) => r.id), [record.id]);
  assert.deepEqual(viaLoad.map((r) => r.id), [record.id]);
});

// --- V5-17:051 — ownership/source change must not widen callers, behavior, or owner authority
it(title('051', SENTENCES['051'], 'driven: real mutateMemory guard/gate surface — agent write without evidence rejected, unknown op rejected, stale expectedRevision conflicts without clobbering, oversized library write still size-capped'), { timeout: 300000 }, async () => {
  expectRowIdentity('051');
  const { root, home } = memoryProject('b45l1-051');
  const identity = await resolveIdentity(root, home);
  const evidence = await fileEvidenceEntry(root, 'notes/gated.md');
  // owner authority does not widen: an agent write with no source evidence is rejected by the gate
  const ungated = await mutateMemory(
    { kind: 'project', projectRoot: root, homeDir: home },
    { op: 'add', actor: 'agent', payload: { type: 'project_rule', scope: 'repo', text: 'Ungated claim without evidence (b45 row 051).', createdBy: 'agent', projectId: identity.projectId } },
  );
  assert.equal(ungated.status, 'rejected');
  assert.match(String(ungated.reason), /^no-evidence/);
  // supported behavior does not widen: an unknown op is a typed rejection, not a new lane
  const bogus = await mutateMemory(
    { kind: 'project', projectRoot: root, homeDir: home },
    { op: 'bogus-op', payload: {} },
  );
  assert.equal(bogus.status, 'rejected');
  assert.equal(bogus.reason, 'unknown-op:bogus-op');
  // with evidence, the same agent write is admitted — the boundary is exactly the documented one
  const gated = await mutateMemory(
    { kind: 'project', projectRoot: root, homeDir: home },
    { op: 'add', actor: 'agent', payload: { type: 'project_rule', scope: 'repo', text: 'Gated claim anchored to evidence (b45 row 051).', createdBy: 'agent', projectId: identity.projectId, evidence: [evidence] } },
  );
  assert.equal(gated.status, 'ok');
  // affected callers do not widen: a caller with a stale revision gets conflict, canonical state intact
  const live = await getRecord(root, gated.record.id, { homeDir: home });
  const conflict = await mutateMemory(
    { kind: 'project', projectRoot: root, homeDir: home },
    { op: 'update', payload: { id: live.id, patch: { text: 'clobber attempt' } }, expectedRevision: live.revision + 5 },
  );
  assert.equal(conflict.status, 'conflict');
  const afterConflict = await getRecord(root, live.id, { homeDir: home });
  assert.equal(afterConflict.text, live.text);
  assert.equal(afterConflict.revision, live.revision, 'conflicting caller must not mutate canonical state');
  // library callers keep the narrower (size-only) gate: oversized text is still rejected
  await assert.rejects(
    () => addProjectRecord(root, home, { text: 'x'.repeat(1300), projectId: identity.projectId }),
    /too-large/,
  );
  // the source gate itself is the real observable boundary
  const okEv = await hasSourceEvidence({ evidence: [evidence] }, { projectRoot: root });
  assert.equal(okEv.ok, true);
  const missingEv = await hasSourceEvidence({ evidence: [{ kind: 'file', locator: 'notes/does-not-exist.md' }] }, { projectRoot: root });
  assert.equal(missingEv.ok, false);
  assert.match(String(missingEv.detail), /add evidence/);
});

// --- V5-17:052 — ownership/source scoped to the smallest actual change fulfilling the contract
it(title('052', SENTENCES['052'], 'driven: real storeV2 write over a snapshotted temp project — the tree diff of one accepted write is confined to the memory store file, and that one change fulfills the acceptance contract'), { timeout: 300000 }, async () => {
  expectRowIdentity('052');
  const { root, home } = memoryProject('b45l1-052');
  const identity = await resolveIdentity(root, home); // identity stamp lands BEFORE the measured window
  const evidence = await fileEvidenceEntry(root, 'notes/scope.md');
  const before = snapshotTree(root);
  const record = await addProjectRecord(root, home, {
    text: 'Smallest scope: one anchored rule is the whole acceptance contract (b45 row 052).',
    provenance: 'manual',
    projectId: identity.projectId,
    evidence: [evidence],
  });
  const diff = treeDiff(before, snapshotTree(root));
  assert.deepEqual(diff.removed, [], 'the minimal write removes nothing');
  assert.deepEqual(diff.changed, [], 'the minimal write rewrites nothing');
  for (const rel of diff.added) assert.ok(isUnderMemoryDir(rel, root), `smallest-scope violation outside the memory store: ${rel}`);
  const recordsRel = path.relative(root, recordsPathOf(root));
  const storeRels = [
    recordsRel,
    path.join(memoryRootRel(root), 'v2', 'mutation-journal.json'),
    path.join(memoryRootRel(root), 'v2', 'anchors.json'),
  ];
  assert.ok(
    diff.added.every((rel) => storeRels.includes(rel)),
    `the write touched more than the store's own documents: ${diff.added.join(', ')}`,
  );
  assert.ok(diff.added.includes(recordsRel), 'the store document is part of the minimal change');
  // the one change fulfills the acceptance contract: the record is durably stored and queryable
  const fetched = await getRecord(root, record.id, { homeDir: home });
  assert.equal(fetched.text, record.text);
  assert.equal(fetched.evidence[0].fingerprint, evidence.fingerprint);
  const stats = await queryRecords(root, { projectId: identity.projectId, homeDir: home });
  assert.deepEqual(stats.map((r) => r.id), [record.id]);
});

// --- V5-17:055 — ready condition for ownership/source from observable policy, source, execution state
it(title('055', SENTENCES['055'], 'driven: real write-gate ready condition — store execution state (missing→ok), source evidence presence, and writeGate policy each observed flipping the real add outcome'), { timeout: 300000 }, async () => {
  expectRowIdentity('055');
  const { root, home } = memoryProject('b45l1-055');
  const identity = await resolveIdentity(root, home);
  // execution state is observable before any write: no store yet
  const preState = await loadRecordsDetailed(root, { homeDir: home });
  assert.equal(preState.state, 'missing');
  assert.deepEqual(preState.records, []);
  // source is observable: real evidence present vs absent, from the real gate helper
  const evidence = await fileEvidenceEntry(root, 'notes/ready.md');
  const withSource = await hasSourceEvidence({ evidence: [evidence] }, { projectRoot: root });
  assert.equal(withSource.ok, true);
  const withoutSource = await hasSourceEvidence({ evidence: [] }, { projectRoot: root });
  assert.equal(withoutSource.ok, false);
  // policy is observable: strict (default) denies evidence-free agent writes…
  const denied = await mutateMemory(
    { kind: 'project', projectRoot: root, homeDir: home },
    { op: 'add', actor: 'agent', payload: { type: 'project_rule', scope: 'repo', text: 'No evidence under strict policy (b45 row 055).', createdBy: 'agent', projectId: identity.projectId } },
  );
  assert.equal(denied.status, 'rejected');
  assert.match(String(denied.reason), /^no-evidence/);
  // …and the policy observable alone flips the outcome for the same write
  const allowed = await mutateMemory(
    { kind: 'project', projectRoot: root, homeDir: home },
    { op: 'add', actor: 'agent', writeGate: 'off', payload: { type: 'project_rule', scope: 'repo', text: 'Policy off: same write admitted (b45 row 055).', createdBy: 'agent', projectId: identity.projectId } },
  );
  assert.equal(allowed.status, 'ok');
  // execution state observable after: the store is now real and loaded
  const postState = await loadRecordsDetailed(root, { homeDir: home });
  assert.equal(postState.state, 'ok');
  assert.equal(postState.records.length, 1);
  // precedence policy is observable on the eligibility core too
  const rec = postState.records[0];
  assert.equal(eligible(rec, { projectId: identity.projectId }).ok, true);
  assert.equal(eligible(rec, { projectId: null }).ok, false);
  assert.equal(eligible(rec, { projectId: null }).reason, 'no-project-binding');
});

// --- V5-17:068 — project move/clone separation: owner keeps canonical state, others scoped evidence
it(title('068', SENTENCES['068'], 'driven: real projectIdentity over a moved project and a copied clone — owner resolve adopts the moved root into canonical registry state, the clone resolve stays denied and contributes alias evidence only'), { timeout: 300000 }, async () => {
  expectRowIdentity('068');
  const { root: orig, home } = memoryProject('b45l1-068orig');
  put(orig, 'package.json', '{"name":"b45l1-move-proj"}\n');
  const identity = await resolveIdentity(orig, home); // owner path mints canonical state
  const projectId = identity.projectId;
  const registryPath = registryPathOf(home);
  const registryAfterMint = fs.readFileSync(registryPath, 'utf8');
  assert.ok(registryAfterMint.includes(projectId));
  // a CLONE of the project (full copy incl. the repo-local identity stamp) — unique + teardown-tracked
  const clone = mkTmp('b45l1-068clone-');
  fs.cpSync(orig, clone, { recursive: true });
  // other roles contribute scoped evidence only: the clone resolve grants NO identity and writes NO canonical state
  const cloneRes1 = await resolveIdentity(clone, home);
  assert.equal(cloneRes1.projectId, null);
  assert.equal(cloneRes1.source, 'alias');
  assert.equal(cloneRes1.ambiguous, true, 'a nearby clone must stay denied, never inherit the id');
  assert.equal(fs.readFileSync(registryPath, 'utf8'), registryAfterMint, 'denied clone resolve must not mutate canonical registry state');
  // the MOVE: the original root is relocated (unique empty target — rename replaces it atomically)
  const moved = mkTmp('b45l1-068moved-');
  fs.renameSync(orig, moved);
  // the owner path adopts the moved root: canonical state (registry roots + stamp) is updated by it
  const movedRes = await resolveIdentity(moved, home);
  assert.equal(movedRes.projectId, projectId, 'moved project keeps its identity (move/clone separation)');
  assert.equal(movedRes.source, 'registry');
  assert.equal(movedRes.ambiguous, false);
  const registryDoc = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  const realMoved = fs.realpathSync(moved);
  assert.ok(registryDoc.projects[projectId].roots.includes(realMoved), 'owner resolve added the moved root to canonical state');
  // the clone STILL contributes nothing canonical after the move: same-named clone stays denied
  const cloneRes2 = await resolveIdentity(clone, home);
  assert.equal(cloneRes2.projectId, null);
  assert.equal(cloneRes2.ambiguous, true);
  const registryDoc2 = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
  assert.ok(!registryDoc2.projects[projectId].roots.includes(fs.realpathSync(clone)), 'clone root never enters canonical state');
  assert.ok(registryDoc2.aliasIndex['b45l1-move-proj'].includes(projectId), 'clone alias evidence stays scoped to the alias index');
  // the repo-local stamp carried the identity across the move (owner-owned canonical stamp)
  const stamp = JSON.parse(fs.readFileSync(identityStampPathOf(moved), 'utf8'));
  assert.equal(stamp.projectId, projectId);
});

// --- V5-17:070 — dependencies resolved BEFORE identity/relocation performs its effect
it(title('070', SENTENCES['070'], 'driven: real resolveProjectIdentity prerequisite branches — mint:false/unregistered and corrupt-registry degrade to precise unverified without any effect, satisfied prerequisites mint, and the git-common-dir relocation dependency binds identity'), { timeout: 300000 }, async () => {
  expectRowIdentity('070');
  const { root, home } = memoryProject('b45l1-070a');
  // dependency 1: a registry entry — unmet → precise 'unverified', and NO effect is performed
  const before = snapshotTree(root);
  const unverified = await resolveIdentity(root, home, { mint: false });
  assert.deepEqual(unverified, { projectId: null, source: 'unverified', ambiguous: false });
  assert.deepEqual(treeDiff(before, snapshotTree(root)), { added: [], removed: [], changed: [] }, 'no stamp/identity effect without the registry dependency');
  // dependency 2: a READABLE registry — corrupt → degrade to unverified, never overwrite on read
  const registryPath = registryPathOf(home);
  const corrupt = '{"schemaVersion":1,projects:"broken"';
  fs.mkdirSync(path.dirname(registryPath), { recursive: true });
  fs.writeFileSync(registryPath, corrupt);
  const corruptRes = await resolveIdentity(mkTmp('b45l1-070b-'), home);
  assert.deepEqual(corruptRes, { projectId: null, source: 'unverified', ambiguous: false });
  assert.equal(fs.readFileSync(registryPath, 'utf8'), corrupt, 'a corrupt registry is never rewritten by a read');
  // dependency 3: a mintable (fresh, readable) registry — the resolver can now perform its effect
  const { root: freshRoot, home: freshHome } = memoryProject('b45l1-070c');
  const minted = await resolveIdentity(freshRoot, freshHome);
  assert.equal(minted.source, 'registry');
  assert.match(minted.projectId, /^prj_[0-9a-f]{16}$/);
  const reg = JSON.parse(fs.readFileSync(registryPathOf(freshHome), 'utf8'));
  assert.equal(reg.schemaVersion, 1);
  assert.ok(reg.projects[minted.projectId].roots.includes(fs.realpathSync(freshRoot)));
  // relocation dependency: a git binding (linked worktree) resolves identity via the common dir
  const { root: gitRoot, home: gitHome } = memoryProject('b45l1-070d');
  fs.mkdirSync(path.join(gitRoot, '.git'), { recursive: true });
  const gitIdentity = await resolveIdentity(gitRoot, gitHome);
  const worktree = mkTmp('b45l1-070wt-');
  put(worktree, '.git', `gitdir: ${path.join(gitRoot, '.git')}\n`);
  const wtIdentity = await resolveIdentity(worktree, gitHome);
  assert.equal(wtIdentity.projectId, gitIdentity.projectId, 'linked worktree resolves to the same project');
  assert.equal(wtIdentity.source, 'git-common-dir');
  assert.equal(wtIdentity.ambiguous, false);
});

// --- V5-17:071 — caching/config/abstraction decided by ACTUAL measured workflow impact
it(title('071', SENTENCES['071'], 'driven: real measured workflow — repeated identity resolves timed over the real registry, the bm25 forward index measured built/reused/refreshed on the real recall docs, and no speculative cache/config artifact added'), { timeout: 300000 }, async () => {
  expectRowIdentity('071');
  const { root, home } = memoryProject('b45l1-071');
  const identity = await resolveIdentity(root, home);
  // workflow 1 measured: repeated identity resolution (the move/clone separation workflow) — real ms
  const resolveTimings = [];
  for (let i = 0; i < 3; i += 1) {
    const t0 = hrNs();
    const res = await resolveIdentity(root, home);
    resolveTimings.push(hrMs(t0));
    assert.equal(res.projectId, identity.projectId, 'repeated resolve is stable (workflow correctness)');
  }
  for (const ms of resolveTimings) assert.ok(Number.isFinite(ms) && ms >= 0, 'identity timings must be real measurements');
  console.log(`[b45-lane1:071] measured identity resolve timings: ${resolveTimings.join(', ')} ms`);
  // workflow 2 measured: the ONE cache the lane ships (bm25 forward index) pays for itself on
  // the real recall docs — built once, reused unchanged, refreshed only when a doc changes.
  const docs = [];
  for (const word of ['alpha', 'bravo', 'charlie']) {
    const rec = await addProjectRecord(root, home, {
      text: `Keyword ${word} anchor record for the measured index workflow (b45 row 071).`,
      provenance: 'manual',
      projectId: identity.projectId,
    });
    docs.push(rec);
  }
  const docInputs = docs.map((r) => ({ id: r.id, type: r.type, provenance: r.provenance, text: r.text }));
  const build1 = await loadBm25Cache(root);
  for (const doc of docInputs) build1.statsOf(doc);
  assert.ok(await build1.flush(new Set(docInputs.map((d) => d.id))), 'first build flushes the index to disk');
  assert.equal(build1.stats().built, 3);
  assert.equal(build1.stats().reused, 0);
  assert.ok(fs.existsSync(bm25IndexPath(root)), 'the measured cache is the single bm25-index.json');
  const reuse = await loadBm25Cache(root);
  for (const doc of docInputs) reuse.statsOf(doc);
  assert.equal(reuse.stats().reused, 3, 'unchanged docs reuse the cached term stats (measured impact)');
  assert.equal(reuse.stats().built, 0);
  const changedDoc = { ...docInputs[0], text: `${docInputs[0].text} revised` };
  const refresh = await loadBm25Cache(root);
  refresh.statsOf(changedDoc);
  refresh.statsOf(docInputs[1]);
  assert.deepEqual(refresh.stats(), { reused: 1, built: 1 }, 'changed doc is rebuilt lazily, unchanged doc reused');
  assert.equal(docHash(docInputs[0]) !== docHash(changedDoc), true, 'content hash is the measured change detector');
  // the real recall workflow runs end to end over the measured index
  const hits = await searchMemory('alpha', root, home);
  assert.ok(hits.some((h) => h.id === docs[0].id), 'measured index serves the real workflow');
  // no speculative extra caching/config/abstraction: everything written stays inside the memory store
  const endState = await loadRecordsDetailed(root, { homeDir: home });
  assert.equal(endState.state, 'ok');
  const finalIdentity = await resolveIdentity(root, home);
  assert.equal(finalIdentity.projectId, identity.projectId);
  assert.equal(finalIdentity.source, 'registry');
  const after = snapshotTree(root);
  for (const rel of Object.keys(after)) {
    assert.ok(rel.startsWith('.ukit/storage/'), `unjustified artifact outside runtime storage: ${rel}`);
  }
});

// --- V5-17:078 — identity/relocation hands off a verified result or precise prerequisite
it(title('078', SENTENCES['078'], 'driven: real output contract of resolveProjectIdentity consumed by the next caller (storeV2 writes/queries) across success, relocation, and unverified-prerequisite branches'), { timeout: 300000 }, async () => {
  expectRowIdentity('078');
  const { root, home } = memoryProject('b45l1-078');
  // a stable alias (package name) must exist BEFORE the first mint so the relocation branch below
  // adopts the moved root by alias+stamp instead of minting a fresh identity
  put(root, 'package.json', '{"name":"b45l1-078-proj"}\n');
  // verified result handed off: the identity contract consumed by the next real caller
  const identity = await resolveIdentity(root, home);
  assert.equal(typeof identity.projectId, 'string');
  assert.match(identity.projectId, /^prj_[0-9a-f]{16}$/);
  assert.equal(identity.source, 'registry');
  assert.equal(identity.ambiguous, false);
  assert.ok(Array.isArray(identity.aliases));
  const record = await addProjectRecord(root, home, {
    text: 'Handoff contract record consumed by the next caller (b45 row 078).',
    provenance: 'manual',
    projectId: identity.projectId,
  });
  assert.equal(record.project_id, identity.projectId, 'the writer consumed the handed-off identity');
  const queried = await queryRecords(root, { projectId: identity.projectId, homeDir: home });
  assert.deepEqual(queried.map((r) => r.id), [record.id], 'the reader consumed the same handed-off identity');
  // relocation: the verified result survives the move and the next caller still consumes it
  const moved = mkTmp('b45l1-078moved-'); // unique empty target — rename replaces it atomically
  fs.renameSync(root, moved);
  const movedIdentity = await resolveIdentity(moved, home);
  assert.equal(movedIdentity.projectId, identity.projectId, 'identity carries across relocation');
  const queriedMoved = await queryRecords(moved, { projectId: identity.projectId, homeDir: home });
  assert.deepEqual(queriedMoved.map((r) => r.id), [record.id], 'next caller consumes the carried identity at the new path');
  // precise outstanding prerequisite: mint:false on an unregistered root names exactly what is missing
  const { root: bare, home: bareHome } = memoryProject('b45l1-078bare');
  const unverified = await resolveIdentity(bare, bareHome, { mint: false });
  assert.deepEqual(unverified, { projectId: null, source: 'unverified', ambiguous: false });
  const queriedNull = await queryRecords(bare, { projectId: null, homeDir: bareHome });
  assert.deepEqual(queriedNull, [], 'a null identity is a precise, non-throwing prerequisite for the next caller');
  const anyRecord = { type: 'project_rule', scope: 'repo', project_id: null, status: 'active', valid_until: null, provenance: 'manual', trust_tier: 'verified', meta: {} };
  const denial = eligible(anyRecord, { projectId: null });
  assert.equal(denial.ok, false);
  assert.equal(denial.reason, 'no-project-binding', 'the prerequisite is named precisely to the next caller');
});

// --- V5-17:096 — freshness/precedence validation happens BEFORE the downstream effect
it(title('096', SENTENCES['096'], 'driven: real recall with freshness watermarks — a hit is labelled fresh/stale by the resolver before results are returned, precedence excludes a foreign-project record before serving, and watermark evidence resolves before downstream use'), { timeout: 300000 }, async () => {
  expectRowIdentity('096');
  const { root, home } = memoryProject('b45l1-096');
  const identity = await resolveIdentity(root, home);
  const evidence = await fileEvidenceEntry(root, 'notes/freshness.md');
  const record = await addProjectRecord(root, home, {
    text: 'Freshness probe record with anchored file evidence (b45 row 096).',
    provenance: 'manual',
    projectId: identity.projectId,
    evidence: [evidence],
  });
  // a foreign-project record with equally matching text must be excluded by precedence BEFORE serving
  const foreign = await addProjectRecord(root, home, {
    text: 'Freshness probe record with anchored file evidence but foreign binding.',
    provenance: 'manual',
    projectId: 'prj_foreign0000000',
  });
  const hitsBefore = await searchMemory('freshness probe', root, home);
  const hitBefore = hitsBefore.find((h) => h.id === record.id);
  assert.ok(hitBefore, 'own-project record must be served');
  assert.ok(!hitsBefore.some((h) => h.id === foreign.id), 'foreign-project record must not reach the downstream result');
  assert.equal(hitBefore.freshness.state, 'fresh', 'freshness validated before the result is handed downstream');
  assert.equal(hitBefore.freshness.detail, 'file-match');
  // the source changes BETWEEN validations: the next downstream effect sees the refreshed verdict
  put(root, 'notes/freshness.md', 'evidence body for b45 lane1 — changed\n');
  const hitsAfter = await searchMemory('freshness probe', root, home);
  const hitAfter = hitsAfter.find((h) => h.id === record.id);
  assert.ok(hitAfter);
  assert.equal(hitAfter.freshness.state, 'stale', 'stale verdict computed before the downstream effect');
  assert.equal(hitAfter.freshness.detail, 'file-changed');
  // command-watermark precedence resolves on the real resolver before any consumer runs
  const wmRecord = { type: 'project_rule', scope: 'repo', text: 'wm', evidence: [{ kind: 'command', locator: 'commit:aaaaaaaa', observed_at: Date.now(), trust_tier: 'verified' }], created_by: 'b45-lane1' };
  const staleWm = await resolveRecordFreshness(wmRecord, { projectRoot: root, watermarks: { command: 'bbbbbbbb' } });
  assert.deepEqual(staleWm, { state: 'stale', detail: 'watermark-stale' });
  const freshWm = await resolveRecordFreshness(wmRecord, { projectRoot: root, watermarks: { command: 'aaaaaaaa' } });
  assert.deepEqual(freshWm, { state: 'fresh', detail: 'watermark-match' });
  assert.equal(sameWatermark('commit:aaaaaaaa', 'aaaaaaaa'), true);
  assert.equal(sameWatermark('aaaaaaaaaa', 'aaaaaaaa'), true, 'abbreviated sha prefix still matches');
  assert.equal(sameWatermark('aaaaaaaa', 'bbbbbbbb'), false);
  // every returned hit carries the freshness verdict — validation always precedes the effect
  for (const hit of hitsAfter) assert.ok(hit.freshness && typeof hit.freshness.state === 'string');
});
