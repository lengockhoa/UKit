#!/usr/bin/env node
import path from 'node:path';
import crypto from 'node:crypto';
import * as indexCore from './lib/index-core.mjs';
import {
  DEFAULT_RECENT_CACHE_MAX_ENTRIES,
  readRecentCacheEntry,
  writeRecentCacheEntry,
} from './cache-utils.mjs';

const {
  triageBug,
  buildCodeIndex,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  getIndexArtifactGeneratedAt,
} = indexCore;

const args = process.argv.slice(2);
const rootDir = getRootDir(args);
const signature = collectPositionalArgs(args, ['--root']);

if (!signature) {
  console.error('Usage: node .claude/ukit/index/triage.mjs "<error signature>"');
  process.exitCode = 1;
} else try {
  const indexGeneratedAtMs = await ensureFreshIndex({ rootDir, logPrefix: 'bug:triage' });
  const cachePath = path.join(rootDir, '.claude', 'ukit', 'triage-cache.json');
  const requestKey = buildTriageRequestKey({
    indexGeneratedAtMs,
    signature,
  });
  const hit = await readRecentCacheEntry(cachePath, requestKey, {
    maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    touch: true,
  });
  // A cargo recommendation also depends on Cargo.lock / rust-toolchain / manifests, which are outside this key:
  // never reuse a cached cargo command — recompute it (and overwrite the entry) so it follows those inputs.
  const cached = /^cargo\b/.test(String(hit?.result?.recommendedTestCommand ?? '')) ? null : hit;
  const result = cached?.result
    ?? await triageBug({ rootDir, signature });

  if (!cached) {
    await writeRecentCacheEntry(cachePath, {
      requestKey,
      updatedAt: Date.now(),
      result,
    }, {
      maxEntries: DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    });
  }

  console.log('[ukit:bug:triage]');
  console.log(`lane: ${result.lane}`);
  console.log(`confidence: ${result.confidence.toFixed(2)}`);
  console.log(`signature: ${result.signature}`);
  console.log(`suspects: ${result.suspectFiles.join(', ') || 'none'}`);
  console.log(`analogs: ${result.analogFiles.join(', ') || 'none'}`);
  console.log(`test: ${result.recommendedTestCommand}`);
}

catch (error) {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
}

async function ensureFreshIndex({ rootDir, logPrefix }) {
  if (typeof indexCore.ensureIndexFresh === 'function') {
    return indexCore.ensureIndexFresh({ rootDir, logPrefix });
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
  if (!stale) return lastRefreshMs;
  const summary = await buildCodeIndex({ rootDir });
  // Prefer the build's own generatedAtMs; only re-read when the stubbed
  // build didn't report one (keeps generatedAt call count at 1).
  return Number.isFinite(summary?.generatedAtMs)
    ? summary.generatedAtMs
    : getIndexArtifactGeneratedAt({ rootDir });
}

function buildTriageRequestKey({
  indexGeneratedAtMs = null,
  signature = '',
} = {}) {
  return buildCompactMachineKey('triage-v1', {
    indexGeneratedAtMs,
    signature: String(signature || '').trim(),
  });
}

function buildCompactMachineKey(prefix, payload) {
  return `${prefix}:${stableMachineDigest(payload)}`;
}

function stableMachineDigest(payload) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('base64url');
}

function getRootDir(argv) {
  const value = readFlagValue(argv, '--root');
  return value ? path.resolve(value) : process.cwd();
}

function readFlagValue(argv, flag) {
  const exact = argv.indexOf(flag);
  if (exact >= 0 && argv[exact + 1] && !argv[exact + 1].startsWith('--')) return argv[exact + 1];
  const withEquals = argv.find((item) => item.startsWith(`${flag}=`));
  return withEquals ? withEquals.slice(flag.length + 1) : null;
}

function collectPositionalArgs(argv, flagsWithValues = []) {
  return argv
    .filter((arg, index) => !isFlagOrValue(argv, index, flagsWithValues))
    .join(' ')
    .trim();
}

function isFlagOrValue(argv, index, flagsWithValues = []) {
  const arg = argv[index];
  if (!arg.startsWith('--')) {
    const prev = argv[index - 1];
    return Boolean(prev && flagsWithValues.includes(prev));
  }
  // An error signature may itself start with `--` (e.g. "--max-old-space-size
  // exceeded"); a real flag is `--name` or `--name=value`, nothing else.
  return /^--[\w-]*(=|$)/.test(arg);
}
