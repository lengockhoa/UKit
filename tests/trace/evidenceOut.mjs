// Where a trace test writes its evidence/artifact files.
// By default: a per-process mirror under os.tmpdir(), removed at process exit, so a test run never
// modifies a tracked file. Only UKIT_REGEN_EVIDENCE=1 writes the tracked path itself.
// Wrap the path where it is built, so writing and reading back use the same physical file.
// Reading committed evidence of other rows/batches must NOT go through this module.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Kept on globalThis: vitest may evaluate this module many times in one process.
const state = (globalThis.__ukitEvidenceOut ??= { root: null, seeded: new Set() });

function mirrorRoot() {
  if (!state.root) {
    state.root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-evidence-'));
    process.on('exit', () => fs.rmSync(state.root, { recursive: true, force: true }));
  }
  return state.root;
}

// Accepts a repo-relative or absolute path; paths outside the repo are returned unchanged.
export function evidenceOut(trackedPath) {
  const tracked = path.resolve(REPO_ROOT, trackedPath);
  const rel = path.relative(REPO_ROOT, tracked);
  if (process.env.UKIT_REGEN_EVIDENCE === '1' || rel.startsWith('..') || path.isAbsolute(rel)) return tracked;
  const target = path.join(mirrorRoot(), rel);
  const isDir = fs.existsSync(tracked) && fs.statSync(tracked).isDirectory();
  fs.mkdirSync(isDir ? target : path.dirname(target), { recursive: true });
  // Seed once with the committed content so a read before the first write still sees it.
  if (!isDir && !state.seeded.has(target)) {
    state.seeded.add(target);
    if (fs.existsSync(tracked)) fs.copyFileSync(tracked, target);
  }
  return target;
}

// Repo-relative paths of the evidence files this process actually wrote to the mirror (content new or
// different from the committed file). Empty with UKIT_REGEN_EVIDENCE=1, where git status shows them.
export function writtenEvidence() {
  return [...state.seeded].filter((target) => {
    if (!fs.existsSync(target)) return false;
    const tracked = path.join(REPO_ROOT, path.relative(state.root, target));
    return !fs.existsSync(tracked) || !fs.readFileSync(tracked).equals(fs.readFileSync(target));
  }).map((target) => path.relative(state.root, target).split(path.sep).join('/'));
}
