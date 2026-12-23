#!/usr/bin/env node
// Planning time after one edit, in two versions of the engine: before and after the import graph and the test records were kept between
// plans (UVE:586, UVE:587). Same generated project, own folder and HOME per version, a new process and a new edit for every plan, the
// two versions in turn. --before-from / --after-from: number of imports from which that side keeps the graph (Infinity: never), so that
// one tree can be compared with itself.
//   node scripts/bench/uve-kept-graph.mjs --before <tree> --before-bin <ukit-native> --after <tree> --after-bin <ukit-native> --dir <new folder> [--sizes 1000,10000] [--rounds 5] --out <file.json>
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const IDX = 'template_project/.claude/ukit/index'; const runner = { name: 'vitest', version: '2.1.9' };
const EDITS = { 'one small region': 'src/zone/rate.js', 'shared core': 'src/core/util0.js' };
const child = (tree, bin, home, args, from = null) => {
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), ...(bin ? { UKIT_NATIVE_BIN: bin } : {}) };
  const r = spawnSync(process.execPath, args[0] === SELF ? [...args, '--tree', tree, '--from', String(from)] : args, { env, encoding: 'utf8', timeout: 900_000, maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`${args.join(' ')}: ${r.stderr.slice(-800)}`); return r.stdout;
};
const testsOf = (dir) => fs.readdirSync(path.join(dir, 'tests')).filter((f) => f.endsWith('.test.js')).map((f) => `tests/${f}`);

async function step() { // one process of one version
  const dir = arg('--project'); const uve = await import(pathToFileURL(path.join(arg('--tree'), IDX, 'uve.mjs')).href); const universe = testsOf(dir); const from = arg('--from'); if (from !== 'null') uve.KEPT_RULE.minImports = Number(from);
  if (process.argv.includes('--prepare')) {
    const { goodResults, writeShadow } = await import('../../tests/helpers/uveGateLedger.mjs'); writeShadow(dir, goodResults()); await uve.evaluateGate(dir, { nativeProbe: async () => true });
    const plan = await uve.planWithUve({ root: dir, universe, changed: [], runner }); uve.recordEnvironment(dir, universe, { runner }); // stands for a complete passing run: no test is executed here
    const c = await uve.commitImpactCheckpoint(plan); console.log(JSON.stringify(c.committed === true)); return;
  }
  const t = performance.now(); const plan = await uve.planWithUve({ root: dir, universe, changed: [arg('--file')], runner }); const ms = Math.round(performance.now() - t);
  const of = universe.map((f) => `${f} ${plan.files[f].status}`).sort().join('\n');
  console.log(JSON.stringify({ ms, required: plan.counts.required, native: plan.authority === 'native-impact' && plan.forcedAll === null, answer: crypto.createHash('sha256').update(of).digest('hex').slice(0, 16) }));
}

async function main() {
  const { makeProject } = await import('./uve-scale-shipped.mjs');
  const trees = { before: [path.resolve(arg('--before')), arg('--before-bin', null), arg('--before-from', null)], after: [path.resolve(arg('--after')), arg('--after-bin', null), arg('--after-from', null)] };
  const base = path.resolve(arg('--dir')); fs.mkdirSync(base); const rounds = Number(arg('--rounds', 5)); const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
  const head = (d) => spawnSync('git', ['-C', d, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 20_000 }).stdout.trim();
  const out = { schema: 1, measured: 'planWithUve of the shipped uve.mjs, one edited file, a new process for every plan; the index update is not included', date: new Date().toISOString().slice(0, 10), before: arg('--before-commit', null) ?? head(trees.before[0]), after: head(trees.after[0]), keptFrom: { before: trees.before[2], after: trees.after[2] }, machine: { cpus: os.cpus().length, platform: process.platform, arch: process.arch, node: process.version, loadAverage: [os.loadavg()[0]], note: arg('--note', null) }, sizes: [] };
  for (const cases of arg('--sizes', '1000,10000,50000').split(',').map(Number)) {
    const size = { cases, testFiles: 0, imports: 0, edits: {} }; const at = {};
    for (const [v, [tree, bin, from]] of Object.entries(trees)) {
      const dir = path.join(base, `${v}-${cases}`); const home = `${dir}-home`; fs.mkdirSync(home); makeProject(dir, cases); size.testFiles = testsOf(dir).length;
      for (const a of [['init', '-q'], ['config', 'user.email', 'a@example.invalid'], ['config', 'user.name', 'x'], ['add', '-A'], ['commit', '-qm', 'base']]) spawnSync('git', a, { cwd: dir, timeout: 120_000 });
      const index = (...more) => child(tree, bin, home, [path.join(tree, IDX, 'refresh-index.mjs'), '--root', dir, ...more]); index(); size.imports = JSON.parse(fs.readFileSync(path.join(dir, '.cache/index/imports.json'), 'utf8')).items.length;
      if (child(tree, bin, home, [SELF, '--step', '--prepare', '--project', dir], from).trim() !== 'true') throw new Error(`${v}: no starting point`);
      at[v] = async (file, round) => { const f = path.join(dir, file); const was = fs.readFileSync(f, 'utf8'); fs.writeFileSync(f, `${was}// round ${round}\n`); index('--changed', file); const r = JSON.parse(child(tree, bin, home, [SELF, '--step', '--project', dir, '--file', file], from)); fs.writeFileSync(f, was); index('--changed', file); return r; };
    }
    for (const [name, file] of Object.entries(EDITS)) {
      const got = { before: [], after: [] };
      for (let i = 0; i < rounds; i += 1) for (const v of i % 2 ? ['after', 'before'] : ['before', 'after']) got[v].push(await at[v](file, i));
      const all = [...got.before, ...got.after];
      size.edits[name] = { file, required: got.after[0].required, sameAnswer: new Set(all.map((r) => r.answer)).size === 1, native: all.every((r) => r.native), beforeMs: got.before.map((r) => r.ms), afterMs: got.after.map((r) => r.ms), median: { before: median(got.before.map((r) => r.ms)), after: median(got.after.map((r) => r.ms)) } };
      console.log(cases, name, JSON.stringify(size.edits[name]));
    }
    out.sizes.push(size);
  }
  out.machine.loadAverage.push(os.loadavg()[0]);
  fs.writeFileSync(path.resolve(arg('--out')), `${JSON.stringify(out, null, 1)}\n`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === SELF) await (process.argv.includes('--step') ? step() : main());
