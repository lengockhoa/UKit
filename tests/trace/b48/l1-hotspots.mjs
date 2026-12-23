// b48 lane 1: where five real workloads of the installed index scripts spend their time, and the most a faster language could save there (V5-16:101).
//   node l1-hotspots.mjs run <project with .claude/ukit> <project with vitest tests and .claude/ukit> <rounds> <empty dir>   prints one JSON object
// `currentMs` is the median wall time of the JavaScript path without a profiler. `hot` comes from one profiled run: the share of the run's
// wall time spent in the hottest named product function (its own frame; loading modules is only part of productMs). Expected effect = what is left when that function costs nothing, the
// upper bound for any rewrite of it: bestCaseMs = currentMs * (1 - share).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = fileURLToPath(import.meta.url);
export const WORTH = 0.1; // fixed before the runs: a rewrite is a candidate only when it could save a tenth of the wall time
export const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const script = (root, name) => path.join(root, '.claude/ukit/index', name);
/** workload -> [which project, node arguments] */
export const WORKLOADS = {
  parsing: ['code', (r) => [HERE, 'parse', r]],
  indexing: ['code', (r) => [script(r, 'build-index.mjs')]],
  discovery: ['code', (r) => [HERE, 'discover', r]],
  validation: ['code', (r) => [script(r, 'verify-context.mjs'), '--target', target(r), 'fix the wrong result']],
  runner: ['tests', (r) => [script(r, 'test-batches.mjs'), 'run']],
};
const target = (r) => JSON.parse(fs.readFileSync(path.join(r, '.cache/index/files.json'), 'utf8')).items.map((f) => f.filePath).find((f) => f.startsWith('src/'));
const lib = (root) => import(pathToFileURL(path.join(root, '.claude/ukit/index/lib/index-core.mjs')).href);

/** Own-frame time per product function of one .cpuprofile, in ms, and the wall time it covers. */
export function hottest(profile) {
  const dt = profile.timeDeltas; const self = new Map(); profile.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + dt[i]));
  const by = new Map(); let product = 0;
  for (const n of profile.nodes) { if (!n.callFrame.url.includes('/.claude/ukit/')) continue; const ms = (self.get(n.id) ?? 0) / 1000; product += ms; if (!n.callFrame.functionName) continue; const k = `${n.callFrame.functionName} ${n.callFrame.url.split('/').at(-1)}`; by.set(k, (by.get(k) ?? 0) + ms); }
  const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, ms]) => ({ name, ms: Number(ms.toFixed(1)) }));
  return { wallMs: Number(((profile.endTime - profile.startTime) / 1000).toFixed(1)), productMs: Number(product.toFixed(1)), top };
}
export function expected(currentMs, hot) { const share = hot.top[0] ? hot.top[0].ms / hot.wallMs : 0; return { share: Number(share.toFixed(3)), bestCaseMs: Number((currentMs * (1 - share)).toFixed(1)), candidate: share >= WORTH }; }

export function run(code, tests, rounds, work, names = Object.keys(WORKLOADS)) {
  const env = { ...process.env, UKIT_NATIVE: '0' }; const out = {};
  const go = (root, args, extra = []) => { const t = performance.now(); const r = spawnSync(process.execPath, [...extra, ...args], { cwd: root, env, encoding: 'utf8', maxBuffer: 1e9 }); if (r.status !== 0) throw new Error(`${args.join(' ')}: ${r.stderr.slice(-400)}${r.stdout.slice(-400)}`); return performance.now() - t; };
  const cold = (name, root) => { if (name === 'indexing') fs.rmSync(path.join(root, '.cache/index'), { recursive: true, force: true }); };
  go(code, [script(code, 'build-index.mjs')]);
  for (const name of names) {
    const [where, args] = WORKLOADS[name]; const root = where === 'code' ? code : tests; const samples = [];
    for (let i = 0; i < rounds; i += 1) { cold(name, root); samples.push({ ms: Number(go(root, args(root)).toFixed(1)), load: Number(os.loadavg()[0].toFixed(1)) }); }
    const dir = path.join(work, name); fs.mkdirSync(dir, { recursive: true }); cold(name, root); go(root, args(root), ['--cpu-prof', '--cpu-prof-interval', '500', '--cpu-prof-dir', dir]);
    const own = path.basename(args(root)[0]); const all = fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
    // the entry file has a frame of its own only when a sample fell on it; without one the longest profile is the workload
    const mine = all.filter((p) => p.nodes.some((n) => n.callFrame.url.endsWith(`/${own}`))); const profiles = mine.length ? mine : all;
    const hot = hottest(profiles.sort((a, b) => b.samples.length - a.samples.length)[0]); const currentMs = median(samples.map((s) => s.ms));
    out[name] = { command: args(root).map((a) => a.replace(root, '<project>').replace(path.dirname(HERE), 'tests/trace/b48')).join(' '), currentMs, samples, hot, expected: expected(currentMs, hot) };
  }
  return out;
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(HERE)) {
  const [mode, a, b, c, d] = process.argv.slice(2);
  if (mode === 'parse') { const core = await lib(a); for (const f of JSON.parse(fs.readFileSync(path.join(a, '.cache/index/files.json'), 'utf8')).items) { const text = fs.readFileSync(path.join(a, f.filePath), 'utf8'); core.extractSymbols(f.filePath, text); core.extractImports(f.filePath, text); } }
  else if (mode === 'discover') await (await lib(a)).discoverProjectFiles(a);
  else console.log(JSON.stringify({ kind: 'live', at: new Date().toISOString(), node: process.version, host: `${process.platform}-${process.arch}`, cpus: os.cpus().length, files: JSON.parse(fs.readFileSync(path.join(a, '.cache/index/files.json'), 'utf8')).items.length, worth: WORTH, workloads: run(a, b, Number(c), d) }));
}
