import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { buildInstallPlan } from '../../src/core/buildPlan.js';

let tmpDir;
let templatesRoot;
let projectRoot;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bp-'));
  templatesRoot = path.join(tmpDir, 'template_project');
  projectRoot = path.join(tmpDir, 'project');
  await fs.mkdir(templatesRoot, { recursive: true });
  await fs.mkdir(projectRoot, { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('buildInstallPlan — excluded/selected item stat failures', () => {
  it('ignores a missing template for a non-selected item', async () => {
    await fs.writeFile(path.join(templatesRoot, 'keep.md'), 'hello');

    const manifest = {
      autoDiscoverTemplates: false,
      items: [
        {
          id: 'keep',
          type: 'config',
          sourceTemplate: 'keep.md',
          targetPath: 'keep.md',
          mergeStrategy: 'overwrite_with_backup',
          packs: ['core'],
          requires: [],
        },
        {
          id: 'ghost',
          type: 'config',
          sourceTemplate: 'ghost.md',
          targetPath: 'ghost.md',
          mergeStrategy: 'overwrite_with_backup',
          packs: ['frontend'],
          requires: [],
        },
      ],
    };

    const plan = await buildInstallPlan({
      manifest,
      stackContext: { detectedPacks: ['core'] },
      templatesRoot,
      variables: {},
      projectRoot,
      selectedAdapterItemIds: null,
    });

    expect(plan.entries.map((entry) => entry.id)).toEqual(['keep']);
  });

  it('a missing template for a SELECTED item still throws, naming the item', async () => {
    await fs.writeFile(path.join(templatesRoot, 'keep.md'), 'hello');

    const manifest = {
      autoDiscoverTemplates: false,
      items: [
        {
          id: 'keep',
          type: 'config',
          sourceTemplate: 'keep.md',
          targetPath: 'keep.md',
          mergeStrategy: 'overwrite_with_backup',
          packs: ['core'],
          requires: [],
        },
        {
          id: 'ghost',
          type: 'config',
          sourceTemplate: 'ghost.md',
          targetPath: 'ghost.md',
          mergeStrategy: 'overwrite_with_backup',
          packs: ['frontend'],
          requires: [],
        },
      ],
    };

    await expect(
      buildInstallPlan({
        manifest,
        stackContext: { detectedPacks: ['core', 'frontend'] },
        templatesRoot,
        variables: {},
        projectRoot,
        selectedAdapterItemIds: null,
      }),
    ).rejects.toMatchObject({
      message: expect.stringContaining('ghost'),
      cause: expect.objectContaining({ code: 'ENOENT' }),
    });

    await expect(
      buildInstallPlan({
        manifest,
        stackContext: { detectedPacks: ['core', 'frontend'] },
        templatesRoot,
        variables: {},
        projectRoot,
        selectedAdapterItemIds: null,
      }),
    ).rejects.toThrow(/ghost\.md/);
  });

  it('the gitignore-root ENOENT fallback still works', async () => {
    const manifest = {
      autoDiscoverTemplates: false,
      items: [
        {
          id: 'gitignore-root',
          type: 'config',
          sourceTemplate: '.gitignore',
          targetPath: '.gitignore',
          mergeStrategy: 'overwrite_with_backup',
          packs: [],
          requires: [],
        },
      ],
    };

    const plan = await buildInstallPlan({
      manifest,
      stackContext: { detectedPacks: ['core'] },
      templatesRoot,
      variables: {},
      projectRoot,
      selectedAdapterItemIds: null,
    });

    const entry = plan.entries.find((item) => item.id === 'gitignore-root');
    expect(entry).toBeDefined();
    expect(entry.sourcePath).toBeNull();
    expect(entry.renderedContent).toContain('node_modules/');
    expect(entry.renderedContent).toContain('.DS_Store');
  });

  it('an npm install (where npm renamed .gitignore to .npmignore) uses the shipped template, not the fallback', async () => {
    await fs.writeFile(path.join(templatesRoot, '.npmignore'), '# shipped\nnode_modules/\n.env.local\ndist/\n');
    const manifest = {
      autoDiscoverTemplates: false,
      items: [{
        id: 'gitignore-root', type: 'config', sourceTemplate: '.gitignore', targetPath: '.gitignore',
        mergeStrategy: 'overwrite_with_backup', packs: [], requires: [],
      }],
    };
    const plan = await buildInstallPlan({
      manifest, stackContext: { detectedPacks: ['core'] }, templatesRoot, variables: {}, projectRoot, selectedAdapterItemIds: null,
    });
    const entry = plan.entries.find((item) => item.id === 'gitignore-root');
    expect(entry.renderedContent).toBe('# shipped\nnode_modules/\n.env.local\ndist/\n');
  });

  it('a source checkout whose .npmignore holds npm publish rules still gets the short fallback', async () => {
    await fs.writeFile(path.join(templatesRoot, '.npmignore'), '# npm publish rules\n.DS_Store\n');
    const manifest = {
      autoDiscoverTemplates: false,
      items: [{
        id: 'gitignore-root', type: 'config', sourceTemplate: '.gitignore', targetPath: '.gitignore',
        mergeStrategy: 'overwrite_with_backup', packs: [], requires: [],
      }],
    };
    const plan = await buildInstallPlan({
      manifest, stackContext: { detectedPacks: ['core'] }, templatesRoot, variables: {}, projectRoot, selectedAdapterItemIds: null,
    });
    expect(plan.entries.find((item) => item.id === 'gitignore-root').renderedContent).toContain('node_modules/');
  });

  it('a normal plan with all templates present is unchanged', async () => {
    await fs.writeFile(path.join(templatesRoot, 'a.md'), 'A content');
    await fs.writeFile(path.join(templatesRoot, 'b.md'), 'B content');

    const manifest = {
      autoDiscoverTemplates: false,
      items: [
        {
          id: 'a',
          type: 'config',
          sourceTemplate: 'a.md',
          targetPath: 'a.md',
          mergeStrategy: 'overwrite_with_backup',
          packs: ['core'],
          requires: [],
        },
        {
          id: 'b',
          type: 'config',
          sourceTemplate: 'b.md',
          targetPath: 'b.md',
          mergeStrategy: 'overwrite_with_backup',
          packs: ['core'],
          requires: [],
        },
      ],
    };

    const plan = await buildInstallPlan({
      manifest,
      stackContext: { detectedPacks: ['core'] },
      templatesRoot,
      variables: {},
      projectRoot,
      selectedAdapterItemIds: null,
    });

    expect(plan.entries.map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(plan.entries[0].renderedContent).toBe('A content');
    expect(plan.entries[1].renderedContent).toBe('B content');
  });

  it('a non-ENOENT stat failure on an excluded item still throws', async () => {
    // Create a regular file, then reference a path that traverses through it
    // as if it were a directory, producing ENOTDIR instead of ENOENT.
    await fs.writeFile(path.join(templatesRoot, 'regular-file'), 'not a directory');

    const manifest = {
      autoDiscoverTemplates: false,
      items: [
        {
          id: 'ghost',
          type: 'config',
          sourceTemplate: 'regular-file/nested.md',
          targetPath: 'ghost.md',
          mergeStrategy: 'overwrite_with_backup',
          packs: ['frontend'],
          requires: [],
        },
      ],
    };

    await expect(
      buildInstallPlan({
        manifest,
        stackContext: { detectedPacks: ['core'] },
        templatesRoot,
        variables: {},
        projectRoot,
        selectedAdapterItemIds: null,
      }),
    ).rejects.toMatchObject({ code: 'ENOTDIR' });
  });

  it("auto-discovery still skips files under an excluded item's directory when that directory exists", async () => {
    const excludedDir = path.join(templatesRoot, 'excluded-dir');
    await fs.mkdir(excludedDir, { recursive: true });
    await fs.writeFile(path.join(excludedDir, 'inner.md'), 'inner content');

    const manifest = {
      autoDiscoverTemplates: true,
      items: [
        {
          id: 'excluded',
          type: 'config',
          sourceTemplate: 'excluded-dir',
          targetPath: 'excluded-dir',
          mergeStrategy: 'overwrite_with_backup',
          packs: ['frontend'],
          requires: [],
        },
      ],
    };

    const plan = await buildInstallPlan({
      manifest,
      stackContext: { detectedPacks: ['core'] },
      templatesRoot,
      variables: {},
      projectRoot,
      selectedAdapterItemIds: null,
    });

    const autoEntry = plan.entries.find((entry) => entry.id.includes('inner.md'));
    expect(autoEntry).toBeUndefined();
  });
});

describe('buildInstallPlan — self-install doc protection', () => {
  function docManifest() {
    return {
      autoDiscoverTemplates: false,
      items: [
        {
          id: 'docs-prompt-caching',
          type: 'config',
          sourceTemplate: 'docs/PROMPT_CACHING.md',
          targetPath: 'docs/PROMPT_CACHING.md',
          mergeStrategy: 'overwrite_with_backup',
          packs: ['core'],
          requires: [],
        },
        {
          id: 'claude-md',
          type: 'config',
          sourceTemplate: 'CLAUDE.md',
          targetPath: 'CLAUDE.md',
          mergeStrategy: 'overwrite_with_backup',
          packs: ['core'],
          requires: [],
        },
      ],
    };
  }

  it('downgrades docs overwrites to skip when templates live inside the target (repo self-install)', async () => {
    await fs.writeFile(path.join(templatesRoot, 'CLAUDE.md'), 'claude template');
    const docsDir = path.join(templatesRoot, 'docs');
    await fs.mkdir(docsDir, { recursive: true });
    await fs.writeFile(path.join(docsDir, 'PROMPT_CACHING.md'), 'distilled copy');

    // projectRoot === tmpDir, so templatesRoot is inside it — the self-install shape.
    const plan = await buildInstallPlan({
      manifest: docManifest(),
      stackContext: { detectedPacks: ['core'] },
      templatesRoot,
      variables: {},
      projectRoot: tmpDir,
      selectedAdapterItemIds: null,
    });

    const docEntry = plan.entries.find((entry) => entry.id === 'docs-prompt-caching');
    const claudeEntry = plan.entries.find((entry) => entry.id === 'claude-md');
    expect(docEntry.mergeStrategy).toBe('skip');
    // Root CLAUDE.md/AGENTS.md carry the repo-only Release Policy — never overwritten here.
    expect(claudeEntry.mergeStrategy).toBe('skip');
  });

  it('downgrades docs overwrites when the target package.json declares the UKit package name', async () => {
    const externalTemplates = path.join(tmpDir, 'external-templates');
    await fs.mkdir(externalTemplates, { recursive: true });
    await fs.writeFile(path.join(externalTemplates, 'CLAUDE.md'), 'claude template');
    const docsDir = path.join(externalTemplates, 'docs');
    await fs.mkdir(docsDir, { recursive: true });
    await fs.writeFile(path.join(docsDir, 'PROMPT_CACHING.md'), 'distilled copy');
    await fs.writeFile(
      path.join(projectRoot, 'package.json'),
      JSON.stringify({ name: '@ngockhoale/ukit' }),
    );

    const plan = await buildInstallPlan({
      manifest: docManifest(),
      stackContext: { detectedPacks: ['core'] },
      templatesRoot: externalTemplates,
      variables: {},
      projectRoot,
      selectedAdapterItemIds: null,
    });

    expect(plan.entries.find((entry) => entry.id === 'docs-prompt-caching').mergeStrategy).toBe('skip');
    expect(plan.entries.find((entry) => entry.id === 'claude-md').mergeStrategy).toBe('skip');
  });

  it('keeps docs overwrite behavior for an ordinary downstream project', async () => {
    await fs.writeFile(path.join(templatesRoot, 'CLAUDE.md'), 'claude template');
    const docsDir = path.join(templatesRoot, 'docs');
    await fs.mkdir(docsDir, { recursive: true });
    await fs.writeFile(path.join(docsDir, 'PROMPT_CACHING.md'), 'shipped copy');
    await fs.writeFile(
      path.join(projectRoot, 'package.json'),
      JSON.stringify({ name: 'some-downstream-app' }),
    );

    const plan = await buildInstallPlan({
      manifest: docManifest(),
      stackContext: { detectedPacks: ['core'] },
      templatesRoot,
      variables: {},
      projectRoot,
      selectedAdapterItemIds: null,
    });

    expect(plan.entries.find((entry) => entry.id === 'docs-prompt-caching').mergeStrategy).toBe('overwrite_with_backup');
    // Downstream projects still get UKit-managed CLAUDE.md refreshed.
    expect(plan.entries.find((entry) => entry.id === 'claude-md').mergeStrategy).toBe('overwrite_with_backup');
  });

  // A project that installs UKit locally has templates under
  // `node_modules/@ngockhoale/ukit/templates` — inside projectRoot, but NOT the repo layout.
  // Treating that as a self-install downgraded every docs entry to skip, so `ukit update`
  // silently stopped refreshing that project's docs.
  it('keeps docs overwrite behavior when UKit is installed under node_modules', async () => {
    const localPackageRoot = path.join(projectRoot, 'node_modules', '@ngockhoale', 'ukit');
    const localTemplates = path.join(localPackageRoot, 'template_project');
    const docsDir = path.join(localTemplates, 'docs');
    await fs.mkdir(docsDir, { recursive: true });
    await fs.writeFile(path.join(localTemplates, 'CLAUDE.md'), 'claude template');
    await fs.writeFile(path.join(docsDir, 'PROMPT_CACHING.md'), 'shipped copy');
    await fs.writeFile(
      path.join(projectRoot, 'package.json'),
      JSON.stringify({ name: 'downstream-with-local-ukit' }),
    );

    const plan = await buildInstallPlan({
      manifest: docManifest(),
      stackContext: { detectedPacks: ['core'] },
      templatesRoot: localTemplates,
      variables: {},
      projectRoot,
      selectedAdapterItemIds: null,
    });

    expect(plan.entries.find((entry) => entry.id === 'docs-prompt-caching').mergeStrategy).toBe('overwrite_with_backup');
    // Downstream projects still get UKit-managed CLAUDE.md refreshed.
    expect(plan.entries.find((entry) => entry.id === 'claude-md').mergeStrategy).toBe('overwrite_with_backup');
  });
});
