import fs from 'node:fs/promises';
import path from 'node:path';
import { buildPathConfig } from '../../core/paths.js';
import { loadManifest } from '../../manifest/loadManifest.js';
import { detectStack } from '../../stack/detectStack.js';
import { detectProviders } from '../../context/detectProviders.js';

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function runDoctor({ packageRoot, projectRoot }) {
  const pathConfig = buildPathConfig({ packageRoot, projectRoot });
  const manifest = await loadManifest(pathConfig.manifestPath);
  const stack = await detectStack(projectRoot);
  const providers = await detectProviders(projectRoot);

  const checks = {
    manifestLoaded: Boolean(manifest?.name),
    templatesDirExists: await pathExists(pathConfig.templatesRoot),
    ukitStateDirExists: await pathExists(pathConfig.ukitRoot),
    docsProjectExists: await pathExists(path.join(projectRoot, 'docs', 'PROJECT.md')),
    docsMemoryExists: await pathExists(path.join(projectRoot, 'docs', 'MEMORY.md')),
    docsWorklogExists: await pathExists(path.join(projectRoot, 'docs', 'WORKLOG.md')),
    allProvidersConfigured: providers.allSupported,
  };

  console.log('[UKit] Doctor report');
  console.log(`[UKit] Manifest: ${manifest.name} (v${manifest.version})`);
  console.log(`[UKit] Stack flags: ${JSON.stringify(stack.flags)}`);
  const providerNames = Object.keys(providers.providers);
  const providerStatus = providerNames
    .map((name) => `${name}=${providers.providers[name].supported}`)
    .join(', ');
  console.log(
    `[UKit] Providers: ${providerStatus}, all=${providers.allSupported}`,
  );
  console.log(
    `[UKit] Docs: project=${checks.docsProjectExists}, memory=${checks.docsMemoryExists}, worklog=${checks.docsWorklogExists}`,
  );
  console.log(`[UKit] Checks: ${JSON.stringify(checks)}`);
}
