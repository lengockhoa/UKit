import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, linkSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { HEAVY_FIRST } from './heavy-first.mjs';

// Core-suite batch planner. Pure, deterministic given (files, timing history, changed set):
//  - balance: longest-processing-time-first onto the lightest batch, using recorded per-file ms
//    (unknown files get the median known ms, or a size-scaled guess when nothing is recorded);
//  - fail-first tiers: failed last run, new test files, explicit focus, dev area (changed since the last tag /
//    content hash differs / stem matches a changed source), module-mates, rest. Failed + focus files always go to
//    batch 1; new/dev files and module-mates fill batch 1 only up to a fair share (the critical path stays bounded)
//    and run first in whichever batch they land; then longest first, so a regression surfaces early;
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

// Test files added since the last tag (git) + untracked; empty without git.
export function addedSinceLastTag(root) {
  const run = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], timeout: 30_000 });
  const lines = (o) => o.split('\n').map((l) => l.trim()).filter(Boolean);
  const out = new Set();
  try { for (const f of lines(run(['ls-files', '--others', '--exclude-standard']))) out.add(f); } catch { /* no git */ }
  try {
    const tag = run(['describe', '--tags', '--abbrev=0']).trim();
    for (const f of lines(run(['diff', '--diff-filter=A', '--name-only', tag]))) out.add(f);
  } catch { /* no tag */ }
  return out;
}

// New = added since the last tag / untracked, or never timed while a timing history exists.
export function newTestFiles(root, files, timing) {
  const out = addedSinceLastTag(root);
  if (Object.keys(timing.files).length > 0) for (const f of files) if (!timing.files[f]) out.add(f);
  return out;
}

