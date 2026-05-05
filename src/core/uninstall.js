import fs from 'node:fs/promises';
import path from 'node:path';
import {
  readJsonIfExists,
  removeLinkOrDir,
  removeLinkOnly,
  resolveProjectRelativePath,
} from './fileOps.js';
import { removeGitignoreBlock } from './ensureGitignore.js';

async function isDirEmpty(dirPath) {
  try {
    const entries = await fs.readdir(dirPath);
    return entries.length === 0;
  } catch {
    return false;
  }
}

async function cleanupEmptyParents(targetPath, projectRoot) {
  let currentDir = path.dirname(targetPath);
  const stopDir = path.resolve(projectRoot);

  while (currentDir.startsWith(stopDir) && currentDir !== stopDir) {
    let stat;
    try {
      stat = await fs.lstat(currentDir);
    } catch {
      currentDir = path.dirname(currentDir);
      continue;
    }

    if (!stat.isDirectory()) {
      break;
    }

    if (!(await isDirEmpty(currentDir))) {
      break;
    }

    await fs.rmdir(currentDir);
    currentDir = path.dirname(currentDir);
  }
}

// Use lstat (not access) so broken symlinks are also detected as existing.
async function pathExistsLstat(targetPath) {
  try {
    await fs.lstat(targetPath);
    return true;
  } catch {
    return false;
  }
}

const ALLOWED_UNINSTALL_PREFIXES = [
  'CLAUDE.md',
  'AGENTS.md',
  'docs/',
  '.claude/',
  '.antigravity/',
  '.codex/',
  '.ukit/',
  'opencode.json',
];

function normalizeToProjectRelative(projectRoot, absolutePath) {
  const root = path.resolve(projectRoot);
  const relative = path.relative(root, absolutePath);
  if (!relative) {
    return null;
  }
  return relative.replace(/\\/g, '/');
}

function isAllowedProjectPath(relativePath) {
  if (!relativePath) {
    return false;
  }

  return ALLOWED_UNINSTALL_PREFIXES.some((prefix) => {
    if (prefix.endsWith('/')) {
      // Only allow descendants under managed roots, never the root directory
      // itself (e.g. ".claude"). Deleting the root could remove user content.
      return relativePath.startsWith(prefix);
    }
    return relativePath === prefix;
  });
}

function isSameOrDescendantProjectPath(candidatePath, parentPath) {
  if (!candidatePath || !parentPath) {
    return false;
  }

  return candidatePath === parentPath || candidatePath.startsWith(`${parentPath}/`);
}

// Hardcoded fallback for installs that predate file tracking (no 'files' field
// in install.json). New installs always have a 'files' list, so this fallback
// only applies when upgrading from a very old UKit version.
function buildFallbackPaths(projectRoot) {
  const stateDir = path.join(projectRoot, '.claude', 'ukit', '.ukit');
  return {
    regularPaths: [
      path.join(projectRoot, 'CLAUDE.md'),
      path.join(projectRoot, 'AGENTS.md'),
      path.join(projectRoot, '.claude', 'commands', 'ukit.md'),
      path.join(projectRoot, '.claude', 'ukit', 'mcp'),
      path.join(projectRoot, '.claude', 'ukit', 'scripts', 'setup-mcp.sh'),
      path.join(projectRoot, '.claude', 'ukit', '.env.example'),
      path.join(projectRoot, '.claude', 'ukit', 'permission-usage.json'),
      path.join(projectRoot, '.claude', 'ukit', 'permission-audit.log'),
      path.join(projectRoot, '.antigravity', 'rules', 'rules.md'),
      path.join(projectRoot, '.antigravity', 'README.md'),
      path.join(projectRoot, '.codex', 'README.md'),
      path.join(projectRoot, 'opencode.json'),
      path.join(projectRoot, '.ukit'),
      stateDir,
    ],
    linkPaths: [
      path.join(projectRoot, '.antigravity', 'skills'),
      path.join(projectRoot, '.antigravity', 'ukit'),
      path.join(projectRoot, '.codex', 'skills'),
      path.join(projectRoot, '.codex', 'ukit'),
    ],
  };
}

