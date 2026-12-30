import fs from 'node:fs/promises';
import path from 'node:path';
import { selectManifestItems } from '../manifest/selectItems.js';
import { renderTemplateString } from '../render/renderTemplate.js';
import { UKIT_PACKAGE_NAME } from './update.js';
import { parseHostJson } from './fileOps.js';
import { validateModuleClosureSync } from '../../scripts/install/module-dependency-closure.mjs';

const BINARY_TEMPLATE_EXTENSIONS = new Set([
  '.ttf',
  '.otf',
  '.woff',
  '.woff2',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.ico',
  '.webp',
  '.avif',
  '.mp3',
  '.mp4',
  '.mov',
  '.zip',
  '.gz',
  '.tgz',
  '.tar',
  '.pdf',
]);

const FALLBACK_ROOT_GITIGNORE_TEMPLATE = 'node_modules/\n.env\n*.log\n.DS_Store\n';

function isRootGitignoreItem(item) {
  return item?.id === 'gitignore-root'
    && item?.sourceTemplate === '.gitignore'
    && item?.targetPath === '.gitignore';
}

function safeResolve(basePath, relativePath) {
  const resolvedPath = path.resolve(basePath, relativePath);
  const relativeToBase = path.relative(basePath, resolvedPath);

  if ((relativeToBase === '..' || relativeToBase.startsWith(`..${path.sep}`)) || path.isAbsolute(relativeToBase)) {
    throw new Error(`Path escapes base directory: ${relativePath}`);
  }

  return resolvedPath;
}

// Root instruction files are hand-curated canonical sources in the UKit repo itself (they carry
// the repo-only Release Policy, rendered from instructions/ + the repo overlay), so a
// self-install must seed them but never overwrite them.
const SELF_INSTALL_PROTECTED_ROOT_FILES = new Set(['CLAUDE.md', 'AGENTS.md']);

function isSelfInstallProtectedTarget(targetPath, projectRoot) {
  return isDocsTarget(targetPath, projectRoot)
    || SELF_INSTALL_PROTECTED_ROOT_FILES.has(path.relative(projectRoot, targetPath));
}

function isDocsTarget(targetPath, projectRoot) {
  const relative = path.relative(projectRoot, targetPath);
  return relative === 'docs' || relative.startsWith(`docs${path.sep}`);
}

// Detect `ukit install` running against the UKit source repository itself. Two independent
// signals: the templates resolve directly under the install target (`<projectRoot>/templates`
// — the repo layout, which the global CLI does not have), or the target's package.json
// declares UKIT_PACKAGE_NAME (the path check misses the common case where the global CLI runs
// inside the repo).
//
// The path signal deliberately requires `<projectRoot>/templates` exactly, not merely
// "templates somewhere inside projectRoot". A downstream project that installs UKit locally
// (`node_modules/@ngockhoale/ukit/templates`) also has templates inside its root; treating
// that as a self-install downgraded every docs entry to `skip`, so `ukit update` never
// refreshed that project's docs. Only the package root itself being the project root is a
// self-install.
async function isSelfInstall({ templatesRoot, projectRoot }) {
  if (path.dirname(path.resolve(templatesRoot)) === path.resolve(projectRoot)) {
    return true;
  }
  try {
    const raw = await fs.readFile(path.join(projectRoot, 'package.json'), 'utf8');
    return parseHostJson(raw)?.name === UKIT_PACKAGE_NAME;
  } catch {
    return false;
  }
}

// In the UKit source repo, docs/ holds canonical sources that deliberately diverge from the
// shipped copies under template_project/ (docs/PROMPT_CACHING.md is the full ruleset while
// template_project/docs/ ships a distilled version). The refresh-on-update strategy would silently
// clobber those canonical files, so downgrade docs overwrites to skip: seed a missing doc, but
// never overwrite one that already exists.
async function downgradeSelfInstallDocOverwrites(planEntries, { templatesRoot, projectRoot }) {
  if (!(await isSelfInstall({ templatesRoot, projectRoot }))) {
    return;
  }

  for (const entry of planEntries) {
    if (entry.type === 'link' || (entry.mergeStrategy !== 'overwrite_with_backup' && entry.mergeStrategy !== 'managed_template')) {
      continue;
    }
    if (isSelfInstallProtectedTarget(entry.targetPath, projectRoot)) {
      entry.mergeStrategy = 'skip';
    }
  }
}

async function readTemplateFile(filePath, { binary = false } = {}) {
  if (binary) {
    return fs.readFile(filePath);
  }
  return fs.readFile(filePath, 'utf8');
}

async function walkDirectory(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    if (entry.name === '.DS_Store') {
      continue;
    }

    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkDirectory(fullPath)));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }

  return files;
}

