import fs from 'node:fs/promises';
import path from 'node:path';
import { readJsonIfExists, removeLinkOrDir, removeLinkOnly } from './fileOps.js';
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
    if (!(await pathExistsLstat(currentDir))) {
      currentDir = path.dirname(currentDir);
      continue;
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

// Hardcoded fallback for installs that predate file tracking (no 'files' field
// in install.json). New installs always have a 'files' list, so this fallback
// only applies when upgrading from a very old UKit version.
function buildFallbackPaths(projectRoot) {
  return {
    regularPaths: [
      path.join(projectRoot, 'CLAUDE.md'),
      path.join(projectRoot, 'AGENTS.md'),
      // NOTE: AGENT.md is intentionally excluded. The current manifest only
      // installs AGENTS.md — deleting AGENT.md could remove a user-owned file
      // that was never created by UKit.
      path.join(projectRoot, 'docs', 'INSTALL.md'),
      path.join(projectRoot, 'docs', 'UKIT_USAGE_GUIDE.md'),
      path.join(projectRoot, 'docs', 'MCP_IMPLEMENTATION_SUMMARY.md'),
      path.join(projectRoot, '.claude', 'settings.json'),
      path.join(projectRoot, '.claude', 'settings.local.json'),
      // Current folder format
      path.join(projectRoot, '.claude', 'skills', 'delivery'),
      path.join(projectRoot, '.claude', 'skills', 'frontend'),
      path.join(projectRoot, '.claude', 'skills', 'frontend-vue'),
      path.join(projectRoot, '.claude', 'skills', 'backend-api'),
      path.join(projectRoot, '.claude', 'skills', 'postgres'),
      path.join(projectRoot, '.claude', 'skills', 'debugging-toolkit'),
      path.join(projectRoot, '.claude', 'skills', 'testing-quality'),
      path.join(projectRoot, '.claude', 'skills', 'pdf-processing'),
      path.join(projectRoot, '.claude', 'skills', 'canvas-design'),
      path.join(projectRoot, '.claude', 'skills', 'discover-security'),
      path.join(projectRoot, '.claude', 'skills', 'docs-manager'),
      path.join(projectRoot, '.claude', 'skills', 'docx'),
      path.join(projectRoot, '.claude', 'skills', 'executing-plans'),
      path.join(projectRoot, '.claude', 'skills', 'file-organizer'),
      path.join(projectRoot, '.claude', 'skills', 'frontend-design'),
      path.join(projectRoot, '.claude', 'skills', 'mcp-delegation'),
      path.join(projectRoot, '.claude', 'skills', 'pdf'),
      path.join(projectRoot, '.claude', 'skills', 'pdf-processing-pro'),
      path.join(projectRoot, '.claude', 'skills', 'pptx'),
      path.join(projectRoot, '.claude', 'skills', 'research'),
      path.join(projectRoot, '.claude', 'skills', 'root-cause-tracing'),
      path.join(projectRoot, '.claude', 'skills', 'sharing-skills'),
      path.join(projectRoot, '.claude', 'skills', 'sql-optimization-patterns'),
      path.join(projectRoot, '.claude', 'skills', 'subagent-driven-development'),
      path.join(projectRoot, '.claude', 'skills', 'systematic-debugging'),
      path.join(projectRoot, '.claude', 'skills', 'test-driven-development'),
      path.join(projectRoot, '.claude', 'skills', 'testing-anti-patterns'),
      path.join(projectRoot, '.claude', 'skills', 'verification-before-completion'),
      path.join(projectRoot, '.claude', 'skills', 'webapp-testing'),
      // Legacy flat-file format (pre-folder migration)
      path.join(projectRoot, '.claude', 'skills', 'delivery.md'),
      path.join(projectRoot, '.claude', 'skills', 'frontend.md'),
      path.join(projectRoot, '.claude', 'skills', 'backend-api.md'),
      path.join(projectRoot, '.claude', 'skills', 'postgres.md'),
      path.join(projectRoot, '.claude', 'agents', 'orchestrator.md'),
      path.join(projectRoot, '.claude', 'agents', 'feature-implementer.md'),
      path.join(projectRoot, '.claude', 'agents', 'quality-reviewer.md'),
      path.join(projectRoot, '.claude', 'agents', 'bug-debugger.md'),
      path.join(projectRoot, '.claude', 'agents', 'library-researcher.md'),
      path.join(projectRoot, '.claude', 'agents', 'postgres-specialist.md'),
      path.join(projectRoot, '.claude', 'agents', 'documenter.md'),
      path.join(projectRoot, '.claude', 'config', 'providers.md'),
      path.join(projectRoot, '.claude', 'hooks', 'protect-files.sh'),
      path.join(projectRoot, '.claude', 'hooks', 'block-dangerous.sh'),
      path.join(projectRoot, '.claude', 'hooks', 'session-start.md'),
      path.join(projectRoot, '.claude', 'hooks', 'reinject-context.sh'),
      // UKit state directory (install metadata + backups)
      path.join(projectRoot, '.claude', 'ukit', '.ukit'),
      // MCP delegation (cleanup for any previously-installed MCP)
      path.join(projectRoot, '.claude', 'ukit', 'mcp'),
      path.join(projectRoot, '.claude', 'ukit', 'scripts', 'setup-mcp.sh'),
      path.join(projectRoot, '.claude', 'ukit', '.env.example'),
      // Multi-tool adapters (Antigravity) — config files only
      path.join(projectRoot, '.antigravity', 'rules', 'rules.md'),
      path.join(projectRoot, '.antigravity', 'README.md'),
      // Multi-tool adapters (Codex) — config files only
      path.join(projectRoot, '.codex', 'README.md'),
    ],
    linkPaths: [
      // Adapter symlink paths — use removeLinkOnly so real directories owned by the
      // user are never recursively deleted. UKit creates these as symlinks; if they
      // are real directories, they are not ours to remove.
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

  if (Array.isArray(installData.files) && installData.files.length > 0) {
    // New format: tracked files give us exact ownership information.
    regularPaths = [stateDir]; // always delete state dir — it's always UKit-owned
    linkPaths = [];

    for (const entry of installData.files) {
      const relPath = typeof entry === 'string' ? entry : entry.p;
      const type = typeof entry === 'string' ? 'file' : entry.t;
      const abs = path.join(projectRoot, relPath);
      if (type === 'link') {
        // Use removeLinkOnly to protect real directories that may contain user content.
        linkPaths.push(abs);
      } else {
        regularPaths.push(abs);
      }
    }
  } else {
    // Old format (no files list): fall back to hardcoded managed paths.
    // NOTE: docs/PROJECT.md, MEMORY.md, WORKLOG.md are intentionally excluded.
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
