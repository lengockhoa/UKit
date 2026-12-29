// Regressions for the uiux helpers (bug hunt 24).
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { discoverDesignContext } from '../../template_project/.claude/ukit/uiux/context.mjs';
import { analyzeFile, buildInventory, invCachePath } from '../../template_project/.claude/ukit/uiux/inventory.mjs';
import { auditInPage } from '../../template_project/.claude/ukit/uiux/audit-script.mjs';
import { initDesignMemory, memoryPath } from '../../template_project/.claude/ukit/uiux/memory.mjs';

const dirs = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

describe('uiux helpers', () => {
  it('lists only the own members of a props type, not those of nested types', () => {
    const src = 'type Props = { user: { name: string; id: number }; onSelect?: (value: number, meta: string) => void; compact?: boolean };';
    expect(analyzeFile(src, 'react', 'UserCard').props).toEqual(['user', 'onSelect', 'compact']);
  });

  it('keeps later props after a bracket inside a string literal type', () => {
    const src = "type Props = { sep?: ')' ; open: `(` ; label: string /* ( */; size: 'sm' | 'lg' };";
    expect(analyzeFile(src, 'react', 'Sep').props).toEqual(['sep', 'open', 'label', 'size']);
  });

  it.each([
    ['react', "type Props = { close: '}'; label: string };", ['close', 'label']],
    ['vue', "defineProps<{ open: '{'; size: string }>()", ['open', 'size']],
    ['vue', "export default { props: {\n  // closes with }\n  a: String,\n  b: String,\n} }", ['a', 'b']],
    ['react', "function Card({ close = '}', title }) { return null }", ['close', 'title']],
    ['svelte', "let { close = '}', title } = $props();", ['close', 'title']],
    ['vue', "defineProps({ url: { validator: (v) => /^https?:\\/\\//.test(v) },\n  label: String })", ['url', 'label']],
    ['react', "function Card({ sep = /`/, title }) { return null }", ['sep', 'title']],
    ['vue', "defineProps({ code: { validator: (v) => /[}]/.test(v) },\n  label: String })", ['code', 'label']],
  ])('reads every %s prop when a bracket or slash sits in a literal: %s', (framework, src, props) => {
    expect(analyzeFile(src, framework, 'Card').props).toEqual(props);
  });

  // unbounded class scanning took over 4 s on this input
  it('reads a long line of unclosed regex classes in linear time', () => {
    const src = `export default { props: {\n a: String, x: ${'=/['.repeat(20000)}\n} }`;
    const started = Date.now();
    analyzeFile(src, 'vue', 'Card');
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('skips unclosed type arguments in linear time', () => {
    const started = Date.now();
    analyzeFile(`const A = () => null;\n${'memo<'.repeat(13000)}`, 'react', 'A');
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it.each([
    'React.forwardRef<HTMLButtonElement, ButtonProps>(({ variant, size }, ref) => null)',
    'forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(({ variant, size }, ref) => null)',
    'forwardRef<HTMLButtonElement, { onPick: (v: string) => void }>(({ variant, size }, ref) => null)',
    'memo(forwardRef<HTMLButtonElement, P>(({ variant, size }, ref) => null))',
    'memo<P>(({ variant, size }) => null)',
  ])('reads the props of a wrapped component: %s', (wrapped) => {
    expect(analyzeFile(`const Btn = ${wrapped}`, 'react', 'Btn').props).toEqual(['variant', 'size']);
  });

  it.each([
    ['vue', 'defineProps<{ tên: string; size: string }>()'],
    ['vue', 'defineProps({ tên: String, size: String })'],
    ['svelte', 'export let tên; export let size;'],
    ['react', 'function Card({ tên, size }) {}'],
  ])('reads a prop name with non-ASCII letters: %s %s', (framework, src) => {
    expect(analyzeFile(src, framework, 'Card').props).toEqual(['tên', 'size']);
  });

  it('reads a file again when the cached inventory was written by an older version', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-uiux-'));
    dirs.push(root);
    fs.mkdirSync(path.join(root, 'src', 'components'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'components', 'Card.tsx'), 'type Props = { title: string };');
    const ctx = { componentDirs: [{ path: 'src/components' }] };
    buildInventory(root, ctx);
    const cached = JSON.parse(fs.readFileSync(invCachePath(root), 'utf8'));
    delete cached.version; // the shape older releases wrote
    cached.components[0].props = ['stale'];
    fs.writeFileSync(invCachePath(root), JSON.stringify(cached));
    expect(buildInventory(root, ctx).components[0].props).toEqual(['title']);
  });

  it('reads a slot declared as a method in defineSlots', () => {
    const src = '<script setup lang="ts">\ndefineSlots<{ default(props: { item: string }): any }>()\n</script>';
    expect(analyzeFile(src, 'vue', 'List').slots).toEqual(['default']);
  });

  it('skips a control the browser does not render, such as one inside a closed <details>', () => {
    const node = (tagName, parentElement, shown = true) => ({ tagName, nodeType: 1, id: '', className: '', type: '', parentElement, children: [], childNodes: [], textContent: '', scrollWidth: 10, clientWidth: 10, checkVisibility: () => shown, contains: () => false, querySelectorAll: () => [], matches: () => tagName === 'BUTTON', getAttribute: () => 'x', cs: { display: 'block', visibility: 'visible', opacity: '1', backgroundImage: 'none', overflow: 'visible', overflowX: 'visible' }, getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, width: 10, height: 10, right: 10, bottom: 10 }) });
    const html = node('HTML', null); const body = node('BODY', html);
    body.querySelectorAll = () => [node('BUTTON', body, false)];
    const saved = { window: globalThis.window, document: globalThis.document, getComputedStyle: globalThis.getComputedStyle, CSS: globalThis.CSS };
    Object.assign(globalThis, { window: { innerWidth: 390 }, getComputedStyle: (e) => e.cs, CSS: { escape: (s) => s }, document: { documentElement: html, body, querySelector: () => 1, querySelectorAll: () => [], styleSheets: [] } });
    try { expect(auditInPage({ mobile: true }).findings.filter((f) => f.rule === 'touch-target-size')).toEqual([]); } finally { Object.assign(globalThis, saved); }
  });

  it('does not list a nested component folder as a component in the design memory', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-uiux-'));
    dirs.push(root);
    fs.mkdirSync(path.join(root, 'src', 'components', 'ui'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'components', 'UserCard.tsx'), '');
    fs.writeFileSync(path.join(root, 'src', 'components', 'ui', 'button.tsx'), '');
    initDesignMemory(root, { componentDirs: [{ path: 'src/components' }, { path: 'src/components/ui' }], _root: root });
    const text = fs.readFileSync(path.join(root, memoryPath(root).rel), 'utf8');
    expect(text).toContain('- button');
    expect(text).not.toContain('- ui\n');
  });

  const project = (files) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-uiux-'));
    dirs.push(root);
    for (const [name, body] of Object.entries(files)) {
      fs.mkdirSync(path.join(root, path.dirname(name)), { recursive: true });
      fs.writeFileSync(path.join(root, name), body);
    }
    return root;
  };
  const cli = fileURLToPath(new URL('../../template_project/.claude/ukit/uiux/uiux.mjs', import.meta.url));
  const uiux = (root, ...args) => execFileSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8', timeout: 30000 });

  it.each([
    ['web app/Card.jsx', '"web app/Card.jsx"'],
    ['app/(shop)/page.jsx', '"app/(shop)/page.jsx"'],
    ['routes/users.$id.jsx', "'routes/users.$id.jsx'"],
    ['a!b.jsx', "'a!b.jsx'"],
    ['~/Card.jsx', '"~/Card.jsx"'],
    ['=ls', '"=ls"'],
  ])('prints a debt command a shell can run for %s', (name, quoted) => {
    const root = project({ [name]: 'export const A = () => <div />;\n' });
    expect(uiux(root, 'route', 'make the button prettier', '--files', name)).toContain(`debt --files ${quoted}\``);
  });

  it('names the files it could not check instead of only reporting zero findings', () => {
    const root = project({ 'src/Card.jsx': 'export const A = () => <div />;\n' });
    expect(uiux(root, 'debt', '--files', 'src/Card.jsx,src/Missing.jsx,src')).toMatch(/Not checked[^\n]*: src\/Missing\.jsx, src\n/);
  });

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

  it('does not mix the versions or CSS libraries of two apps', () => {
    const root = project({
      'package.json': manifest({}, { workspaces: ['apps/*'] }),
      'apps/legacy/package.json': manifest({ react: '17.0.0', bootstrap: '4.0.0' }),
      'apps/web/package.json': manifest({ react: '19.0.0', tailwindcss: '4.0.0' }),
    });
    expect(discoverDesignContext(root)).toMatchObject({ framework: 'react', styling: 'plain-css', competingCss: false, componentLibraries: [], versions: { react: null, tailwind: null, bootstrap: null } });
  });

});
