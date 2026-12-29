// Batch 47 lane 1 — file B of 2 — TEST rows (class=test) V5-17:193/200/219/229/230/231/232/233/234/235.
// Each row's ledger gap names "Batch 23 re-triage (product, not n/a): no direct test yet — needs …" —
// the driving it() below IS the missing asserting test: it drives the real entry points the plan
// design names (memory v2 recall/search/check lanes of src/cli/commands/memory.js over the
// installed runtime, the memory cores, .claude/ukit/runtime/memory-validity.mjs anchor store,
// scripts/bench/{memory-corpus,memory-bench}.mjs measured workload, temp project roots + temp
// HOMEs) and asserts every operative clause of the master sentence on the real run output.
// No registry/publish dependence, no network.
import { it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  SENTENCES, title, expectRowIdentity,
  memoryProject, recordsPathOf, memoryRootRel, migrationMarkerPathOf, anchorsPathOf,
  fileEvidenceEntry, addProjectRecord, resolveIdentity, searchMemory, seedLegacyStore,
  loadRecordsDetailed, getRecord, queryRecords, updateRecord,
  mutateMemory, eligible, resolveEffectiveScope, bm25IndexPath, loadBm25Cache, search,
  getContextInjection, runMigration, needsMigration,
  checkMemorySources, formatCheckLine, findNearDuplicate, jaccard,
  CORE_MAX_LINES, CORE_LINE_MAX, CORE_FILE,
  tokenize, parseMarkdownBullets,
  withValidity, captureAnchors, loadAnchors, anchorKey, STALE_MARKER, staleSuffix,
  snapshotTree, treeDiff, put, mkTmp, teardownSharedDrives,
  runNode, runUkit, hrNs, hrMs, ROOT, MEMORY_CMD_JS, MEMORY_CORPUS, MEMORY_BENCH,
} from './helpers-lane1.js';

afterEach(() => { teardownSharedDrives(); });

// --- V5-17:193 — caching/config/abstraction for upgrade compat justified by measured impact
it(title('193', SENTENCES['193'], 'driven: real measured upgrade workflow — the v1→v2 migration timed over seeded legacy stores, the bm25 forward index measured built/reused over the migrated corpus, the shipped config knob observed flipping the real recall outcome, and no speculative cache/config artifact added'), { timeout: 300_000 }, async () => {
  expectRowIdentity('193');
  const { root, home } = memoryProject('b47l1-193');
  seedLegacyStore(root);
  // baseline: memory-tree files that exist before the upgrade workflow starts
  const memRoot = path.join(root, memoryRootRel(root));
  const walkMem = (dir, rel, out) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walkMem(path.join(dir, e.name), r, out);
      else out.add(r);
    }
  };
  const before = new Set();
  if (fs.existsSync(memRoot)) walkMem(memRoot, '', before);
  // measured workflow 1: the upgrade itself — real wall-clock over the real migration entry point
  const t0 = hrNs();
  const mig = await runMigration(root, { homeDir: home });
  const migrateMs = hrMs(t0);
  assert.ok(Number.isFinite(migrateMs) && migrateMs >= 0, 'the migration timing must be a real measurement');
  assert.equal(mig.migrated, 9);
  console.log(`[b47-lane1:193] measured v1->v2 migration over 9 legacy records: ${migrateMs} ms`);
  // measured workflow 2: the ONE shipped cache pays for itself over the upgraded corpus
  const identity = await resolveIdentity(root, home);
  const extra = await addProjectRecord(root, home, {
    text: 'Post-upgrade record with unique narwhal wording (b47 row 193).',
    provenance: 'manual',
    projectId: identity.projectId,
  });
  assert.ok((await searchMemory('narwhal', root, home)).some((h) => h.id === extra.id), 'recall serves the upgraded corpus');
  assert.ok(fs.existsSync(bm25IndexPath(root)), 'the real search flushed the measured cache');
  const docInputs = (await queryRecords(root, { homeDir: home })).map((r) => ({ id: r.id, type: r.type, provenance: r.provenance, text: r.text }));
  // pass 1: the real search built only the doc it scored — the first full-corpus pass builds the rest
  const warm = await loadBm25Cache(root);
  for (const d of docInputs) warm.statsOf(d);
  await warm.flush(new Set(docInputs.map((d) => d.id)));
  // pass 2 (the measured claim): a warm index reuses every unchanged doc and rebuilds nothing
  const reuse = await loadBm25Cache(root);
  for (const d of docInputs) reuse.statsOf(d);
  const measured = reuse.stats();
  assert.ok(measured.reused >= 9, `unchanged docs reuse cached term stats (measured): ${JSON.stringify(measured)}`);
  assert.equal(measured.built, 0, 'nothing is rebuilt without a change — the cache is justified by measured reuse');
  console.log(`[b47-lane1:193] measured index reuse over ${docInputs.length} upgraded docs: ${JSON.stringify(measured)}`);
  // measured workflow 3: the shipped config knob actually flows into the real recall outcome
  const inst = runUkit(['install', '--tools=none'], { cwd: root, home, timeout: 240000 });
  assert.equal(inst.status, 0, `ukit install failed: ${(inst.stderr || inst.stdout).slice(-300)}`);
  const on = runUkit(['memory', 'recall', 'narwhal'], { cwd: root, home });
  assert.equal(on.status, 0, `recall with default config failed: ${(on.stderr || on.stdout).slice(-300)}`);
  assert.ok(on.stdout.includes('narwhal'), 'with memory enabled the recall lane hands over the measured context');
  put(root, '.ukit/storage/config.json', JSON.stringify({ memory: { enabled: false } }));
  const off = runUkit(['memory', 'recall', 'narwhal'], { cwd: root, home });
  assert.notEqual(off.status, 0, 'the disabled knob must fail the recall lane');
  assert.match(`${off.stdout}\n${off.stderr}`, /Memory recall is disabled/);
  // no speculative extra caching/config/abstraction: every memory-tree file is pre-upgrade,
  // a documented migration artifact, or shipped installer scaffolding (pinned by installPipeline.main1)
  const after = new Set();
  walkMem(memRoot, '', after);
  for (const rel of after) {
    if (before.has(rel) || rel === 'projects/.gitkeep' || rel === 'sessions/.gitkeep') continue;
    assert.ok(
      rel === 'v2/records.json' || rel === 'v2/migrated-from-v1.json' || rel === 'v2/mutation-journal.json'
        || rel === 'v2/anchors.json' || rel === 'bm25-index.json' || rel.startsWith('v1-backup-'),
      `speculative upgrade artifact: ${rel}`,
    );
  }
});

