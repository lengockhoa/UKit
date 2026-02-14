import { buildPathConfig } from '../../core/paths.js';
import { runInstallPipeline } from '../../core/runInstallPipeline.js';

export async function runDiff({ packageRoot, projectRoot, packageVersion }) {
  const pathConfig = buildPathConfig({ packageRoot, projectRoot });

  const result = await runInstallPipeline({
    packageVersion,
    pathConfig,
    dryRun: true,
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
  console.log(
    `[UKit] Providers: claude=${result.providerContext.providers.claude.supported}, openai=${result.providerContext.providers.openai.supported}, gemini=${result.providerContext.providers.gemini.supported}, all=${result.providerContext.allSupported}`,
  );
}
