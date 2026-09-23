import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateHandoffDoc } from '../../src/core/handoffDocValidator.js';
import { validateHandoffDoc as validateHandoffDocTwin } from '../../template_project/.claude/ukit/index/handoff-doc-validator.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CLI = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'handoff-doc-validator.mjs');

// Fixture — well-formed plan: §1..§6 in order (extra §7 trailing is allowed),
// `## Planner Report` footer carrying `PLANNER_MODEL:`.
const VALID_PLAN = `# PLAN — C99: demo

## §1 Intent

Do the thing.

## §2 Scope

- in: everything

## §3 Approach

- boring and correct

## §4 Test Plan

| Type | Test Name | Expected |
|------|-----------|----------|
| happy | works | works |

## §5 Verification

\`\`\`bash
yarn test
\`\`\`

## §6 Acceptance

- [ ] done

## §7 Global Constraints

- Node >=18

## Planner Report

PLANNER_MODEL: devin/swe-2
PLAN_REVIEW: Approved
`;

// §4 heading removed entirely.
const PLAN_MISSING_S4 = VALID_PLAN.replace('## §4 Test Plan', '## Test Plan');

// §3 placed before §2.
const PLAN_OUT_OF_ORDER = VALID_PLAN.replace(
  '## §2 Scope\n\n- in: everything\n\n## §3 Approach',
  '## §3 Approach\n\n- boring and correct\n\n## §2 Scope\n\n- in: everything',
).replace('## §3 Approach\n\n- boring and correct\n\n## §4', '## §4');

// Planner Report present but PLANNER_MODEL absent.
const PLAN_NO_MODEL = VALID_PLAN.replace('PLANNER_MODEL: devin/swe-2\n', '');

// Fixture — well-formed task file per docs/AI_HANDOFF/tasks/_TEMPLATE.md.
const VALID_TASK = `# TASK-099 — demo task

- Status: \`ready\`
- Size: \`S\`

## Goal

Do a small thing.

## Target Files

- \`src/x.js\` — change

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | works | works | fixture |

## Test Files

- \`tests/core/x.test.js\`

## Verification Commands

\`\`\`bash
yarn test tests/core/x.test.js
\`\`\`

## Acceptance Criteria

- [ ] pass

## Dependencies

- (none)

## Interfaces

- Consumes: (none)
- Produces: (none)
`;

const TASK_MISSING_TEST_CASES = VALID_TASK.replace('## Test Cases (REQUIRED — TDD)', '## Testing');
const TASK_MISSING_STATUS = VALID_TASK.replace('- Status: `ready`\n', '');

// Task file that already carries an Executor Report — the report header fields
// are validated too (FR-007: Executor Report header fields are part of the gate).
const TASK_WITH_REPORT = `${VALID_TASK}
---

## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecTask099
RED_OUTPUT: |
  1 failed
`;

const TASK_WITH_BAD_REPORT = TASK_WITH_REPORT.replace('RED_OUTPUT: |\n  1 failed\n', '');

const VALID_REPORT = `## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecTask099
RED_OUTPUT: |
  Test Files  1 failed (1)
`;

const REPORT_MISSING_RED = VALID_REPORT.replace('RED_OUTPUT: |\n  Test Files  1 failed (1)\n', '');

function expectParity(markdown, kind) {
  expect(validateHandoffDocTwin(markdown, kind)).toEqual(validateHandoffDoc(markdown, kind));
}

describe('validateHandoffDoc — plan', () => {
  it('accepts a valid plan (§1..§6 in order + Planner Report + PLANNER_MODEL)', () => {
    const res = validateHandoffDoc(VALID_PLAN, 'plan');
    expect(res).toEqual({ ok: true, failures: [] });
    expectParity(VALID_PLAN, 'plan');
  });

  it('fails a plan missing §4 and names the section', () => {
    const res = validateHandoffDoc(PLAN_MISSING_S4, 'plan');
    expect(res.ok).toBe(false);
    expect(res.failures.some((f) => f.includes('§4'))).toBe(true);
    expectParity(PLAN_MISSING_S4, 'plan');
  });

  it('fails a plan with §3 before §2 and names the order violation', () => {
    const res = validateHandoffDoc(PLAN_OUT_OF_ORDER, 'plan');
    expect(res.ok).toBe(false);
    expect(res.failures.some((f) => /order/i.test(f) && f.includes('§3'))).toBe(true);
    expectParity(PLAN_OUT_OF_ORDER, 'plan');
  });

  it('fails a plan whose Planner Report lacks PLANNER_MODEL', () => {
    const res = validateHandoffDoc(PLAN_NO_MODEL, 'plan');
    expect(res.ok).toBe(false);
    expect(res.failures.some((f) => f.includes('PLANNER_MODEL'))).toBe(true);
    expectParity(PLAN_NO_MODEL, 'plan');
  });
});

