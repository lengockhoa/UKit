#!/usr/bin/env node
// Compare native batch hashing vs the streamed JS reference on a project root.
//   node scripts/native/bench-hash.mjs [root] [--runs N]
// UKIT_NATIVE_BIN picks the binary (default: native/target/release/ukit-native).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const runsIdx = args.indexOf('--runs');
const runs = runsIdx >= 0 ? Number(args[runsIdx + 1]) || 5 : 5;
const root = path.resolve(args.find((a, i) => !a.startsWith('--') && i !== runsIdx + 1) ?? repo);
const bin = process.env.UKIT_NATIVE_BIN || path.join(repo, 'native', 'target', 'release', process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
if (!fs.existsSync(bin)) { console.error(`no native binary at ${bin}`); process.exit(1); }
process.env.UKIT_NATIVE = ''; process.env.UKIT_NATIVE_BIN = bin;

const core = await import(pathToFileURL(path.join(repo, 'template_project/.claude/ukit/index/lib/index-core.mjs')).href);
const native = await import(pathToFileURL(path.join(repo, 'template_project/.claude/ukit/index/lib/native.mjs')).href);
const MAX = core.MAX_CONTENT_HASH_BYTES;

const rels = execFileSync('git', ['ls-files', '-z'], { cwd: root, maxBuffer: 256 * 1024 * 1024, timeout: 60_000 }).toString().split('\0').filter(Boolean)
  .filter((r) => { try { return fs.statSync(path.join(root, r)).isFile(); } catch { return false; } });

async function median(fn) {
  const samples = [];
  let last;
  for (let i = 0; i < runs + 1; i += 1) {
    const t = performance.now();
    last = await fn();
    if (i > 0) samples.push(performance.now() - t); // first run warms the OS cache
  }
  samples.sort((a, b) => a - b);
  return { last, medianMs: +samples[Math.floor(samples.length / 2)].toFixed(1), minMs: +samples[0].toFixed(1) };
}

// JS reference at the same bounded concurrency discovery uses.
const js = await median(async () => {
  const out = new Map();
  let next = 0;
  await Promise.all(Array.from({ length: 16 }, async () => {
    while (next < rels.length) {
      const rel = rels[next++];
      const abs = path.join(root, rel);
      out.set(rel, await core.hashFileContent(abs, fs.statSync(abs).size));
    }
  }));
  return out;
});
native.resetNativeBackendCache();
const nat = await median(() => native.nativeHashFiles(root, rels, { maxBytes: MAX }));
let mismatches = 0; let answered = 0;
for (const [rel, sha] of nat.last ?? []) { answered += 1; if (js.last.get(rel) !== sha) mismatches += 1; }
console.log(JSON.stringify({
  root, runs, files: rels.length, nativeAnswered: answered, mismatches,
  js: { medianMs: js.medianMs, minMs: js.minMs }, native: { medianMs: nat.medianMs, minMs: nat.minMs },
  speedup: +(js.medianMs / nat.medianMs).toFixed(2),
}, null, 2));
