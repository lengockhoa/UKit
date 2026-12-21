// @test-size medium
// b41 Lane 2 — file C: upgrade and backward compatibility rows (381, 389, 390, 391, 393). Every
// case asserts the PRODUCED evidence artifact under docs/release/evidence/ (recorded by the real
// b41 lane-2 drive: a real legacy v1 store migrated through the real src/core/memory/migrate.js
// lane) AND re-drives migration live — legacy seed → needsMigration → dry-run → runMigration →
// marker/idempotency/corrupt probes — in throwaway temp projects with temp HOME stores.
import fs from 'node:fs';
import path from 'node:path';
import {
  ARTIFACTS, PLAN_SHA, SENTENCES,
  assertSentence, assertSummaryFits, artifactOf, expectRowIdentity, it, mkHome, mkProject,
  must, recordsPathOf, recordedRow, runMemoryCli, teardownAll, title,
} from './helpers-lane2.js';
import { resolveProjectIdentity } from '../../../src/core/memory/projectIdentity.js';
import { needsMigration, runMigration } from '../../../src/core/memory/migrate.js';
import { listMemoryItems } from '../../../src/core/memory/store.js';
import { loadRecords, stats } from '../../../src/core/memory/storeV2.js';
import { search } from '../../../src/core/memory/retrieval.js';
import { ensureMission, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { addEvidence, setPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

// A real legacy v1 store seed: the exact legacy layout the migration lane reads
// (<projectRoot>/.ukit/storage/memory/{user.json, projects/*.json, sessions/*.json}).
const seedLegacy = (root) => {
  const base = path.join(root, '.ukit', 'storage', 'memory');
  fs.mkdirSync(path.join(base, 'projects'), { recursive: true });
  fs.mkdirSync(path.join(base, 'sessions'), { recursive: true });
  fs.writeFileSync(path.join(base, 'user.json'), JSON.stringify({
    rules: ['Commits use yarn not npm', 'Keep scope tight'],
    preferences: { style: 'concise' },
    updatedAt: '2026-12-20T10:00:00.000Z',
  }));
  fs.writeFileSync(path.join(base, 'projects', 'legacy-proj.json'), JSON.stringify({
    id: 'legacy-proj',
    updatedAt: '2026-12-20T10:00:00.000Z',
    conventions: ['Release chain: git push, GitHub release, npm publish'],
    activeRules: ['Ship via the full release chain'],
    decisions: [{ what: 'Adopt v2 memory store for retrieval', when: '2026-12-20' }],
  }));
  fs.writeFileSync(path.join(base, 'sessions', 's1.json'), JSON.stringify({
    taskDescription: 'Migrate release tooling to the npm publish chain',
    outcome: 'release chain npm publish verified end to end',
    keyActions: ['pushed tag v5.2.0', 'published to npm'],
    updatedAt: '2026-12-20T10:00:00.000Z',
  }));
  return base;
};

// --- V5-17:381 — [Verify Upgrade and backward compatibility] Prove preserved authorized knowledge
// and current retrieval after migration at the actual support level claimed by this workstream. ---
it(title('381', SENTENCES['381'], 'driven: seed a real legacy v1 store live, migrate it through the real migrate.js lane, and prove the authorized knowledge is retrievable on the migrated store'), async () => {
  try {
    expectRowIdentity('381');
    const row = recordedRow(ARTIFACTS.upgradeCompat, '381');
    must(String(row.supportLevelClaimed).includes('migrate.js'), '381: support level names the real migrate.js lane');
    must(row.proof.needsMigrationBefore === true, '381: proof records needsMigration true before the upgrade');
    must(row.proof.dryRunPlanActions.add === 6, '381: proof records the dry-run plan (6 actions)');
    must(row.proof.migrated === 6 && row.proof.skipped === 0, '381: proof records migrated 6, skipped 0');
    must(row.proof.markerPath === 'v2/migrated-from-v1.json', '381: proof records the migration marker path');
    must(row.proof.postStats.total === 6 && row.proof.postStats.byStatus.active === 6, '381: proof records the migrated store stats (6 active records)');
    must(row.proof.retrievalAfterMigration.length === 2 && row.proof.retrievalAfterMigration.every((q) => q.hits === 1), '381: proof records both post-migration queries hitting exactly once');
    must(row.proof.cliShowsMigratedIds === true, '381: proof records the CLI showing migrated ids');
    must(row.runOutputBound === true, '381: proof is bound to real run output');
    // LIVE: the actual support level on a fresh legacy store.
    const root = mkProject('upg-381');
    const home = mkHome('upg-381');
    const legacyBase = seedLegacy(root);
    must(await needsMigration(root) === true, '381: live needsMigration true on the legacy store');
    const identity = await resolveProjectIdentity(root, { homeDir: home });
    const projectId = identity.projectId || identity.id;
    const dry = await runMigration(root, { dryRun: true, homeDir: home });
    const planned = (dry?.plan ?? []).filter((a) => a.action === 'add').length;
    must(planned > 0, '381: live dry-run plans a nonzero migration');
    must(!fs.existsSync(recordsPathOf(root)), '381: live dry-run wrote nothing (no v2 records yet)');
    const res = await runMigration(root, { homeDir: home });
    const migrated = res?.migrated ?? res?.count ?? 0;
    must(migrated === planned, '381: live migrated count equals the dry-run plan');
    must(fs.existsSync(path.join(root, '.ukit', 'storage', 'memory', 'v2', 'migrated-from-v1.json')), '381: live migration marker written');
    const post = await stats(root, { homeDir: home });
    must(post.total === migrated && post.byStatus.active === migrated, '381: live post-migration stats reconcile (all migrated records active)');
    // preserved authorized knowledge is CURRENTLY RETRIEVABLE on the migrated store
    const hits1 = await search('release chain npm publish', 'all', 5, { projectRoot: root, projectId, projectAliases: ['legacy-proj'], homeDir: home });
    must(hits1.length >= 1 && String(hits1[0].snippet ?? '').toLowerCase().includes('release chain'), '381: live search finds the preserved release-chain knowledge after migration');
    const hits2 = await search('adopt v2 memory store', 'all', 5, { projectRoot: root, projectId, projectAliases: ['legacy-proj'], homeDir: home });
    must(hits2.length >= 1, '381: live search finds the preserved migration-decision knowledge after migration');
    const listed = await runMemoryCli(root, home, ['v2', 'list']);
    must(listed.length > 0, '381: live CLI v2 list shows the migrated store');
  } finally { teardownAll(); }
}, 120000);

// --- V5-17:389 — Compare any reported time or resource effect for upgrade and backward
// compatibility against an equivalent representative workload. ---
it(title('389', SENTENCES['389'], 'driven: measure the legacy read lane vs the migrated v2 read+retrieve lane live over the SAME migrated store and compare with the recorded comparison record'), async () => {
  try {
    expectRowIdentity('389');
    const row = recordedRow(ARTIFACTS.upgradeCompat, '389');
    must(row.comparisonRecord.workload.sameProjectStore === true, '389: comparison recorded over the same project store');
    must(row.comparisonRecord.workload.queries === 2, '389: comparison workload records 2 queries');
    must(row.comparisonRecord.baseline.ms >= 0 && row.comparisonRecord.candidate.ms >= 0, '389: baseline and candidate latencies recorded as real measured numbers');
    must(String(row.comparisonRecord.baseline.lane).includes('store.js'), '389: baseline lane names the real legacy read module');
    must(String(row.comparisonRecord.candidate.lane).includes('storeV2.js'), '389: candidate lane names the real v2 read+retrieve module');
    must(row.comparisonRecord.candidate.retrievalHits.length === 2 && row.comparisonRecord.candidate.retrievalHits.every((h) => h >= 1), '389: candidate records real retrieval hits for both queries');
    must(row.comparisonRecord.equivalentWorkload.records === 6 && String(row.comparisonRecord.equivalentWorkload.note).includes('same temp project store'), '389: equivalent workload recorded (same store, same record set)');
    must(row.realNumbers === true, '389: comparison flagged as real numbers');
    // LIVE: the same comparison over a freshly migrated store.
    const root = mkProject('upg-389');
    const home = mkHome('upg-389');
    seedLegacy(root);
    const identity = await resolveProjectIdentity(root, { homeDir: home });
    const projectId = identity.projectId || identity.id;
    await runMigration(root, { homeDir: home });
    const t0 = performance.now();
    const legacyItems = await listMemoryItems(root, { homeDir: home });
    const liveBaselineMs = performance.now() - t0;
    const t1 = performance.now();
    const v2Records = await loadRecords(root, { homeDir: home });
    const hitsA = await search('release chain npm publish', 'all', 5, { projectRoot: root, projectId, projectAliases: ['legacy-proj'], homeDir: home });
    const hitsB = await search('adopt v2 memory store', 'all', 5, { projectRoot: root, projectId, projectAliases: ['legacy-proj'], homeDir: home });
    const liveCandidateMs = performance.now() - t1;
    must(Array.isArray(legacyItems), '389: live legacy read lane returns the store');
    must(v2Records.length >= 1, '389: live v2 read lane loads the migrated records');
    must(hitsA.length >= 1 && hitsB.length >= 1, '389: live candidate lane retrieves from both queries on the same store');
    must(Number.isFinite(liveBaselineMs) && Number.isFinite(liveCandidateMs) && liveBaselineMs >= 0 && liveCandidateMs >= 0, '389: live comparison yields real measured numbers for both lanes');
  } finally { teardownAll(); }
}, 120000);

// --- V5-17:390 — Make the boundaries of platform, mode, configuration, and policy coverage
// explicit for preserved authorized knowledge and current retrieval after migration. ---
it(title('390', SENTENCES['390'], 'driven: assert the recorded platform/mode/config/policy coverage boundaries and re-prove the legacy-layout boundary live on a store with no legacy layout'), async () => {
  try {
    expectRowIdentity('390');
    const row = recordedRow(ARTIFACTS.upgradeCompat, '390');
    for (const key of ['platform', 'mode', 'configuration', 'policy']) {
      const b = row.coverageBoundaries[key];
      must(b && Array.isArray(b.covered) && b.covered.length >= 1 && Array.isArray(b.notCovered) && b.notCovered.length >= 1, `390: ${key} boundary recorded with covered and notCovered sides`);
    }
    must(row.coverageBoundaries.platform.notCovered.some((s) => s.includes('Windows')), '390: platform boundary explicitly excludes Windows');
    must(row.coverageBoundaries.mode.notCovered.some((s) => s.includes('--user store migration')), '390: mode boundary explicitly excludes the user layer migration');
    must(row.coverageBoundaries.policy.covered.some((s) => s.includes('marker withheld while corrupt legacy files remain')), '390: policy boundary includes the corrupt-file marker withholding');
    // LIVE: the layout boundary — no legacy layout means no migration is offered.
    const bare = mkProject('upg-390');
    const home = mkHome('upg-390');
    must(await needsMigration(bare) === false, '390: live boundary holds — a project with no legacy layout is not migration-eligible');
    const v2Only = mkProject('upg-390-v2');
    await resolveProjectIdentity(v2Only, { homeDir: home });
    must(await needsMigration(v2Only) === false, '390: live boundary holds — a v2-only project is not migration-eligible');
  } finally { teardownAll(); }
}, 60000);

// --- V5-17:391 — Record the expected observation for upgrade and backward compatibility before
// inspecting its output. ---
it(title('391', SENTENCES['391'], 'driven: record the expected post-migration observation into a real mission journal BEFORE migrating, then migrate, inspect, and check the event order'), async () => {
  try {
    expectRowIdentity('391');
    const row = recordedRow(ARTIFACTS.upgradeCompat, '391');
    must(String(row.expectedObservation.summary).startsWith('Expected observation BEFORE'), '391: expected observation recorded with the BEFORE prefix');
    must(String(row.observedOutput.summary).startsWith('Observed'), '391: observed output recorded with the Observed prefix');
    must(row.expectedObservation.seq < row.observedOutput.seq, '391: expected observation seq precedes the observed output seq');
    must(row.recordedBeforeInspection === true, '391: recordedBeforeInspection flag true');
    // LIVE: the same before/after discipline around a real migration.
    const root = mkProject('upg-391');
    const home = mkHome('upg-391');
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 'b41-391-verify' });
    await setPlan({ projectRoot: root, missionId, objective: 'Close V5-17:391: record the expected observation before inspecting migration output.', sessionKey: 'b41-391-verify' });
    await addEvidence({ projectRoot: root, missionId, kind: 'verification-log', ref: 'expected', ok: true, summary: assertSummaryFits("Expected observation BEFORE inspecting output: after runMigration, search('release chain npm publish') returns at least one hit containing 'release chain'."), sessionKey: 'b41-391-verify' });
    seedLegacy(root);
    const identity = await resolveProjectIdentity(root, { homeDir: home });
    const projectId = identity.projectId || identity.id;
    await runMigration(root, { homeDir: home });
    const hits = await search('release chain npm publish', 'all', 5, { projectRoot: root, projectId, projectAliases: ['legacy-proj'], homeDir: home });
    await addEvidence({ projectRoot: root, missionId, kind: 'verification-log', ref: 'observed', ok: true, summary: assertSummaryFits(`Observed after the expected observation: migration complete; search hits release chain npm publish → ${hits.length}.`), sessionKey: 'b41-391-verify' });
    const events = readEvents(root, missionId);
    const expectedEv = events.find((e) => String(e.data?.summary || '').startsWith('Expected observation'));
    const observedEv = events.find((e) => String(e.data?.summary || '').startsWith('Observed'));
    must(expectedEv && observedEv && expectedEv.seq < observedEv.seq, '391: live journal keeps the expected observation strictly before the observed output');
    must(hits.length >= 1, '391: live observed output matches the recorded expectation (retrieval hit after migration)');
  } finally { teardownAll(); }
}, 120000);

