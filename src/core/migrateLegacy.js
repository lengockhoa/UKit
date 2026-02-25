import path from 'node:path';
import { removeLinkOrDir } from './fileOps.js';

/**
 * Remove old flat-file skill paths that were replaced by folder/SKILL.md format.
 * This runs after install to clean up files from previous UKit versions.
 */
export async function cleanupLegacyPaths(projectRoot) {
  const legacySkillFiles = [
    path.join(projectRoot, '.claude', 'skills', 'delivery.md'),
    path.join(projectRoot, '.claude', 'skills', 'frontend.md'),
    path.join(projectRoot, '.claude', 'skills', 'backend-api.md'),
    path.join(projectRoot, '.claude', 'skills', 'postgres.md'),
    // AGENT.md renamed to AGENTS.md for cross-tool compatibility
    path.join(projectRoot, 'AGENT.md'),
  ];

  let cleaned = 0;
  for (const legacyPath of legacySkillFiles) {
    if (await removeLinkOrDir(legacyPath)) {
      cleaned += 1;
    }
  }

  return { cleaned };
}
