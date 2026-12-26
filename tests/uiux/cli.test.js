import { describe, it, expect, afterEach } from 'vitest';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject, run, chromiumPath } from './_uiux.js';
import { parseArgs, findRoot, stopped } from '../../template_project/.claude/ukit/uiux/uiux.mjs';

let p; afterEach(() => p?.cleanup());
const proj = () => (p = tmpProject({ 'package.json': JSON.stringify({ dependencies: { vue: '3' } }), 'src/components/Card.vue': '<template/>' }));

describe('CLI', () => {
  it('help exits 0; no command / unknown command exit 4', async () => {
    proj();
    expect((await run(p.root, ['--help'])).code).toBe(0);
    expect((await run(p.root, [])).code).toBe(4);
    expect((await run(p.root, ['bogus'])).code).toBe(4);
  });
  it('detect --json shape and usage error', async () => {
    proj();
    const r = await run(p.root, ['detect', 'add a settings page', '--json']);
    expect(r.code).toBe(0); expect(r.json).toMatchObject({ isUi: true }); expect(Object.keys(r.json)).toEqual(expect.arrayContaining(['confidence', 'depth', 'surface', 'interfaceTypes', 'concerns', 'backendOnly', 'reasons']));
    expect((await run(p.root, ['detect', '--json'])).code).toBe(4);
  });
  it('detect with --files and --plan-file', async () => {
    proj(); fs.writeFileSync(path.join(p.root, 'plan.md'), 'new page component and modal');
    expect((await run(p.root, ['detect', 'go', '--plan-file', 'plan.md', '--json'])).json.isUi).toBe(true);
    expect((await run(p.root, ['detect', 'x', '--files', 'src/components/Card.vue,a.sql', '--json'])).json.isUi).toBe(true);
  });
  it('route prints Load line with reference paths and vue hint; json carries load[]', async () => {
    proj();
    const t = await run(p.root, ['route', 'add a billing form to the admin page']);
    expect(t.code).toBe(0); expect(t.out).toMatch(/^Load: \.claude\/skills\/uiux\/references\/product-ui\.md/m); expect(t.out).toMatch(/frontend-vue/); expect(t.out).toMatch(/Design memory: missing/);
    const j = await run(p.root, ['route', 'add a billing form to the admin page', '--json']);
    expect(j.json.load[0]).toBe('.claude/skills/uiux/references/product-ui.md'); expect(j.json.route.precedence).toHaveLength(7);
  });
  it('route on a backend prompt says no design work', async () => {
    proj(); const r = await run(p.root, ['route', 'add a migration for orders table']); expect(r.out).toMatch(/No design work needed/);
  });
  it('context --json then cached; memory init/show/decide flow with exit codes', async () => {
    proj();
    expect((await run(p.root, ['context', '--json'])).json.cache).toBe('miss'); expect((await run(p.root, ['context', '--json'])).json.cache).toBe('hit');
    expect((await run(p.root, ['memory', 'decide', '--text', 'a', '--why', 'b'])).code).toBe(4);
    expect((await run(p.root, ['memory', 'init'])).code).toBe(0); expect((await run(p.root, ['memory', 'init', '--json'])).json.created).toBe(false);
    expect((await run(p.root, ['memory', 'decide', '--text', 'Use Inter', '--why', 'brand', '--status', 'approved', '--evidence', 'x.md'])).code).toBe(0);
    const c = await run(p.root, ['memory', 'decide', '--text', 'Use Inter', '--why', 'other']); expect(c.code).toBe(2); expect(c.out).toMatch(/never silently changed/);
    expect((await run(p.root, ['memory', 'decide', '--why', 'b'])).code).toBe(4); expect((await run(p.root, ['memory'])).code).toBe(4);
    expect((await run(p.root, ['memory', 'show', '--json'])).json.text).toMatch(/Use Inter/);
  });
  it('capabilities exit code follows canRender; critique/status work on empty state', async () => {
    proj();
    const c = await run(p.root, ['capabilities', '--json']); expect(c.code).toBe(c.json.canRender ? 0 : 2); expect(c.json.visionReviewer).toBe('host-model');
    expect((await run(p.root, ['critique', '--json'])).json.continue).toBe(false);
    expect((await run(p.root, ['status', '--json'])).json.runs).toEqual([]);
  });
  it('verify usage errors exit 4; review without run exits 4', async () => {
    proj();
    expect((await run(p.root, ['verify'])).code).toBe(4);
    expect((await run(p.root, ['verify', '--url', 'http://localhost:1', '--viewports', 'zzz'])).code).toBe(4);
    expect((await run(p.root, ['verify', '--url', 'http://localhost:1', '--steps', 'nope.json'])).code).toBe(4);
    expect((await run(p.root, ['verify', '--url', 'http://localhost:1', '--baseline', 'ghost'])).code).toBe(4);
    expect((await run(p.root, ['review', 'record'])).code).toBe(4);
    expect((await run(p.root, ['review', 'record', '--run', 'ghost', '--reviewer', 'h', '--screenshots', 'a.png'])).code).toBe(4);
  });
  it('writes only under .ukit/storage/uiux (and DESIGN.md on memory init)', async () => {
    proj(); await run(p.root, ['context']); await run(p.root, ['route', 'add a page']);
    expect(fs.readdirSync(p.root).sort()).toEqual(['package.json', 'src', '.ukit'].sort());
  });
});

