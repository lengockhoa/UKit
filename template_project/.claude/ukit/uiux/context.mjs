// context.mjs — bounded, cached discovery of the project's existing design context (framework, libraries, tokens, memory).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.nuxt', '.output', '.svelte-kit', 'coverage', 'vendor', '.ukit', '.claude', '.cache', '.turbo', 'target', 'Pods']);
export const MAX_FILES = 4000; export const MAX_DEPTH = 8;
const MEMORY_CANDIDATES = ['DESIGN.md', 'docs/DESIGN.md', '.ukit/design/DESIGN.md', '.interface-design/system.md', 'design-system.md', 'docs/design-system.md', 'DESIGN_SYSTEM.md'];
const LOCKS = ['package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'bun.lock'];
const CONFIG_RE = /^(tailwind\.config\.[a-z]+|components\.json|vite\.config\.[a-z]+|next\.config\.[a-z]+|nuxt\.config\.[a-z]+|svelte\.config\.[a-z]+|angular\.json|astro\.config\.[a-z]+|playwright\.config\.[a-z]+|cypress\.config\.[a-z]+|pubspec\.yaml|uno\.config\.[a-z]+|postcss\.config\.[a-z]+)$/;
const TOKEN_RE = /(^|\/)(tailwind\.config\.[a-z]+|uno\.config\.[a-z]+|(design-)?tokens?\.(json|css|ts|js)|[^/]*\.tokens\.json|theme\.(ts|js|css|scss)|variables\.(css|scss))$/i;
const COMP_DIRS = /(^|\/)(components?|ui|widgets?)$/;

const rj = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const stat = (f) => { try { const s = fs.statSync(f); return `${s.mtimeMs}:${s.size}`; } catch { return null; } };

const LIB_PKGS = [
  ['mui', /^@mui\//], ['antd', /^antd$/], ['ant-design-vue', /^ant-design-vue$/], ['vuetify', /^vuetify$/], ['element-plus', /^element-plus$/],
  ['primevue', /^primevue$/], ['chakra', /^@chakra-ui\//], ['mantine', /^@mantine\//], ['radix', /^@radix-ui\//], ['headlessui', /^@headlessui\//], ['nuxt-ui', /^@nuxt\/ui$/], ['reka-ui', /^reka-ui$/], ['react-aria', /^(react-aria|react-aria-components|@react-aria\/.+)$/], ['ark-ui', /^@ark-ui\//], ['bulma', /^bulma$/], ['foundation', /^foundation-sites$/],
  ['bootstrap', /^(bootstrap|react-bootstrap|bootstrap-vue)$/], ['quasar', /^quasar$/], ['naive-ui', /^naive-ui$/], ['tailwind', /^tailwindcss$/], ['unocss', /^(unocss|@unocss\/.+)$/],
];
const FRAMEWORKS = [['nuxt', ['nuxt']], ['next', ['next']], ['sveltekit', ['@sveltejs/kit']], ['svelte', ['svelte']], ['astro', ['astro']], ['angular', ['@angular/core']], ['solid', ['solid-js']], ['react-native', ['react-native', 'expo']], ['vue', ['vue']], ['react', ['react']]];

function walk(root) {
  const files = []; let truncated = false;
  const rec = (dir, depth) => {
    if (truncated) return; let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    ents.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of ents) {
      if (files.length >= MAX_FILES) { truncated = true; return; }
      const rel = path.relative(root, path.join(dir, e.name)).split(path.sep).join('/');
      if (e.isDirectory()) { if (!SKIP.has(e.name) && depth < MAX_DEPTH) { files.push(`${rel}/`); rec(path.join(dir, e.name), depth + 1); } } else if (e.isFile()) files.push(rel);
    }
  };
  rec(root, 0);
  return { files, truncated };
}

const isStyleFile = (f) => /\.(css|scss|sass|less|html)$/.test(f) && !f.endsWith('/');
const STYLE_SCAN = 60;
const head = (root, rel) => {
  try { const fd = fs.openSync(path.join(root, rel), 'r'); const b = Buffer.alloc(32768); const n = fs.readSync(fd, b, 0, b.length, 0); fs.closeSync(fd); return b.toString('utf8', 0, n); } catch { return ''; }
};
const major = (range) => { const m = /(\d+)/.exec(String(range ?? '')); return m ? Number(m[1]) : null; };

function themeAndTailwind(root, fileOnly, libs, deps) {
  const styles = fileOnly.filter(isStyleFile).slice(0, STYLE_SCAN).map((f) => head(root, f));
  const cfgs = fileOnly.filter((f) => /(^|\/)tailwind\.config\.[a-z]+$/.test(f)).slice(0, 3).map((f) => head(root, f));
  const css = styles.join('\n'); const cfg = cfgs.join('\n');
  const cssFirst = /@import\s+["']tailwindcss|@theme\b/.test(css);
  let theme = 'none';
  const dm = /darkMode\s*:\s*(?:\[\s*)?['"](class|selector|media)['"]/.exec(cfg);
  if (/data-bs-theme/.test(css) || (libs.includes('bootstrap') && /data-bs-theme/.test(css))) theme = 'bootstrap-color-modes';
  else if (dm && dm[1] === 'media') theme = 'media';
  else if (dm) theme = /data-theme/.test(css) ? 'data-attribute' : 'class';
  else if (/data-theme/.test(css)) theme = 'data-attribute';
  else if (/(^|[\s,}])\.dark\b|html\.dark|\.dark\s/.test(css)) theme = 'class';
  else if (/prefers-color-scheme/.test(css)) theme = 'media';
  return { cssFirst, hasCfg: cfgs.length > 0, theme };
}

function fingerprintOf(root, files) {
  const parts = ['package.json', ...LOCKS, ...MEMORY_CANDIDATES];
  for (const f of files) if (f.endsWith('/package.json')) parts.push(f);
  for (const f of files) if (!f.endsWith('/') && (CONFIG_RE.test(path.posix.basename(f)) || TOKEN_RE.test(f)) && f.split('/').length <= 4) parts.push(f);
  for (const f of files.filter(isStyleFile).slice(0, STYLE_SCAN)) parts.push(f);
  const dirs = files.filter((f) => f.endsWith('/') && COMP_DIRS.test(f.slice(0, -1)));
  const entries = parts.map((p) => `${p}=${stat(path.join(root, p))}`);
  for (const d of dirs) { let l = []; try { l = fs.readdirSync(path.join(root, d)).sort(); } catch { /* ignore */ } entries.push(`${d}=${l.join(',')}`); }
  return crypto.createHash('sha256').update(entries.join('\n')).digest('hex');
}

function cssHasRootVars(root, rel) {
  try { const fd = fs.openSync(path.join(root, rel), 'r'); const b = Buffer.alloc(32768); const n = fs.readSync(fd, b, 0, b.length, 0); fs.closeSync(fd); return /:root\s*\{[^}]*--[a-z]/i.test(b.toString('utf8', 0, n)); } catch { return false; }
}

export const cachePath = (root) => path.join(root, '.ukit', 'storage', 'uiux', 'discovery.json');

export function scanDesignContext(root) {
  const pkg = rj(path.join(root, 'package.json')) ?? {};
  const { files, truncated } = walk(root);
  const fileOnly = files.filter((f) => !f.endsWith('/'));
  const exists = (f) => fs.existsSync(path.join(root, f));
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  // A workspace root declares few dependencies of its own; the UI stack lives in the member packages.
  if (pkg.workspaces || exists('pnpm-workspace.yaml') || exists('lerna.json')) {
    for (const f of fileOnly.filter((x) => x.endsWith('/package.json'))) {
      const member = rj(path.join(root, f)) ?? {};
      for (const [name, range] of Object.entries({ ...member.dependencies, ...member.devDependencies })) deps[name] ??= range;
    }
  }
  const names = Object.keys(deps);
  const ext = (e) => fileOnly.some((f) => f.endsWith(e));

  let framework = 'unknown';
  for (const [id, pk] of FRAMEWORKS) if (pk.some((p) => deps[p])) { framework = id; break; }
  if (framework === 'unknown') {
    if (exists('pubspec.yaml')) framework = 'flutter';
    else if (fileOnly.some((f) => /\.swift$/.test(f)) && fileOnly.some((f) => /\.(xcodeproj|xcworkspace)\/|Package\.swift$/.test(f) || f.endsWith('Package.swift'))) framework = 'swiftui';
    else if (exists('build.gradle.kts') || exists('app/build.gradle') || exists('app/build.gradle.kts')) framework = ext('.kt') ? 'compose' : 'unknown';
    else if (ext('.html')) framework = 'plain-html';
  }

  const componentLibraries = [];
  if (exists('components.json')) componentLibraries.push('shadcn');
  for (const [id, re] of LIB_PKGS) if (names.some((n) => re.test(n))) componentLibraries.push(id);
  if (fileOnly.some((f) => /(^|\/)tailwind\.config\.[a-z]+$/.test(f)) && !componentLibraries.includes('tailwind')) componentLibraries.push('tailwind');
  if (fileOnly.some((f) => /(^|\/)uno\.config\.[a-z]+$/.test(f)) && !componentLibraries.includes('unocss')) componentLibraries.push('unocss');

  let styling = 'plain-css';
  if (componentLibraries.includes('tailwind')) styling = 'tailwind';
  else if (deps['styled-components']) styling = 'styled-components';
  else if (deps['@emotion/react'] || deps['@emotion/styled']) styling = 'emotion';
  else if (deps['@vanilla-extract/css']) styling = 'vanilla-extract';
  else if (fileOnly.some((f) => /\.module\.(css|scss)$/.test(f))) styling = 'css-modules';
  else if (ext('.scss') || ext('.sass')) styling = 'scss';
  else if (!ext('.css') && !ext('.html') && !fileOnly.length) styling = 'unknown';

  const tokenFiles = fileOnly.filter((f) => TOKEN_RE.test(f));
  for (const f of fileOnly) if (/\.css$/.test(f) && !tokenFiles.includes(f) && tokenFiles.length < 40 && cssHasRootVars(root, f)) tokenFiles.push(f);

  const componentDirs = [];
  for (const d of files.filter((f) => f.endsWith('/') && COMP_DIRS.test(f.slice(0, -1)))) {
    const count = fileOnly.filter((f) => f.startsWith(d) && /\.(vue|svelte|tsx|jsx|astro|dart|kt|swift|html)$/.test(f) && !/\.(stories|test|spec)\./.test(f)).length;
    if (count) componentDirs.push({ path: d.slice(0, -1), count });
  }
  const ta = themeAndTailwind(root, fileOnly, componentLibraries, deps);
  if (ta.cssFirst && !componentLibraries.includes('tailwind')) { componentLibraries.push('tailwind'); if (styling === 'plain-css' || styling === 'scss') styling = 'tailwind'; }
  let twMajor = componentLibraries.includes('tailwind') ? major(deps.tailwindcss) : null;
  if (componentLibraries.includes('tailwind') && twMajor == null) twMajor = ta.cssFirst ? 4 : ta.hasCfg ? 3 : null;
  const versions = { tailwind: twMajor, bootstrap: major(deps.bootstrap), vue: major(deps.vue), react: major(deps.react), next: major(deps.next), nuxt: major(deps.nuxt) };
  let buildTool = 'none';
  if (deps.next) buildTool = 'next'; else if (deps.nuxt) buildTool = 'nuxt';
  else if (deps.vite || fileOnly.some((f) => /(^|\/)vite\.config\.[a-z]+$/.test(f))) buildTool = 'vite';
  else if (deps.webpack || fileOnly.some((f) => /(^|\/)webpack\.config\.[a-z]+$/.test(f))) buildTool = 'webpack';
  else if (deps.parcel) buildTool = 'parcel'; else if (deps.esbuild) buildTool = 'esbuild';
  let browserslist = null;
  if (pkg.browserslist) browserslist = typeof pkg.browserslist === 'string' ? pkg.browserslist : JSON.stringify(pkg.browserslist);
  else if (exists('.browserslistrc')) browserslist = head(root, '.browserslistrc').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).join(', ').slice(0, 200) || '.browserslistrc';
  const competingCss = ['tailwind', 'bootstrap', 'unocss', 'bulma', 'foundation'].filter((l) => componentLibraries.includes(l)).length >= 2;
  const designMemory = MEMORY_CANDIDATES.find(exists) ?? null;
  const scripts = pkg.scripts ?? {};
  const devScripts = ['dev', 'start', 'preview', 'storybook'].filter((s) => scripts[s]);
  const pw = fileOnly.find((f) => /(^|\/)playwright\.config\.[a-z]+$/.test(f)); const cy = fileOnly.find((f) => /(^|\/)cypress\.config\.[a-z]+$/.test(f));
  const storybook = Boolean(deps.storybook || names.some((n) => n.startsWith('@storybook/')) || files.includes('.storybook/'));
  const compTotal = componentDirs.reduce((a, c) => a + c.count, 0);
  let maturity = 'none';
  const signals = (tokenFiles.length ? 1 : 0) + (compTotal >= 10 ? 1 : 0) + (componentLibraries.some((l) => !['tailwind', 'unocss'].includes(l)) ? 1 : 0) + (designMemory ? 1 : 0) + (storybook ? 1 : 0);
  if (signals >= 3 || (tokenFiles.length && compTotal >= 20)) maturity = 'established'; else if (signals >= 1 || compTotal > 0) maturity = 'emerging';

  return {
    framework, componentLibraries, styling, tokenFiles, componentDirs, designMemory, storybook,
    hasComponentsJson: exists('components.json'),
    testHarness: { playwright: Boolean(pw || deps['@playwright/test'] || deps.playwright), playwrightConfig: pw ?? null, cypress: Boolean(cy || deps.cypress), cypressConfig: cy ?? null },
    devScripts, maturity, versions, themeMechanism: ta.theme, buildTool, browserslist, competingCss, scanned: { files: fileOnly.length, truncated },
    _fingerprint: fingerprintOf(root, files),
  };
}

/** Discover (cached) design context. `refresh` forces a rescan. */
export function discoverDesignContext(root, { refresh = false } = {}) {
  const cp = cachePath(root);
  const cached = refresh ? null : rj(cp);
  const fresh = scanDesignContext(root);
  if (cached?.fingerprint === fresh._fingerprint && cached.context) return { ...cached.context, cache: 'hit' };
  const { _fingerprint, ...context } = fresh;
  try {
    fs.mkdirSync(path.dirname(cp), { recursive: true });
    fs.writeFileSync(cp, `${JSON.stringify({ fingerprint: _fingerprint, at: new Date().toISOString(), context }, null, 1)}\n`);
  } catch { /* cache is best-effort */ }
  return { ...context, cache: refresh ? 'refresh' : 'miss' };
}

/** Token files from the discovery cache only (no scan) — cheap for hooks. */
export function cachedTokenFiles(root) { const j = rj(cachePath(root)); return j?.context?.tokenFiles ?? []; }