function shouldTreatTemplateAsBinary(filePath) {
  return BINARY_TEMPLATE_EXTENSIONS.has(path.extname(filePath).toLowerCase());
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
  const excludedSourceFiles = new Set();
  for (const item of manifest.items) {
    if (!selectedIds.has(item.id) && item.type !== 'link') {
      const sourcePath = safeResolve(templatesRoot, item.sourceTemplate);
      let stat;
      try {
        stat = await fs.stat(sourcePath);
      } catch (error) {
        if (error?.code === 'ENOENT') {
          // An excluded item only contributes an auto-discovery filter, so a
          // missing source for a pack the user does not have is harmless.
          continue;
        }
        throw error;
      }
      // A file item excludes only itself — its siblings are not part of the filtered pack.
      if (stat.isDirectory()) excludedSourceDirs.push(sourcePath + path.sep);
      else excludedSourceFiles.add(sourcePath);
    }
  }

  // Prepare items: resolve paths and collect template reads to parallelize
  const fileItems = [];

  for (const item of selectedItems) {
    if (item.type === 'link') {
      const targetPath = safeResolve(projectRoot, item.targetPath);
      explicitTargetPaths.add(targetPath);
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
      let stat;
      try {
        stat = await fs.stat(sourcePath);
      } catch (error) {
        if (error?.code === 'ENOENT' && isRootGitignoreItem(item)) {
          const targetPath = safeResolve(projectRoot, item.targetPath);
          explicitTargetPaths.add(targetPath);
          // npm renames a packed .gitignore to .npmignore when it installs the package, so every npm install
          // lands here: the shipped template is that file, not the short fallback.
          let renamedTemplate = null;
          try {
            renamedTemplate = await fs.readFile(path.join(path.dirname(sourcePath), '.npmignore'), 'utf8');
          } catch {
            renamedTemplate = null;
          }
          // A source checkout keeps its own npm publish rules there; they are not the template.
          if (renamedTemplate && !/^node_modules\/?$/m.test(renamedTemplate)) renamedTemplate = null;
          planEntries.push({
            id: item.id,
            type: item.type,
            sourcePath: null,
            targetPath,
            mergeStrategy: item.mergeStrategy,
            renderedContent: renamedTemplate || FALLBACK_ROOT_GITIGNORE_TEMPLATE,
            requires: item.requires ?? [],
            mode: 0o644,
          });
          continue;
        }
        throw new Error(
          `Cannot install manifest item "${item.id}": missing or unreadable template `
            + `"${item.sourceTemplate}".`,
          { cause: error },
        );
      }
      if (stat.isDirectory()) {
        const nestedFiles = await walkDirectory(sourcePath);
        const nestedStats = await Promise.all(nestedFiles.map((filePath) => fs.stat(filePath)));

        for (let index = 0; index < nestedFiles.length; index += 1) {
          const nestedSourcePath = nestedFiles[index];
          const relativeChildPath = path.relative(sourcePath, nestedSourcePath);
          const targetPath = safeResolve(projectRoot, path.join(item.targetPath, relativeChildPath));
          manifestSourcePaths.add(nestedSourcePath);
          explicitTargetPaths.add(targetPath);
          const childKey = relativeChildPath.split(path.sep).join('/');
          fileItems.push({
            item,
            mergeStrategy: item.managedChildStrategies?.[childKey],
            sourcePath: nestedSourcePath,
            targetPath,
            sourceMode: nestedStats[index].mode & 0o777,
            binary: shouldTreatTemplateAsBinary(nestedSourcePath),
          });
        }
      } else {
        const targetPath = safeResolve(projectRoot, item.targetPath);
        manifestSourcePaths.add(sourcePath);
        explicitTargetPaths.add(targetPath);
        fileItems.push({
          item,
          sourcePath,
          targetPath,
          sourceMode: stat.mode & 0o777,
          binary: shouldTreatTemplateAsBinary(sourcePath),
        });
      }
    }
  }

  // Read all template files in parallel
  const templateContents = await Promise.all(
    fileItems.map(({ sourcePath, binary }) => readTemplateFile(sourcePath, { binary })),
  );

  for (let i = 0; i < fileItems.length; i++) {
    const { item, sourcePath, targetPath } = fileItems[i];
    const renderedContent = fileItems[i].binary
      ? templateContents[i]
      : renderTemplateString(templateContents[i], variables);

    planEntries.push({
      id: item.id,
      type: item.type,
      sourcePath,
      targetPath,
      mergeStrategy: fileItems[i].mergeStrategy ?? item.mergeStrategy,
      ...(item.ownedSeed === true ? { ownedSeed: true } : {}),
      renderedContent,
      requires: item.requires ?? [],
      mode: fileItems[i].sourceMode,
    });
  }

  // Auto-discover files in template_project/ not covered by manifest
  if (manifest.autoDiscoverTemplates === true) {
    const allTemplateFiles = await walkDirectory(templatesRoot);

    // Filter eligible files first
    const autoFiles = [];
    for (const filePath of allTemplateFiles) {
      if (manifestSourcePaths.has(filePath)) continue;
      if (excludedSourceFiles.has(filePath)) continue;
      if (excludedSourceDirs.some((dir) => filePath.startsWith(dir))) continue;

      const relativePath = path.relative(templatesRoot, filePath);
      const targetPath = safeResolve(projectRoot, relativePath);
      if (explicitTargetPaths.has(targetPath)) continue;

      autoFiles.push({ filePath, relativePath, targetPath });
    }

    // Read all auto-discovered templates in parallel
    const autoContents = await Promise.all(
      autoFiles.map(({ filePath }) => readTemplateFile(filePath, {
        binary: shouldTreatTemplateAsBinary(filePath),
      })),
    );

    const autoStats = await Promise.all(autoFiles.map(({ filePath }) => fs.stat(filePath)));

    for (let i = 0; i < autoFiles.length; i++) {
      const { filePath, relativePath, targetPath } = autoFiles[i];
      const renderedContent = shouldTreatTemplateAsBinary(filePath)
        ? autoContents[i]
        : renderTemplateString(autoContents[i], variables);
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

  validateModuleClosureSync(planEntries);
  await downgradeSelfInstallDocOverwrites(planEntries, { templatesRoot, projectRoot });

  return {
    selectedItems,
    entries: planEntries,
  };
}
