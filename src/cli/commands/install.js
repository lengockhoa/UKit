import { buildPathConfig } from '../../core/paths.js';
import { runInstallPipeline } from '../../core/runInstallPipeline.js';
import { formatRepairReport } from '../../core/repairBrokenHooks.js';
import { formatStopRetirementReport } from '../../core/retireLegacyStopHooks.js';
import { formatGatewayResilienceReport } from '../../core/gatewayResilienceEnv.js';
import { formatCodexDocLimitReport, formatContextWindowReport } from '../../core/codexWindowConfig.js';
import { formatCodexPluginReport } from '../../core/codexPlugin.js';
import { resolveDecisionApiKey, resolveDecisionBaseUrl } from '../../core/gatewayProbe.js';
import { buildCodeIndex, buildDerivedIndexArtifacts } from '../../index/buildIndex.js';
import { installIndexRefreshHooks } from '../../index/gitHooks.js';
import { spawnBackgroundEmbed } from '../../index/semanticLane.js';
import fs from 'node:fs/promises';
import { archiveLegacyEpisodes } from '../../core/memory/episodeArchive.js';
import { copyFileSafe, hasSymlinkedParent, pathExists, removeFileOrLinkOnly } from '../../core/fileOps.js';
import { OWNER_BACKUP_SUFFIX } from '../../core/applyPlan.js';
import { createHash } from 'node:crypto';
import { readInstallMetadata, removeTrackedPathsFromMetadata } from '../../core/metadata.js';
import { provisionSupportDir } from '../../core/observability/support/provision.js';
import {
  ADAPTER_BY_KEY,
  DEFAULT_OPTIONAL_TOOL_KEYS,
  TOOLS_FLAG_HELP,
  parseToolsArg,
  resolveOptionalToolKeys,
  toSelectedAdapterItemIds,
  formatSelectedTools,
} from '../adapters.js';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import path from 'node:path';
import { formatCodexAdvisorReport } from '../../core/codexAdvisor.js';
import { ensureGatewayDecisionFile } from './decision.js';

function getDeselectedAdapterKeys(optionalToolKeys) {
  const selected = new Set(optionalToolKeys);
  return DEFAULT_OPTIONAL_TOOL_KEYS.filter((key) => !selected.has(key));
}

async function getExistingManagedPaths(projectRoot, adapter) {
  const existingPaths = [];
  for (const relativePath of adapter.managedPaths) {
    const absolutePath = path.join(projectRoot, relativePath);
    try {
      // Use lstat (not access) so broken symlinks are also detected.
      // fs.access follows the link and throws on a broken symlink;
      // fs.lstat returns info about the link itself regardless of target.
      await fs.lstat(absolutePath);
      existingPaths.push(relativePath);
    } catch {
      // path does not exist at all
    }
  }
  return existingPaths;
}

function normalizeTrackedPath(value) {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  return trimmed.replace(/\\/g, '/');
}

function isSameOrDescendantPath(candidatePath, parentPath) {
  if (!candidatePath || !parentPath) {
    return false;
  }

  return candidatePath === parentPath || candidatePath.startsWith(`${parentPath}/`);
}

async function loadTrackedManagedPathSet(projectRoot) {
  const installMetaPath = path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json');
  const installMeta = await readInstallMetadata(installMetaPath);
  if (installMeta?.tool !== 'ukit' || !Array.isArray(installMeta.files)) {
    return null;
  }

  return new Set(
    installMeta.files
      .map((entry) => normalizeTrackedPath(typeof entry === 'string' ? entry : entry?.p))
      .filter(Boolean),
  );
}

async function loadUkitFileHashes(installMetaPath) {
  const meta = await readInstallMetadata(installMetaPath);
  return new Map((meta?.files ?? []).map((entry) => [normalizeTrackedPath(entry?.p), entry?.h]));
}

