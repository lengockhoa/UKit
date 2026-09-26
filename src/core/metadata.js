import path from 'node:path';
import { ensureDir, writeJson, readJsonIfExists, withFileLock } from './fileOps.js';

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
    const previousData = await readJsonIfExists(installMetaPath);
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

    const metadata = {
      tool: 'ukit',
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

    await ensureDir(path.dirname(installMetaPath));
    await writeJson(installMetaPath, metadata);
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
    const metadata = await readJsonIfExists(installMetaPath);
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
