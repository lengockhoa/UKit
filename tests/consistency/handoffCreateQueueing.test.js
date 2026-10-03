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
