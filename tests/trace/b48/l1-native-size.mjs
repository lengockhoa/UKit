// b48 lane 1: does the size rule in native.mjs pick the cheaper path? Three arms of the installed index command on the same project:
//   js = UKIT_NATIVE=0, native = UKIT_NATIVE=1 (every size), chosen = no override (what users run).
//   node l1-native-size.mjs make <dir> <repo>       writes the projects (real files of the repo picked by a fixed seed, and generated short files)
//   node l1-native-size.mjs run <dir> <rounds> <name...>   prints one JSON object with every raw sample
//   node l1-native-size.mjs ops <dir> <rounds> <name...>   the same for each batch on its own, one fresh process per sample
// The expectation is fixed here, before any run: `chosen` is not slower than the better of the two fixed arms by more than TOLERANCE.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const TOLERANCE = Object.freeze({ factor: 1.1, ms: 15 });
export const PROJECTS = [['real', 10], ['real', 50], ['real', 100], ['real', 300], ['real', 700], ['real', 2000], ['short', 60], ['short', 300], ['short', 1000], ['short', 2000], ['short', 6000]];
export const ARMS = { js: '0', native: '1', chosen: '' };
const ORDERS = [['js', 'native', 'chosen'], ['chosen', 'js', 'native'], ['native', 'chosen', 'js']];
const short = (i) => `import { f0 } from './m0.js';\n${Array.from({ length: 12 }, (_, k) => `/* block "q" ${k} */ export function f${i}_${k}(a) { return 'a//b' + a; } // tail`).join('\n')}\nexport const f${i} = f0;\n`;
export const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
export function summarize(samples) {
  const of = (arm, k) => median(samples.filter((s) => s.arm === arm).map((s) => s[k]));
  const medians = Object.fromEntries(Object.keys(ARMS).map((a) => [a, { wallMs: of(a, 'wallMs'), cpuMs: of(a, 'cpuMs') }]));
  const best = Math.min(medians.js.wallMs, medians.native.wallMs);
  return { rounds: samples.length / 3, medians, sameIndex: new Set(samples.map((s) => s.index)).size === 1, withinTolerance: medians.chosen.wallMs <= best * TOLERANCE.factor + TOLERANCE.ms };
}
function make(dir, repo) {
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const list = execFileSync('git', ['ls-files'], { cwd: repo, encoding: 'utf8', maxBuffer: 1e8 }).split('\n').filter((f) => /\.(m?js|cjs|tsx?|jsx|py|go|rs|vue)$/.test(f) && !f.startsWith('.')).map((f) => [rnd(), f]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  for (const [kind, n] of PROJECTS) {
    const root = path.join(dir, `${kind}${n}`); const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), text); };
    for (let i = 0; i < n; i += 1) { if (kind === 'short') put(`src/d${i % 50}/m${i}.js`, short(i)); else put(list[i], fs.readFileSync(path.join(repo, list[i]))); }
    fs.cpSync(path.join(repo, '.claude/ukit'), path.join(root, '.claude/ukit'), { recursive: true }); put('.gitignore', '.claude\n.cache\n');
    execFileSync('git', ['init', '-q'], { cwd: root }); execFileSync('git', ['add', '-A'], { cwd: root });
  }
}
const content = (root) => { const h = crypto.createHash('sha256'); for (const f of ['symbols', 'imports', 'calls', 'files', 'tests-map', 'relations']) h.update(JSON.stringify(JSON.parse(fs.readFileSync(path.join(root, '.cache/index', `${f}.json`), 'utf8')), (k, v) => (/generatedAt|mtime|builtAt|updatedAt/i.test(k) ? undefined : v))); return h.digest('hex').slice(0, 16); };
function once(root, arm) {
  fs.rmSync(path.join(root, '.cache/index'), { recursive: true, force: true });
  const load = Number(os.loadavg()[0].toFixed(2)); const t = performance.now(); const mac = process.platform === 'darwin';
  const r = spawnSync('/usr/bin/time', [mac ? '-l' : '-v', process.execPath, path.join(root, '.claude/ukit/index/build-index.mjs')], { cwd: root, env: { ...process.env, UKIT_NATIVE: ARMS[arm], UKIT_NATIVE_BIN: '' }, encoding: 'utf8', maxBuffer: 1e9 });
  const wallMs = Math.round(performance.now() - t); if (r.status !== 0) throw new Error(r.stderr.slice(-500));
  const num = (re) => Number(re.exec(r.stderr)?.[1]); const cpu = mac ? num(/([\d.]+) user/) + num(/([\d.]+) sys/) : num(/User time.*: ([\d.]+)/) + num(/System time.*: ([\d.]+)/);
  return { arm, wallMs, cpuMs: Math.round(cpu * 1000), load, index: content(root), backend: /^backend: (.*)$/m.exec(r.stdout)?.[1] ?? null };
}
// One batch, one arm: the work the index code does for it. `grep` has no exported JS twin; its JS arm reads, lower-cases and searches.
async function op(root, name) {
  const lib = (f) => import(pathToFileURL(path.join(root, '.claude/ukit/index/lib', f)).href); const core = await lib('index-core.mjs'); const native = await lib('native.mjs');
  const js = process.env.UKIT_NATIVE === '0'; const files = JSON.parse(fs.readFileSync(path.join(root, '.cache/index/files.json'), 'utf8')).items.map((f) => f.filePath);
  const pool = async (width, f) => { let i = 0; await Promise.all(Array.from({ length: width }, async () => { while (i < files.length) await f(files[i++]); })); };
  const need = (m) => { if (!m) throw new Error('native did not answer'); return m; }; const read = (f) => fs.promises.readFile(path.join(root, f), 'utf8'); const t = performance.now();
  if (name === 'discover') await core.discoverProjectFiles(root);
  if (name === 'hash') { if (js) await pool(32, (f) => core.hashFileContent(path.join(root, f))); else need(await native.nativeHashFiles(root, files, { maxBytes: 8e6 })); }
  if (name === 'strip') { const m = js ? null : need(await native.nativeStripFiles(root, files, { maxBytes: 8e6 })); for (const f of files) core.extractImports(f, await read(f), m?.get(f) ?? null); }
  if (name === 'grep') { const words = ['lookupwidget', 'renderwidget']; if (js) await pool(24, async (f) => { const s = (await read(f)).toLowerCase(); return words.some((w) => s.includes(w)); }); else for (let i = 0; i < files.length; i += 240) need(await native.nativeGrepFiles(root, files.slice(i, i + 240), words, { maxBytes: 1e6 })); }
  return Number((performance.now() - t).toFixed(1));
}
if (process.argv[1]?.endsWith('l1-native-size.mjs')) {
  const [mode, dir, rounds, ...names] = process.argv.slice(2);
  if (mode === 'make') make(dir, path.resolve(rounds));
  else if (mode === 'op') console.log(await op(dir, rounds));
  else if (mode === 'ops') {
    const out = { kind: 'live', startedAt: new Date().toISOString(), node: process.version, host: `${process.platform}-${process.arch}`, load: Number(os.loadavg()[0].toFixed(2)), projects: [] };
    for (const name of names) {
      const items = JSON.parse(fs.readFileSync(path.join(dir, name, '.cache/index/files.json'), 'utf8')).items; const ops = {};
      for (const o of ['discover', 'hash', 'strip', 'grep']) { ops[o] = { js: [], native: [] }; for (let i = 0; i < Number(rounds); i += 1) for (const arm of i % 2 ? ['js', 'native'] : ['native', 'js']) { const r = spawnSync(process.execPath, [process.argv[1], 'op', path.join(dir, name), o], { encoding: 'utf8', env: { ...process.env, UKIT_NATIVE: ARMS[arm], UKIT_NATIVE_BIN: '' } }); if (r.status !== 0) throw new Error(r.stderr); ops[o][arm].push(Number(r.stdout)); } }
      out.projects.push({ name, files: items.length, kb: Math.round(items.reduce((a, f) => a + f.size, 0) / 1024), medians: Object.fromEntries(Object.entries(ops).map(([k, v]) => [k, { js: median(v.js), native: median(v.native) }])), ops });
    }
    console.log(JSON.stringify(out));
  }
  else {
    const out = { kind: 'live', startedAt: new Date().toISOString(), node: process.version, host: `${process.platform}-${process.arch}`, cpus: os.cpus().length, tolerance: TOLERANCE, projects: [] };
    for (const name of names) {
      const root = path.join(dir, name); once(root, 'js'); once(root, 'native'); // not counted: file cache
      const samples = []; for (let i = 0; i < Number(rounds); i += 1) for (const arm of ORDERS[i % 3]) samples.push(once(root, arm));
      const items = JSON.parse(fs.readFileSync(path.join(root, '.cache/index/files.json'), 'utf8')).items;
      out.projects.push({ name, files: items.length, kb: Math.round(items.reduce((a, f) => a + f.size, 0) / 1024), summary: summarize(samples), samples });
    }
    console.log(JSON.stringify(out));
  }
}
