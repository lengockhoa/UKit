import fs from 'node:fs/promises';
import { isSymlinkTo } from './fileOps.js';

async function readFileOrNull(filePath, encoding = 'utf8') {
  try {
    if (encoding === null) {
      return await fs.readFile(filePath);
    }
    return await fs.readFile(filePath, encoding);
  } catch {
    return null;
  }
}

async function checkLinkStatus(targetPath, linkTarget) {
  try {
    const stat = await fs.lstat(targetPath);
    if (!stat.isSymbolicLink()) {
      return 'update'; // exists but is not a symlink — needs replacing
    }
    return (await isSymlinkTo(targetPath, linkTarget)) ? 'unchanged' : 'update';
  } catch {
    return 'create'; // does not exist
  }
}

function resolveFileAction(entry, existingContent) {
  const exists = existingContent !== null;
  const binaryEntry = Buffer.isBuffer(entry.renderedContent);

  let action;
  if (!exists) {
    action = 'create';
  } else if (entry.mergeStrategy === 'append' && !binaryEntry) {
    action = existingContent.endsWith(entry.renderedContent) ? 'unchanged' : 'update';
  } else if (entry.mergeStrategy === 'prepend' && !binaryEntry) {
    action = existingContent.startsWith(entry.renderedContent) ? 'unchanged' : 'update';
  } else if (binaryEntry) {
    action = Buffer.isBuffer(existingContent) && existingContent.equals(entry.renderedContent)
      ? 'unchanged'
      : entry.mergeStrategy === 'skip'
        ? 'skip'
        : 'update';
  } else if (existingContent === entry.renderedContent) {
    action = 'unchanged';
  } else if (entry.mergeStrategy === 'skip') {
    action = 'skip';
  } else {
    action = 'update';
  }

  return { ...entry, exists, action, existingContent };
}

export async function diffInstallPlan(plan) {
  // Check all entries in parallel
  const results = await Promise.all(
    plan.entries.map(async (entry) => {
      if (entry.type === 'link') {
        const action = await checkLinkStatus(entry.targetPath, entry.linkTarget);
        return { ...entry, exists: action !== 'create', action, existingContent: null };
      }

      const existingContent = await readFileOrNull(
        entry.targetPath,
        Buffer.isBuffer(entry.renderedContent) ? null : 'utf8',
      );
      return resolveFileAction(entry, existingContent);
    }),
  );

  return results;
}
