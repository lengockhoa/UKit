import fs from 'node:fs/promises';
import path from 'node:path';

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function removeIfExists(targetPath) {
  if (await pathExists(targetPath)) {
    await fs.rm(targetPath, { recursive: true, force: true });
    return true;
  }

  return false;
}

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

export async function uninstallUkit({ projectRoot }) {
  const managedPaths = [
    path.join(projectRoot, 'docs', 'PROJECT.md'),
    path.join(projectRoot, 'docs', 'MEMORY.md'),
    path.join(projectRoot, 'docs', 'WORKLOG.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit:fix.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit:build.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit:review.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit:test.md'),
    path.join(projectRoot, '.claude', 'settings.json'),
    path.join(projectRoot, '.claude', 'settings.local.json'),
    // Current folder format
    path.join(projectRoot, '.claude', 'skills', 'delivery', 'SKILL.md'),
    path.join(projectRoot, '.claude', 'skills', 'frontend', 'SKILL.md'),
    path.join(projectRoot, '.claude', 'skills', 'frontend-vue', 'SKILL.md'),
    path.join(projectRoot, '.claude', 'skills', 'backend-api', 'SKILL.md'),
    path.join(projectRoot, '.claude', 'skills', 'postgres', 'SKILL.md'),
    // Legacy flat-file format (pre-folder migration)
    path.join(projectRoot, '.claude', 'skills', 'delivery.md'),
    path.join(projectRoot, '.claude', 'skills', 'frontend.md'),
    path.join(projectRoot, '.claude', 'skills', 'backend-api.md'),
    path.join(projectRoot, '.claude', 'skills', 'postgres.md'),
    path.join(projectRoot, '.claude', 'skills', 'postgres', 'reference', 'fn_get_examples.sql'),
    path.join(projectRoot, '.claude', 'skills', 'postgres', 'reference', 'fn_rpt_examples.sql'),
    path.join(projectRoot, '.claude', 'skills', 'postgres', 'reference', 'utility_functions.sql'),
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
    path.join(projectRoot, '.claude', 'ukit'),
  ];

  let removed = 0;
  for (const managedPath of managedPaths) {
    const didRemove = await removeIfExists(managedPath);
    if (didRemove) {
      removed += 1;
      await cleanupEmptyParents(managedPath, projectRoot);
    }
  }

  return {
    removed,
    attempted: managedPaths.length,
  };
}
