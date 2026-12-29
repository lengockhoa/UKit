// The part of the core-suite planner (core-plan.mjs, repo-only) that verify-release.mjs loads, so that only this
// ships. History lives under <root>/.cache/release-core/ (gitignored runtime cache, outside candidate bytes).
import { readFileSync, writeFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';

export const cacheDir = (root) => path.join(root, '.cache', 'release-core');
const TIMING = 'timing.json';

export function readTiming(root) {
  try { const t = JSON.parse(readFileSync(path.join(cacheDir(root), TIMING), 'utf8')); return { files: t.files ?? {} }; } catch { return { files: {} }; }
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

// Verifier check before PASS: the published plan exists and every chunk has a done marker. A lane that stopped
// claiming early (budget) or died mid-chunk leaves a gap here, so an unrun chunk can never become a PASS.
export function undoneChunks(dir) {
  let queue;
  try { queue = JSON.parse(readFileSync(path.join(dir, 'queue.json'), 'utf8')); } catch { return null; }
  const done = new Set(readdirSync(dir).filter((n) => n.startsWith('done-')).map((n) => Number(n.slice(5))));
  return queue.map((_, i) => i).filter((i) => !done.has(i));
}
