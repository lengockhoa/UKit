import fs from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic, copyFileSafe, createDirectoryLink, removeLinkOnly } from './fileOps.js';

export async function applyDiffResults(diffResults, { backupRoot, projectRoot } = {}) {
  const writes = [];
  let skippedUpdates = 0;

  for (const entry of diffResults) {
    if (entry.action !== 'create' && entry.action !== 'update') {
      continue;
    }

    if (entry.type === 'link') {
      // Remove existing symlink before recreating.
      // Use removeLinkOnly — NOT removeLinkOrDir — to protect real directories that may
      // contain user content. If the path is not a symlink, skip and warn instead of
      // recursively deleting it.
      if (entry.action === 'update') {
        const removed = await removeLinkOnly(entry.targetPath);
        if (!removed) {
          // Determine what actually exists at this path for a precise warning message.
          let existingKind = 'unknown path';
          try {
            const stat = await fs.lstat(entry.targetPath);
            existingKind = stat.isDirectory() ? 'real directory' : 'regular file';
          } catch {
            existingKind = 'unknown path';
          }
          console.warn(
            `[UKit] Warning: skipping link update for ${entry.targetPath} — exists as a ${existingKind} (possible user content). Remove it manually if intended.`,
          );
          skippedUpdates += 1;
          continue;
        }
      }
      await createDirectoryLink(entry.linkTarget, entry.targetPath);
      writes.push({
        id: entry.id,
        targetPath: entry.targetPath,
        action: entry.action,
        type: entry.type,
      });
      continue;
    }

    // Back up the existing file before overwriting
    if (
      entry.action === 'update' &&
      entry.mergeStrategy === 'overwrite_with_backup' &&
      backupRoot &&
      projectRoot
    ) {
      const relPath = path.relative(projectRoot, entry.targetPath);
      const timestamp = Date.now();
      const backupPath = path.join(backupRoot, `${relPath}.${timestamp}.bak`);
      await copyFileSafe(entry.targetPath, backupPath);
    }

    const binaryEntry = Buffer.isBuffer(entry.renderedContent);
    const nextContent =
      entry.mergeStrategy === 'append' && entry.exists && entry.existingContent !== null
        ? (
          binaryEntry
            ? Buffer.concat([entry.existingContent, entry.renderedContent])
            : `${entry.existingContent}${entry.renderedContent}`
        )
        : entry.mergeStrategy === 'prepend' && entry.exists && entry.existingContent !== null
          ? (
            binaryEntry
              ? Buffer.concat([entry.renderedContent, entry.existingContent])
              : `${entry.renderedContent}${entry.existingContent}`
          )
          : entry.renderedContent;

    await writeFileAtomic(entry.targetPath, nextContent);
    if (typeof entry.mode === 'number') {
      await fs.chmod(entry.targetPath, entry.mode);
    }
    writes.push({
      id: entry.id,
      targetPath: entry.targetPath,
      action: entry.action,
      type: entry.type,
    });
  }

  return { writes, skippedUpdates };
}
