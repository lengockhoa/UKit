// b48 lane 5: the native backend as an installed consumer gets it (packed UKit, `ukit install`, installed index commands).
// An import hook logs every real spawn of ukit-native, so "native ran" and "JS ran" are observed, not reported.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { prebuildKeyFor } from '../../../src/native/prebuilds.js';
import { REPO, mkBase, packPrefix, project, readJson, sha256, ukit, write } from './l5-installed.js';

export const key = prebuildKeyFor();
export const NAME = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
export const NATIVE = '.claude/ukit/native';
export const OBSERVER = `import cp from 'node:child_process';import fs from 'node:fs';import { syncBuiltinESMExports } from 'node:module';
const real = cp.spawn; const log = (o) => fs.appendFileSync(process.env.L5_OBS, JSON.stringify(o) + '\\n');
cp.spawn = (cmd, args, opts) => { const c = real(cmd, args, opts); if (!/ukit-native/.test(cmd)) return c;
  const t = performance.now(); let op = null; const end = c.stdin.end.bind(c.stdin);
  c.stdin.end = (b) => { const q = JSON.parse(b); op = q.op; log({ start: op, cmd, keys: Object.keys(q).sort(), files: q.files?.length ?? null }); return end(b); };
  const out = []; c.stdout.on('data', (d) => out.push(d));
  c.on('close', (code) => { let ok = null; try { ok = JSON.parse(Buffer.concat(out)).ok; } catch {} log({ end: op, code, ok, ms: Math.round(performance.now() - t) }); }); return c; };
syncBuiltinESMExports();`;
export let base, prefix, root, hook, bin, manifestFile, good, reference;

export const source = (i) => `import { f0 } from './m0.js';\n${Array.from({ length: 12 }, (_, k) => `/* block "q" ${k} */ export function f${i}_${k}(a) { return 'a//b' + a; } // tail`).join('\n')}\nexport const f${i} = f0;\n`;
// Large enough that the shipped size rule (NATIVE_SIZE_RULE in native.mjs) picks native on its own: no override is set here.
export const LARGE = 260;
export const bulky = (i) => `${source(i)}/*\n${`plain words about nothing, line after line, module ${i}\n`.repeat(70)}*/\n`;
export const INDEX = ['symbols.json', 'imports.json', 'calls.json', 'files.json', 'tests-map.json', 'relations.json'];
export const content = (dir) => Object.fromEntries(INDEX.map((f) => [f, JSON.stringify(readJson(path.join(dir, '.cache/index', f)), (k, v) => (/generatedAt|mtime|builtAt|updatedAt/i.test(k) ? undefined : v))]));
/** Run an installed index command cold; returns what the command wrote plus the native processes it really started. */
export function index(script, { dir = root, env = {}, args = [], node = [] } = {}) {
  const obs = path.join(base, 'obs.jsonl'); fs.rmSync(obs, { force: true });
  fs.rmSync(path.join(dir, '.cache/index'), { recursive: true, force: true });
  const t = performance.now();
  const r = spawnSync(process.execPath, [...node, '--import', pathToFileURL(hook).href, path.join(dir, '.claude/ukit/index', script), ...args], { cwd: dir, env: { ...prefix.env, UKIT_NATIVE: '', UKIT_NATIVE_BIN: '', ...env, L5_OBS: obs }, encoding: 'utf8', timeout: 120_000 });
  const log = fs.existsSync(obs) ? fs.readFileSync(obs, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  return { code: r.status, out: r.stdout, err: r.stderr, ms: performance.now() - t, log, ops: log.filter((l) => l.start).map((l) => l.start), content: r.status === 0 ? content(dir) : null };
}
export const status = (env = {}) => JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e', `const n = await import(${JSON.stringify(pathToFileURL(path.join(root, '.claude/ukit/index/lib/native.mjs')).href)}); console.log(JSON.stringify({ dir: n.DEFAULT_NATIVE_DIR, resolved: n.resolveNativeBackend(), before: n.describeNativeCapability(), list: await n.getNativeCapabilities(), after: n.describeNativeCapability() }))`], { env: { ...prefix.env, UKIT_NATIVE: '', UKIT_NATIVE_BIN: '', ...env }, encoding: 'utf8' }).stdout);
export const setManifest = (patch) => fs.writeFileSync(manifestFile, JSON.stringify({ ...good, ...patch }));
export const install = (dir = root, env = {}) => { const r = ukit(prefix, dir, ['install'], { UKIT_NATIVE: '', ...env }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout; };
// an executable that is not a working backend: exits at once without a response
export const plantBroken = () => { fs.writeFileSync(bin, '#!/bin/sh\nexit 3\n'); fs.chmodSync(bin, 0o755); };
export const available = Boolean(key) && fs.existsSync(path.join(REPO, 'prebuilds', key));
export function setup() {
  base = mkBase('native');
  prefix = packPrefix(base);
  hook = write(base, 'observe.mjs', OBSERVER);
  const files = { 'package.json': '{"name":"consumer","type":"module"}', 'src/big.txt': 'x'.repeat(3 * 1024 * 1024) };
  for (let i = 0; i < LARGE; i += 1) files[`src/m${i}.js`] = bulky(i);
  root = project(base, 'p', files, prefix);
  bin = path.join(root, NATIVE, NAME);
  manifestFile = path.join(root, NATIVE, 'manifest.json');
  good = readJson(manifestFile);
  reference = index('build-index.mjs', { env: { UKIT_NATIVE: '0' } });
}
export const teardown = () => { if (base) fs.rmSync(base, { recursive: true, force: true }); };
