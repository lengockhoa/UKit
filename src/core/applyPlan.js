import { writeFileAtomic, createDirectoryLink, removeLinkOrDir } from './fileOps.js';

export async function applyDiffResults(diffResults) {
  const writes = [];

  for (const entry of diffResults) {
    if (entry.action !== 'create' && entry.action !== 'update') {
      continue;
    }

    if (entry.type === 'link') {
      // Remove existing symlink/dir before recreating
      if (entry.action === 'update') {
        await removeLinkOrDir(entry.targetPath);
      }
      await createDirectoryLink(entry.linkTarget, entry.targetPath);
      writes.push({
        id: entry.id,
        targetPath: entry.targetPath,
        action: entry.action,
      });
      continue;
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
