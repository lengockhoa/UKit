import fs from 'node:fs/promises';

async function readFileOrNull(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return null;
  }
}

export async function diffInstallPlan(plan) {
  const results = [];

  for (const entry of plan.entries) {
    const existingContent = await readFileOrNull(entry.targetPath);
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

    results.push({
      ...entry,
      exists,
      action,
      existingContent,
    });
  }

  return results;
}
