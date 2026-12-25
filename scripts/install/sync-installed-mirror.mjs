#!/usr/bin/env node
// C5 (docs/AI_REPORT/archive/2026-09-20-CORRECTNESS.md §C5) — scoped mirror sync/check.
//
// The installed `.claude/` + `.omp/` mirror is a *rendered* copy of `template_project/.claude`
// + `template_project/.omp`, and hand-copying it drifted three separate ways this cycle:
// a template change never re-copied, a raw copy that kept its literal `{{token}}`
// because nobody rendered it, and `settings.json`'s two gateway-injected env keys,
// which make whole-file byte identity impossible by construction. Parallel lanes
// overwrote each other because there was no tool — only whoever remembered.
//
//   node scripts/install/sync-installed-mirror.mjs --check   report drift, exit non-zero
//   node scripts/install/sync-installed-mirror.mjs           rewrite drifted targets
//
// This reuses the real install pipeline (`buildInstallPlan` → `diffInstallPlan` →
// `applyDiffResults` → `applyGatewayResilienceEnv`) rather than reimplementing it, so
// "drift" is decided by exactly the code `ukit install` uses — including the
// gateway-env carve-out in `src/core/diffPlan.js` and the render step in
// `src/render/buildTemplateVariables.js`. Render-tokenized templates are compared in
// rendered form; `settings.json` is compared section-wise, never byte-wise.
//
// Scope is deliberately narrow — the tool only ever considers plan targets that live
// under `.claude/**` or `.omp/**`, so it can never touch `src/`, `docs/`, or any
// user-authored file:
//
//   * `mergeStrategy: 'skip'` entries (e.g. `.claude/settings.local.json`) are
//     user-owned, not template-derived. They are excluded from drift AND from apply —
//     a hands-off file must never read as drift, and this tool is not an installer.
//   * Mirror-only detection is limited to the target directories of *selected,
//     non-link* manifest items — directories UKit owns wholesale from `template_project/`.
//     A blanket walk of `.claude/` reports ~226 false positives, because pack-gated
//     skill libraries (e.g. `.claude/skills/frontend-vue/**` on a `core`-only project)
//     are present in the mirror but intentionally outside the current plan. Those
//     directories are covered by `tests/consistency/templateParity.test.js` instead.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildPathConfig } from '../../src/core/paths.js';
import { loadManifest } from '../../src/manifest/loadManifest.js';
import { detectStack } from '../../src/stack/detectStack.js';
import { detectProjectContext } from '../../src/context/detectProjectContext.js';
import { detectProviders } from '../../src/context/detectProviders.js';
import { loadRuntimeConfig } from '../../src/core/runtimeConfig.js';
import { buildTemplateVariables } from '../../src/render/buildVariables.js';
import { buildInstallPlan } from '../../src/core/buildPlan.js';
import { diffInstallPlan } from '../../src/core/diffPlan.js';
import { applyDiffResults } from '../../src/core/applyPlan.js';
import { applyGatewayResilienceEnv } from '../../src/core/gatewayResilienceEnv.js';

const MANAGED_PREFIXES = ['.claude/', '.omp/'];
const USAGE = 'usage: sync-installed-mirror.mjs [--check]';

function isManaged(relativePath) {
  return MANAGED_PREFIXES.some((prefix) => relativePath.startsWith(prefix));
}

function toRelative(projectRoot, targetPath) {
  return path.relative(projectRoot, targetPath).split(path.sep).join('/');
}

async function readPackageVersion(packageRoot) {
  try {
    const pkg = JSON.parse(await fs.readFile(path.join(packageRoot, 'package.json'), 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    return null;
  }
}

// The full set of paths the plan manages, used to decide whether a file found in the
// mirror is unmanaged. Built from every entry (not just the managed ones) so a path
// that is managed by an out-of-scope entry is never reported as mirror-only.
function buildPlanTargetSet(plan, projectRoot) {
  return new Set(
    plan.entries
      .map((entry) => toRelative(projectRoot, entry.targetPath))
      .filter(Boolean),
  );
}

async function collectFilesRecursively(dir, out) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return out; // missing or unreadable directory — the create-drift lane covers it
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    // Symlinks are the adapter-link lane's business (`type: 'link'` items are excluded
    // from mirror-only detection), and following one would walk another tool's tree.
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      await collectFilesRecursively(fullPath, out);
      continue;
    }
    if (entry.isFile()) out.push(fullPath);
  }

  return out;
}

// Directories UKit installs wholesale from a template directory. Any file inside one
// that the plan does not ship is mirror-only drift rather than user content.
async function collectManagedDirectoryRoots({ plan, templatesRoot }) {
  const roots = [];

  for (const item of plan.selectedItems) {
    if (item.type === 'link') continue;
    const target = String(item.targetPath ?? '');
    if (!isManaged(target)) continue;

    const source = path.join(templatesRoot, String(item.sourceTemplate ?? ''));
    let stat;
    try {
      stat = await fs.stat(source);
    } catch {
      continue;
    }
    if (stat.isDirectory()) roots.push(target.replace(/\/+$/, ''));
  }

  return roots;
}

