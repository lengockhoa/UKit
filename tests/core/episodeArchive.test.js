import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  archiveLegacyEpisodes,
  restoreArchivedEpisodes,
  purgeArchivedEpisode,
  isLegacyEpisodeStub,
  ARCHIVE_FILE,
} from '../../src/core/memory/episodeArchive.js';
import { createRecord } from '../../src/core/memory/records.js';
import { readRecordStore } from '../../src/core/memory/recordStore.js';
import { mutateMemory } from '../../src/core/memory/mutateMemory.js';

let tmpDir;
const v2Dir = () => path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
const recordsPath = () => path.join(v2Dir(), 'records.json');

const stub = (n) => createRecord({
  type: 'episode', scope: 'session', createdBy: 'episode-hook', confidence: 0.6,
  text: `Session s${n}: writeOk, verify=ok, ${n} receipts, last command n/a`,
});
const content = () => createRecord({
  type: 'episode', scope: 'session', createdBy: 'episode-hook',
  text: 'Task: fix x. Wrote: src/a.js. Verify: ok via yarn test',
});
const fact = () => createRecord({
  type: 'derived_fact', scope: 'repo', createdBy: 'manual',
  text: 'Session s1: writeOk, verify=ok, 1 receipts, last command n/a',
});

async function seed(records, tombstones = []) {
  await fs.mkdir(v2Dir(), { recursive: true });
  await fs.writeFile(recordsPath(), JSON.stringify({ schemaVersion: 2, generation: 4, tombstones, records }, null, 2));
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-ep-archive-'));
});
afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('archiveLegacyEpisodes', () => {
  it('moves only template-shaped episodes, backs up first, and is a no-op on rerun', async () => {
    const keepEp = content();
    const keepFact = fact();
    const stubs = [stub(1), stub(2), stub(3)];
    const tomb = [{ id: 'mem_aaaaaaaaaaaa', fingerprint: 'fp', purged_at: 1 }];
    await seed([...stubs, keepEp, keepFact], tomb);

    const dry = await archiveLegacyEpisodes(tmpDir, { dryRun: true });
    expect(dry).toMatchObject({ status: 'dry-run', archived: 3 });
    expect((await readRecordStore(recordsPath())).records).toHaveLength(5);

    const res = await archiveLegacyEpisodes(tmpDir);
    expect(res).toMatchObject({ status: 'ok', archived: 3, remaining: 2 });
    expect(res.backupDir).toBeTruthy();
    await fs.access(path.join(res.backupDir, 'manifest.json'));

    const live = await readRecordStore(recordsPath());
    expect(live.records.map((r) => r.id).sort()).toEqual([keepEp.id, keepFact.id].sort());
    expect(live.generation).toBe(5);
    expect(live.tombstones).toEqual(tomb);

    const archive = JSON.parse(await fs.readFile(path.join(v2Dir(), ARCHIVE_FILE), 'utf8'));
    expect(archive.records.map((r) => r.id).sort()).toEqual(stubs.map((r) => r.id).sort());

    const backupsBefore = await fs.readdir(path.join(v2Dir(), '..', 'backups'));
    const again = await archiveLegacyEpisodes(tmpDir);
    expect(again).toMatchObject({ status: 'noop', archived: 0 });
    expect((await readRecordStore(recordsPath())).generation).toBe(5);
    expect(await fs.readdir(path.join(v2Dir(), '..', 'backups'))).toEqual(backupsBefore);
  });

  it('skips a missing store without creating one', async () => {
    const res = await archiveLegacyEpisodes(tmpDir);
    expect(res.status).toBe('skipped');
    await expect(fs.access(recordsPath())).rejects.toThrow();
  });

  it('detects by shape, not type alone', () => {
    expect(isLegacyEpisodeStub(stub(1))).toBe(true);
    expect(isLegacyEpisodeStub(content())).toBe(false);
    expect(isLegacyEpisodeStub(fact())).toBe(false);
  });

  it('restores archived stubs and respects tombstones', async () => {
    const stubs = [stub(1), stub(2)];
    await seed([...stubs, content()]);
    await archiveLegacyEpisodes(tmpDir);

    // Purge-tombstone one archived stub in the live store, then restore.
    const doc = JSON.parse(await fs.readFile(recordsPath(), 'utf8'));
    doc.tombstones = [{ id: stubs[0].id, fingerprint: 'zz', purged_at: 1 }];
    await fs.writeFile(recordsPath(), JSON.stringify(doc));

    const res = await restoreArchivedEpisodes(tmpDir);
    expect(res).toMatchObject({ status: 'ok', restored: 1, archived: 2 });
    const live = await readRecordStore(recordsPath());
    expect(live.records.map((r) => r.id)).toContain(stubs[1].id);
    expect(live.records.map((r) => r.id)).not.toContain(stubs[0].id);
  });

  it("op 'relocate' removes nothing when the sink fails or is missing", async () => {
    const stubs = [stub(1), stub(2)];
    await seed([...stubs, content()]);
    const target = { kind: 'project', projectRoot: tmpDir, homeDir: tmpDir };
    const envelope = { op: 'relocate', payload: { ids: stubs.map((r) => r.id) } };

    expect(await mutateMemory(target, envelope)).toMatchObject({ status: 'rejected', reason: 'relocate-sink-required' });
    await expect(mutateMemory(target, envelope, { sink: async () => { throw new Error('disk full'); } }))
      .rejects.toThrow('disk full');
    const live = await readRecordStore(recordsPath());
    expect(live.records).toHaveLength(3);
    expect(live.generation).toBe(4);

    const none = await mutateMemory(target, { op: 'relocate', payload: { ids: ['mem_missing'] } }, { sink: async () => {} });
    expect(none).toMatchObject({ status: 'ok', relocated: 0, remaining: 3 });
    expect((await readRecordStore(recordsPath())).generation).toBe(4);
  });

  it('leaves no backup behind when the write lane refuses the archive', async () => {
    await seed([stub(1), stub(2), content()]);
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), JSON.stringify({ memoryV2: { enabled: false } }));
    const backupsDir = path.join(v2Dir(), '..', 'backups');

    for (let run = 0; run < 2; run += 1) {
      const res = await archiveLegacyEpisodes(tmpDir, { homeDir: tmpDir });
      expect(res).toMatchObject({ status: 'skipped', archived: 0 });
      expect(res.backupDir).toBeUndefined();
    }
    expect(await fs.readdir(backupsDir).catch(() => [])).toEqual([]);
    expect((await readRecordStore(recordsPath())).records).toHaveLength(3);
  });

  it('keeps every live record when the archive write fails after the backup step', async () => {
    await seed([stub(1), stub(2), content()]);
    // A directory squatting on the archive path makes the sink's write throw.
    await fs.mkdir(path.join(v2Dir(), ARCHIVE_FILE), { recursive: true });
    await expect(archiveLegacyEpisodes(tmpDir, { homeDir: tmpDir })).rejects.toThrow();
    const live = await readRecordStore(recordsPath());
    expect(live.records).toHaveLength(3);
    expect(live.generation).toBe(4);
  });

  it('purge removes the archived copy so it can never be restored', async () => {
    const stubs = [stub(1), stub(2)];
    await seed([...stubs, content()]);
    await archiveLegacyEpisodes(tmpDir, { homeDir: tmpDir });

    expect(await purgeArchivedEpisode(tmpDir, stubs[0].id)).toBe(true);
    expect(await purgeArchivedEpisode(tmpDir, stubs[0].id)).toBe(false);
    const archive = JSON.parse(await fs.readFile(path.join(v2Dir(), ARCHIVE_FILE), 'utf8'));
    expect(archive.records.map((r) => r.id)).toEqual([stubs[1].id]);

    await restoreArchivedEpisodes(tmpDir, { homeDir: tmpDir });
    expect((await readRecordStore(recordsPath())).records.map((r) => r.id)).not.toContain(stubs[0].id);
  });
});
