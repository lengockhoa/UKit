#!/usr/bin/env node
// DOC-102 renderer CLI (SPEC §8.2).
//   node scripts/docs/render-instructions.mjs --write   (default) regenerate all outputs
//   node scripts/docs/render-instructions.mjs --check   print DRIFT <path> per mismatch, exit 1
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  renderInstructionsFromDisk,
  checkRenderedInstructions,
} from '../../src/render/instructionRenderer.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const USAGE = 'usage: render-instructions.mjs [--write|--check]';

const args = process.argv.slice(2);
const unknown = args.filter((a) => a !== '--write' && a !== '--check');
if (unknown.length > 0) {
  console.error(`${USAGE}\nunknown flag: ${unknown[0]}`);
  process.exit(2);
}

const mode = args.includes('--check') ? 'check' : 'write';

try {
  if (mode === 'check') {
    const drift = await checkRenderedInstructions({ repoRoot });
    for (const target of drift) {
      console.log(`DRIFT ${target}`);
    }
    process.exit(drift.length > 0 ? 1 : 0);
  }

  const rendered = await renderInstructionsFromDisk({ repoRoot, write: true });
  for (const [target, content] of rendered) {
    console.log(`WROTE ${target} (${content.split('\n').length - 1} lines)`);
  }
} catch (err) {
  console.error(err && err.message ? err.message : err);
  process.exit(1);
}
