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
import { pathExists, readJsonIfExists } from './fileOps.js';

export async function runInstallPipeline({
  packageVersion,
  pathConfig,
  dryRun,
  selectedAdapterItemIds,
}) {
  // Check for an existing install before making any changes.
  // cleanupLegacyPaths() is only safe to run on reinstalls: on a fresh install
  // there are no legacy UKit files to migrate, so running it risks deleting user
  // files that happen to share a legacy path name (e.g. .claude/skills/delivery.md).
  const installMetaData = await readJsonIfExists(pathConfig.installMetaPath);
  const isReinstall = Boolean(installMetaData?.tool === 'ukit');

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
  const plannedSummary = summarizeDiff(diffResults);

  if (!dryRun) {
    const { writes, skippedUpdates } = await applyDiffResults(diffResults, {
      backupRoot: pathConfig.backupRoot,
      projectRoot: pathConfig.projectRoot,
    });

    // Only run migration cleanup on reinstalls. Fresh installs have no legacy
    // UKit files to migrate, so running cleanup risks deleting user files that
    // happen to share a legacy path name (e.g. .claude/skills/delivery.md).
    if (isReinstall) {
      await cleanupLegacyPaths(pathConfig.projectRoot);
    }

    await ensureGitignore(pathConfig.projectRoot);

    // Adjust summary to reflect link updates that were skipped for safety
    // (the planned diff counted them as 'update', but apply skipped them).
    const summary =
      skippedUpdates > 0
        ? {
            ...plannedSummary,
            update: plannedSummary.update - skippedUpdates,
            skip: plannedSummary.skip + skippedUpdates,
          }
        : plannedSummary;

    await writeInstallMetadata({
      installMetaPath: pathConfig.installMetaPath,
      packageVersion,
      manifest,
      stackContext,
      providerContext,
      summary,
      writes,
      projectRoot: pathConfig.projectRoot,
    });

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

  return {
    manifest,
    stackContext,
    projectContext,
    providerContext,
    summary: plannedSummary,
    rows: toDiffRows(diffResults),
    writes: [],
  };
}
