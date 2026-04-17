#!/usr/bin/env node
import path from 'node:path';
import {
  buildCodeIndex,
  isIndexStale,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  getIndexArtifactGeneratedAt,
} from './lib/index-core.mjs';

const args = process.argv.slice(2);
const rootDir = getRootDir(args);
const changedArg = readFlagValue(args, '--changed');
const changedFiles = changedArg ? changedArg.split(',').map((x) => x.trim()).filter(Boolean) : [];
const force = args.includes('--force');

const lastRefreshMs = await getIndexArtifactGeneratedAt({ rootDir });
const stale = force
  ? true
  : await isIndexStale({ rootDir, maxAgeMs: DEFAULT_INDEX_CACHE_MAX_AGE_MS, generatedAtMs: lastRefreshMs });

if (!stale) {
  console.log('[ukit:index:refresh] skipped (cache fresh)');
  if (lastRefreshMs !== null) {
    console.log(`lastRefresh: ${new Date(lastRefreshMs).toISOString()}`);
  }
  if (changedFiles.length > 0) {
    console.log(`changed-files-hint: ${changedFiles.join(', ')}`);
  }
  console.log(`root: ${rootDir}`);
} else {
  const summary = await buildCodeIndex({ rootDir });

  console.log('[ukit:index:refresh] completed');
  if (lastRefreshMs !== null) {
    console.log(`lastRefreshBefore: ${new Date(lastRefreshMs).toISOString()}`);
  }
  if (changedFiles.length > 0) {
    console.log(`changed-files-hint: ${changedFiles.join(', ')}`);
  }
  console.log(`root: ${rootDir}`);
  console.log(`files: ${summary.fileCount}`);
  console.log(`parsed: ${summary.parsedCodeFileCount}`);
  console.log(`reused: ${summary.reusedCodeFileCount}`);
  console.log(`indexDir: ${summary.indexDir}`);
}

function getRootDir(argv) {
  const value = readFlagValue(argv, '--root');
  return value ? path.resolve(value) : process.cwd();
}

function readFlagValue(argv, flag) {
  const exact = argv.indexOf(flag);
  if (exact >= 0 && argv[exact + 1]) return argv[exact + 1];
  const withEquals = argv.find((item) => item.startsWith(`${flag}=`));
  return withEquals ? withEquals.slice(flag.length + 1) : null;
}
