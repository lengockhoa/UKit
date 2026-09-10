import fs from 'node:fs/promises';
import path from 'node:path';
import {
  cleanupEmptyParents,
  readJsonIfExists,
  removeLinkOrDir,
  removeLinkOnly,
  resolveProjectRelativePath,
} from './fileOps.js';
import { removeGitignoreBlock } from './ensureGitignore.js';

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
  // legacy: Antigravity adapter removed in v2.2.0; still cleaned up on repos that installed it
  '.antigravity/',
  '.codex/',
  '.omp/',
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

// A tracked path is only safe to delete when every directory between the project root
// and the entry itself is a real directory. The prefix allowlist above is purely
// lexical: if `.claude` (or any parent) is a symlink to somewhere outside the project,
// `fs.rm(recursive)` resolves THROUGH it and would delete whatever it points at —
// e.g. a shared dotfiles directory linked in as .claude. The entry itself may be a
// symlink (tracked links are unlinked, never followed); only its parents matter.
async function hasSymlinkedParent(projectRoot, absolutePath) {
  const root = path.resolve(projectRoot);
  const relative = path.relative(root, path.resolve(absolutePath));
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    // Outside the project root entirely — nothing here is safe to delete.
    return true;
  }
  const segments = relative.split(path.sep);
  segments.pop(); // the entry itself is allowed to be a symlink (removeLinkOnly unlinks it)
  let current = root;
  for (const segment of segments) {
    current = path.join(current, segment);
    let stat;
    try {
      stat = await fs.lstat(current);
    } catch {
      return false; // missing parent — nothing to resolve through
    }
    if (stat.isSymbolicLink()) {
      return true;
    }
  }
  return false;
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
      // legacy: Antigravity adapter removed in v2.2.0; still cleaned up on repos that installed it
      path.join(projectRoot, '.antigravity', 'rules', 'rules.md'),
      path.join(projectRoot, '.antigravity', 'README.md'),
      path.join(projectRoot, '.codex', 'README.md'),
      path.join(projectRoot, 'opencode.json'),
      // omp adapter — 11 managed files, no symlinks (the adapter creates none)
      path.join(projectRoot, '.omp', 'AGENTS.md'),
      path.join(projectRoot, '.omp', 'RULES.md'),
      path.join(projectRoot, '.omp', 'config.yml'),
      path.join(projectRoot, '.omp', 'README.md'),
      path.join(projectRoot, '.omp', 'hooks', 'pre', 'ukit-bridge.js'),
      path.join(projectRoot, '.omp', 'agents', 'bug-debugger.md'),
      path.join(projectRoot, '.omp', 'agents', 'code-reviewer.md'),
      path.join(projectRoot, '.omp', 'agents', 'feature-implementer.md'),
      path.join(projectRoot, '.omp', 'agents', 'handoff-planner.md'),
      path.join(projectRoot, '.omp', 'agents', 'ukit-small-task-maintainer.md'),
      path.join(projectRoot, '.omp', 'agents', 'ukit-vision-analyst.md'),
      path.join(projectRoot, '.ukit'),
      stateDir,
    ],
    linkPaths: [
      // legacy: Antigravity adapter removed in v2.2.0; still cleaned up on repos that installed it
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
  let installData;
  try {
    installData = await readJsonIfExists(installMetaPath);
  } catch {
    return { removed: 0, attempted: 0, wasInstalled: false };
  }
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

    // Two arrays for two unrelated meanings: invalidPaths are suspicious (forged
    // or corrupt metadata pointing outside managed prefixes) and always worth a
    // warning; linkChildPaths are routine (a tracked file under a tracked link
    // that gets removed along with its parent) and must never warn.
    const invalidPaths = [];
    const linkChildPaths = [];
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
        invalidPaths.push(relPath ?? normalizedRelative ?? absolutePath);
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
        linkChildPaths.push(entry.normalizedRelative);
        continue;
      }

      regularPaths.push(entry.absolutePath);
    }

    if (invalidPaths.length > 0) {
      console.warn('[UKit] Skipping invalid uninstall paths from install metadata:', invalidPaths);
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

  // Never delete through a symlinked parent — see hasSymlinkedParent. Skipped entries
  // are reported (dryRun and real run alike) so the user sees exactly what was refused.
  const skippedSymlinkParents = [];
  const safeEntries = [];
  for (const entry of allEntries) {
    if (await hasSymlinkedParent(projectRoot, entry.abs)) {
      skippedSymlinkParents.push(entry.abs);
    } else {
      safeEntries.push(entry);
    }
  }
  if (skippedSymlinkParents.length > 0) {
    console.warn(
      '[UKit] Refusing to remove paths whose parent directories are symlinks (deleting them would escape the project root):',
      skippedSymlinkParents,
    );
  }

  if (dryRun) {
    // Use lstat (not access) so broken symlinks are included in the report.
    const wouldRemove = [];
    for (const { abs } of safeEntries) {
      if (await pathExistsLstat(abs)) wouldRemove.push(abs);
    }
    return { removed: 0, attempted: allEntries.length, wasInstalled: true, wouldRemove, skippedSymlinkParents };
  }

  // Remove all paths in parallel
  const results = await Promise.all(
    safeEntries.map(({ abs, useLink }) => {
      const remove = useLink ? removeLinkOnly : removeLinkOrDir;
      return remove(abs).then((didRemove) => ({ abs, didRemove }));
    }),
  );

  // Clean up .gitignore block added during install
  await removeGitignoreBlock(projectRoot);

  let removed = 0;
  const removedPaths = [];
  for (const { abs, didRemove } of results) {
    if (didRemove) {
      removed += 1;
      removedPaths.push(abs);
    }
  }

  const deepestRemovedPaths = [...new Set(removedPaths)]
    .sort((left, right) => right.length - left.length);
  for (const removedPath of deepestRemovedPaths) {
    await cleanupEmptyParents(removedPath, projectRoot);
  }

  return { removed, attempted: allEntries.length, wasInstalled: true, skippedSymlinkParents };
}