// --- V5-17:200 — persistent formats / normal update hands off result or precise prerequisite
it(title('200', SENTENCES['200'], 'driven: real migration output contract — per-record plan entries with typed actions, a marker with counts, a v1 backup dir, the migrated records consumed by the next caller with the real v2 schema, and precise prerequisites for empty and corrupt legacy stores'), { timeout: 300_000 }, async () => {
  expectRowIdentity('200');
  const { root, home } = memoryProject('b47l1-200');
  seedLegacyStore(root);
  // precise empty prerequisite: no legacy content at all → typed empty, nothing written
  const { root: bare, home: bareHome } = memoryProject('b47l1-200bare');
  const bareRes = await runMigration(bare, { homeDir: bareHome });
  assert.deepEqual({ migrated: bareRes.migrated, skipped: bareRes.skipped, plan: bareRes.plan, corruptFiles: bareRes.corruptFiles, backupDir: bareRes.backupDir },
    { migrated: 0, skipped: 0, plan: [], corruptFiles: 0, backupDir: null });
  assert.equal(await needsMigration(bare), false);
  // dry-run: the full per-record plan is handed to the caller before any write
  const dry = await runMigration(root, { dryRun: true, homeDir: home });
  assert.equal(dry.migrated, 9);
  for (const entry of dry.plan) {
    assert.ok(typeof entry.id === 'string' && typeof entry.source === 'string'
      && typeof entry.action === 'string' && typeof entry.reason === 'string',
    `plan entry shape: ${JSON.stringify(entry)}`);
  }
  assert.equal(fs.existsSync(migrationMarkerPathOf(root)), false, 'a dry-run never writes the marker');
  // real migration: verified result handed to the next caller (marker + backup + records)
  const real = await runMigration(root, { homeDir: home });
  assert.equal(real.migrated, 9);
  assert.ok(fs.existsSync(real.markerPath), 'the marker exists for the next caller');
  const marker = JSON.parse(fs.readFileSync(real.markerPath, 'utf8'));
  assert.equal(marker.counts.total, 9);
  assert.equal(marker.counts.skipped, 0);
  assert.ok(marker.migratedAt > 0);
  assert.ok(real.backupDir && fs.existsSync(path.join(real.backupDir, 'user.json')), 'the v1 legacy source is preserved in the backup dir');
  assert.ok(fs.existsSync(path.join(real.backupDir, 'projects', 'legacy-proj.json')));
  // the next real caller consumes the migrated records through the read cores
  const rules = await queryRecords(root, { type: 'project_rule', homeDir: home });
  const legacyRule = rules.find((r) => r.provenance === 'legacy:user-rules');
  assert.ok(legacyRule, 'the migrated user rule is queryable');
  assert.equal(legacyRule.schema_version, 2);
  assert.equal(legacyRule.created_by, 'migration');
  assert.equal(legacyRule.text, 'Legacy user rule: always run the lane check before shipping (b47 legacy).');
  const decision = (await queryRecords(root, { homeDir: home })).find((r) => r.provenance === 'legacy:decisions');
  assert.equal(decision.text, 'Legacy decision: incremental index over full rebuilds — measured reuse wins', 'the decision what/why mapping is the real output contract');
  // precise outstanding prerequisite: a corrupt legacy file names itself, and the marker stays absent
  const { root: corrupt, home: corruptHome } = memoryProject('b47l1-200corrupt');
  put(corrupt, path.join('.ukit', 'storage', 'memory', 'user.json'), JSON.stringify({ rules: ['Legible rule (b47 row 200).'], updatedAt: 1 }));
  put(corrupt, path.join('.ukit', 'storage', 'memory', 'projects', 'broken.json'), '}}{{nope');
  const corruptRes = await runMigration(corrupt, { homeDir: corruptHome });
  assert.deepEqual(corruptRes.corrupt, ['broken.json'], 'the corrupt file is named precisely');
  assert.equal(corruptRes.corruptFiles, 1);
  assert.equal(corruptRes.migrated, 1, 'the legible source still migrates');
  assert.equal(fs.existsSync(corruptRes.markerPath), false, 'no marker while a corrupt file remains');
  assert.equal(await needsMigration(corrupt), true, 'the next caller knows the upgrade is not complete');
});