describe('validateHandoffDoc — task', () => {
  it('accepts a valid task file', () => {
    const res = validateHandoffDoc(VALID_TASK, 'task');
    expect(res).toEqual({ ok: true, failures: [] });
    expectParity(VALID_TASK, 'task');
  });

  it('fails a task missing Test Cases and names the field', () => {
    const res = validateHandoffDoc(TASK_MISSING_TEST_CASES, 'task');
    expect(res.ok).toBe(false);
    expect(res.failures.some((f) => f.includes('Test Cases'))).toBe(true);
    expectParity(TASK_MISSING_TEST_CASES, 'task');
  });

  it('fails a task missing the Status field', () => {
    const res = validateHandoffDoc(TASK_MISSING_STATUS, 'task');
    expect(res.ok).toBe(false);
    expect(res.failures.some((f) => f.includes('Status'))).toBe(true);
    expectParity(TASK_MISSING_STATUS, 'task');
  });

  it('accepts a task carrying a complete Executor Report', () => {
    const res = validateHandoffDoc(TASK_WITH_REPORT, 'task');
    expect(res).toEqual({ ok: true, failures: [] });
    expectParity(TASK_WITH_REPORT, 'task');
  });

  it('fails a task whose Executor Report lacks RED_OUTPUT', () => {
    const res = validateHandoffDoc(TASK_WITH_BAD_REPORT, 'task');
    expect(res.ok).toBe(false);
    expect(res.failures.some((f) => f.includes('RED_OUTPUT'))).toBe(true);
    expectParity(TASK_WITH_BAD_REPORT, 'task');
  });
});

describe('validateHandoffDoc — executor-report', () => {
  it('accepts a complete report', () => {
    const res = validateHandoffDoc(VALID_REPORT, 'executor-report');
    expect(res).toEqual({ ok: true, failures: [] });
    expectParity(VALID_REPORT, 'executor-report');
  });

  it('fails a report missing RED_OUTPUT and names the field', () => {
    const res = validateHandoffDoc(REPORT_MISSING_RED, 'executor-report');
    expect(res.ok).toBe(false);
    expect(res.failures.some((f) => f.includes('RED_OUTPUT'))).toBe(true);
    expectParity(REPORT_MISSING_RED, 'executor-report');
  });
});

describe('validateHandoffDoc — empty input', () => {
  it('lists every required section for an empty plan', () => {
    const res = validateHandoffDoc('', 'plan');
    expect(res.ok).toBe(false);
    for (const s of ['§1', '§2', '§3', '§4', '§5', '§6', 'Planner Report']) {
      expect(res.failures.some((f) => f.includes(s))).toBe(true);
    }
    expectParity('', 'plan');
  });

  it('lists every required section for an empty task', () => {
    const res = validateHandoffDoc('', 'task');
    expect(res.ok).toBe(false);
    for (const s of ['Goal', 'Target Files', 'Test Cases', 'Test Files', 'Verification Commands', 'Acceptance Criteria', 'Dependencies', 'Interfaces', 'Status']) {
      expect(res.failures.some((f) => f.includes(s))).toBe(true);
    }
    expectParity('', 'task');
  });
});

describe('handoff-doc-validator.mjs CLI', () => {
  it('exits 0 with PASS on a valid plan and 1 with FAIL lines on an invalid one', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-docval-'));
    try {
      const good = path.join(dir, 'PLAN.md');
      const bad = path.join(dir, 'PLAN-bad.md');
      fs.writeFileSync(good, VALID_PLAN);
      fs.writeFileSync(bad, PLAN_MISSING_S4);

      const okRun = spawnSync(process.execPath, [CLI, good], { encoding: 'utf8' });
      expect(okRun.status).toBe(0);
      expect(okRun.stdout).toContain(`PASS ${good}`);

      const badRun = spawnSync(process.execPath, [CLI, bad], { encoding: 'utf8' });
      expect(badRun.status).toBe(1);
      expect(badRun.stdout).toContain(`FAIL ${bad}:`);
      expect(badRun.stdout).toContain('§4');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
