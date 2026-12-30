import os from 'node:os';
import path from 'node:path';
import { buildPathConfig } from '../../core/paths.js';
import { runInstallPipeline } from '../../core/runInstallPipeline.js';
import { summarizeDiff } from '../../core/report.js';
import { ADAPTER_BY_KEY, DEFAULT_OPTIONAL_TOOL_KEYS, parseToolsArg, resolveOptionalToolKeys, toSelectedAdapterItemIds, formatSelectedTools } from '../adapters.js';

export async function runDiff({ packageRoot, projectRoot, packageVersion, argv = [], homeDir = os.homedir() }) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('Usage: ukit diff [options]');
    console.log('');
    console.log('Preview install actions without writing any files.');
    console.log('');
    console.log('Options:');
    console.log('  --tools=<list>  Adapters to include (default: all). Same as install.');
    console.log('  --help, -h      Show this help message');
    return;
  }

  const toolsArg = parseToolsArg(argv.filter((arg) => arg !== '--with-codegraph'));
  const selectedOptionalTools = resolveOptionalToolKeys(toolsArg);
  const selectedAdapterItemIds = toSelectedAdapterItemIds(selectedOptionalTools);
  const withCodegraph = argv.includes('--with-codegraph');

  const pathConfig = buildPathConfig({ packageRoot, projectRoot });

  const result = await runInstallPipeline({
    packageVersion,
    pathConfig,
    dryRun: true,
    selectedAdapterItemIds,
    // Install asks before it removes a deselected adapter, so those are not announced as removals.
    retainedManagedRelativePaths: DEFAULT_OPTIONAL_TOOL_KEYS
      .filter((key) => !selectedOptionalTools.includes(key))
      .flatMap((key) => ADAPTER_BY_KEY.get(key).managedPaths),
    withCodegraph,
    homeDir,
  });

  console.log('[UKit] Diff preview:');
  console.log(`[UKit] Manifest: ${result.manifest.name}`);
  console.log(`[UKit] Tools selected: ${formatSelectedTools(selectedOptionalTools)}`);
  console.log(`[UKit] Detected packs: ${result.stackContext.detectedPacks.join(', ')}`);

  for (const row of result.rows) {
    // User-layer rows live under ~/.ukit — outside projectRoot — so a relative
    // path would be a noisy ../../… chain; print the absolute target instead.
    const displayPath = row.layer === 'user' ? row.targetPath : path.relative(projectRoot, row.targetPath);
    console.log(`- [${row.action}] ${row.id} -> ${displayPath}`);
  }

  for (const removed of result.prune.paths) {
    console.log(`- [remove] obsolete -> ${removed}`);
  }

  const removeCount = result.prune.paths.length;
  console.log(
    `[UKit] Summary: create=${result.summary.create}, update=${result.summary.update}, unchanged=${result.summary.unchanged}, skip=${result.summary.skip}${removeCount ? `, remove=${removeCount}` : ''}`,
  );
  // The summary above counts the project rows only; the ~/.ukit rows listed above get their own count,
  // so a listed user-layer create/update is never hidden behind "create=0, update=0".
  const userRows = result.rows.filter((row) => row.layer === 'user');
  if (userRows.length > 0) {
    const userSummary = summarizeDiff(userRows);
    console.log(
      `[UKit] User layer${result.userLayer?.userRoot ? ` (${result.userLayer.userRoot})` : ''}: create=${userSummary.create}, update=${userSummary.update}, unchanged=${userSummary.unchanged}, skip=${userSummary.skip}`,
    );
  }
  const providerNames = Object.keys(result.providerContext.providers);
  const providerStatus = providerNames
    .map((name) => `${name}=${result.providerContext.providers[name].supported}`)
    .join(', ');
  console.log(
    `[UKit] Providers: ${providerStatus}, all=${result.providerContext.allSupported}`,
  );
}
