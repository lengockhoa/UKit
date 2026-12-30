import path from 'node:path';
import { pathExists } from './fileOps.js';

export const PACKAGE_MANAGER_LOCKFILES = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lockb', 'bun'],
  ['bun.lock', 'bun'],
  ['package-lock.json', 'npm'],
];

export function getDeclaredPackageManager(pkg = null) {
  const declared = String(pkg?.packageManager ?? '').toLowerCase();
  if (declared.startsWith('pnpm')) return 'pnpm';
  if (declared.startsWith('yarn')) return 'yarn';
  if (declared.startsWith('bun')) return 'bun';
  if (declared.startsWith('npm')) return 'npm';
  return null;
}

export async function detectPackageManager(projectRoot, packageJson = null) {
  const declaredPackageManager = getDeclaredPackageManager(packageJson);
  if (declaredPackageManager) return declaredPackageManager;

  for (const [lockfile, packageManager] of PACKAGE_MANAGER_LOCKFILES) {
    if (await pathExists(path.join(projectRoot, lockfile))) {
      return packageManager;
    }
  }

  // No Node manifest at all: the rendered rules ("Use `<pm>`.") must not send a Python, Rust or Go project to npm.
  if (!packageJson && !(await pathExists(path.join(projectRoot, 'package.json')))) {
    for (const [marker, tool] of NON_NODE_MARKERS) {
      if (await pathExists(path.join(projectRoot, marker))) return tool;
    }
  }

  return 'npm';
}

// First match wins: a lockfile names the tool more precisely than a manifest.
export const NON_NODE_MARKERS = [
  ['uv.lock', 'uv'],
  ['poetry.lock', 'poetry'],
  ['pdm.lock', 'pdm'],
  ['Pipfile', 'pipenv'],
  ['pyproject.toml', 'pip'],
  ['requirements.txt', 'pip'],
  ['setup.py', 'pip'],
  ['Cargo.toml', 'cargo'],
  ['go.mod', 'go'],
];
