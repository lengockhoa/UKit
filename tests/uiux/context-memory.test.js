import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './_uiux.js';
import { discoverDesignContext, cachePath } from '../../template_project/.claude/ukit/uiux/context.mjs';
import { initDesignMemory, readDesignMemory, recordDecision, scopeMatches } from '../../template_project/.claude/ukit/uiux/memory.mjs';

let p; afterEach(() => p?.cleanup());
const pj = (o) => JSON.stringify(o);

describe('discoverDesignContext', () => {
  it('vue + antd', () => {
    p = tmpProject({ 'package.json': pj({ dependencies: { vue: '3', 'ant-design-vue': '4' }, scripts: { dev: 'vite' } }), 'src/components/A.vue': '<template/>' });
    const c = discoverDesignContext(p.root);
    expect(c.framework).toBe('vue'); expect(c.componentLibraries).toContain('ant-design-vue'); expect(c.devScripts).toEqual(['dev']);
    expect(c.componentDirs).toEqual([{ path: 'src/components', count: 1 }]);
  });
  it('next + shadcn + tailwind', () => {
    p = tmpProject({ 'package.json': pj({ dependencies: { next: '15', react: '19', '@radix-ui/react-dialog': '1' }, devDependencies: { tailwindcss: '4', '@playwright/test': '1' } }), 'components.json': '{}', 'tailwind.config.ts': 'export default {}', 'playwright.config.ts': '' });
    const c = discoverDesignContext(p.root);
    expect(c.framework).toBe('next'); expect(c.componentLibraries).toEqual(expect.arrayContaining(['shadcn', 'tailwind', 'radix']));
    expect(c.styling).toBe('tailwind'); expect(c.tokenFiles).toContain('tailwind.config.ts'); expect(c.hasComponentsJson).toBe(true);
    expect(c.testHarness.playwright).toBe(true); expect(c.testHarness.playwrightConfig).toBe('playwright.config.ts');
  });
  it('plain html, css custom properties as tokens, skips node_modules', () => {
    p = tmpProject({ 'index.html': '<html/>', 'style.css': ':root{--brand:#123}', 'node_modules/x/tokens.json': '{}' });
    const c = discoverDesignContext(p.root);
    expect(c.framework).toBe('plain-html'); expect(c.tokenFiles).toEqual(['style.css']); expect(c.maturity).toBe('emerging');
  });
  it('nothing detected: unknown + none', () => { p = tmpProject({ 'README.md': 'x' }); const c = discoverDesignContext(p.root); expect(c.framework).toBe('unknown'); expect(c.maturity).toBe('none'); });
  it('cache hit, invalidated by token-file change, forced by refresh', () => {
    p = tmpProject({ 'package.json': pj({}), 'tailwind.config.ts': 'a' });
    expect(discoverDesignContext(p.root).cache).toBe('miss'); expect(fs.existsSync(cachePath(p.root))).toBe(true);
    expect(discoverDesignContext(p.root).cache).toBe('hit');
    fs.writeFileSync(path.join(p.root, 'tailwind.config.ts'), 'changed contents'); 
    expect(discoverDesignContext(p.root).cache).toBe('miss');
    expect(discoverDesignContext(p.root).cache).toBe('hit');
    expect(discoverDesignContext(p.root, { refresh: true }).cache).toBe('refresh');
  });
  it('cache invalidated when a component dir gains a file', () => {
    p = tmpProject({ 'package.json': pj({}), 'src/components/A.vue': 'x' });
    discoverDesignContext(p.root); fs.writeFileSync(path.join(p.root, 'src/components/B.vue'), 'x');
    const c = discoverDesignContext(p.root); expect(c.cache).toBe('miss'); expect(c.componentDirs[0].count).toBe(2);
  });
});