// A file whose bytes are not provably UKit's may hold the owner's edits: copy it before it is removed.
async function backupOwnerContent(projectRoot, relativePath, ukitHashes) {
  const absolutePath = path.join(projectRoot, relativePath);
  if (await hasSymlinkedParent(projectRoot, absolutePath)) return;
  if (!(await fs.lstat(absolutePath).then((st) => st.isFile(), () => false))) return;
  const hash = createHash('sha256').update(await fs.readFile(absolutePath)).digest('hex');
  if (hash === ukitHashes.get(relativePath)) return;
  const backup = `.claude/ukit/.ukit/backups/${relativePath}.${Date.now()}${OWNER_BACKUP_SUFFIX}`;
  await copyFileSafe(absolutePath, path.join(projectRoot, backup));
  console.log(`[UKit] ${relativePath} differs from what UKit wrote — copy kept at ${backup}`);
}

// BUG-C21-13: `readline/promises` `question()` does not settle when the input
// stream hits EOF without a pending newline — the promise stays pending after
// the interface `close` event, so an unattended Ctrl+D / piped stdin froze
// `runInstall` forever. Race every question against the interface's `close`
// event; on EOF treat it as the default answer (decline → retain) and stop.
// A post-EOF `question()` also throws ERR_USE_AFTER_CLOSE — same treatment.
function onceInterfaceClosed(line) {
  return new Promise((resolve) => {
    if (typeof line.once === 'function') {
      line.once('close', resolve);
    }
  });
}

async function askWithEofGuard(line, question) {
  if (line.closed === true) {
    return null;
  }
  try {
    const answer = await Promise.race([line.question(question), onceInterfaceClosed(line)]);
    return typeof answer === 'string' ? answer : null;
  } catch (error) {
    if (error?.code === 'ERR_USE_AFTER_CLOSE') {
      return null;
    }
    throw error;
  }
}

async function promptYesNo(line, question) {
  while (true) {
    const raw = await askWithEofGuard(line, question);

    if (raw === null) {
      // EOF / interface closed: default answer (No) — never re-prompt a dead stream.
      console.log('[UKit] Input ended (EOF) — keeping existing files.');
      return false;
    }

    const answer = raw.trim().toLowerCase();

    if (answer === '') {
      return false;
    }

    if (answer === 'y' || answer === 'yes') {
      return true;
    }

    if (answer === 'n' || answer === 'no') {
      return false;
    }

    // A real terminal stays open after a bad answer, so re-prompting is safe —
    // but if the stream just closed mid-loop, bail out as EOF.
    if (line.closed === true) {
      console.log('[UKit] Input ended (EOF) — keeping existing files.');
      return false;
    }
    console.log('[UKit] Please answer y/yes or n/no.');
  }
}

