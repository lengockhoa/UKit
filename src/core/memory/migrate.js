// Memory v1 → v2 migration — SPEC §4 / §5 FR-001..003.
// Idempotent: marker v2/migrated-from-v1.json; re-run is a no-op.
// Backup-first: legacy memory dir copied to v1-backup-<ts>/ before writing.
// Legacy files are never mutated.
// Record mapping lives in migrateMapping.js (pure, deterministic); this file
// only collects legacy sources, resolves identities/tombstones, and runs the
// guarded store merge.

import fs from 'node:fs/promises';
import path from 'node:path';
import { buildRuntimePaths } from '../runtimePaths.js';
import { readJsonIfExists, writeJson } from '../fileOps.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';
import { mapLegacySources } from './migrateMapping.js';
import { readRecordStore } from './recordStore.js';
import { lookupRegisteredProjectId, resolveProjectIdentity } from './projectIdentity.js';

const MARKER_NAME = 'migrated-from-v1.json';
const DAY_MS = 24 * 60 * 60 * 1000;

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

// Returns { value, corrupt } — a parse failure is reported, never silently
// dropped: corrupt legacy files count toward runMigration's `skipped` total
// and keep needsMigration true so the loss is surfaced, not hidden.
async function readJsonTolerant(filePath) {
  try {
    return { value: await readJsonIfExists(filePath), corrupt: false };
  } catch {
    return { value: null, corrupt: true };
  }
}

async function listJsonFiles(dirPath) {
  let entries = [];
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((e) => e.isFile() && e.name.endsWith('.json'))
    .map((e) => e.name)
    .sort();
}

const inBackup = (entry) => entry.name !== 'v2' && !entry.name.startsWith('v1-backup-');

/** True when `dest` already holds a byte-identical copy of every file under `src`. */
async function holdsSame(src, dest, keep = () => true) {
  for (const entry of await fs.readdir(src, { withFileTypes: true })) {
    if (!keep(entry)) continue;
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      if (!await holdsSame(from, to)) return false;
    } else if (entry.isFile()) {
      const copy = await fs.readFile(to).catch(() => null);
      if (!copy?.equals(await fs.readFile(from))) return false;
    }
  }
  return true;
}

/** Newest v1-backup dir that already holds the current legacy files, else null. */
async function sameBackup(memoryRoot) {
  const newest = (await fs.readdir(memoryRoot))
    .filter((name) => /^v1-backup-\d+$/.test(name))
    .sort((a, b) => Number(b.slice(10)) - Number(a.slice(10)))[0];
  if (!newest) return null;
  const dir = path.join(memoryRoot, newest);
  return await holdsSame(memoryRoot, dir, inBackup) ? dir : null;
}

async function copyDirRecursive(srcDir, destDir) {
  await fs.mkdir(destDir, { recursive: true });
  const entries = await fs.readdir(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const src = path.join(srcDir, entry.name);
    const dest = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      await copyDirRecursive(src, dest);
    } else if (entry.isFile()) {
      await fs.copyFile(src, dest);
    }
  }
}

