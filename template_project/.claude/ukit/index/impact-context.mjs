#!/usr/bin/env node
import path from 'node:path';
import * as indexCore from './lib/index-core.mjs';
import { splitPathList } from './lib/kit.mjs';

const {
  buildCodeIndex,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  getIndexArtifactGeneratedAt,
  isIndexStale,
} = indexCore;

const resolveImpactContext = typeof indexCore.resolveImpactContext === 'function'
  ? indexCore.resolveImpactContext
  : null;
const formatImpactConfidenceSummary = typeof indexCore.formatImpactConfidenceSummary === 'function'
  ? indexCore.formatImpactConfidenceSummary
  : null;

const CALLEE_CAP = 5;
const CALLER_CAP = 5;
const MIRROR_CAP = 3;
const TEST_CAP = 4;
const VERIFY_CAP = 3;

async function main() {
  const args = process.argv.slice(2);
  const rootDir = getRootDir(args);
  const changedFiles = unique(splitPathList(readFlagValue(args, '--changed'), rootDir).map((file) => file.replace(/^\.\//, '')));
  const changedSymbols = parseCsv(readFlagValue(args, '--symbol'));

  if (changedFiles.length === 0) {
    console.error('Usage: node .claude/ukit/index/impact-context.mjs --changed <file[,file]> [--symbol <name[,name]>] [--root <dir>]');
    process.exitCode = 1;
    return;
  }

  let impact = null;
  try {
    await ensureFreshIndex(rootDir);
    impact = resolveImpactContext
      ? await resolveImpactContext({ rootDir, changedFiles, changedSymbols })
      : {
          changedFiles,
          changedSymbols,
          riskLabels: [],
          callees: [],
          callers: [],
          importers: [],
          mirrorCounterparts: [],
          relatedTests: [],
          recommendedTestFiles: [],
        };
  } catch (error) {
    // Index missing, rebuild failed, or lock timed out — answer from source
    // with a bounded search instead of exiting 1.
    const answered = await runFallbackSearch(rootDir, changedFiles, changedSymbols);
    if (!answered) {
      throw error;
    }
    return;
  }

  await printCompact(impact, rootDir);

  if ((impact.unverifiedImpact ?? []).length > 0) {
    console.log(`unverified-impact: ${impact.unverifiedImpact.slice(0, CALLER_CAP).join(', ')}`);
    console.log('note: name-only matches without import proof — verify before acting');
  }
  const truncated = impact.truncated ?? {};
  const truncatedParts = Object.entries(truncated).filter(([, count]) => count > 0).map(([key, count]) => `${key}:+${count}`);
  if (truncatedParts.length > 0) {
    console.log(`truncated: ${truncatedParts.join(', ')}`);
  }

  if (formatImpactConfidenceSummary) {
    console.log('');
    console.log(formatImpactConfidenceSummary(impact));
  }
}

// Bounded source search over the changed file basenames and symbol names.
// Returns true when it produced output; false when the fallback itself is
// unavailable so the original index error can surface.
async function runFallbackSearch(rootDir, changedFiles, changedSymbols) {
  if (typeof indexCore.boundedSourceSearch !== 'function') {
    return false;
  }
  const queries = [
    ...changedFiles.map((filePath) => String(filePath).split('/').pop().replace(/\.[^.]+$/, '')),
    ...changedSymbols,
  ].filter(Boolean).slice(0, 4);
  try {
    console.log('source: fallback-search');
    let printed = 0;
    for (const searchQuery of queries) {
      const rows = await indexCore.boundedSourceSearch({ rootDir, query: searchQuery, limit: 5 });
      console.log(`[ukit:impact:fallback] ${rows.length} source matches for: ${searchQuery}`);
      for (const row of rows) {
        console.log(`  ${row.filePath}${row.line ? `:${row.line}` : ''}`);
      }
      if (rows.truncated?.length) {
        console.log(`[ukit:impact:fallback] search truncated (${rows.truncated.join(',')}) — NOT exhaustive`);
      }
      printed += rows.length;
    }
    if (printed === 0) {
      console.log('[ukit:impact:fallback] no source matches — verify changed files manually');
    }
    return true;
  } catch (fallbackError) {
    console.error(`fallback-search failed: ${fallbackError && fallbackError.message ? fallbackError.message : fallbackError}`);
    return false;
  }
}

async function ensureFreshIndex(rootDir) {
  if (typeof indexCore.ensureIndexFresh === 'function') {
    return indexCore.ensureIndexFresh({ rootDir });
  }
  const lastRefreshMs = await getIndexArtifactGeneratedAt({ rootDir });
  const stale = lastRefreshMs === null
    ? true
    : typeof indexCore.isIndexStale === 'function'
      ? await indexCore.isIndexStale({
          rootDir,
          maxAgeMs: DEFAULT_INDEX_CACHE_MAX_AGE_MS,
          now: Date.now(),
          generatedAtMs: lastRefreshMs,
        })
      : (Date.now() - lastRefreshMs) > DEFAULT_INDEX_CACHE_MAX_AGE_MS;
  if (!stale) return;
  await buildCodeIndex({ rootDir });
}

async function printCompact(impact, rootDir) {
  const changed = (impact.changedFiles ?? []).slice(0, 5).join(', ');
  const symbols = (impact.changedSymbols ?? []).slice(0, 5).join(', ');
  const risk = (impact.riskLabels ?? []).slice(0, 5).join(', ');
  const callees = unique((impact.callees ?? []).map((entry) => entry?.symbol).filter(Boolean)).slice(0, CALLEE_CAP).join(', ');
  const callers = unique((impact.callers ?? []).map((entry) => entry?.filePath).filter(Boolean)).slice(0, CALLER_CAP).join(', ');
  const mirrors = unique((impact.mirrorCounterparts ?? []).map((entry) => entry?.filePath).filter(Boolean)).slice(0, MIRROR_CAP).join(', ');
  const tests = (impact.recommendedTestFiles ?? impact.relatedTests ?? []).slice(0, TEST_CAP);
  const commands = typeof indexCore.buildTestCommand === 'function'
    ? await Promise.all(tests.slice(0, VERIFY_CAP).map((testFile) => indexCore.buildTestCommand(rootDir, testFile)))
    : [];
  const verify = commands.filter(Boolean).join(' | ');

  console.log('[ukit:impact]');
  console.log(`changed: ${changed || '(none)'}`);
  if (symbols) console.log(`symbols: ${symbols}`);
  if (risk) console.log(`risk: ${risk}`);
  if (callees) console.log(`callees: ${callees}`);
  if (callers) console.log(`callers: ${callers}`);
  if (mirrors) console.log(`mirrors: ${mirrors}`);
  if (tests.length > 0) console.log(`related-tests: ${tests.join(', ')}`);
  if (verify) console.log(`verify: ${verify}`);
}

function parseCsv(value) {
  return unique(
    String(value ?? '')
      .split(',')
      .map((entry) => entry.trim().replace(/^\.\//, ''))
      .filter(Boolean),
  );
}

function unique(values = []) {
  return [...new Set(values)];
}

function readFlagValue(args, flag) {
  const eq = args.find((arg) => arg.startsWith(`${flag}=`));
  if (eq !== undefined) return eq.slice(flag.length + 1) || null;
  const index = args.indexOf(flag);
  if (index === -1) return null;
  const value = args[index + 1];
  return value && !value.startsWith('--') ? value : null;
}

function getRootDir(args) {
  const explicitRoot = readFlagValue(args, '--root');
  return path.resolve(explicitRoot || process.cwd());
}

try {
  await main();
} catch (error) {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
}
