#!/usr/bin/env node
// handoff-doc-validator.mjs — TASK-004 / Cycle C50 (shipped CLI twin)
//
// Self-contained twin of src/core/handoffDocValidator.js for user installs (no `src/`).
// The logic below is a literal port — keep the two files behavior-identical when editing.
//
// REAL GATE — unlike task-budget-validator.mjs (advisory, always exit 0), this
// script exits 1 on any violation. Do not "fix" the exit code.
//
// Usage:
//   node .claude/ukit/index/handoff-doc-validator.mjs <file.md> [file.md...]
//
// Kind detection per file: basename PLAN.md → 'plan'; TASK-*.md → 'task';
// otherwise content sniffing (`## §1` → plan, `## Goal` → task, else
// executor-report). Task files carrying `## Executor Report` are also checked
// against the report header contract.
//
// Output:
//   `PASS <file>` when clean; one `FAIL <file>: <rule>` line per violation.
//   Exit 0 when every file passes, 1 otherwise, 2 on usage/read errors.

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const PLAN_SECTIONS = ['§1', '§2', '§3', '§4', '§5', '§6'];

const TASK_SECTIONS = [
  'Goal',
  'Target Files',
  'Test Cases',
  'Test Files',
  'Verification Commands',
  'Acceptance Criteria',
  'Dependencies',
  'Interfaces',
];

const REPORT_FIELDS = ['EXECUTOR_TOOL', 'EXECUTOR_MODEL', 'EXECUTOR_SUBAGENT', 'RED_OUTPUT'];

// Section helpers. Any line starting with `## ` opens a section; the body runs
// until the next `## ` line or EOF. Returns [{ name, body, pos }] in file order.
function splitSections(markdown) {
  const sections = [];
  const lines = String(markdown).split('\n');
  let current = null;
  lines.forEach((line, idx) => {
    const m = line.match(/^##\s+(.+?)\s*$/);
    if (m) {
      current = { name: m[1], body: '', pos: idx };
      sections.push(current);
    } else if (current) {
      current.body += line + '\n';
    }
  });
  return sections;
}

// Positions of `## §<n>` headings, keyed by the literal token ('§1'..'§6').
// A heading matches when its name starts with the token (`## §1 Intent`).
function planSectionPositions(sections) {
  const positions = new Map();
  for (const s of sections) {
    for (const token of PLAN_SECTIONS) {
      // `## §10`/`## §12` must not satisfy `§1` — the token only matches when it
      // is the whole heading or is followed by a non-digit boundary (space, colon…).
      if (!positions.has(token) && new RegExp(`^${token}(?!\\d)`).test(s.name)) positions.set(token, s.pos);
    }
  }
  return positions;
}

function hasSection(sections, name) {
  return sections.some((s) => s.name === name || s.name.startsWith(`${name} `) || s.name.startsWith(`${name}(`));
}

function getSection(sections, name) {
  return sections.find((s) => s.name === name || s.name.startsWith(`${name} `) || s.name.startsWith(`${name}(`));
}

function validatePlan(markdown) {
  const failures = [];
  const sections = splitSections(markdown);
  const positions = planSectionPositions(sections);

  for (const token of PLAN_SECTIONS) {
    if (!positions.has(token)) failures.push(`missing required section heading "## ${token}"`);
  }

  // Order check over the sections that exist: each must appear after the
  // highest position seen so far.
  let maxPos = -1;
  for (const token of PLAN_SECTIONS) {
    const pos = positions.get(token);
    if (pos === undefined) continue;
    if (pos < maxPos) {
      failures.push(`section order violation: "## ${token}" appears after a later section`);
    } else {
      maxPos = pos;
    }
  }

  const report = getSection(sections, 'Planner Report');
  if (!report) {
    failures.push('missing required section "## Planner Report"');
  } else if (!/^PLANNER_MODEL\s*:/m.test(report.body)) {
    failures.push('missing required field "PLANNER_MODEL:" inside "## Planner Report"');
  }

  return failures;
}

function validateExecutorReportFields(markdown, prefix) {
  const failures = [];
  for (const field of REPORT_FIELDS) {
    if (!new RegExp(`^${field}\\s*:`, 'm').test(markdown)) {
      failures.push(`${prefix}missing required field "${field}:"`);
    }
  }
  return failures;
}

function validateTask(markdown) {
  const failures = [];
  const sections = splitSections(markdown);

  for (const name of TASK_SECTIONS) {
    if (!hasSection(sections, name)) failures.push(`missing required section "## ${name}"`);
  }
  if (!/^\s*-?\s*Status\s*:/m.test(markdown)) {
    failures.push('missing required field "Status:"');
  }

  // A task file that already carries an Executor Report must satisfy the
  // report header contract too (FR-007).
  const report = getSection(sections, 'Executor Report');
  if (report) {
    failures.push(...validateExecutorReportFields(report.body, 'executor-report: '));
  }

  return failures;
}

export function validateHandoffDoc(markdown, kind) {
  const text = String(markdown ?? '');
  let failures;
  if (kind === 'plan') failures = validatePlan(text);
  else if (kind === 'task') failures = validateTask(text);
  else if (kind === 'executor-report') failures = validateExecutorReportFields(text, '');
  else failures = [`unknown kind "${kind}" (expected plan|task|executor-report)`];
  return { ok: failures.length === 0, failures };
}

// CLI-only helpers below (not part of the canonical module).

function detectKind(filePath, markdown) {
  const base = path.basename(filePath);
  if (/^PLAN\.md$/i.test(base)) return 'plan';
  if (/^TASK-.*\.md$/i.test(base)) return 'task';
  if (/^##\s+§1/m.test(markdown)) return 'plan';
  if (/^##\s+Goal\b/m.test(markdown)) return 'task';
  return 'executor-report';
}

function main() {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error('usage: handoff-doc-validator.mjs <file.md> [file.md...]');
    process.exit(2);
  }
  let failed = false;
  for (const file of files) {
    let markdown;
    try {
      markdown = fs.readFileSync(file, 'utf8');
    } catch (err) {
      console.log(`FAIL ${file}: unreadable (${err.message})`);
      failed = true;
      continue;
    }
    const { ok, failures } = validateHandoffDoc(markdown, detectKind(file, markdown));
    if (ok) {
      console.log(`PASS ${file}`);
    } else {
      failed = true;
      for (const f of failures) console.log(`FAIL ${file}: ${f}`);
    }
  }
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main();
}
