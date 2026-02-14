import { writeFileAtomic } from './fileOps.js';

export async function applyDiffResults(diffResults) {
  const writes = [];

  for (const entry of diffResults) {
    if (entry.action === 'create' || entry.action === 'update') {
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
  }

  return writes;
}
