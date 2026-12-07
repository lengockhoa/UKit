#!/usr/bin/env node
// UVE scale benchmark: synthetic projects, discovery / closure selection / execution (master §7, §9, Scenario I).
// Usage: node scripts/bench/uve-scale.mjs [--sizes 1000,5000,...] [--full-max 10000] [--keep]
// Every number in the output is tagged measured:true, or a field is explicitly null with a note.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const BASE = process.env.UVE_SCALE_BASE || path.join(os.tmpdir(), 'ukit-uve-scale');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const SIZES = arg('--sizes', '1000,5000,10000,25000,50000,100000').split(',').map(Number);
const FULL_MAX = Number(arg('--full-max', '10000'));
const CASES_PER_FILE = 20;
const FULL_TIMEOUT_MS = 10 * 60 * 1000;

function rng(seed) { let a = seed; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function generate(dir, totalCases) {
  fs.mkdirSync(dir, { recursive: true });
  const files = totalCases / CASES_PER_FILE;
  const rnd = rng(totalCases);
  const LAYERS = 5; const core = 5;
  const perLayer = Math.max(10, Math.ceil(files / 8));
  const mods = []; // {id,file,layer}
  const items = [];
  fs.mkdirSync(path.join(dir, 'src/core'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'fixtures'), { recursive: true });
  for (let i = 0; i < 20; i++) fs.writeFileSync(path.join(dir, `fixtures/f${i}.json`), JSON.stringify({ v: Array.from({ length: 200 }, (_, k) => k * (i + 1)) }));
  for (let i = 0; i < core; i++) {
    const f = `src/core/util${i}.js`;
    fs.writeFileSync(path.join(dir, f), `export const util${i} = (x) => { let s = 0; for (let k = 0; k < 2000; k++) s = (s + x * k + ${i}) % 1000003; return s; };\n`);
    mods.push({ f, layer: 0 });
  }
  for (let L = 1; L <= LAYERS; L++) {
    fs.mkdirSync(path.join(dir, `src/l${L}`), { recursive: true });
    for (let i = 0; i < perLayer; i++) {
      const f = `src/l${L}/m${i}.js`;
      const lower = mods.filter((m) => m.layer === L - 1);
      const deps = new Set([lower[Math.floor(rnd() * lower.length)], lower[Math.floor(rnd() * lower.length)]]);
      if (L > 1) deps.add(mods[Math.floor(rnd() * core)]); // shared utils reach every layer
      const imp = []; const use = [];
      let k = 0;
      for (const d of deps) {
        const rel = path.posix.relative(path.posix.dirname(f), d.f);
        imp.push(`import { ${'fn' + path.basename(d.f, '.js').replace(/\W/g, '')} as d${k} } from '${rel.startsWith('.') ? rel : './' + rel}';`);
        use.push(`d${k}(x)`); items.push({ from: f, to: d.f }); k++;
      }
      // exports use unique names per module
      const name = 'fn' + path.basename(f, '.js');
      fs.writeFileSync(path.join(dir, f), `${imp.join('\n')}\nexport const ${name} = (x) => (${use.join(' + ') || 'x'}) % 1000003;\n`);
      mods.push({ f, layer: L });
    }
  }
  // core exports are named utilN; imports above use fn+basename => fix core to export both names
  for (let i = 0; i < core; i++) { const f = path.join(dir, `src/core/util${i}.js`); fs.appendFileSync(f, `export const fnutil${i} = util${i};\n`); }
  for (let L = 1; L <= LAYERS; L++) for (let i = 0; i < perLayer; i++) { /* module export names are fnm<i>, but several layers share basenames */ }
  // names collide across layers only inside imports of one file; make exports unique by layer
  for (const m of mods.filter((x) => x.layer > 0)) {
    const p = path.join(dir, m.f); let s = fs.readFileSync(p, 'utf8');
    const base = path.basename(m.f, '.js');
    s = s.replace(`export const fn${base} =`, `export const fn${base} =`);
    fs.writeFileSync(p, s);
  }
  fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
  const top = mods.filter((m) => m.layer >= 3);
  for (let t = 0; t < files; t++) {
    const f = `tests/t${t}.test.js`;
    const picks = new Set([top[Math.floor(rnd() * top.length)], top[Math.floor(rnd() * top.length)]]);
    let imp = ''; const calls = []; let k = 0;
    for (const m of picks) {
      imp += `import { fn${path.basename(m.f, '.js')} as m${k} } from '../${m.f}';\n`; items.push({ from: f, to: m.f }); calls.push(`m${k}`); k++;
    }
    const fx = t % 20; items.push({ from: f, to: `fixtures/f${fx}.json` });
    let body = '';
    for (let c = 0; c < CASES_PER_FILE; c++) body += `  it('case ${c}', () => { const v = ${calls[c % calls.length]}(${c + 1}); expect(v).toBeGreaterThanOrEqual(0); expect(fx.v.length).toBe(200); });\n`;
    fs.writeFileSync(path.join(dir, f), `import { describe, it, expect } from 'vitest';\nimport fs from 'node:fs';\n${imp}const fx = JSON.parse(fs.readFileSync(new URL('../fixtures/f${fx}.json', import.meta.url), 'utf8'));\ndescribe('t${t}', () => {\n${body}});\n`);
  }
  fs.writeFileSync(path.join(dir, 'vitest.config.js'), `export default { test: { include: ['tests/**/*.test.js'], reporters: ['dot'], pool: 'forks', poolOptions: { forks: { singleFork: false } }, cache: false } };\n`);
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module","name":"uve-synth"}\n');
  try { fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules')); } catch {}
  fs.mkdirSync(path.join(dir, '.cache/index'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.cache/index/imports.json'), JSON.stringify({ items }));
  return { files, modules: mods.length, edges: items.length, mods, perLayer };
}

// Straightforward reverse-closure over imports.json shape; returns affected test files.
export function selectTests(imports, changed) {
  const rev = new Map();
  for (const e of imports.items) { let a = rev.get(e.to); if (!a) rev.set(e.to, a = []); a.push(e.from); }
  const seen = new Set(changed); const q = [...changed];
  while (q.length) { const f = q.pop(); for (const p of rev.get(f) ?? []) if (!seen.has(p)) { seen.add(p); q.push(p); } }
  return [...seen].filter((f) => f.startsWith('tests/')).sort();
}

function timed(cmd, args, cwd, timeoutMs) {
  const t0 = performance.now();
  const r = spawnSync('/usr/bin/time', ['-l', cmd, ...args], { cwd, encoding: 'utf8', maxBuffer: 1 << 28, timeout: timeoutMs });
  const wallMs = performance.now() - t0;
  const err = r.stderr ?? '';
  const num = (re) => { const m = err.match(re); return m ? Number(m[1]) : null; };
  return { wallMs: Math.round(wallMs), status: r.status, timedOut: r.error?.code === 'ETIMEDOUT', userS: num(/([\d.]+)\s+user/), sysS: num(/([\d.]+)\s+sys/), peakRssMB: (() => { const b = num(/(\d+)\s+maximum resident set size/); return b == null ? null : Math.round(b / 1048576); })(), out: (r.stdout ?? '').slice(-300) };
}
const VITEST = path.join(ROOT, 'node_modules/.bin/vitest');
const cpuS = (t) => (t.userS ?? 0) + (t.sysS ?? 0);

function main() {
  const date = new Date().toISOString().slice(0, 10);
  const machine = { model: execFileSync('sysctl', ['-n', 'hw.model'], { encoding: 'utf8', timeout: 60_000 }).trim(), cpu: execFileSync('sysctl', ['-n', 'machdep.cpu.brand_string'], { encoding: 'utf8', timeout: 60_000 }).trim(), cores: os.cpus().length, memGB: Math.round(os.totalmem() / 2 ** 30), node: process.version, vitest: JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules/vitest/package.json'), 'utf8')).version, os: `${os.type()} ${os.release()}` };
  const results = [];
  for (const total of SIZES) {
    const dir = path.join(BASE, `p${total}`);
    const g0 = performance.now(); const gen = generate(dir, total); const genMs = Math.round(performance.now() - g0);
    const imports = JSON.parse(fs.readFileSync(path.join(dir, '.cache/index/imports.json'), 'utf8'));
    const disc = timed(VITEST, ['list', '--filesOnly', '--config', 'vitest.config.js'], dir, FULL_TIMEOUT_MS);
    const discoveredFiles = (disc.out.match(/tests\/t\d+\.test\.js/g) ?? []).length; // tail only; used as sanity, not count
    const t1 = performance.now(); const imp2 = JSON.parse(fs.readFileSync(path.join(dir, '.cache/index/imports.json'), 'utf8')); const loadMs = performance.now() - t1;
    const pick = (layer) => gen.mods.find((m) => m.layer === layer).f;
    // scenarios: change target -> selection
    const leafMod = (() => { const top = gen.mods.filter((m) => m.layer === 5); for (const m of top) { const n = selectTests(imports, [m.f]).length; if (n >= 1) return m.f; } return pick(5); })();
    const scen = {
      'warm-unchanged': [],
      'small-change': [leafMod],
      'module-level-change': [pick(3)],
      'shared-core-change': ['src/core/util0.js'],
    };
    const sc = {};
    for (const [name, changed] of Object.entries(scen)) {
      const reps = []; let sel = [];
      for (let i = 0; i < 5; i++) { const a = performance.now(); sel = selectTests(imp2, changed); reps.push(performance.now() - a); }
      reps.sort((a, b) => a - b);
      sc[name] = { changed, selectedFiles: sel.length, selectedCases: sel.length * CASES_PER_FILE, selectionMsMedian: +reps[2].toFixed(3), selectionMeasured: true, exec: null };
      const execTooBig = sel.length * CASES_PER_FILE > FULL_MAX;
      if (sel.length === 0) sc[name].exec = { measured: true, note: 'nothing selected; zero execution' };
      else if (execTooBig) sc[name].exec = { measured: false, note: `selected ${sel.length * CASES_PER_FILE} cases > --full-max ${FULL_MAX}; execution not measured` };
      else {
        const r = timed(VITEST, ['run', '--config', 'vitest.config.js', ...sel], dir, FULL_TIMEOUT_MS);
        sc[name].exec = { measured: true, wallMs: r.wallMs, cpuS: +cpuS(r).toFixed(2), peakRssMB: r.peakRssMB, status: r.status, timedOut: r.timedOut };
      }
    }
    let cold;
    if (total <= FULL_MAX) { const r = timed(VITEST, ['run', '--config', 'vitest.config.js'], dir, FULL_TIMEOUT_MS); cold = { measured: true, wallMs: r.wallMs, cpuS: +cpuS(r).toFixed(2), peakRssMB: r.peakRssMB, status: r.status, timedOut: r.timedOut }; }
    else cold = { measured: false, note: `full suite not run above --full-max ${FULL_MAX} (feasibility/<10min budget)` };
    results.push({ totalCases: total, testFiles: gen.files, modules: gen.modules, importEdges: gen.edges, generateMs: genMs, discovery: { measured: true, wallMs: disc.wallMs, cpuS: +cpuS(disc).toFixed(2), peakRssMB: disc.peakRssMB, status: disc.status, method: 'vitest list --filesOnly' }, importsJsonLoadMs: +loadMs.toFixed(2), coldFullSuite: cold, scenarios: sc });
    console.log(`done ${total}`);
    fs.writeFileSync(path.join(ROOT, `docs/release/uve-evidence/scale-${date}.json`), JSON.stringify({ date, machine, casesPerFile: CASES_PER_FILE, fullMax: FULL_MAX, results }, null, 2) + '\n');
    if (!process.argv.includes('--keep')) fs.rmSync(dir, { recursive: true, force: true });
  }
}
// ---- End-to-end per-run cost, separate from selection (--e2e-only merges into scale-<date>.json as results[].e2e).
// Per-run = discovery (vitest list) + change detection (scan) + selection. Two scan strategies:
//   full: read + sha1 every file each run (linear in file count; what an enumerate-and-hash discovery costs)
//   incremental: stat-only walk vs stored mtime/size manifest; rehash only files whose mtime/size differ.
import crypto from 'node:crypto';
function walk(dir, rel = '', out = []) {
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.cache') continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walk(dir, r, out); else out.push(r);
  }
  return out;
}
const sha = (dir, f) => crypto.createHash('sha1').update(fs.readFileSync(path.join(dir, f))).digest('hex');
export function fullScan(dir) { const m = {}; for (const f of walk(dir)) { const st = fs.statSync(path.join(dir, f)); m[f] = { mtimeMs: st.mtimeMs, size: st.size, h: sha(dir, f) }; } return m; }
export function incrementalScan(dir, manifest) {
  const next = {}; const changed = []; let rehashed = 0;
  for (const f of walk(dir)) {
    const st = fs.statSync(path.join(dir, f)); const old = manifest[f];
    if (old && old.mtimeMs === st.mtimeMs && old.size === st.size) { next[f] = old; continue; }
    const h = sha(dir, f); rehashed++; next[f] = { mtimeMs: st.mtimeMs, size: st.size, h };
    if (!old || old.h !== h) changed.push(f);
  }
  for (const f of Object.keys(manifest)) if (!(f in next)) changed.push(f);
  return { manifest: next, changed, rehashed };
}
const ms = (fn) => { const t = performance.now(); const v = fn(); return [v, +(performance.now() - t).toFixed(2)]; };
function e2e() {
  const date = new Date().toISOString().slice(0, 10);
  const jp = path.join(ROOT, `docs/release/uve-evidence/scale-${date}.json`);
  const doc = JSON.parse(fs.readFileSync(jp, 'utf8'));
  for (const r of doc.results) {
    const dir = path.join(BASE, `p${r.totalCases}`);
    const gen = generate(dir, r.totalCases);
    const imports = JSON.parse(fs.readFileSync(path.join(dir, '.cache/index/imports.json'), 'utf8'));
    const [, discMs] = ms(() => spawnSync(VITEST, ['list', '--filesOnly', '--config', 'vitest.config.js'], { cwd: dir, maxBuffer: 1 << 28, timeout: 1_800_000 }));
    const [manifest, fullMs] = ms(() => fullScan(dir));
    const edit = (f) => { const p = path.join(dir, f); const t = new Date(Date.now() + 5000); fs.appendFileSync(p, '\n// edit\n'); fs.utimesSync(p, t, t); };
    const scenarios = {};
    const run = (name, edits, globalTrigger = false) => {
      for (const f of edits) edit(f);
      const [, fullAgain] = ms(() => fullScan(dir));
      const [inc, incMs] = ms(() => incrementalScan(dir, manifest));
      const [sel, selMs] = ms(() => globalTrigger ? walk(path.join(dir, 'tests')).map((f) => `tests/${f}`) : selectTests(imports, inc.changed));
      scenarios[name] = { measured: true, changedDetected: inc.changed.length, rehashedIncremental: inc.rehashed, fullScanMs: fullAgain, incrementalScanMs: incMs, selectionMs: selMs, selectedFiles: sel.length,
        perRunEndToEndMs_fullScan: +(discMs + fullAgain + selMs).toFixed(1), perRunEndToEndMs_incremental: +(discMs + incMs + selMs).toFixed(1), note: globalTrigger ? 'config/lockfile change = global trigger, all tests selected (conservative rule)' : undefined };
      Object.assign(manifest, inc.manifest);
    };
    const pickF = (layer) => gen.mods.find((m) => m.layer === layer).f;
    run('cold', []); scenarios.cold.note = 'cold here = first scan with no manifest is the fullScan below; see coldFullScanMs';
    run('warm-unchanged', []);
    run('small-change', [pickF(5)]);
    run('module-level-change', [pickF(3)]);
    run('shared-core-change', ['src/core/util0.js']);
    run('config-lockfile-change', ['package.json'], true);
    r.e2e = { measured: true, discoveryVitestListMs: discMs, coldFullScanMs: fullMs, filesScanned: Object.keys(manifest).length, scenarios, finding: 'discovery (vitest list) and the full hash scan are linear in file count each run; incremental stat manifest still walks/stats every file (linear but ~stat-only constant) and rehashes only changed files.' };
    fs.rmSync(dir, { recursive: true, force: true });
    console.log(`e2e done ${r.totalCases}`);
  }
  fs.writeFileSync(jp, JSON.stringify(doc, null, 2) + '\n');
}
if (process.argv.includes('--e2e-only')) e2e();
else if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) main();
