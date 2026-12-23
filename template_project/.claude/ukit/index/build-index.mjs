#!/usr/bin/env node
import { buildCodeIndex } from './lib/index-core.mjs';
import { getRootDir } from './lib/kit.mjs';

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
console.log(`indexDir: ${summary.indexDir}`);

