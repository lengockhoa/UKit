#!/usr/bin/env node
// plan-count.mjs — CR-11: an owner-stated plan count is delivered as that many real plan
// units, never as group labels inside one PLAN.md.
//
// A "real plan unit" is a directory carrying its own PLAN.md **and** INDEX.md, where both
// files are non-empty regular files with a recognisable markdown heading (`# …`):
//   - the audited root itself (canonical `docs/AI_HANDOFF/` or a queued root) counts once
//     when it has both files;
//   - each `queued/<slug>/` under it with both files counts once. Units are deduplicated by
//     realpath, so a symlinked alias of an already-counted directory is not a second unit.
// A queued dir with only some of the files (or files that are empty / headingless) is
// reported as incomplete and never satisfies the count.
//
// Usage:
//   node .claude/ukit/index/plan-count.mjs <handoff-root> <expected-count>
//
// Output:
//   `PLAN_COUNT: ok (<found>/<expected>)` or
//   `plan count: <found> real plan units found, owner stated <expected>` plus one
//   `plan unit incomplete -> <dir>` line per queued dir that has only some of the files.
//   Exit 0 = satisfied, 1 = count not met, 2 = usage.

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

const HEADING = /^#{1,6}\s+\S/m;

// A recognisable planning file: regular (not a symlink), non-empty, carries a heading.
function isRealPlanFile(file) {
  try {
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.size === 0) return false;
    return HEADING.test(fs.readFileSync(file, 'utf8'));
  } catch {
    return false;
  }
}

function hasAnyPlanFile(dir) {
  return fs.existsSync(path.join(dir, 'PLAN.md')) || fs.existsSync(path.join(dir, 'INDEX.md'));
}

function isPlanUnit(dir) {
  return isRealPlanFile(path.join(dir, 'PLAN.md')) && isRealPlanFile(path.join(dir, 'INDEX.md'));
}

function main() {
  const root = process.argv[2];
  const expectedRaw = process.argv[3];
  const expected = Number(expectedRaw);
  if (!root || !Number.isInteger(expected) || expected < 1) {
    console.log('PLAN_COUNT: usage error — expected `<root> <positive-integer>`');
    process.exit(2);
  }

  const units = [];
  const seen = new Set();
  const incomplete = [];
  const addUnit = (dir) => {
    let real;
    try {
      real = fs.realpathSync(dir);
    } catch {
      return;
    }
    if (seen.has(real)) return;
    seen.add(real);
    units.push(dir);
  };

  if (isPlanUnit(root)) addUnit(root);

  let slugs;
  try {
    slugs = fs.readdirSync(path.join(root, 'queued'));
  } catch {
    slugs = [];
  }
  for (const slug of slugs.sort()) {
    const dir = path.join(root, 'queued', slug);
    let stat;
    try {
      stat = fs.statSync(dir); // follows symlinks: a symlinked unit dir is still a directory
    } catch {
      continue;
    }
    if (!stat.isDirectory()) continue;
    if (isPlanUnit(dir)) addUnit(dir);
    else if (hasAnyPlanFile(dir)) incomplete.push(dir);
  }

  for (const dir of incomplete) {
    console.log(`plan unit incomplete -> ${dir} (a real unit needs its own non-empty PLAN.md and INDEX.md with a heading)`);
  }
  if (units.length < expected) {
    console.log(`plan count: ${units.length} real plan units found, owner stated ${expected}`);
    process.exit(1);
  }
  console.log(`PLAN_COUNT: ok (${units.length}/${expected})`);
  process.exit(0);
}

if (isDirectRun()) {
  main();
}
