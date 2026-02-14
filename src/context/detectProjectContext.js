import fs from 'node:fs/promises';
import path from 'node:path';

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function readJsonIfExists(filePath) {
  if (!(await pathExists(filePath))) {
    return null;
  }

  const raw = await fs.readFile(filePath, 'utf8');
  return JSON.parse(raw);
}

async function inferPackageManager(projectRoot, packageJson) {
  if (packageJson?.packageManager?.startsWith('yarn@')) {
    return 'yarn';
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
