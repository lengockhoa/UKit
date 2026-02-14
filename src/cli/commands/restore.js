import { buildPathConfig } from '../../core/paths.js';
import { restoreLatestBackup } from '../../core/restore.js';

export async function runRestore({ packageRoot, projectRoot, backupId }) {
  const pathConfig = buildPathConfig({ packageRoot, projectRoot });
  const result = await restoreLatestBackup({
    backupsRoot: pathConfig.backupsRoot,
    projectRoot,
    requestedBackupId: backupId,
  });

  if (result.missingBackupId) {
    console.log(`[UKit] Backup not found: ${result.missingBackupId}`);
    if (result.availableBackupIds.length > 0) {
      console.log(`[UKit] Available backups: ${result.availableBackupIds.join(', ')}`);
    }
    return;
  }

  if (!result.backupId) {
    console.log('[UKit] No backups available to restore.');
    return;
  }

  console.log(`[UKit] Restored backup: ${result.backupId}`);
  console.log(`[UKit] Files restored: ${result.restored}`);
}
