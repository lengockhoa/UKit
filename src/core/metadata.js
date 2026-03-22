import path from 'node:path';
import { ensureDir, writeJson } from './fileOps.js';

export async function writeInstallMetadata({
  installMetaPath,
  packageVersion,
  manifest,
  stackContext,
  providerContext,
  summary,
}) {
  const metadata = {
    tool: 'ukit',
    version: packageVersion,
    installedAt: new Date().toISOString(),
    manifest: {
      name: manifest.name,
      version: manifest.version,
    },
    stack: stackContext,
    providers: providerContext,
    summary,
  };

  await ensureDir(path.dirname(installMetaPath));
  await writeJson(installMetaPath, metadata);
}
