import fs from 'node:fs/promises';
import path from 'node:path';
import { selectManifestItems } from '../manifest/selectItems.js';
import { renderTemplateString } from '../render/renderTemplate.js';

function safeResolve(basePath, relativePath) {
  const resolvedPath = path.resolve(basePath, relativePath);
  const relativeToBase = path.relative(basePath, resolvedPath);

  if (relativeToBase.startsWith('..') || path.isAbsolute(relativeToBase)) {
    throw new Error(`Path escapes base directory: ${relativePath}`);
  }

  return resolvedPath;
}

async function readTemplateFile(filePath) {
  return fs.readFile(filePath, 'utf8');
}

export async function buildInstallPlan({ manifest, stackContext, templatesRoot, variables, projectRoot }) {
  const selectedItems = selectManifestItems({
    items: manifest.items,
    detectedPacks: stackContext.detectedPacks,
  });

  const planEntries = [];

  for (const item of selectedItems) {
    const sourcePath = safeResolve(templatesRoot, item.sourceTemplate);
    const targetPath = safeResolve(projectRoot, item.targetPath);

    const templateRaw = await readTemplateFile(sourcePath);
    const renderedContent = renderTemplateString(templateRaw, variables);

    planEntries.push({
      id: item.id,
      type: item.type,
      sourcePath,
      targetPath,
      mergeStrategy: item.mergeStrategy,
      renderedContent,
      requires: item.requires ?? [],
    });
  }

  return {
    selectedItems,
    entries: planEntries,
  };
}
