// Workspace (monorepo) design discovery for the uiux helpers (bug hunt 24).
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { discoverDesignContext } from '../../template_project/.claude/ukit/uiux/context.mjs';

const dirs = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

const project = (files) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-uiux-ws-'));
  dirs.push(root);
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.join(root, path.dirname(name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), body);
  }
  return root;
};

describe('uiux design discovery in a workspace', () => {
  it.each([
    ['package.json', { 'package.json': '{"workspaces":["apps/*"]}' }],
    ['pnpm-workspace.yaml', { 'package.json': '{}', 'pnpm-workspace.yaml': 'packages:\n  - apps/*\n' }],
  ])('reads the UI stack of workspace members declared in %s', (_name, rootFiles) => {
    const root = project({ ...rootFiles, 'apps/web/package.json': '{"dependencies":{"react":"18.2.0","tailwindcss":"3.4.0"}}' });
    expect(discoverDesignContext(root)).toMatchObject({ framework: 'react', styling: 'tailwind', versions: { react: 18, tailwind: 3 } });
    fs.writeFileSync(path.join(root, 'apps/web/package.json'), '{"dependencies":{"vue":"3.4.0"}}');
    expect(discoverDesignContext(root)).toMatchObject({ framework: 'vue', versions: { vue: 3 } });
  });

  const manifest = (dependencies, extra = {}) => JSON.stringify({ dependencies, ...extra });

  it.each([
    ['the root framework wins over a member', { 'package.json': manifest({ react: '18.0.0' }, { workspaces: ['apps/*'] }), 'apps/docs/package.json': manifest({ astro: '4.0.0' }) }, 'react'],
    ['members of different frameworks', { 'package.json': manifest({}, { workspaces: ['apps/*'] }), 'apps/web/package.json': manifest({ vue: '3.0.0' }), 'apps/mobile/package.json': manifest({ 'react-native': '0.74.0' }) }, 'unknown'],
    ['a package outside the workspaces', { 'package.json': manifest({}, { workspaces: { packages: ['packages/*'] } }), 'packages/core/package.json': '{}', 'test/fixtures/nuxt/package.json': manifest({ nuxt: '3.0.0' }) }, 'unknown'],
    ['an excluded member', { 'package.json': '{}', 'pnpm-workspace.yaml': "packages:\n  - 'apps/**'\n  - '!apps/old'\n", 'apps/web/package.json': manifest({ react: '19.0.0' }), 'apps/old/package.json': manifest({ vue: '2.0.0' }) }, 'react'],
    ['an app and a UI package of the same family', { 'package.json': '{}', 'lerna.json': '{}', 'packages/web/package.json': manifest({ next: '15.0.0', react: '19.0.0' }), 'packages/ui/package.json': manifest({ react: '19.0.0' }) }, 'next'],
    ['a member that is not valid', { 'package.json': manifest({}, { workspaces: ['a', 'b'] }), 'a/package.json': '{bad', 'b/package.json': 'null' }, 'unknown'],
  ])('picks the workspace framework: %s', (_name, files, framework) => {
    expect(discoverDesignContext(project(files)).framework).toBe(framework);
  });

  it('keeps the Tailwind of an app beside a UI package that only has Radix', () => {
    const root = project({
      'package.json': manifest({}, { workspaces: ['apps/*', 'packages/*'] }),
      'apps/web/package.json': manifest({ next: '15.0.0', tailwindcss: '4.0.0' }),
      'packages/ui/package.json': manifest({ '@radix-ui/react-dialog': '1.0.0' }),
    });
    expect(discoverDesignContext(root)).toMatchObject({ styling: 'tailwind', componentLibraries: ['radix', 'tailwind'] });
  });

  it('does not mix the versions or CSS libraries of two apps', () => {
    const root = project({
      'package.json': manifest({}, { workspaces: ['apps/*'] }),
      'apps/legacy/package.json': manifest({ react: '17.0.0', bootstrap: '4.0.0' }),
      'apps/web/package.json': manifest({ react: '19.0.0', tailwindcss: '4.0.0' }),
    });
    expect(discoverDesignContext(root)).toMatchObject({ framework: 'react', styling: 'plain-css', competingCss: false, componentLibraries: [], versions: { react: null, tailwind: null, bootstrap: null } });
  });

  it.each([
    ['styled-components', { 'styled-components': '6.0.0' }, 'plain-css'],
    ['Emotion', { '@mui/material': '6.0.0', '@emotion/react': '11.0.0' }, 'plain-css'],
    ['vanilla-extract', { '@vanilla-extract/css': '1.0.0' }, 'plain-css'],
    ['a component library only', { antd: '5.0.0' }, 'tailwind'],
  ])('counts %s in an app without Tailwind as a rival only when it is a way of styling', (_name, admin, styling) => {
    const root = project({
      'package.json': manifest({}, { workspaces: ['apps/*'] }),
      'apps/admin/package.json': manifest({ react: '19.0.0', ...admin }),
      'apps/web/package.json': manifest({ react: '19.0.0', tailwindcss: '4.0.0' }),
    });
    expect(discoverDesignContext(root).styling).toBe(styling);
  });

  it('does not point a Vue app at frontend-vue when that skill is not installed', async () => {
    const source = fileURLToPath(new URL('../../template_project/.claude/ukit/uiux/route.mjs', import.meta.url));
    const root = project({ '.claude/ukit/uiux/route.mjs': fs.readFileSync(source, 'utf8') });
    const { routeDesign } = await import(pathToFileURL(path.join(root, '.claude/ukit/uiux/route.mjs')).href);
    const hints = () => routeDesign({ isUi: true }, { framework: 'vue' }).hints;
    expect(hints()).toEqual([]);
    fs.mkdirSync(path.join(root, '.claude/skills/frontend-vue'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude/skills/frontend-vue/SKILL.md'), 'x');
    expect(hints()).toEqual(['.claude/skills/frontend-vue/SKILL.md']);
  });
});
