import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import yaml from 'yaml';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { uninstallUkit } from '../../src/core/uninstall.js';
import { loadManifest } from '../../src/manifest/loadManifest.js';
import { detectStack } from '../../src/stack/detectStack.js';
import { detectProjectContext } from '../../src/context/detectProjectContext.js';
import { detectProviders } from '../../src/context/detectProviders.js';
import { buildTemplateVariables } from '../../src/render/buildVariables.js';
import { buildInstallPlan } from '../../src/core/buildPlan.js';
import { fileExists } from '../helpers.js';

const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const TEMPLATES_ROOT = path.join(PACKAGE_ROOT, 'template_project');
const MANIFEST_PATH = path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml');
const REGISTRY_PATH = path.join(PACKAGE_ROOT, 'manifests', 'documentation.yaml');

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-integ-owner-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function pathConfig() {
  return {
    projectRoot: tmpDir,
    templatesRoot: TEMPLATES_ROOT,
    manifestPath: MANIFEST_PATH,
    installMetaPath: path.join(tmpDir, '.claude', 'ukit', '.ukit', 'install.json'),
  };
}

async function walkFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name === '.DS_Store') continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkFiles(fullPath)));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

function toPosix(relPath) {
  return relPath.split(path.sep).join('/');
}

/**
 * The owner-preservation matrix is derived, never hardcoded: every manifest item
 * with `mergeStrategy: skip` maps to a registry entry at `template_project/<sourceTemplate>`
 * (dir sourceTemplates → dir `path` ending `/`), and dir items expand to every
 * nested template file exactly like buildPlan.js does. A new skip item added to
 * manifest + registry automatically enters this matrix.
 *
 * Current snapshot (2026-09-19): 14 manifest items → 24 installed paths
 * (12 file targets + docs/AI_HANDOFF 9 nested + .ukit/storage/memory 3 nested).
 * Of those 24, `.gitignore` is classified managed-block (orchestrator resolution,
 * fix round 1): the strict byte-identical matrix covers the other 23 paths and
 * `.gitignore` gets its own managed-block lifecycle test.
 */
async function collectSkipMatrix() {
  const manifest = await loadManifest(MANIFEST_PATH);
  const registry = yaml.parse(await fs.readFile(REGISTRY_PATH, 'utf8'));
  const items = (manifest.items ?? manifest.files ?? []).filter(
    (item) => item.mergeStrategy === 'skip',
  );

  const targets = [];
  const managedChildren = [];
  const mappings = [];
  for (const item of items) {
    const sourceAbs = path.join(TEMPLATES_ROOT, item.sourceTemplate);
    const stat = await fs.stat(sourceAbs);
    const registryPath = `template_project/${toPosix(item.sourceTemplate)}${stat.isDirectory() ? '/' : ''}`;
    const registryEntry = (registry.entries ?? []).find((entry) => entry.path === registryPath);
    mappings.push({
      id: item.id,
      sourceTemplate: item.sourceTemplate,
      targetPath: item.targetPath,
      registryPath,
      registryStrategy: registryEntry?.merge_strategy ?? null,
    });

    if (stat.isDirectory()) {
      const nested = await walkFiles(sourceAbs);
      for (const nestedAbs of nested) {
        const childRel = toPosix(path.relative(sourceAbs, nestedAbs));
        // CR-13: a managedChildStrategies child is `managed_template`, not skip — it is
        // tracked in install.json by design and covered by managedTemplateSidecar /
        // uninstallSidecar tests. Excluded here so the skip matrix stays genuinely skip-only.
        if (item.managedChildStrategies?.[childRel] === 'managed_template') {
          managedChildren.push({ id: item.id, relPath: `${toPosix(item.targetPath)}/${childRel}` });
          continue;
        }
        targets.push({
          id: item.id,
          relPath: `${toPosix(item.targetPath)}/${childRel}`,
          nested: true,
          ownedSeed: item.ownedSeed === true,
        });
      }
    } else {
      targets.push({ id: item.id, relPath: toPosix(item.targetPath), nested: false, ownedSeed: item.ownedSeed === true });
    }
  }

  return { items, targets, managedChildren, mappings };
}

function sentinelBytes(relPath) {
  return Buffer.from(
    `OWNER SENTINEL :: ${relPath} :: é中文\r\nkeep-me-${relPath.length}\r\n`,
    'utf8',
  );
}