// Source shape consumed by mapLegacySources:
//   { user, userFile, projects:[{id,file,content}],
//     sessions:[{file,session}], corruptFiles, corrupt:[fileName] }
async function collectLegacySources(paths) {
  const sources = { user: null, userFile: null, projects: [], sessions: [], corruptFiles: 0, corrupt: [], corruptPaths: [] };

  const user = await readJsonTolerant(paths.userMemoryPath);
  if (user.corrupt) {
    sources.corruptFiles += 1;
    sources.corrupt.push(path.basename(paths.userMemoryPath));
    sources.corruptPaths.push(paths.userMemoryPath);
  }
  if (user.value) {
    sources.user = user.value;
    sources.userFile = path.basename(paths.userMemoryPath);
  }

  for (const name of await listJsonFiles(paths.projectsDir)) {
    const filePath = path.join(paths.projectsDir, name);
    const { value: content, corrupt } = await readJsonTolerant(filePath);
    if (corrupt) {
      sources.corruptFiles += 1;
      sources.corrupt.push(name);
      sources.corruptPaths.push(filePath);
      continue;
    }
    if (!content) continue;
    if (name.endsWith('.archive.json')) {
      for (const s of Array.isArray(content.sessions) ? content.sessions : []) {
        sources.sessions.push({ file: name, session: s });
      }
      continue;
    }
    sources.projects.push({ id: content.id ?? name.replace(/\.json$/, ''), file: name, content });
  }

  for (const name of await listJsonFiles(paths.sessionsDir)) {
    const filePath = path.join(paths.sessionsDir, name);
    const { value: content, corrupt } = await readJsonTolerant(filePath);
    if (corrupt) {
      sources.corruptFiles += 1;
      sources.corrupt.push(name);
      sources.corruptPaths.push(filePath);
      continue;
    }
    if (!content) continue;
    if (name.endsWith('.archive.json') && Array.isArray(content.sessions)) {
      for (const s of content.sessions) sources.sessions.push({ file: name, session: s });
    } else {
      sources.sessions.push({ file: name, session: content });
    }
  }

  return sources;
}

function hasLegacyContent(sources) {
  return Boolean(sources.user) || sources.projects.length > 0
    || sources.sessions.length > 0 || sources.corruptFiles > 0;
}

async function episodeTtlMsFor(projectRoot, { homeDir } = {}) {
  const config = await loadRuntimeConfig(projectRoot, { homeDir });
  const ttlDays = Number.isFinite(config?.memoryV2?.episodeTtlDays) && config.memoryV2.episodeTtlDays > 0
    ? config.memoryV2.episodeTtlDays
    : 90;
  return ttlDays * DAY_MS;
}

/**
 * unreadLegacyFiles(projectRoot, { legacyInUse }) → [path]
 * Damaged legacy files whose content reaches no reader: the migration has not taken them
 * (no marker), or v2 is not in use and the legacy files are what gets read.
 */
export async function unreadLegacyFiles(projectRoot, { legacyInUse = false } = {}) {
  const paths = buildRuntimePaths(projectRoot);
  if (!legacyInUse && await pathExists(path.join(paths.memoryV2Dir, MARKER_NAME))) return [];
  return (await collectLegacySources(paths)).corruptPaths;
}

/**
 * needsMigration(projectRoot) → boolean
 * True when the marker is absent AND legacy memory files exist.
 */
export async function needsMigration(projectRoot) {
  const paths = buildRuntimePaths(projectRoot);
  const markerPath = path.join(paths.memoryV2Dir, MARKER_NAME);
  if (await pathExists(markerPath)) return false;
  const sources = await collectLegacySources(paths);
  return hasLegacyContent(sources);
}

/**
 * runMigration(projectRoot, { dryRun?, homeDir? } = {})
 * → { migrated, skipped, plan, markerPath, backupDir, corruptFiles, corrupt }
 * No-op when the marker exists or no legacy files exist. dryRun returns the
 * full per-record plan ({id, source, action, reason}) and writes nothing.
 * `corruptFiles`/`corrupt` surface unreadable legacy sources; the marker is
 * written only when corruptFiles === 0 — otherwise needsMigration stays true
 * and the corrupt remainder is never silently abandoned.
 */
