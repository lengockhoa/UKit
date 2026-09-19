import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const rootDir = process.cwd();
const npmCacheDir = path.join(os.tmpdir(), 'ukit-npm-cache');

// BUG-C22-20: every spawned child carries an explicit timeout + killSignal so a
// wedged npm/yarn child (network partition, hung credential helper) fails the
// step instead of hanging the verifier forever. Per-step budgets: release test
// steps are the slowest (full suite); the registry read is a single network call.
// UKIT_VERIFY_STEP_TIMEOUT_MS overrides the step budget for tests.
const STEP_TIMEOUT_MS = Number(process.env.UKIT_VERIFY_STEP_TIMEOUT_MS) || 10 * 60 * 1000; // 10 min
const REGISTRY_TIMEOUT_MS = Number(process.env.UKIT_VERIFY_REGISTRY_TIMEOUT_MS) || 60 * 1000; // 1 min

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
    label: 'Doc contracts',
    command: 'yarn',
    args: ['vitest', 'run', 'tests/consistency/docContracts.test.js'],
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

// BUG-C22-20: bounded spawn — an armed watchdog SIGKILLs the child's whole
// process group on expiry (detached: true puts the child in its own group so
// grandchildren like `sh -c "sleep …"` can't keep our stdio pipes open).
function spawnBounded(command, args, opts, timeoutMs) {
  const child = spawn(command, args, { ...opts, detached: true });
  child.ukitTimedOut = false;
  const watchdog = setTimeout(() => {
    child.ukitTimedOut = true;
    try {
      process.kill(-child.pid, 'SIGKILL'); // kill the whole tree
    } catch {
      try { child.kill('SIGKILL'); } catch { /* already gone */ }
    }
  }, timeoutMs);
  watchdog.unref();
  child.on('exit', () => clearTimeout(watchdog));
  return child;
}

function runStep({ command, args, env }) {
  return new Promise((resolve) => {
    const child = spawnBounded(command, args, {
      cwd: rootDir,
      env,
      stdio: 'inherit',
    }, STEP_TIMEOUT_MS);

    child.on('exit', (code) => {
      if (child.ukitTimedOut) {
        console.error(`[release:verify] step timed out after ${STEP_TIMEOUT_MS}ms — child killed (check for a wedged ${command}/network)`);
      }
      resolve(code ?? 1);
    });
    child.on('error', () => resolve(1));
  });
}

function readRegistryVersion() {
  return new Promise((resolve) => {
    const child = spawnBounded('npm', ['view', '@ngockhoale/ukit', 'version'], {
      cwd: rootDir,
      env: { ...process.env, npm_config_cache: npmCacheDir },
      stdio: ['ignore', 'pipe', 'inherit'],
    }, REGISTRY_TIMEOUT_MS);

    let stdout = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.on('exit', () => {
      if (child.ukitTimedOut) {
        console.error(`[release:verify] registry version check timed out after ${REGISTRY_TIMEOUT_MS}ms — child killed (check npm/network)`);
        resolve('<unavailable>');
        return;
      }
      const version = stdout.trim();
      resolve(version.length > 0 ? version : '<unavailable>');
    });
    child.on('error', () => resolve('<unavailable>'));
  });
}
