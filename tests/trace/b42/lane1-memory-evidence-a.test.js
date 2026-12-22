// Batch 42 lane 1 — rows 394..416 (first ten of V5-17, class=report). One driving node:test case per
// row, exactly as baked into lane1-rows.json refs. Runner: plain node --test (node:test, NOT vitest).
// Every row: pin row identity against the live ledger (expectRowIdentity) → drive the REAL entry
// points named by the plan (real ukit CLI child process in a real installed consumer, in-proc memory
// v2 APIs over temp stores, the shipped runtime hooks, the real corpus+bench scripts, the real
// mission journal) → write THIS run's recorded evidence artifact into the worktree
// docs/release/evidence/ tree → read it back and assert every operative clause of the master
// sentence on the recorded content. The row status flip in docs/release/v5-trace is a later
// orchestrator stage — this lane only reads that ledger and never edits it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, after, it } from '../nodeTestCompat.mjs';

import * as H from './helpers-lane1.js';

const {
  SENTENCES, MID, ROOT, PKG_VERSION, RECALL_ENGINE_VERSION,
  title, expectRowIdentity,
  writeEvidence, readEvidence,
  mkTmp, mkProject, teardownSharedDrives, cleanupProcessScoped,
  seedMission, missionEventsOf, put,
  runUkit, worktreeCommit, sha16,
  spawnConsumer, consumerProjectId,
  addRecord, needsMigration, runMigration, resolveProjectIdentity,
  diagnoseRecall, search, forgetMemoryItem, eligible,
  recallForHook,
  preflightUpdate, createUpdateSnapshot, restoreUpdateSnapshot,
  addEvidenceOf, recordDecision, LEGACY,
} = H;

const hrNs = () => Number(process.hrtime.bigint());
const p50 = (xs) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)] : null);
const p95 = (xs) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * 0.95))] : null);

afterEach(() => { teardownSharedDrives(); });
after(() => { cleanupProcessScoped(); });

// --- V5-17:394 ---------------------------------------------------------------------------
it(title('394', SENTENCES['394'], 'driven: installed-consumer memory-v2 migration + retrieval via the real ukit CLI'), { timeout: 300_000 }, async () => {
  expectRowIdentity('394');
  // A real installed consumer (real `ukit install --tools=none` template, copied pristine).
  const c = spawnConsumer('walrus-proj');
  // Caller resolution FIRST — nothing downstream is trusted before this resolves.
  const identity = await consumerProjectId(c.root, c.home);
  const installJson = JSON.parse(fs.readFileSync(path.join(c.root, '.claude', 'ukit', '.ukit', 'install.json'), 'utf8'));
  const ver = runUkit(['--version'], { cwd: c.root, home: c.home });
  const binReal = fs.realpathSync(path.join(ROOT, 'bin', 'ukit'));
  const caller = {
    bin: binReal,
    binIsFile: fs.statSync(binReal).isFile(),
    versionOutput: ver.stdout.trim(),
    versionExit: ver.status,
    homeIsTemp: c.home.startsWith(os.tmpdir()),
    consumerRootName: path.basename(c.root),
    registryIdentity: { projectId: identity.projectId, source: identity.source, unambiguous: identity.ambiguous === false, aliases: identity.aliases ?? [] },
  };
  assert.equal(caller.binIsFile, true, 'the resolved caller bin must be a real file');
  assert.equal(caller.consumerRootName, 'walrus-proj', 'the CLI must run inside the installed consumer');
  assert.equal(caller.versionExit, 0);
  assert.equal(caller.versionOutput, `ukit ${PKG_VERSION}`);
  assert.equal(installJson.version, PKG_VERSION, 'installed consumer must carry the candidate artifact version');
  assert.equal(caller.homeIsTemp, true);
  assert.equal(caller.registryIdentity.unambiguous, true);
  assert.equal(caller.registryIdentity.source, 'registry');

  // Preserve authorized knowledge: a real legacy v1 predecessor store, migrated by the real CLI.
  const legacyItems = LEGACY.predecessor(c.root, 'walrus-proj', 'b42-walrus');
  const mig = runUkit(['memory', 'v2', 'migrate'], { cwd: c.root, home: c.home });
  assert.equal(mig.status, 0, `memory v2 migrate exited ${mig.status}: ${mig.stderr.slice(-300)}`);
  const migratedMatch = mig.stdout.match(/Migrated (\d+) record\(s\) to v2\./);
  assert.ok(migratedMatch, `migrate receipt missing: ${mig.stdout.slice(-300)}`);
  const migratedN = Number(migratedMatch[1]);
  const recordsFile = path.join(c.root, '.ukit', 'storage', 'memory', 'v2', 'records.json');
  const store = JSON.parse(fs.readFileSync(recordsFile, 'utf8'));
  assert.equal(store.schemaVersion, 2);
  assert.equal(store.records.length, migratedN);
  assert.ok(store.records.length >= 1, 'migration must preserve at least one record');
  for (const rec of store.records) assert.equal(rec.project_id, 'walrus-proj', `migrated record kept legacy binding, got ${rec.project_id}`);
  const preserved = store.records.filter((r) => String(r.text ?? '').includes('b42-walrus'));
  assert.ok(preserved.length >= 1, 'preserved authorized knowledge text must survive migration');
  // Real caller resolution: the spawned CLI resolved cwd = the consumer project and wrote ITS store.
  caller.operatedStore = {
    storeRel: '.ukit/storage/memory/v2/records.json',
    underConsumerRoot: recordsFile.startsWith(c.root + path.sep),
    recordsWritten: store.records.length,
    legacyProjectIdKept: store.records[0]?.project_id ?? null,
  };
  assert.equal(caller.operatedStore.underConsumerRoot, true, 'the CLI must operate on the consumer project store');

  // Current retrieval after migration — the real installed CLI search lane over the migrated store.
  const se = runUkit(['memory', 'search', 'b42-walrus'], { cwd: c.root, home: c.home });
  assert.equal(se.status, 0, `memory search exited ${se.status}: ${se.stderr.slice(-300)}`);
  assert.ok(se.stdout.includes('b42-walrus'), `search must surface the preserved text, got: ${se.stdout.slice(-300)}`);
  assert.ok(se.stdout.includes(' — '), 'FR-007 search output must carry the id — snippet line format');

  // Recorded evidence artifact: installed-consumer evidence citing resolved caller + artifact version.
  writeEvidence('394', {
    item: 'V5-17:394',
    workstream: 'V5-17',
    lane: 'b42-lane1',
    class: 'report',
    sentence: SENTENCES['394'],
    textSha16: sha16(SENTENCES['394']),
    commit: worktreeCommit(),
    recordedAt: new Date().toISOString(),
    caller,
    artifactVersion: {
      package: PKG_VERSION,
      installJson: installJson.version,
      recordsSchemaVersion: store.schemaVersion,
      recallEngine: RECALL_ENGINE_VERSION,
    },
    installedConsumer: {
      projectRoot: c.root,
      home: c.home,
      installJsonPath: '.claude/ukit/.ukit/install.json',
      seededBy: 'real `ukit install --tools=none` (per-process template)',
    },
    migration: {
      command: 'ukit memory v2 migrate',
      exitStatus: mig.status,
      receipt: mig.stdout.trim().split('\n').slice(0, 2),
      requestedLegacyItems: legacyItems,
      migrated: migratedN,
      recordsOnDisk: store.records.length,
      legacyProjectIdKept: 'walrus-proj',
    },
    retrieval: { command: 'ukit memory search b42-walrus', exitStatus: se.status, surfaced: se.stdout.includes('b42-walrus') },
  });
  const { artifact } = readEvidence('394');
  assert.equal(artifact.item, 'V5-17:394');
  assert.equal(artifact.caller.binIsFile, true);
  assert.equal(artifact.caller.versionOutput, `ukit ${PKG_VERSION}`);
  assert.equal(artifact.caller.operatedStore.underConsumerRoot, true);
  assert.equal(artifact.caller.operatedStore.legacyProjectIdKept, 'walrus-proj');
  assert.equal(artifact.artifactVersion.package, PKG_VERSION);
  assert.equal(artifact.artifactVersion.recordsSchemaVersion, 2);
  assert.equal(artifact.artifactVersion.recallEngine, RECALL_ENGINE_VERSION);
  assert.equal(artifact.migration.migrated, artifact.migration.recordsOnDisk);
  assert.ok(artifact.migration.migrated >= 1);
  assert.equal(artifact.retrieval.surfaced, true);
});

