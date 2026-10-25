import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Wiring pins for the audited handoff-create/planner repairs:
//   CR-06 ready-gate checker before every flip-to-ready;
//   CR-07 resume-gates branch (needs_breakdown + unapproved plan → gates only, no overwrite);
//   CR-08 `--record` writes the Validator verdict from the tool;
//   CR-10 amend-guard checker before overwriting PLAN/SPEC/LEDGER (mechanical check,
//        prose invocation);
//   CR-11 plan-count checker for an owner-stated N;
//   CR-12 source snapshot before Step 1 of create;
//   LA-08 adapter files describe the same pipeline accurately (omp overlay + AGENTS +
//        Codex README — Codex is instruction-mediated only).
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const flat = (rel) => read(rel).replace(/\s+/g, ' ');

const CREATE = 'template_project/.claude/commands/ukit/handoff-create.md';
const FULLSTACK = 'template_project/.claude/commands/ukit/handoff-fullstack.md';
const IMPLEMENT = 'template_project/.claude/commands/ukit/handoff-implement.md';
const PLANNERS = [
  'template_project/.claude/agents/handoff-planner.md',
  'template_project/.omp/agents/handoff-planner.md',
];
const OMP_OVERLAY = 'template_project/instructions/overlays/omp-rules.md';
const AGENTS = 'template_project/AGENTS.md';
const CODEX_README = 'template_project/.codex/README.md';

describe('CR-06 — the flip-to-ready step runs the ready-gate checker first', () => {
  const files = [CREATE, FULLSTACK, ...PLANNERS];
  it('every flipping doc names ready-gate.mjs and stops on failure', () => {
    for (const rel of files) {
      const text = flat(rel);
      expect(text, rel).toMatch(/node \.claude\/ukit\/index\/ready-gate\.mjs/);
      expect(text, rel).toMatch(/READY_GATE: ok/);
      expect(text, rel).toMatch(/(?:do not flip|never flip|the flip must not run|no task flips)/i);
    }
  });

  it('create runs the gate before the flip instruction, not after', () => {
    const text = read(CREATE);
    const gate = text.indexOf('node .claude/ukit/index/ready-gate.mjs');
    const flip = text.indexOf('flip ONLY the tasks');
    expect(gate).toBeGreaterThan(-1);
    expect(flip).toBeGreaterThan(gate);
  });
});

describe('CR-07 — resume gates: needs_breakdown + unapproved plan re-runs gates only', () => {
  it('create and fullstack have an explicit resume-gates branch', () => {
    for (const rel of [CREATE, FULLSTACK]) {
      const text = flat(rel);
      expect(text, rel).toMatch(/resume gates/i);
      expect(text, rel).toMatch(/needs_breakdown/);
      expect(text, rel).toMatch(/do not re-intake|no re-intake|without re-intake|never re-intake|no re-planning|do not re-plan/i);
      expect(text, rel).toMatch(/never overwrite|no overwrite/i);
    }
  });

  it('implement tells the model exactly how to get the gates run', () => {
    const text = flat(IMPLEMENT);
    expect(text).toMatch(/tasks not ready: <gate> -> run `?\/ukit:handoff-create`? resume gates/i);
  });
});

describe('CR-08 — the validator records its own verdict via --record', () => {
  const files = [CREATE, FULLSTACK, ...PLANNERS];
  it('planning docs offer the --record form as one simple command', () => {
    for (const rel of files) {
      const text = flat(rel);
      expect(text, rel).toContain(
        'node .claude/ukit/index/task-budget-validator.mjs --record docs/AI_HANDOFF/tasks/TASK-001.md',
      );
      expect(text, rel).toMatch(/--record/);
      expect(text, rel).toMatch(/never records a needs_breakdown verdict|refuses a non-ok verdict/i);
    }
  });
});

describe('CR-10 — amend-guard: overwrite requires an amendments/rev copy (mechanical check, prose invocation)', () => {
  const files = [CREATE, FULLSTACK, ...PLANNERS];
  it('the guarded docs name amend-guard.mjs and state the enforcement split', () => {
    for (const rel of files) {
      const text = flat(rel);
      expect(text, rel).toMatch(/node \.claude\/ukit\/index\/amend-guard\.mjs/);
      expect(text, rel).toMatch(/enforcement is prose|invocation is prose/i);
    }
  });
});

describe('CR-11 — plan-count checker backs the owner-stated count', () => {
  it('create and fullstack invoke plan-count.mjs', () => {
    for (const rel of [CREATE, FULLSTACK]) {
      expect(flat(rel), rel).toMatch(/node \.claude\/ukit\/index\/plan-count\.mjs/);
    }
  });
});

describe('CR-12 — the source snapshot runs before Step 1 of create', () => {
  it('the snapshot command appears before the Step 1 heading', () => {
    const text = read(CREATE);
    const snap = text.indexOf('node .claude/ukit/index/source-snapshot.mjs');
    const step1 = text.indexOf('## Step 1');
    expect(snap).toBeGreaterThan(-1);
    expect(step1).toBeGreaterThan(snap);
  });

  it('the pre-Step-1 block keeps the MISSING fallback wording', () => {
    const before = read(CREATE).slice(0, read(CREATE).indexOf('## Step 1'));
    expect(before).toContain('source snapshot MISSING');
  });
});

describe('LA-08 — adapter files describe create gates, needs_breakdown, snapshot, ready-checker and landing', () => {
  const ADAPTERS = [OMP_OVERLAY, AGENTS, CODEX_README];
  it('each adapter names the gate trio and the checker scripts accurately', () => {
    for (const rel of ADAPTERS) {
      const text = flat(rel);
      expect(text, rel).toMatch(/needs_breakdown/);
      expect(text, rel).toMatch(/source-snapshot\.mjs/);
      expect(text, rel).toMatch(/ready-gate\.mjs/);
      expect(text, rel).toMatch(/land-worktree\.mjs/);
      expect(text, rel).toMatch(/PLAN_REVIEW: Approved/);
    }
  });

  it('the Codex adapter states it is instruction-mediated only', () => {
    expect(flat(CODEX_README)).toMatch(/instruction-mediated only/i);
  });

  it('the rendered omp RULES file stays in sync with its overlay', () => {
    const overlay = flat(OMP_OVERLAY);
    const rendered = flat('.omp/RULES.md');
    for (const marker of ['source-snapshot.mjs', 'ready-gate.mjs', 'land-worktree.mjs']) {
      expect(overlay, 'overlay').toContain(marker);
      expect(rendered, 'rendered .omp/RULES.md').toContain(marker);
    }
  });
});
