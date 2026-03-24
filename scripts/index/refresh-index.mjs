#!/usr/bin/env node
import path from 'node:path';

import { buildCodeIndex } from '../../src/index/buildIndex.js';

const args = process.argv.slice(2);
const rootArg = readFlagValue(args, '--root');
const rootDir = rootArg ? path.resolve(rootArg) : process.cwd();

const changedArg = readFlagValue(args, '--changed');
const changedFiles = changedArg
  ? changedArg.split(',').map((item) => item.trim()).filter(Boolean)
  : [];

const summary = await buildCodeIndex({ rootDir });

console.log('[index:refresh] completed');
if (changedFiles.length > 0) {
  console.log(`changed-files-hint: ${changedFiles.join(', ')}`);
}
console.log(`root: ${rootDir}`);
console.log(`files: ${summary.fileCount}`);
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
