import fs from 'node:fs/promises';
import path from 'node:path';
import { ensureDir, copyFileSafe } from './fileOps.js';

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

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

  if (!(await pathExists(indexPath))) {
    throw new Error(`Backup index not found for backup ${backupId}`);
  }

  const indexRaw = await fs.readFile(indexPath, 'utf8');
  const index = JSON.parse(indexRaw);

  const restoredFiles = [];
  for (const file of index.files ?? []) {
    const destination = file.sourcePath;

    if (!path.resolve(destination).startsWith(path.resolve(projectRoot))) {
      throw new Error(`Restore path escapes project root: ${destination}`);
    }

    await ensureDir(path.dirname(destination));
    await copyFileSafe(file.backupPath, destination);
    restoredFiles.push(destination);
  }

  return {
    restored: restoredFiles.length,
    backupId,
    files: restoredFiles,
    availableBackupIds: backupIds,
  };
}