describe('design memory', () => {
  const ctx = (root) => discoverDesignContext(root);
  it('init creates DESIGN.md referencing tokens by path, names only for components', () => {
    p = tmpProject({ 'package.json': pj({ dependencies: { vue: '3' } }), 'tailwind.config.ts': 'export default { colors: { brand: "#ff00aa" } }', 'src/components/Card.vue': 'x' });
    const r = initDesignMemory(p.root, ctx(p.root)); expect(r).toMatchObject({ created: true, path: 'DESIGN.md' });
    const t = fs.readFileSync(path.join(p.root, 'DESIGN.md'), 'utf8');
    expect(t).toMatch(/Source of truth: `tailwind\.config\.ts`/); expect(t).not.toMatch(/ff00aa/);
    expect(t).toMatch(/- Card/); expect(t).toMatch(/\(inferred — confirm\)/); expect(t).toMatch(/WCAG 2\.2 AA/);
    for (const s of ['Scoped overrides', 'Decisions log', 'UX writing', 'Data visualization']) expect(t).toContain(`## ${s}`);
  });
  it('never overwrites, even with force', () => {
    p = tmpProject({ 'DESIGN.md': 'mine' });
    expect(initDesignMemory(p.root, {})).toMatchObject({ created: false, reason: 'exists' });
    expect(initDesignMemory(p.root, {}, { force: true }).created).toBe(false);
    expect(fs.readFileSync(path.join(p.root, 'DESIGN.md'), 'utf8')).toBe('mine');
  });
  it('reuses an existing equivalent and creates no second file', () => {
    p = tmpProject({ '.interface-design/system.md': '# system\n## Decisions log\n' });
    expect(initDesignMemory(p.root, {})).toMatchObject({ created: false, path: '.interface-design/system.md' });
    expect(fs.existsSync(path.join(p.root, 'DESIGN.md'))).toBe(false);
    expect(recordDecision(p.root, { text: 'Use 8px grid', why: 'consistency', status: 'proposed' }).ok).toBe(true);
    expect(fs.readFileSync(path.join(p.root, '.interface-design/system.md'), 'utf8')).toMatch(/Use 8px grid/);
    expect(ctx(p.root).designMemory).toBe('.interface-design/system.md');
  });
  it('scope override only visible to a matching route', () => {
    p = tmpProject({ 'package.json': pj({}) }); initDesignMemory(p.root, {});
    recordDecision(p.root, { text: 'Dense tables', why: 'ops users', status: 'approved', evidence: 'docs/x.md', scope: 'src/admin/**' });
    recordDecision(p.root, { text: 'Global rule', why: 'all', status: 'proposed' });
    const admin = readDesignMemory(p.root, { scope: 'src/admin/users/List.vue' }); const shop = readDesignMemory(p.root, { scope: 'src/shop/Cart.vue' }); const none = readDesignMemory(p.root);
    expect(admin.text).toMatch(/Dense tables/); expect(admin.appliedScopes).toEqual(['src/admin/**']);
    expect(shop.text).not.toMatch(/Dense tables/); expect(none.text).not.toMatch(/Dense tables/);
    expect(shop.text).toMatch(/Global rule/); expect(shop.skippedScopes).toEqual(['src/admin/**']);
  });
  it('approved decision is not silently changed; proposed can be refined', () => {
    p = tmpProject({}); initDesignMemory(p.root, {});
    expect(recordDecision(p.root, { text: 'Use Inter', why: 'brand', status: 'approved', evidence: 'brand.pdf' }).verified).toBe(true);
    const c = recordDecision(p.root, { text: 'use  inter', why: 'changed mind', status: 'proposed' });
    expect(c.ok).toBe(false); expect(c.conflict).toBe(true);
    expect(fs.readFileSync(path.join(p.root, 'DESIGN.md'), 'utf8')).not.toMatch(/changed mind/);
    recordDecision(p.root, { text: 'Rounded cards', why: 'soft', status: 'proposed' });
    expect(recordDecision(p.root, { text: 'Rounded cards', why: 'friendlier', status: 'approved', evidence: 'a' }).updated).toBe(true);
  });
  it('approved without evidence is not "verified"; init required first', () => {
    p = tmpProject({}); expect(recordDecision(p.root, { text: 'a', why: 'b' }).ok).toBe(false);
    initDesignMemory(p.root, {}); expect(recordDecision(p.root, { text: 'a', why: 'b', status: 'approved' }).verified).toBe(false);
  });
  it('scopeMatches: prefix, *, **', () => {
    expect(scopeMatches('src/admin', 'src/admin/a/b.vue')).toBe(true); expect(scopeMatches('src/admin/*', 'src/admin/a.vue')).toBe(true);
    expect(scopeMatches('src/admin/*', 'src/admin/a/b.vue')).toBe(false); expect(scopeMatches('**/*.vue', 'src/a/b.vue')).toBe(true);
    expect(scopeMatches('/settings', '/settings')).toBe(true); expect(scopeMatches('src/admin', 'src/administrator/x')).toBe(false);
  });
});