describe('inventory and debt commands', () => {
  it('inventory text + json, query, live usage', async () => {
    proj(); fs.writeFileSync(path.join(p.root, 'src/components/Card.vue'), '<script setup>defineProps<{ size?: "sm" | "lg" }>()</script><template><slot/></template>');
    fs.mkdirSync(path.join(p.root, 'src/pages'), { recursive: true }); fs.writeFileSync(path.join(p.root, 'src/pages/H.vue'), '<script setup>import Card from "../components/Card.vue"</script><template><Card/></template>');
    const t = await run(p.root, ['inventory']); expect(t.code).toBe(0); expect(t.out).toMatch(/Card component src\/components\/Card\.vue props:size variants:size=sm\|lg slots:default used:1/);
    const j = await run(p.root, ['inventory', '--query', 'card', '--json', '--refresh']); expect(j.json.components).toHaveLength(1); expect(j.json.cache).toBe('refresh');
    expect((await run(p.root, ['inventory', '--query', 'zzz', '--json'])).json.components).toEqual([]);
  });
  it('debt text/json, advisory exit 0, baseline delta', async () => {
    proj(); fs.writeFileSync(path.join(p.root, 'src/components/Card.vue'), '<template/><style>.a{color:#f00 !important}</style>');
    const t = await run(p.root, ['debt', '--files', 'src/components/Card.vue']); expect(t.code).toBe(0); expect(t.out).toMatch(/raw-color \(1\)/); expect(t.out).toMatch(/never delete CSS/);
    const j = await run(p.root, ['debt', '--files', 'src/components/Card.vue', '--baseline', 'x', '--json']); expect(j.json.summary['raw-color']).toBe(1);
    expect((await run(p.root, ['debt', '--baseline', 'x', '--json'])).json.delta).toBeTruthy();
  });
  it('route prints Stack, Reuse (with component dirs) and Before done lines', async () => {
    proj(); const t = await run(p.root, ['route', 'add a billing form to the admin page', '--files', 'src/components/Card.vue']);
    expect(t.out).toMatch(/^Stack: stack-vue-nuxt/m); expect(t.out).toMatch(/Reuse: run `uiux\.mjs inventory --query <thing>` before creating any component \(1 components indexed\)/); expect(t.out).toMatch(/Before done: `uiux\.mjs debt --files src\/components\/Card\.vue`/);
  });
  it('context text prints versions/theme/build/competing', async () => {
    proj(); expect((await run(p.root, ['context'])).out).toMatch(/Versions: vue 3 \| theme: none \| build: none/);
  });
});

