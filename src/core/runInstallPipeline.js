import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { loadManifest } from '../manifest/loadManifest.js';
import { detectStack } from '../stack/detectStack.js';
import { detectProjectContext } from '../context/detectProjectContext.js';
import { detectProviders } from '../context/detectProviders.js';
import { buildTemplateVariables } from '../render/buildVariables.js';
import { buildInstallPlan } from './buildPlan.js';
import { diffInstallPlan, ompRecordWasWritten, SETTINGS_DEFAULTS_MIGRATION_ID, settingsFormatOf, settingsRecordOf, settingsRecordStill } from './diffPlan.js';
import { tightenOwnCopies } from './copyModes.js';
import { OWNER_BACKUP_SUFFIX, applyDiffResults, pruneOldBackups } from './applyPlan.js';
import { summarizeDiff, toDiffRows } from './report.js';
import { writeInstallMetadata, writeCliLocator, readInstallMetadata, backfillInstallMetadata } from './metadata.js';
import { InstallJournal, readJournal, describeInterruption, newOperation, withInstallLock } from './installJournal.js';
import { UKIT_PACKAGE_NAME } from './update.js';
import { cleanupLegacyPaths, migrateLegacyRuntimeRoot } from './migrateLegacy.js';
import { ensureGitignore } from './ensureGitignore.js';
import { repairBrokenHooks } from './repairBrokenHooks.js';
import { retireLegacyStopHooks } from './retireLegacyStopHooks.js';
import { applyGatewayResilienceEnv } from './gatewayResilienceEnv.js';
import { cleanupEmptyParents, contentHashes, copyFileSafe, hasSymlinkedParent, removeFileOrLinkOnly, resolveProjectRelativePath, writeJson } from './fileOps.js';
import { findOpencodeArtifacts, opencodeSteerMessage } from './opencodeSteer.js';
import { loadRuntimeConfig, readUserWindow } from './runtimeConfig.js';
import { applyCodexDocLimit, applyCodexWindow } from './codexWindowConfig.js';
import { registerCodeMode } from './codeModeRegistration.js';
import { deriveHostBudget, describeIgnoredWindow } from './compact/contextBudget.js';
import { windowOverrides } from '../../template_project/.claude/ukit/runtime/context-capacity.mjs';
import { installCodexPlugin } from './codexPlugin.js';
import { buildUserPaths } from './userPaths.js';
import { installCodexAdvisor } from './codexAdvisor.js';
import { refreshUserPlaybooks } from './userPlaybookRefresh.js';
import { installNativePrebuild } from '../native/prebuilds.js';

const OVERWRITE_STRATEGIES = new Set(['overwrite_with_backup', 'merge_env_overwrite_with_backup']);
import { matchesPublishedV3Hash } from './v3Provenance.js';
import { retiredSkillForPath } from './skillTombstones.js';
const sha256Hex = (buf) => createHash('sha256').update(buf).digest('hex');

const AUTO_PRUNE_OBSOLETE_PREFIXES = [
  '.claude/skills/',
  // The Antigravity adapter was removed in v2.2.0. Without this, a pre-2.2.0 install
  // leaves its .antigravity/ links dangling forever, since nothing else ever revisits
  // them. Only paths UKit itself recorded in install.json are considered here.
  '.antigravity/',
  // A runtime module a release no longer ships must not stay beside its successor.
  '.claude/ukit/index/',
  '.claude/ukit/runtime/',
  // A worker preset that a newer version ships under another file name would stay beside its
  // successor and both would declare the same agent. Hash-gated like every entry here.
  '.claude/agents/',
  '.omp/agents/',
];

const AUTO_PRUNE_OBSOLETE_PATHS = new Set([
  '.claude/ukit/.env.example',
  '.claude/commands/ukit/handoff-abort.md',
  // v4 retired the .sh wrappers of hooks that now run only as .mjs chain steps (Claude
  // settings and the omp bridge). Hash-gated prune: a locally edited copy is kept.
  '.claude/hooks/protect-files.sh',
  '.claude/hooks/pre-edit-backup.sh',
  '.claude/hooks/stale-spec-guard.sh',
  '.claude/hooks/verification-guard.sh',
  '.claude/hooks/auto-allow-bash.sh',
  '.claude/hooks/context-hardcap-gate.sh',
  '.claude/hooks/block-dangerous.sh',
]);

function normalizeRelativePath(relativePath) {
  if (typeof relativePath !== 'string') {
    return null;
  }

  const trimmed = relativePath.trim();
  if (!trimmed) {
    return null;
  }

  return trimmed.replace(/\\/g, '/');
}

function buildManagedRelativePathSet(plan, projectRoot) {
  return new Set(
    (plan?.entries || [])
      .map((entry) => normalizeRelativePath(path.relative(projectRoot, entry.targetPath)))
      .filter(Boolean),
  );
}

function buildTrackedManagedRelativePathSet(plan, projectRoot) {
  return new Set(
    (plan?.entries || [])
      .filter((entry) => entry?.mergeStrategy !== 'skip' || entry?.ownedSeed === true)
      .map((entry) => normalizeRelativePath(path.relative(projectRoot, entry.targetPath)))
      .filter(Boolean),
  );
}

// A run that was cut off after it had replaced an owner-edited file never got to name it, and this run sees UKit's own bytes
// there. The backup it wrote (`<file>.<ms>.edited.bak`, not older than that run) is the evidence, so the file is named now.
async function ownerBackupsOfInterruptedRun({ interruptedRun, planned, replaced, pathConfig }) {
  const since = Date.parse(interruptedRun?.startedAt ?? '');
  if (!Number.isFinite(since)) return [];
  const known = new Set((replaced ?? []).map((r) => r.file));
  const found = [];
  for (const file of planned) {
    if (known.has(file)) continue;
    const at = path.join(pathConfig.backupRoot, file);
    const names = await fs.readdir(path.dirname(at)).catch(() => []);
    const mine = names.filter((n) => n.startsWith(`${path.basename(at)}.`) && n.endsWith(OWNER_BACKUP_SUFFIX)
      && Number(n.slice(path.basename(at).length + 1, -OWNER_BACKUP_SUFFIX.length)) >= since).sort();
    if (mine.length) found.push({ file, backup: path.join(path.dirname(at), mine[0]), ownerEdited: true });
  }
  return found;
}

