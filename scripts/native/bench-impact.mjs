#!/usr/bin/env node
// K3 bench for the `impact` op: init latency, per-call IPC, peak RSS, repeated invocation,
// scale 10k/50k/100k synthetic tests, real-repo graph, cold rebuild vs warm checkpoint load.
//   node scripts/native/bench-impact.mjs [--out docs/release/evidence/impact-bench.json] [--real <imports.json> <tests-map.json>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { computeImpact } from '../../template_project/.claude/ukit/index/lib/impact.mjs';
import { resolveHostBinary } from '../../tests/native/helpers/hostBinary.js';

const argv = process.argv.slice(2);
const opt = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
const out = opt('--out') || 'docs/release/evidence/impact-bench.json';
const bin = resolveHostBinary();
if (!bin) { console.error('no native binary'); process.exit(1); }

// Peak RSS via /usr/bin/time (-l darwin: bytes, -v linux: KB).
function runNative(req, stdinLine) {
  const timeArgs = process.platform === 'darwin' ? ['-l'] : ['-v'];
  const t0 = process.hrtime.bigint();
  const r = spawnSync('/usr/bin/time', [...timeArgs, bin], { input: stdinLine, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 600_000 });
  if (r.error || r.signal || r.status == null) throw new Error(`native bench run failed: ${r.error?.message ?? r.signal}`);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  const m = process.platform === 'darwin' ? /(\d+)\s+maximum resident set size/.exec(r.stderr) : /Maximum resident set size \(kbytes\): (\d+)/.exec(r.stderr);
  const rss = m ? (process.platform === 'darwin' ? Number(m[1]) : Number(m[1]) * 1024) : null;
  const line = r.stdout.trim().split('\n').pop();
  return { ms, rssMB: rss ? +(rss / 1048576).toFixed(1) : null, res: JSON.parse(line) };
}
const v2 = (payload) => `${JSON.stringify({ v: 2, requestId: 'b', candidateId: 'b', projectId: 'bench', op: 'impact', payload })}\n`;
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const round = (n) => +n.toFixed(2);

function synth(root, tests) {
  // modules m0..mN, each test imports 3 modules; module layers import lower ones (some cycles)
  const mods = Math.max(100, Math.floor(tests / 5));
  const edges = []; const tmap = [];
  fs.mkdirSync(path.join(root, 'src'), { recursive: true }); fs.mkdirSync(path.join(root, 'tests'), { recursive: true });
  const files = [];
  for (let i = 0; i < mods; i++) {
    fs.writeFileSync(path.join(root, `src/m${i}.js`), `m${i}`); files.push(`src/m${i}.js`);
    for (const j of [(i * 7 + 1) % mods, (i * 13 + 5) % mods]) edges.push({ from: `src/m${i}.js`, to: `./m${j}`, kind: 'import' });
  }
  for (let t = 0; t < tests; t++) {
    const f = `tests/t${t}.test.js`; fs.writeFileSync(path.join(root, f), `t${t}`); files.push(f);
    for (const k of [t % mods, (t * 3 + 1) % mods, (t * 11 + 2) % mods]) edges.push({ from: f, to: `../src/m${k}.js`, kind: 'import' });
  }
  return { edges, tmap, files, mods };
}

const result = { generatedAt: new Date().toISOString(), host: { platform: process.platform, arch: process.arch, cpus: os.cpus().length, node: process.version }, bin: path.basename(bin) };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bench-impact-'));

// Init + per-call IPC + repeated invocation (tiny project).
{
  const root = path.join(tmp, 'tiny'); fs.mkdirSync(root);
  const s = synth(root, 20);
  const payload = { root, stateDir: path.join(root, '.state'), edges: s.edges, files: s.files };
  const hs = []; for (let i = 0; i < 20; i++) { const t0 = process.hrtime.bigint(); spawnSync(bin, ['--handshake'], { timeout: 60_000 }); hs.push(Number(process.hrtime.bigint() - t0) / 1e6); }
  const calls = []; let rss = 0;
  for (let i = 0; i < 30; i++) { const r = runNative(payload, v2(payload)); calls.push(r.ms); rss = Math.max(rss, r.rssMB ?? 0); }
  result.initAndIpc = { handshakeSpawnMs: { median: round(median(hs)), min: round(Math.min(...hs)), n: hs.length }, impactTinyWarmMs: { first: round(calls[0]), median: round(median(calls)), n: calls.length }, peakRssMB: rss };
}

