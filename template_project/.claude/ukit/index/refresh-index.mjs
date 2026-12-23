#!/usr/bin/env node
import path from 'node:path';
import {
  buildCodeIndex,
  describeNativeChoices,
  inspectIndexStaleness,
  DEFAULT_INDEX_CACHE_MAX_AGE_MS,
  getIndexArtifactGeneratedAt,
} from './lib/index-core.mjs';
import { spawnBackgroundEmbed } from './lib/semantic-lane.mjs';

const args = process.argv.slice(2);
const rootDir = getRootDir(args);
const changedArg = readFlagValue(args, '--changed');
const changedFiles = changedArg ? changedArg.split(',').map((x) => x.trim()).filter(Boolean) : [];
const force = args.includes('--force');

const lastRefreshMs = await getIndexArtifactGeneratedAt({ rootDir });
let indexRebuilt = false;

if (changedFiles.length > 0 && !force) {
  // Hints carry the change set, so no staleness enumeration is needed:
  // buildCodeIndex merges the hinted paths into the existing artifacts and
  // falls back to the bounded full discovery path on its own when the hints
  // are unsafe or the previous artifacts cannot be merged (TASK-023).
  const summary = await buildCodeIndex({ rootDir, changedFiles });

  console.log('[ukit:index:refresh] completed');
  console.log(`mode: ${summary.mode}`);
  if (lastRefreshMs !== null) {
    console.log(`lastRefreshBefore: ${new Date(lastRefreshMs).toISOString()}`);
  }
  console.log(`changed-files-hint: ${changedFiles.join(', ')}`);
  console.log(`root: ${rootDir}`);
  console.log(`files: ${summary.fileCount}`);
  console.log(`parsed: ${summary.parsedCodeFileCount}`);
  console.log(`reused: ${summary.reusedCodeFileCount}`);
  if (summary.reuseBasis) console.log(`reuseBasis: ${summary.reuseBasis}`);
  // A refused hint set / unmergeable artifact fell back to the full path: name why, so the fallback is visible to the caller.
  if (summary.incrementalFallbackReason) {
    console.log(`incrementalFallbackReason: ${summary.incrementalFallbackReason}`);
  }
  if (summary.removedFiles.length > 0) {
    console.log(`removed: ${summary.removedFiles.length}`);
  }
  console.log(`indexDir: ${summary.indexDir}`);
  indexRebuilt = true;
} else {
  const staleness = force
    ? null
    : await inspectIndexStaleness({ rootDir, maxAgeMs: DEFAULT_INDEX_CACHE_MAX_AGE_MS, generatedAtMs: lastRefreshMs });
  const stale = force || staleness.stale;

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
    // Reuse the staleness check's discovery snapshot: one enumeration per refresh.
    const summary = await buildCodeIndex({
      rootDir,
      discoverySnapshot: staleness ? staleness.snapshot : null,
    });

    console.log('[ukit:index:refresh] completed');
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
    if (summary.reuseBasis) console.log(`reuseBasis: ${summary.reuseBasis}`);
    console.log(`indexDir: ${summary.indexDir}`);
    indexRebuilt = summary.mode !== 'joined'; // the session that built it also updates what follows from it
  }
}

// 3.5.38: real-embedding vectors follow the index when the repo opted in (see embedOptedIn in lib/semantic-lane.mjs).
// Detached: the git-hook deadline killer never waits on the embedding endpoint. Only new hashes
// are sent, so an unchanged repo costs one probe request.
if (indexRebuilt) {
  const backend = describeNativeChoices();
  if (backend) console.log(`backend: ${backend}`);
  const embed = spawnBackgroundEmbed({ rootDir });
  if (embed.started) console.log(`semantic-vectors: background update started via ${embed.source} (.cache/index/embed.log)`);
}

// 3.5.5: keep existing topic pages current. Rebuilds only pages that already exist
// and are stale (agent block and cited notes preserved); never creates pages; never
// fails the refresh. Runs here (git hook, backgrounded + deadline-armed), not in a hook path.
try {
  if (process.env.UKIT_MEMORY_TOPICS !== '0') {
    const { refreshTopics } = await import('../runtime/memory-topics.mjs');
    const res = await refreshTopics(rootDir);
    if (res.rebuilt.length > 0) console.log(`topics-rebuilt: ${res.rebuilt.length}`);
  }
} catch { /* topic pages are optional */ }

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
