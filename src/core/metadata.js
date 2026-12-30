import path from 'node:path';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { ensureDir, fileMode, writeJson, readJsonIfExists, withFileLock } from './fileOps.js';
import { settingsFormatOf } from './diffPlan.js';

// FR-015 (W2-C2): install.json is the project's install ledger — a corrupt
// file must never read as "not installed" (data loss: reinstall would wipe the
// tracked-file manifest and orphan managed files) and never surface as a bare
// SyntaxError. Every read site wraps parse failures in a typed error; real fs
// failures (EACCES, EISDIR, …) keep their own codes.
export class InstallMetadataError extends Error {
  constructor(message, code = 'install_metadata_corrupt', { cause } = {}) {
    super(message);
    this.name = 'InstallMetadataError';
    this.code = code;
    if (cause !== undefined) this.cause = cause;
  }
}

/**
 * `readJsonIfExists` + typed parse failures: absent → null (first install),
 * corrupt JSON → InstallMetadataError naming the file. Non-parse errors keep
 * their fs codes so callers can still distinguish EACCES/EIO from corruption.
 */
export async function readInstallMetadata(installMetaPath) {
  try {
    const data = await readJsonIfExists(installMetaPath);
    if (data !== null && (typeof data !== 'object' || Array.isArray(data))) throw new SyntaxError('not a JSON object');
    if (data !== null && data.files != null && !Array.isArray(data.files)) throw new SyntaxError('"files" is not a list');
    return data;
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new InstallMetadataError(
        `Install metadata is corrupt: ${installMetaPath} is not valid JSON (${error.message}). `
        + 'Remove it to reinstall cleanly, or restore it from a backup — UKit will not overwrite it.',
        'install_metadata_corrupt',
        { cause: error },
      );
    }
    throw error;
  }
}

function normalizeTrackedRelativePath(relativePath) {
  if (typeof relativePath !== 'string') {
    return null;
  }

  const trimmed = relativePath.trim();
  if (!trimmed) {
    return null;
  }

  return trimmed.replace(/\\/g, '/');
}

function isSameOrDescendantPath(candidatePath, parentPath) {
  if (!candidatePath || !parentPath) {
    return false;
  }

  return candidatePath === parentPath || candidatePath.startsWith(`${parentPath}/`);
}

// M5-S5: install.json schema. 1 = legacy (no schemaVersion; string or {p,t[,h]} entries).
// 2 = adds schemaVersion + tombstones. Backfill never invents hashes: a missing `h` stays
// missing, so prune/uninstall keep such files.
export const INSTALL_SCHEMA_VERSION = 2;

export function backfillInstallMetadata(data) {
  if (!data || data.tool !== 'ukit') return data;
  const files = Array.isArray(data.files)
    ? data.files.map((e) => (typeof e === 'string' ? { p: e, t: 'config' } : e))
    : data.files;
  return {
    ...data,
    files,
    schemaVersion: Number.isInteger(data.schemaVersion) ? data.schemaVersion : 1,
    tombstones: Array.isArray(data.tombstones) ? data.tombstones : [],
  };
}

