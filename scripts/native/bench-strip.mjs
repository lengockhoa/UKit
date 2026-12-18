#!/usr/bin/env node
// Compare the native batch read+comment-strip vs the JS reference (read + stripCommentsStringAware).
//   node scripts/native/bench-strip.mjs [root] [--runs N]
// UKIT_NATIVE_BIN picks the binary.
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
const native = await import(pathToFileURL(path.join(repo, 'template_project/.claude/ukit/index/lib/native.mjs')).href);
const { stripCommentsStringAware } = await import(pathToFileURL(path.join(repo, 'src/index/buildIndex.js')).href);

const CAP = 8 * 1024 * 1024;
const rels = execFileSync('git', ['ls-files', '-z'], { cwd: root, maxBuffer: 256 * 1024 * 1024, timeout: 60_000 }).toString().split('\0').filter(Boolean)
  .filter((r) => /\.(?:m?js|cjs|jsx?|tsx?)$/i.test(r))
  .filter((r) => { try { return fs.statSync(path.join(root, r)).isFile(); } catch { return false; } });

async function median(fn) {
  const samples = [];
  let last;
  for (let i = 0; i < runs + 1; i += 1) {
    const t = performance.now();
    last = await fn();
    if (i > 0) samples.push(performance.now() - t);
  }
  samples.sort((a, b) => a - b);
  return { last, medianMs: +samples[Math.floor(samples.length / 2)].toFixed(1), minMs: +samples[0].toFixed(1) };
}

const js = await median(async () => {
  const out = new Map();
  for (const rel of rels) {
    try { out.set(rel, stripCommentsStringAware(await fs.promises.readFile(path.join(root, rel), 'utf8'))); } catch { /* skipped like the caller */ }
  }
  return out;
});
native.resetNativeBackendCache();
const nat = await median(async () => {
  const out = new Map();
  for (let s = 0; s < rels.length; s += 5000) {
    const part = await native.nativeStripFiles(root, rels.slice(s, s + 5000), { maxBytes: CAP, timeoutMs: 60_000 });
    for (const [k, v] of part ?? []) out.set(k, v);
  }
  return out;
});
let mismatches = 0;
for (const [k, v] of nat.last) if (js.last.get(k) !== v) mismatches += 1;
console.log(JSON.stringify({
  root, runs, files: rels.length, nativeAnswered: nat.last.size, mismatches,
  js: { medianMs: js.medianMs, minMs: js.minMs }, native: { medianMs: nat.medianMs, minMs: nat.minMs },
  speedup: +(js.medianMs / nat.medianMs).toFixed(2),
}, null, 2));
