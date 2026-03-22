import fs from 'node:fs/promises';
import path from 'node:path';
import { pathExists, removeLinkOrDir, removeLinkOnly } from './fileOps.js';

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
    if (!(await pathExists(currentDir))) {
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

export async function uninstallUkit({ projectRoot, dryRun = false }) {
  // Guard: only proceed if UKit has actually been installed here.
  // Without this check, running `ukit uninstall` in any project with a CLAUDE.md
  // (or any other file that happens to share a name with a managed path) would
  // silently delete user-owned files that UKit never created.
  const installMetaPath = path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json');
  if (!(await pathExists(installMetaPath))) {
    return { removed: 0, attempted: 0, wasInstalled: false };
  }

  // NOTE: docs/PROJECT.md, MEMORY.md, WORKLOG.md are intentionally excluded.
  // These files are user-created content (mergeStrategy: skip) — deleting them
  // would cause data loss. Users must remove them manually if desired.
  const managedPaths = [
    path.join(projectRoot, 'CLAUDE.md'),
    path.join(projectRoot, 'AGENTS.md'),
    // NOTE: AGENT.md is intentionally excluded. The current manifest only
    // installs AGENTS.md — deleting AGENT.md could remove a user-owned file
    // that was never created by UKit.
    path.join(projectRoot, 'docs', 'INSTALL.md'),
    path.join(projectRoot, 'docs', 'UKIT_USAGE_GUIDE.md'),
    path.join(projectRoot, 'docs', 'MCP_IMPLEMENTATION_SUMMARY.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit.md'),
    // Subdirectory-based namespaced commands (cross-platform)
    path.join(projectRoot, '.claude', 'commands', 'ukit', 'fix.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit', 'build.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit', 'review.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit', 'test.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit', 'brainstorm.md'),
    // Legacy colon-named commands (pre-subdirectory migration)
    path.join(projectRoot, '.claude', 'commands', 'ukit:fix.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit:build.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit:review.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit:test.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit:brainstorm.md'),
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
  ];

  // Adapter symlink paths — use removeLinkOnly so real directories owned by the
  // user are never recursively deleted. UKit creates these as symlinks; if they
  // are real directories, they are not ours to remove.
  const adapterLinkPaths = [
    path.join(projectRoot, '.antigravity', 'skills'),
    path.join(projectRoot, '.antigravity', 'commands'),
    path.join(projectRoot, '.antigravity', 'ukit'),
    path.join(projectRoot, '.codex', 'skills'),
    path.join(projectRoot, '.codex', 'commands'),
    path.join(projectRoot, '.codex', 'ukit'),
  ];

  const allPaths = [...managedPaths, ...adapterLinkPaths];

  if (dryRun) {
    // Compute which paths exist without removing them
    const wouldRemove = [];
    for (const p of allPaths) {
      if (await pathExists(p)) wouldRemove.push(p);
    }
    return { removed: 0, attempted: allPaths.length, wasInstalled: true, wouldRemove };
  }

  // Remove all managed paths in parallel
  const results = await Promise.all([
    ...managedPaths.map((managedPath) =>
      removeLinkOrDir(managedPath).then((didRemove) => ({ managedPath, didRemove })),
    ),
    ...adapterLinkPaths.map((managedPath) =>
      removeLinkOnly(managedPath).then((didRemove) => ({ managedPath, didRemove })),
    ),
  ]);

  // Cleanup empty parent directories sequentially (order matters)
  let removed = 0;
  for (const { managedPath, didRemove } of results) {
    if (didRemove) {
      removed += 1;
      await cleanupEmptyParents(managedPath, projectRoot);
    }
  }

  return { removed, attempted: allPaths.length, wasInstalled: true };
}