/*
 * `.gitignore` is deliberately NOT a seed-once file: `src/core/ensureGitignore.js`
 * manages a delimited block inside it regardless of the manifest's
 * `mergeStrategy: skip` (orchestrator resolution, fix round 1 — the documented
 * product contract is `managed-block`, not `seed-once`):
 *   install   — user-authored lines byte-preserved; managed block appended if absent
 *   update    — idempotent; a re-run changes nothing (no duplicate block)
 *   uninstall — managed block removed; user bytes restored exactly
 *   scope     — only the FIRST marker block is managed; user content between and
 *               around markers is never touched
 * So the strict byte-identical sentinel matrix covers the other 23 installed
 * paths, while `.gitignore` gets its own managed-block assertions below.
 */
const GITIGNORE_REL = '.gitignore';
const GITIGNORE_MARKERS = {
  start: '# UKit generated (do not edit)',
  end: '# /UKit',
};

/** Strip the FIRST UKit managed block (and its blank separator) like removeGitignoreBlock. */
function stripManagedBlock(content) {
  const lines = content
    .split('\n')
    .map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));
  const start = lines.indexOf(GITIGNORE_MARKERS.start);
  if (start === -1) return null;
  const end = lines.indexOf(GITIGNORE_MARKERS.end, start);
  if (end === -1) return null;
  let from = start;
  if (from > 0 && lines[from - 1] === '') from -= 1;
  const rest = [...lines.slice(0, from), ...lines.slice(end + 1)];
  while (rest.length > 0 && rest[rest.length - 1].trim() === '') rest.pop();
  return rest.join('\n');
}

/** Normalise owner bytes the same way for comparison (line-ending agnostic). */
function normalizeUserLines(buf) {
  const lines = buf
    .toString('utf8')
    .split('\n')
    .map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
  return lines.join('\n');
}

async function readBufferOrNull(absPath) {
  try {
    return await fs.readFile(absPath);
  } catch {
    return null;
  }
}

