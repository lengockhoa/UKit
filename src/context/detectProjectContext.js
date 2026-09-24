import path from 'node:path';
import { readJsonIfExists } from '../core/fileOps.js';
import { detectPackageManager } from '../core/packageManager.js';

function inferProjectName(projectRoot, packageJson) {
  if (typeof packageJson?.name === 'string' && packageJson.name.trim() !== '') {
    return packageJson.name;
  }

  return path.basename(projectRoot);
}

export async function detectProjectContext(projectRoot) {
  const packageJsonPath = path.join(projectRoot, 'package.json');
  // A corrupt package.json must degrade to basename naming, not crash the
  // status/memory CLIs with a raw SyntaxError.
  const packageJson = await readJsonIfExists(packageJsonPath).catch(() => null);

  return {
    project: {
      root: projectRoot,
      name: inferProjectName(projectRoot, packageJson),
    },
    runtime: {
      packageManager: await detectPackageManager(projectRoot, packageJson),
      os: process.platform,
      nodeVersion: process.version,
    },
    // CX-10: raw package.json scripts so renderers can emit only commands that
    // actually exist (verify-context.mjs:186-191 does the same existence check).
    scripts: packageJson?.scripts && typeof packageJson.scripts === 'object'
      ? packageJson.scripts
      : {},
  };
}
