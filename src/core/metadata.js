import path from 'node:path';
import { ensureDir, writeJson, toSafeISOFilename } from './fileOps.js';

export async function writeInstallMetadata({
  installMetaPath,
  historyRoot,
  packageVersion,
  manifest,
  stackContext,
  providerContext,
  summary,
  backup,
}) {
  const installedAt = new Date().toISOString();

  const metadata = {
    tool: 'ukit',
    version: packageVersion,
    installedAt,
    manifest: {
      name: manifest.name,
      version: manifest.version,
    },
    stack: stackContext,
    providers: providerContext,
    summary,
    backup: {
      id: backup.backupId,
      fileCount: backup.files.length,
    },
  };

  await ensureDir(path.dirname(installMetaPath));
  await ensureDir(historyRoot);

  await writeJson(installMetaPath, metadata);
  await writeJson(path.join(historyRoot, `${toSafeISOFilename(new Date(installedAt))}.json`), metadata);
}
