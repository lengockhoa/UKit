// episodeArchive.js — move pre-3.5.1 content-free episodes out of the live
// store into <memoryV2Dir>/episodes-archive.json (never deleted).
//
// Detection is by the old template shape (LEGACY_EPISODE_TEXT_RE on
// type 'episode'), never by age. Run explicitly from `ukit install` and
// `ukit memory archive-episodes` — never from a hook.
//
// Invariants (blueprint ukit-memory PLAN §M02):
//   - one backup (storeBackup.createBackup) before the first live-store write;
//   - the removal goes through mutateMemory op 'relocate' (the single guarded
//     write entry), under the store's file lock, so the generation bumps
//     exactly once and tombstones are carried over untouched (no tombstone is
//     added: an archived stub stays restorable);
//   - the archive file is written (merged by id) BEFORE the live store drops
//     the records, so a crash between the two leaves a superset, and a rerun
//     simply finishes the removal;
//   - second run finds no template-shaped episode left → no write, no backup.
// Restore goes through mutateMemory op 'restore': redaction, fingerprint
// dedupe and tombstone precedence apply, and purged ids never come back.

import fs from 'node:fs/promises';
import path from 'node:path';

import { readJsonIfExists, writeJson } from '../fileOps.js';
import { buildRuntimePaths } from '../runtimePaths.js';
import { readRecordStore } from './recordStore.js';
import { mutateMemory } from './mutateMemory.js';
import { recordIdFor } from './records.js';
import { createBackup } from './storeBackup.js';
import { LEGACY_EPISODE_TEXT_RE } from './episodes.js';

export const ARCHIVE_FILE = 'episodes-archive.json';
const ARCHIVE_VERSION = 1;

export function isLegacyEpisodeStub(record) {
  return Boolean(record) && record.type === 'episode'
    && typeof record.text === 'string' && LEGACY_EPISODE_TEXT_RE.test(record.text);
}

function archivePathFor(projectRoot) {
  return path.join(buildRuntimePaths(projectRoot).memoryV2Dir, ARCHIVE_FILE);
}

// A present-but-unparsable archive is copied aside (never silently replaced by
// the next write) when `preserve` is set; the caller then starts from [].
async function readArchive(archivePath, { preserve = false } = {}) {
  let doc = null;
  try {
    doc = await readJsonIfExists(archivePath);
  } catch {
    if (preserve) {
      await fs.copyFile(archivePath, `${archivePath}.corrupt-${Date.now()}`).catch(() => {});
    }
  }
  return Array.isArray(doc?.records) ? doc.records : [];
}

/**
 * archiveLegacyEpisodes(projectRoot, {dryRun}) →
 *   {status:'ok'|'noop'|'dry-run'|'skipped', archived, remaining, backupDir?, archivePath?, reason?}
 */
export async function archiveLegacyEpisodes(projectRoot, { dryRun = false, homeDir } = {}) {
  const paths = buildRuntimePaths(projectRoot);
  const recordsPath = paths.memoryV2RecordsPath;
  const archivePath = archivePathFor(projectRoot);

  const snapshot = await readRecordStore(recordsPath);
  if (snapshot.state !== 'ok') {
    return { status: 'skipped', archived: 0, remaining: snapshot.records.length, reason: `store-${snapshot.state}` };
  }
  const stubs = snapshot.records.filter(isLegacyEpisodeStub);
  if (stubs.length === 0) {
    return { status: 'noop', archived: 0, remaining: snapshot.records.length, archivePath };
  }
  if (dryRun) {
    return { status: 'dry-run', archived: stubs.length, remaining: snapshot.records.length - stubs.length, archivePath };
  }

  // The backup is taken inside the sink: it only runs once the write lane has
  // accepted the op and there are records to move, so a refused or empty run
  // never creates one. The store file is not rewritten until the sink returns,
  // so the backup still holds every record about to move; createBackup takes
  // no store lock, so calling it under mutateMemory's lock cannot deadlock.
  let backupDir;
  const result = await mutateMemory(
    { kind: 'project', projectRoot, homeDir },
    { op: 'relocate', payload: { ids: stubs.map((r) => r.id) } },
    {
      sink: async (toArchive) => {
        ({ backupDir } = await createBackup({ projectRoot }));
        const existing = await readArchive(archivePath, { preserve: true });
        const ids = new Set(existing.map((r) => r?.id));
        const merged = [...existing, ...toArchive.filter((r) => !ids.has(r.id))];
        await writeJson(archivePath, {
          version: ARCHIVE_VERSION,
          updatedAt: new Date().toISOString(),
          records: merged,
        }, { fsync: true });
        await fs.chmod(archivePath, 0o600).catch(() => {});
      },
    },
  );
  if (result.status !== 'ok' || !(result.relocated > 0)) {
    // Nothing left the live store (writer stage off, memoryV2 disabled, or a
    // concurrent run got there first); the sink never ran, so no backup exists.
    if (result.status !== 'ok') {
      return {
        status: 'skipped', archived: 0, remaining: snapshot.records.length, reason: result.reason ?? result.status,
      };
    }
    return { status: 'noop', archived: 0, remaining: result.remaining, archivePath };
  }

  return {
    status: 'ok',
    archived: result.relocated,
    remaining: result.remaining,
    backupDir,
    archivePath,
  };
}

/**
 * purgeArchivedEpisode(projectRoot, id, removed?) → boolean (true when a copy was removed)
 * `removed`, when given, receives the records taken out.
 * `ukit memory purge <id>` must also remove the archived copy: an archived stub
 * is no longer in the live store, so the store purge alone would leave its text
 * on disk.
 */
export async function purgeArchivedEpisode(projectRoot, id, removed = []) {
  const archivePath = archivePathFor(projectRoot);
  const existing = await readArchive(archivePath);
  const named = (r) => r?.id === id || r?.id === recordIdFor(id);
  const kept = existing.filter((r) => !named(r));
  if (kept.length === existing.length) return false;
  removed.push(...existing.filter((r) => r && named(r)));
  await writeJson(archivePath, {
    version: ARCHIVE_VERSION,
    updatedAt: new Date().toISOString(),
    records: kept,
  }, { fsync: true });
  await fs.chmod(archivePath, 0o600).catch(() => {});
  return true;
}

/**
 * restoreArchivedEpisodes(projectRoot, {homeDir}) → {status, restored, archived}
 * Re-adds archived stubs via op 'restore' (dedupe + tombstone precedence).
 * The archive file is kept; running the archive again moves them back out.
 */
export async function restoreArchivedEpisodes(projectRoot, { homeDir } = {}) {
  const archived = await readArchive(archivePathFor(projectRoot));
  if (archived.length === 0) return { status: 'noop', restored: 0, archived: 0 };
  const res = await mutateMemory(
    { kind: 'project', projectRoot, homeDir },
    { op: 'restore', payload: { records: archived } },
  );
  if (res.status !== 'ok') return { status: res.status, restored: 0, archived: archived.length, reason: res.reason };
  return { status: 'ok', restored: res.added ?? 0, archived: archived.length };
}