// --- V5-17:219 — scoped support digest + authoritative source links reuse/refresh
it(title('219', SENTENCES['219'], 'driven: real memory-validity anchor store — records and markdown docs are anchored to authoritative file states (sha1+size) in the one anchors.json digest, unchanged sources reuse the valid verdict, changed/deleted sources refresh to changed/missing, and the validity policy switch is observable'), { timeout: 300_000 }, async () => {
  expectRowIdentity('219');
  const { root, home } = memoryProject('b47l1-219');
  const identity = await resolveIdentity(root, home);
  put(root, 'src/anchor-a.md', 'anchor source a for b47 row 219\n');
  put(root, 'docs/guide.md', 'anchor source b for b47 row 219\n');
  const evidence = await fileEvidenceEntry(root, 'src/anchor-a.md');
  const record = await addProjectRecord(root, home, {
    text: 'Digest probe record anchoring src/anchor-a.md and docs/guide.md (b47 row 219).',
    provenance: 'manual',
    projectId: identity.projectId,
    evidence: [evidence],
  });
  const mdDoc = { type: 'markdown', provenance: 'docs/memory/notes.md:1', text: 'Digest probe note referencing docs/guide.md and src/anchor-a.md (b47 row 219).', id: 'md-probe', created_at: Date.now() };
  // write-time anchoring through the real capture entry point
  const captured = await captureAnchors(root, [record, mdDoc]);
  assert.equal(captured, 2, `both anchorable docs captured: ${captured}`);
  // the one scoped digest document holds the authoritative source links
  const store = await loadAnchors(root);
  const recKey = anchorKey(record);
  const mdKey = anchorKey(mdDoc);
  assert.equal(recKey, `rec:${record.id}`);
  assert.ok(mdKey.startsWith('md:docs/memory/notes.md:'), `markdown anchor key: ${mdKey}`);
  for (const key of [recKey, mdKey]) {
    const entry = store.anchors[key];
    assert.ok(entry, `missing anchor entry for ${key}`);
    assert.ok(entry.commit === null || /^[0-9a-f]{40}$/.test(String(entry.commit)), `anchor commit is null outside git or a real sha: ${String(entry.commit)}`);
    const fileRels = Object.keys(entry.files ?? {});
    assert.ok(fileRels.length >= 1, `entry ${key} links at least one file`);
    for (const rel of fileRels) {
      assert.ok(['src/anchor-a.md', 'docs/guide.md'].includes(rel), `authoritative link rel: ${rel}`);
      assert.match(entry.files[rel].sha1, /^[0-9a-f]{40}$/, 'the digest pins the file sha1');
      assert.ok(Number.isFinite(entry.files[rel].size));
    }
  }
  assert.ok(fs.existsSync(anchorsPathOf(root)), 'the digest lives at its one scoped path');
  // reuse: unchanged sources → the valid verdict, no stale marker
  const validRec = await withValidity(root, [record]);
  assert.equal(validRec[0].validity, undefined, 'unchanged source reuses the valid verdict');
  assert.equal(staleSuffix(validRec[0]), '');
  const validMd = await withValidity(root, [mdDoc]);
  assert.equal(validMd[0].validity, undefined);
  // refresh: a changed source flips the verdict to changed with the real stale marker
  put(root, 'docs/guide.md', 'anchor source b for b47 row 219 — revised content that differs\n');
  const changedMd = await withValidity(root, [mdDoc]);
  assert.equal(changedMd[0].validity, 'changed');
  assert.ok(staleSuffix(changedMd[0]).includes(STALE_MARKER), `stale marker appended: ${JSON.stringify(staleSuffix(changedMd[0]))}`);
  // a deleted source outranks: missing
  fs.rmSync(path.join(root, 'src/anchor-a.md'));
  const missingRec = await withValidity(root, [record]);
  assert.equal(missingRec[0].validity, 'missing');
  // policy observable: the validity switch disables the whole digest lane
  process.env.UKIT_MEMORY_VALIDITY = '0';
  try {
    assert.equal(await captureAnchors(root, [mdDoc]), 0);
    const untouched = await withValidity(root, [mdDoc]);
    assert.equal(untouched[0].validity, undefined, 'with validity off the docs are returned untouched');
  } finally {
    delete process.env.UKIT_MEMORY_VALIDITY;
  }
  // no parallel digest: the memory tree still holds only documented store artifacts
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
    assert.ok(rel === 'v2/records.json' || rel === 'v2/anchors.json' || rel === 'v2/mutation-journal.json', `unexpected digest artifact: ${rel}`);
  }
});

