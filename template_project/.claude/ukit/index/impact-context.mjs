#!/usr/bin/env node
import path from 'node:path';
import * as indexCore from './lib/index-core.mjs';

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
  const changedFiles = parseCsv(readFlagValue(args, '--changed'));
  const changedSymbols = parseCsv(readFlagValue(args, '--symbol'));

  if (changedFiles.length === 0) {
    console.error('Usage: node .claude/ukit/index/impact-context.mjs --changed <file[,file]> [--symbol <name[,name]>] [--root <dir>]');
    process.exitCode = 1;
    return;
  }

  await ensureFreshIndex(rootDir);

  const impact = resolveImpactContext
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

  printCompact(impact);

  if (formatImpactConfidenceSummary) {
    console.log('');
    console.log(formatImpactConfidenceSummary(impact));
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

function printCompact(impact) {
  const changed = (impact.changedFiles ?? []).slice(0, 5).join(', ');
  const symbols = (impact.changedSymbols ?? []).slice(0, 5).join(', ');
  const risk = (impact.riskLabels ?? []).slice(0, 5).join(', ');
  const callees = unique((impact.callees ?? []).map((entry) => entry?.symbol).filter(Boolean)).slice(0, CALLEE_CAP).join(', ');
  const callers = unique((impact.callers ?? []).map((entry) => entry?.filePath).filter(Boolean)).slice(0, CALLER_CAP).join(', ');
  const mirrors = unique((impact.mirrorCounterparts ?? []).map((entry) => entry?.filePath).filter(Boolean)).slice(0, MIRROR_CAP).join(', ');
  const tests = (impact.recommendedTestFiles ?? impact.relatedTests ?? []).slice(0, TEST_CAP);
  const verify = tests.slice(0, VERIFY_CAP).map((testFile) => `yarn test ${testFile}`).join(' | ');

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
  const index = args.indexOf(flag);
  if (index === -1) return null;
  return args[index + 1] ?? null;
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