describe('stack versions and theme', () => {
  it('tailwind v3 (config, dep range) vs v4 (css-first, no dep range)', () => {
    p = tmpProject({ 'package.json': pj({ devDependencies: { tailwindcss: '^3.4.1' } }), 'tailwind.config.js': "module.exports = { darkMode: 'class' }" });
    let c = discoverDesignContext(p.root); expect(c.versions.tailwind).toBe(3); expect(c.themeMechanism).toBe('class'); p.cleanup();
    p = tmpProject({ 'package.json': pj({ devDependencies: { tailwindcss: '^4' } }) }); expect(discoverDesignContext(p.root).versions.tailwind).toBe(4); p.cleanup();
    p = tmpProject({ 'package.json': pj({}), 'src/app.css': '@import "tailwindcss";\n@theme { --color-brand: red }' });
    c = discoverDesignContext(p.root); expect(c.versions.tailwind).toBe(4); expect(c.componentLibraries).toContain('tailwind'); p.cleanup();
    p = tmpProject({ 'package.json': pj({}), 'tailwind.config.js': 'module.exports = {}' }); expect(discoverDesignContext(p.root).versions.tailwind).toBe(3);
  });
  it('bootstrap 5 + data-bs-theme, vite buildTool, browserslist', () => {
    p = tmpProject({ 'package.json': pj({ dependencies: { bootstrap: '~5.3.0', vue: '^3.4' }, devDependencies: { vite: '5' }, browserslist: ['>0.5%', 'not dead'] }), 'src/main.scss': '[data-bs-theme="dark"]{--x:1}' });
    const c = discoverDesignContext(p.root);
    expect(c.versions).toMatchObject({ bootstrap: 5, vue: 3 }); expect(c.themeMechanism).toBe('bootstrap-color-modes'); expect(c.buildTool).toBe('vite'); expect(c.browserslist).toMatch(/not dead/);
  });
  it('nuxt-ui, reka-ui, react-aria, ark-ui detected; media theme', () => {
    p = tmpProject({ 'package.json': pj({ dependencies: { nuxt: '^3.10', '@nuxt/ui': '^2', 'reka-ui': '1', 'react-aria-components': '1', '@ark-ui/vue': '1' } }), 'a.css': '@media (prefers-color-scheme: dark){a{color:red}}' });
    const c = discoverDesignContext(p.root);
    expect(c.componentLibraries).toEqual(expect.arrayContaining(['nuxt-ui', 'reka-ui', 'react-aria', 'ark-ui'])); expect(c.versions.nuxt).toBe(3); expect(c.themeMechanism).toBe('media'); expect(c.buildTool).toBe('nuxt');
  });
  it('competingCss only with 2+ frameworks', () => {
    p = tmpProject({ 'package.json': pj({ dependencies: { tailwindcss: '3', bootstrap: '5' } }) }); expect(discoverDesignContext(p.root).competingCss).toBe(true); p.cleanup();
    p = tmpProject({ 'package.json': pj({ dependencies: { tailwindcss: '3' } }) }); expect(discoverDesignContext(p.root).competingCss).toBe(false);
  });
  it('memory skeleton has Architecture layers mapped to detected paths', () => {
    p = tmpProject({ 'package.json': pj({ dependencies: { '@radix-ui/react-dialog': '1' } }), 'src/tokens.css': ':root{--a:1}', 'src/components/DataTable.tsx': 'x', 'src/layouts/Main.tsx': 'x' });
    initDesignMemory(p.root, discoverDesignContext(p.root));
    const t = fs.readFileSync(path.join(p.root, 'DESIGN.md'), 'utf8');
    expect(t).toContain('## Architecture layers'); expect(t).toMatch(/1\. Design tokens — `src\/tokens\.css` \(inferred — confirm\)/);
    expect(t).toMatch(/Accessible UI primitives — radix/); expect(t).toMatch(/Screen patterns — DataTable/); expect(t).toMatch(/Layout primitives — `src\/layouts`/); expect(t).toMatch(/8\. Feature implementations — TODO/);
  });
});
