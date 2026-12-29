#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  buildCodeIndex,
  inspectIndexStaleness,
  mapLimit,
  INDEX_IO_CONCURRENCY,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
} from '../../src/index/buildIndex.js';
import { splitPathList } from '../../template_project/.claude/ukit/index/lib/kit.mjs';

async function main() {
  const args = process.argv.slice(2);
  const { value: rootArg, args: afterRootArgs } = extractFlagValue(args, '--root');
  const { value: changedArg, args: remainingArgs } = extractFlagValue(afterRootArgs, '--changed');
  const force = remainingArgs.includes('--force');
  const unexpected = remainingArgs.filter((arg) => arg !== '--force');
  if (unexpected.length > 0) {
    throw new Error(`unexpected argument: ${unexpected[0]}`);
  }

  const rootDir = rootArg ? path.resolve(rootArg) : process.cwd();
  const hintedFiles = splitPathList(changedArg, rootDir);

  // Hints that exist but cannot be read would be silently dropped by the parse
  // worker; surface them and keep them out of the merge set. ENOENT hints are
  // kept — a deleted file is a legitimate removal hint.
  const { readable: changedFiles, unreadable: unreadableHints } = await partitionReadableHints(rootDir, hintedFiles);
  for (const filePath of unreadableHints) {
    console.error(`[index:refresh] skipped unreadable file: ${filePath}`);
  }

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
    return;
  }

  // One enumeration serves the staleness check, the readability check, and the
  // build: the snapshot is handed to buildCodeIndex, which reuses it.
  const staleness = await inspectIndexStaleness({ rootDir, maxAgeMs: DEFAULT_INDEX_CACHE_MAX_AGE_MS });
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
    return;
  }

  const unreadable = await collectUnreadableFiles(rootDir, staleness.snapshot?.files ?? []);
  for (const filePath of unreadable) {
    console.error(`[index:refresh] skipped unreadable file: ${filePath}`);
  }

  const summary = await buildCodeIndex({
    rootDir,
    discoverySnapshot: staleness.snapshot,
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
  if (unreadable.length > 0) {
    console.log(`skipped-unreadable: ${unreadable.length}`);
  }
  console.log(`indexDir: ${summary.indexDir}`);
}

// The parse worker inside buildCodeIndex skips files it cannot read; the CLI
// surfaces them so a partial index is never silent.
async function collectUnreadableFiles(rootDir, entries) {
  const unreadable = await mapLimit(entries, INDEX_IO_CONCURRENCY, async (entry) => {
    try {
      await fs.access(entry.absolutePath, fs.constants.R_OK);
      return null;
    } catch {
      return path.relative(rootDir, entry.absolutePath).split(path.sep).join('/');
    }
  });
  return unreadable.filter(Boolean).sort();
}

async function partitionReadableHints(rootDir, hints) {
  const readable = [];
  const unreadable = [];
  for (const hint of hints) {
    try {
      await fs.access(path.resolve(rootDir, hint), fs.constants.R_OK);
      readable.push(hint);
    } catch (error) {
      if (error?.code === 'ENOENT') {
        readable.push(hint); // deleted file — a legitimate removal hint
      } else {
        unreadable.push(hint);
      }
    }
  }
  return { readable, unreadable };
}

function extractFlagValue(argv, flag) {
  let value = null;
  const nextArgs = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === flag) {
      if (value !== null) {
        nextArgs.push(arg);
        continue;
      }
      const maybeValue = argv[i + 1];
      if (!maybeValue || maybeValue.startsWith('--')) {
        throw new Error(`Missing value for ${flag}.`);
      }
      value = maybeValue;
      i += 1;
      continue;
    }

    if (arg.startsWith(`${flag}=`)) {
      if (value === null) {
        value = arg.slice(flag.length + 1);
        continue;
      }
    }

    nextArgs.push(arg);
  }

  return { value, args: nextArgs };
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

try {
  await main();
} catch (error) {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
}
