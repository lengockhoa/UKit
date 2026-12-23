#!/usr/bin/env node
// Does knowing what each test really EXECUTED order tests better than knowing what it imports? The history study
// (uve-rank-study.mjs) cannot answer that: git holds no coverage of old commits. Here the coverage is recorded and the label is real:
// tests of this repository run once each under the engine's own coverage preload, then one-line faults are planted in files they
// execute, and the tests that fail are the ones an order should have put first.
//   static impact  = 1 / (1 + import distance), as in the shipped ranker
//   runtime impact = share of the changed file's executed functions that this test executes
// A model is fitted per fault from the faults in OTHER files only. Nothing here is loaded by the shipped ranker.
//   node scripts/bench/uve-runtime-rank-study.mjs [--tests 48] [--faults 40] [--out <file>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseAst } from 'rollup/parseAst';
import { COVERAGE_PRELOAD } from '../../template_project/.claude/ukit/index/uve-coverage.mjs';
import { reverseDepths } from '../../template_project/.claude/ukit/index/uve-rank.mjs';
import { graph, mulberry, snapshot } from './uve-rank-eval.mjs';
import { decide, fit, MODEL, score } from './uve-rank-study.mjs';

export const FEATURES = Object.freeze({ static: ['staticImpact', 'size'], runtime: ['runtimeImpact', 'size'], both: ['staticImpact', 'runtimeImpact', 'size'] });
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const VITEST = path.join(ROOT, 'node_modules', 'vitest', 'vitest.mjs');
const TEST = /^tests\/.*\.test\.js$/; const SOURCE = /^(src|template_project\/\.claude\/ukit)\/.*\.m?js$/;

/** Functions of each project file one test executed: { file: ['name@offset', …] }. */
export function executedFunctions(dir, root) {
  const out = {}; const base = `${pathToFileURL(fs.realpathSync(root)).href}/`;
  for (const n of fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.startsWith('cov-')) : []) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')); } catch { continue; }
    for (const s of j.result ?? []) {
      const f = decodeURIComponent(s.url.split('?')[0]).replace(base, ''); if (!SOURCE.test(f)) continue;
      const ran = s.functions.filter((x) => x.functionName && x.ranges[0].count > 0).map((x) => `${x.functionName}@${x.ranges[0].startOffset}`); if (ran.length) out[f] = [...new Set([...(out[f] ?? []), ...ran])].sort();
    }
  }
  return out;
}
/** Runtime impact of `file` on every test: which part of what is executed there at all does this test execute? */
export function runtimeImpact(executed, file) {
  const all = new Set(Object.values(executed).flatMap((e) => e[file] ?? []));
  return Object.fromEntries(Object.entries(executed).map(([t, e]) => [t, all.size ? (e[file]?.length ?? 0) / all.size : 0]));
}
export function staticImpact(imports, file, tests) { const d = reverseDepths(imports, [file]); return Object.fromEntries(tests.map((t) => [t, d.has(t) ? 1 / (1 + d.get(t)) : 0])); }

