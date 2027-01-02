// Baseline for the Code Mode benchmark: the fixture project, the UKit-like workloads, and the "traditional" arm simulated
// as one tool call per model round trip (every full tool output enters the context). The model is NOT called: its latency
// is simulated / not measured. Each workload carries the equivalent single program for the Code Mode arm and a taskShape
// the policy uses to decide the auto arm.
import fs from 'node:fs';
import path from 'node:path';
import { EXTRA_WORKLOADS, buildExtraFixture } from './workloads-extra.mjs';

export const LABEL = 'local runtime measurement; model/provider latency simulated: not measured';

export function buildFixture(root, files = 60) {
  let bytes = 0;
  for (let f = 0; f < files; f += 1) {
    const dir = path.join(root, 'src', `d${String(f % 6).padStart(2, '0')}`);
    fs.mkdirSync(dir, { recursive: true });
    const lines = 30 + ((f * 7) % 41); // 30..70 lines, deterministic
    const body = Array.from({ length: lines }, (_, i) => `line ${i + 1} of file ${f}${(i + f) % 9 === 0 ? ' TODO refine this' : ''}${(i * 3 + f) % 23 === 0 ? ' FIXME later' : ''} ${'x'.repeat(24)}`).join('\n');
    fs.writeFileSync(path.join(dir, `f${String(f).padStart(3, '0')}.txt`), body);
    bytes += Buffer.byteLength(body);
  }
  const mods = Math.max(8, Math.floor(files / 2));
  fs.mkdirSync(path.join(root, 'src', 'mod'), { recursive: true });
  for (let m = 0; m < mods; m += 1) {
    const imports = [1, 2, 3].map((k) => { const spec = `./m${String((m * k + k) % mods).padStart(2, '0')}.js`; return `import { v${k} } from '${spec}';`; }); // spec built first: the text is generated fixture code, not an import of this file
    const body = `${imports.join('\n')}\nexport const v1 = ${m};\nexport const v2 = ${m * 2};\nexport const v3 = ${m * 3};\n${'// filler '.repeat(40)}\n`;
    fs.writeFileSync(path.join(root, 'src', 'mod', `m${String(m).padStart(2, '0')}.js`), body);
    bytes += Buffer.byteLength(body);
  }
  bytes += buildExtraFixture(root);
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  return { files, mods, bytes };
}

export const writeConfig = (root, codeMode) => fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ codeMode }));

const top3 = (sizes) => sizes.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3);

