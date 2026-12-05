#!/usr/bin/env node
// Compare the native batch content probe vs the JS reference per-file probe.
//   node scripts/native/bench-grep.mjs [root] [--runs N]
// Needles are fixed to a realistic error message; UKIT_NATIVE_BIN picks the binary.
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

const CAP = 512 * 1024;
const NEEDLES = ['cannot', 'read', 'property'];
const rels = execFileSync('git', ['ls-files', '-z'], { cwd: root, maxBuffer: 256 * 1024 * 1024, timeout: 60_000 }).toString().split('\0').filter(Boolean)
  .filter((r) => /\.(?:m?js|cjs|jsx?|tsx?|py|go|rs|sh|sql)$/i.test(r))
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

// JS reference: the scanContentLane per-file step at its 24-file batch concurrency.
const js = await median(async () => {
  const out = [];
  for (let s = 0; s < rels.length; s += 24) {
    out.push(...await Promise.all(rels.slice(s, s + 24).map(async (rel) => {
      const abs = path.join(root, rel);
      try {
        if (fs.statSync(abs).size > CAP) return null;
        const text = await fs.promises.readFile(abs, 'utf8');
        const size = Buffer.byteLength(text, 'utf8');
        if (text.length === 0) return { size, lines: [] };
        const lower = text.toLowerCase();
        if (!NEEDLES.every((n) => lower.includes(n))) return { size, lines: [] };
        const i = lower.split('\n').findIndex((l) => NEEDLES.every((n) => l.includes(n)));
        return { size, lines: i >= 0 ? [i + 1] : [] };
      } catch { return null; }
    })));
  }
  return out;
});
native.resetNativeBackendCache();
const nat = await median(async () => {
  const out = [];
  for (let s = 0; s < rels.length; s += 240) out.push(...(await native.nativeGrepFiles(root, rels.slice(s, s + 240), NEEDLES, { maxBytes: CAP }) ?? []));
  return out;
});
let mismatches = 0; let answered = 0;
nat.last.forEach((slot, i) => { if (!slot) return; answered += 1; if (JSON.stringify(slot) !== JSON.stringify(js.last[i])) mismatches += 1; });
console.log(JSON.stringify({
  root, runs, files: rels.length, nativeAnswered: answered, mismatches,
  js: { medianMs: js.medianMs, minMs: js.minMs }, native: { medianMs: nat.medianMs, minMs: nat.minMs },
  speedup: +(js.medianMs / nat.medianMs).toFixed(2),
}, null, 2));