export function adjustSummaryForSkips(plannedSummary, skippedByAction, skippedUpdates) {
  if (!skippedUpdates) {
    return plannedSummary;
  }

  return {
    ...plannedSummary,
    create: plannedSummary.create - (skippedByAction?.create ?? 0),
    update: plannedSummary.update - (skippedByAction?.update ?? 0),
    skip: plannedSummary.skip + skippedUpdates,
  };
}

function shouldAutoPruneObsoletePath(relativePath) {
  return AUTO_PRUNE_OBSOLETE_PATHS.has(relativePath)
    || AUTO_PRUNE_OBSOLETE_PREFIXES.some((prefix) => relativePath.startsWith(prefix));
}

async function isTrackedManagedDirectoryTree({
  dirPath,
  projectRoot,
  trackedPathSet,
  trackedPaths,
}) {
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  if (entries.length === 0) {
    return false;
  }

  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    const relativePath = normalizeRelativePath(path.relative(projectRoot, fullPath));
    if (!relativePath) {
      return false;
    }

    if (entry.isDirectory()) {
      const trackedDescendantPrefix = `${relativePath}/`;
      const hasTrackedDescendant = trackedPaths.some((trackedPath) => trackedPath.startsWith(trackedDescendantPrefix));
      if (!hasTrackedDescendant) {
        return false;
      }

      const nestedSafe = await isTrackedManagedDirectoryTree({
        dirPath: fullPath,
        projectRoot,
        trackedPathSet,
        trackedPaths,
      });
      if (!nestedSafe) {
        return false;
      }
      continue;
    }

    if (!trackedPathSet.has(relativePath)) {
      return false;
    }
  }

  return true;
}

function normalizeTrackedMetadataPath(entry) {
  return normalizeRelativePath(typeof entry === 'string' ? entry : entry?.p);
}

export async function removeManagedDirectoriesForLinkTargets({
  installMetaData,
  projectRoot,
  plan,
}) {
  if (installMetaData?.tool !== 'ukit') {
    return 0;
  }

  const trackedPathSet = new Set(
    (Array.isArray(installMetaData?.files) ? installMetaData.files : [])
      .map((entry) => normalizeTrackedMetadataPath(entry))
      .filter(Boolean),
  );
  if (trackedPathSet.size === 0) {
    return 0;
  }
  const trackedPaths = [...trackedPathSet];

  let removedCount = 0;
  for (const entry of plan?.entries ?? []) {
    if (entry?.type !== 'link') {
      continue;
    }

    if (await hasSymlinkedParent(projectRoot, entry.targetPath)) {
      continue;
    }

    let stat;
    try {
      stat = await fs.lstat(entry.targetPath);
    } catch {
      continue;
    }

    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      continue;
    }

    const safeToReplace = await isTrackedManagedDirectoryTree({
      dirPath: entry.targetPath,
      projectRoot,
      trackedPathSet,
      trackedPaths,
    });
    if (!safeToReplace) {
      continue;
    }

    await fs.rm(entry.targetPath, { recursive: true, force: true });
    removedCount += 1;
  }

  return removedCount;
}

