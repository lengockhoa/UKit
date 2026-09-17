#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  buildCodeIndex,
  inspectIndexStaleness,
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

if (changedFiles.length > 0 && !force) {
  // Hints carry the change set, so no staleness enumeration is needed:
  // buildCodeIndex merges the hinted paths into the existing artifacts and
  // falls back to the bounded full discovery path on its own when the hints
  // are unsafe or the previous artifacts cannot be merged (TASK-023).
  const summary = await buildCodeIndex({ rootDir, changedFiles });

  console.log('[index:refresh] completed');
  console.log(`mode: ${summary.mode}`);
  if (lastRefreshMs !== null) {
    console.log(`lastRefreshBefore: ${new Date(lastRefreshMs).toISOString()}`);
  }
  console.log(`changed-files-hint: ${changedFiles.join(', ')}`);
  console.log(`root: ${rootDir}`);
  console.log(`files: ${summary.fileCount}`);
  console.log(`parsed: ${summary.parsedCodeFileCount}`);
  console.log(`reused: ${summary.reusedCodeFileCount}`);
  if (summary.removedFiles.length > 0) {
    console.log(`removed: ${summary.removedFiles.length}`);
  }
  console.log(`indexDir: ${summary.indexDir}`);
} else {
  const staleness = force
    ? null
    : await inspectIndexStaleness({ rootDir, maxAgeMs: DEFAULT_INDEX_CACHE_MAX_AGE_MS });
  const stale = force || staleness.stale;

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
    // Reuse the staleness check's discovery snapshot: one enumeration per refresh.
    const summary = await buildCodeIndex({
      rootDir,
      discoverySnapshot: staleness ? staleness.snapshot : null,
    });

    console.log('[index:refresh] completed');
    console.log(`mode: ${summary.mode}`);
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
