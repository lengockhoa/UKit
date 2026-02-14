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

async function walkDirectory(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkDirectory(fullPath)));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }

  return files;
}

export async function buildInstallPlan({ manifest, stackContext, templatesRoot, variables, projectRoot }) {
  const selectedItems = selectManifestItems({
    items: manifest.items,
    detectedPacks: stackContext.detectedPacks,
  });

  const planEntries = [];
  const manifestSourcePaths = new Set();
  const explicitTargetPaths = new Set();

  for (const item of selectedItems) {
    const sourcePath = safeResolve(templatesRoot, item.sourceTemplate);
    const targetPath = safeResolve(projectRoot, item.targetPath);

    manifestSourcePaths.add(sourcePath);
    explicitTargetPaths.add(targetPath);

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

  // Auto-discover files in templates/ not covered by manifest
  const allTemplateFiles = await walkDirectory(templatesRoot);

  for (const filePath of allTemplateFiles) {
    if (manifestSourcePaths.has(filePath)) continue;

    const relativePath = path.relative(templatesRoot, filePath);
    const targetPath = safeResolve(projectRoot, relativePath);
    if (explicitTargetPaths.has(targetPath)) continue;

    const templateRaw = await readTemplateFile(filePath);
    const renderedContent = renderTemplateString(templateRaw, variables);

    planEntries.push({
      id: `auto:${relativePath}`,
      type: 'auto',
      sourcePath: filePath,
      targetPath,
      mergeStrategy: 'overwrite_with_backup',
      renderedContent,
      requires: [],
    });
  }

  return {
    selectedItems,
    entries: planEntries,
  };
}
