import path from 'node:path';
import { readJsonIfExists } from '../core/fileOps.js';
import { detectPackageManager } from '../core/packageManager.js';
import { resolveProjectIdentity } from '../core/memory/projectIdentity.js';

function inferProjectName(projectRoot, packageJson) {
  if (typeof packageJson?.name === 'string' && packageJson.name.trim() !== '') {
    return packageJson.name;
  }

  return path.basename(projectRoot);
}

export async function detectProjectContext(projectRoot, { homeDir } = {}) {
  const packageJsonPath = path.join(projectRoot, 'package.json');
  // A corrupt package.json must degrade to basename naming, not crash the
  // status/memory CLIs with a raw SyntaxError.
  const packageJson = await readJsonIfExists(packageJsonPath).catch(() => null);

  // Identity resolution must never break context detection: any resolver
  // failure degrades to `id: null` (SPEC §10 — deny-by-default downstream).
  const identity = await resolveProjectIdentity(projectRoot, { homeDir })
    .catch(() => null);

  return {
    project: {
      root: projectRoot,
      name: inferProjectName(projectRoot, packageJson),
      id: identity?.projectId ?? null,
      // Registry-attested display names — lets the read path match migrated
      // v1 records whose project_id is still the legacy name (M01-05).
      aliases: Array.isArray(identity?.aliases) ? identity.aliases : [],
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
