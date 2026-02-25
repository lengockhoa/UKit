import path from 'node:path';
import { ensureDir, copyFileSafe, writeJson } from './fileOps.js';

export async function backupDiffResults({ diffResults, backupsRoot, projectRoot }) {
  // Skip link entries — symlinks/directories can't be backed up with copyFile
  const changed = diffResults.filter((entry) => entry.action === 'update' && entry.type !== 'link');

  if (changed.length === 0) {
    return {
      backupId: null,
      backupDir: null,
      files: [],
    };
  }

  const backupId = new Date().toISOString().replaceAll(':', '-');
  const backupDir = path.join(backupsRoot, backupId);
  await ensureDir(backupDir);

  const files = [];

  for (const entry of changed) {
    const relativePath = path.relative(projectRoot, entry.targetPath);

    const backupPath = path.join(backupDir, relativePath);
    await copyFileSafe(entry.targetPath, backupPath);

    files.push({
      sourcePath: entry.targetPath,
      backupPath,
      relativePath,
    });
  }

  await writeJson(path.join(backupDir, 'backup-index.json'), {
    backupId,
    createdAt: new Date().toISOString(),
    files,
  });

  return {
    backupId,
    backupDir,
    files,
  };
}
