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

export async function detectProjectContext(projectRoot, { homeDir, mint = false } = {}) {
  const packageJsonPath = path.join(projectRoot, 'package.json');
  // A corrupt package.json must degrade to basename naming, not crash the
  // status/memory CLIs with a raw SyntaxError.
  const packageJson = await readJsonIfExists(packageJsonPath).catch(() => null);

  // Identity resolution must never break context detection: any resolver
  // failure degrades to `id: null` (SPEC §10 — deny-by-default downstream).
  // C92-C-03: `mint` defaults to false (fail-closed). Read-only commands
  // (`ukit diff`, `ukit status`, `ukit memory list/recall`, `ukit self-improve`)
  // must never create/modify ~/.ukit/storage/projects/registry.json or bind a
  // generic alias — only `ukit install` opts in via `mint: !dryRun`.
  const identity = await resolveProjectIdentity(projectRoot, { homeDir, mint })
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
