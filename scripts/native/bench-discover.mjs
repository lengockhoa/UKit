#!/usr/bin/env node
// Compare native vs JS file discovery on a project root (default: this repo).
//   node scripts/native/bench-discover.mjs [root] [--runs N]
// Uses the real index-core discoverProjectFiles; UKIT_NATIVE_BIN picks the binary
// (default: native/target/release/ukit-native).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const runsIdx = args.indexOf('--runs');
const runs = runsIdx >= 0 ? Number(args[runsIdx + 1]) || 5 : 5;
const root = path.resolve(args.find((a, i) => !a.startsWith('--') && i !== runsIdx + 1) ?? repo);
const bin = process.env.UKIT_NATIVE_BIN || path.join(repo, 'native', 'target', 'release', process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
if (!fs.existsSync(bin)) { console.error(`no native binary at ${bin}`); process.exit(1); }

const core = await import(pathToFileURL(path.join(repo, 'template_project/.claude/ukit/index/lib/index-core.mjs')).href);
const native = await import(pathToFileURL(path.join(repo, 'template_project/.claude/ukit/index/lib/native.mjs')).href);

async function time(label, env) {
  const saved = { a: process.env.UKIT_NATIVE, b: process.env.UKIT_NATIVE_BIN };
  process.env.UKIT_NATIVE = env.UKIT_NATIVE ?? '';
  process.env.UKIT_NATIVE_BIN = env.UKIT_NATIVE_BIN ?? '';
  native.resetNativeBackendCache();
  const samples = [];
  let last = [];
  for (let i = 0; i < runs + 1; i += 1) {
    const t = performance.now();
    const files = await core.discoverProjectFiles(root);
    const ms = performance.now() - t;
    last = files;
    if (i > 0) samples.push(ms); // first run warms the OS file cache
  }
  process.env.UKIT_NATIVE = saved.a ?? ''; process.env.UKIT_NATIVE_BIN = saved.b ?? '';
  samples.sort((a, b) => a - b);
  const backend = native.getLastNativeStatus?.()?.backend ?? 'js';
  return { last, label, backend, files: last.length, medianMs: +samples[Math.floor(samples.length / 2)].toFixed(1), minMs: +samples[0].toFixed(1) };
}

const js = await time('js', { UKIT_NATIVE: '0' });
const nat = await time('native', { UKIT_NATIVE_BIN: bin });
// Parity of the two result sets: files present on one side only, or with another size/hash/mtime. Node reads mtimes as
// doubles, so a time within ~120 ns of the next millisecond rounds up there and not in Rust: that 1 ms is reported apart.
const byPath = (list) => new Map(list.map((f) => [f.absolutePath, f]));
const a = byPath(js.last); const b = byPath(nat.last);
const rest = ({ mtimeMs, ...f }) => JSON.stringify(f);
let mismatches = [...b.keys()].filter((p) => !a.has(p)).length;
let mtimeRoundingOnly = 0;
for (const [p, f] of a) {
  const g = b.get(p);
  const drift = g ? Math.abs(f.mtimeMs - g.mtimeMs) : NaN;
  if (!g || rest(f) !== rest(g) || !(drift <= 1)) mismatches += 1;
  else if (drift === 1) mtimeRoundingOnly += 1;
}
// A side whose files did not all reach the comparison was not compared: that is unknown, not zero differences.
if (a.size !== js.files || b.size !== nat.files) mismatches = null;
delete js.last; delete nat.last;
console.log(JSON.stringify({ root, runs, mismatches, mtimeRoundingOnly, js, native: nat, speedup: +(js.medianMs / nat.medianMs).toFixed(2) }, null, 2));
