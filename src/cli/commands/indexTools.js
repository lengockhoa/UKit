import {
  buildCodeIndex,
  isIndexStale,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  getIndexArtifactGeneratedAt,
} from '../../index/buildIndex.js';
import { queryCodeIndex } from '../../index/queryIndex.js';
import { triageBug } from '../../bug/triageBug.js';
import { installIndexRefreshHooks, removeIndexRefreshHooks } from '../../index/gitHooks.js';
import { parseIndexArgs, QUERY_FLAG_DEFINITIONS, TRIAGE_FLAG_DEFINITIONS } from './indexArgs.js';

const HELP_FLAGS = new Set(['--help', '-h', 'help']);

export async function runIndexTools({ projectRoot, argv = [] }) {
  const [subcommandRaw, ...rest] = argv;
  const subcommand = (subcommandRaw ?? '').toLowerCase();

  if (!subcommand || HELP_FLAGS.has(subcommand)) {
    printIndexHelp();
    return;
  }

  if (subcommand === 'build' || subcommand === 'refresh') {
    const summary = await buildCodeIndex({ rootDir: projectRoot });
    const label = subcommand === 'build' ? 'build' : 'refresh';
    console.log(`[UKit] Index ${label} completed.`);
    console.log(`[UKit] files=${summary.fileCount}, symbols=${summary.symbolCount}, imports=${summary.importCount}`);
    console.log(`[UKit] tests-map=${summary.testsMapCount}, hotspots=${summary.hotspotCount}`);
    console.log(`[UKit] parsed=${summary.parsedCodeFileCount}, reused=${summary.reusedCodeFileCount}`);
    console.log(`[UKit] cache=${summary.indexDir}`);
    return;
  }

  if (subcommand === 'query') {
    const { tokens, flags } = parseIndexArgs(rest, QUERY_FLAG_DEFINITIONS);
    const query = tokens.join(' ').trim();
    if (!query) {
      throw new Error('Missing query. Usage: ukit index query "<error|symbol|path>"');
    }

    await refreshIndexIfStale(projectRoot);

    const limitArg = flags.get('--limit');
    const limit = Number.parseInt(limitArg ?? '5', 10);
    const results = await queryCodeIndex({
      rootDir: projectRoot,
      query,
      limit: Number.isNaN(limit) ? 5 : limit,
    });

    if (results.length === 0) {
      console.log('[UKit] No index matches found.');
      return;
    }

    console.log(`[UKit] Index query top ${results.length} for: ${query}`);
    for (const [idx, item] of results.entries()) {
      console.log(`${idx + 1}. ${item.filePath} (score=${item.score})`);
      if ((item.tests ?? []).length > 0) {
        console.log(`   tests: ${item.tests.slice(0, 2).join(', ')}`);
      }
      if ((item.reasons ?? []).length > 0) {
        console.log(`   reasons: ${item.reasons.join(', ')}`);
      }
    }
    return;
  }

  if (subcommand === 'triage') {
    const { tokens: signatureTokens } = parseIndexArgs(rest, TRIAGE_FLAG_DEFINITIONS);
    const signature = signatureTokens.join(' ').trim();
    if (!signature) {
      throw new Error('Missing signature. Usage: ukit index triage "<error signature>"');
    }

    await refreshIndexIfStale(projectRoot);

    const result = await triageBug({ rootDir: projectRoot, signature });
    console.log('[UKit] Bug triage result:');
    console.log(`lane: ${result.lane}`);
    console.log(`confidence: ${result.confidence.toFixed(2)}`);
    console.log(`suspects: ${result.suspectFiles.join(', ') || 'none'}`);
    console.log(`test: ${result.recommendedTestCommand}`);
    return;
  }

  if (subcommand === 'hooks') {
    const action = (rest[0] ?? 'install').toLowerCase();
    if (action === 'help' || action === '--help' || action === '-h') {
      printIndexHooksHelp();
      return;
    }

    if (action === 'install') {
      const result = await installIndexRefreshHooks({ projectRoot });
      console.log('[UKit] Installed index auto-refresh git hooks.');
      console.log(`[UKit] installed=${result.installed}, unchanged=${result.unchanged}`);
      return;
    }

    if (action === 'remove' || action === 'uninstall') {
      const result = await removeIndexRefreshHooks({ projectRoot });
      console.log('[UKit] Removed index auto-refresh git hooks.');
      console.log(`[UKit] removed=${result.removed}, unchanged=${result.unchanged}`);
      return;
    }

    throw new Error(`Unknown hooks action: ${action}. Use "ukit index hooks help".`);
  }

  throw new Error(`Unknown index subcommand: ${subcommand}. Run "ukit index help".`);
}

export function printIndexHelp() {
  console.log('UKit Index Commands');
  console.log('Usage: ukit index <build|refresh|query|triage> [args]');
  console.log('');
  console.log('Subcommands:');
  console.log('  build                 Build codebase index cache');
  console.log('  refresh               Refresh index cache (incremental hint accepted)');
  console.log('  query "<query>"       Search indexed files/symbols/imports');
  console.log('  triage "<signature>"  Suggest fast/deep lane + suspect files');
  console.log('  hooks [install|remove]  Manage git-hook auto-refresh');
  console.log('');
  console.log('Aliases:');
  console.log('  ukit build index      Equivalent to "ukit index build"');
}

function printIndexHooksHelp() {
  console.log('UKit Index Hook Commands');
  console.log('Usage: ukit index hooks [install|remove]');
  console.log('');
  console.log('Examples:');
  console.log('  ukit index hooks install');
  console.log('  ukit index hooks remove');
}

async function refreshIndexIfStale(rootDir) {
  const stale = await isIndexStale({
    rootDir,
    maxAgeMs: DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  });

  if (!stale) {
    return false;
  }

  const lastRefreshMs = await getIndexArtifactGeneratedAt({ rootDir });
  await buildCodeIndex({ rootDir });

  if (lastRefreshMs !== null) {
    console.log(`[UKit] stale index refreshed (last=${new Date(lastRefreshMs).toISOString()})`);
  } else {
    console.log('[UKit] stale index refreshed (no previous cache timestamp)');
  }

  return true;
}