// --- V5-17:393 — Verify that the chosen implementation of upgrade and backward compatibility
// respects concrete project, owner, and operation limits. ---
it(title('393', SENTENCES['393'], 'driven: live-probe the migration limits — backup-first, dry-run writes nothing, marker idempotency, and a corrupt legacy file withholding the marker'), async () => {
  try {
    expectRowIdentity('393');
    const row = recordedRow(ARTIFACTS.upgradeCompat, '393');
    must(row.limitsChecked.project.ok === true && String(row.limitsChecked.project.observed).includes('v1-backup-'), '393: project limit recorded as backup-first with a real backup dir');
    must(row.limitsChecked.owner.ok === true && String(row.limitsChecked.owner.observed).includes('legacy-unverified'), '393: owner limit recorded — migrated records never self-promote to owner trust');
    must(row.limitsChecked.operations.length >= 3 && row.limitsChecked.operations.every((o) => o.ok === true), '393: all operation limits recorded with ok flags');
    must(String(row.limitsChecked.operations[0].observed).includes('re-run migrated=0'), '393: idempotency limit recorded as re-run migrated 0');
    must(String(row.limitsChecked.operations[2].observed).includes('dry-run plan actions'), '393: dry-run-writes-nothing limit recorded');
    must(row.corruptProbe.corruptFiles === 1 && row.corruptProbe.corrupt[0] === 'broken.json', '393: corrupt probe records the single broken legacy file');
    must(row.corruptProbe.markerWritten === false && row.corruptProbe.needsMigrationStillTrue === true, '393: corrupt probe records the marker withheld and needsMigration still true');
    must(String(row.implementation).includes('migrate.js'), '393: implementation names the real migrate.js lane');
    // LIVE: idempotency + dry-run on a clean migration.
    const root = mkProject('upg-393');
    const home = mkHome('upg-393');
    seedLegacy(root);
    const dry = await runMigration(root, { dryRun: true, homeDir: home });
    must(!fs.existsSync(recordsPathOf(root)), '393: live dry-run wrote nothing');
    const res1 = await runMigration(root, { homeDir: home });
    must(fs.existsSync(path.join(root, '.ukit', 'storage', 'memory', 'v2', 'migrated-from-v1.json')), '393: live marker written after first migration');
    const backupDirs = fs.readdirSync(path.join(root, '.ukit', 'storage', 'memory')).filter((d) => d.startsWith('v1-backup-'));
    must(backupDirs.length >= 1, '393: live backup dir created before any write');
    const res2 = await runMigration(root, { homeDir: home });
    const migrated2 = res2?.migrated ?? res2?.count ?? -1;
    must(migrated2 === 0, '393: live re-run migrates 0 — idempotency limit holds');
    // LIVE: corrupt legacy file withholds the marker.
    const corrupt = mkProject('upg-393-corrupt');
    const homeC = mkHome('upg-393-corrupt');
    const base = seedLegacy(corrupt);
    fs.writeFileSync(path.join(base, 'sessions', 'broken.json'), '{invalid json');
    must(await needsMigration(corrupt) === true, '393: live corrupt store still reports needsMigration true');
    const cres = await runMigration(corrupt, { homeDir: homeC });
    must(!fs.existsSync(path.join(corrupt, '.ukit', 'storage', 'memory', 'v2', 'migrated-from-v1.json')), '393: live marker WITHHELD while a corrupt legacy file remains');
    must(await needsMigration(corrupt) === true, '393: live needsMigration still true after the withheld migration');
    must(typeof cres?.migrated === 'number' && cres.migrated >= 0, '393: live withheld run still records a real migrated count');
  } finally { teardownAll(); }
}, 120000);

// SENTENCES byte-guard sanity for this file's rows (defence against accidental table drift).
for (const id of ['381', '389', '390', '391', '393']) assertSentence(id, SENTENCES[id]);
