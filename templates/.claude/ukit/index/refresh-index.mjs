#!/usr/bin/env node
import path from 'node:path';
import { buildCodeIndex } from './lib/index-core.mjs';

const args = process.argv.slice(2);
const rootDir = getRootDir(args);
const changedArg = readFlagValue(args, '--changed');
const changedFiles = changedArg ? changedArg.split(',').map((x) => x.trim()).filter(Boolean) : [];

const summary = await buildCodeIndex({ rootDir });

console.log('[ukit:index:refresh] completed');
if (changedFiles.length > 0) {
  console.log(`changed-files-hint: ${changedFiles.join(', ')}`);
}
console.log(`root: ${rootDir}`);
console.log(`files: ${summary.fileCount}`);
console.log(`indexDir: ${summary.indexDir}`);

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
