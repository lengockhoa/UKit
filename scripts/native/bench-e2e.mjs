#!/usr/bin/env node
// End-to-end native-vs-JS comparison: build-index + representative query-index calls.
//   node scripts/native/bench-e2e.mjs [root] [--runs N]
// UKIT_NATIVE_BIN picks the binary (default: native/target/release, then prebuilds/<prebuildKeyFor()> — linux keys carry -gnu/-musl).
// Prints median ms per phase for each backend and a mismatch count (index hashes + query output).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { prebuildKeyFor } from '../../src/native/prebuilds.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const runsIdx = args.indexOf('--runs');
const runs = runsIdx >= 0 ? Number(args[runsIdx + 1]) || 3 : 3;
const root = path.resolve(args.find((a, i) => !a.startsWith('--') && i !== runsIdx + 1) ?? repo);
const exe = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
const hostKey = prebuildKeyFor();
const tried = [process.env.UKIT_NATIVE_BIN, path.join(repo, 'native', 'target', 'release', exe), hostKey ? path.join(repo, 'prebuilds', hostKey, exe) : null].filter(Boolean);
const bin = tried.find((p) => fs.existsSync(p));
if (!bin) { console.error(`no native binary found; tried: ${tried.join(', ')}`); process.exit(1); }

const idx = path.join(repo, 'template_project', '.claude', 'ukit', 'index');
const queryCache = path.join(root, '.claude', 'ukit', 'query-index-cache.json');
const PHASES = [
  ['build-index', 'build-index.mjs', ['--root', root], 600_000],
  ['query:error-string', 'query-index.mjs', ['--root', root, 'Cannot read properties of undefined', '--no-outline'], 120_000],
  ['query:symbol-name', 'query-index.mjs', ['--root', root, 'nativeHashFiles', '--no-outline'], 120_000],
  ['query:path', 'query-index.mjs', ['--root', root, 'src/index/buildIndex.js', '--no-outline'], 120_000],
];

function envFor(mode) {
  const env = { ...process.env };
  if (mode === 'js') { env.UKIT_NATIVE = '0'; delete env.UKIT_NATIVE_BIN; } else { env.UKIT_NATIVE = ''; env.UKIT_NATIVE_BIN = bin; }
  return env;
}
function run(script, argv, mode, timeout) {
  fs.rmSync(queryCache, { force: true }); // measure real queries, not cache hits
  const t = performance.now();
  const r = spawnSync(process.execPath, [path.join(idx, script), ...argv], { timeout: timeout, cwd: root, env: envFor(mode), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { ms: performance.now() - t, status: r.status, out: r.stdout ?? '' };
}
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
// Drop volatile lines (timings, paths with timestamps) before comparing query output.
const norm = (s) => s.split('\n').filter((l) => !/ms\b|generated|mtime|took|^snapshot: /i.test(l)).join('\n');
function fileHashes() {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(root, '.cache', 'index', 'files.json'), 'utf8'));
    return JSON.stringify((j.items ?? []).map((i) => [i.filePath, i.sha256]));
  } catch { return ''; }
}

const results = { js: {}, native: {} };
const outputs = { js: {}, native: {} };
let mismatches = 0;
const hashes = {};
for (const mode of ['js', 'native']) {
  for (const [name, script, argv, timeout] of PHASES) {
    const samples = [];
    for (let i = 0; i < runs; i += 1) {
      const r = run(script, argv, mode, timeout);
      if (r.status !== 0) { console.error(`${mode} ${name} exited ${r.status}`); mismatches += 1; }
      samples.push(r.ms);
      outputs[mode][name] = norm(r.out);
    }
    results[mode][name] = +median(samples).toFixed(0);
    if (name === 'build-index') hashes[mode] = fileHashes();
  }
}
if (hashes.js !== hashes.native) { mismatches += 1; console.error('MISMATCH: files.json hashes differ'); }
for (const [name] of PHASES.slice(1)) {
  if (outputs.js[name] !== outputs.native[name]) { mismatches += 1; console.error(`MISMATCH: ${name} output differs`); }
}
console.log(`root: ${root}\nbin: ${bin}\nruns/phase: ${runs}`);
console.log('phase'.padEnd(22) + 'js ms'.padStart(10) + 'native ms'.padStart(12));
for (const [name] of PHASES) console.log(name.padEnd(22) + String(results.js[name]).padStart(10) + String(results.native[name]).padStart(12));
console.log(`mismatches: ${mismatches}`);
process.exitCode = mismatches ? 1 : 0;
