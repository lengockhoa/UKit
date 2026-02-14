import { uninstallUkit } from '../../core/uninstall.js';

export async function runUninstall({ projectRoot }) {
  const result = await uninstallUkit({ projectRoot });
  console.log(`[UKit] Uninstall complete. Removed ${result.removed}/${result.attempted} managed paths.`);
}
