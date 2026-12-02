#!/usr/bin/env node
// amend-guard.mjs — CR-10: overwriting PLAN.md / SPEC.md / LEDGER.md (or any planned file)
// requires a preserved copy under `amendments/rev-<NN>/<same relative path>` first.
//
// A valid copy must be: a regular, non-empty file at the SAME relative subpath as the file
// being overwritten (queued/foo/PLAN.md needs amendments/rev-NN/queued/foo/PLAN.md, never a
// root copy), byte-identical to the current file (the copy is the prior version, taken
// right before the rewrite), and not a symlink. A brand-new target (absent on disk) needs
// no copy, but a queued/<slug> directory that already exists is a collision and needs one.
//
// Mechanical scope: this checker verifies the COPY exists before a rewrite. It is invoked
// by the create/planner instructions before composing a revised plan (prose enforcement —
// hosts have no Write-time hook for docs paths).
//
// Usage:
//   node .claude/ukit/index/amend-guard.mjs <handoff-root> <FILE.md> [FILE.md ...]
//
// Output:
//   `AMEND_GUARD: ok` when every named file is either brand-new or has a valid copy;
//   otherwise one `overwrite blocked: <FILE> has no amendments/rev-<NN> copy — copy the prior
//   version to the next unused rev dir first` line per blocked file. Exit 0 = safe, 1 = blocked, 2 = usage.

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

function isDirectRun() {
  try {
    return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

const GUARDED = new Set(['PLAN.md', 'SPEC.md', 'LEDGER.md', 'INDEX.md', 'NOTES.md', 'SOURCE.md']);

function lstatSafe(file) {
  try {
    return fs.lstatSync(file);
  } catch {
    return null;
  }
}

// A valid preserved copy: same relative subpath under some rev-NN, regular file (no symlink),
// non-empty, and — when `currentBuf` is given — byte-identical to the file it protects.
// `currentBuf === null` accepts any valid copy (used for a queued/<slug> collision check).
function hasValidCopy(root, rel, currentBuf) {
  const amendmentsDir = path.join(root, 'amendments');
  let entries;
  try {
    entries = fs.readdirSync(amendmentsDir);
  } catch {
    return false;
  }
  return entries
    .filter((e) => /^rev-\d+$/.test(e))
    .some((rev) => {
      const copy = path.join(amendmentsDir, rev, rel);
      const st = lstatSafe(copy);
      if (!st || !st.isFile() || st.size === 0) return false;
      if (currentBuf === null) return true;
      try {
        return fs.readFileSync(copy).equals(currentBuf);
      } catch {
        return false;
      }
    });
}

function main() {
  const root = process.argv[2];
  const files = process.argv.slice(3);
  if (!root || files.length === 0) {
    console.log('AMEND_GUARD: usage error — expected `<root> <FILE.md> [FILE.md ...]`');
    process.exit(2);
  }
  const blocked = [];
  for (const rel of files) {
    const base = path.basename(rel);
    if (!GUARDED.has(base)) {
      console.log(`AMEND_GUARD: usage error — ${base} is not a guarded planning file (${[...GUARDED].join(', ')})`);
      process.exit(2);
    }
    const relToRoot = path.relative(path.resolve(root), path.resolve(root, rel));
    if (path.isAbsolute(rel) || relToRoot === '..' || relToRoot.startsWith('..' + path.sep)) {
      console.log(`AMEND_GUARD: usage error — ${rel} escapes the handoff root`);
      process.exit(2);
    }
    const target = path.join(root, rel);
    const st = lstatSafe(target);
    if (!st) {
      // Brand-new file: nothing is overwritten — unless its queued/<slug> unit already exists.
      const unitDir = path.dirname(target);
      const isQueuedUnit = path.basename(path.dirname(unitDir)) === 'queued';
      const unitExists = isQueuedUnit && fs.existsSync(unitDir) && fs.readdirSync(unitDir).length > 0;
      if (unitExists && !hasValidCopy(root, rel, null)) blocked.push(rel);
      continue;
    }
    if (!st.isFile()) {
      blocked.push(rel);
      continue;
    }
    if (!hasValidCopy(root, rel, fs.readFileSync(target))) {
      blocked.push(rel);
    }
  }
  if (blocked.length > 0) {
    for (const rel of blocked) {
      console.log(`overwrite blocked: ${rel} has no amendments/rev-<NN> copy — copy the prior version to the next unused rev dir first`);
    }
    process.exit(1);
  }
  console.log('AMEND_GUARD: ok');
  process.exit(0);
}

if (isDirectRun()) {
  main();
}