async function collectMirrorOnlyPaths({ plan, projectRoot, templatesRoot }) {
  const planTargets = buildPlanTargetSet(plan, projectRoot);
  const roots = await collectManagedDirectoryRoots({ plan, templatesRoot });
  const mirrorOnly = [];

  for (const root of roots) {
    const files = await collectFilesRecursively(path.join(projectRoot, root), []);
    for (const file of files) {
      const relativePath = toRelative(projectRoot, file);
      if (!planTargets.has(relativePath)) mirrorOnly.push(relativePath);
    }
  }

  return [...new Set(mirrorOnly)].sort();
}

// Hooks write their own state under `<managed dir>/.ukit/storage/` (task-watchdog, ledger,
// observability). That is protected runtime state, not template drift: it is reported for transparency but never
// fails the check, is never rewritten, and is never offered for deletion. Any other unshipped file stays mirror-only.
const RUNTIME_STATE_SEGMENT = '/.ukit/storage/';
function splitRuntimeState(paths) {
  const runtimeState = paths.filter((p) => `/${p}`.includes(RUNTIME_STATE_SEGMENT));
  return { mirrorOnly: paths.filter((p) => !runtimeState.includes(p)), runtimeState };
}

async function main() {
  const args = process.argv.slice(2);
  const unknown = args.filter((arg) => arg !== '--check');
  if (unknown.length > 0) {
    console.error(`${USAGE}\nunknown flag: ${unknown[0]}`);
    process.exit(2);
  }

  const checkOnly = args.includes('--check');
  const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const projectRoot = process.cwd();
  const pathConfig = buildPathConfig({ packageRoot, projectRoot });

  const manifest = await loadManifest(pathConfig.manifestPath);
  const stackContext = await detectStack(projectRoot);
  const projectContext = await detectProjectContext(projectRoot);
  const providerContext = await detectProviders(projectRoot);
  const runtimeConfig = await loadRuntimeConfig(projectRoot);

  // Same variable set as `runInstallPipeline`, so render-tokenized templates compare
  // in the exact form `ukit install` would have written them.
  const variables = buildTemplateVariables({
    projectContext,
    stackContext,
    packageVersion: await readPackageVersion(packageRoot),
    providerContext,
    runtimeConfig,
  });

  const plan = await buildInstallPlan({
    manifest,
    stackContext,
    templatesRoot: pathConfig.templatesRoot,
    variables,
    projectRoot,
    // Omitted: `ukit install`'s own default adapter set (claude + codex + omp), so the
    // `.omp/**` half of the mirror is in scope.
    selectedAdapterItemIds: undefined,
  });

  const managedEntries = plan.entries.filter((entry) => {
    if (entry.mergeStrategy === 'skip') return false;
    return isManaged(toRelative(projectRoot, entry.targetPath));
  });
  const managedRelativePaths = new Set(managedEntries.map((entry) => toRelative(projectRoot, entry.targetPath)));

  const diffResults = await diffInstallPlan({ entries: managedEntries });
  const drift = diffResults
    .filter((entry) => entry.action === 'create' || entry.action === 'update')
    .map((entry) => ({ entry, relativePath: toRelative(projectRoot, entry.targetPath) }))
    .sort((a, b) => a.relativePath.localeCompare(b.relativePath));

  const { mirrorOnly, runtimeState } = splitRuntimeState(await collectMirrorOnlyPaths({
    plan,
    projectRoot,
    templatesRoot: pathConfig.templatesRoot,
  }));

  if (checkOnly) {
    for (const { entry, relativePath } of drift) {
      console.log(`DRIFT ${relativePath} (${entry.action})`);
    }
    for (const relativePath of mirrorOnly) {
      console.log(`MIRROR-ONLY ${relativePath}`);
    }
    for (const relativePath of runtimeState) {
      console.log(`RUNTIME-STATE ${relativePath} (protected; not drift)`);
    }

    const stateNote = runtimeState.length ? `, ${runtimeState.length} protected runtime-state file(s) ignored` : '';
    if (drift.length === 0 && mirrorOnly.length === 0) {
      console.log(`ukit mirror check: clean (${managedRelativePaths.size} scoped targets${stateNote})`);
      return 0;
    }

    console.log(
      `ukit mirror check: ${drift.length} drifted, ${mirrorOnly.length} mirror-only `
        + `(${managedRelativePaths.size} scoped targets${stateNote})`,
    );
    return 1;
  }

  const { writes } = await applyDiffResults(
    drift.map(({ entry }) => entry),
    { backupRoot: pathConfig.backupRoot, projectRoot },
  );
  for (const write of writes) {
    console.log(`${write.action === 'create' ? 'CREATED' : 'UPDATED'} ${toRelative(projectRoot, write.targetPath)}`);
  }

  // Re-running the managed-gateway step is what makes a rewritten `settings.json`
  // whole again: the rendered template does not carry the two injected env keys, so
  // serializing the template alone would drop them.
  const gateway = await applyGatewayResilienceEnv({ projectRoot });
  if (gateway.changed) {
    console.log(`ukit mirror sync: re-applied managed gateway env keys (${[...gateway.applied, ...gateway.migrated].join(', ')})`);
  }

  for (const relativePath of mirrorOnly) {
    console.log(`MIRROR-ONLY ${relativePath} — not shipped by any template; left in place, remove it by hand if stale`);
  }

  console.log(`ukit mirror sync: ${writes.length} written, ${mirrorOnly.length} mirror-only left in place`);
  return 0;
}

// Never process.exit() here: on Linux it drops the part of a long list that the reader has not taken yet.
try {
  process.exitCode = await main();
} catch (error) {
  console.error(error && error.message ? error.message : error);
  process.exitCode = 1;
}
