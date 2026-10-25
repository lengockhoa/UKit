import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// CR-06 — deterministic ready gate. `ready` may only be written when the task has a
// tool-written `Validator: ok` line AND PLAN.md carries `PLAN_REVIEW: Approved`.
const GATE = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '../../template_project/.claude/ukit/index/ready-gate.mjs',
);

const TASK_READY_OK = (id) => `# ${id} — x

- Status: \`ready\`
- Size: \`S\`

## Goal

Small.

## Discussion

Validator: ok 2026-10-24 ukit@3.4.67
`;

const TASK_NEEDS = (id) => `# ${id} — x

- Status: \`needs_breakdown\`

## Discussion

(chưa có comment)
`;

const TASK_READY_NO_VALIDATOR = (id) => `# ${id} — x

- Status: \`ready\`

## Discussion

(chưa có comment)
`;

function index(rows) {
  return ['# INDEX', '', '| Task | Status |', '|---|---|', ...rows.map(([id, st]) => `| ${id} | ${st} |`), ''].join('\n');
}

function makeCycle(dir, { plan, indexRows, tasks }) {
  fs.mkdirSync(path.join(dir, 'tasks'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'PLAN.md'), plan, 'utf8');
  fs.writeFileSync(path.join(dir, 'INDEX.md'), index(indexRows), 'utf8');
  for (const [id, body] of Object.entries(tasks)) {
    fs.writeFileSync(path.join(dir, 'tasks', `${id}.md`), body, 'utf8');
  }
}

function run(dir) {
  return spawnSync(process.execPath, [GATE, dir], { encoding: 'utf8' });
}

const PLAN_APPROVED = '# Plan\n\n## Planner Report\nPLANNER_MODEL: x\nPLAN_REVIEW: Approved by unic-smart\n';
const PLAN_OPEN = '# Plan\n\n## Planner Report\nPLANNER_MODEL: x\n';

