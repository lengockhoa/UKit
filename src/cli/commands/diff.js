import { buildPathConfig } from '../../core/paths.js';
import { runInstallPipeline } from '../../core/runInstallPipeline.js';

export async function runDiff({ packageRoot, projectRoot, packageVersion }) {
  const pathConfig = buildPathConfig({ packageRoot, projectRoot });

  const result = await runInstallPipeline({
    packageVersion,
    pathConfig,
    dryRun: true,
    selectedAdapterItemIds: null,
  });

  console.log('[UKit] Diff preview:');
  console.log(`[UKit] Manifest: ${result.manifest.name}`);
  console.log(`[UKit] Detected packs: ${result.stackContext.detectedPacks.join(', ')}`);

  for (const row of result.rows) {
    console.log(`- [${row.action}] ${row.id} -> ${row.targetPath}`);
  }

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
}
