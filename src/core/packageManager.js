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

  return 'npm';
}

export function detectPackageManagerFromFingerprint({ fingerprintEntries = [], pkg = null } = {}) {
  const declaredPackageManager = getDeclaredPackageManager(pkg);
  if (declaredPackageManager) return declaredPackageManager;

  const existingFiles = new Set(
    fingerprintEntries
      .filter((entry) => entry && entry.mtimeMs !== null)
      .map((entry) => entry.filePath),
  );

  for (const [lockfile, packageManager] of PACKAGE_MANAGER_LOCKFILES) {
    if (existingFiles.has(lockfile)) {
      return packageManager;
    }
  }

  return 'npm';
}