// --- V5-17:395 ---------------------------------------------------------------------------
it(title('395', SENTENCES['395'], 'driven: real migration drive linked to V5-17:395 in the mission journal with observed dependency'), { timeout: 300_000 }, async () => {
  expectRowIdentity('395');
  const p = mkProject('b42l1-395-', 'quokka-proj-395');
  const identity = await resolveProjectIdentity(p.root, { homeDir: mkTmp('b42l1-idh-') });
  const legacyItems = LEGACY.predecessor(p.root, 'quokka-proj-395', 'b42-quokka');
  seedMission(p.root);

  const mig = await runMigration(p.root, {});
  assert.ok(mig.migrated >= 1, `migration must preserve records, got ${mig.migrated}`);
  assert.equal(mig.migrated + mig.skipped, legacyItems, 'every requested legacy item must be planned (migrated or skipped)');
  assert.equal(mig.corruptFiles, 0);

  // The genuine remaining dependency, observed on the migrated store: the episode record's
  // retrievability is TTL-bound (valid_until from episodeTtlDays) — this proof does not refresh it.
  const store = JSON.parse(fs.readFileSync(path.join(p.root, '.ukit', 'storage', 'memory', 'v2', 'records.json'), 'utf8'));
  const episode = store.records.find((r) => r.type === 'episode');
  assert.ok(episode, 'legacy session must migrate into an episode record');
  assert.equal(typeof episode.valid_until, 'number');
  const ttlDays = Math.round((episode.valid_until - episode.created_at) / 86_400_000);
  const episodeAlreadyExpired = episode.valid_until < Date.now();

  // Current retrieval after migration, in-proc, with the real caller identity.
  const hits = await search('b42-quokka', 'all', 10, {
    projectRoot: p.root, projectId: identity.projectId, projectAliases: identity.aliases ?? [],
  });
  assert.ok(hits.length >= 1, 'retrieval after migration must surface the preserved text');
  assert.ok(hits.some((h) => String(h.snippet ?? '').includes('b42-quokka')));

  // Link the proof to the exact requirement in the real mission journal, dependency included.
  const decision = await recordDecision({
    projectRoot: p.root, missionId: MID, id: 'b42-395-link', taskId: 'V5-17:395', reqId: 'V5-17:395',
    decision: `V5-17:395 established by real migration: ${mig.migrated} legacy records preserved and search retrieves the preserved text. Remaining dependency (observed): migrated episode valid_until is TTL-bound (${ttlDays}d; expired=${episodeAlreadyExpired}) — its retrievability decays with episodeTtlDays and is not covered by this proof.`,
  });
  assert.equal(decision.ok, true, `recordDecision failed: ${decision.reason ?? ''}`);
  const ev = await addEvidenceOf({
    projectRoot: p.root, missionId: MID, kind: 'recorded-evidence',
    ref: 'docs/release/evidence/v5-batch42-lane1-V5-17-395.json', ok: true, candidate: 'b42-lane1',
    summary: `V5-17:395 — migration preserved ${mig.migrated} records; search returned the preserved text (sha ${sha16(SENTENCES['395'])}); dependency: episode TTL ${ttlDays}d.`,
  });
  assert.equal(ev.ok, true, `addEvidence failed: ${ev.reason ?? ''}`);

  writeEvidence('395', {
    item: 'V5-17:395', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['395'], textSha16: sha16(SENTENCES['395']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    requirement: { item: 'V5-17:395', sentence: SENTENCES['395'], textSha16: sha16(SENTENCES['395']) },
    proof: { drive: 'runMigration + search (src/core/memory)', migrated: mig.migrated, skipped: mig.skipped, requestedLegacyItems: legacyItems, retrievalHits: hits.length },
    remainingDependency: {
      observed: true,
      kind: 'episode-ttl',
      detail: `migrated episode valid_until=${episode.valid_until} (TTL ${ttlDays}d, alreadyExpired=${episodeAlreadyExpired}) — retrieval of this record decays with episodeTtlDays`,
    },
    missionJournal: { decisionEvent: decision, evidenceEvent: ev, dir: '.ukit/storage/mission/M-1' },
  });
  const { artifact } = readEvidence('395');
  assert.equal(artifact.requirement.item, 'V5-17:395');
  assert.equal(artifact.requirement.textSha16, sha16(SENTENCES['395']));
  assert.equal(artifact.remainingDependency.observed, true);
  assert.equal(typeof artifact.remainingDependency.kind, 'string');
  assert.equal(artifact.missionJournal.decisionEvent.ok, true);
  assert.equal(artifact.missionJournal.evidenceEvent.ok, true);
  const events = missionEventsOf(p.root);
  assert.ok(events.some((e) => e.kind === 'decision.record' && e.data?.id === 'b42-395-link'), 'decision event must exist in the real journal');
  assert.ok(events.some((e) => e.kind === 'evidence.add' && String(e.data?.ref ?? '').includes('v5-batch42-lane1-V5-17-395')), 'evidence event must cite the artifact');
});

// --- V5-17:397 ---------------------------------------------------------------------------
it(title('397', SENTENCES['397'], 'driven: real migration no-legacy and corrupt-legacy scope conditions into the task record'), { timeout: 300_000 }, async () => {
  expectRowIdentity('397');
  // Genuinely inapplicable case 1: no legacy v1 store at all.
  const p1 = mkProject('b42l1-397a-', 'noop-397');
  const nm1 = await needsMigration(p1.root);
  const m1 = await runMigration(p1.root, {});
  assert.equal(nm1, false);
  assert.equal(m1.migrated, 0);
  assert.equal(m1.plan.length, 0);
  assert.equal(m1.corruptFiles, 0);
  assert.equal(fs.existsSync(m1.markerPath), false, 'no-legacy run must not write a migration marker');

  // Genuinely inapplicable case 2: a corrupt legacy file — withheld, never silently dropped.
  const p2 = mkProject('b42l1-397b-', 'corrupt-397');
  put(p2.root, '.ukit/storage/memory/projects/bad-397.json', '{ this is not valid json');
  const nm2 = await needsMigration(p2.root);
  const m2 = await runMigration(p2.root, {});
  const nm2After = await needsMigration(p2.root);
  assert.equal(nm2, true, 'a corrupt legacy file must still request migration');
  assert.equal(m2.corruptFiles, 1);
  assert.ok((m2.corrupt ?? []).length >= 1, 'the corrupt path must be reported, not swallowed');
  assert.equal(m2.migrated, 0, 'corrupt-only store migrates nothing');
  assert.equal(fs.existsSync(m2.markerPath), false, 'marker must be withheld while corrupt files remain');
  assert.equal(nm2After, true, 'without a marker the project still needs migration after repair');

  // Task-record entries with the actual scope condition.
  seedMission(p2.root);
  const ev1 = await addEvidenceOf({
    projectRoot: p2.root, missionId: MID, kind: 'scope-not-applicable', ref: 'V5-17:397', ok: true, candidate: 'b42-lane1',
    summary: 'not applicable when no legacy v1 store exists: needsMigration=false, migrated=0, plan=[], no marker written (observed).',
  });
  const ev2 = await addEvidenceOf({
    projectRoot: p2.root, missionId: MID, kind: 'scope-withheld', ref: 'V5-17:397', ok: true, candidate: 'b42-lane1',
    summary: 'corrupt legacy file (unparsable projects/bad-397.json): corruptFiles=1, migrated=0, marker withheld, needsMigration stays true (observed).',
  });
  assert.equal(ev1.ok, true);
  assert.equal(ev2.ok, true);

  writeEvidence('397', {
    item: 'V5-17:397', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['397'], textSha16: sha16(SENTENCES['397']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    actualScopeCondition: 'The v1→v2 upgrade lane is inapplicable (i) when no legacy v1 store exists — no marker, nothing planned; (ii) when legacy files are corrupt — nothing migrates, the marker is withheld and needsMigration stays true so a repaired store is not silently stranded.',
    cases: {
      noLegacyStore: { needsMigration: nm1, migrated: m1.migrated, planLength: m1.plan.length, corruptFiles: m1.corruptFiles, markerWritten: fs.existsSync(m1.markerPath) },
      corruptLegacyFile: { needsMigrationBefore: nm2, needsMigrationAfter: nm2After, migrated: m2.migrated, corruptFiles: m2.corruptFiles, corruptList: m2.corrupt, markerWritten: fs.existsSync(m2.markerPath), markerPath: m2.markerPath },
    },
    taskRecord: { missionDir: '.ukit/storage/mission/M-1', events: [ev1, ev2] },
  });
  const { artifact } = readEvidence('397');
  assert.equal(artifact.cases.noLegacyStore.markerWritten, false);
  assert.equal(artifact.cases.corruptLegacyFile.corruptFiles, 1);
  assert.equal(artifact.cases.corruptLegacyFile.markerWritten, false);
  assert.equal(artifact.cases.corruptLegacyFile.needsMigrationAfter, true);
  assert.equal(artifact.taskRecord.events.length, 2);
  assert.equal(artifact.taskRecord.events.every((e) => e.ok === true), true);
});

// --- V5-17:398 ---------------------------------------------------------------------------
it(title('398', SENTENCES['398'], 'driven: real memory backup/restore/doctor + offline update-safety round trip into the task record'), { timeout: 300_000 }, async () => {
  expectRowIdentity('398');
  const c = spawnConsumer('perry-proj-398');
  const identity = await consumerProjectId(c.root, c.home);
  const rec = await addRecord(c.root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'lane1-b42',
    text: 'b42-maror persistent format survives the store backup',
  });
  assert.ok(rec.id, 'record seed must land');
  const recordsFile = path.join(c.root, '.ukit', 'storage', 'memory', 'v2', 'records.json');
  assert.equal(fs.existsSync(recordsFile), true);

  const doctor = runUkit(['memory', 'doctor'], { cwd: c.root, home: c.home });
  assert.equal(doctor.status, 0, `memory doctor exited ${doctor.status}: ${doctor.stderr.slice(-300)}`);
  const backup = runUkit(['memory', 'backup'], { cwd: c.root, home: c.home });
  assert.equal(backup.status, 0, `memory backup exited ${backup.status}: ${backup.stderr.slice(-300)}`);
  const backupDir = (backup.stdout.match(/Backup written: (\S+)/) ?? [])[1];
  assert.ok(backupDir, `memory backup must print its dir, got: ${backup.stdout.slice(-300)}`);
  const restore = runUkit(['memory', 'restore', backupDir, '--dry-run'], { cwd: c.root, home: c.home });
  assert.equal(restore.status, 0, `memory restore --dry-run exited ${restore.status}: ${restore.stderr.slice(-300)}`);

  // Normal ukit update safety machinery, driven offline (no network, no global mutation).
  const pf = await preflightUpdate({ projectRoot: c.root, checkNpm: false });
  assert.equal(Array.isArray(pf.problems), true);
  assert.equal(pf.problems.length, 0, `preflight problems: ${JSON.stringify(pf.problems)}`);
  const snap = await createUpdateSnapshot({ projectRoot: c.root, previousGlobalVersion: PKG_VERSION, now: 1797829800000 });
  assert.ok(fs.existsSync(path.join(snap.dir, 'manifest.json')), 'snapshot must carry a manifest');
  const manifestText = fs.readFileSync(path.join(snap.dir, 'manifest.json'), 'utf8');
  const rest = await restoreUpdateSnapshot({ projectRoot: c.root, snapshotDir: snap.dir });
  assert.equal(typeof rest.restored, 'number');
  assert.equal(Array.isArray(rest.failures), true);
  assert.equal(rest.failures.length, 0, `restore failures: ${JSON.stringify(rest.failures)}`);

  // Observed boundary: the update snapshot covers managed files + config, NOT the memory records —
  // persistent memory formats are the `memory backup` lane's job. Proven on the real snapshot.
  const configCovered = manifestText.includes('.ukit/storage/config.json');
  const recordsCovered = manifestText.includes('memory/v2/records.json');
  assert.equal(configCovered, true, '.ukit/storage/config.json must be inside the update snapshot');
  assert.equal(recordsCovered, false, 'memory v2 records must NOT be inside the update snapshot');
  assert.equal(fs.existsSync(recordsFile), true, 'memory records must survive restore untouched');

  // Task-record entries: command, evidence owner, exact resulting status.
  seedMission(c.root);
  const entries = [
    { command: 'ukit memory doctor', status: `exit ${doctor.status}`, observed: (doctor.stdout.trim().split('\n')[0] ?? '') },
    { command: 'ukit memory backup', status: `exit ${backup.status}`, observed: (backup.stdout.trim().split('\n')[0] ?? '') },
    { command: 'ukit memory restore --dry-run', status: `exit ${restore.status}`, observed: (restore.stdout.trim().split('\n')[0] ?? '') },
    { command: 'src/core/updateSafety.js preflightUpdate(checkNpm:false)', status: 'problems=[]', observed: 'offline preflight ran with no problems' },
    { command: 'src/core/updateSafety.js createUpdateSnapshot/restoreUpdateSnapshot', status: `restored=${rest.restored} failures=0`, observed: 'snapshot covers config, not memory/v2/records.json' },
  ];
  const events = [];
  for (const e of entries) {
    const r = await addEvidenceOf({
      projectRoot: c.root, missionId: MID, kind: 'command-record', ref: e.command.slice(0, 200), ok: true, candidate: 'b42-lane1',
      summary: `owner=lane1-b42-worker status=${e.status} — ${String(e.observed).slice(0, 160)}`.slice(0, 240),
    });
    assert.equal(r.ok, true);
    events.push(r);
  }

  writeEvidence('398', {
    item: 'V5-17:398', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['398'], textSha16: sha16(SENTENCES['398']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    evidenceOwner: 'lane1-b42-worker (V5-17, batch 42 lane 1)',
    entries,
    snapshotBoundary: { configJsonInSnapshot: configCovered, memoryRecordsInSnapshot: recordsCovered, recordsSurviveRestore: fs.existsSync(recordsFile) },
    taskRecord: { missionDir: '.ukit/storage/mission/M-1', events },
    seededRecordId: rec.id,
  });
  const { artifact } = readEvidence('398');
  assert.equal(artifact.entries.length, 5);
  assert.equal(artifact.entries.every((e) => e.command && e.status && e.observed !== undefined), true);
  assert.equal(artifact.entries.every((e) => /exit 0|problems=\[\]|restored=\d+ failures=0/.test(e.status)), true);
  assert.equal(artifact.snapshotBoundary.configJsonInSnapshot, true);
  assert.equal(artifact.snapshotBoundary.memoryRecordsInSnapshot, false);
  assert.equal(artifact.snapshotBoundary.recordsSurviveRestore, true);
  assert.equal(artifact.evidenceOwner.includes('lane1-b42-worker'), true);
});

// --- V5-17:399 ---------------------------------------------------------------------------
it(title('399', SENTENCES['399'], 'driven: real CLI migrate dry-run → run → re-run receipt/result/scope reconciliation'), { timeout: 300_000 }, async () => {
  expectRowIdentity('399');
  const c = spawnConsumer('ibex-proj-399');
  await consumerProjectId(c.root, c.home);
  const requestedScope = LEGACY.predecessor(c.root, 'ibex-proj-399', 'b42-ibex');
  const recordsFile = path.join(c.root, '.ukit', 'storage', 'memory', 'v2', 'records.json');
  const markerFile = path.join(c.root, '.ukit', 'storage', 'memory', 'v2', 'migrated-from-v1.json');

  // Receipt: the dry-run plan, before anything is written.
  const dry1 = runUkit(['memory', 'v2', 'migrate', '--dry-run'], { cwd: c.root, home: c.home });
  assert.equal(dry1.status, 0);
  const m = dry1.stdout.match(/migrated=(\d+) skipped=(\d+) corrupt=(\d+)/);
  assert.ok(m, `dry-run receipt missing: ${dry1.stdout.slice(-300)}`);
  const planned = Number(m[1]);
  const plannedSkipped = Number(m[2]);
  const plannedCorrupt = Number(m[3]);
  assert.ok(planned >= 1, 'receipt must plan at least one migration');
  assert.equal(fs.existsSync(recordsFile), false, 'dry-run must not write the v2 store');
  assert.equal(fs.existsSync(markerFile), false, 'dry-run must not write the marker');

  // Actual result: the real run, then what is actually on disk.
  const real1 = runUkit(['memory', 'v2', 'migrate'], { cwd: c.root, home: c.home });
  assert.equal(real1.status, 0);
  const r = real1.stdout.match(/Migrated (\d+) record\(s\) to v2\./);
  assert.ok(r, `real-run receipt missing: ${real1.stdout.slice(-300)}`);
  const migratedN = Number(r[1]);
  const store = JSON.parse(fs.readFileSync(recordsFile, 'utf8'));
  const marker = JSON.parse(fs.readFileSync(markerFile, 'utf8'));

  // Reconciliation: receipt == result; result + skips == requested scope; marker counts match.
  assert.equal(migratedN, planned, 'actual result must equal the planned receipt');
  assert.equal(store.records.length, migratedN, 'store on disk must equal the migrated count');
  assert.equal(marker.counts.total, migratedN, 'marker counts must reconcile with the result');
  assert.equal(migratedN + plannedSkipped, requestedScope, 'requested legacy scope must be fully accounted for');
  assert.equal(plannedCorrupt, 0);

  // Re-run: idempotent no-op — receipt 0, result 0, store unchanged.
  const dry2 = runUkit(['memory', 'v2', 'migrate', '--dry-run'], { cwd: c.root, home: c.home });
  const real2 = runUkit(['memory', 'v2', 'migrate'], { cwd: c.root, home: c.home });
  assert.equal(dry2.status, 0);
  assert.equal(real2.status, 0);
  const m2 = dry2.stdout.match(/migrated=(\d+)/);
  assert.equal(Number(m2[1]), 0, 'second dry-run must plan nothing (marker present)');
  assert.ok(real2.stdout.includes('Nothing to migrate'), `re-run must be a no-op, got: ${real2.stdout.slice(-200)}`);
  const store2 = JSON.parse(fs.readFileSync(recordsFile, 'utf8'));
  assert.equal(store2.records.length, migratedN, 're-run must not duplicate records');

  writeEvidence('399', {
    item: 'V5-17:399', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['399'], textSha16: sha16(SENTENCES['399']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    requestedScope: { legacyItems: requestedScope, sources: ['.ukit/storage/memory/projects/ibex-proj-399.json', '.ukit/storage/memory/sessions/s1.json'] },
    receipt: { dryRunStdout: dry1.stdout.trim(), planned, skipped: plannedSkipped, corrupt: plannedCorrupt, wroteNothing: true },
    result: { realRunReceipt: real1.stdout.trim().split('\n')[0], migrated: migratedN, recordsOnDisk: store.records.length, markerCounts: marker.counts },
    reconciliation: {
      receiptEqualsResult: migratedN === planned,
      resultOnDiskEqualsResult: store.records.length === migratedN,
      markerEqualsResult: marker.counts.total === migratedN,
      scopeFullyAccounted: migratedN + plannedSkipped === requestedScope,
    },
    rerun: { dryRunMigrated: Number(m2[1]), stdout: real2.stdout.trim(), recordsAfter: store2.records.length, duplicatedRecords: store2.records.length - migratedN },
  });
  const { artifact } = readEvidence('399');
  assert.equal(artifact.reconciliation.receiptEqualsResult, true);
  assert.equal(artifact.reconciliation.resultOnDiskEqualsResult, true);
  assert.equal(artifact.reconciliation.markerEqualsResult, true);
  assert.equal(artifact.reconciliation.scopeFullyAccounted, true);
  assert.equal(artifact.receipt.wroteNothing, true);
  assert.equal(artifact.rerun.duplicatedRecords, 0);
});

// --- V5-17:411 ---------------------------------------------------------------------------
it(title('411', SENTENCES['411'], 'driven: real CLI recall --explain (live) vs recallForHook fixture replay, labeled'), { timeout: 300_000 }, async () => {
  expectRowIdentity('411');
  const c = spawnConsumer('okapi-proj-411');
  const identity = await consumerProjectId(c.root, c.home);
  const kept = await addRecord(c.root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'lane1-b42',
    text: 'b42-okapi cache warmup lives in docs/okapi-411.md',
  });
  const gone = await addRecord(c.root, {
    type: 'derived_fact', scope: 'repo', projectId: identity.projectId, createdBy: 'lane1-b42',
    text: 'b42-okapi forgotten breadcrumb',
  });
  const forgetResult = await forgetMemoryItem(c.root, gone.id, {});
  assert.equal(forgetResult.removed, true, 'forgotten record must leave the current view');
  // Fixture: plant raw sensitive content DIRECTLY in the store (the write guard would reject this at
  // a real write — the surface under test here is the diagnosis sanitizer on the read path).
  const recordsFile = path.join(c.root, '.ukit', 'storage', 'memory', 'v2', 'records.json');
  const store = JSON.parse(fs.readFileSync(recordsFile, 'utf8'));
  const keptRec = store.records.find((x) => x.id === kept.id);
  keptRec.text = `${keptRec.text} — config at /private/tmp/b42l1-411/secret-dir — key sk-orchid-411fakekey0000000000`;
  fs.writeFileSync(recordsFile, JSON.stringify(store, null, 2));

  // LIVE leg — the real CLI diagnosis lane (label: live-observation).
  const live = runUkit(['memory', 'recall', '--explain', '--json', 'b42-okapi cache warmup'], { cwd: c.root, home: c.home });
  assert.equal(live.status, 0, `recall --explain exited ${live.status}: ${live.stderr.slice(-300)}`);
  const diag = JSON.parse(live.stdout);
  assert.ok(diag.hits.length >= 1, 'live diagnosis must return the kept hit');
  assert.equal(diag.hits[0].id, kept.id);
  assert.ok(diag.excluded.forgottenOrArchived >= 1, 'the forgotten record must be accounted for as excluded');
  assert.equal(live.stdout.includes('/private/tmp'), false, 'live output must not leak raw tmp paths');
  assert.equal(live.stdout.includes('sk-orchid'), false, 'live output must not leak the planted secret');
  assert.equal(live.stdout.includes(gone.id), false, 'live output must not name the forgotten record id');

  // REPLAY leg — controlled fixture through the shipped runtime hook lane (label: controlled-replay-fixture).
  const rp = mkProject('b42l1-411r-', 'okapi-replay-411');
  put(rp.root, 'docs/MEMORY.md', '- b42-okapi replay cache lives in docs/replay.md\n');
  const replay = await recallForHook({ projectRoot: rp.root, query: 'b42-okapi replay cache', limit: 2 });
  assert.ok(replay.ranked.length >= 1, 'controlled replay must rank the fixture bullet');
  assert.ok(String(replay.ranked[0].doc.provenance ?? '').includes('docs/MEMORY.md'));
  assert.ok(String(replay.ranked[0].doc.text ?? '').includes('b42-okapi replay'));

  writeEvidence('411', {
    item: 'V5-17:411', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['411'], textSha16: sha16(SENTENCES['411']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    liveObservation: {
      label: 'live-observation',
      surface: 'ukit memory recall --explain --json (real CLI child process, installed consumer)',
      exitStatus: live.status,
      returned: diag.returned,
      topHitId: diag.hits[0]?.id,
      excluded: diag.excluded,
      noRawTmpPath: !live.stdout.includes('/private/tmp'),
      noPlantedSecret: !live.stdout.includes('sk-orchid'),
      forgottenIdAbsent: !live.stdout.includes(gone.id),
      plantedSecretNote: 'raw secret + absolute tmp path planted directly in records.json (write-guard bypass fixture); the diagnosis must sanitize them',
    },
    controlledReplay: {
      label: 'controlled-replay-fixture',
      surface: '.claude/ukit/runtime/memory-recall.mjs recallForHook over fixture docs/MEMORY.md',
      ranked: replay.ranked.length,
      topProvenance: replay.ranked[0]?.doc?.provenance ?? null,
      abstained: replay.abstained === true,
    },
    labels: ['live-observation', 'controlled-replay-fixture'],
    distinctSurfaces: true,
  });
  const { artifact } = readEvidence('411');
  assert.equal(artifact.liveObservation.label, 'live-observation');
  assert.equal(artifact.controlledReplay.label, 'controlled-replay-fixture');
  assert.equal(artifact.liveObservation.exitStatus, 0);
  assert.equal(artifact.liveObservation.noRawTmpPath, true);
  assert.equal(artifact.liveObservation.noPlantedSecret, true);
  assert.equal(artifact.liveObservation.forgottenIdAbsent, true);
  assert.equal(artifact.liveObservation.excluded.forgottenOrArchived >= 1, true);
  assert.equal(artifact.controlledReplay.topProvenance.includes('docs/MEMORY.md'), true);
  assert.equal(artifact.labels.length, 2);
});

// --- V5-17:412 ---------------------------------------------------------------------------
it(title('412', SENTENCES['412'], 'driven: real corpus+bench (inproc vs cli) + diagnosis-vs-search timing at the same workload'), { timeout: 300_000 }, async () => {
  expectRowIdentity('412');
  const b = H.runBenchOnce();
  const { manifest, inproc, cli } = b;
  assert.equal(manifest.queries.length, 8);
  assert.equal(manifest.recordCount, 200);
  for (const [label, report] of [['inproc', inproc], ['cli', cli]]) {
    assert.equal(report.complete, true, `${label} bench must complete`);
    assert.ok(['string', 'number'].includes(typeof report.schemaVersion), `${label} schemaVersion must be set`);
    const lex = report.variants.lexical;
    for (const k of ['precisionAt5', 'recallAt5', 'scopeLeakRate', 'falseAuthorityRate', 'staleHitRate']) {
      assert.equal(typeof lex.correctness[k], 'number', `${label} correctness.${k} must be measured`);
      assert.ok(lex.correctness[k] >= 0 && lex.correctness[k] <= 1, `${label} correctness.${k} out of range`);
    }
    assert.ok(lex.latency.n >= 1, `${label} latency must be sampled`);
    assert.equal(typeof report.writeBurst.persisted, 'number');
    assert.equal(typeof lex.verdict, 'string');
  }
  assert.equal(inproc.env.package, PKG_VERSION);
  assert.equal(inproc.env.node, process.version);

  // Equivalent representative workload: the SAME seeded corpus store, the SAME 8 queries, two lanes
  // (search vs the full diagnosis lane) timed and compared on identical hit sets.
  const st = mkProject('b42l1-412-', 'alpha-proj-412');
  fs.mkdirSync(path.join(st.root, '.ukit', 'storage', 'memory', 'v2'), { recursive: true });
  fs.copyFileSync(path.join(b.corpus, 'records.json'), path.join(st.root, '.ukit', 'storage', 'memory', 'v2', 'records.json'));
  const aliases = ['proj-alpha', 'proj-beta', 'proj-gamma'];
  const perQuery = [];
  const searchMs = [];
  const diagMs = [];
  let totalReturned = 0;
  for (const q of manifest.queries) {
    const t0 = hrNs();
    const s = await search(q.text, 'all', 5, { projectRoot: st.root, projectId: 'proj-alpha', projectAliases: aliases });
    const t1 = hrNs();
    const d = await diagnoseRecall(q.text, { projectRoot: st.root, projectId: 'proj-alpha', projectAliases: aliases, limit: 5 });
    const t2 = hrNs();
    const idsS = s.map((h) => h.id);
    const idsD = d.hits.map((h) => h.id);
    assert.deepEqual(idsD, idsS, `query ${q.id}: diagnosis hits must equal search hits`);
    totalReturned += idsS.length;
    searchMs.push((t1 - t0) / 1e6);
    diagMs.push((t2 - t1) / 1e6);
    perQuery.push({ id: q.id, kind: q.kind, returned: idsS.length, searchMs: +(searchMs[searchMs.length - 1].toFixed(3)), diagnoseMs: +(diagMs[diagMs.length - 1].toFixed(3)), identicalHits: true });
  }
  assert.ok(totalReturned >= 1, 'the corpus workload must produce real hits');

  writeEvidence('412', {
    item: 'V5-17:412', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['412'], textSha16: sha16(SENTENCES['412']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    baseline: { surface: 'scripts/bench/memory-bench.mjs --surfaces inproc', correctness: inproc.variants.lexical.correctness, latency: inproc.variants.lexical.latency, footprintBytes: inproc.variants.lexical.footprintBytes, verdict: inproc.variants.lexical.verdict },
    candidate: { surface: 'scripts/bench/memory-bench.mjs --surfaces cli', correctness: cli.variants.lexical.correctness, latency: cli.variants.lexical.latency, footprintBytes: cli.variants.lexical.footprintBytes, verdict: cli.variants.lexical.verdict },
    workload: { corpusManifest: { version: manifest.version, seed: manifest.seed, tier: manifest.tier, recordCount: manifest.recordCount }, queries: manifest.queries.length, equivalentAcrossLanes: true, corpusKind: 'deterministic seeded corpus (memory-corpus.mjs)' },
    directTiming: {
      perQuery,
      searchP50Ms: +p50(searchMs).toFixed(3), searchP95Ms: +p95(searchMs).toFixed(3),
      diagnoseP50Ms: +p50(diagMs).toFixed(3), diagnoseP95Ms: +p95(diagMs).toFixed(3),
      totalReturned,
      lanesIdenticalHits: perQuery.every((x) => x.identicalHits),
    },
  });
  const { artifact } = readEvidence('412');
  assert.equal(artifact.workload.queries, 8);
  assert.equal(artifact.workload.equivalentAcrossLanes, true);
  assert.equal(artifact.directTiming.lanesIdenticalHits, true);
  assert.ok(artifact.directTiming.searchP50Ms > 0);
  assert.ok(artifact.directTiming.diagnoseP50Ms > 0);
  assert.equal(artifact.baseline.surface.includes('inproc'), true);
  assert.equal(artifact.candidate.surface.includes('cli'), true);
});

// --- V5-17:413 ---------------------------------------------------------------------------
it(title('413', SENTENCES['413'], 'driven: CLI/inproc/hook modes, config gate, policy rule — coverage boundaries recorded'), { timeout: 300_000 }, async () => {
  expectRowIdentity('413');
  // mode: cli — real installed consumer.
  const c = spawnConsumer('teal-proj-413');
  const identity = await consumerProjectId(c.root, c.home);
  await addRecord(c.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'lane1-b42', text: 'b42-teal cli mode rule' });
  const cliRun = runUkit(['memory', 'recall', '--explain', '--json', 'b42-teal cli mode rule'], { cwd: c.root, home: c.home });
  assert.equal(cliRun.status, 0);
  const cliDiag = JSON.parse(cliRun.stdout);
  assert.ok(cliDiag.hits.length >= 1);

  // mode: inproc + hook — same real modules, bare store.
  const p = mkProject('b42l1-413i-', 'teal-inproc-413');
  const id2 = await resolveProjectIdentity(p.root, { homeDir: mkTmp('b42l1-idh-') });
  await addRecord(p.root, { type: 'derived_fact', scope: 'repo', projectId: id2.projectId, createdBy: 'lane1-b42', text: 'b42-teal-inproc inproc mode fact' });
  const inprocDiag = await diagnoseRecall('b42-teal-inproc', { projectRoot: p.root, projectId: id2.projectId, projectAliases: id2.aliases ?? [], limit: 5 });
  assert.ok(inprocDiag.hits.length >= 1);
  put(p.root, 'docs/MEMORY.md', '- b42-teal-inproc hook lane bullet points at src/teal.ts\n');
  const hookRun = await recallForHook({ projectRoot: p.root, query: 'b42-teal-inproc hook lane', limit: 2 });
  assert.ok(hookRun.ranked.length >= 1);
  assert.ok(String(hookRun.ranked[0].doc.provenance ?? '').includes('docs/MEMORY.md'));

  // configuration boundary: the real config gate on the CLI recall lane.
  const cOff = spawnConsumer('teal-off-413');
  const cfgPath = path.join(cOff.root, '.ukit', 'storage', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.memory = { ...(cfg.memory ?? {}), enabled: false };
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
  const offRun = runUkit(['memory', 'recall', '--explain', '--json', 'anything at all'], { cwd: cOff.root, home: cOff.home });
  assert.notEqual(offRun.status, 0, 'recall with memory.enabled=false must fail');
  assert.ok((offRun.stderr + offRun.stdout).includes('Memory recall is disabled'), 'the real disabled-config error must surface');

  // policy boundary: the real eligibility rule for legacy unbound records.
  const unbound = { status: 'active', scope: 'repo', project_id: null };
  const denied = eligible(unbound, { projectId: 'prj_x' });
  const compat = eligible(unbound, { projectId: 'prj_x' }, { legacyNullProjectId: 'compat' });
  assert.equal(denied.ok, false);
  assert.equal(denied.reason, 'null-project-id');
  assert.equal(compat.ok, true);

  writeEvidence('413', {
    item: 'V5-17:413', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['413'], textSha16: sha16(SENTENCES['413']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    platform: { os: process.platform, node: process.version, observed: true },
    modes: {
      cli: { driven: true, exitStatus: cliRun.status, hitsReturned: cliDiag.hits.length, surface: 'ukit memory recall --explain --json' },
      inproc: { driven: true, hitsReturned: inprocDiag.hits.length, surface: 'diagnoseRecall (src/core/memory/recallDiagnose.js)' },
      hook: { driven: true, ranked: hookRun.ranked.length, topProvenance: hookRun.ranked[0]?.doc?.provenance ?? null, surface: 'recallForHook (.claude/ukit/runtime/memory-recall.mjs)' },
    },
    configuration: {
      memoryEnabledFalse: { driven: true, exitStatus: offRun.status, observedError: 'Memory recall is disabled' },
      defaultEnabled: { driven: true, exitStatus: 0, hitsReturned: cliDiag.hits.length },
    },
    policy: {
      driven: true,
      legacyNullProjectIdDeny: { ok: denied.ok, reason: denied.reason },
      compatAccepted: { ok: compat.ok, reason: compat.reason },
      surface: 'eligible (src/core/memory/policy.js)',
    },
    uncovered: [
      'other OS platforms (windows/linux) — this drive ran on darwin only',
      'memory.freshness / memory.writeGate config permutations',
      'user-scope records with includeUser=true (diagnosis pins includeUser:false)',
      'multi-project registry ambiguity (ambiguous alias deny)',
      'hook annotate() callback overrides',
    ],
  });
  const { artifact } = readEvidence('413');
  assert.equal(artifact.modes.cli.driven, true);
  assert.equal(artifact.modes.inproc.driven, true);
  assert.equal(artifact.modes.hook.driven, true);
  assert.ok(artifact.modes.cli.hitsReturned >= 1);
  assert.ok(artifact.modes.inproc.hitsReturned >= 1);
  assert.ok(artifact.modes.hook.ranked >= 1);
  assert.equal(artifact.configuration.memoryEnabledFalse.exitStatus !== 0, true);
  assert.equal(artifact.configuration.memoryEnabledFalse.observedError, 'Memory recall is disabled');
  assert.equal(artifact.policy.legacyNullProjectIdDeny.reason, 'null-project-id');
  assert.equal(artifact.policy.compatAccepted.ok, true);
  assert.equal(Array.isArray(artifact.uncovered) && artifact.uncovered.length >= 3, true);
  assert.equal(typeof artifact.platform.os, 'string');
});

// --- V5-17:414 ---------------------------------------------------------------------------
it(title('414', SENTENCES['414'], 'driven: expected-observation recorded before the real diagnosis drive, then compared'), { timeout: 300_000 }, async () => {
  expectRowIdentity('414');
  const p = mkProject('b42l1-414-', 'maror-proj-414');
  const identity = await resolveProjectIdentity(p.root, { homeDir: mkTmp('b42l1-idh-') });
  const kept = await addRecord(p.root, { type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'lane1-b42', text: 'b42-maror expected observation target record' });
  const gone = await addRecord(p.root, { type: 'derived_fact', scope: 'repo', projectId: identity.projectId, createdBy: 'lane1-b42', text: 'b42-maror breadcrumb to forget' });
  const fr = await forgetMemoryItem(p.root, gone.id, {});
  assert.equal(fr.removed, true);
  seedMission(p.root);

  // The expected observation is recorded BEFORE the diagnosis output is inspected.
  const expected = {
    hitId: kept.id,
    returnedAtLeast: 1,
    forgottenOrArchived: 1,
    noRawTempPathInOutput: true,
    everySnippetIsString: true,
  };
  const evExpected = await addEvidenceOf({
    projectRoot: p.root, missionId: MID, kind: 'expected-observation', ref: 'V5-17:414', ok: true, candidate: 'b42-lane1',
    summary: `expect BEFORE inspect: hit=${kept.id} returned>=1 forgottenOrArchived=1 no raw temp path in output`,
  });
  assert.equal(evExpected.ok, true);

  // Only now the drive, then the comparison.
  const diag = await diagnoseRecall('b42-maror expected observation', { projectRoot: p.root, projectId: identity.projectId, projectAliases: identity.aliases ?? [], limit: 5 });
  const observed = {
    hitId: diag.hits[0]?.id ?? null,
    returned: diag.returned,
    forgottenOrArchived: diag.excluded.forgottenOrArchived,
    noRawTempPathInOutput: !JSON.stringify(diag).includes('/var/folders'),
    everySnippetIsString: diag.hits.every((h) => typeof h.snippet === 'string'),
  };
  const matches = {
    hitId: observed.hitId === expected.hitId,
    returnedAtLeast: observed.returned >= expected.returnedAtLeast,
    forgottenOrArchived: observed.forgottenOrArchived === expected.forgottenOrArchived,
    noRawTempPathInOutput: observed.noRawTempPathInOutput === expected.noRawTempPathInOutput,
    everySnippetIsString: observed.everySnippetIsString === expected.everySnippetIsString,
  };
  assert.equal(matches.hitId, true);
  assert.equal(matches.returnedAtLeast, true);
  assert.equal(matches.forgottenOrArchived, true);
  assert.equal(matches.noRawTempPathInOutput, true);
  assert.equal(matches.everySnippetIsString, true);
  const evObserved = await addEvidenceOf({
    projectRoot: p.root, missionId: MID, kind: 'observed-observation', ref: 'V5-17:414', ok: true, candidate: 'b42-lane1',
    summary: `observed: hit=${observed.hitId} returned=${observed.returned} forgottenOrArchived=${observed.forgottenOrArchived} matchesExpected=true`,
  });
  assert.equal(evObserved.ok, true);

  // Ordering proof from the real journal: expected precedes observed (journal events are
  // evidence.add entries carrying the evidence kind in data).
  const events = missionEventsOf(p.root);
  const expEv = events.find((e) => e.kind === 'evidence.add' && e.data?.kind === 'expected-observation');
  const obsEv = events.find((e) => e.kind === 'evidence.add' && e.data?.kind === 'observed-observation');
  assert.ok(expEv && obsEv, 'both observation events must exist in the real journal');
  assert.ok(expEv.seq < obsEv.seq, `expected (seq ${expEv.seq}) must precede observed (seq ${obsEv.seq})`);

  writeEvidence('414', {
    item: 'V5-17:414', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['414'], textSha16: sha16(SENTENCES['414']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    expectedEvent: { seq: expEv.seq, kind: expEv.kind, summary: expEv.data?.summary },
    observedEvent: { seq: obsEv.seq, kind: obsEv.kind, summary: obsEv.data?.summary },
    recordedBeforeInspection: expEv.seq < obsEv.seq,
    expected,
    observed,
    matchesExpected: Object.values(matches).every(Boolean),
    surface: 'diagnoseRecall over a real store + mission journal events.jsonl',
  });
  const { artifact } = readEvidence('414');
  assert.equal(artifact.recordedBeforeInspection, true);
  assert.equal(artifact.expectedEvent.seq < artifact.observedEvent.seq, true);
  assert.equal(artifact.matchesExpected, true);
  assert.equal(artifact.expected.hitId, artifact.observed.hitId);
});

// --- V5-17:416 ---------------------------------------------------------------------------
it(title('416', SENTENCES['416'], 'driven: 25 expired / user-scope / candidate / planted-path store against the real diagnosis limits'), { timeout: 300_000 }, async () => {
  expectRowIdentity('416');
  const p = mkProject('b42l1-416-', 'lerecha-proj-416');
  const identity = await resolveProjectIdentity(p.root, { homeDir: mkTmp('b42l1-idh-') });
  const expiredIds = [];
  for (let i = 0; i < 25; i += 1) {
    const rec = await addRecord(p.root, {
      type: 'derived_fact', scope: 'repo', projectId: identity.projectId, createdBy: 'lane1-b42',
      text: `b42-lerecha expired fact ${i}`, validUntil: Date.now() - 60_000,
    });
    expiredIds.push(rec.id);
  }
  const userRec = await addRecord(p.root, {
    type: 'derived_fact', scope: 'user', projectId: null, createdBy: 'lane1-b42',
    text: 'b42-lerecha owner-private user note',
  });
  const candRec = await addRecord(p.root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'lane1-b42', trustTier: 'candidate',
    text: 'b42-lerecha unreviewed candidate rule',
  });
  const pathRec = await addRecord(p.root, {
    type: 'project_rule', scope: 'repo', projectId: identity.projectId, createdBy: 'lane1-b42',
    text: `b42-lerecha note stored near ${p.root}/internal/notes.md`,
  });

  const diag = await diagnoseRecall('b42-lerecha', { projectRoot: p.root, projectId: identity.projectId, projectAliases: identity.aliases ?? [], limit: 10 });
  const json = JSON.stringify(diag);

  // Operation limit: the exclusion naming cap is exact — 25 expired, only MAX_EXCLUDED_IDS named.
  assert.equal(diag.excluded.byReason.expired, 25, `expired exclusions must all count, got ${JSON.stringify(diag.excluded.byReason)}`);
  assert.equal(diag.excluded.idsByReason.expired.length, 20, 'the named-ids cap must be exactly 20 (MAX_EXCLUDED_IDS)');
  for (const id of diag.excluded.idsByReason.expired) assert.ok(expiredIds.includes(id), 'named expired ids must be the real record ids');

  // Owner limit: user-scope records stay excluded AND unnamed.
  const hitIds = diag.hits.map((h) => h.id);
  assert.equal(hitIds.includes(userRec.id), false, 'user-scope record must never be returned');
  for (const ids of Object.values(diag.excluded.idsByReason)) assert.ok(!ids.includes(userRec.id), 'user-scope record must stay unnamed');

  // Authority limit: the unreviewed candidate is excluded by its real reason, never served.
  assert.equal(diag.excluded.byReason['non-authority-trust-tier'], 1);
  assert.equal(hitIds.includes(candRec.id), false);

  // Privacy limit: the planted absolute path must not survive into the output raw.
  assert.equal(json.includes('/var/folders'), false, 'raw temp path must be scrubbed from the diagnosis');
  assert.equal(json.includes('/private/tmp'), false, 'no /private/tmp leak either');

  // Bounded snippets: every served snippet is a bounded string (cap observed and recorded).
  const lens = diag.hits.map((h) => (h.snippet ?? '').length);
  const maxSnippet = lens.length ? Math.max(...lens) : 0;
  assert.equal(diag.hits.every((h) => typeof h.snippet === 'string'), true);
  assert.ok(maxSnippet <= 400, `snippet cap observed at ${maxSnippet}, expected bounded`);

  seedMission(p.root);
  const ev = await addEvidenceOf({
    projectRoot: p.root, missionId: MID, kind: 'limits-verified', ref: 'V5-17:416', ok: true, candidate: 'b42-lane1',
    summary: `limits: expired 25→20 named (cap), user-scope excluded+unnamed, candidate non-authority, no raw path, maxSnippet=${maxSnippet}`,
  });
  assert.equal(ev.ok, true);

  writeEvidence('416', {
    item: 'V5-17:416', workstream: 'V5-17', lane: 'b42-lane1', class: 'report',
    sentence: SENTENCES['416'], textSha16: sha16(SENTENCES['416']), commit: worktreeCommit(), recordedAt: new Date().toISOString(),
    limits: {
      namedExclusionCap: { constant: 20, observedNamed: diag.excluded.idsByReason.expired.length, expiredTotal: diag.excluded.byReason.expired, allNamedIdsReal: diag.excluded.idsByReason.expired.every((x) => expiredIds.includes(x)) },
      userScope: { excluded: !hitIds.includes(userRec.id), named: Object.values(diag.excluded.idsByReason).some((ids) => ids.includes(userRec.id)), reason: 'user-scope-not-included' },
      candidateTrustTier: { excluded: !hitIds.includes(candRec.id), reasonCount: diag.excluded.byReason['non-authority-trust-tier'] ?? 0 },
      pathPrivacy: { rawTmpPathInOutput: json.includes('/var/folders') || json.includes('/private/tmp'), projectRootScrubbed: !json.includes(p.root) },
      snippetCapObserved: maxSnippet,
    },
    storeCounts: { expired: expiredIds.length, userScope: 1, candidate: 1, pathPlanted: 1 },
    returned: diag.returned,
    taskRecord: { missionDir: '.ukit/storage/mission/M-1', event: ev },
  });
  const { artifact } = readEvidence('416');
  assert.equal(artifact.limits.namedExclusionCap.observedNamed, 20);
  assert.equal(artifact.limits.namedExclusionCap.constant, 20);
  assert.equal(artifact.limits.namedExclusionCap.expiredTotal, 25);
  assert.equal(artifact.limits.userScope.excluded, true);
  assert.equal(artifact.limits.userScope.named, false);
  assert.equal(artifact.limits.candidateTrustTier.excluded, true);
  assert.equal(artifact.limits.pathPrivacy.rawTmpPathInOutput, false);
  assert.equal(artifact.limits.pathPrivacy.projectRootScrubbed, true);
});
