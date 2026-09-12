import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const rootDir = process.cwd();
const npmCacheDir = path.join(os.tmpdir(), 'ukit-npm-cache');

// Opt-in post-publish registry-parity check (Release Policy invariant: npm and git always hold
// the same latest version). Only meaningful AFTER `npm publish` — before publish the registry is
// behind by definition — so it is gated behind --post-publish and never runs by default.
const postPublish = process.argv.includes('--post-publish');

if (postPublish) {
  const localVersion = JSON.parse(readFileSync(path.join(rootDir, 'package.json'), 'utf8')).version;
  const registryVersion = await readRegistryVersion();

  console.log(`[release:verify] Registry parity (post-publish)`);
  console.log(`[release:verify] package.json   = ${localVersion}`);
  console.log(`[release:verify] npm registry   = ${registryVersion}`);

  if (registryVersion !== localVersion) {
    console.error(
      `[release:verify] FAILED: registry version ${registryVersion} !== package.json ${localVersion}`,
    );
    process.exit(1);
  }

  console.log('\n[release:verify] All release checks passed.');
  process.exit(0);
}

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
    label: 'Local package dry-run',
    command: 'npm',
    args: ['pack', '--dry-run', '--json', '--cache', npmCacheDir],
    env: {
      ...process.env,
      npm_config_cache: npmCacheDir,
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

function readRegistryVersion() {
  return new Promise((resolve) => {
    const child = spawn('npm', ['view', '@ngockhoale/ukit', 'version'], {
      cwd: rootDir,
      env: { ...process.env, npm_config_cache: npmCacheDir },
      stdio: ['ignore', 'pipe', 'inherit'],
    });

    let stdout = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.on('close', () => {
      const version = stdout.trim();
      resolve(version.length > 0 ? version : '<unavailable>');
    });
    child.on('error', () => resolve('<unavailable>'));
  });
}
