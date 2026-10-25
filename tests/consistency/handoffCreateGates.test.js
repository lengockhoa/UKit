import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Roadmap-create field regression (evidence /tmp/ukit-roadmap-create-harness, 2026-10-24):
// a genuine installed `claude -p /ukit:handoff-create` run over a long roadmap exposed
// five product defects. These contract tests pin the fixes — the command/agent/skill files
// ARE the program, so the pins are on the structural markers a planner session reads
// (same posture as handoffCreateQueueing.test.js).
//
//   1. Planner Bash calls were denied by COMMAND SHAPE (`cd <dir>; cat rel/file`
//      compounds; `for i in 1..8` loops with variables) — the task-budget validator never
//      ran. The instructions must demand ONE simple command per task file, literal path.
//   2. No SOURCE.md / sha256 was recorded. The planner must persist the source verbatim
//      through one simple helper command, or state `source snapshot MISSING` explicitly.
//   3. Tasks were left `ready` although the validator AND the independent plan review never
//      ran. Tasks must be born non-ready and flip to `ready` only after both gates.
//   4. The source said "at least two plans"; the model wrote ONE PLAN with group labels.
//      A stated plan count must become that many real plans in the supported layout.
//   5. LEDGER vocabulary forced rejected/proposal/example rows into `deferred`; tests had
//      non-deterministic "X or nothing" expectations; a grep for a literal `Coverage:`
//      line was presented as coverage evidence; delivery-order qualifiers were dropped.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
// Prose wraps across lines; contract phrases are matched against whitespace-collapsed text.
const flat = (rel) => read(rel).replace(/\s+/g, ' ');
const exists = (rel) => fs.existsSync(path.join(root, rel));

const CREATE = 'template_project/.claude/commands/ukit/handoff-create.md';
const FULLSTACK = 'template_project/.claude/commands/ukit/handoff-fullstack.md';
const PLANNER_CLAUDE = 'template_project/.claude/agents/handoff-planner.md';
const PLANNER_OMP = 'template_project/.omp/agents/handoff-planner.md';
const PLANNERS = [PLANNER_CLAUDE, PLANNER_OMP];
const SKILL = 'template_project/.claude/skills/advisor-plan/SKILL.md';
const REFERENCE = 'template_project/.claude/skills/advisor-plan/REFERENCE.md';
const RULES = 'template_project/docs/AI_HANDOFF/RULES.md';
const TEMPLATE_TASK = 'template_project/docs/AI_HANDOFF/tasks/_TEMPLATE.md';
const SNAPSHOT_HELPER = 'template_project/.claude/ukit/index/source-snapshot.mjs';

describe('gate 1 — validator runs as ONE simple command per task file', () => {
  const files = [CREATE, FULLSTACK, ...PLANNERS];

  it('every create/planner doc requires one simple command with a literal task path', () => {
    for (const rel of files) {
      const text = flat(rel);
      expect(text, rel).toMatch(/ONE simple command/i);
      expect(text, rel).toContain(
        'node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-001.md',
      );
    }
  });

  it('the forbidden command shapes are named so the model never retries them', () => {
    for (const rel of files) {
      const text = flat(rel);
      expect(text, rel).toMatch(/no `cd`/i);
      expect(text, rel).toMatch(/no (?:`?for`?\/`?while`? )?loop/i);
      expect(text, rel).toMatch(/shell variable/i);
      expect(text, rel).toMatch(/no pipes?/i);
    }
  });

  it('planners read files with Read/Glob/Grep, not cat/head/sed compounds', () => {
    for (const rel of PLANNERS) {
      const text = flat(rel);
      expect(text, rel).toMatch(/Read\/Glob\/Grep/);
      expect(text, rel).toMatch(/`cat`\/`head`\/`sed`/);
    }
  });

  it('one command per file: several tasks means repeated calls, not a loop', () => {
    for (const rel of files) {
      const text = flat(rel);
      expect(text, rel).toMatch(/one command per (?:task )?file|per task file/i);
      expect(text, rel).toMatch(/repeat(?:ed)?(?: the command)? per task|one file per call|eight tasks = eight separate calls/i);
    }
  });
});

describe('gate 2 — SOURCE.md snapshot via a deterministic helper, or explicit MISSING', () => {
  it('helper exists under template_project/.claude/ukit/index/', () => {
    expect(exists(SNAPSHOT_HELPER)).toBe(true);
  });

  it('create and fullstack name the helper as one simple node command', () => {
    for (const rel of [CREATE, FULLSTACK]) {
      const text = flat(rel);
      expect(text, rel).toMatch(/node \.claude\/ukit\/index\/source-snapshot\.mjs/);
    }
  });

  it('an unwritable snapshot must be declared MISSING in PLAN and LEDGER, never silent', () => {
    for (const rel of [CREATE, FULLSTACK, REFERENCE]) {
      const text = flat(rel);
      expect(text, rel).toContain('source snapshot MISSING');
    }
  });
});