// `one(tool, args)` = one model round trip. Programs are the same logic in one round trip.
export const WORKLOADS = Object.freeze([...[
  {
    id: 'multi-file-summary', title: 'count lines and TODO markers in every txt file, report the 3 largest', suitable: true,
    taskShape: { expectedToolCalls: 40, intermediateBytesEstimate: 200_000 },
    async traditional(one) {
      const g = await one('glob', { pattern: 'src/d*/*.txt', maxEntries: 5000 });
      let lines = 0; let todo = 0; const sizes = [];
      for (const p of g.paths) { const r = await one('read', { path: p }); const n = r.text.split('\n').length; lines += n; todo += (r.text.match(/TODO/g) || []).length; sizes.push([p, n]); }
      return { files: g.paths.length, lines, todo, largest: top3(sizes) };
    },
    program: `const g = await tools.glob({ pattern: 'src/d*/*.txt', maxEntries: 5000 });
let lines = 0, todo = 0; const sizes = [];
for (let i = 0; i < g.paths.length; i += 16) {
  const b = g.paths.slice(i, i + 16);
  const out = await Promise.all(tools.parallel(b.map((p) => ({ tool: 'read', args: { path: p } }))));
  out.forEach((r, k) => { const n = r.text.split('\\n').length; lines += n; todo += (r.text.match(/TODO/g) || []).length; sizes.push([b[k], n]); });
}
sizes.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
return { files: g.paths.length, lines, todo, largest: sizes.slice(0, 3) };`,
  },
  {
    id: 'grep-aggregation', title: 'count TODO/FIXME matches per directory', suitable: true,
    taskShape: { expectedToolCalls: 4, intermediateBytesEstimate: 120_000 },
    async traditional(one) {
      const per = {};
      for (const pattern of ['TODO', 'FIXME']) {
        const r = await one('grep', { pattern, glob: 'src/d*/*.txt', maxMatches: 1000 });
        for (const m of r.matches) { const d = m.path.split('/')[1]; per[pattern] ??= {}; per[pattern][d] = (per[pattern][d] ?? 0) + 1; }
      }
      return per;
    },
    program: `const per = {};
for (const pattern of ['TODO', 'FIXME']) {
  const r = await tools.grep({ pattern, glob: 'src/d*/*.txt', maxMatches: 1000 });
  for (const m of r.matches) { const d = m.path.split('/')[1]; per[pattern] = per[pattern] || {}; per[pattern][d] = (per[pattern][d] || 0) + 1; }
}
return per;`,
  },
  {
    id: 'dependency-scan', title: 'build the import graph of src/mod and report the 3 most imported modules', suitable: true,
    taskShape: { expectedToolCalls: 20, intermediateBytesEstimate: 60_000 },
    async traditional(one) {
      const g = await one('glob', { pattern: 'src/mod/*.js', maxEntries: 5000 });
      const inc = {};
      for (const p of g.paths) { const r = await one('read', { path: p }); for (const m of r.text.matchAll(/from '\.\/(\w+)\.js'/g)) inc[m[1]] = (inc[m[1]] ?? 0) + 1; }
      return { modules: g.paths.length, top: Object.entries(inc).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3) };
    },
    program: `const g = await tools.glob({ pattern: 'src/mod/*.js', maxEntries: 5000 });
const inc = {};
for (let i = 0; i < g.paths.length; i += 16) {
  const out = await Promise.all(tools.parallel(g.paths.slice(i, i + 16).map((p) => ({ tool: 'read', args: { path: p } }))));
  out.forEach((r) => { for (const m of r.text.matchAll(/from '\\.\\/(\\w+)\\.js'/g)) inc[m[1]] = (inc[m[1]] || 0) + 1; });
}
return { modules: g.paths.length, top: Object.entries(inc).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3) };`,
  },
  {
    id: 'single-lookup', title: 'read the first 3 lines of one known file (Code Mode is unsuitable: one call)', suitable: false,
    taskShape: { expectedToolCalls: 1, intermediateBytesEstimate: 200 },
    async traditional(one) { const r = await one('read', { path: 'src/d00/f000.txt', lines: 3 }); return { head: r.text.split('\n').slice(0, 3) }; },
    program: `const r = await tools.read({ path: 'src/d00/f000.txt', lines: 3 });\nreturn { head: r.text.split('\\n').slice(0, 3) };`,
  },
  {
    id: 'large-batch', title: 'stat every file under src and total the sizes', suitable: true,
    taskShape: { expectedToolCalls: 100, intermediateBytesEstimate: 40_000 },
    async traditional(one) {
      const g = await one('glob', { pattern: 'src/**/*', maxEntries: 5000 });
      let total = 0; let n = 0;
      for (const p of g.paths) { const s = await one('stat', { path: p }); if (s.exists && s.type === 'file') { total += s.size; n += 1; } }
      return { files: n, total };
    },
    program: `const g = await tools.glob({ pattern: 'src/**/*', maxEntries: 5000 });
let total = 0, n = 0;
for (let i = 0; i < g.paths.length; i += 16) {
  const out = await Promise.all(tools.parallel(g.paths.slice(i, i + 16).map((p) => ({ tool: 'stat', args: { path: p } }))));
  out.forEach((s) => { if (s.exists && s.type === 'file') { total += s.size; n += 1; } });
}
return { files: n, total };`,
  },
  {
    id: 'hybrid', title: 'grep TODO, then read the 3 files with the most matches and return their first 2 lines', suitable: true,
    taskShape: { expectedToolCalls: 5, intermediateBytesEstimate: 80_000 },
    async traditional(one) {
      const r = await one('grep', { pattern: 'TODO', glob: 'src/d*/*.txt', maxMatches: 1000 });
      const by = {}; for (const m of r.matches) by[m.path] = (by[m.path] ?? 0) + 1;
      const top = Object.entries(by).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3);
      const heads = [];
      for (const [p, c] of top) { const f = await one('read', { path: p, lines: 2 }); heads.push([p, c, f.text.split('\n').slice(0, 2)]); }
      return { heads };
    },
    program: `const r = await tools.grep({ pattern: 'TODO', glob: 'src/d*/*.txt', maxMatches: 1000 });
const by = {}; for (const m of r.matches) by[m.path] = (by[m.path] || 0) + 1;
const top = Object.entries(by).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3);
const fs = await Promise.all(tools.parallel(top.map(([p]) => ({ tool: 'read', args: { path: p, lines: 2 } }))));
return { heads: top.map(([p, c], i) => [p, c, fs[i].text.split('\\n').slice(0, 2)]) };`,
  },
], ...EXTRA_WORKLOADS]);

const jsonBytes = (v) => Buffer.byteLength(JSON.stringify(v ?? null));

/** The traditional-simulated arm: one broker dispatch per step, every output counted as bytes to the context. */
export async function runTraditional(broker, workload) {
  const t0 = performance.now();
  let calls = 0; let bytes = 0;
  const one = async (tool, args) => {
    calls += 1;
    const [r] = await broker.dispatch([{ id: `b${calls}`, tool, args }]);
    bytes += jsonBytes(r.value ?? r.error);
    if (r.ok === false) throw new Error(`tool ${tool} failed: ${JSON.stringify(r.error)}`);
    return r.value;
  };
  const answer = await workload.traditional(one);
  return { wallMs: performance.now() - t0, toolCalls: calls, roundTrips: calls + 1, bytesToContext: bytes + jsonBytes(answer), answer };
}