export async function pruneDeselectedAdapters({
  projectRoot,
  optionalToolKeys,
  io = { input, output },
  createInterface = readline.createInterface,
}) {
  const retainedManagedPaths = [];
  const retainPaths = (paths) => {
    retainedManagedPaths.push(...paths);
  };
  const installMetaPath = path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json');
  const deselectedKeys = getDeselectedAdapterKeys(optionalToolKeys);
  if (deselectedKeys.length === 0) {
    return { retainedManagedPaths };
  }
  const trackedManagedPathSet = await loadTrackedManagedPathSet(projectRoot);
  if (!trackedManagedPathSet || trackedManagedPathSet.size === 0) {
    return { retainedManagedPaths };
  }

  const existingDeselectedAdapters = [];
  for (const key of deselectedKeys) {
    const adapter = ADAPTER_BY_KEY.get(key);
    if (!adapter) {
      continue;
    }

    const existingManagedPaths = (await getExistingManagedPaths(projectRoot, adapter))
      .filter((relativePath) =>
        [...trackedManagedPathSet].some((trackedPath) => isSameOrDescendantPath(trackedPath, relativePath)),
      );
    if (existingManagedPaths.length > 0) {
      existingDeselectedAdapters.push({ adapter, existingManagedPaths });
    }
  }

  if (existingDeselectedAdapters.length === 0) {
    return { retainedManagedPaths };
  }

  const { input: inputStream, output: outputStream } = io;
  if (!inputStream?.isTTY || !outputStream?.isTTY) {
    const adapterNames = existingDeselectedAdapters.map(({ adapter }) => adapter.label).join(', ');
    retainPaths(existingDeselectedAdapters.flatMap(({ existingManagedPaths }) => existingManagedPaths));
    console.log(
      `[UKit] Deselected adapters with existing files detected (${adapterNames}). Skipping removal in non-interactive mode.`,
    );
    return { retainedManagedPaths: [...new Set(retainedManagedPaths)] };
  }

  const ukitHashes = await loadUkitFileHashes(installMetaPath);
  const line = createInterface({ input: inputStream, output: outputStream });

  try {
    for (const { adapter, existingManagedPaths } of existingDeselectedAdapters) {
      const shouldRemove = await promptYesNo(
        line,
        `[UKit] ${adapter.label} is deselected, but existing files were found. Remove now? (y/N): `,
      );

      if (!shouldRemove) {
        retainPaths(existingManagedPaths);
        continue;
      }

      // C92-G-01: iterate the install.json-tracked subset only. A managed-path
      // name is adapter-owned, not file-owned — an untracked file at a managed
      // path (e.g. `.codex/settings.local.json`, a `mergeStrategy: skip` seed
      // that was never written, so never tracked) is user content, and
      // unlinking it is unrecoverable data loss.
      const untrackedManagedPaths = adapter.managedPaths.filter(
        (relativePath) => !existingManagedPaths.includes(relativePath),
      );
      let removedCount = 0;
      for (const relativePath of existingManagedPaths) {
        const absolutePath = path.join(projectRoot, relativePath);
        await backupOwnerContent(projectRoot, relativePath, ukitHashes);
        const removed = await removeFileOrLinkOnly(absolutePath);
        if (removed) {
          removedCount += 1;
          await removeTrackedPathsFromMetadata({
            installMetaPath,
            projectRoot,
            removeRelativePaths: [relativePath],
          });
        } else if (await pathExists(absolutePath)) {
          console.log(
            `[UKit] Skipping removal of ${relativePath} because it is not a symlink. Remove it manually if intended.`,
          );
          await removeTrackedPathsFromMetadata({
            installMetaPath,
            projectRoot,
            removeRelativePaths: [relativePath],
          });
        }
      }

      for (const relativePath of untrackedManagedPaths) {
        if (await pathExists(path.join(projectRoot, relativePath))) {
          console.log(
            `[UKit] Keeping ${relativePath} — not recorded in install.json, so it is treated as user content.`,
          );
        }
      }

      console.log(`[UKit] Removed ${removedCount} ${adapter.label} path(s).`);
    }
  } finally {
    try {
      line.close();
    } catch {
      // close() is best-effort cleanup — never let it mask the real result.
    }
  }

  return { retainedManagedPaths: [...new Set(retainedManagedPaths)] };
}