describe('gate 3 — tasks are born non-ready; ready requires validator AND review', () => {
  it('task files are written needs_breakdown first, in all four create/planner docs', () => {
    for (const rel of [CREATE, FULLSTACK, ...PLANNERS]) {
      const text = flat(rel);
      expect(text, rel).toMatch(/needs_breakdown/);
      // Pinned to the operative imperative sentence, not any mention of the status.
      expect(text, rel).toMatch(
        /write every task file `Status: needs_breakdown`(?: first)?(?= — `ready` is a verdict, not a default)/i,
      );
    }
  });

  it('ready requires BOTH the validator verdict and the independent review approval', () => {
    for (const rel of [CREATE, FULLSTACK, ...PLANNERS]) {
      const text = flat(rel);
      expect(text, rel).toMatch(/VERDICT: ok/);
      expect(text, rel).toMatch(/Approved/);
      // Both gates must be named as required together — the gates-pairing phrasing
      // every create/planner doc carries, not a wildcard span.
      expect(text, rel).toMatch(/both gates (?:pass|passed|completed)/i);
    }
  });

  it('budget exhaustion, denial or interruption leaves tasks non-ready and says so', () => {
    for (const rel of [CREATE, FULLSTACK, ...PLANNERS]) {
      const text = flat(rel);
      expect(text, rel).toMatch(/budget exhaust|interruption|denial/i);
      expect(text, rel).toMatch(
        /INDEX\.md and ACTIVE\.md must (?:say|name) which gate is missing/i,
      );
    }
  });

  it('the status vocabulary includes needs_breakdown where tasks are described', () => {
    expect(read(TEMPLATE_TASK)).toMatch(/needs_breakdown/);
    expect(read(RULES)).toMatch(/needs_breakdown/);
  });

  it('the create hand-off paragraph no longer promises unconditional ready', () => {
    const text = read(CREATE);
    expect(text).not.toMatch(/the command stops with the tasks in `status=ready`/);
    expect(text).toMatch(
      /every task is `ready` only when both gates passed \(validator\s+`VERDICT: ok` per task \+ review `Approved`\)/,
    );
  });
});

describe('gate 6 — validator verdicts persist in the task file; the flip reads disk, not memory', () => {
  const files = [CREATE, FULLSTACK, ...PLANNERS];

  it('each verdict is appended to the task ## Discussion thread right after it exists', () => {
    for (const rel of files) {
      const text = flat(rel);
      expect(text, rel).toContain('Validator: ok <YYYY-MM-DD>');
      expect(text, rel).toContain('Validator: dismissed <YYYY-MM-DD>');
      expect(text, rel).toMatch(/[Rr]ight after each `VERDICT: ok`/);
      expect(text, rel).toMatch(/`## Discussion`/);
      // Compaction-safety is the point: the verdict lives in the file, not the session.
      expect(text, rel).toMatch(/[Vv]erdicts live on disk, not in session memory/);
    }
  });

  it('the flip-to-ready step reads the recorded lines from disk; unrecorded tasks stay needs_breakdown', () => {
    for (const rel of files) {
      const text = flat(rel);
      expect(text, rel).toMatch(/records? `Validator: ok <date>`/);
      expect(text, rel).toMatch(/re-read each task file from disk|re-reading the task files from disk/);
      expect(text, rel).toMatch(/without the recorded `Validator:` line stays `needs_breakdown`/);
    }
  });

  it('planning_incomplete is a human-readable ACTIVE.md marker only, outside the parsed vocabulary', () => {
    for (const rel of [CREATE, FULLSTACK, ...PLANNERS]) {
      const text = flat(rel);
      expect(text, rel).toMatch(/planning_incomplete/);
      expect(text, rel).toMatch(/human-readable ACTIVE\.md marker only/);
      expect(text, rel).toMatch(/never write `planning_incomplete` into/);
    }
  });

  it('the task template documents the Validator verdict line in the Discussion thread format', () => {
    const text = read(TEMPLATE_TASK);
    expect(text).toContain('Validator: ok <YYYY-MM-DD>');
    expect(text).toContain('Validator: dismissed');
  });
});

describe('gate 4 — an owner-stated plan count becomes that many real plans', () => {
  for (const [label, rel] of [['create', CREATE], ['fullstack', FULLSTACK]]) {
    it(`${label}: stated plan count → real plan units in the supported layout`, () => {
      const text = flat(rel);
      expect(text).toMatch(/[Pp]lan count/);
      expect(text).toMatch(/queued\/<slug>\//);
      expect(text).toMatch(/own SPEC\.md|its own SPEC\.md|own `SPEC\.md`/i);
      expect(text).toMatch(/labels? inside one PLAN[^.]*never satisfy|never satisfy a stated count/i);
      expect(text).toMatch(/owner-decision item/i);
    });
  }
});

describe('gate 5 — LEDGER vocabulary, deterministic tests, real verification evidence, dependencies', () => {
  it('proposal/example/rejected items are NOTES entries, never squeezed into deferred', () => {
    for (const rel of [CREATE, REFERENCE]) {
      const text = flat(rel);
      expect(text, rel).toMatch(/`proposal`\/`example`\/`rejected`|proposal, example, rejected|proposal\/example\/rejected/i);
      expect(text, rel).toMatch(/NOTES\.md/);
      expect(text, rel).toMatch(/never[^\n]*`deferred`|not `deferred`/i);
    }
  });

  it('task test expectations must be deterministic — no "X or nothing" outcomes', () => {
    for (const rel of PLANNERS) {
      const text = flat(rel);
      expect(text, rel).toMatch(/deterministic/i);
      expect(text, rel).toMatch(/or nothing/i);
    }
  });

  it('grepping a literal Coverage line is named out as non-evidence', () => {
    for (const rel of PLANNERS) {
      const text = flat(rel);
      expect(text, rel).toMatch(/Coverage: 20\/20|`Coverage: N\/N`/);
      expect(text, rel).toMatch(/not (?:implementation )?(?:coverage )?evidence|not a test|proves nothing|proves only/i);
    }
  });

  it('source delivery-order qualifiers become Dependencies', () => {
    for (const rel of PLANNERS) {
      const text = flat(rel);
      expect(text, rel).toMatch(/delivery-order qualifier|ordering qualifier/i);
      expect(text, rel).toMatch(/after import works|once [^`]+ lands/i);
      expect(text, rel).toMatch(/Dependencies/i);
    }
  });
});
