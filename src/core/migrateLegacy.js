import path from 'node:path';
import { removeLinkOrDir } from './fileOps.js';

/**
 * Remove old flat-file skill paths that were replaced by folder/SKILL.md format.
 * This runs after install to clean up files from previous UKit versions.
 */
export async function cleanupLegacyPaths(projectRoot) {
  const legacySkillFiles = [
    // ukit/ moved to .claude/ukit/
    path.join(projectRoot, 'ukit', 'mcp'),
    path.join(projectRoot, 'ukit', 'scripts'),
    path.join(projectRoot, 'ukit', '.env.example'),
    path.join(projectRoot, 'ukit', '.ukit'),
    path.join(projectRoot, 'ukit'),
    path.join(projectRoot, '.claude', 'skills', 'delivery.md'),
    path.join(projectRoot, '.claude', 'skills', 'frontend.md'),
    path.join(projectRoot, '.claude', 'skills', 'backend-api.md'),
    path.join(projectRoot, '.claude', 'skills', 'postgres.md'),
    // AGENT.md renamed to AGENTS.md for cross-tool compatibility
    path.join(projectRoot, 'AGENT.md'),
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

  return { cleaned };
}