export async function writeInstallMetadata({
  installMetaPath,
  packageVersion,
  manifest,
  stackContext,
  providerContext,
  summary,
  writes = [],
  projectRoot,
  managedRelativePaths = null,
  retainedManagedRelativePaths = [],
  ompConfigOwnership = null,
  settingsDefaultsMigration = null,
  settingsShippedDefaults = null,
  settingsFormat = null,
  managedHashes = null,
  managedSections = null,
  ownerOriginals = null,
  operation = null,
  provenance = null,
  lockStaleMs,
  lockMaxWaitMs,
}) {
  const writeResult = await withFileLock(installMetaPath, async () => {
    // Accumulate file tracking across re-installs so files written in earlier
    // runs remain tracked (they are 'skip'/'unchanged' on re-install and don't
    // appear in the current writes, but we still need to remove them on
    // uninstall). The read→merge→write runs under withFileLock (C79-12):
    // concurrent installs used to read the same pre-state and last-writer-wins
    // the merge, silently losing tracked-file entries.
    const previousData = await readInstallMetadata(installMetaPath);
    const previousFiles = previousData?.tool === 'ukit' && Array.isArray(previousData?.files)
      ? previousData.files
      : [];
    const managedPathSet = Array.isArray(managedRelativePaths)
      ? new Set(managedRelativePaths.map((value) => normalizeTrackedRelativePath(value)).filter(Boolean))
      : null;
    const retainedManagedPathSet = new Set(
      retainedManagedRelativePaths.map((value) => normalizeTrackedRelativePath(value)).filter(Boolean),
    );

    // Convert writes to tracked entries stored as relative paths for portability.
    const newEntries = projectRoot
      ? writes.map((w) => ({
          p: normalizeTrackedRelativePath(path.relative(projectRoot, w.targetPath)),
          t: w.type, // 'link', 'command', 'agent', 'hook', 'config', 'skill', etc.
        })).filter((entry) => {
          if (!entry.p) {
            return false;
          }
          if (!managedPathSet) {
            return true;
          }
          return managedPathSet.has(entry.p) || retainedManagedPathSet.has(entry.p);
        })
      : [];

    // Merge: keep entries from previous runs for paths not re-written this run,
    // then append new entries (updating type info for any that were re-written).
    const newPaths = new Set(newEntries.map((e) => e.p));
    const retained = previousFiles.filter((e) => {
      const p = normalizeTrackedRelativePath(typeof e === 'string' ? e : e?.p);
      if (!p) {
        return false;
      }
      if (managedPathSet && !managedPathSet.has(p) && !retainedManagedPathSet.has(p)) {
        return false;
      }
      return !newPaths.has(p);
    });
    const allFiles = [...retained, ...newEntries];

    // M5-S3: tombstone every path that was tracked before and is no longer managed (removed
    // from the template, pruned, or kept-modified by prune). Records the last hash so a later
    // run knows the retirement was intentional; a tombstoned path is never re-adopted as
    // managed unless the template ships it again (then the tombstone is cleared).
    const finalPathSet = new Set(allFiles.map((e) => normalizeTrackedRelativePath(typeof e === 'string' ? e : e?.p)));
    const prevTombstones = Array.isArray(previousData?.tombstones) ? previousData.tombstones : [];
    const tombstoneMap = new Map(
      prevTombstones.filter((t) => t && typeof t.p === 'string' && !finalPathSet.has(t.p)).map((t) => [t.p, t]),
    );
    if (previousData?.tool === 'ukit') {
      for (const e of previousFiles) {
        const p = normalizeTrackedRelativePath(typeof e === 'string' ? e : e?.p);
        if (!p || finalPathSet.has(p) || tombstoneMap.has(p)) continue;
        tombstoneMap.set(p, {
          p,
          h: typeof e === 'object' && typeof e.h === 'string' ? e.h : null,
          v: packageVersion,
          t: new Date().toISOString(),
        });
      }
    }
    // CR-13: optional content hash (`h`) for managed templates; absent = legacy entry.
    const hashEntries = Object.entries(managedHashes ?? {});
    if (hashEntries.length > 0) {
      const normalized = allFiles.map((e) => (typeof e === 'string' ? { p: e, t: 'config' } : e));
      for (const [p, h] of hashEntries) {
        const found = normalized.find((e) => normalizeTrackedRelativePath(e.p) === p);
        if (found) found.h = h;
        else normalized.push({ p, t: 'config', h });
      }
      allFiles.splice(0, allFiles.length, ...normalized);
    }

    const metadata = {
      tool: 'ukit',
      schemaVersion: INSTALL_SCHEMA_VERSION,
      version: packageVersion,
      installedAt: new Date().toISOString(),
      manifest: {
        name: manifest.name,
        version: manifest.version,
      },
      stack: stackContext,
      providers: providerContext,
      summary,
      files: allFiles,
    };
    // The run that produced this state (with any interrupted runs it finished) and where each side came from.
    if (operation) metadata.operation = operation;
    if (provenance) metadata.provenance = provenance;
    if (tombstoneMap.size > 0) metadata.tombstones = [...tombstoneMap.values()];
    // Ownership record for .omp/config.yml (what UKit installed vs what was there
    // before) — lets uninstall revert only UKit's changes. Kept across runs.
    const ownership = ompConfigOwnership ?? (previousData?.tool === 'ukit' ? previousData.ompConfigOwnership : null);
    if (ownership) metadata.ompConfigOwnership = ownership;
    // One-time .claude/settings.json defaults migration marker (see diffPlan.js). Kept across runs.
    const migrationMarker = settingsDefaultsMigration ?? (previousData?.tool === 'ukit' ? previousData.settingsDefaultsMigration : null);
    if (migrationMarker) metadata.settingsDefaultsMigration = migrationMarker;
    // Provenance of the settings.json defaults UKit wrote on a fresh create. Kept across runs.
    const shippedDefaults = settingsShippedDefaults ?? (previousData?.tool === 'ukit' ? previousData.settingsShippedDefaults : null);
    if (shippedDefaults) metadata.settingsShippedDefaults = shippedDefaults;
    // Layout of settings.json as the FIRST install found it, so uninstall can write it back that way. Never re-captured;
    // a later run only takes out what the owner has removed since.
    // An older record held the whole file (`settingsOriginal`): only its layout is carried over.
    const format = previousData?.tool === 'ukit'
      ? settingsFormat ?? previousData.settingsFormat ?? settingsFormatOf(previousData.settingsOriginal)
      : settingsFormat;
    if (format) metadata.settingsFormat = format;

    // Per-section template hashes (section-merge baseline for managed templates). Kept across
    // runs; entries for files rewritten this run are replaced.
    const prevSections = previousData?.tool === 'ukit' && previousData.managedSections && typeof previousData.managedSections === 'object'
      ? previousData.managedSections
      : {};
    const mergedSections = { ...prevSections, ...(managedSections ?? {}) };
    if (Object.keys(mergedSections).length > 0) metadata.managedSections = mergedSections;

    // The owner's own file that the first install replaced at a managed path: relative path -> its backup (relative to
    // the project). Recorded once and never re-captured, so uninstall can put the owner's file back. Kept while the
    // path stays tracked.
    const prevOriginals = previousData?.tool === 'ukit' && previousData.ownerOriginals && typeof previousData.ownerOriginals === 'object'
      && !Array.isArray(previousData.ownerOriginals) ? previousData.ownerOriginals : {};
    const mergedOriginals = {};
    for (const [rel, backup] of Object.entries({ ...(ownerOriginals ?? {}), ...prevOriginals })) {
      if (typeof backup === 'string' && finalPathSet.has(normalizeTrackedRelativePath(rel))) mergedOriginals[rel] = backup;
    }
    if (Object.keys(mergedOriginals).length > 0) metadata.ownerOriginals = mergedOriginals;

    // Legacy `.ukit-new` provenance (sidecars are no longer written). Previously recorded
    // hashes are kept only while the file on disk still matches, so a later cleanup /
    // uninstall can still attribute them; nothing new is ever added.
    const previousSidecars = previousData?.tool === 'ukit' && previousData.sidecars && typeof previousData.sidecars === 'object'
      ? previousData.sidecars
      : {};
    const mergedSidecars = { ...previousSidecars };
    const verifiedSidecars = {};
    if (projectRoot) {
      for (const [relPath, hash] of Object.entries(mergedSidecars)) {
        if (typeof hash !== 'string' || !relPath) continue;
        const absPath = path.join(projectRoot, relPath);
        try {
          const stat = await fs.lstat(absPath);
          if (stat.isSymbolicLink() || !stat.isFile()) continue;
          const current = await fs.readFile(absPath);
          if (createHash('sha256').update(current).digest('hex') === hash) {
            verifiedSidecars[relPath] = hash;
          }
        } catch {
          // vanished/unreadable — forget the record
        }
      }
    }
    if (Object.keys(verifiedSidecars).length > 0) metadata.sidecars = verifiedSidecars;

    await ensureDir(path.dirname(installMetaPath));
    // It can hold the whole of .omp/config.yml: never readable by more people than that file is.
    const ownerMode = metadata.ompConfigOwnership && projectRoot ? await fileMode(path.join(projectRoot, '.omp', 'config.yml')) : null;
    const narrow = ownerMode !== null && (ownerMode & 0o044) !== 0o044;
    await writeJson(installMetaPath, metadata, narrow ? { mode: ownerMode | 0o600 } : undefined);
    return 'written';
  }, { staleMs: lockStaleMs, maxWaitMs: lockMaxWaitMs });

  if (writeResult === undefined) {
    // FR-012 / SPEC §14: lock-wait expiry degrades explicitly — warn and skip
    // the bookkeeping write rather than aborting the install or writing
    // unlocked (the drop is also journaled by withFileLock).
    console.warn(
      `[UKit] Skipping install metadata write — install.json lock stayed held past the wait budget (${installMetaPath}). Tracked files for this run may be incomplete.`,
    );
  }
}