const SWAPS = [[' === ', ' !== '], [' !== ', ' === '], [' && ', ' || '], [' || ', ' && '], [' + 1', ' + 2'], ['return true', 'return false'], ['return false', 'return true'], [' > ', ' <= '], [' < ', ' >= '], ['.length', '.length + 1']];
/** For each line the name of the innermost named function around it, or ''. */
export function functionOfLine(text) {
  const spans = [];
  const walk = (n, name) => {
    if (Array.isArray(n)) { for (const c of n) walk(c, ''); return; }
    if (!n || typeof n.type !== 'string') return;
    if (/Function/.test(n.type) && (n.id?.name || name)) spans.push([n.start, n.end, n.id?.name || name]);
    for (const [k, v] of Object.entries(n)) if (v && typeof v === 'object') walk(v, k === 'init' ? n.id?.name ?? '' : k === 'value' ? n.key?.name ?? '' : '');
  };
  walk(parseAst(text.replace(/^#!.*/, (l) => ' '.repeat(l.length))).body, ''); let at = 0;
  return text.split('\n').map((l) => { const from = at; at += l.length + 1; return spans.filter(([a, b]) => a <= from + l.search(/\S|$/) && b >= from + l.length).sort((a, b) => b[0] - a[0])[0]?.[2] ?? ''; });
}
/** One small change in one line of code of a function that ran, or null. */
export function plant(text, rnd, ran) {
  const owner = functionOfLine(text); const lines = text.split('\n'); const at = lines.flatMap((l, i) => (!ran.has(owner[i]) || /^\s*(\/\/|\*|\/\*|import|export \{)/.test(l) ? [] : SWAPS.filter(([a]) => l.includes(a)).map((s) => [i, s])));
  if (!at.length) return null; const [i, [a, b]] = at[Math.floor(rnd() * at.length)]; const was = lines[i]; lines[i] = was.replace(a, () => b);
  return { line: i + 1, from: a.trim(), to: b.trim(), text: lines.join('\n') };
}

const place = (order, bad) => { const at = order.findIndex((f) => bad.has(f)) + 1; return 1 - at / order.length + 1 / (2 * order.length); };
/** faults: [{ file, failing }]. Every arm orders the same tests; the learned arms never see a fault in the file they are asked about. */
export function compare({ tests, sizes, faults, statics, runtimes }) {
  const x = (f, set) => new Map(tests.map((t) => [t, FEATURES[set].map((n) => ({ staticImpact: statics[f][t], runtimeImpact: runtimes[f][t], size: Math.log2(1 + sizes[t]) / 20 })[n])]));
  const by = (value) => [...tests].sort((a, b) => value(b) - value(a) || sizes[a] - sizes[b] || (a < b ? -1 : 1));
  return faults.map((q) => {
    const bad = new Set(q.failing); const learned = {}; const weights = {};
    for (const set of Object.keys(FEATURES)) {
      const model = fit(faults.filter((o) => o.file !== q.file).flatMap((o) => { const v = x(o.file, set); return tests.map((t) => ({ x: v.get(t), y: o.failing.includes(t) ? 1 : 0 })); }), MODEL);
      const v = x(q.file, set); const p = new Map(tests.map((t) => [t, score(model, v.get(t))])); learned[set] = place(by((t) => p.get(t)), bad); weights[set] = model.weights;
    }
    return { file: q.file, weights, apfd: { shortest: place(by(() => 0), bad), staticImpact: place(by((t) => statics[q.file][t]), bad), runtimeImpact: place(by((t) => runtimes[q.file][t]), bad), learnedStatic: learned.static, learnedRuntime: learned.runtime, learned: learned.both } };
  });
}

function main(argv) {
  const opt = (n, d) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
  const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 60_000 });
  const head = git('rev-parse', 'HEAD').trim(); const snap = snapshot(ROOT, head); const imports = graph(snap); const rnd = mulberry(209);
  const box = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uve-runtime-rank-'))); const work = path.join(box, 'repo'); const home = path.join(box, 'home'); fs.mkdirSync(work); fs.mkdirSync(home);
  const tar = path.join(box, 'tree.tar'); execFileSync('git', ['archive', '--output', tar, head], { cwd: ROOT, timeout: 300_000 }); execFileSync('tar', ['-xf', tar, '-C', work], { timeout: 300_000 }); fs.rmSync(tar);
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(work, 'node_modules'));
  const run = (files, extra = {}) => {
    const report = path.join(box, 'report.json'); fs.rmSync(report, { force: true }); const { VITEST: _v, NODE_ENV: _n, ...base } = process.env;
    spawnSync(process.execPath, [VITEST, 'run', '--maxWorkers=2', '--minWorkers=1', '--reporter=json', `--outputFile=${report}`, ...files], { cwd: work, encoding: 'utf8', timeout: 300_000, maxBuffer: 1 << 28, env: { ...base, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), ...extra } });
    let j = null; try { j = JSON.parse(fs.readFileSync(report, 'utf8')); } catch { /* the run ended without a report */ }
    return j ? { failing: j.testResults.filter((t) => t.status !== 'passed').map((t) => path.relative(work, t.name).split(path.sep).join('/')).sort() } : null;
  };
  try {
    // Tests that call project code in their own process and are small enough to be run once per fault.
    const pool = snap.files.map((f) => f.p).filter((f) => TEST.test(f) && !f.startsWith('tests/trace/') && snap.sizes[f] < 16_000 && !/child_process|setTimeout/.test(snap.content.get(f)) && imports.items.some((e) => e.from === f && SOURCE.test(e.to)));
    for (let i = pool.length - 1; i > 0; i -= 1) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    let tests = pool.slice(0, Number(opt('--tests', 48))).sort(); const first = run(tests); if (!first) throw new Error('the baseline run left no report'); tests = tests.filter((t) => !first.failing.includes(t));
    const preload = path.join(box, 'preload.mjs'); fs.writeFileSync(preload, COVERAGE_PRELOAD); const executed = {};
    for (const [i, t] of tests.entries()) { const dir = path.join(box, `cov-${i}`); run([t], { NODE_OPTIONS: `--import ${JSON.stringify(pathToFileURL(preload).href)}`, UKIT_UVE_COV_DIR: dir }); executed[t] = executedFunctions(dir, work); fs.rmSync(dir, { recursive: true, force: true }); }
    const users = (f) => tests.filter((t) => executed[t][f]).length; const files = [...new Set(tests.flatMap((t) => Object.keys(executed[t])))].filter((f) => users(f) >= 2).sort((a, b) => users(b) - users(a) || (a < b ? -1 : 1));
    const faults = []; const tried = []; const want = Number(opt('--faults', 40));
    for (let round = 0; round < 6 && faults.length < want; round += 1) for (const f of files) {
      if (faults.length >= want) break; if (faults.filter((q) => q.file === f).length >= 2) continue;
      const at = path.join(work, f); const was = fs.readFileSync(at, 'utf8'); const m = plant(was, rnd, new Set(tests.flatMap((t) => (executed[t][f] ?? []).map((n) => n.split('@')[0])))); if (!m) continue;
      fs.writeFileSync(at, m.text); const r = run(tests); fs.writeFileSync(at, was); const failing = r?.failing ?? [];
      const verdict = !r ? 'no report' : !failing.length ? 'no test failed' : failing.length > tests.length / 2 ? 'broke more than half of the tests' : 'used'; tried.push({ file: f, line: m.line, from: m.from, to: m.to, verdict });
      if (verdict === 'used') faults.push({ file: f, line: m.line, from: m.from, to: m.to, failing }); console.error(`${tried.length} ${f}:${m.line} ${verdict} ${failing.length}`);
    }
    const used = [...new Set(faults.map((q) => q.file))]; const pick = (fn) => Object.fromEntries(used.map((f) => [f, fn(f)]));
    const input = { tests, sizes: Object.fromEntries(tests.map((t) => [t, snap.sizes[t]])), faults, statics: pick((f) => staticImpact(imports, f, tests)), runtimes: pick((f) => runtimeImpact(executed, f)) };
    const results = compare(input); const doc = { schema: 1, kind: 'uve-runtime-rank-study', date: new Date().toISOString(), head, command: `node scripts/bench/uve-runtime-rank-study.mjs ${argv.filter((a, i) => a !== '--out' && argv[i - 1] !== '--out').join(' ')}`.trim(), node: process.version, platform: `${process.platform}-${process.arch}`,
      label: 'real: the tests that failed after one line of a function that at least one of them executes was changed', features: FEATURES, model: MODEL.name, files: files.length, input, tried, results, decision: decide(results) };
    const out = opt('--out'); if (out) fs.writeFileSync(path.resolve(out), `${JSON.stringify(doc, null, 1)}\n`); console.log(JSON.stringify({ tests: tests.length, faults: faults.length, tried: tried.length, decision: doc.decision }, null, 1));
  } finally { fs.rmSync(box, { recursive: true, force: true }); }
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
