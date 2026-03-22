import { uninstallUkit } from '../../core/uninstall.js';

export async function runUninstall({ projectRoot }) {
  const result = await uninstallUkit({ projectRoot });
  console.log(`[UKit] Uninstall complete. Removed ${result.removed}/${result.attempted} managed paths.`);
  console.log('[UKit] Note: docs/PROJECT.md, docs/MEMORY.md, docs/WORKLOG.md contain user content and were preserved. Delete manually if needed.');
}