export async function runMigration(projectRoot, { dryRun = false, homeDir } = {}) {
  const paths = buildRuntimePaths(projectRoot);
  const markerPath = path.join(paths.memoryV2Dir, MARKER_NAME);
  const empty = { migrated: 0, skipped: 0, plan: [], markerPath, backupDir: null, corruptFiles: 0, corrupt: [] };

  if (await pathExists(markerPath)) return empty;

  const sources = await collectLegacySources(paths);
  if (!hasLegacyContent(sources)) return empty;

  // Tombstones + alias resolution feed the pure mapper — tombstone
  // precedence is planned here and enforced again inside mutateMemory.
  // Registry lookups are async and scoped to THIS home, so legacy ids are
  // pre-resolved and handed to the mapper as a synchronous closure.
  // `projectId` is the migrating project's own verified identity
  // (read-only: mint:false) — the mapper only marks an alias conflict when a
  // legacy name resolves away from this VERIFIED identity; an unbound or
  // foreign-registered name keeps the legacy id rather than losing data.
  const prior = await readRecordStore(paths.memoryV2RecordsPath);
  const ownIdentity = await resolveProjectIdentity(projectRoot, { homeDir, mint: false })
    .catch(() => null);
  const ownProjectId = ownIdentity?.projectId ?? null;
  const resolvedIds = new Map();
  for (const p of sources.projects) {
    if (p.id && !resolvedIds.has(p.id)) {
      resolvedIds.set(p.id, await lookupRegisteredProjectId(p.id, { homeDir }));
    }
  }
  const { records, plan, skipped } = mapLegacySources(sources, {
    projectId: ownProjectId,
    now: Date.now(),
    episodeTtlMs: await episodeTtlMsFor(projectRoot, { homeDir }),
    tombstones: prior.tombstones,
    existing: prior.records,
    resolveProjectId: (legacyId) => resolvedIds.get(legacyId) ?? null,
  });

  const corruptFiles = sources.corruptFiles;
  const corrupt = [...sources.corrupt];
  if (dryRun) {
    return { migrated: records.length, skipped, plan, markerPath, backupDir: null, corruptFiles, corrupt };
  }

  // Backup-first only when there are records to merge — a corrupt-only rerun
  // would otherwise pile up empty v1-backup dirs on every lazy retry.
  // A migration that cannot finish (corrupt legacy file, writer stage off) runs
  // again on every memory call: the copy it already made is not made again.
  let backupDir = records.length > 0 ? await sameBackup(paths.memoryRoot) : null;
  if (records.length > 0 && !backupDir) {
    backupDir = path.join(paths.memoryRoot, `v1-backup-${Date.now()}`);
    const entries = await fs.readdir(paths.memoryRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (!inBackup(entry)) continue;
      const src = path.join(paths.memoryRoot, entry.name);
      const dest = path.join(backupDir, entry.name);
      if (entry.isDirectory()) {
        await copyDirRecursive(src, dest);
      } else if (entry.isFile()) {
        await fs.mkdir(backupDir, { recursive: true });
        await fs.copyFile(src, dest);
      }
    }
  }


  // Merge into the existing store through mutateMemory's restore op — the
  // single guarded write entry. Tombstone precedence lives there, so a
  // purged record can never resurrect via re-migration; source_fingerprint
  // + deterministic-id dedupe keeps the merge idempotent. A non-ok status
  // (corrupt/disabled/rejected) is fail-closed: surface it as an error
  // rather than writing the marker over a store that never received the
  // records.
  const { mutateMemory } = await import('./mutateMemory.js');
  const restore = await mutateMemory(
    { kind: 'project', projectRoot, homeDir },
    { op: 'restore', payload: { records } },
  );
  if (restore.status !== 'ok') {
    throw new Error(
      `runMigration: restore rejected — ${restore.status}${restore.reason ? `:${restore.reason}` : ''}`,
    );
  }
  const migrated = restore.added ?? 0;

  const counts = {
    total: records.length,
    skipped,
    byType: records.reduce((acc, r) => ({ ...acc, [r.type]: (acc[r.type] ?? 0) + 1 }), {}),
  };
  // C90-02: the marker is written ONLY when no corrupt legacy file remains.
  // Writing it while a file is unreadable would flip needsMigration to false
  // and silently abandon that file's data forever.
  if (corruptFiles === 0) {
    await writeJson(markerPath, {
      migratedAt: Date.now(),
      counts,
      backupDir,
    });
  } else {
    console.warn(
      `[UKit] migration skipped ${corruptFiles} corrupt legacy file(s): ${corrupt.join(', ')}`
      + ' — marker NOT written; repair or remove them and migrate again.',
    );
  }

  return { migrated, skipped, plan, markerPath, backupDir, corruptFiles, corrupt };
}