// --- V5-17:229 — mismatched identity/scope reconciled before use at retrieval + measured workload
it(title('229', SENTENCES['229'], 'driven: real recall under mismatched bindings — a foreign and an unbound project id serve nothing of ours until reconciled, candidate-scope input never becomes authority, and the real bench workload over a generated corpus reports zero scope leak, zero false authority, and a lossless write burst'), { timeout: 300_000 }, async () => {
  expectRowIdentity('229');
  const { root, home } = memoryProject('b47l1-229');
  const identity = await resolveIdentity(root, home);
  const record = await addProjectRecord(root, home, {
    text: 'Reconciliation probe with unique walrus wording (b47 row 229).',
    provenance: 'manual',
    projectId: identity.projectId,
  });
  // mismatched source identity: a foreign binding serves nothing of ours
  const foreignHits = await searchMemory('walrus', root, home, { extra: { projectId: 'prj_foreign0000000' } });
  assert.ok(!foreignHits.some((h) => h.id === record.id), 'a foreign project id must not serve our records');
  // unbound identity: repo scope is policy-denied before any result is used
  assert.equal(resolveEffectiveScope({ projectId: null }, 'repo').denied, true);
  assert.deepEqual(await searchMemory('walrus', root, home, { scope: 'repo', extra: { projectId: null } }), [], 'an unbound repo-scope retrieval is denied before use');
  // candidate scope: unreviewed input never gains authority even with matching text
  const candidate = await addProjectRecord(root, home, {
    text: 'Reconciliation probe with unique walrus wording contributed as candidate (b47 row 229).',
    provenance: 'manual',
    projectId: identity.projectId,
    trustTier: 'candidate',
  });
  assert.ok(!((await searchMemory('walrus', root, home, { limit: 10 })).some((h) => h.id === candidate.id)), 'candidate-scope input is not served');
  // reconciliation: resolve the real identity, then the same retrieval serves our record
  const reconciled = await resolveIdentity(root, home);
  assert.equal(reconciled.projectId, identity.projectId);
  assert.ok((await searchMemory('walrus', root, home)).some((h) => h.id === record.id), 'after reconciliation the record is served');
  // measured workload: the real bench over the generated corpus (local, offline)
  const corpusDir = mkTmp('b47l1-229-corpus-');
  const gen = runNode([MEMORY_CORPUS, '--out', corpusDir, '--tier', 'small', '--seed', '47'], { timeout: 120000 });
  assert.equal(gen.status, 0, `corpus generation failed: ${(gen.stderr || gen.stdout).slice(-400)}`);
  assert.ok(fs.existsSync(path.join(corpusDir, 'records.json')) && fs.existsSync(path.join(corpusDir, 'manifest.json')));
  const reportPath = path.join(mkTmp('b47l1-229-report-'), 'report.json');
  const bench = runNode([MEMORY_BENCH, '--fixture-root', corpusDir, '--out', reportPath, '--runs', '1', '--surfaces', 'inproc', '--variants', 'lexical'], { timeout: 280000 });
  assert.equal(bench.status, 0, `bench failed: ${(bench.stderr || bench.stdout).slice(-400)}`);
  const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
  assert.equal(report.complete, true, `bench verdicts: ${JSON.stringify(report.verdicts)}`);
  const lexical = report.variants.lexical;
  assert.equal(lexical.verdict, 'measured', `lexical verdict: ${lexical.verdict}`);
  assert.equal(lexical.correctness.scopeLeakRate, 0, `measured scope leak: ${lexical.correctness.scopeLeakRate}`);
  assert.equal(lexical.correctness.falseAuthorityRate, 0, `measured false authority: ${lexical.correctness.falseAuthorityRate}`);
  assert.ok(Number.isFinite(lexical.latency?.p95) && lexical.latency.p95 >= 0, 'a real measured p95 latency');
  assert.equal(report.writeBurst.lostUpdates, 0, 'the measured write burst lost no update');
  assert.equal(report.writeBurst.persisted, report.writeBurst.expected);
  console.log(`[b47-lane1:229] measured bench: p@5=${lexical.correctness.precisionAt5} p95=${lexical.latency.p95} burst=${report.writeBurst.persisted}/${report.writeBurst.expected}`);
});

