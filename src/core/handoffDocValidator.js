// handoffDocValidator.js — TASK-004 / Cycle C50 (mechanic #10, FR-007)
//
// Mechanical structure gate for handoff docs. Unlike taskBudgetValidator (advisory,
// exit 0), this validator is a REAL gate: the CLI twin exits 1 on any violation.
// Keep that difference explicit — do not "fix" the exit code.
//
// Exports:
//   validateHandoffDoc(markdown, kind) → { ok: boolean, failures: string[] }
//     kind ∈ 'plan' | 'task' | 'executor-report'
//
// Rules (SPEC §5 FR-007):
//   plan            — `## §1`..`## §6` headings present and in ascending order
//                     (extra trailing sections allowed), `## Planner Report`
//                     section containing `PLANNER_MODEL:`.
//   task            — required `## ` sections: Goal, Target Files, Test Cases,
//                     Test Files, Verification Commands, Acceptance Criteria,
//                     Dependencies, Interfaces; plus a `- Status:` field.
//                     When the doc also carries `## Executor Report`, the report
//                     header fields are validated too.
//   executor-report — required fields: EXECUTOR_TOOL, EXECUTOR_MODEL,
//                     EXECUTOR_SUBAGENT, RED_OUTPUT.
//
// Parsing is deliberately markdown-light and dependency-free so the logic can be
// duplicated byte-for-byte into the shipped CLI twin
// (template_project/.claude/ukit/index/handoff-doc-validator.mjs) without
// dragging `src/` into user installs — same pattern as taskBudgetValidator (C12).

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
