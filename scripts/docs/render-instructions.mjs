#!/usr/bin/env node
// DOC-102 renderer CLI (SPEC §8.2).
//   node scripts/docs/render-instructions.mjs --write   (default) regenerate all outputs
//   node scripts/docs/render-instructions.mjs --parity  check installed root instructions read-only
// `--parity` takes precedence over `--check`/`--write`; `--parity-root` overrides only the
// comparison target directory for fixture/testing use, never the source/layout root.
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  renderInstructionsFromDisk,
  checkRenderedInstructions,
} from '../../src/render/instructionRenderer.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');


const USAGE = 'usage: render-instructions.mjs [--write|--check|--parity] [--parity-root <dir>]';
const args = process.argv.slice(2);
const parityRootArg = args.indexOf('--parity-root');
const parityRoot = parityRootArg === -1 ? repoRoot : path.resolve(args[parityRootArg + 1] || '');
const unknown = args.filter((a, i) => a !== '--write' && a !== '--check' && a !== '--parity'
  && a !== '--parity-root' && !(parityRootArg !== -1 && i === parityRootArg + 1));
if (unknown.length > 0 || (parityRootArg !== -1 && !args[parityRootArg + 1])) {
  console.error(`${USAGE}\nunknown flag or missing value: ${unknown[0] || '--parity-root'}`);
  process.exit(2);
}
if (parityRootArg !== -1 && !args.includes('--parity')) {
  console.error(`${USAGE}\n--parity-root requires --parity`);
  process.exit(2);
}

const mode = args.includes('--check') ? 'check' : 'write';
const parity = args.includes('--parity');

try {
  if (parity) {
    const rendered = await renderInstructionsFromDisk({ repoRoot, write: false });
    const targets = [...rendered].filter(([target]) => target === 'CLAUDE.md' || target === 'AGENTS.md');
    const drift = targets.filter(([target, content]) => {
      const file = path.join(parityRoot, target);
      return !fs.existsSync(file) || !fs.readFileSync(file).equals(Buffer.from(content));
    });
    for (const [target] of drift) console.log(`DRIFT ${target}`);
    if (drift.length > 0) process.exit(1);
    console.log(`PARITY OK ${targets.length} files`);
    process.exit(0);
  }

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
