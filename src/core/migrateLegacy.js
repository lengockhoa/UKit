import fs from 'node:fs/promises';
import path from 'node:path';
import { removeLinkOrDir } from './fileOps.js';

/**
 * Remove old flat-file skill paths that were replaced by folder/SKILL.md format.
 * This runs after install to clean up files from previous UKit versions.
 */
export async function cleanupLegacyPaths(projectRoot) {
  const legacySkillFiles = [
    // ukit/ moved to .claude/ukit/ — remove known sub-paths only, not the root.
    // The root is only removed below if empty, to avoid deleting user-owned directories.
    path.join(projectRoot, 'ukit', 'mcp'),
    // Only delete the specific file UKit created — NOT the directory.
    // Users may have added their own scripts to ukit/scripts/; deleting the
    // whole directory would silently destroy their content (P0 data loss).
    path.join(projectRoot, 'ukit', 'scripts', 'setup-mcp.sh'),
    path.join(projectRoot, 'ukit', '.env.example'),
    path.join(projectRoot, 'ukit', '.ukit'),
    path.join(projectRoot, '.claude', 'skills', 'delivery.md'),
    path.join(projectRoot, '.claude', 'skills', 'frontend.md'),
    path.join(projectRoot, '.claude', 'skills', 'backend-api.md'),
    path.join(projectRoot, '.claude', 'skills', 'postgres.md'),
    // NOTE: AGENT.md is intentionally excluded from legacy cleanup.
    // We cannot distinguish between UKit-generated and user-created AGENT.md.
    // Deleting it unconditionally would be a P0 data loss for users who have
    // their own AGENT.md. Users must remove any leftover AGENT.md manually.
    // Colon-named commands replaced by subdirectory format (Windows compat)
    path.join(projectRoot, '.claude', 'commands', 'ukit:fix.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit:build.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit:review.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit:test.md'),
    path.join(projectRoot, '.claude', 'commands', 'ukit:brainstorm.md'),
  ];

  let cleaned = 0;
  for (const legacyPath of legacySkillFiles) {
    if (await removeLinkOrDir(legacyPath)) {
      cleaned += 1;
    }
  }

  // Only remove ukit/ root if it is now empty — never force-delete user content.
  const ukitLegacyRoot = path.join(projectRoot, 'ukit');
  try {
    const entries = await fs.readdir(ukitLegacyRoot);
    if (entries.length === 0) {
      await fs.rmdir(ukitLegacyRoot);
      cleaned += 1;
    }
  } catch {
    // Directory does not exist or is not accessible — nothing to do.
  }

  return { cleaned };
}
