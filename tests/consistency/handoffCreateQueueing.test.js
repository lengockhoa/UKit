import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `/ukit:handoff-create` must never overwrite a LIVE fullstack run.
//
// The regression: a session planning while `docs/AI_HANDOFF/RUN.md` carried an
// unfinished fullstack cursor could still overwrite `PLAN.md`/`SPEC.md`/
// `tasks/TASK-*.md` whenever the canonical INDEX showed all tasks `ready` (the
// "re-run allowed" rule). That destroys in-flight tasks, executor reports and
// verdicts. The contract now is: a live run is preserved, the new plan is QUEUED
// under `docs/AI_HANDOFF/queued/<slug>/`, and only an explicit abandonment may
// replace the live run. The planner is handed one planning-only output root and
// never launches an executor; fullstack P2 can discover queued plans.
//
// These contracts are prose (the command files ARE the program), so the pin is on
// the structural markers the planner/executor read — the same posture the sibling
// ompCommandParity / payloadDocs tests take for command doc contracts.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const CREATE = 'template_project/.claude/commands/ukit/handoff-create.md';
const FULLSTACK = 'template_project/.claude/commands/ukit/handoff-fullstack.md';

describe('handoff-create — live fullstack run is never overwritten (queued instead)', () => {
  it('declares the queued path and that a live run is preserved', () => {
    const text = read(CREATE);
    expect(text).toMatch(/live fullstack run is never overwritten/i);
    expect(text).toContain('docs/AI_HANDOFF/queued/');
    // The canonical files a live run owns must be named as untouchable.
    for (const f of ['RUN.md', 'INDEX.md', 'PLAN.md', 'SPEC.md', 'ACTIVE.md', 'tasks/TASK-*.md']) {
      expect(text, `create must name ${f} as not-to-be-touched`).toContain(f);
    }
  });

  it('routes overwrite-replacement through explicit abandonment only', () => {
    const text = read(CREATE);
    expect(text).toMatch(/explicit(?:ly)?[^\n]*abandon|abandonment/i);
    // Abandonment is performed by handoff-clear, which closes the cursor.
    expect(text).toContain('/ukit:handoff-clear');
  });

  it('hands the planner an explicit planning-only output root and no executor', () => {
    const text = read(CREATE);
    expect(text).toMatch(/planning-only output root/i);
    expect(text).toContain('OUTPUT_ROOT');
    expect(text).toMatch(/never launches an executor/i);
    // The planner's one output root is chosen by the live-run guard.
    expect(text).toMatch(/OUTPUT_ROOT = docs\/AI_HANDOFF\/queued\//);
    expect(text).toMatch(/OUTPUT_ROOT = docs\/AI_HANDOFF\/\b/);
  });

  it('the live-run guard reads RUN.md Phase and overrides the re-run-allowed rule', () => {
    const text = read(CREATE);
    expect(text).toMatch(/Phase:\s*`?is \*\*not\*\*|not `done`\/`blocked`/i);
    // The "re-run allowed" rule must be explicitly scoped away when a run is live.
    expect(text).toMatch(/skip steps?[^\n]*\b1,\s*6 and 7\b|canonical[\s\S]{0,80}stay untouched/i);
  });

  it('queued plans are dormant and never auto-implemented', () => {
    const text = read(CREATE);
    expect(text).toMatch(/dormant/i);
    expect(text).toMatch(/nothing is auto-implemented|nothing is (?:ever )?(?:auto-)?implemented/i);
  });
});

describe('handoff-fullstack — discovers queued plans without overwriting the live run', () => {
  it('Phase 0 sweep includes the queued blueprints', () => {
    const text = read(FULLSTACK);
    expect(text).toContain('docs/AI_HANDOFF/queued/');
    expect(text).toMatch(/blueprint/i);
  });

  it('forbids dropping a queued blueprint silently and forbids overwriting a live run', () => {
    const text = read(FULLSTACK);
    expect(text).toMatch(/Never overwrite a live run/i);
    expect(text).toMatch(/queued\s*\n?>?\s*blueprint dropped without|blueprint dropped without/i);
  });
});

// Deliberate-future queue contract + advisor intake (SPEC §5 FR-003/FR-009, §7.3).
// The queue metadata is blueprint-header prose, never a new INDEX status, and never
// reaches the ExitPredicate.
const QUEUED_README = 'docs/AI_HANDOFF/queued/README.md';
const RULES = 'docs/AI_HANDOFF/RULES.md';

describe('deliberate-future queue contract', () => {
  it('queued README documents the four Queue* header lines', () => {
    const text = read(QUEUED_README);
    for (const token of [
      'QueueIntent: deliberate-future',
      'QueueOrder:',
      'QueueDrain: separate-backlog',
      'QueueSource:',
    ]) {
      expect(text, `queued README must document ${token}`).toContain(token);
    }
  });

  it('create command has the advisor intake step summarizing the advisor-plan flow', () => {
    const text = read(CREATE);
    expect(text).toMatch(/advisor intake/i);
    expect(text).toContain('advisor-plan');
    // LEDGER: every requirement dispositioned; coverage is not implementation.
    expect(text).toContain('LEDGER');
    expect(text).toMatch(/disposition coverage is not implementation coverage/i);
    // Feasibility evidence from CURRENT source + git history.
    expect(text).toMatch(/current source/i);
    expect(text).toMatch(/git diff/);
    expect(text).toMatch(/git log/);
    // 2-3 candidate plans scored, best chosen; detailed TDD cases per task.
    expect(text).toMatch(/2-3 candidate plans/i);
    expect(text).toMatch(/TDD test cases/i);
    // Queue threshold.
    expect(text).toMatch(/at most 10|≤\s*10/);
    expect(text).toContain('QueueIntent: deliberate-future');
    // Model split: lite gathers, smart decides, code implements in a separate phase.
    expect(text).toMatch(/Phase A[^\n]*lite/i);
    expect(text).toMatch(/Phase B[^\n]*smart/i);
    expect(text).toMatch(/code tier[^\n]*separate phase|separate phase[^\n]*code tier/i);
    // The skill adds no slash command.
    expect(text).toMatch(/no new (?:slash )?command/i);
  });

  it('fullstack queued sweep states both the deliberate-future and legacy branches', () => {
    const text = read(FULLSTACK);
    const lines = text.split('\n');
    const start = lines.findIndex((l) => l.includes('dormant blueprints'));
    expect(start, 'sweep entry "dormant blueprints" must exist').toBeGreaterThanOrEqual(0);
    let end = start + 1;
    while (end < lines.length && lines[end].trim() !== '' && !/^#/.test(lines[end])) end++;
    const section = lines.slice(start, end).join('\n');
    // New branch.
    expect(section).toContain('QueueIntent: deliberate-future');
    expect(section).toContain('Backlog:');
    expect(section).toMatch(/not folded/i);
    // Legacy branch is kept: blueprints WITHOUT the metadata are still folded in.
    expect(section).toMatch(/without (?:the )?(?:`?QueueIntent`? )?metadata[^\n]*(?:folded|sweep)/i);
    expect(section).toMatch(/sweep those blueprints in/i);
  });

  it('create write-scope clause forbids source/config/hooks and calls Codex advisory', () => {
    const text = read(CREATE);
    expect(text).toMatch(/write scope/i);
    expect(text).toMatch(/documentation/i);
    expect(text).toMatch(/\btests\b/i);
    expect(text).toMatch(/never[^\n]*source/i);
    expect(text).toMatch(/never[^\n]*(?:config|hooks)/i);
    expect(text).toMatch(/Codex[^\n]*advisory|advisory[^\n]*Codex/i);
    // Honesty: no claim that Codex switches models per phase.
    expect(text).toMatch(/Codex[^\n]*(?:no|not)[^\n]*(?:per-phase )?model/i);
  });

  it('INDEX status vocabulary is untouched by the queue metadata', () => {
    expect(read(RULES)).not.toContain('deliberate-future');
  });

  it('queue metadata never reaches the exit predicate', () => {
    const text = read(FULLSTACK);
    expect(text).toMatch(/Backlog[^\n]*(?:do(?:es)? not count|never count)[^\n]*(?:index:all-done|ExitPredicate)/i);
    expect(text).toContain('`ExitPredicate` grammar: `all(<term>[,<term>...])` or a single term; terms are');
    expect(text).toContain('`index:all-done`, `git:clean`, `file-exists:<relpath>`');
  });
});