export async function runInstall({ packageRoot, projectRoot, packageVersion, argv = [] }) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('Usage: ukit install [options]');
    console.log('');
    console.log('Install/update UKit assets into the current project (default command).');
    console.log('');
    console.log('Options:');
    console.log(`  --tools=<list>     Adapters to enable (default: all). Values: ${TOOLS_FLAG_HELP}`);
    console.log('  --with-codegraph   Enable CodeGraph MCP integration in CLAUDE.md');
    console.log('  --help, -h         Show this help message');
    console.log('');
    console.log('Also auto-installs the official Codex plugin for Claude Code (opt out: UKIT_CODEX_PLUGIN=off).');
    return;
  }

  // parseToolsArg owns only --tools and throws on anything else, so hand it the argv with
  // the flags consumed here (--with-codegraph) already removed — order-dependent parsing
  // used to make the documented `ukit install --with-codegraph` fail 100% of the time.
  const toolsArg = parseToolsArg(argv.filter((arg) => arg !== '--with-codegraph'));
  const selectedOptionalTools = resolveOptionalToolKeys(toolsArg);
  const withCodegraph = argv.includes('--with-codegraph');

  const pruneResult = await pruneDeselectedAdapters({
    projectRoot,
    optionalToolKeys: selectedOptionalTools,
  });

  const selectedAdapterItemIds = toSelectedAdapterItemIds(selectedOptionalTools);
  const pathConfig = buildPathConfig({ packageRoot, projectRoot });

  const result = await runInstallPipeline({
    packageVersion,
    pathConfig,
    dryRun: false,
    selectedAdapterItemIds,
    retainedManagedRelativePaths: pruneResult?.retainedManagedPaths ?? [],
    withCodegraph,
  });

  // TASK-010 (DF2-FR10): provision Documents/UKit Support after mirror
  // sync + config write succeed, before the summary block. The result joins
  // the summary below; any degrade is a WARNING — never an install failure.
  let supportProvision = null;
  try {
    supportProvision = await provisionSupportDir({});
  } catch (error) {
    supportProvision = {
      status: 'degraded',
      reason: error?.message ?? 'provision_failed',
    };
  }

  // Observability storage root: the segment writer's resolveRoot refuses a
  // missing parent, so seed <project>/.ukit/storage/observability/ at install
  // (advisory — never fails install). The recorder creates segments inside.
  try {
    await fs.mkdir(path.join(projectRoot, '.ukit', 'storage', 'observability'), { recursive: true });
  } catch { /* advisory — never fail install */ }
  const { create, update, unchanged, skip } = result.summary;

  console.log(`[UKit] Project: ${result.projectContext.project.name}`);
  console.log(`[UKit] Manifest: ${result.manifest.name} (v${result.manifest.version})`);
  console.log(`[UKit] Detected packs: ${result.stackContext.detectedPacks.join(', ')}`);
  console.log(`[UKit] Tools selected: ${formatSelectedTools(selectedOptionalTools)}`);

  if (create === 0 && update === 0) {
    console.log(`[UKit] Already up to date. (unchanged=${unchanged}, skip=${skip})`);
  } else {
    console.log(
      `[UKit] Summary: create=${create}, update=${update}, unchanged=${unchanged}, skip=${skip} (user files, not overwritten)`,
    );
  }

  // V5-06: a managed file whose existing content was replaced is named, with its backup — never only an aggregate count.
  if (result.replacedManaged?.length) {
    const backupDir = `${path.relative(projectRoot, pathConfig.backupRoot).split(path.sep).join('/')}/`;
    // Owner-edited replacements are always listed in full (never folded into a count); unedited upgrade replacements are summarised.
    const edited = result.replacedManaged.filter((r) => r.ownerEdited).map((r) => r.file);
    const plain = result.replacedManaged.filter((r) => !r.ownerEdited).map((r) => r.file);
    if (edited.length) {
      console.log(
        `[UKit] Replaced managed file(s) you edited, previous content kept in backups: ${edited.join(', ')} — backups under ${backupDir} (restore by copying the .bak back).`,
      );
    }
    if (plain.length) {
      const shown = plain.slice(0, 12);
      console.log(
        `[UKit] Updated managed file(s) you had not edited, previous content kept in backups: ${shown.join(', ')}${plain.length > shown.length ? ` (+${plain.length - shown.length} more)` : ''} — backups under ${backupDir}`,
      );
    }
  }

  // C92-C-02: pruned obsolete managed paths (e.g. a pack skill whose heuristic
  // flipped off) are backed up under .claude/ukit/.ukit/backups before unlink —
  // and the count is reported, never silent.
  if ((result.prune?.removed ?? 0) > 0) {
    console.log(
      `[UKit] Pruned ${result.prune.removed} obsolete managed path(s) — backups under .claude/ukit/.ukit/backups/.`,
    );
  }

  if (result.userLayer) {
    if (result.userLayer.error) {
      console.warn(`[UKit] Warning: user-layer seeding skipped — ${result.userLayer.error}`);
    } else {
      console.log(
        `[UKit] User layer: seeded=${result.userLayer.seeded} kept=${result.userLayer.kept} (${result.userLayer.userRoot})`,
      );
    }
  }
  for (const line of formatCodexAdvisorReport(result.userLayer?.codexAdvisor)) {
    console.log(`[UKit] ${line}`);
  }

  const providerNames = Object.keys(result.providerContext.providers);
  const providerStatus = providerNames
    .map((name) => `${name}=${result.providerContext.providers[name]?.supported ?? 'unknown'}`)
    .join(', ');
  console.log(`[UKit] Providers: ${providerStatus}, all=${result.providerContext.allSupported}`);

  if (supportProvision && supportProvision.status !== 'degraded') {
    console.log(`[UKit] Support folder: ${supportProvision.dir}`);
  } else {
    console.warn(`[UKit] Support folder: deferred (${supportProvision?.reason ?? 'unknown'})`);
  }
  for (const line of formatRepairReport(result.hookRepair ?? { removals: [], files: [] })) {
    console.log(`[UKit] ${line}`);
  }
  for (const line of formatStopRetirementReport(result.stopRetirement ?? { removals: [], files: [] })) {
    console.log(`[UKit] ${line}`);
  }

  for (const line of formatGatewayResilienceReport(result.gatewayResilience ?? { customGateway: false })) {
    console.log(`[UKit] ${line}`);
  }

  for (const line of formatContextWindowReport(result.contextWindow)) {
    console.log(`[UKit] ${line}`);
  }
  for (const line of formatCodexDocLimitReport(result.contextWindow?.codexDoc)) {
    console.log(`[UKit] ${line}`);
  }

  if (result.codexPlugin) {
    for (const line of formatCodexPluginReport(result.codexPlugin)) {
      console.log(`[UKit] ${line}`);
    }
  }

  // Keep ~/.ukit/storage/gatewayDecision.json complete (embedding model/dimension keys added
  // with defaults; existing values untouched).
  try {
    const gw = await ensureGatewayDecisionFile({});
    if (gw.changed && gw.added?.length) console.log(`[UKit] gatewayDecision.json: added ${gw.added.join(', ')}`);
    if (gw.reason === 'unreadable') console.warn('[UKit] gatewayDecision.json is unreadable or not a JSON object; left untouched (fix or remove it, then rerun).');
  } catch { /* advisory */ }

  // Decision-lane credential check: warn (bold red) when no dedicated key is
  // configured. Resolution: env UKIT_DECISION_API_KEY →
  // ~/.ukit/storage/gatewayDecision.json → config.json decisionGateway. Claude
  // credentials are never used for this lane. Tell the user exactly how to set it.
  try {
    const decisionKey = await resolveDecisionApiKey({ projectRoot });
    const decisionBase = resolveDecisionBaseUrl({});
    const R = '[1;31m';
    const X = '[0m';
    if (!decisionKey?.value) {
      console.warn(`${R}[UKit] WARNING — decision lane (unic-decision) has NO API key configured.${X}`);
      console.warn(`${R}[UKit] The typed-decision features will report 'unavailable' and fall back to deterministic rules (no request is sent; Claude credentials are never reused).${X}`);
      console.warn(`${R}[UKit] Set it with:  ukit decision --base-url https://openai.unicjsc.com --key <YOUR_KEY>${X}`);
      console.warn(`${R}[UKit] Or edit ~/.ukit/storage/gatewayDecision.json -> UKIT_DECISION_API_KEY, or export UKIT_DECISION_API_KEY=<key>.${X}`);
    } else {
      console.log(`[UKit] Decision lane: key configured (${decisionKey.source}) at ${decisionBase.baseUrl}.`);
    }
  } catch {
    // advisory only — never fail install on the check
  }

  // 3.6.x managed a Full REA engine under ~/.ukit/providers/rea. Lean Intelligence replaced it;
  // remove only the UKit-created copy (marker-checked, never symlinks). Test runs never touch HOME.
  if (!process.env.VITEST && process.env.UKIT_KEEP_LEGACY_REA !== '1') {
    try {
      const { removeLegacyRea, formatLegacyReaResult } = await import('../../core/legacyReaCleanup.js');
      const line = formatLegacyReaResult(await removeLegacyRea());
      if (line) console.log(line);
    } catch {
      // non-fatal
    }
  }


  const docsLabels = [
    'docs/PROJECT.md',
    'docs/MEMORY.md',
    'docs/AI_HANDOFF/ACTIVE.md',
    'docs/WORKLOG.md',
  ];

  const docsPaths = docsLabels.map((label) => path.join(projectRoot, ...label.split('/')));
  const missingDocs = [];
  for (let i = 0; i < docsPaths.length; i++) {
    if (!(await pathExists(docsPaths[i]))) {
      missingDocs.push(docsLabels[i]);
    }
  }

  if (missingDocs.length > 0) {
    console.log(`[UKit] Missing docs — fill these in before first use: ${missingDocs.join(', ')}`);
  } else {
    console.log('[UKit] Docs baseline ready: docs/PROJECT.md, docs/MEMORY.md, docs/AI_HANDOFF/, docs/WORKLOG.md');
    console.log('[UKit] Fill them once with real project context for the best results.');
  }

  let indexSummary;
  try {
    indexSummary = await buildCodeIndex({ rootDir: projectRoot });
    await buildDerivedIndexArtifacts(projectRoot);
  } catch (error) {
    console.log('[UKit] Install files synced, but source index build failed.');
    console.log('[UKit] Fix the repo state, then rerun `ukit install` so the AI can index source code first.');
    throw error;
  }

  console.log(
    `[UKit] Index cache ready: files=${indexSummary.fileCount}, symbols=${indexSummary.symbolCount}, cache=${indexSummary.indexDir}`,
  );

  try {
    const hookResult = await installIndexRefreshHooks({ projectRoot });
    console.log(
      `[UKit] Index auto-refresh hooks: installed=${hookResult.installed}, unchanged=${hookResult.unchanged}`,
    );
    if (hookResult.skipped) console.log(`[UKit] skipped=${hookResult.skipped}: an existing hook is not a shell script, so it was left alone.`);
  } catch (error) {
    console.log(
      `[UKit] Index auto-refresh hooks skipped: ${error?.message ?? String(error)}`,
    );
  }

  // 3.5.38: the vector store is built detached so install never waits on the endpoint. Sending file
  // descriptors off-machine needs a per-repo opt-in (see embedOptedIn in semanticLane.js).
  const embed = spawnBackgroundEmbed({ rootDir: projectRoot });
  if (embed.started) {
    console.log(`[UKit] Semantic vectors: background build started via ${embed.source} (log: .cache/index/embed.log)`);
  } else if (embed.reason === 'not-opted-in') {
    console.log(`[UKit] Semantic vectors available via ${embed.source} but not enabled for this repo: run \`node .claude/ukit/index/embed-index.mjs\` once, or set index.semanticEmbed true in .ukit/storage/config.json`);
  }

  // 3.5.1: archive pre-existing content-free episodes (backup first, never
  // deleted, idempotent). Advisory — never fails install; not run from hooks.
  try {
    const archived = await archiveLegacyEpisodes(projectRoot);
    if (archived.archived > 0) {
      console.log(`[UKit] Memory: archived ${archived.archived} content-free episode(s) -> ${path.relative(projectRoot, archived.archivePath)} (backup: ${archived.backupDir})`);
    }
  } catch (error) {
    console.log(`[UKit] Memory episode archive skipped: ${error?.message ?? String(error)}`);
  }

  console.log('[UKit] Install completed.');
  console.log('[UKit] Team rule: remember only `ukit install`.');
  console.log(
    '[UKit] Next: if this is the first install, fill the docs baseline once. Then open your AI tool and give a natural-language task.',
  );
}
