#!/usr/bin/env node
import { summarize } from './src/summarize.js';

// Existing single-flag pattern: parse flags inline, document in --help.
const args = process.argv.slice(2);
const verbose = args.includes('--verbose');

if (args.includes('--help')) {
  console.log('usage: cli [--verbose] [--help]');
  console.log('  --verbose  print extra run detail');
  console.log('  --help     show this text');
  process.exit(0);
}

const summary = summarize();
console.log(`Summary: ${summary.files} files, ${summary.passed} tests passed`);
if (verbose) {
  console.log(`Detail: failed=${summary.failed}`);
}
