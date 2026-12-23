#!/usr/bin/env node
// The same kernel request answered by the ukit-native program (what ships) and by the same Rust code loaded into Node with NAPI-RS.
//   cargo build --release --manifest-path native/spikes/boundary-napi/Cargo.toml
//   node scripts/bench/uve-boundary.mjs --addon <built .dylib/.so/.dll> [--bin <ukit-native>] [--rounds 30] [--out <json>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { repoPrebuiltBin } from '../../template_project/.claude/ukit/index/uve.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (n, d = null) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const rounds = Number(arg('rounds', '30')); const bin = arg('bin') ?? repoPrebuiltBin(ROOT);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-boundary-'));
const addon = path.join(tmp, 'boundary.node'); fs.copyFileSync(arg('addon'), addon);
const ms = (f) => { const t = performance.now(); f(); return performance.now() - t; };
const sum = (l) => { const s = [...l].sort((a, b) => a - b); return { medianMs: Number(s[Math.floor(s.length / 2)].toFixed(3)), minMs: Number(s[0].toFixed(3)), n: s.length }; };
const many = (f) => sum(Array.from({ length: rounds }, () => ms(f)));
const run = (cmd, args, input) => { const r = spawnSync(cmd, args, { input, encoding: 'utf8', timeout: 60_000, maxBuffer: 1 << 28 }); if (r.status !== 0) throw new Error(`${cmd}: ${r.stderr}`); return r.stdout; };

// one request on a project of `tests` test files over tests/5 modules
function request(tests) {
  const root = path.join(tmp, `p${tests}`); const mods = Math.max(20, tests / 5); const files = []; const edges = [];
  for (const d of ['src', 'tests']) fs.mkdirSync(path.join(root, d), { recursive: true });
  const put = (f, to) => { fs.writeFileSync(path.join(root, f), f); files.push(f); for (const t of to) edges.push({ from: f, to: `src/m${t % mods}.js`, kind: 'import' }); };
  for (let i = 0; i < mods; i++) put(`src/m${i}.js`, i ? [i - 1] : []);
  for (let t = 0; t < tests; t++) put(`tests/t${t}.test.js`, [t, t * 3 + 1]);
  return `${JSON.stringify({ v: 2, requestId: 'b', candidateId: 'b', projectId: 'bench', op: 'impact', payload: { root, stateDir: path.join(root, '.state'), files, edges } })}\n`;
}
const last = (s) => JSON.parse(s.trim().split('\n').at(-1));

const node = process.execPath; const load = `const a=require(${JSON.stringify(addon)});`;
const small = request(20); const large = request(5000); const reqFile = path.join(tmp, 'small.json'); fs.writeFileSync(reqFile, small);
const viaProgram = `require('child_process').spawnSync(${JSON.stringify(bin)},{input:require('fs').readFileSync(${JSON.stringify(reqFile)}),timeout:60000})`;
const firstLoad = ms(() => createRequire(import.meta.url)(addon)); const inside = createRequire(import.meta.url)(addon);
const firstSpawn = ms(() => run(bin, ['--handshake']));
const same = last(run(bin, [], small)); const here = JSON.parse(inside.answer(Buffer.from(small)));
const out = {
  schema: 1, kind: 'uve-boundary', date: new Date().toISOString(), rounds, load1: Number(os.loadavg()[0].toFixed(1)),
  machine: { cpu: os.cpus()[0].model, cores: os.cpus().length, node: process.version, platform: `${process.platform}-${process.arch}` },
  sameAnswer: { program: same.ok, addon: here.ok, handshakes: JSON.stringify(JSON.parse(inside.handshake())) === JSON.stringify(last(run(bin, ['--handshake']))) },
  newNodeProcess: { nodeAlone: many(() => run(node, ['-e', '0'])), addon: many(() => run(node, ['-e', `${load}a.answer(require('fs').readFileSync(${JSON.stringify(reqFile)}))`])), program: many(() => run(node, ['-e', viaProgram])) },
  runningNode: { firstLoadMs: Number(firstLoad.toFixed(3)), firstSpawnMs: Number(firstSpawn.toFixed(3)), addonHandshake: many(() => inside.handshake()), programHandshake: many(() => run(bin, ['--handshake'])), addonSmall: many(() => inside.answer(Buffer.from(small))), programSmall: many(() => run(bin, [], small)), addon5000Tests: many(() => inside.answer(Buffer.from(large))), program5000Tests: many(() => run(bin, [], large)) },
  upkeep: { crates: { program: fs.readFileSync(path.join(ROOT, 'native/Cargo.lock'), 'utf8').match(/^name = /gm).length, addon: fs.readFileSync(path.join(ROOT, 'native/spikes/boundary-napi/Cargo.lock'), 'utf8').match(/^name = /gm).length }, bytes: { program: fs.statSync(bin).size, addon: fs.statSync(addon).size } },
};
fs.rmSync(tmp, { recursive: true, force: true });
const text = `${JSON.stringify(out, null, 1)}\n`; if (arg('out')) fs.writeFileSync(arg('out'), text); process.stdout.write(text);