// Scale.
result.scale = [];
for (const tests of [10_000, 50_000, 100_000]) {
  const root = path.join(tmp, `s${tests}`); fs.mkdirSync(root);
  const s = synth(root, tests);
  const payload = { root, stateDir: path.join(root, '.state'), edges: s.edges, files: s.files };
  const payloadBytes = Buffer.byteLength(JSON.stringify(payload));
  const cold = runNative(payload, v2(payload));
  const warm = []; let warmRss = 0;
  for (let i = 0; i < 3; i++) { const r = runNative(payload, v2(payload)); warm.push(r.ms); warmRss = Math.max(warmRss, r.rssMB ?? 0); }
  fs.writeFileSync(path.join(root, 'src/m3.js'), 'changed');
  const one = runNative(payload, v2(payload));
  // JS twin for comparison.
  const j0 = performance.now(); fs.rmSync(payload.stateDir, { recursive: true, force: true });
  const jc = computeImpact({ ...payload, projectId: "bench" }); if (!jc.ok) throw new Error(JSON.stringify(jc)); const jsColdMs = performance.now() - j0;
  const j1 = performance.now(); computeImpact({ ...payload, projectId: "bench" }); const jsWarmMs = performance.now() - j1;
  result.scale.push({
    tests, nodes: s.files.length, edges: s.edges.length, requestMB: +(payloadBytes / 1048576).toFixed(1),
    native: { coldMs: round(cold.ms), coldRssMB: cold.rssMB, warmMedianMs: round(median(warm)), warmRssMB: warmRss, oneChangeMs: round(one.ms), oneChangeAffectedTests: one.res.payload.plan.affectedTests.length, oneChangeFanOut: one.res.payload.metrics.fanOut, kernelMsReported: one.res.payload.metrics.ms },
    jsTwin: { coldMs: round(jsColdMs), warmMs: round(jsWarmMs) },
    recovery: { coldRebuildMs: round(cold.ms), warmLoadMs: round(median(warm)), ratio: round(cold.ms / median(warm)) },
  });
  fs.rmSync(root, { recursive: true, force: true });
}

// Real workload: this repo's own graph.
const realImports = opt('--real') ? argv[argv.indexOf('--real') + 1] : null;
const realTests = opt('--real') ? argv[argv.indexOf('--real') + 2] : null;
if (realImports && fs.existsSync(realImports)) {
  const root = path.resolve(path.dirname(realImports), '..', '..');
  const edges = JSON.parse(fs.readFileSync(realImports, 'utf8')).items;
  const testsMap = realTests ? JSON.parse(fs.readFileSync(realTests, 'utf8')).items : [];
  const payload = { root, stateDir: path.join(tmp, 'real-state'), edges, testsMap, files: [...new Set(edges.map((e) => e.from))] };
  const cold = runNative(payload, v2(payload));
  const warm = []; for (let i = 0; i < 5; i++) warm.push(runNative(payload, v2(payload)).ms);
  const w = runNative(payload, v2(payload)).res.payload;
  result.realRepo = { edges: edges.length, files: payload.files.length, testsMapEntries: testsMap.length, coldMs: round(cold.ms), coldRssMB: cold.rssMB, warmMedianMs: round(median(warm)), warmUncertain: w.uncertain, warmReasonsSample: w.reasons.slice(0, 5), warmReasonCount: w.reasons.length, jsTwinWarmMs: (() => { const t = performance.now(); computeImpact({ ...payload, projectId: "bench" }); return round(performance.now() - t); })() };
}
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
