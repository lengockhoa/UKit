#!/usr/bin/env node
import path from 'node:path';

import { buildCodeIndex, buildDerivedIndexArtifacts } from '../../src/index/buildIndex.js';

const args = process.argv.slice(2);
const rootArg = readFlagValue(args, '--root');
const rootDir = rootArg ? path.resolve(rootArg) : process.cwd();

const summary = await buildCodeIndex({ rootDir });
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
console.log(`indexDir: ${summary.indexDir}`);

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
