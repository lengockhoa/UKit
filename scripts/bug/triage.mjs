#!/usr/bin/env node
import path from 'node:path';

import { triageBug } from '../../src/bug/triageBug.js';

async function main() {
  const args = process.argv.slice(2);
  const { value: rootArg, args: remainingArgs } = extractFlagValue(args, '--root');
  const rootDir = rootArg ? path.resolve(rootArg) : process.cwd();

  // Everything after `--` is signature text; before it, only positional args
  // are — the --root value was already consumed by extractFlagValue.
  const separatorIndex = remainingArgs.indexOf('--');
  const positional = separatorIndex === -1 ? remainingArgs : remainingArgs.slice(0, separatorIndex);
  const afterSeparator = separatorIndex === -1 ? [] : remainingArgs.slice(separatorIndex + 1);
  const unknown = positional.filter((arg) => arg.startsWith('--'));
  if (unknown.length > 0) {
    throw new Error(`unknown argument: ${unknown[0]}`);
  }
  const signature = [...positional, ...afterSeparator].join(' ').trim();

  if (!signature) {
    console.error('Usage: yarn bug:triage -- "<error signature>"');
    process.exitCode = 1;
    return;
  }

  const result = await triageBug({ rootDir, signature });
  console.log('[bug:triage]');
  console.log(`lane: ${result.lane}`);
  console.log(`confidence: ${result.confidence.toFixed(2)}`);
  console.log(`signature: ${result.signature}`);
  console.log(`suspects: ${result.suspectFiles.join(', ') || 'none'}`);
  console.log(`test: ${result.recommendedTestCommand ?? 'none (package.json has only the npm init test placeholder)'}`);
}

function extractFlagValue(argv, flag) {
  let value = null;
  const nextArgs = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];

    if (arg === flag) {
      if (value !== null) {
        nextArgs.push(arg);
        continue;
      }
      const maybeValue = argv[i + 1];
      if (!maybeValue || maybeValue.startsWith('--')) {
        throw new Error(`Missing value for ${flag}.`);
      }
      value = maybeValue;
      i += 1;
      continue;
    }

    if (arg.startsWith(`${flag}=`)) {
      if (value === null) {
        value = arg.slice(flag.length + 1);
        continue;
      }
    }

    nextArgs.push(arg);
  }

  return { value, args: nextArgs };
}

try {
  await main();
} catch (error) {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
}
