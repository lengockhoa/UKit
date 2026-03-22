import path from 'node:path';
import { ensureDir, writeJson, readJsonIfExists } from './fileOps.js';

export async function writeInstallMetadata({
  installMetaPath,
  packageVersion,
  manifest,
  stackContext,
  providerContext,
  summary,
  writes = [],
  projectRoot,
}) {
  // Accumulate file tracking across re-installs so files written in earlier runs
  // remain tracked (they are 'skip'/'unchanged' on re-install and don't appear in
  // the current writes, but we still need to remove them on uninstall).
  const previousData = await readJsonIfExists(installMetaPath);
  const previousFiles = Array.isArray(previousData?.files) ? previousData.files : [];

  // Convert writes to tracked entries stored as relative paths for portability.
  const newEntries = projectRoot
    ? writes.map((w) => ({
        p: path.relative(projectRoot, w.targetPath),
        t: w.type, // 'link', 'command', 'agent', 'hook', 'config', 'skill', etc.
      }))
    : [];

  // Merge: keep entries from previous runs for paths not re-written this run,
  // then append new entries (updating type info for any that were re-written).
  const newPaths = new Set(newEntries.map((e) => e.p));
  const retained = previousFiles.filter((e) => {
    const p = typeof e === 'string' ? e : e.p;
    return !newPaths.has(p);
  });
  const allFiles = [...retained, ...newEntries];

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
    files: allFiles,
  };

  await ensureDir(path.dirname(installMetaPath));
  await writeJson(installMetaPath, metadata);
}
