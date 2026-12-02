#!/usr/bin/env node
// ready-gate.mjs — CR-06: `ready` is a verdict, verified from disk, never from memory.
//
// Verifies that every task currently marked `ready` (task file `- Status:` line and/or the
// INDEX.md row) has BOTH gates recorded on disk:
//   1. a tool-written `Validator: ok <YYYY-MM-DD>` (or `Validator: dismissed <YYYY-MM-DD> — reason`)
//      line inside the task's `## Discussion` section — a verdict held only in session
//      memory does not count (compaction-safe);
//   2. `PLAN_REVIEW: Approved` in the root's PLAN.md.
// It also flags index/task status mismatches (one side flipped, the other did not).
//
// Usage:
//   node .claude/ukit/index/ready-gate.mjs [handoff-root]      (default: docs/AI_HANDOFF)
//
// Output:
//   `READY_GATE: ok` when every ready task is evidenced;
//   otherwise one named `tasks not ready: <gate> -> <TASK-ID>` / `index/task mismatch -> <TASK-ID>`
//   line per problem. Exit 0 = gates pass, exit 1 = gate failure (the flip step must stop),
//   exit 2 = usage error.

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

const READY_STATUSES = new Set(['ready']);

function readFileSafe(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function fileStatus(markdown) {
  const m = /^-\s*Status:\s*`?([a-z_]+)`?/im.exec(String(markdown || ''));
  return m ? m[1].toLowerCase() : null;
}

function discussionSection(markdown) {
  const text = String(markdown || '');
  const heading = /^##\s+Discussion\s*$/m.exec(text);
  if (!heading) return null;
  const rest = text.slice(heading.index + heading[0].length);
  const boundary = /^##\s|^-{3,}\s*$/m.exec(rest);
  return boundary ? rest.slice(0, boundary.index) : rest;
}

// Only the exact line shapes count, anchored to a line start (CR tolerated for CRLF files):
//   - `Validator: ok <YYYY-MM-DD> ukit@<ver>` — written by task-budget-validator --record only;
//   - `Validator: dismissed <YYYY-MM-DD> — <reason>` — the hand-written documented override.
// Forged 2-field lines, headings, quoted prose and mid-sentence mentions do not satisfy the gate.
const VALIDATOR_OK_LINE = /^Validator: ok \d{4}-\d{2}-\d{2} ukit@\S+[ \t\r]*$/m;
const VALIDATOR_DISMISSED_LINE = /^Validator: dismissed \d{4}-\d{2}-\d{2} — \S.*?[ \t\r]*$/m;

function hasValidatorRecord(markdown) {
  const section = discussionSection(markdown);
  if (section == null) return false;
  return VALIDATOR_OK_LINE.test(section) || VALIDATOR_DISMISSED_LINE.test(section);
}

// INDEX.md is a markdown table whose header row locates the Status column; rows before the
// table or with fewer cells are ignored (history prose, not rows).
function indexStatuses(root) {
  const raw = readFileSafe(path.join(root, 'INDEX.md'));
  if (raw == null) return null;
  const statuses = new Map();
  const lines = raw.split('\n');
  let statusCol = -1;
  for (const line of lines) {
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim().replace(/^`+|`+$/g, '').trim());
    if (statusCol < 0) {
      statusCol = cells.findIndex((c) => /^status$/i.test(c));
      continue;
    }
    if (cells.length <= statusCol) continue;
    if (!/^TASK-/i.test(cells[0])) continue;
    const id = cells[0].replace(/^task-/i, 'TASK-');
    statuses.set(id, cells[statusCol].toLowerCase());
  }
  return statuses;
}

function listTaskFiles(root) {
  const tasksDir = path.join(root, 'tasks');
  let entries;
  try {
    entries = fs.readdirSync(tasksDir);
  } catch {
    return [];
  }
  return entries
    .filter((f) => /^TASK-.*\.md$/i.test(f))
    .map((f) => path.join(tasksDir, f))
    .sort();
}

function main() {
  const root = process.argv[2] || 'docs/AI_HANDOFF';
  if (process.argv[3]) {
    console.log(`READY_GATE: usage error — expected at most one root argument, got ${process.argv.length - 2}`);
    process.exit(2);
  }

  const problems = [];
  const indexStatusesMap = indexStatuses(root);
  if (indexStatusesMap == null) {
    console.log(`tasks not ready: index missing -> ${path.join(root, 'INDEX.md')}`);
    process.exit(1);
  }

  const plan = readFileSafe(path.join(root, 'PLAN.md'));
  // The planner footer line `PLAN_REVIEW: Approved by <reviewer model>` (line start only).
  const planApproved = plan != null && /^PLAN_REVIEW: Approved by \S/m.test(plan);
  let anyReady = false;

  for (const file of listTaskFiles(root)) {
    // Normalise the TASK- prefix so `task-001.md` and `TASK-001` name the same INDEX row.
    const id = path.basename(file, '.md').replace(/^task-/i, 'TASK-');
    const markdown = readFileSafe(file);
    if (markdown == null) continue;
    const status = fileStatus(markdown);
    const indexed = indexStatusesMap.get(id);
    indexStatusesMap.delete(id);

    const claimedReady = READY_STATUSES.has(status) || READY_STATUSES.has(indexed);
    if (!claimedReady) continue;
    anyReady = true;

    if (status !== indexed) {
      problems.push(`index/task mismatch -> ${id} (file=${status || 'none'} index=${indexed || 'none'})`);
    }
    if (!hasValidatorRecord(markdown)) {
      problems.push(`tasks not ready: validator -> ${id} (no recorded Validator: ok/dismissed line in ## Discussion)`);
    }
  }

  // INDEX rows pointing at a task file that no longer exists: a ready row without its file
  // is unverifiable evidence.
  for (const [id, status] of indexStatusesMap) {
    if (READY_STATUSES.has(status)) {
      problems.push(`index/task mismatch -> ${id} (index=ready, task file missing)`);
    }
  }

  if (anyReady && !planApproved) {
    problems.push('tasks not ready: plan review (PLAN.md has no PLAN_REVIEW: Approved)');
  }

  if (problems.length > 0) {
    for (const p of problems.sort()) console.log(p);
    process.exit(1);
  }
  console.log('READY_GATE: ok');
  process.exit(0);
}

if (isDirectRun()) {
  main();
}