// --- V5-17:230 — real user retrieval hands off verified result or precise prerequisite
it(title('230', SENTENCES['230'], 'driven: real recall output contract — in-process retrieval and context injection hand a verified result (hit shape + non-empty injection) to the next caller, an empty store hands a precise empty, and the installed recall lane returns the injection or the typed no-context line'), { timeout: 300_000 }, async () => {
  expectRowIdentity('230');
  const { root, home } = memoryProject('b47l1-230');
  const identity = await resolveIdentity(root, home);
  // precise prerequisite: an empty store hands an empty injection, never a guess
  assert.equal(await getContextInjection('current task', identity.projectId, { projectRoot: root, homeDir: home }), '');
  // verified result: seed a record and hand it to the next caller through the real contract
  const record = await addProjectRecord(root, home, {
    text: 'Recall handoff probe with unique puffin wording (b47 row 230).',
    provenance: 'manual',
    projectId: identity.projectId,
  });
  const hits = await searchMemory('puffin', root, home);
  const hit = hits.find((h) => h.id === record.id);
  assert.ok(hit, 'recall serves the seeded record');
  for (const key of ['id', 'snippet', 'freshness']) assert.ok(hit[key] !== undefined, `hit carries ${key}`);
  assert.equal(typeof hit.freshness.state, 'string', 'the freshness verdict rides the hit');
  const injection = await getContextInjection('puffin', identity.projectId, { projectRoot: root, homeDir: home });
  assert.equal(typeof injection, 'string');
  assert.ok(injection.length > 0, 'a seeded store hands a real compact context to the next caller');
  assert.ok(injection.includes('puffin'), 'the handed-over context carries the retrieved content');
  // the installed recall lane consumes the same contract end to end
  const inst = runUkit(['install', '--tools=none'], { cwd: root, home, timeout: 240000 });
  assert.equal(inst.status, 0, `ukit install failed: ${(inst.stderr || inst.stdout).slice(-300)}`);
  const recall = runUkit(['memory', 'recall', 'puffin'], { cwd: root, home });
  assert.equal(recall.status, 0, `recall failed: ${(recall.stderr || recall.stdout).slice(-300)}`);
  assert.ok(recall.stdout.includes('puffin'), 'the installed recall lane hands the verified injection over');
  // precise prerequisite at the installed lane: a non-matching query is a typed no-context line
  const noHit = runUkit(['memory', 'recall', 'zzzqqq totally unmatched query'], { cwd: root, home });
  assert.equal(noHit.status, 0);
  assert.match(noHit.stdout, /No relevant memory context found\./);
  // and the empty-store prerequisite is equally precise in-process after the CLI drives
  const { root: empty, home: emptyHome } = memoryProject('b47l1-230empty');
  const emptyIdentity = await resolveIdentity(empty, emptyHome);
  assert.deepEqual(await searchMemory('puffin', empty, emptyHome), []);
  assert.equal(await getContextInjection('puffin', emptyIdentity.projectId, { projectRoot: empty, homeDir: emptyHome }), '');
});

