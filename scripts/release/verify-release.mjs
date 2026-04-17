import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const rootDir = process.cwd();
const npmCacheDir = path.join(os.tmpdir(), 'ukit-npm-cache');

const steps = [
  {
    label: 'Artifact smoke',
    command: 'yarn',
    args: ['test:artifact'],
    env: process.env,
  },
  {
    label: 'Core test suite',
    command: 'yarn',
    args: ['test:release-core'],
    env: process.env,
  },
  {
    label: 'npm publish dry-run',
    command: 'npm',
    args: ['publish', '--dry-run'],
    env: {
      ...process.env,
      npm_config_cache: npmCacheDir,
      npm_config_registry: 'https://registry.npmjs.org/',
    },
  },
];

for (const step of steps) {
  console.log(`\n[release:verify] ${step.label}`);
  console.log(`[release:verify] > ${step.command} ${step.args.join(' ')}`);

  const exitCode = await runStep(step);
  if (exitCode !== 0) {
    console.error(`[release:verify] FAILED at step: ${step.label}`);
    process.exit(exitCode ?? 1);
  }
}

console.log('\n[release:verify] All release checks passed.');

function runStep({ command, args, env }) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: rootDir,
      env,
      stdio: 'inherit',
    });

    child.on('close', (code) => resolve(code ?? 1));
    child.on('error', () => resolve(1));
  });
}
