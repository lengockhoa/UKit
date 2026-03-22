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

export async function buildInstallPlan({
  manifest,
  stackContext,
  templatesRoot,
  variables,
  projectRoot,
  selectedAdapterItemIds,
}) {
  const selectedItems = selectManifestItems({
    items: manifest.items,
    detectedPacks: stackContext.detectedPacks,
    selectedAdapterItemIds,
  });

  const planEntries = [];
  const manifestSourcePaths = new Set();
  const explicitTargetPaths = new Set();
  const selectedIds = new Set(selectedItems.map((item) => item.id));

  // Collect source directories of excluded manifest items so auto-discovery
  // does not install files that belong to filtered-out packs.
  // Skip link items — their sourceTemplate is relative to projectRoot, not templatesRoot.
  const excludedSourceDirs = [];
  for (const item of manifest.items) {
    if (!selectedIds.has(item.id) && item.type !== 'link') {
      const sourcePath = safeResolve(templatesRoot, item.sourceTemplate);
      const sourceDir = path.dirname(sourcePath) + path.sep;
      excludedSourceDirs.push(sourceDir);
    }
  }

  // Prepare items: resolve paths and collect template reads to parallelize
  const fileItems = [];

  for (const item of selectedItems) {
    const targetPath = safeResolve(projectRoot, item.targetPath);
    explicitTargetPaths.add(targetPath);

    if (item.type === 'link') {
      const linkTarget = safeResolve(projectRoot, item.sourceTemplate);
      planEntries.push({
        id: item.id,
        type: 'link',
        linkTarget,
        targetPath,
        mergeStrategy: item.mergeStrategy ?? 'overwrite_with_backup',
        renderedContent: null,
        requires: item.requires ?? [],
      });
    } else {
      const sourcePath = safeResolve(templatesRoot, item.sourceTemplate);
      manifestSourcePaths.add(sourcePath);
      const stat = await fs.stat(sourcePath);
      fileItems.push({ item, sourcePath, targetPath, sourceMode: stat.mode & 0o777 });
    }
  }

  // Read all template files in parallel
  const templateContents = await Promise.all(
    fileItems.map(({ sourcePath }) => readTemplateFile(sourcePath)),
  );

  for (let i = 0; i < fileItems.length; i++) {
    const { item, sourcePath, targetPath } = fileItems[i];
    const renderedContent = renderTemplateString(templateContents[i], variables);

    planEntries.push({
      id: item.id,
      type: item.type,
      sourcePath,
      targetPath,
      mergeStrategy: item.mergeStrategy,
      renderedContent,
      requires: item.requires ?? [],
      mode: fileItems[i].sourceMode,
    });
  }

  // Auto-discover files in templates/ not covered by manifest
  if (manifest.autoDiscoverTemplates === true) {
    const allTemplateFiles = await walkDirectory(templatesRoot);

    // Filter eligible files first
    const autoFiles = [];
    for (const filePath of allTemplateFiles) {
      if (manifestSourcePaths.has(filePath)) continue;
      if (excludedSourceDirs.some((dir) => filePath.startsWith(dir))) continue;

      const relativePath = path.relative(templatesRoot, filePath);
      const targetPath = safeResolve(projectRoot, relativePath);
      if (explicitTargetPaths.has(targetPath)) continue;

      autoFiles.push({ filePath, relativePath, targetPath });
    }

    // Read all auto-discovered templates in parallel
    const autoContents = await Promise.all(
      autoFiles.map(({ filePath }) => readTemplateFile(filePath)),
    );

    const autoStats = await Promise.all(autoFiles.map(({ filePath }) => fs.stat(filePath)));

    for (let i = 0; i < autoFiles.length; i++) {
      const { filePath, relativePath, targetPath } = autoFiles[i];
      const renderedContent = renderTemplateString(autoContents[i], variables);
      const mode = autoStats[i].mode & 0o777;

      planEntries.push({
        id: `auto:${relativePath}`,
        type: 'auto',
        sourcePath: filePath,
        targetPath,
        mergeStrategy: 'overwrite_with_backup',
        renderedContent,
        requires: [],
        mode,
      });
    }
  }

  return {
    selectedItems,
    entries: planEntries,
  };
}