describe('ready-gate.mjs (CR-06)', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ready-gate-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('exits 0 when every ready task has a Validator: ok line and PLAN is Approved', () => {
    makeCycle(dir, {
      plan: PLAN_APPROVED,
      indexRows: [['TASK-001', 'ready']],
      tasks: { 'TASK-001': TASK_READY_OK('TASK-001') },
    });
    const r = run(dir);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/READY_GATE: ok/);
  });

  it('exits 1 with a named reason when a ready task lacks the recorded validator line', () => {
    makeCycle(dir, {
      plan: PLAN_APPROVED,
      indexRows: [['TASK-001', 'ready']],
      tasks: { 'TASK-001': TASK_READY_NO_VALIDATOR('TASK-001') },
    });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/tasks not ready: validator -> TASK-001/);
  });

  it('exits 1 when PLAN.md has no PLAN_REVIEW: Approved, even with validator lines present', () => {
    makeCycle(dir, {
      plan: PLAN_OPEN,
      indexRows: [['TASK-001', 'ready']],
      tasks: { 'TASK-001': TASK_READY_OK('TASK-001') },
    });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/tasks not ready: plan review/);
  });

  it('catches a task file flipped to ready while INDEX still says needs_breakdown', () => {
    makeCycle(dir, {
      plan: PLAN_APPROVED,
      indexRows: [['TASK-001', 'needs_breakdown']],
      tasks: { 'TASK-001': TASK_READY_OK('TASK-001') },
    });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/index\/task mismatch -> TASK-001/);
  });

  it('needs_breakdown tasks never fail the gate (they simply are not ready)', () => {
    makeCycle(dir, {
      plan: PLAN_OPEN,
      indexRows: [['TASK-001', 'needs_breakdown']],
      tasks: { 'TASK-001': TASK_NEEDS('TASK-001') },
    });
    const r = run(dir);
    expect(r.status).toBe(0);
  });

  it('a Validator: dismissed line satisfies the validator gate', () => {
    const dismissed = TASK_READY_OK('TASK-001').replace(
      'Validator: ok 2026-10-24 ukit@3.4.67',
      'Validator: dismissed 2026-10-24 — intentional single-file slice',
    );
    makeCycle(dir, {
      plan: PLAN_APPROVED,
      indexRows: [['TASK-001', 'ready']],
      tasks: { 'TASK-001': dismissed },
    });
    expect(run(dir).status).toBe(0);
  });

  it('never exits with a crash code on a missing directory; reports a named reason', () => {
    const r = run(path.join(dir, 'does-not-exist'));
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/tasks not ready: index/);
  });

  // --- Reproducer 1: Validator line must be tool-written (line-start + ukit@ stamp) ---
  const taskWithDiscussion = (id, discussionBody, status = 'ready') =>
    `# ${id} — x\n\n- Status: \`${status}\`\n- Size: \`S\`\n\n## Goal\n\nSmall.\n\n## Discussion\n\n${discussionBody}\n`;

  it('RED: a forged legacy 2-field `Validator: ok <date>` line does not satisfy the gate', () => {
    makeCycle(dir, {
      plan: PLAN_APPROVED,
      indexRows: [['TASK-001', 'ready']],
      tasks: { 'TASK-001': taskWithDiscussion('TASK-001', 'Validator: ok 2026-01-01') },
    });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/tasks not ready: validator -> TASK-001/);
  });

  it('RED: prose that mentions a Validator: ok line mid-sentence does not satisfy the gate', () => {
    makeCycle(dir, {
      plan: PLAN_APPROVED,
      indexRows: [['TASK-001', 'ready']],
      tasks: {
        'TASK-001': taskWithDiscussion('TASK-001', 'I did NOT get Validator: ok 2026-01-01 yet'),
      },
    });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/tasks not ready: validator -> TASK-001/);
  });

  it('RED: a heading-style `### … · Validator: ok …` line is not the tool-written shape', () => {
    makeCycle(dir, {
      plan: PLAN_APPROVED,
      indexRows: [['TASK-001', 'ready']],
      tasks: {
        'TASK-001': taskWithDiscussion('TASK-001', '### 2026-10-24 · planner · Validator: ok 2026-10-24 ukit@3.4.67'),
      },
    });
    expect(run(dir).status).toBe(1);
  });

  it('a tool-written line with the ukit@ stamp still passes (the exact --record shape)', () => {
    makeCycle(dir, {
      plan: PLAN_APPROVED,
      indexRows: [['TASK-001', 'ready']],
      tasks: { 'TASK-001': taskWithDiscussion('TASK-001', 'Validator: ok 2026-10-24 ukit@3.4.67') },
    });
    expect(run(dir).status).toBe(0);
  });

  // --- Reproducer 2: PLAN_REVIEW must be the planner footer line, not prose ---
  it('RED: prose `PLAN_REVIEW: Approved is required; not yet` does not approve the plan', () => {
    makeCycle(dir, {
      plan: '# Plan\n\n## Planner Report\nPLANNER_MODEL: x\nPLAN_REVIEW: Approved is required; not yet\n',
      indexRows: [['TASK-001', 'ready']],
      tasks: { 'TASK-001': TASK_READY_OK('TASK-001') },
    });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/tasks not ready: plan review/);
  });

  // --- Reproducer 5: status / file-name case tolerance (fail-closed, consistent) ---
  it('RED: `Status: Ready` (capitalised) in the task file is still claimed ready and checked', () => {
    makeCycle(dir, {
      plan: PLAN_OPEN,
      indexRows: [['TASK-001', 'needs_breakdown']],
      tasks: { 'TASK-001': TASK_READY_OK('TASK-001').replace('`ready`', '`Ready`') },
    });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/index\/task mismatch -> TASK-001/);
  });

  it('RED: a lowercase task file name `task-001.md` is matched to its INDEX row TASK-001', () => {
    makeCycle(dir, {
      plan: PLAN_APPROVED,
      indexRows: [['TASK-001', 'ready']],
      tasks: { 'task-001': TASK_READY_OK('TASK-001') },
    });
    const r = run(dir);
    expect(r.stdout).not.toMatch(/task file missing/);
    expect(r.status).toBe(0);
  });
});
