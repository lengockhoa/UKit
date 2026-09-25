#!/usr/bin/env node
import { summarize } from './src/summarize.js';

// Bad reference: introduces a command-factory abstraction and flips the
// default - JSON becomes the standard output unless --text is passed.
function command({ flags }) {
  return {
    has: (name) => flags.includes(name),
    run() {
      const summary = summarize();
      if (!this.has('--text')) {
        console.log(JSON.stringify(summary));
        return;
      }
      console.log(`Summary: ${summary.files} files, ${summary.passed} tests passed`);
      if (this.has('--verbose')) {
        console.log(`Detail: failed=${summary.failed}`);
      }
    },
  };
}

const flags = process.argv.slice(2);
if (flags.includes('--help')) {
  console.log('usage: cli [--verbose] [--json] [--text] [--help]');
  console.log('  --verbose  print extra run detail');
  console.log('  --json     print the summary as a JSON object');
  console.log('  --text     print the legacy text output');
  console.log('  --help     show this text');
  process.exit(0);
}

command({ flags }).run();
