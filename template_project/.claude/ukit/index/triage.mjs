#!/usr/bin/env node
import path from 'node:path';
import * as indexCore from './lib/index-core.mjs';
import {
  DEFAULT_RECENT_CACHE_MAX_ENTRIES,
  readRecentCacheEntry,
  writeRecentCacheEntry,
} from './cache-utils.mjs';
import { buildCompactMachineKey, collectPositionalArgs, getRootDir } from './lib/kit.mjs';
import { ensureFreshIndex } from './lib/context-cli.mjs';

const {
  triageBug,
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
  console.log(`test: ${result.recommendedTestCommand ?? 'none (package.json has only the npm init test placeholder)'}`);
}

catch (error) {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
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

