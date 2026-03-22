import { loadManifest } from '../manifest/loadManifest.js';
import { detectStack } from '../stack/detectStack.js';
import { detectProjectContext } from '../context/detectProjectContext.js';
import { detectProviders } from '../context/detectProviders.js';
import { buildTemplateVariables } from '../render/buildVariables.js';
import { buildInstallPlan } from './buildPlan.js';
import { diffInstallPlan } from './diffPlan.js';
import { applyDiffResults } from './applyPlan.js';
import { summarizeDiff, toDiffRows } from './report.js';
import { writeInstallMetadata } from './metadata.js';
import { cleanupLegacyPaths } from './migrateLegacy.js';
import { ensureGitignore } from './ensureGitignore.js';

export async function runInstallPipeline({
  packageVersion,
  pathConfig,
  dryRun,
  selectedAdapterItemIds,
}) {
  const manifest = await loadManifest(pathConfig.manifestPath);
  const stackContext = await detectStack(pathConfig.projectRoot);
  const projectContext = await detectProjectContext(pathConfig.projectRoot);
  const providerContext = await detectProviders(pathConfig.projectRoot);

  const variables = buildTemplateVariables({
    projectContext,
    stackContext,
    packageVersion,
    providerContext,
  });

  const plan = await buildInstallPlan({
    manifest,
    stackContext,
    templatesRoot: pathConfig.templatesRoot,
    variables,
    projectRoot: pathConfig.projectRoot,
    selectedAdapterItemIds,
  });

  const diffResults = await diffInstallPlan(plan);
  const summary = summarizeDiff(diffResults);

  let writes = [];

  if (!dryRun) {
    writes = await applyDiffResults(diffResults, {
      backupRoot: pathConfig.backupRoot,
      projectRoot: pathConfig.projectRoot,
    });

    await cleanupLegacyPaths(pathConfig.projectRoot);
    await ensureGitignore(pathConfig.projectRoot);

    await writeInstallMetadata({
      installMetaPath: pathConfig.installMetaPath,
      packageVersion,
      manifest,
      stackContext,
      providerContext,
      summary,
    });
  }

  return {
    manifest,
    stackContext,
    projectContext,
    providerContext,
    summary,
    rows: toDiffRows(diffResults),
    writes,
  };
}
