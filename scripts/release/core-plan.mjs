import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { HEAVY_FIRST } from './heavy-first.mjs';

// Core-suite batch planner. Pure, deterministic given (files, timing history, changed set):
//  - balance: longest-processing-time-first onto the lightest batch, using recorded per-file ms
//    (unknown files get the median known ms, or a size-scaled guess when nothing is recorded);
//  - order inside a batch: priority files first (failed on the last run, then changed since the last
//    tag / content hash differs), then longest first, so a regression surfaces early;
//  - coverage: the union of the batches is exactly the input list (asserted, never assumed).
// History lives under <root>/.cache/release-core/ (gitignored runtime cache, outside candidate bytes).
// Batches only ever WRITE pending files; the verifier folds them into timing.json before planning, so
// concurrent batches always plan from the same frozen snapshot.
export const cacheDir = (root) => path.join(root, '.cache', 'release-core');
const TIMING = 'timing.json';

export function readTiming(root) {
  try { const t = JSON.parse(readFileSync(path.join(cacheDir(root), TIMING), 'utf8')); return { files: t.files ?? {} }; } catch { return { files: {} }; }
}

export function recordPending(root, label, entries) {
  mkdirSync(cacheDir(root), { recursive: true });
  const file = path.join(cacheDir(root), `pending-${label}.json`);
  writeFileSync(`${file}.tmp`, `${JSON.stringify({ at: new Date().toISOString(), entries })}\n`);
  renameSync(`${file}.tmp`, file);
}

// entries: { [file]: { ms, failed, hash } }
export function foldPending(root) {
  const dir = cacheDir(root);
  let names = [];
  try { names = readdirSync(dir).filter((n) => /^pending-.*\.json$/.test(n)).sort(); } catch { return readTiming(root); }
  const timing = readTiming(root);
  for (const n of names) {
    try {
      const { entries } = JSON.parse(readFileSync(path.join(dir, n), 'utf8'));
      for (const [f, e] of Object.entries(entries ?? {})) timing.files[f] = { ...(timing.files[f] ?? {}), ...e };
    } catch { /* corrupt pending file: ignore, the next run rewrites it */ }
    rmSync(path.join(dir, n), { force: true });
  }
  writeFileSync(path.join(dir, `${TIMING}.tmp`), `${JSON.stringify(timing)}\n`);
  renameSync(path.join(dir, `${TIMING}.tmp`), path.join(dir, TIMING));
  return timing;
}

export function sha256File(root, rel) {
  try { return createHash('sha256').update(readFileSync(path.join(root, rel))).digest('hex'); } catch { return null; }
}

// Rust kernel `hash` op when available; deterministic JS fallback otherwise (same digests).
export async function hashFiles(root, files) {
  try {
    const mod = await import(pathToFileURL(path.join(root, 'template_project/.claude/ukit/index/lib/native.mjs')).href);
    const m = await mod.nativeHashFiles(root, files, { maxBytes: 8 * 1024 * 1024 });
    if (m) return { backend: 'native', hashes: Object.fromEntries(files.map((f) => [f, m.has(f) ? m.get(f) : sha256File(root, f)])) };
  } catch { /* fall through */ }
  return { backend: 'js', hashes: Object.fromEntries(files.map((f) => [f, sha256File(root, f)])) };
}

export function changedSinceLastTag(root) {
  try {
    const tag = execFileSync('git', ['describe', '--tags', '--abbrev=0'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000 }).trim();
    const out = execFileSync('git', ['diff', '--name-only', `${tag}`], { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], timeout: 30_000 });
    return new Set(out.split('\n').map((l) => l.trim()).filter(Boolean));
  } catch { return new Set(); }
}

const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

export function planBatches(files, count, { timing = { files: {} }, changed = new Set(), hashes = {}, sizeOf = () => 0 } = {}) {
  const unique = [...new Set(files)].sort();
  const known = unique.map((f) => timing.files[f]?.ms).filter((m) => Number.isFinite(m));
  const med = median(known);
  const estimate = (f) => {
    const ms = timing.files[f]?.ms;
    if (Number.isFinite(ms)) return ms;
    if (med != null) return med;
    const h = HEAVY_FIRST.indexOf(f);
    return 1 + sizeOf(f) / 1000 + (h === -1 ? 0 : (HEAVY_FIRST.length - h) * 1000); // no history: size, heavy-first hints
  };
  const hashChanged = (f) => hashes[f] != null && timing.files[f]?.hash != null && hashes[f] !== timing.files[f].hash;
  const tier = (f) => (timing.files[f]?.failed ? 0 : (changed.has(f) || hashChanged(f)) ? 1 : 2);
  const order = [...unique].sort((a, b) => estimate(b) - estimate(a) || (a < b ? -1 : 1));
  const batches = Array.from({ length: count }, () => ({ files: [], load: 0 }));
  for (const f of order) {
    const target = batches.reduce((m, b) => (b.load < m.load ? b : m), batches[0]); // first lightest: deterministic
    target.files.push(f); target.load += estimate(f);
  }
  const out = batches.map((b) => b.files.sort((a, c) => tier(a) - tier(c) || estimate(c) - estimate(a) || (a < c ? -1 : 1)));
  const union = out.flat();
  if (union.length !== unique.length || new Set(union).size !== unique.length || !unique.every((f) => union.includes(f))) {
    throw new Error('core batch partition does not cover the full test file list');
  }
  return { batches: out, loads: batches.map((b) => b.load), estimate };
}

export function sizeReader(root) {
  return (f) => { try { return statSync(path.join(root, f)).size; } catch { return 0; } };
}
