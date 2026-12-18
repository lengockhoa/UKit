#!/usr/bin/env node
// Measure the REAL closure cost of today's UVE path on a repo, for comparison with the GPU spike.
//   node native/spikes/ukit-accel/measure-real.mjs [repoRoot] [runs]
// Reports: inventory size, end-to-end resolveImpact (native op incl. spawn/IPC/hash/persist-check),
// and the bare reverse-reachability closure over the same import graph in JS (lower bound of the
// part a GPU could replace). Read-only: persist=false, nothing is written to the repo.
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(process.argv[2] ?? process.cwd());
const runs = Math.max(5, Number(process.argv[3] ?? 7));
const uve = await import(pathToFileURL(path.join(root, 'template_project/.claude/ukit/index/uve.mjs')).href);
const index = uve.loadIndex(root);
if (!index.ok) { console.error(index.reason); process.exit(1); }

const files = index.files.map((f) => f.filePath);
const rev = new Map();
let edges = 0;
for (const it of index.imports) {
  const from = it.from ?? it.source ?? it.file; const to = it.to ?? it.target ?? it.resolved;
  if (!from || !to) continue;
  edges++;
  if (!rev.has(to)) rev.set(to, []);
  rev.get(to).push(from);
}
// Seeds: the most-imported files (worst case fan-out) and a deterministic spread of ordinary files.
const byFanIn = [...rev.entries()].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1)).map(([f]) => f);
const spread = files.filter((_, i) => i % 97 === 0);
const seedSets = { 'hub-1': byFanIn.slice(0, 1), 'hub-10': byFanIn.slice(0, 10), 'spread-1': spread.slice(0, 1), 'spread-10': spread.slice(0, 10) };

const median = (v) => { const s = [...v].sort((a, b) => a - b); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const r3 = (x) => Math.round(x * 1000) / 1000;
function jsClosure(seeds) {
  const seen = new Set(seeds); const stack = [...seeds];
  while (stack.length) for (const v of rev.get(stack.pop()) ?? []) if (!seen.has(v)) { seen.add(v); stack.push(v); }
  return seen.size;
}

const rows = [];
for (const [name, seeds] of Object.entries(seedSets)) {
  const bare = []; let reached = 0;
  for (let i = 0; i < runs; i++) { const t = process.hrtime.bigint(); reached = jsClosure(seeds); bare.push(Number(process.hrtime.bigint() - t) / 1e6); }
  const e2e = []; let backend = null; const opMs = []; const kernMs = [];
  for (let i = 0; i < runs; i++) {
    const t = process.hrtime.bigint();
    const r = await uve.resolveImpact({ root, changed: seeds, index, persist: false });
    e2e.push(Number(process.hrtime.bigint() - t) / 1e6);
    backend = r?.backend ?? null; if (Number.isFinite(r?.elapsedMs)) opMs.push(r.elapsedMs); if (Number.isFinite(r?.metrics?.ms)) kernMs.push(r.metrics.ms);
  }
  rows.push({ seeds: name, seedCount: seeds.length, reached, bareJsClosureMedianMs: r3(median(bare)), resolveImpactMedianMs: r3(median(e2e)), backend, nativeElapsedMsMedian: opMs.length ? median(opMs) : null, nativeMetricsMsMedian: kernMs.length ? median(kernMs) : null });
}
console.log(JSON.stringify({ root: path.basename(root), files: files.length, importEdges: edges, testsMapped: Object.keys(index.testsMap ?? {}).length, runs, rows }, null, 2));
