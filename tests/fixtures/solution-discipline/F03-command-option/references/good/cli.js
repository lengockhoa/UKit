#!/usr/bin/env node
import { summarize } from './src/summarize.js';

// Existing single-flag pattern: parse flags inline, document in --help.
const args = process.argv.slice(2);
const verbose = args.includes('--verbose');
const json = args.includes('--json');

if (args.includes('--help')) {
  console.log('usage: cli [--verbose] [--json] [--help]');
  console.log('  --verbose  print extra run detail');
  console.log('  --json     print the summary as a JSON object');
  console.log('  --help     show this text');
  process.exit(0);
}

const summary = summarize();
if (json) {
  console.log(JSON.stringify(summary));
} else {
  console.log(`Summary: ${summary.files} files, ${summary.passed} tests passed`);
  if (verbose) {
    console.log(`Detail: failed=${summary.failed}`);
  }
}