export async function pruneObsoleteManagedPaths({
  installMetaData,
  projectRoot,
  managedRelativePaths,
  managedLinkRelativePaths = [],
  retainedRelativePaths = [],
  backupRoot,
  journal = null,
  dryRun = false,
}) {
  const prune = { removed: 0, paths: [], keptModified: [] };
  if (installMetaData?.tool !== 'ukit') {
    return prune;
  }

  const previousFiles = Array.isArray(installMetaData?.files) ? installMetaData.files : [];
  if (previousFiles.length === 0) {
    return prune;
  }

  const activePathSet = new Set(
    [...managedRelativePaths]
      .map((value) => normalizeRelativePath(value))
      .filter(Boolean),
  );
  const activeLinkPathSet = new Set(
    managedLinkRelativePaths
      .map((value) => normalizeRelativePath(value))
      .filter(Boolean),
  );
  const activeLinkPaths = [...activeLinkPathSet];

  const tombstonedPaths = new Set(
    (Array.isArray(installMetaData?.tombstones) ? installMetaData.tombstones : [])
      .map((t) => normalizeRelativePath(t?.p))
      .filter(Boolean),
  );

  for (const entry of previousFiles) {
    const relativePath = normalizeRelativePath(typeof entry === 'string' ? entry : entry?.p);
    if (!relativePath || activePathSet.has(relativePath) || !shouldAutoPruneObsoletePath(relativePath)) {
      continue;
    }
    // The scope check above is a prefix match: a non-canonical entry (`.claude/skills/../../src/x`)
    // would pass it and resolve outside the retirement scope. Only canonical paths are prunable.
    if (path.posix.normalize(relativePath) !== relativePath || relativePath.split('/').includes('..')) {
      continue;
    }
    // M5-S3/S4: a retired (tombstoned) path or one an interrupted run already deleted is never
    // deleted again — whatever sits there now was recreated by the owner.
    if (tombstonedPaths.has(relativePath) || journal?.alreadyPruned?.has(relativePath)) {
      continue;
    }
    if (activeLinkPaths.some((linkPath) => relativePath.startsWith(`${linkPath}/`))) {
      continue;
    }
    // A deselected adapter's files the owner did not agree to remove stay.
    if (retainedRelativePaths.some((kept) => relativePath === kept || relativePath.startsWith(`${kept}/`))) {
      continue;
    }

    const absolutePath = resolveProjectRelativePath(projectRoot, relativePath);
    if (!absolutePath) {
      continue;
    }

    if (await hasSymlinkedParent(projectRoot, absolutePath)) {
      console.warn(`[UKit] Warning: skipping obsolete path ${relativePath} — a parent directory is a symlink.`);
      continue;
    }

    let stat;
    try {
      stat = await fs.lstat(absolutePath);
    } catch {
      // Already gone — nothing to prune and nothing to warn about.
      continue;
    }

    if (stat.isDirectory() && !stat.isSymbolicLink()) {
      // removeFileOrLinkOnly refuses real directories. A path recorded as managed that is
      // now a real directory means the user replaced it — say so instead of silently
      // leaving it behind, matching the link-update warning in applyPlan.js.
      console.warn(
        `[UKit] Warning: skipping obsolete path ${absolutePath} — exists as a real directory (possible user content). Remove it manually if intended.`,
      );
      continue;
    }

    // M5-S2: delete only content UKit itself wrote. Hash differs or none recorded => keep + report.
    if (!stat.isSymbolicLink()) {
      const recordedHash = typeof entry === 'object' ? entry?.h : undefined;
      let unmodified = false;
      if (stat.isFile()) {
        try {
          const currentHashes = contentHashes(await fs.readFile(absolutePath));
          // v3 recorded no hash: fall back to the shipped table of published v3 content hashes (exact path + bytes).
          unmodified = typeof recordedHash === 'string'
            ? currentHashes.includes(recordedHash)
            : currentHashes.some((hash) => matchesPublishedV3Hash(relativePath, hash));
        } catch { unmodified = false; }
      }
      if (!unmodified) {
        prune.keptModified.push(relativePath);
        const retired = retiredSkillForPath(relativePath);
        if (retired) {
          const msg = `kept: owner-modified retired skill ${retired.name}${retired.replacement ? `, replaced by ${retired.replacement}` : ''}`;
          (prune.keptRetired ??= []).push(msg);
          console.warn(`[UKit] Note: ${msg} (${relativePath}). Delete it manually if intended.`);
          continue;
        }
        console.warn(
          `[UKit] Note: kept obsolete path ${relativePath} — ${typeof recordedHash === 'string' ? 'it was modified since UKit wrote it' : 'no recorded content hash to prove it is unmodified'}. Delete it manually if intended.`,
        );
        continue;
      }
    }

    if (dryRun) {
      prune.paths.push(relativePath); // `ukit diff` names what an install would delete
      continue;
    }

    // C92-C-02: this is the only deletion lane for .claude/skills/** — every
    // write lane for the same files goes through overwrite_with_backup, so a
    // prune must produce the same restore point before unlinking. When no
    // backup can be written (no backupRoot configured, or the copy failed),
    // refuse the unlink and warn: a stale-but-alive file beats an
    // unrecoverable deletion. Symlinks carry no content to preserve.
    if (!stat.isSymbolicLink()) {
      if (!backupRoot) {
        console.warn(
          `[UKit] Warning: skipping obsolete path ${relativePath} — no backup root configured, refusing to delete a managed file without a restore point.`,
        );
        continue;
      }
      try {
        await copyFileSafe(
          absolutePath,
          path.join(backupRoot, `${relativePath}.${Date.now()}.bak`),
        );
      } catch (backupError) {
        console.warn(
          `[UKit] Warning: skipping obsolete path ${relativePath} — backup failed (${backupError?.message ?? backupError}).`,
        );
        continue;
      }
    }

    await journal?.pruneIntent(relativePath, typeof entry === 'object' ? entry?.h : null);
    const removed = await removeFileOrLinkOnly(absolutePath);
    if (removed) {
      await journal?.pruneDone(relativePath);
      prune.removed += 1;
      prune.paths.push(relativePath);
      await cleanupEmptyParents(absolutePath, projectRoot);
      continue;
    }

    console.warn(
      `[UKit] Warning: could not prune obsolete path ${absolutePath}. Remove it manually if intended.`,
    );
  }

  return prune;
}
// SPEC FR-004 — user-layer seeding pass. Runs after the project plan/diff (and
// after the project apply on real installs): seeds ~/.ukit/ from
// manifests/platform.user.yaml. Every user item is `mergeStrategy: skip`, so
// existing user files are never touched — install only creates what is missing.
// The pass is advisory: any failure is caught, warned, and reported via
// `userLayer.error` — it must never fail the project install.
// User-layer writes are deliberately NOT fed to writeInstallMetadata or
// buildManagedRelativePathSet — those are project-scoped; the user layer has its
// own marker at ~/.ukit/install.json.
async function runUserLayerPass({
  pathConfig,
  homeDir,
  stackContext,
  variables,
  selectedAdapterItemIds,
  packageVersion,
  dryRun,
}) {
  const userLayer = { seeded: 0, kept: 0, skipped: 0, refreshed: [], overrides: [], error: null, userRoot: null };
  let userRows = [];
  try {
    // buildUserPaths lives inside the try so a bad homeDir can never fail the
    // project install — the whole pass is advisory.
    const userPaths = buildUserPaths({ homeDir });
    userLayer.userRoot = userPaths.userRoot;
    // pathConfig.userManifestPath / userTemplatesRoot are set by buildPathConfig;
    // fall back to the package layout (templatesRoot's siblings manifests/ and
    // template_user/) for callers that build pathConfig by hand.
    const userManifestPath = pathConfig.userManifestPath
      ?? path.join(pathConfig.templatesRoot, '..', 'manifests', 'platform.user.yaml');
    const userTemplatesRoot = pathConfig.userTemplatesRoot
      ?? path.join(pathConfig.templatesRoot, '..', 'template_user');
    const userManifest = await loadManifest(userManifestPath);
    const userPlan = await buildInstallPlan({
      manifest: userManifest,
      stackContext,
      templatesRoot: userTemplatesRoot,
      variables,
      projectRoot: userPaths.userRoot,
      selectedAdapterItemIds,
    });
    const userDiff = await diffInstallPlan(userPlan);
    const userSummary = summarizeDiff(userDiff);
    userRows = toDiffRows(userDiff).map((row) => ({ ...row, layer: 'user' }));

    if (!dryRun) {
      const { skippedByAction } = await applyDiffResults(userDiff, {
        backupRoot: path.join(userPaths.userRoot, 'backups'),
        projectRoot: userPaths.userRoot,
      });
      userLayer.seeded = userSummary.create - (skippedByAction?.create ?? 0);
      userLayer.kept = userSummary.skip + userSummary.unchanged;
      userLayer.skipped = (skippedByAction?.create ?? 0) + (skippedByAction?.update ?? 0);
      // Refresh unedited seeded playbooks (a stale seed would mask newer shipped
      // defaults); owner-edited ones are kept and reported.
      let priorMeta = null;
      try {
        priorMeta = JSON.parse(await fs.readFile(userPaths.installMetaPath, 'utf8'));
      } catch {
        priorMeta = null; // absent/corrupt marker == v3 seed: byte-equality rule applies
      }
      const playbooks = await refreshUserPlaybooks({
        diff: userDiff,
        userRoot: userPaths.userRoot,
        recordedFiles: priorMeta?.files,
      });
      userLayer.refreshed = playbooks.refreshed;
      userLayer.overrides = playbooks.overrides;
      if (playbooks.overrides.length > 0) {
        console.log(`[UKit] Kept your edited user playbooks (not refreshed): ${playbooks.overrides.join(', ')}`);
      }
      // UKit-managed marker (not user data): records that the pass ran + seeded-file hashes.
      await writeJson(userPaths.installMetaPath, {
        tool: 'ukit',
        version: packageVersion,
        seededAt: new Date().toISOString(),
        files: playbooks.files,
      });
    } else {
      userLayer.seeded = userSummary.create;
      userLayer.kept = userSummary.skip + userSummary.unchanged;
    }
  } catch (error) {
    userLayer.error = error?.message ?? String(error);
    console.warn(`[UKit] Warning: user-layer seeding skipped — ${userLayer.error}`);
  }
  // UKit Advisor for Codex ($ukit-advisor skill + `ukit:advisor` alias) — user-scoped,
  // only when the Codex adapter is selected. Advisory like the rest of the pass.
  const codexSelected = !selectedAdapterItemIds || selectedAdapterItemIds.includes('multi-codex-readme');
  if (codexSelected) {
    try {
      userLayer.codexAdvisor = await installCodexAdvisor({ homeDir, packageVersion, dryRun });
    } catch (error) {
      userLayer.codexAdvisor = { error: error?.message ?? String(error) };
      console.warn(`[UKit] Warning: Codex advisor setup skipped — ${userLayer.codexAdvisor.error}`);
    }
  }
  return { userLayer, userRows };
}