export const CLI_LOCATOR_REL = path.join('.ukit', 'storage', 'cli.json');

// `.ukit/storage/cli.json` — absolute node + CLI entry of the install that
// last refreshed this project. Read by .claude/ukit/runtime/ukit-cli.mjs so
// hook-side CLI spawns work without `ukit` on the host's PATH. Advisory:
// a write failure only degrades hooks back to the PATH lookup.
export async function writeCliLocator({ projectRoot, packageRoot, packageVersion }) {
  if (!projectRoot || !packageRoot) return false;
  try {
    await writeJson(path.join(projectRoot, CLI_LOCATOR_REL), {
      node: process.execPath,
      bin: path.join(path.resolve(packageRoot), 'bin', 'ukit'),
      version: packageVersion ?? null,
      writtenAt: new Date().toISOString(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function removeTrackedPathsFromMetadata({
  installMetaPath,
  projectRoot,
  removeRelativePaths = [],
  lockStaleMs,
  lockMaxWaitMs,
}) {
  if (!removeRelativePaths.length) {
    return;
  }

  const removeResult = await withFileLock(installMetaPath, async () => {
    const metadata = await readInstallMetadata(installMetaPath);
    if (!metadata || metadata.tool !== 'ukit' || !Array.isArray(metadata.files)) {
      return 'noop';
    }

    const targetPaths = [...new Set(removeRelativePaths
      .map((relPath) => (typeof relPath === 'string' ? relPath.trim().replace(/\\/g, '/') : ''))
      .filter(Boolean))];

    const filteredFiles = metadata.files.filter((entry) => {
      const p = typeof entry === 'string' ? entry : entry?.p;
      if (!p) {
        return true;
      }
      const normalized = p.trim().replace(/\\/g, '/');
      return !targetPaths.some((targetPath) => isSameOrDescendantPath(normalized, targetPath));
    });

    if (filteredFiles.length === metadata.files.length) {
      return 'noop';
    }

    await writeJson(installMetaPath, { ...metadata, files: filteredFiles });
    return 'written';
  }, { staleMs: lockStaleMs, maxWaitMs: lockMaxWaitMs });

  if (removeResult === undefined) {
    // Same explicit-degrade contract as writeInstallMetadata: warn, skip the
    // write, never mutate install.json unlocked.
    console.warn(
      `[UKit] Skipping install metadata update — install.json lock stayed held past the wait budget (${installMetaPath}). Removed paths may still be listed as tracked.`,
    );
  }
}