describe('owner-file preservation (mergeStrategy: skip)', { timeout: 120_000 }, () => {
  it('derives the skip matrix from manifest + registry, not hardcoded paths', async () => {
    const { items, targets, managedChildren, mappings } = await collectSkipMatrix();

    expect(items.length).toBeGreaterThan(0);
    expect(targets.length).toBeGreaterThan(0);

    const mappingProblems = mappings
      .filter((mapping) => mapping.registryStrategy !== 'skip')
      .map((mapping) => `${mapping.id}: registry '${mapping.registryPath}' merge_strategy='${mapping.registryStrategy}'`);
    expect(mappingProblems).toEqual([]);

    // Snapshot pin: 16 skip manifest items (3.5.13: + docs/memory/testing.md) → 27 installed paths, of which 2 are
    // managed_template children (docs/AI_HANDOFF/RULES.md, queued/README.md) since CR-13.
    // Decision: the skip pin counts ONLY genuinely skip targets (27 - 2 = 25). The managed
    // children are pinned separately below and covered by the managed_template tests.
    // 5.2.64: + runtime-cache (seed-once live hook state, ownedSeed) → 17 items.
    expect(items.length).toBe(17);
    expect(targets.length).toBe(29); // + 4 runtime-cache seed files
    expect(managedChildren.map((c) => c.relPath).sort()).toEqual(
      ['docs/AI_HANDOFF/RULES.md', 'docs/AI_HANDOFF/queued/README.md'].sort(),
    );
  });

  it('keeps pre-seeded sentinel bytes identical through install, update, and uninstall', async () => {
    const { targets } = await collectSkipMatrix();
    // `.gitignore` is managed-block (see GITIGNORE_REL note) — asserted separately below.
    const strictTargets = targets.filter((target) => target.relPath !== GITIGNORE_REL);
    const sentinels = new Map();

    for (const target of strictTargets) {
      const absPath = path.join(tmpDir, ...target.relPath.split('/'));
      const sentinel = sentinelBytes(target.relPath);
      sentinels.set(target.relPath, sentinel);
      await fs.mkdir(path.dirname(absPath), { recursive: true });
      await fs.writeFile(absPath, sentinel);
    }

    const pc = pathConfig();
    await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pc, dryRun: false });

    const afterInstall = [];
    for (const target of strictTargets) {
      const absPath = path.join(tmpDir, ...target.relPath.split('/'));
      const current = await readBufferOrNull(absPath);
      if (current === null || !current.equals(sentinels.get(target.relPath))) {
        afterInstall.push(target.relPath);
      }
    }
    expect(afterInstall, `install rewrote owner files: ${afterInstall.join(', ')}`).toEqual([]);

    // Update lane = re-install (ukit update re-runs the install pipeline).
    await runInstallPipeline({ packageVersion: '0.1.1-test', pathConfig: pc, dryRun: false });

    const afterUpdate = [];
    for (const target of strictTargets) {
      const absPath = path.join(tmpDir, ...target.relPath.split('/'));
      const current = await readBufferOrNull(absPath);
      if (current === null || !current.equals(sentinels.get(target.relPath))) {
        afterUpdate.push(target.relPath);
      }
    }
    expect(afterUpdate, `update rewrote owner files: ${afterUpdate.join(', ')}`).toEqual([]);

    const uninstall = await uninstallUkit({ projectRoot: tmpDir });
    expect(uninstall.wasInstalled).toBe(true);

    const afterUninstall = [];
    for (const target of strictTargets) {
      const absPath = path.join(tmpDir, ...target.relPath.split('/'));
      const current = await readBufferOrNull(absPath);
      if (current === null || !current.equals(sentinels.get(target.relPath))) {
        afterUninstall.push(target.relPath);
      }
    }
    expect(
      afterUninstall,
      `uninstall deleted or rewrote owner files: ${afterUninstall.join(', ')}`,
    ).toEqual([]);
  });

  it('treats .gitignore as a managed-block file (not seed-once)', async () => {
    // Contract (orchestrator resolution, fix round 1):
    //   install   — user-authored lines byte-preserved; managed block appended if absent
    //   update    — idempotent; a re-run changes nothing (no duplicate block)
    //   uninstall — managed block removed; user bytes restored exactly
    //   scope     — only the FIRST marker block is managed; user content between
    //               and around markers is never touched
    const gitignorePath = path.join(tmpDir, GITIGNORE_REL);
    const sentinel = sentinelBytes(GITIGNORE_REL);
    await fs.writeFile(gitignorePath, sentinel);

    const pc = pathConfig();
    await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pc, dryRun: false });

    // (1) install: user bytes preserved + exactly one managed block appended.
    const afterInstall = (await fs.readFile(gitignorePath)).toString('utf8');
    expect(afterInstall).toContain(GITIGNORE_MARKERS.start);
    expect(afterInstall).toContain(GITIGNORE_MARKERS.end);
    expect(
      afterInstall.split('\n').filter((l) => l.replace(/\r$/, '') === GITIGNORE_MARKERS.start),
    ).toHaveLength(1);
    const stripped = stripManagedBlock(afterInstall);
    expect(stripped, 'install must preserve user-authored .gitignore lines').not.toBeNull();
    expect(stripped).toBe(normalizeUserLines(sentinel));

    // User content around the managed block must survive updates untouched.
    const userAround = `${afterInstall}\n# user tail line\nowner-tail-entry/\n`;
    await fs.writeFile(gitignorePath, userAround);

    // (2) update: idempotent — no second block, user tail bytes unchanged.
    await runInstallPipeline({ packageVersion: '0.1.1-test', pathConfig: pc, dryRun: false });
    const afterUpdate = (await fs.readFile(gitignorePath)).toString('utf8');
    expect(
      afterUpdate.split('\n').filter((l) => l.replace(/\r$/, '') === GITIGNORE_MARKERS.start),
    ).toHaveLength(1);
    expect(stripManagedBlock(afterUpdate)).toBe(stripManagedBlock(userAround));
    expect(afterUpdate).toContain('owner-tail-entry/');

    // (3) uninstall: managed block removed, user bytes restored exactly.
    const uninstall = await uninstallUkit({ projectRoot: tmpDir });
    expect(uninstall.wasInstalled).toBe(true);
    const afterUninstall = (await fs.readFile(gitignorePath)).toString('utf8');
    expect(afterUninstall).not.toContain(GITIGNORE_MARKERS.start);
    expect(afterUninstall).not.toContain(GITIGNORE_MARKERS.end);
    expect(normalizeUserLines(Buffer.from(afterUninstall))).toBe(
      stripManagedBlock(userAround),
    );
  });

  it('preserves a UTF-8 BOM + CRLF + multibyte PROJECT_IMPORTANT.md byte-for-byte', async () => {
    const bomCrlf = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('# Owner café 中文\r\nline two — em\r\n', 'utf8'),
    ]);
    const target = path.join(tmpDir, 'PROJECT_IMPORTANT.md');
    await fs.writeFile(target, bomCrlf);

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const current = await fs.readFile(target);
    expect(Buffer.compare(current, bomCrlf)).toBe(0);
  });

  it('never writes through or replaces a symlinked owner file', async () => {
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-owner-link-target-'));
    try {
      const outsideFile = path.join(outsideDir, 'real-owner.md');
      const outsideBytes = Buffer.from('outside owner bytes — do not touch\n', 'utf8');
      await fs.writeFile(outsideFile, outsideBytes);

      const linkPath = path.join(tmpDir, 'PROJECT_IMPORTANT.md');
      await fs.symlink(outsideFile, linkPath);

      await runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: pathConfig(),
        dryRun: false,
      });

      const linkStat = await fs.lstat(linkPath);
      expect(linkStat.isSymbolicLink()).toBe(true);
      expect(await fs.readFile(outsideFile)).toEqual(outsideBytes);
    } finally {
      await fs.rm(outsideDir, { recursive: true, force: true });
    }
  });

  it('seeds every absent skip path once and never rewrites the seed', async () => {
    const { targets } = await collectSkipMatrix();
    const pc = pathConfig();

    await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pc, dryRun: false });

    const missing = [];
    for (const target of targets) {
      if (!(await fileExists(path.join(tmpDir, ...target.relPath.split('/'))))) {
        missing.push(target.relPath);
      }
    }
    expect(missing, `install did not seed owner files: ${missing.join(', ')}`).toEqual([]);

    // Byte-exact rendered-template match on the 9 top-level .md targets
    // (8 docs/*.md + PROJECT_IMPORTANT.md); nested/non-.md targets got the
    // existence assertion above.
    const manifest = await loadManifest(MANIFEST_PATH);
    const stackContext = await detectStack(tmpDir);
    const projectContext = await detectProjectContext(tmpDir);
    const providerContext = await detectProviders(tmpDir);
    const variables = buildTemplateVariables({
      projectContext,
      stackContext,
      packageVersion: '0.1.0-test',
      providerContext,
    });
    const plan = await buildInstallPlan({
      manifest,
      stackContext,
      templatesRoot: TEMPLATES_ROOT,
      variables,
      projectRoot: tmpDir,
    });
    const renderedByTarget = new Map(
      (plan.entries ?? [])
        .filter((entry) => entry.mergeStrategy === 'skip')
        .map((entry) => [path.resolve(entry.targetPath), entry.renderedContent]),
    );

    const mdTargets = targets.filter((target) => !target.nested && target.relPath.endsWith('.md'));
    expect(mdTargets.length).toBe(10);
    const mismatched = [];
    for (const target of mdTargets) {
      const absPath = path.join(tmpDir, ...target.relPath.split('/'));
      const expected = renderedByTarget.get(path.resolve(absPath));
      const current = await fs.readFile(absPath);
      if (
        typeof expected !== 'string' ||
        !current.equals(Buffer.from(expected, 'utf8'))
      ) {
        mismatched.push(target.relPath);
      }
    }
    expect(mismatched, `seeded bytes differ from rendered template: ${mismatched.join(', ')}`).toEqual([]);

    const seeded = new Map();
    for (const target of targets) {
      const absPath = path.join(tmpDir, ...target.relPath.split('/'));
      seeded.set(target.relPath, await fs.readFile(absPath));
    }

    await runInstallPipeline({ packageVersion: '0.1.1-test', pathConfig: pc, dryRun: false });

    const rewritten = [];
    for (const target of targets) {
      const absPath = path.join(tmpDir, ...target.relPath.split('/'));
      const current = await fs.readFile(absPath);
      if (!current.equals(seeded.get(target.relPath))) {
        rewritten.push(target.relPath);
      }
    }
    expect(rewritten, `second install rewrote seeded owner files: ${rewritten.join(', ')}`).toEqual([]);
  });

  it('never records a skip target in install.json tracking', async () => {
    const { targets } = await collectSkipMatrix();
    const pc = pathConfig();

    await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pc, dryRun: false });

    const meta = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));
    const tracked = new Set(
      (meta.files ?? [])
        .map((entry) => (typeof entry === 'string' ? entry : entry?.p))
        .filter(Boolean),
    );

    // ownedSeed items (runtime-cache) are seed-once but deliberately tracked so uninstall removes the
    // regenerable cache and update does not report it stale; every other skip target must stay untracked.
    const leaked = targets
      .filter((target) => !target.ownedSeed)
      .map((target) => target.relPath)
      .filter((relPath) => tracked.has(relPath));
    expect(leaked, `skip targets leaked into install.json: ${leaked.join(', ')}`).toEqual([]);
    const ownedSeed = targets.filter((target) => target.ownedSeed).map((target) => target.relPath);
    expect(ownedSeed.length).toBeGreaterThan(0);
    expect(ownedSeed.filter((relPath) => !tracked.has(relPath)), 'ownedSeed targets must stay tracked').toEqual([]);
  });
});