export async function runInstallPipeline(options) {
  if (options.dryRun) return runPipeline(options);
  const operation = newOperation();
  return withInstallLock(options.pathConfig.installMetaPath, operation, () => runPipeline({ ...options, operation }));
}

async function runPipeline({
  operation = null,
  packageVersion,
  pathConfig,
  dryRun,
  selectedAdapterItemIds,
  retainedManagedRelativePaths = [],
  withCodegraph = false,
  homeDir = os.homedir(),
}) {
  // Check for an existing install before making any changes.
  // cleanupLegacyPaths() is only safe to run on reinstalls: on a fresh install
  // there are no legacy UKit files to migrate, so running it risks deleting user
  // files that happen to share a legacy path name (e.g. .claude/skills/delivery.md).
  // FR-015 (W2-C2): a corrupt install.json is fatal and typed — treating it as
  // "not installed" would re-scaffold over a real UKit project and lose the
  // tracked-file manifest the uninstall path depends on.
  const installMetaData = backfillInstallMetadata(await readInstallMetadata(pathConfig.installMetaPath));
  const isReinstall = Boolean(installMetaData?.tool === 'ukit');

  // SPEC FR-004/§security — a leftover opencode.json is a user file: detect and
  // steer toward manual removal. Install never writes, merges, repairs, or
  // deletes it (obsolete-path pruning excludes it; only `ukit uninstall` may
  // remove it).
  const opencodeArtifacts = findOpencodeArtifacts(pathConfig.projectRoot);
  if (opencodeArtifacts.length > 0) {
    console.warn(opencodeSteerMessage(opencodeArtifacts));
  }

  if (isReinstall && !dryRun) {
    await migrateLegacyRuntimeRoot(pathConfig.projectRoot);
  }

  const manifest = await loadManifest(pathConfig.manifestPath);
  const stackContext = await detectStack(pathConfig.projectRoot);
  // C92-C-03/C-04: mint only on a real install (ukit diff runs this pipeline
  // with dryRun: true) and thread homeDir so sandboxed callers never touch the
  // caller's real home registry.
  const projectContext = await detectProjectContext(pathConfig.projectRoot, { homeDir, mint: !dryRun });
  const providerContext = await detectProviders(pathConfig.projectRoot);
  // FR-004 — feeds the omp.evalApproval render variable. Missing/invalid config
  // degrades to defaults (allowUnsafeEval: false) inside loadRuntimeConfig, so
  // the rendered eval approval fails closed to `deny`.
  const runtimeConfig = await loadRuntimeConfig(pathConfig.projectRoot);

  const variables = buildTemplateVariables({
    projectContext,
    stackContext,
    packageVersion,
    providerContext,
    withCodegraph,
    runtimeConfig,
  });

  const plan = await buildInstallPlan({
    manifest,
    stackContext,
    templatesRoot: pathConfig.templatesRoot,
    variables,
    projectRoot: pathConfig.projectRoot,
    selectedAdapterItemIds,
  });
  const managedRelativePaths = buildManagedRelativePathSet(plan, pathConfig.projectRoot);
  const trackedManagedRelativePaths = buildTrackedManagedRelativePathSet(plan, pathConfig.projectRoot);
  const managedLinkRelativePaths = (plan.entries ?? [])
    .filter((entry) => entry?.type === 'link')
    .map((entry) => normalizeRelativePath(path.relative(pathConfig.projectRoot, entry.targetPath)))
    .filter(Boolean);

  if (!dryRun) {
    await removeManagedDirectoriesForLinkTargets({
      installMetaData,
      projectRoot: pathConfig.projectRoot,
      plan,
    });
  }

  // Ownership proof for .omp/config.yml: the ledger record, or — for installs that
  // predate it — a synthetic proof that UKit shipped the legacy 350000 default
  // (only when UKit tracked the file). Never touches the user's other values.
  const trackedOmpConfig = (Array.isArray(installMetaData?.files) ? installMetaData.files : [])
    .some((e) => (typeof e === 'string' ? e : e?.p) === '.omp/config.yml');
  // A run that died before its ledger left its ownership record in the journal. For a file UKit was creating it counts
  // only while the file still is exactly that text; for an owner's file, once UKit has written over the original.
  const ledgerOwnership = installMetaData?.ompConfigOwnership
    ?? (trackedOmpConfig ? { originalText: null, installedText: 'compaction:\n  thresholdTokens: 350000\n', legacyStub: true } : null);
  let journaledOwnership = null;
  let journaledFormat = null;
  if (!ledgerOwnership) {
    const unfinished = await readJournal(pathConfig.installMetaPath);
    // 5.2.98 journaled only the text of a file it created, as `ompCreated`.
    const record = !describeInterruption(unfinished) ? null : unfinished.ompOwnership
      ?? (typeof unfinished.ompCreated === 'string' ? { originalText: null, installedText: unfinished.ompCreated } : null);
    // Without a ledger, the settings file on disk may already be the merged one: keep the original's format.
    journaledFormat = describeInterruption(unfinished) && !installMetaData ? unfinished.settingsFormat ?? null : null;
    if (typeof record?.installedText === 'string') {
      const current = await fs.readFile(path.join(pathConfig.projectRoot, '.omp', 'config.yml'), 'utf8').catch(() => null);
      const written = typeof record.originalText === 'string'
        ? unfinished.phase !== 'intent' && current !== null && ompRecordWasWritten(record, current)
        : current === record.installedText;
      if (current !== null && written) journaledOwnership = record;
    }
  }
  const ompOwnership = ledgerOwnership ?? journaledOwnership;
  const trackedSettings = (Array.isArray(installMetaData?.files) ? installMetaData.files : [])
    .some((e) => (typeof e === 'string' ? e : e?.p) === '.claude/settings.json');
  const settingsMigration = {
    pending: trackedSettings && installMetaData?.settingsDefaultsMigration !== SETTINGS_DEFAULTS_MIGRATION_ID,
    marker: installMetaData?.settingsDefaultsMigration ?? null,
    shippedDefaults: installMetaData?.settingsShippedDefaults ?? null,
  };
  const recordedManagedHashes = new Map(
    (Array.isArray(installMetaData?.files) ? installMetaData.files : [])
      .filter((e) => e && typeof e === 'object' && typeof e.h === 'string')
      .map((e) => [path.join(pathConfig.projectRoot, e.p), e.h]),
  );
  // CR-13 provenance: sha256 of each `.ukit-new` sidecar UKit itself wrote.
  // Absent record = the file is not UKit's; never overwrite or remove it.
  const recordedSidecarHashes = new Map(
    Object.entries(installMetaData?.sidecars ?? {})
      .filter(([p, h]) => typeof p === 'string' && typeof h === 'string')
      .map(([p, h]) => [path.join(pathConfig.projectRoot, p), h]),
  );
  // Per-section template hashes recorded at the last install (absent in older install.json).
  const recordedManagedSections = new Map(
    Object.entries(installMetaData?.managedSections ?? {})
      .filter(([p, m]) => typeof p === 'string' && m && typeof m === 'object')
      .map(([p, m]) => [path.join(pathConfig.projectRoot, p), m]),
  );
  // A first install that stopped after its writes has no ledger: without what it recorded, the owner's edits to
  // AGENTS.md/CLAUDE.md since then would look like stale UKit text and be replaced.
  if (!installMetaData) {
    const unfinished = await readJournal(pathConfig.installMetaPath);
    if (unfinished?.phase === 'prune' && describeInterruption(unfinished)) {
      for (const [p, record] of Object.entries(unfinished.managed ?? {})) {
        if (record.hash) recordedManagedHashes.set(path.join(pathConfig.projectRoot, p), record.hash);
        if (record.sections) recordedManagedSections.set(path.join(pathConfig.projectRoot, p), record.sections);
      }
    }
  }
  // Paths an earlier install wrote (a first install, finished or not, has none of the owner's root files among them).
  const trackedPaths = new Set((Array.isArray(installMetaData?.files) ? installMetaData.files : [])
    .map((e) => (typeof e === 'string' ? e : e?.p)).filter((p) => typeof p === 'string')
    .map((p) => path.join(pathConfig.projectRoot, p)));
  const diffResults = await diffInstallPlan(plan, { ompOwnership, settingsMigration, recordedManagedHashes, recordedManagedSections, trackedPaths });
  const plannedSummary = summarizeDiff(diffResults);

  let journal = null;
  let interruptedRun = null;
  let provenance = null;
  let resumedPlanned = new Set();
  let keptFormat = null;
  if (!dryRun) {
    // M5-S4: a journal left by a previous run means it was interrupted. Report it; the install
    // below is idempotent and prune never re-deletes a path the journal proved already gone.
    const leftover = await readJournal(pathConfig.installMetaPath);
    resumedPlanned = new Set(Array.isArray(leftover?.planned) ? leftover.planned : []);
    interruptedRun = describeInterruption(leftover);
    if (interruptedRun) {
      console.warn(`[UKit] Note: a previous install/update was interrupted (phase: ${interruptedRun.phase}). Resuming safely — owner files are never re-deleted.`);
      if (interruptedRun.operation?.id) console.warn(`[UKit] Continuing interrupted operation ${interruptedRun.operation.id}.`);
    }
    journal = new InstallJournal(pathConfig.installMetaPath, leftover);
    // Origin of each side: managed files from this package, everything the plan leaves alone from the owner.
    provenance = {
      managed: { source: 'package', name: UKIT_PACKAGE_NAME, version: packageVersion },
      host: { platform: process.platform, arch: process.arch, node: process.version },
      owner: {
        source: 'project',
        kept: diffResults
          .filter((e) => !['create', 'update', 'unchanged'].includes(e.action))
          .map((e) => path.relative(pathConfig.projectRoot, e.targetPath).split(path.sep).join('/')),
      },
    };
    const settingsEntry = diffResults.find((e) => /(^|[\\/])\.claude[\\/]settings\.json$/.test(String(e.targetPath)));
    // A later install keeps the first record, less what is gone from the file. A run that died after its merge
    // already journaled that.
    if (installMetaData) {
      const prior = (interruptedRun && leftover.settingsFormat)
        || (installMetaData.settingsFormat ?? settingsFormatOf(installMetaData.settingsOriginal));
      const onDisk = settingsEntry?.existingContent ?? (settingsEntry?.action === 'create' ? null : undefined);
      keptFormat = onDisk === undefined ? prior : settingsRecordStill(prior, onDisk);
    }
    await journal.begin({
      version: packageVersion,
      operation,
      provenance,
      ompOwnership: ledgerOwnership
        ? null
        : diffResults.find((e) => e.ompOwnership && ['create', 'update', 'unchanged'].includes(e.action))?.ompOwnership ?? journaledOwnership,
      settingsFormat: installMetaData ? keptFormat : journaledFormat ?? settingsRecordOf(
        settingsEntry?.existingContent, settingsEntry?.templateRender,
      ),
      managed: installMetaData ? null : Object.fromEntries(diffResults
        .filter((e) => (e.managedHash || e.managedSections) && ['create', 'update', 'unchanged'].includes(e.action))
        .map((e) => [path.relative(pathConfig.projectRoot, e.targetPath).split(path.sep).join('/'), { hash: e.managedHash, sections: e.managedSections }])),
      // Only an update restores a snapshot; its restore may remove exactly these, while their bytes are still these.
      created: operation.kind === 'update'
        ? diffResults.filter((e) => e.action === 'create').map((e) => ({
          p: path.relative(pathConfig.projectRoot, e.targetPath).split(path.sep).join('/'),
          h: typeof e.renderedContent === 'string' || Buffer.isBuffer(e.renderedContent)
            ? createHash('sha256').update(e.renderedContent).digest('hex')
            : null,
        }))
        : null,
      planned: [...new Set([
        ...resumedPlanned, // survives repeated interruptions
        ...diffResults
          .filter((e) => ['create', 'update'].includes(e.action))
          .map((e) => path.relative(pathConfig.projectRoot, e.targetPath).split(path.sep).join('/')),
      ])],
    });
    await journal.phase('apply');
  }

  if (!dryRun) {
    const { writes, skippedUpdates, skippedByAction, replaced } = await applyDiffResults(diffResults, {
      backupRoot: pathConfig.backupRoot,
      projectRoot: pathConfig.projectRoot,
      recordedSidecarHashes,
      recordedManagedHashes,
      packageVersion,
    });

    // Native prebuild: copy only the host's binary + generated manifest (never compiles).
    // A miss is a diagnostic, not a failure — the JS backend keeps working.
    const nativePrebuild = await installNativePrebuild({
      packageRoot: pathConfig.packageRoot,
      projectRoot: pathConfig.projectRoot,
    });
    if (nativePrebuild.status === 'skipped') {
      console.log(`[UKit] native backend: skipped (${nativePrebuild.reason}${nativePrebuild.key ? `, ${nativePrebuild.key}` : ''}${nativePrebuild.detail ? `: ${nativePrebuild.detail}` : ''}); JavaScript fallback in use.`);
    } else {
      for (const file of nativePrebuild.files) {
        trackedManagedRelativePaths.add(normalizeRelativePath(path.relative(pathConfig.projectRoot, file)));
        writes.push({ targetPath: file, type: 'native' });
      }
    }

    for (const entry of diffResults) {
      const parseError = entry?.migrationReport?.parseError;
      if (!parseError || !/\.omp\/config\.yml$/.test(String(entry.targetPath).replace(/\\/g, '/'))) continue;
      console.warn(`[UKit] Warning: .omp/config.yml was left untouched (cannot merge: ${parseError}). Fix the YAML and rerun \`ukit install\` to apply UKit's OMP settings.`);
    }

    let ompConfigOwnership = null;
    for (const entry of diffResults) {
      if (!entry.ompOwnership) continue;
      if (entry.ompOwnershipWarning) console.warn(`[UKit] .omp/config.yml: ${entry.ompOwnershipWarning}`);
      if (entry.action === 'create' || entry.action === 'update' || entry.action === 'unchanged') {
        const written = writes.some((w) => w.targetPath === entry.targetPath);
        if (written || entry.action === 'unchanged') ompConfigOwnership = entry.ompOwnership;
      }
    }

    // One-time settings.json defaults migration: report it explicitly (never silent) and mark it
    // done once the settings entry was processed, so later user edits are never migrated again.
    let settingsDefaultsMigration = null;
    let settingsShippedDefaults = null;
    let settingsFormat = null;
    for (const entry of diffResults) {
      if (!/(^|[\\/])\.claude[\\/]settings\.json$/.test(String(entry.targetPath))) continue;
      if (!['create', 'update', 'unchanged'].includes(entry.action)) continue;
      if (entry.action !== 'unchanged' && !writes.some((w) => w.targetPath === entry.targetPath)) continue;
      settingsDefaultsMigration = SETTINGS_DEFAULTS_MIGRATION_ID;
      settingsFormat = installMetaData ? keptFormat : journaledFormat ?? settingsRecordOf(entry.existingContent, entry.templateRender);
      if (entry.action === 'create') {
        // Fresh create: record what UKit wrote so later migrations can prove provenance.
        try {
          const shipped = JSON.parse(String(entry.renderedContent).replace(/^\uFEFF/, ''));
          if (typeof shipped?.model === 'string' && typeof shipped?.effortLevel === 'string') {
            settingsShippedDefaults = { model: shipped.model, effortLevel: shipped.effortLevel };
          }
        } catch { /* unparseable template: no provenance record */ }
      }
      if (entry.settingsDefaultsMigrated?.length) {
        console.log(`[UKit] .claude/settings.json: migrated previous UKit default(s) ${entry.settingsDefaultsMigrated.join(' + ')}: the main session now defaults to model "opus" (Tier 3 orchestrator; coding work is handed to Tier 2 workers automatically), effortLevel "medium"; previous file backed up. To pin your own choice, set it in .claude/settings.local.json (UKit never edits it).`);
      }
    }

    // SPEC §7 step 9: surface the .omp/config.yml unattended migration result.
    for (const entry of diffResults) {
      const report = entry?.migrationReport;
      if (!report?.migrated) continue;
      const removed = (report.strippedPromptApprovals?.length ?? 0) + (report.coercedPromptPatterns?.length ?? 0);
      const preserved = (report.preservedModelRoles ? 1 : 0)
        + (report.preservedTopLevelKeys?.length ?? 0)
        + (report.preservedPatterns?.length ?? 0);
      console.log(`[UKit] .omp/config.yml: migrated approval surface (prompt→removed: ${removed}, preserved: ${preserved})`);
    }

    // TASK-002 / FR-002: any `{{token}}` that survived into merged .omp/config.yml
    // output means the render lane lacked the variable — warn instead of silently
    // persisting the literal (the original autoCompactWindow bug mechanism).
    for (const entry of diffResults) {
      const tokens = entry?.migrationReport?.unresolvedTokens;
      if (!tokens || tokens.length === 0) continue;
      console.warn(`[UKit] Warning: .omp/config.yml contains unresolved template tokens: ${tokens.join(', ')} — report this to UKit maintainers; no value was fabricated.`);
    }

    // BUG-C22-19: bound the .bak accumulation — every overwrite_with_backup write
    // adds one and nothing removed them. Advisory: a prune failure must never
    // fail the install. Backups written by THIS run are protected: a batch that
    // replaces more than BACKUP_MAX_FILES files would otherwise prune its own
    // just-written backups (mtime ties make eviction arbitrary) — the CI
    // real-v3-upgrade e2e lost the fresh CLAUDE.md backup that way (2026-12-21).
    try {
      await tightenOwnCopies(pathConfig);
      await pruneOldBackups(pathConfig.backupRoot, {
        protect: new Set((replaced ?? []).map((r) => path.resolve(r.backup))),
      });
    } catch (pruneError) {
      console.warn(`[UKit] Warning: backup pruning skipped — ${pruneError?.message ?? pruneError}`);
    }

    // Only run migration cleanup on reinstalls. Fresh installs have no legacy
    // UKit files to migrate, so running cleanup risks deleting user files that
    // happen to share a legacy path name (e.g. .claude/skills/delivery.md).
    if (isReinstall) {
      await cleanupLegacyPaths(pathConfig.projectRoot);
    }

    await ensureGitignore(pathConfig.projectRoot);

    // A hook that emits hookSpecificOutput without hookEventName fails Claude Code's
    // schema check on every tool call, so it only ever produces noise. Teammates are
    // not expected to know that - `ukit install` (and `ukit update`, which re-runs
    // install) clears it for them. Backups are written next to each settings file.
    const hookRepair = await repairBrokenHooks({ projectRoot: pathConfig.projectRoot });

    // Drop duplicate UKit task-watchdog.sh Stop registrations (the coordinator owns the one Stop gate) from the
    // scopes the template merge does not own (settings.local.json, user-global settings.json).
    // Provenance-matched by path; user and third-party hooks are kept. Best effort — never fatal.
    let stopRetirement = { removals: [], files: [] };
    try {
      stopRetirement = await retireLegacyStopHooks({ projectRoot: pathConfig.projectRoot, homeDir });
    } catch (error) {
      stopRetirement = { removals: [], files: [], error: error?.message ?? String(error) };
    }

    // If the project is pointed at any custom gateway (env, project settings, or home
    // settings), write two managed env defaults that keep Claude Code from stalling on
    // non-streaming fallback and idle timeouts. Re-running install is a no-op once the
    // keys are in place.
    const gatewayResilience = await applyGatewayResilienceEnv({
      projectRoot: pathConfig.projectRoot,
    });

    // Claude Code and omp get the window from their rendered files; Codex has only its own config.toml.
    const budget = deriveHostBudget(runtimeConfig?.compact);
    const contextWindow = {
      budget,
      ignored: describeIgnoredWindow(runtimeConfig?.compact, await readUserWindow(homeDir)),
      codex: await applyCodexWindow({ projectRoot: pathConfig.projectRoot, budget })
        .catch((error) => ({ status: 'failed', reason: error?.message ?? String(error), kept: [] })),
      overrides: windowOverrides({ projectRoot: pathConfig.projectRoot, homeDir, windowTokens: budget.contextWindowTokens }),
      // Codex reads only 32 KiB of AGENTS.md by default; an owner's text plus UKit's rules can be longer.
      codexDoc: await applyCodexDocLimit({ projectRoot: pathConfig.projectRoot })
        .catch((error) => ({ status: 'failed', reason: error?.message ?? String(error), kept: [], bytes: 0, maxBytes: null })),
    };

    // Code Mode is never registered by a fresh install (codeMode.enabled is false); an update re-registers only while the owner has it on.
    // The server reads the project's own config only, so the project file (not the user-level layer) decides.
    const projectCodeMode = await fs.readFile(path.join(pathConfig.projectRoot, '.ukit', 'storage', 'config.json'), 'utf8')
      .then((text) => JSON.parse(text.replace(/^\uFEFF/, ''))?.codeMode, () => null).catch(() => null);
    if (projectCodeMode?.enabled === true) {
      await registerCodeMode({ projectRoot: pathConfig.projectRoot }).catch((error) => {
        console.warn(`[UKit] Could not register the Code Mode MCP server: ${error?.message ?? error}`);
      });
    }

    // C92-C-02: the obsolete-path prune is the only deletion lane for
    // .claude/skills/** — it must carry the same backup discipline as
    // overwrite_with_backup, and its result is surfaced to the caller so the
    // install summary reports it instead of silently swallowing unlinks.
    await journal.phase('prune');
    const pruneResult = await pruneObsoleteManagedPaths({
      journal,
      installMetaData,
      projectRoot: pathConfig.projectRoot,
      managedRelativePaths,
      managedLinkRelativePaths,
      retainedRelativePaths: retainedManagedRelativePaths,
      backupRoot: pathConfig.backupRoot,
    });

    // Adjust summary to reflect entries that were skipped for safety
    // (the planned diff counted them as 'create'/'update', but apply skipped them).
    // Subtract from the bucket the skipped entry was actually planned as, so the
    // adjusted counts never go negative.
    const summary = adjustSummaryForSkips(plannedSummary, skippedByAction, skippedUpdates);

    const managedHashes = Object.fromEntries(
      diffResults
        .filter((e) => e.managedHash && ['create', 'update', 'unchanged'].includes(e.action))
        .map((e) => [path.relative(pathConfig.projectRoot, e.targetPath).split(path.sep).join('/'), e.managedHash]),
    );
    // M5-S1: overwrite-strategy files carry no template hash; record the sha256 of the bytes
    // actually on disk after apply so a later prune/uninstall can prove the file is unmodified.
    const writtenTargets = new Set(writes.map((w) => w.targetPath));
    for (const e of diffResults) {
      if (e.type === 'link' || !OVERWRITE_STRATEGIES.has(e.mergeStrategy) || e.managedHash) continue;
      if (!['create', 'update', 'unchanged'].includes(e.action)) continue;
      if (e.action !== 'unchanged' && !writtenTargets.has(e.targetPath)) continue;
      try {
        const bytes = await fs.readFile(e.targetPath);
        managedHashes[path.relative(pathConfig.projectRoot, e.targetPath).split(path.sep).join('/')] = sha256Hex(bytes);
      } catch { /* unreadable: leave unrecorded (prune keeps it) */ }
    }
    // Per-section template hashes for managed templates (recorded after apply succeeded;
    // a conflict/skipped entry has none).
    const managedSections = Object.fromEntries(
      diffResults
        .filter((e) => e.managedSections && ['create', 'update', 'unchanged'].includes(e.action))
        .map((e) => [path.relative(pathConfig.projectRoot, e.targetPath).split(path.sep).join('/'), e.managedSections]),
    );
    // Resume after an interrupted run: files it already wrote are 'unchanged' now, so they are
    // absent from `writes` and install.json (never recorded) would leave them untracked. Adopt the
    // journal-planned paths that are now in place so prune/uninstall can see them.
    const recordedWrites = [...writes];
    if (resumedPlanned.size > 0) {
      const have = new Set(writes.map((w) => w.targetPath));
      for (const e of diffResults) {
        const rel = path.relative(pathConfig.projectRoot, e.targetPath).split(path.sep).join('/');
        if (e.action === 'unchanged' && resumedPlanned.has(rel) && !have.has(e.targetPath)) {
          recordedWrites.push({ targetPath: e.targetPath, type: e.type });
        }
      }
    }
    // Planned writes that apply left alone (an owner file is in the way) belong to the owner as well.
    const written = new Set(writes.map((w) => w.targetPath));
    const keptOwnerPaths = [...new Set([
      ...provenance.owner.kept,
      ...diffResults
        .filter((e) => ['create', 'update'].includes(e.action) && !written.has(e.targetPath))
        .map((e) => path.relative(pathConfig.projectRoot, e.targetPath).split(path.sep).join('/')),
    ])].sort();
    // A file of the owner's own that sat at a whole-file managed path before UKit tracked it: its backup is the owner's
    // original, which uninstall puts back. Not for an old install without a files list (its files may be UKit's own),
    // and not for the merged files (.omp/config.yml), which uninstall reverts in place.
    const ownerOriginals = {};
    const previouslyTracked = installMetaData?.tool === 'ukit' ? installMetaData.files : [];
    if (Array.isArray(previouslyTracked)) {
      const tracked = new Set(previouslyTracked.map((e) => (typeof e === 'string' ? e : e?.p)).filter(Boolean)
        .map((p) => p.replace(/\\/g, '/')));
      const wholeFile = new Set(diffResults
        .filter((e) => e.mergeStrategy === 'overwrite_with_backup' && !e.ompOwnership)
        .map((e) => path.relative(pathConfig.projectRoot, e.targetPath).split(path.sep).join('/')));
      for (const { file, backup, ownerEdited } of replaced ?? []) {
        if (!ownerEdited || tracked.has(file) || !wholeFile.has(file) || file === '.omp/config.yml') continue;
        ownerOriginals[file] = path.relative(pathConfig.projectRoot, backup).split(path.sep).join('/');
      }
    }
    await writeInstallMetadata({
      installMetaPath: pathConfig.installMetaPath,
      managedHashes,
      managedSections,
      ownerOriginals,
      packageVersion,
      manifest,
      stackContext,
      providerContext,
      summary,
      writes: recordedWrites,
      projectRoot: pathConfig.projectRoot,
      managedRelativePaths: [...trackedManagedRelativePaths],
      retainedManagedRelativePaths,
      ompConfigOwnership,
      settingsDefaultsMigration,
      settingsShippedDefaults,
      settingsFormat,
      operation: { ...operation, ...(journal.interrupted.length ? { resumes: journal.interrupted } : {}) },
      provenance: { ...provenance, owner: { source: 'project', kept: keptOwnerPaths } },
    });

    // Before the update counts as complete: migrate the persistent verification metadata (.ukit/storage/uve; versioned, idempotent,
    // a newer/unknown schema is never rewritten), then check every verification store against the versions this product reads.
    // Best effort: neither ever fails the install, and an incompatible store only makes the next test run start cold.
    try {
      const from = (name) => import(new URL(`../../template_project/.claude/ukit/index/${name}`, import.meta.url).href);
      const migration = (await from('uve.mjs')).migrateUveState?.(pathConfig.projectRoot);
      if (migration?.migrated) console.log(`[UKit] Migrated persistent verification metadata (schema ${migration.from} -> ${migration.to}).`);
      const odd = ((await (await from('test-batches.mjs')).checkVerificationStores?.(pathConfig.projectRoot)) ?? []).filter((s) => s.incompatible);
      if (odd.length) console.warn(`[UKit] Note: test verification data this version cannot read is ignored, so the next test run starts cold there: ${odd.map((s) => `${s.store} (${s.status})`).join(', ')}.`);
    } catch (error) {
      console.warn(`[UKit] Warning: verification data check skipped — ${String(error?.message ?? error).slice(0, 120)}`);
    }

    await journal.complete();

    // 3.3.0: hooks spawn the CLI (episodes, self-improve) from a GUI-launched
    // host whose PATH often lacks nvm/volta shims — `ukit` on PATH silently
    // failed. Record the absolute node + bin path of THIS install instead.
    await writeCliLocator({ projectRoot: pathConfig.projectRoot, packageRoot: pathConfig.packageRoot, packageVersion });

    // Advisory: auto-install the official OpenAI Codex plugin for Claude Code (local scope).
    // Never fails the install; independent of Codex CLI presence and the codex adapter.
    let codexPlugin;
    try {
      codexPlugin = await installCodexPlugin({
        projectRoot: pathConfig.projectRoot,
        enabled: runtimeConfig?.solReview?.plugin?.autoInstall !== false,
      });
    } catch (error) {
      codexPlugin = { status: 'failed', reason: `unexpected: ${String(error?.message ?? error).slice(0, 160)}`, steps: [], reloadHint: false, pluginId: 'codex@openai-codex' };
    }

    const { userLayer, userRows } = await runUserLayerPass({
      pathConfig,
      homeDir,
      stackContext,
      variables,
      selectedAdapterItemIds,
      packageVersion,
      dryRun: false,
    });

    return {
      manifest,
      stackContext,
      projectContext,
      providerContext,
      summary,
      rows: [...toDiffRows(diffResults), ...userRows],
      writes,
      hookRepair,
      nativePrebuild,
      stopRetirement,
      gatewayResilience,
      contextWindow,
      codexPlugin,
      userLayer,
      prune: pruneResult,
      replacedManaged: [...(await ownerBackupsOfInterruptedRun({ interruptedRun, planned: resumedPlanned, replaced, pathConfig })), ...(replaced ?? [])],
      interruptedRun,
    };
  }

  const { userLayer, userRows } = await runUserLayerPass({
    pathConfig,
    homeDir,
    stackContext,
    variables,
    selectedAdapterItemIds,
    packageVersion,
    dryRun: true,
  });
  const prune = await pruneObsoleteManagedPaths({
    dryRun: true,
    journal: new InstallJournal(pathConfig.installMetaPath, await readJournal(pathConfig.installMetaPath)),
    installMetaData,
    projectRoot: pathConfig.projectRoot,
    managedRelativePaths,
    managedLinkRelativePaths,
    retainedRelativePaths: retainedManagedRelativePaths,
  });

  return {
    manifest,
    stackContext,
    projectContext,
    providerContext,
    summary: plannedSummary,
    rows: [...toDiffRows(diffResults), ...userRows],
    writes: [],
    hookRepair: { removals: [], files: [] },
    stopRetirement: { removals: [], files: [] },
    gatewayResilience: { customGateway: false, reason: 'dry-run' },
    codexPlugin: { status: 'dry-run', reason: 'dry-run', steps: [], reloadHint: false, pluginId: 'codex@openai-codex' },
    userLayer,
    prune,
  };
}