export async function uninstallUkit({ projectRoot, dryRun = false }) {
  const installMetaPath = path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json');

  // Read and validate install.json — checking existence alone is not sufficient.
  // An attacker (or confused user) could forge the file to trigger uninstall of
  // the hardcoded managed paths. Requiring 'tool: ukit' ensures the file was
  // written by the UKit installer, not created manually.
  const installData = await readJsonIfExists(installMetaPath);
  if (!installData || installData.tool !== 'ukit') {
    return { removed: 0, attempted: 0, wasInstalled: false };
  }

  // Build the deletion list. When install.json contains a 'files' manifest (written
  // by new UKit versions), use it for precise ownership — only delete files UKit
  // actually created. Fall back to the hardcoded list for old installs.
  let regularPaths;
  let linkPaths;

  const stateDir = path.join(projectRoot, '.claude', 'ukit', '.ukit');

  if (Array.isArray(installData.files)) {
    // New format: tracked files give us ownership metadata even when the list is
    // empty. Skip invalid entries to avoid path traversal.
    regularPaths = [stateDir]; // always delete state dir — it's always UKit-owned
    linkPaths = [];

    const skipped = [];
    const trackedEntries = [];

    for (const entry of installData.files) {
      const relPath = typeof entry === 'string' ? entry : entry?.p;
      const type = typeof entry === 'string' ? 'file' : typeof entry?.t === 'string' ? entry.t : 'file';
      const absolutePath = resolveProjectRelativePath(projectRoot, relPath);
      if (!absolutePath) {
        continue;
      }

      const normalizedRelative = normalizeToProjectRelative(projectRoot, absolutePath);
      if (!isAllowedProjectPath(normalizedRelative)) {
        skipped.push(relPath ?? normalizedRelative ?? absolutePath);
        continue;
      }

      trackedEntries.push({ absolutePath, normalizedRelative, type });
    }

    const trackedLinkRelativePaths = [
      ...new Set(trackedEntries.filter((entry) => entry.type === 'link').map((entry) => entry.normalizedRelative)),
    ];

    for (const entry of trackedEntries) {
      if (entry.type === 'link') {
        linkPaths.push(entry.absolutePath);
        continue;
      }

      const isUnderTrackedLinkPath = trackedLinkRelativePaths.some((linkRelativePath) =>
        isSameOrDescendantProjectPath(entry.normalizedRelative, linkRelativePath),
      );

      if (isUnderTrackedLinkPath) {
        skipped.push(entry.normalizedRelative);
        continue;
      }

      regularPaths.push(entry.absolutePath);
    }

    if (skipped.length > 0 && dryRun) {
      console.warn('[UKit] Skipping invalid uninstall paths from install metadata:', skipped);
    }
  } else {
    // Old format (no files list): fall back to hardcoded managed paths.
    // NOTE: docs/PROJECT.md, MEMORY.md, STATUS.md, TASKS.md, WORKLOG.md are intentionally excluded.
    // These are user-created content (mergeStrategy: skip) — deleting them
    // would cause data loss. Users must remove them manually if desired.
    const fallback = buildFallbackPaths(projectRoot);
    regularPaths = fallback.regularPaths;
    linkPaths = fallback.linkPaths;
  }

  const allEntries = [
    ...regularPaths.map((abs) => ({ abs, useLink: false })),
    ...linkPaths.map((abs) => ({ abs, useLink: true })),
  ];

  if (dryRun) {
    // Use lstat (not access) so broken symlinks are included in the report.
    const wouldRemove = [];
    for (const { abs } of allEntries) {
      if (await pathExistsLstat(abs)) wouldRemove.push(abs);
    }
    return { removed: 0, attempted: allEntries.length, wasInstalled: true, wouldRemove };
  }

  // Remove all paths in parallel
  const results = await Promise.all(
    allEntries.map(({ abs, useLink }) => {
      const remove = useLink ? removeLinkOnly : removeLinkOrDir;
      return remove(abs).then((didRemove) => ({ abs, didRemove }));
    }),
  );

  // Clean up .gitignore block added during install
  await removeGitignoreBlock(projectRoot);

  // Cleanup empty parent directories sequentially (order matters)
  let removed = 0;
  for (const { abs, didRemove } of results) {
    if (didRemove) {
      removed += 1;
      await cleanupEmptyParents(abs, projectRoot);
    }
  }

  return { removed, attempted: allEntries.length, wasInstalled: true };
}
