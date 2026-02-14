import { buildPathConfig } from '../../core/paths.js';
import { runInstallPipeline } from '../../core/runInstallPipeline.js';

export async function runInstall({ packageRoot, projectRoot, packageVersion }) {
  const pathConfig = buildPathConfig({ packageRoot, projectRoot });

  const result = await runInstallPipeline({
    packageVersion,
    pathConfig,
    dryRun: false,
  });

  console.log('[UKit] Install completed.');
  console.log(`[UKit] Project: ${result.projectContext.project.name}`);
  console.log(`[UKit] Manifest: ${result.manifest.name} (v${result.manifest.version})`);
  console.log(`[UKit] Detected packs: ${result.stackContext.detectedPacks.join(', ')}`);
  console.log(
    `[UKit] Summary: create=${result.summary.create}, update=${result.summary.update}, unchanged=${result.summary.unchanged}, skip=${result.summary.skip}`,
  );
  const providerNames = Object.keys(result.providerContext.providers);
  const providerStatus = providerNames
    .map((name) => `${name}=${result.providerContext.providers[name].supported}`)
    .join(', ');
  console.log(
    `[UKit] Providers: ${providerStatus}, all=${result.providerContext.allSupported}`,
  );

  console.log('[UKit] Docs baseline required: docs/PROJECT.md, docs/MEMORY.md, docs/WORKLOG.md');

  if (result.backup.backupId) {
    console.log(`[UKit] Backup created: ${result.backup.backupId}`);
  } else {
    console.log('[UKit] Backup not needed (no updated files).');
  }
}