// --- V5-17:231 — real user retrieval reached from the package entry, owned by the identified caller
it(title('231', SENTENCES['231'], 'driven: real installed-entry trace for retrieval — package bin → cli index → commands/memory.js recall/search lanes → retrieval.getContextInjection/search verified from the sources, real `memory search` and `memory recall` child drives serving the owning core record'), { timeout: 300_000 }, async () => {
  expectRowIdentity('231');
  // source references: package → installed entry point → the retrieval caller lanes
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.bin.ukit, 'bin/ukit');
  const cliSrc = fs.readFileSync(path.join(ROOT, 'src', 'cli', 'index.js'), 'utf8');
  assert.match(cliSrc, /^  memory: \(\) => import\('\.\/commands\/memory\.js'\),$/m);
  assert.match(cliSrc, /\(await load\.memory\(\)\)\.runMemory\(\{/);
  assert.match(cliSrc, /command === 'memory'/);
  const memSrc = fs.readFileSync(MEMORY_CMD_JS, 'utf8');
  assert.match(memSrc, /import \{ expand, getContextInjection, search \} from '\.\.\/\.\.\/core\/memory\/retrieval\.js'/);
  assert.match(memSrc, /subcommand === 'recall'/);
  assert.match(memSrc, /subcommand === 'search'/);
  // real drives over the installed runtime
  const { root, home } = memoryProject('b47l1-231');
  const inst = runUkit(['install', '--tools=none'], { cwd: root, home, timeout: 240000 });
  assert.equal(inst.status, 0, `ukit install failed: ${(inst.stderr || inst.stdout).slice(-300)}`);
  const identity = await resolveIdentity(root, home);
  const record = await addProjectRecord(root, home, {
    text: 'Retrieval entry trace with unique puffin wording (b47 row 231).',
    provenance: 'manual',
    projectId: identity.projectId,
  });
  // `memory search` reaches the owning retrieval core: the printed id is the core record id
  const searchOut = runUkit(['memory', 'search', 'puffin'], { cwd: root, home });
  assert.equal(searchOut.status, 0, `memory search failed: ${(searchOut.stderr || searchOut.stdout).slice(-300)}`);
  assert.ok(searchOut.stdout.includes(record.id), `search output carries the owning record id: ${searchOut.stdout.slice(0, 200)}`);
  const owned = await search('puffin', 'all', 10, { projectRoot: root, homeDir: home, projectId: identity.projectId });
  assert.ok(owned.some((h) => h.id === record.id), 'the owning retrieval core serves the same record');
  // `memory recall` reaches the owning context-injection core
  const recallOut = runUkit(['memory', 'recall', 'puffin'], { cwd: root, home });
  assert.equal(recallOut.status, 0, `memory recall failed: ${(recallOut.stderr || recallOut.stdout).slice(-300)}`);
  assert.ok(recallOut.stdout.includes('puffin'), 'the recall lane hands over the owned context');
  const ownedInjection = await getContextInjection('puffin', identity.projectId, { projectRoot: root, homeDir: home });
  assert.ok(ownedInjection.includes('puffin'), 'the owned core produces the same injection content');
  // measured overhead of the real retrieval drives (real numbers, never invented)
  const t0 = hrNs();
  await search('puffin', 'all', 10, { projectRoot: root, homeDir: home, projectId: identity.projectId });
  const searchMs = hrMs(t0);
  assert.ok(Number.isFinite(searchMs) && searchMs >= 0);
  console.log(`[b47-lane1:231] measured in-process retrieval over the installed project: ${searchMs} ms`);
  // a mistyped recall is a typed error from the installed entry point (owned, not swallowed)
  const noQuery = runUkit(['memory', 'recall'], { cwd: root, home });
  assert.notEqual(noQuery.status, 0);
  assert.match(`${noQuery.stdout}\n${noQuery.stderr}`, /Missing task\/query/);
});

// --- V5-17:232 — integrated validation and report built on the real schema and entry points
it(title('232', SENTENCES['232'], 'driven: real `ukit memory check --json` over violating markdown sources — the shipped report schema (ok/violations/warnings/stats) from the real checker cores, typed codes for near-duplicate, overlong line and secret, and the same verdicts from the in-process core'), { timeout: 300_000 }, async () => {
  expectRowIdentity('232');
  const { root, home } = memoryProject('b47l1-232');
  const longLine = `- ${'x'.repeat(450)}`;
  put(root, 'docs/MEMORY.md', [
    '# Memory',
    '',
    '- [id: alpha] The retrieval digest validates the scoped anchor report for batch rows with plenty of unique words',
    '- [id: beta] The retrieval digest validates the scoped anchor report for batch rows with plenty of unique wording',
    longLine,
    '- [id: leak] api token GITHUB_TOKEN=ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef123456',
    '',
  ].join('\n'));
  put(root, 'docs/memory/extra.md', '- detail note naming docs/memory/extra-peer.md\n');
  put(root, 'docs/memory/extra-peer.md', '- peer detail note\n');
  // the real CLI lane: structured JSON report, non-zero exit on violations
  const out = runUkit(['memory', 'check', '--json'], { cwd: root, home });
  assert.equal(out.status, 1, `check exit: ${out.status} — ${(out.stderr || out.stdout).slice(-300)}`);
  const report = JSON.parse(out.stdout);
  assert.equal(report.ok, false);
  assert.ok(Array.isArray(report.violations) && report.violations.length >= 3, `violations: ${JSON.stringify(report.violations)}`);
  const checkedSources = ['docs/MEMORY.md', 'docs/memory/extra.md', 'docs/memory/extra-peer.md'];
  for (const v of report.violations) {
    assert.ok(typeof v.file === 'string' && Number.isFinite(v.line) && typeof v.code === 'string' && typeof v.message === 'string', `violation shape: ${JSON.stringify(v)}`);
    assert.ok(checkedSources.includes(v.file), `violation names a checked source: ${v.file}`);
  }
  const codes = new Set(report.violations.map((v) => v.code));
  for (const expected of ['near-duplicate', 'line-too-long', 'secret-detected']) {
    assert.ok(codes.has(expected), `expected typed code ${expected} (got ${[...codes].join(', ')})`);
  }
  assert.ok(report.stats.files >= 3, `checked files: ${report.stats.files}`);
  assert.ok(report.stats.bullets >= 6, `checked bullets: ${report.stats.bullets}`);
  assert.ok(Number.isFinite(report.stats.coreLines) && Number.isFinite(report.stats.coreBytes), 'core size stats are real');
  // the same verdicts from the in-process core (the CLI is a caller, not a parallel checker)
  const res = await checkMemorySources(root, {
    sources: ['docs/MEMORY.md', 'docs/memory/extra.md', 'docs/memory/extra-peer.md'],
    engine: { tokenize, parseMarkdownBullets },
    scan: (text) => ({ labels: String(text).includes('GITHUB_TOKEN=') ? ['github-token'] : [] }),
  });
  assert.equal(res.ok, false);
  assert.deepEqual(new Set(res.violations.map((v) => v.code)), codes, 'the in-process core reports the same typed codes');
  // the shipped constants are the real bounds the codes enforce
  assert.equal(CORE_MAX_LINES, 150);
  assert.equal(CORE_LINE_MAX, 400);
  assert.equal(CORE_FILE, 'docs/MEMORY.md');
  const nearDup = findNearDuplicate(
    'The retrieval digest validates the scoped anchor report for batch rows with plenty of unique words',
    [{ id: 'peer', text: 'The retrieval digest validates the scoped anchor report for batch rows with plenty of unique wording' }],
    tokenize,
  );
  assert.ok(nearDup && nearDup.similarity >= 0.8, `near-dup similarity: ${nearDup?.similarity}`);
  assert.equal(typeof formatCheckLine(res), 'string');
  assert.match(formatCheckLine(res), /^\[UKit memory\] docs\/MEMORY\.md:\d+ line-too-long/);
  // a clean source set reports ok
  const { root: clean, home: cleanHome } = memoryProject('b47l1-232clean');
  put(clean, 'docs/MEMORY.md', '# Memory\n\n- [id: clean] One clean note about nothing sensitive (b47 row 232).\n');
  const cleanOut = runUkit(['memory', 'check', '--json'], { cwd: clean, home: cleanHome });
  assert.equal(cleanOut.status, 0, `clean check exit: ${cleanOut.status}`);
  assert.equal(JSON.parse(cleanOut.stdout).ok, true);
});

// --- V5-17:233 — retrieval behaves safely if input or capability changes between decision and execution
it(title('233', SENTENCES['233'], 'driven: real decision→execution capability changes — a record archived between a planned and an executed query, a text edit, the store document removed, and the memory capability disabled mid-flight all yield safe, current-state results'), { timeout: 300_000 }, async () => {
  expectRowIdentity('233');
  const { root, home } = memoryProject('b47l1-233');
  const identity = await resolveIdentity(root, home);
  const recA = await addProjectRecord(root, home, { text: 'Capability probe alpha with tern wording (b47 row 233).', provenance: 'manual', projectId: identity.projectId });
  const recB = await addProjectRecord(root, home, { text: 'Capability probe beta with skua wording (b47 row 233).', provenance: 'manual', projectId: identity.projectId, type: 'derived_fact' });
  // decision phase: the query plans against the current store
  const planned = await searchMemory('capability probe', root, home);
  assert.deepEqual(planned.map((h) => h.id).sort(), [recA.id, recB.id].sort());
  // capability change 1: the record is retired between decision and execution
  const retire = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'archive', payload: { id: recA.id } });
  assert.equal(retire.status, 'ok');
  const afterArchive = await searchMemory('capability probe', root, home);
  assert.ok(!afterArchive.some((h) => h.id === recA.id), 'the retired record leaves the executed result (no stale decision)');
  assert.ok(afterArchive.some((h) => h.id === recB.id), 'the live record is still served safely');
  // capability change 2: the text changes — execution sees the CURRENT content
  await updateRecord(root, recB.id, { text: 'Capability probe beta now names albatross wording (b47 row 233).' }, { homeDir: home });
  assert.ok((await searchMemory('albatross', root, home)).some((h) => h.id === recB.id));
  // capability change 3: the store document itself vanishes — execution degrades safely
  fs.rmSync(recordsPathOf(root));
  assert.deepEqual(await searchMemory('capability probe', root, home), []);
  const detailed = await loadRecordsDetailed(root, { homeDir: home });
  assert.ok(['missing', 'empty'].includes(detailed.state), `store state observable: ${detailed.state}`);
  assert.deepEqual(await getContextInjection('capability probe', identity.projectId, { projectRoot: root, homeDir: home }), '');
  // capability change 4: the memory capability is disabled between decision and execution — typed refusal
  const inst = runUkit(['install', '--tools=none'], { cwd: root, home, timeout: 240000 });
  assert.equal(inst.status, 0, `ukit install failed: ${(inst.stderr || inst.stdout).slice(-300)}`);
  const seeded = await addProjectRecord(root, home, { text: 'Capability probe gamma with gannet wording (b47 row 233).', provenance: 'manual', projectId: identity.projectId });
  const plannedRecall = runUkit(['memory', 'recall', 'gannet'], { cwd: root, home });
  assert.equal(plannedRecall.status, 0, `recall before the flip failed: ${(plannedRecall.stderr || plannedRecall.stdout).slice(-300)}`);
  put(root, '.ukit/storage/config.json', JSON.stringify({ memory: { enabled: false } }));
  const flipped = runUkit(['memory', 'recall', 'gannet'], { cwd: root, home });
  assert.notEqual(flipped.status, 0, 'a disabled capability must refuse, not serve stale decisions');
  assert.match(`${flipped.stdout}\n${flipped.stderr}`, /Memory recall is disabled/);
  assert.ok(seeded.id, 'the decision-phase record stays durable across the capability flip');
});

