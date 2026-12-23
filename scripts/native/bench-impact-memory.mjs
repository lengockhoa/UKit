#!/usr/bin/env node
// Memory of the `impact` op per graph node and per edge. bench-impact.mjs keeps the edges per test fixed, so the two cannot be
// told apart there; here every size runs with few and with many imports per test, and both costs are solved from the four peaks.
//   node scripts/native/bench-impact-memory.mjs --scratch <new dir> --out <file> [--sizes 10000,50000,100000] [--imports 2,6]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { resolveHostBinary } from '../../tests/native/helpers/hostBinary.js';

const opt = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const scratch = opt('--scratch'); const out = opt('--out'); const bin = resolveHostBinary();
if (!scratch || !out || !bin || process.platform !== 'darwin') { console.error('needs macOS, a native binary, --scratch <new dir> and --out <file>'); process.exit(2); }
const list = (n, d) => opt(n, d).split(',').map(Number); const imports = list('--imports', '2,6');
fs.mkdirSync(scratch);
const run = (payload) => {
  const t0 = performance.now(); const input = `${JSON.stringify({ v: 2, requestId: 'b', candidateId: 'b', projectId: 'bench', op: 'impact', payload })}\n`;
  const r = spawnSync('/usr/bin/time', ['-l', bin], { input, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 600_000 }); const ms = performance.now() - t0;
  if (r.status !== 0) throw new Error(`native run failed: ${r.stderr.slice(0, 300)}`);
  const p = JSON.parse(r.stdout.trim().split('\n').pop()).payload;
  return { ms: Math.round(ms), rss: Number(/(\d+)\s+maximum resident set size/.exec(r.stderr)[1]), affected: p.plan.affectedTests.length };
};
const sizes = [];
for (const tests of list('--sizes', '10000,50000,100000')) {
  const root = path.join(scratch, `s${tests}`); const mods = tests / 5; for (const d of ['src', 'tests']) fs.mkdirSync(path.join(root, d), { recursive: true });
  const src = Array.from({ length: mods }, (_, i) => `src/m${i}.js`); const names = Array.from({ length: tests }, (_, t) => `tests/t${t}.test.js`);
  for (const f of [...src, ...names]) fs.writeFileSync(path.join(root, f), f);
  const arms = imports.map((k) => {
    const edges = names.flatMap((from, t) => Array.from({ length: k }, (_, i) => ({ from, to: `../src/m${(t * (2 * i + 1) + i) % mods}.js`, kind: 'import' })));
    const payload = { root, stateDir: path.join(root, `.state${k}`), edges, files: [...src, ...names] };
    const cold = run(payload); const warm = [run(payload), run(payload), run(payload)].map((x) => x.ms).sort((a, b) => a - b)[1];
    fs.writeFileSync(path.join(root, 'src/m3.js'), `changed ${k}`); const one = run(payload);
    return { importsPerTest: k, nodes: payload.files.length, edges: edges.length, coldMs: cold.ms, peakRssBytes: cold.rss, warmMedianMs: warm, oneChangeMs: one.ms, oneChangeAffectedTests: one.affected };
  });
  const [a, b] = arms; const perEdge = (b.peakRssBytes - a.peakRssBytes) / (b.edges - a.edges);
  sizes.push({ tests, arms, bytesPerEdge: Math.round(perEdge), bytesPerNode: Math.round((a.peakRssBytes - perEdge * a.edges) / a.nodes) });
  console.error(JSON.stringify(sizes.at(-1)));
}
fs.writeFileSync(out, `${JSON.stringify({ generatedAt: new Date().toISOString(), host: { platform: process.platform, arch: process.arch }, note: 'Peak resident memory of the one-shot kernel process, request included. Wall times were taken on a shared, busy machine.', sizes }, null, 1)}\n`);
