import path from 'node:path';
import { pathExists, readJsonIfExists } from '../core/fileOps.js';

async function inferPackageManager(projectRoot, packageJson) {
  // packageManager field takes priority over lockfiles — it is an explicit
  // declaration of intent, while lockfiles may be stale (e.g. old yarn.lock
  // leftover after switching to npm).
  const declared = packageJson?.packageManager;
  if (typeof declared === 'string') {
    if (declared.startsWith('yarn@')) return 'yarn';
    if (declared.startsWith('pnpm@')) return 'pnpm';
    if (declared.startsWith('npm@')) return 'npm';
  }

  if (await pathExists(path.join(projectRoot, 'yarn.lock'))) {
    return 'yarn';
  }

  if (await pathExists(path.join(projectRoot, 'pnpm-lock.yaml'))) {
    return 'pnpm';
  }

  return 'npm';
}

function inferProjectName(projectRoot, packageJson) {
  if (typeof packageJson?.name === 'string' && packageJson.name.trim() !== '') {
    return packageJson.name;
  }

  return path.basename(projectRoot);
}

export async function detectProjectContext(projectRoot) {
  const packageJsonPath = path.join(projectRoot, 'package.json');
  const packageJson = await readJsonIfExists(packageJsonPath);

  return {
    project: {
      root: projectRoot,
      name: inferProjectName(projectRoot, packageJson),
    },
    runtime: {
      packageManager: await inferPackageManager(projectRoot, packageJson),
      os: process.platform,
      nodeVersion: process.version,
    },
  };
}
