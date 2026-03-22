import path from 'node:path';
import { uninstallUkit } from '../../core/uninstall.js';

export async function runUninstall({ projectRoot, argv = [] }) {
  const dryRun = argv.includes('--dry-run');
  const result = await uninstallUkit({ projectRoot, dryRun });

  if (!result.wasInstalled) {
    console.log('[UKit] UKit does not appear to be installed in this project. Nothing to remove.');
    return;
  }

  if (dryRun) {
    console.log('[UKit] Dry-run: the following paths would be removed:');
    for (const p of result.wouldRemove) {
      console.log(`  - ${path.relative(projectRoot, p)}`);
    }
    console.log(`[UKit] Would remove ${result.wouldRemove.length} path(s). Run without --dry-run to actually uninstall.`);
    return;
  }

  console.log(`[UKit] Uninstall complete. Removed ${result.removed}/${result.attempted} managed paths.`);
  console.log('[UKit] Note: docs/PROJECT.md, docs/MEMORY.md, docs/WORKLOG.md contain user content and were preserved. Delete manually if needed.');
}
