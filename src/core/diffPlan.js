import fs from 'node:fs/promises';
import { isSymlinkTo } from './fileOps.js';

async function readFileOrNull(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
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

  let action;
  if (!exists) {
    action = 'create';
  } else if (entry.mergeStrategy === 'append') {
    action = existingContent.includes(entry.renderedContent) ? 'unchanged' : 'update';
  } else if (entry.mergeStrategy === 'prepend') {
    action = existingContent.startsWith(entry.renderedContent) ? 'unchanged' : 'update';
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

      const existingContent = await readFileOrNull(entry.targetPath);
      return resolveFileAction(entry, existingContent);
    }),
  );

  return results;
}
