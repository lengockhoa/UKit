import fs from 'node:fs/promises';
import path from 'node:path';
import { pathExists, readJsonIfExists, ensureDir, copyFileSafe } from './fileOps.js';

async function listDirectories(dirPath) {
  if (!(await pathExists(dirPath))) {
    return [];
  }

  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
}

export async function restoreLatestBackup({ backupsRoot, projectRoot, requestedBackupId }) {
  const backupIds = await listDirectories(backupsRoot);
  if (backupIds.length === 0) {
    return {
      restored: 0,
      backupId: null,
      files: [],
      availableBackupIds: [],
    };
  }

  const backupId = requestedBackupId ?? backupIds[backupIds.length - 1];
  if (!backupIds.includes(backupId)) {
    return {
      restored: 0,
      backupId: null,
      files: [],
      availableBackupIds: backupIds,
      missingBackupId: backupId,
    };
  }

  const backupDir = path.join(backupsRoot, backupId);
  const indexPath = path.join(backupDir, 'backup-index.json');
  const index = await readJsonIfExists(indexPath);

  if (!index) {
    throw new Error(`Backup index not found for backup ${backupId}`);
  }

  const files = index.files ?? [];
  const resolvedProjectRoot = path.resolve(projectRoot);

  // Validate all paths before restoring
  // NOTE: Must check with trailing sep to prevent /project-evil from matching /project
  const projectRootWithSep = resolvedProjectRoot.endsWith(path.sep)
    ? resolvedProjectRoot
    : resolvedProjectRoot + path.sep;

  for (const file of files) {
    const resolved = path.resolve(file.sourcePath);
    if (resolved !== resolvedProjectRoot && !resolved.startsWith(projectRootWithSep)) {
      throw new Error(`Restore path escapes project root: ${file.sourcePath}`);
    }
  }

  // Restore all files in parallel
  const restoredFiles = await Promise.all(
    files.map(async (file) => {
      await ensureDir(path.dirname(file.sourcePath));
      await copyFileSafe(file.backupPath, file.sourcePath);
      return file.sourcePath;
    }),
  );

  return {
    restored: restoredFiles.length,
    backupId,
    files: restoredFiles,
    availableBackupIds: backupIds,
  };
}
