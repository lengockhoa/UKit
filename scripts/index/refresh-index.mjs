#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  buildCodeIndex,
  isIndexStale,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
} from '../../src/index/buildIndex.js';

const args = process.argv.slice(2);
const rootArg = readFlagValue(args, '--root');
const rootDir = rootArg ? path.resolve(rootArg) : process.cwd();

const changedArg = readFlagValue(args, '--changed');
const changedFiles = changedArg
  ? changedArg.split(',').map((item) => item.trim()).filter(Boolean)
  : [];

const force = readBooleanFlag(args, '--force');
const lastRefreshMs = await getLastRefreshTime(rootDir);
const stale = force
  ? true
  : await isIndexStale({ rootDir, maxAgeMs: DEFAULT_INDEX_CACHE_MAX_AGE_MS });

if (!stale) {
  console.log('[index:refresh] skipped (cache fresh)');
  if (lastRefreshMs !== null) {
    console.log(`lastRefresh: ${new Date(lastRefreshMs).toISOString()}`);
  }
  if (changedFiles.length > 0) {
    console.log(`changed-files-hint: ${changedFiles.join(', ')}`);
  }
  console.log(`root: ${rootDir}`);
} else {
  const summary = await buildCodeIndex({ rootDir });

  console.log('[index:refresh] completed');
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

function readFlagValue(argv, flag) {
  const exact = argv.indexOf(flag);
  if (exact >= 0 && argv[exact + 1]) {
    return argv[exact + 1];
  }

  const withEquals = argv.find((item) => item.startsWith(`${flag}=`));
  if (withEquals) {
    return withEquals.slice(flag.length + 1);
  }

  return null;
}

function readBooleanFlag(argv, flag) {
  return argv.includes(flag);
}

async function getLastRefreshTime(rootDir) {
  const filesPath = path.join(rootDir, '.cache', 'index', 'files.json');

  try {
    const raw = await fs.readFile(filesPath, 'utf8');
    const artifact = JSON.parse(raw);
    const generatedAtRaw = String(artifact?.generatedAt ?? '').trim();
    if (!generatedAtRaw) {
      return null;
    }
    const generatedAtMs = Date.parse(generatedAtRaw);
    return Number.isNaN(generatedAtMs) ? null : generatedAtMs;
  } catch {
    return null;
  }
}
