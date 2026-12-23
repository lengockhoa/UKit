// b48 lane 1: what the three kernel requests of a run cost, process start included, on synthetic projects of several sizes.
//   node l1-kernel-ops.mjs <rounds>      prints one JSON object with every raw sample
// `select` has no JavaScript counterpart; `schedule` and `judge` are timed against the code that answers without the native program.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { aggregate, buildInventory, judgeRun, planBatches, scheduleBatches } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { buildPlan } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, nativeProvesAll, universeOf } from '../../helpers/uveFixture.mjs';

export const SIZES = [50, 500, 2000];
export const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const ms = (t) => Number((performance.now() - t).toFixed(1));
async function size(n, rounds) {
  const files = { 'package.json': '{"type":"module"}\n', 'vitest.config.js': 'export default {};\n' };
  for (let i = 0; i < n; i += 1) { files[`src/d${i % 20}/m${i}.js`] = `${i > 1 ? `import { v as a } from '../d${(i >> 1) % 20}/m${i >> 1}.js';\n` : 'const a = 0;\n'}export const v = a + ${i};\n`; files[`tests/t${i}.test.js`] = `import { v } from '../src/d${i % 20}/m${i}.js';\n`; }
  const p = makeProject(files);
  try {
    const universe = universeOf(p.root); const index = p.index(); const impact = nativeProvesAll(universe); const inventory = buildInventory({ files: universe, tests: null });
    const inv = { ...inventory, ids: null }; const batches = planBatches(inv, { workers: 2 });
    const batchResults = batches.map((b) => ({ index: b.index, files: b.files, complete: true, exitCode: 0, results: b.files.flatMap((f) => Array.from({ length: 10 }, (_, k) => ({ id: `${f}::c${k}`, file: f, outcome: 'passed' }))), fileErrors: [], silentFiles: [], outcomes: {} }));
    const sum = () => aggregate({ inventory: inv, batches, batchResults, framework: 'vitest', version: '3', runId: 'r', startedAt: new Date(0).toISOString(), finishedAt: new Date(1).toISOString() });
    const plan = (on) => { process.env.UKIT_NATIVE = on ? '1' : '0'; const t = performance.now(); const pl = buildPlan({ root: p.root, universe, changed: ['src/d1/m1.js'], index, lastEnv: null, runner: { name: 'vitest', version: '3.0.0' }, impact }); return [ms(t), pl.selector.backend]; };
    const out = { tests: n, cases: n * 10, samples: [] }; plan(true);
    for (let i = 0; i < rounds; i += 1) {
      const load = Number(os.loadavg()[0].toFixed(1)); const row = { load };
      [row.planNative, row.selector] = plan(true); [row.planEverything] = plan(false); process.env.UKIT_NATIVE = '1';
      let t = performance.now(); const s = await scheduleBatches(inv, { workers: 2 }); row.scheduleNative = ms(t); row.planner = s.planner.backend;
      t = performance.now(); planBatches(inv, { workers: 2 }); row.scheduleJs = ms(t);
      t = performance.now(); const a = sum(); row.judgeJs = ms(t); t = performance.now(); await judgeRun(a, { inventory: inv, batches, batchResults, expected: universe }); row.judgeNative = ms(t); row.judge = a.judge.backend;
      out.samples.push(row);
    }
    out.medians = Object.fromEntries(['planNative', 'planEverything', 'scheduleNative', 'scheduleJs', 'judgeNative', 'judgeJs'].map((k) => [k, median(out.samples.map((s) => s[k]))]));
    return out;
  } finally { p.cleanup(); }
}
if (process.argv[1]?.endsWith('l1-kernel-ops.mjs')) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kernel-ops-')); Object.assign(process.env, { HOME: home, USERPROFILE: home });
  const out = { kind: 'live', startedAt: new Date().toISOString(), node: process.version, host: `${process.platform}-${process.arch}`, cpus: os.cpus().length, sizes: [] };
  try { for (const n of SIZES) out.sizes.push(await size(n, Number(process.argv[2]) || 7)); } finally { fs.rmSync(home, { recursive: true, force: true }); }
  console.log(JSON.stringify(out));
}
