import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { needsMigration, runMigration } from '../../src/core/memory/migrate.js';
import { loadRecords, queryRecords } from '../../src/core/memory/storeV2.js';
import { buildRuntimePaths } from '../../src/core/runtimePaths.js';

let tmpDir;
const memDir = () => path.join(tmpDir, '.ukit', 'storage', 'memory');
const v2Dir = () => path.join(memDir(), 'v2');
const markerPath = () => path.join(v2Dir(), 'migrated-from-v1.json');

async function pathExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function writeJson(relPath, data) {
  const target = path.join(tmpDir, relPath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, JSON.stringify(data, null, 2));
}

async function seedLegacyCorpus() {
  await writeJson('.ukit/storage/memory/user.json', {
    preferences: { response_style: 'concise' },
    rules: ['quality first', 'small diffs'],
    updatedAt: 1713650000000,
  });
  await writeJson('.ukit/storage/memory/projects/p1.json', {
    id: 'p1',
    name: 'P1',
    conventions: ['conventional commits'],
    activeRules: ['no console.log'],
    decisions: [{ id: 'd1', what: 'Use PostgreSQL', why: 'ACID', when: 1713650000000 }],
    architecture: 'CLI installer',
    techStack: ['node', 'vitest'],
    patternCandidates: [
      { id: 'pc_1', text: 'retry on flaky', status: 'pending', detectedAt: 1713650000000 },
      { id: 'pc_2', text: 'always validate input', status: 'approved', detectedAt: 1713650000000 },
      { id: 'pc_3', text: 'skip tests', status: 'rejected', detectedAt: 1713650000000 },
    ],
    sessions: [],
    updatedAt: 1713651000000,
  });
  await writeJson('.ukit/storage/memory/sessions/s1.json', {
    id: 's1',
    projectId: 'p1',
    startedAt: 1713650000000,
    endedAt: 1713653600000,
    taskDescription: 'Implement auth',
    outcome: 'done',
    keyActions: ['added register endpoint'],
    filesChanged: ['src/auth.js'],
  });
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-memv2-migrate-'));
  await fs.mkdir(memDir(), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('memory v1 → v2 migration (SPEC §4)', () => {
  it('runMigration maps the full legacy corpus per the §4 table', async () => {
    await seedLegacyCorpus();
    expect(await needsMigration(tmpDir)).toBe(true);

    const result = await runMigration(tmpDir);
    // rules(2)+prefs(1)+conventions(1)+activeRules(1)+decisions(1)+arch(1)+techStack(2)+pc(3)+session(1) = 13
    expect(result.migrated).toBe(13);
    expect(await pathExists(markerPath())).toBe(true);

    const records = await loadRecords(tmpDir);
    expect(records).toHaveLength(13);
    for (const rec of records) {
      expect(rec.provenance).toMatch(/^legacy:/);
      expect(rec.source_fingerprint).toMatch(/^[0-9a-f]{40}$/);
    }

    const byType = (t) => records.filter((r) => r.type === t);
    expect(byType('project_rule')).toHaveLength(5); // 2 user rules + 1 convention + 1 activeRule + 1 approved pc
    expect(byType('derived_fact')).toHaveLength(7); // pref + decision + arch + 2 techStack + pending pc + rejected pc
    expect(byType('episode')).toHaveLength(1);

    const userRules = records.filter((r) => r.provenance === 'legacy:user-rules');
    expect(userRules.every((r) => r.scope === 'user' && r.confidence === 1.0)).toBe(true);

    const decision = records.find((r) => r.provenance === 'legacy:decisions');
    expect(decision.text).toBe('Use PostgreSQL — ACID');
    expect(decision.project_id).toBe('p1');

    const pref = records.find((r) => r.provenance === 'legacy:user-preferences');
    expect(pref.text).toBe('response_style = concise');

    const pendingPc = records.find((r) => r.meta?.legacyStatus === 'pending');
    expect(pendingPc.type).toBe('derived_fact');
    expect(pendingPc.scope).toBe('task');
    expect(pendingPc.confidence).toBe(0.4);

    const rejectedPc = records.find((r) => r.meta?.legacyStatus === 'rejected');
    expect(rejectedPc.status).toBe('archived');

    const episode = byType('episode')[0];
    expect(episode.scope).toBe('session');
    expect(episode.confidence).toBe(0.7);
    expect(episode.valid_until).toBeGreaterThan(episode.created_at);
    expect(episode.text).toContain('Implement auth');
  });

  it('runMigration twice → second is a no-op and marker exists', async () => {
    await seedLegacyCorpus();
    const first = await runMigration(tmpDir);
    expect(first.migrated).toBeGreaterThan(0);
    const second = await runMigration(tmpDir);
    expect(second.migrated).toBe(0);
    expect(await pathExists(markerPath())).toBe(true);
    const marker = JSON.parse(await fs.readFile(markerPath(), 'utf8'));
    expect(marker.migratedAt).toEqual(expect.any(Number));
    expect(marker.counts).toBeDefined();
  });

  it('no legacy files → needsMigration false and runMigration no-op', async () => {
    expect(await needsMigration(tmpDir)).toBe(false);
    const result = await runMigration(tmpDir);
    expect(result.migrated).toBe(0);
    expect(await pathExists(markerPath())).toBe(false);
  });

  it('backup dir is created and non-empty; legacy files untouched', async () => {
    await seedLegacyCorpus();
    const userBefore = await fs.readFile(path.join(memDir(), 'user.json'), 'utf8');
    const result = await runMigration(tmpDir);
    expect(result.backupDir).toBeTruthy();

    const backupName = path.basename(result.backupDir);
    expect(backupName).toMatch(/^v1-backup-/);
    const backupEntries = await fs.readdir(result.backupDir);
    expect(backupEntries).toContain('user.json');
    expect(await fs.readFile(path.join(result.backupDir, 'user.json'), 'utf8')).toBe(userBefore);

    // originals intact
    expect(await fs.readFile(path.join(memDir(), 'user.json'), 'utf8')).toBe(userBefore);
    expect(await pathExists(path.join(memDir(), 'projects', 'p1.json'))).toBe(true);
    expect(await pathExists(path.join(memDir(), 'sessions', 's1.json'))).toBe(true);
  });

  it('read ops auto-run migration when autoMigrate on + v2 absent + legacy present', async () => {
    await seedLegacyCorpus();
    expect(await pathExists(v2Dir())).toBe(false);
    const records = await queryRecords(tmpDir, { provenance: undefined });
    expect(records.length).toBeGreaterThan(0);
    expect(await pathExists(markerPath())).toBe(true);
    expect(await pathExists(path.join(v2Dir(), 'records.json'))).toBe(true);
  });

  it('runMigration({dryRun:true}) reports counts but writes nothing', async () => {
    await seedLegacyCorpus();
    const result = await runMigration(tmpDir, { dryRun: true });
    expect(result.migrated).toBe(13);
    expect(await pathExists(v2Dir())).toBe(false);
    expect(await pathExists(markerPath())).toBe(false);
    // no backup dir created
    const entries = await fs.readdir(memDir());
    expect(entries.filter((e) => e.startsWith('v1-backup-'))).toHaveLength(0);
    // still migratable afterwards
    expect(await needsMigration(tmpDir)).toBe(true);
  });
  it('corrupt legacy files block the marker; a repaired file migrates on re-run (C90-02)', async () => {
    await seedLegacyCorpus();
    const corruptPath = path.join(memDir(), 'projects', 'corrupt-proj.json');
    await fs.writeFile(corruptPath, '{ not json');

    // One corrupt file must never let the marker declare the migration done —
    // the marker would silently drop every legacy file still on disk.
    const first = await runMigration(tmpDir);
    expect(first.corruptFiles).toBe(1);
    expect(first.corrupt).toContain('corrupt-proj.json');
    expect(await pathExists(markerPath())).toBe(false);
    expect(await needsMigration(tmpDir)).toBe(true);

    // The valid half still merged — migration is best-effort, not atomic.
    const records = await loadRecords(tmpDir);
    expect(records.some((r) => r.project_id === 'p1')).toBe(true);

    // Repair the corrupt file, re-run: it migrates and the marker lands.
    await writeJson('.ukit/storage/memory/projects/corrupt-proj.json', {
      id: 'corrupt-proj', name: 'CP', conventions: ['recovered'], sessions: [],
    });
    const second = await runMigration(tmpDir);
    expect(second.corruptFiles).toBe(0);
    expect(await pathExists(markerPath())).toBe(true);
    expect(await needsMigration(tmpDir)).toBe(false);
    const after = await loadRecords(tmpDir);
    expect(after.some((r) => r.project_id === 'corrupt-proj')).toBe(true);
  });

  it('corrupt-only legacy dir reports corruptFiles and writes no marker, no backup', async () => {
    await fs.mkdir(path.join(memDir(), 'projects'), { recursive: true });
    await fs.writeFile(path.join(memDir(), 'projects', 'dead.json'), '{ nope');

    const dry = await runMigration(tmpDir, { dryRun: true });
    expect(dry.corruptFiles).toBe(1);
    expect(dry.migrated).toBe(0);

    const result = await runMigration(tmpDir);
    expect(result.corruptFiles).toBe(1);
    expect(result.migrated).toBe(0);
    expect(await pathExists(markerPath())).toBe(false);
    // No backup dir for a run that produced zero records.
    const entries = await fs.readdir(memDir());
    expect(entries.filter((n) => n.startsWith('v1-backup-'))).toHaveLength(0);
  });

  it('runtimePaths exposes memoryV2Dir and memoryV2RecordsPath', () => {
    const p = buildRuntimePaths(tmpDir);
    expect(p.memoryV2Dir).toBe(path.join(p.memoryRoot, 'v2'));
    expect(p.memoryV2RecordsPath).toBe(path.join(p.memoryV2Dir, 'records.json'));
  });
});