// --- V5-17:234 — validation/report change must not widen callers, behavior, or owner authority
it(title('234', SENTENCES['234'], 'driven: real check read-only surface — the check writes nothing anywhere, --file scoping bounds the report to named files, an unknown --file is a typed clean pass, the store is never mutated, and the oversized-core bound is enforced by the shipped constants'), { timeout: 300_000 }, async () => {
  expectRowIdentity('234');
  const { root, home } = memoryProject('b47l1-234');
  const identity = await resolveIdentity(root, home);
  const record = await addProjectRecord(root, home, { text: 'Check authority probe with heron wording (b47 row 234).', provenance: 'manual', projectId: identity.projectId });
  const longCore = ['# Memory', '', ...Array.from({ length: 160 }, (_, i) => `- [id: item${i}] Filler note number ${i} for the core cap probe with distinct padding words ${i * 7}.`), ''].join('\n');
  put(root, 'docs/MEMORY.md', longCore);
  put(root, 'docs/memory/violating.md', `- ${'y'.repeat(1600)}`);
  const storeBytes = fs.readFileSync(recordsPathOf(root), 'utf8');
  // affected callers do not widen: a check is a pure read — nothing is written anywhere
  const before = snapshotTree(root);
  const out = runUkit(['memory', 'check', '--json'], { cwd: root, home });
  assert.equal(out.status, 1, `check exit: ${out.status}`);
  const report = JSON.parse(out.stdout);
  assert.equal(report.ok, false);
  const codes = new Set(report.violations.map((v) => v.code));
  assert.ok(codes.has('core-over-lines'), `expected the core cap code (got ${[...codes].join(', ')})`);
  assert.ok(codes.has('bullet-too-long'), 'the detail-file bound is enforced too');
  assert.deepEqual(treeDiff(before, snapshotTree(root)), { added: [], removed: [], changed: [] }, 'the check must not write any file');
  // supported behavior does not widen: --file scoping restricts the report to the named files
  const scoped = await checkMemorySources(root, {
    sources: ['docs/MEMORY.md', 'docs/memory/violating.md'],
    engine: { tokenize, parseMarkdownBullets },
    files: ['docs/MEMORY.md'],
  });
  assert.ok(scoped.violations.length > 0, 'the scoped report still names the core');
  for (const v of scoped.violations) assert.equal(v.file, 'docs/MEMORY.md', `scoped violation file: ${v.file}`);
  // an unknown --file is a typed clean pass, not a crash: no violation is reported while every
  // source is still read (the documented files contract limits only the report)
  const unknownFile = await checkMemorySources(root, {
    sources: ['docs/MEMORY.md', 'docs/memory/violating.md'],
    engine: { tokenize, parseMarkdownBullets },
    files: ['docs/memory/nope.md'],
  });
  assert.equal(unknownFile.ok, true);
  assert.deepEqual(unknownFile.violations, []);
  assert.deepEqual(unknownFile.warnings, []);
  assert.equal(unknownFile.stats.files, 2, 'every source is still read under an unknown --file');
  // owner authority does not widen: the store bytes and the eligibility verdicts are untouched
  assert.equal(fs.readFileSync(recordsPathOf(root), 'utf8'), storeBytes, 'the check never mutates canonical state');
  assert.deepEqual(eligible(record, { projectId: identity.projectId }), { ok: true, reason: 'ok' });
  // the shipped bound constants are unchanged by the report lane
  assert.equal(CORE_MAX_LINES, 150);
  assert.equal(CORE_LINE_MAX, 400);
  assert.equal(CORE_FILE, 'docs/MEMORY.md');
  // a clean scoped check passes
  const clean = await checkMemorySources(root, { sources: ['docs/memory/nope.md'], engine: { tokenize, parseMarkdownBullets } });
  assert.equal(clean.ok, true);
});