export function changedSinceLastTag(root) {
  try {
    const tag = execFileSync('git', ['describe', '--tags', '--abbrev=0'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000 }).trim();
    const out = execFileSync('git', ['diff', '--name-only', `${tag}`], { cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'], timeout: 30_000 });
    return new Set(out.split('\n').map((l) => l.trim()).filter(Boolean));
  } catch { return new Set(); }
}

export const parseFocus = (raw) => String(raw ?? '').split(',').map((x) => x.trim().replace(/\\/g, '/').replace(/^\.\//, '')).filter(Boolean);
const matchesFocus = (f, focus) => focus.some((p) => f === p || f.startsWith(p.endsWith('/') ? p : `${p}/`));
const isTestFile = (f) => /\.test\.[cm]?[jt]sx?$/.test(f) || /(^|\/)tests?\//.test(f);
const stemOf = (f) => path.posix.basename(f).replace(/\.[^.]+$/, '');
// Cheap source->test mapping: a changed non-test file's stem (>= 4 chars, not generic) appears in the test's basename.
export const changedStems = (changed) => [...new Set([...changed].filter((f) => !isTestFile(f)).map(stemOf).filter((s) => s.length >= 4 && !['index', 'main', 'utils', 'types'].includes(s)))];
const stemMatches = (f, stems) => isTestFile(f) && stems.some((s) => path.posix.basename(f).toLowerCase().includes(s.toLowerCase()));
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

export function planBatches(files, count, { timing = { files: {} }, changed = new Set(), hashes = {}, sizeOf = () => 0, focus = [], added = new Set() } = {}) {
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
  // Priority tiers (order only; every file still runs once): 0 failed last run, 1 new test files
  // (`added`: added since tag, or absent from a non-empty timing history - computed by newTestFiles()), 2 focus (explicit prefixes), 3 dev area
  // (changed since tag / content changed / tests whose stem matches a changed source), 4 module-mates
  // (same directory) of tiers 0-3, 5 rest. Hot modules stay contiguous: ordered by their best tier.
  const failed = new Set(unique.filter((f) => timing.files[f]?.failed));
  const fresh = new Set(unique.filter((f) => !failed.has(f) && added.has(f)));
  const focused = new Set(unique.filter((f) => !failed.has(f) && !fresh.has(f) && matchesFocus(f, focus)));
  const stems = changedStems(changed);
  const dev = new Set(unique.filter((f) => !failed.has(f) && !fresh.has(f) && !focused.has(f)
    && (changed.has(f) || hashChanged(f) || stemMatches(f, stems))));
  const dirOf = (f) => path.posix.dirname(f);
  const areas = new Set([...failed, ...fresh, ...focused, ...dev].map(dirOf));
  const tier = (f) => (failed.has(f) ? 0 : fresh.has(f) ? 1 : focused.has(f) ? 2 : dev.has(f) ? 3 : areas.has(dirOf(f)) ? 4 : 5);
  const moduleBest = new Map();
  for (const f of unique) moduleBest.set(dirOf(f), Math.min(moduleBest.get(dirOf(f)) ?? 9, tier(f)));
  const byLongest = (a, b) => estimate(b) - estimate(a) || (a < b ? -1 : 1);
  const byTier = (a, b) => (tier(a) <= 4 || tier(b) <= 4
    ? (moduleBest.get(dirOf(a)) - moduleBest.get(dirOf(b)) || (dirOf(a) < dirOf(b) ? -1 : dirOf(a) > dirOf(b) ? 1 : 0) || tier(a) - tier(b) || byLongest(a, b))
    : byLongest(a, b));
  const hot = unique.filter((f) => tier(f) <= 4).sort(byTier);
  const batches = Array.from({ length: count }, () => ({ files: [], load: 0 }));
  // Files that failed last run and explicit focus files always go to batch 1. New/dev files and all module-mates fill
  // batch 1 only up to a fair share; overflow is balanced into the other batches, where byTier still runs them first.
  // Forcing a whole large module (hundreds of files) or every new test into batch 1 would blow the batch timeout.
  const total = unique.reduce((n, f) => n + estimate(f), 0);
  const placed = new Set();
  for (const f of hot) {
    const mustPlace = tier(f) === 0 || tier(f) === 2;
    if (!mustPlace && batches[0].load >= total / count) continue;
    batches[0].files.push(f); batches[0].load += estimate(f); placed.add(f);
  }
  for (const f of unique.filter((x) => !placed.has(x)).sort(byLongest)) {
    const target = batches.reduce((m, b) => (b.load < m.load ? b : m), batches[0]); // first lightest: deterministic
    target.files.push(f); target.load += estimate(f);
  }
  const out = batches.map((b) => b.files.sort(byTier));
  const priorities = out.map((b) => b.filter((f) => tier(f) <= 4)); // hot prefix in planned order
  const union = out.flat();
  if (union.length !== unique.length || new Set(union).size !== unique.length || !unique.every((f) => union.includes(f))) {
    throw new Error('core batch partition does not cover the full test file list');
  }
  return { batches: out, loads: batches.map((b) => b.load), estimate, hot, priorities };
}

export function sizeReader(root) {
  return (f) => { try { return statSync(path.join(root, f)).size; } catch { return 0; } };
}

// Shared work queue (work-stealing). The verifier's heavy-lane cap is adaptive (2-3), so N fixed batches run in
// ceil(N/cap) waves and the slowest wave dictates the wall time (5.2.3: batches 157/222/146/152/125 s, 510 s total).
// Instead every core phase is a LANE that claims the next chunk of ONE planned order until the queue is empty:
// the work balances over however many lanes actually run, and a lane that starts late simply finds less (or no) work.
// The order is the single-batch plan (fail-first tiers, then longest first), cut into chunks of ~targetMs recorded
// work. Coverage is asserted; each chunk is claimed exactly once via an atomic mkdir.
export function buildQueue(files, plan, { targetMs, minChunkMs = 20_000, divisor = 40 } = {}) {
  const ordered = plan.batches[0];
  const total = ordered.reduce((n, f) => n + plan.estimate(f), 0);
  const limit = targetMs ?? Math.max(minChunkMs, total / divisor);
  const chunks = [];
  let cur = []; let load = 0;
  for (const f of ordered) {
    cur.push(f); load += plan.estimate(f);
    if (load >= limit) { chunks.push(cur); cur = []; load = 0; }
  }
  if (cur.length) chunks.push(cur);
  const hot = new Set(plan.hot);
  const queue = chunks.map((c) => ({ files: c, priority: c.filter((f) => hot.has(f)) }));
  const flat = queue.flatMap((c) => c.files);
  const unique = [...new Set(files)];
  if (flat.length !== unique.length || new Set(flat).size !== unique.length || !unique.every((f) => flat.includes(f))) {
    throw new Error('core work queue does not cover the full test file list');
  }
  return queue;
}

// Tests that compare real wall times against each other are only meaningful on a machine that is not running the other
// lanes: under load both sides of the comparison drift apart. Such a file carries a `// @test-serial` line. It becomes its
// own chunk at the END of the queue, and only the last lane runs it, once every other chunk has ended.
export const SERIAL_MARK = /^\/\/ @test-serial\b/m;
export function splitSerial(files, cwd = process.cwd()) {
  const isSerial = (f) => { try { return SERIAL_MARK.test(readFileSync(path.join(cwd, f), 'utf8').slice(0, 2000)); } catch { return false; } };
  const serial = files.filter(isSerial);
  return { parallel: files.filter((f) => !serial.includes(f)), serial };
}
export const serialChunks = (serial) => [...serial].sort().map((f) => ({ files: [f], priority: [], serial: true }));

// A chunk has ended when its lane is finished with it, passed or failed (the pass marker is `done-`).
export function markChunkEnded(dir, i) { writeFileSync(path.join(dir, `end-${i}`), ''); }
export function runningChunks(dir) {
  const names = readdirSync(dir); const ended = new Set(names.filter((n) => n.startsWith('end-')).map((n) => n.slice(4)));
  // A lane that was killed never says that its chunk ended: its process is gone, so nothing runs there any more.
  const gone = (n) => { try { process.kill(Number(readFileSync(path.join(dir, n, 'pid'), 'utf8')), 0); return false; } catch (e) { return e.code === 'ESRCH'; } };
  return names.filter((n) => n.startsWith('claim-') && !ended.has(n.slice(6)) && !gone(n)).map((n) => Number(n.slice(6)));
}

// First lane publishes the plan (hard link = atomic create-if-absent, readers never see a partial file); every other
// lane adopts it, so lanes can never disagree on the chunking even if their own planning inputs drifted.
export function publishQueue(dir, queue) {
  mkdirSync(dir, { recursive: true });
  const planFile = path.join(dir, 'queue.json');
  const tmp = path.join(dir, `queue.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`);
  writeFileSync(tmp, JSON.stringify(queue));
  try { linkSync(tmp, planFile); } catch (e) { if (e.code !== 'EEXIST') throw e; } finally { rmSync(tmp, { force: true }); }
  return JSON.parse(readFileSync(planFile, 'utf8'));
}

// Claim policy for a lane: lanes 1..N-1 stop claiming new chunks after 70% of the verifier's per-step deadline so
// one lane cannot drain the whole suite past it (serial mode / cap stepped down under load); the last lane never stops.
export const LANE_CLAIM_BUDGET = 0.7;
export function laneMayClaim({ index, count, elapsedMs, stepTimeoutMs }) {
  return index === count || elapsedMs < LANE_CLAIM_BUDGET * (Number(stepTimeoutMs) || 10 * 60 * 1000);
}

// A chunk is complete only once its lane ran it and it passed (marker written after the vitest run).
export function markChunkDone(dir, i) { writeFileSync(path.join(dir, `done-${i}`), ''); }

// Verifier check before PASS: the published plan exists and every chunk has a done marker. A lane that stopped
// claiming early (budget) or died mid-chunk leaves a gap here, so an unrun chunk can never become a PASS.
export function undoneChunks(dir) {
  let queue;
  try { queue = JSON.parse(readFileSync(path.join(dir, 'queue.json'), 'utf8')); } catch { return null; }
  const done = new Set(readdirSync(dir).filter((n) => n.startsWith('done-')).map((n) => Number(n.slice(5))));
  return queue.map((_, i) => i).filter((i) => !done.has(i));
}

// Claims the lowest unclaimed chunk index (atomic mkdir), or null when the queue is drained.
export function claimChunk(dir, total, from = 0) {
  for (let i = from; i < total; i += 1) {
    const claim = path.join(dir, `claim-${i}`);
    try { mkdirSync(claim); } catch (e) { if (e.code !== 'EEXIST') throw e; continue; }
    writeFileSync(path.join(claim, 'pid'), String(process.pid));
    return i;
  }
  return null;
}
