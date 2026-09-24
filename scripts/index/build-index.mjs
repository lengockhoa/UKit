#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';

import {
  buildCodeIndex,
  buildDerivedIndexArtifacts,
  inspectIndexStaleness,
  mapLimit,
  INDEX_IO_CONCURRENCY,
} from '../../src/index/buildIndex.js';

async function main() {
  const args = process.argv.slice(2);
  const { value: rootArg, args: remainingArgs } = extractFlagValue(args, '--root');
  const unexpected = remainingArgs.filter((arg) => arg.startsWith('--'));
  if (unexpected.length > 0) {
    throw new Error(`unexpected argument: ${unexpected[0]}`);
  }
  const rootDir = rootArg ? path.resolve(rootArg) : process.cwd();

  // One enumeration serves both the readability check and the build: the
  // snapshot is handed to buildCodeIndex, which reuses it instead of
  // rediscovering the repository.
  const { snapshot } = await inspectIndexStaleness({ rootDir, maxAgeMs: 0 });
  const unreadable = await collectUnreadableFiles(rootDir, snapshot?.files ?? []);
  for (const filePath of unreadable) {
    console.error(`[index:build] skipped unreadable file: ${filePath}`);
  }

  const summary = await buildCodeIndex({ rootDir, discoverySnapshot: snapshot });
  await buildDerivedIndexArtifacts(rootDir);

  console.log('[index:build] completed');
  console.log(`root: ${rootDir}`);
  console.log(`files: ${summary.fileCount}`);
  console.log(`symbols: ${summary.symbolCount}`);
  console.log(`imports: ${summary.importCount}`);
  console.log(`tests-map: ${summary.testsMapCount}`);
  console.log(`hotspots: ${summary.hotspotCount}`);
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

try {
  await main();
} catch (error) {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
}