describe('owner STOP', () => {
  const stop = () => { const dir = path.join(p.root, '.ukit/storage/cache/route-state'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 's1.json'), JSON.stringify({ sessionId: 's1', session_id: 's1', ownerControl: { kind: 'stop', sessionId: 's1', session_id: 's1' } })); };
  it('verify exits 3 and starts nothing', async () => {
    proj(); stop();
    const r = await run(p.root, ['verify', '--url', 'http://localhost:1', '--session', 's1', '--json']);
    expect(r.code).toBe(3); expect(r.json.stopped).toBe(true); expect(fs.existsSync(path.join(p.root, '.ukit/storage/uiux/evidence'))).toBe(false);
  });
  it('guard: other session / none is not stopped', async () => {
    proj(); stop();
    expect(await stopped(p.root, { session: 's1' }, {})).toBe(true); expect(await stopped(p.root, { session: 's2' }, {})).toBe(false); expect(await stopped(p.root, {}, {})).toBe(false);
    expect(await stopped(p.root, {}, { UKIT_SESSION_ID: 's1' })).toBe(true);
  });
});

describe('helpers', () => {
  it('parseArgs handles =, booleans and values', () => {
    expect(parseArgs(['verify', '--url', 'u', '--json', '--keyboard=5', '--reduced-motion']).flags).toEqual({ url: 'u', json: true, keyboard: '5', 'reduced-motion': true });
  });
  it('findRoot walks up to package.json', () => {
    proj(); fs.mkdirSync(path.join(p.root, 'a/b'), { recursive: true }); expect(findRoot(path.join(p.root, 'a/b'))).toBe(p.root);
  });
});

const NODE20 = process.env.UKIT_TEST_NODE20 ?? path.join(os.userInfo().homedir, '.nvm/versions/node/v20.18.3/bin/node');
const UIUX = path.resolve('template_project/.claude/ukit/uiux/uiux.mjs');
describe.skipIf(!fs.existsSync(NODE20))('Node 20 WebSocket re-exec', () => {
  const caps = (env = {}) => { p = tmpProject({ 'package.json': '{}' }); const r = spawnSync(NODE20, [UIUX, 'capabilities', '--json', '--root', p.root], { encoding: 'utf8', env: { ...process.env, ...env } }); return JSON.parse(r.stdout); };
  it('capabilities re-execs with --experimental-websocket: websocket true, no WebSocket limitation', () => {
    const j = caps(); expect(j.websocket).toBe(true); expect(j.limitations.join(' ')).not.toMatch(/WebSocket/);
  }, 30000);
  it('loop guard: UKIT_UIUX_WS_REEXEC preset skips re-exec and reports the limitation', () => {
    const j = caps({ UKIT_UIUX_WS_REEXEC: '1' }); expect(j.websocket).toBe(false); expect(j.limitations.join(' ')).toMatch(/WebSocket.*--experimental-websocket/);
  }, 30000);
  it.skipIf(!chromiumPath())('verify works on Node 20 after exactly one re-exec', () => {
    p = tmpProject({ 'package.json': '{}', 'page.html': '<!doctype html><html lang="en"><head><title>t</title></head><body><main><h1>Hi</h1></main></body></html>' });
    const r = spawnSync(NODE20, [UIUX, 'verify', '--url', `file://${path.join(p.root, 'page.html')}`, '--viewports', 'desktop:800x600', '--json', '--root', p.root], { encoding: 'utf8', env: { ...process.env, UKIT_UIUX_WS_REEXEC: '' }, timeout: 60000 });
    expect(r.status).toBe(0); const j = JSON.parse(r.stdout); expect(j.evidence.perViewport).toHaveLength(1); expect(j.evidence.limitations.join(' ')).not.toMatch(/WebSocket/);
  }, 90000);
});

