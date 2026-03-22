import path from 'node:path';
import { writeFileAtomic, copyFileSafe, createDirectoryLink, removeLinkOnly } from './fileOps.js';

export async function applyDiffResults(diffResults, { backupRoot, projectRoot } = {}) {
  const writes = [];

  for (const entry of diffResults) {
    if (entry.action !== 'create' && entry.action !== 'update') {
      continue;
    }

    if (entry.type === 'link') {
      // Remove existing symlink before recreating.
      // Use removeLinkOnly — NOT removeLinkOrDir — to protect real directories that may
      // contain user content. If the path is a real directory, skip and warn instead of
      // recursively deleting it.
      if (entry.action === 'update') {
        const removed = await removeLinkOnly(entry.targetPath);
        if (!removed) {
          console.warn(
            `[UKit] Warning: skipping link update for ${entry.targetPath} — path exists as a real directory (possible user content). Remove it manually if intended.`,
          );
          continue;
        }
      }
      await createDirectoryLink(entry.linkTarget, entry.targetPath);
      writes.push({
        id: entry.id,
        targetPath: entry.targetPath,
        action: entry.action,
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

    const nextContent =
      entry.mergeStrategy === 'append' && entry.exists && entry.existingContent !== null
        ? `${entry.existingContent}${entry.renderedContent}`
        : entry.mergeStrategy === 'prepend' && entry.exists && entry.existingContent !== null
          ? `${entry.renderedContent}${entry.existingContent}`
          : entry.renderedContent;

    await writeFileAtomic(entry.targetPath, nextContent);
    writes.push({
      id: entry.id,
      targetPath: entry.targetPath,
      action: entry.action,
    });
  }

  return writes;
}