// --- V5-17:235 — validation/report scoped to the smallest change fulfilling its contract
it(title('235', SENTENCES['235'], 'driven: real minimal fix cycle — one violating line is named at file:line by the check, fixing exactly that line flips the report to OK, the only file that changes is the fixed source, and each check run itself writes nothing'), { timeout: 300_000 }, async () => {
  expectRowIdentity('235');
  const { root, home } = memoryProject('b47l1-235');
  const violating = `- ${'z'.repeat(430)}`;
  const cleanLine = '- [id: keep] A clean note that must survive the minimal fix untouched (b47 row 235).';
  put(root, 'docs/MEMORY.md', `# Memory\n\n${cleanLine}\n${violating}\n`);
  put(root, 'docs/memory/other.md', '- unrelated clean note\n');
  // the report names the exact violation
  const first = await checkMemorySources(root, { sources: ['docs/MEMORY.md', 'docs/memory/other.md'], engine: { tokenize, parseMarkdownBullets } });
  assert.equal(first.ok, false);
  assert.equal(first.violations.length, 1, `exactly one violation: ${JSON.stringify(first.violations)}`);
  assert.equal(first.violations[0].code, 'line-too-long');
  assert.equal(first.violations[0].file, 'docs/MEMORY.md');
  assert.equal(first.violations[0].line, 4, `violating line: ${first.violations[0].line}`);
  const fixed = `- shortened violating note that now fits the ${CORE_LINE_MAX} char bound (b47 row 235)`;
  assert.ok(fixed.length <= CORE_LINE_MAX);
  // smallest actual change: edit ONLY the violating line
  const beforeFix = snapshotTree(root);
  put(root, 'docs/MEMORY.md', `# Memory\n\n${cleanLine}\n${fixed}\n`);
  const fixDiff = treeDiff(beforeFix, snapshotTree(root));
  assert.deepEqual(fixDiff.added, [], 'the fix adds no file');
  assert.deepEqual(fixDiff.removed, [], 'the fix removes no file');
  assert.deepEqual(fixDiff.changed, ['docs/MEMORY.md'], 'only the fixed source changes');
  // the acceptance contract now holds: the report is OK, the clean note survives untouched
  const after = await checkMemorySources(root, { sources: ['docs/MEMORY.md', 'docs/memory/other.md'], engine: { tokenize, parseMarkdownBullets } });
  assert.equal(after.ok, true, `violations after fix: ${JSON.stringify(after.violations)}`);
  assert.deepEqual(after.violations, []);
  assert.equal(after.stats.bullets, first.stats.bullets, 'no note was added or removed by the fix');
  const coreText = fs.readFileSync(path.join(root, 'docs/MEMORY.md'), 'utf8');
  assert.ok(coreText.includes(cleanLine), 'the clean note survived the minimal fix');
  // each check run writes nothing — the report lane stays read-only across the whole cycle
  const beforeCheck = snapshotTree(root);
  await checkMemorySources(root, { sources: ['docs/MEMORY.md', 'docs/memory/other.md'], engine: { tokenize, parseMarkdownBullets } });
  assert.deepEqual(treeDiff(beforeCheck, snapshotTree(root)), { added: [], removed: [], changed: [] }, 'the check wrote nothing');
  // the CLI reports the same OK verdict on the fixed source set
  const cliOut = runUkit(['memory', 'check', '--json'], { cwd: root, home });
  assert.equal(cliOut.status, 0, `CLI check exit: ${cliOut.status}`);
  assert.equal(JSON.parse(cliOut.stdout).ok, true);
});
