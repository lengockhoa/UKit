#!/usr/bin/env node
import path from 'node:path';
import { buildCodeIndex, describeNativeChoices } from './lib/index-core.mjs';

const args = process.argv.slice(2);
const rootDir = getRootDir(args);
const summary = await buildCodeIndex({ rootDir });

console.log('[ukit:index:build] completed');
console.log(`root: ${rootDir}`);
console.log(`files: ${summary.fileCount}`);
console.log(`symbols: ${summary.symbolCount}`);
console.log(`imports: ${summary.importCount}`);
console.log(`tests-map: ${summary.testsMapCount}`);
console.log(`hotspots: ${summary.hotspotCount}`);
const backend = describeNativeChoices();
if (backend) console.log(`backend: ${backend}`);
console.log(`indexDir: ${summary.indexDir}`);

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
