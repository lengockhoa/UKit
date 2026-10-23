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

// Instruction-contract pins for the create/fullstack planning repairs (owner HH-03/HH-05).
// These assert the command/skill/agent text the model follows; they are NOT proof that a
// model behaves correctly. Behaviour is checked separately by model pressure runs.
const ADVISOR_SKILL = 'template_project/.claude/skills/advisor-plan/SKILL.md';
const REVIEWER = 'template_project/.claude/agents/code-reviewer.md';
const REVIEWER_OMP = 'template_project/.omp/agents/code-reviewer.md';

describe('planning repair — independent create never overwrites a ready plan', () => {
  it('create overwrites a ready plan only for an explicit amendment, not an independent request', () => {
    const text = read(CREATE);
    expect(text).toMatch(/explicit amendment/i);
    expect(text).toMatch(/independent new (?:plan|request)/i);
    // The old unconditional "all tasks ready → overwrite freely" rule must no longer exist.
    expect(text).not.toMatch(/re-run allowed\*\*: overwrite PLAN\.md and TASK-xxx\.md freely/);
  });

  it('fullstack P2 carries the same explicit-amendment rule (duplicated create section)', () => {
    const text = read(FULLSTACK);
    expect(text).toMatch(/explicit amendment/i);
    expect(text).toMatch(/independent new (?:plan|request)/i);
    expect(text).not.toMatch(/re-run allowed: overwrite `PLAN\.md` and `TASK-xxx\.md` freely/);
  });

  it('an amendment preserves prior review history in an Amendment History section', () => {
    expect(read(CREATE)).toMatch(/Amendment History/);
    expect(read(FULLSTACK)).toMatch(/Amendment History/);
  });
});

describe('planning repair — deliberate-future is only for deferred rows, never mandatory overflow', () => {
  it('create limits QueueIntent: deliberate-future to deferred ledger rows', () => {
    const text = read(CREATE);
    // Only deferred rows carry the deliberate-future header (prose may wrap across lines).
    // Only deferred rows carry the deliberate-future header (prose wraps across lines).
    expect(text).toMatch(/Only rows the LEDGER dispositions `deferred`[\s\S]{0,120}?carrying\s+`QueueIntent: deliberate-future`/);
    // Overflow of feasible/adapted (mandatory) work is queued WITHOUT deliberate-future.
    expect(text).toMatch(/`feasible`\/`adapted` \(mandatory\) rows is queued \*\*without\*\* `QueueIntent: deliberate-future`/);
  });

  it('fullstack overflow handling matches create (no silent exclusion of mandatory work)', () => {
    const text = read(FULLSTACK);
    expect(text).toMatch(/Mandatory overflow \(`feasible`\/`adapted`[\s\S]{0,120}?is queued WITHOUT `QueueIntent`/);
  });
});

describe('planning repair — review cap cannot become approval', () => {
  it('create round-cap path records the plan as unresolved, never Approved', () => {
    const text = read(CREATE);
    expect(text).toContain('PLAN_REVIEW: Unresolved');
    expect(text).toMatch(/never[^\n]*Approved/i);
  });

  it('fullstack P2.5 round-cap path records the plan as unresolved, never Approved', () => {
    const text = read(FULLSTACK);
    expect(text).toContain('PLAN_REVIEW: Unresolved');
    expect(text).toMatch(/never[^\n]*Approved/i);
  });
});

describe('planning repair — reviewer inspects source, ledger and tasks, not only SPEC+PLAN', () => {
  for (const [label, rel] of [
    ['claude', REVIEWER],
    ['omp', REVIEWER_OMP],
  ]) {
    it(`${label} code-reviewer plan review reads LEDGER, tasks and source`, () => {
      const text = read(rel);
      expect(text).not.toMatch(/reads `SPEC\.md` \+ `PLAN\.md` only|no diff, no task files/);
      expect(text).toMatch(/LEDGER\.md/);
      expect(text).toMatch(/tasks\/TASK-/);
      expect(text).toMatch(/current source/i);
    });
  }
});

describe('planning repair — non-task notes keep rationale and rejected alternatives', () => {
  it('advisor-plan records examples, proposals, assumptions, questions and rejected/superseded choices', () => {
    const text = read(ADVISOR_SKILL);
    expect(text).toMatch(/Source-only notes/);
    expect(text).toContain('NOTES.md');
    const reference = read('template_project/.claude/skills/advisor-plan/REFERENCE.md');
    for (const kind of ['`confirmed`', '`example`', '`proposal`', '`assumption`', '`question`', '`rejected` / `superseded`']) {
      expect(reference, `REFERENCE.md source-only kind ${kind}`).toContain(kind);
    }
  });
});

// Round-2 repairs (owner review). Instruction-contract pins only: they show the command,
// skill and agent text says the right thing, not that a model follows it.
const QUEUE_README = 'docs/AI_HANDOFF/queued/README.md';
const PLANNER = 'template_project/.claude/agents/handoff-planner.md';
const PLANNER_OMP = 'template_project/.omp/agents/handoff-planner.md';
const REVIEWER_CLAUDE = 'template_project/.claude/agents/code-reviewer.md';
const REFERENCE_MD = 'template_project/.claude/skills/advisor-plan/REFERENCE.md';
const SKILL_MD = 'template_project/.claude/skills/advisor-plan/SKILL.md';

describe('round 2 — queue kinds are discriminated (mandatory consumable vs deliberate-future)', () => {
  it('create separates mandatory overflow (consumable, no QueueIntent) from deferred deliberate-future', () => {
    const text = read(CREATE);
    expect(text).toMatch(/deliberate-future kind\n?\s*\(LEDGER `deferred` rows only\)/);
    expect(text).toMatch(/Mandatory overflow carries none of the `Queue\*` header lines/);
    // The old blanket rule ("all such blueprints ... never folds") must be gone.
    expect(text).not.toMatch(/reports such a blueprint as `Backlog: <slug>`, never folds it/);
  });

  it('the four Queue* header lines are scoped to deliberate-future only (create + reference + queued README)', () => {
    expect(read(REFERENCE_MD)).toMatch(/Mandatory overflow[\s\S]{0,200}?without `QueueIntent`/i);
    expect(read(QUEUE_README)).toMatch(/Mandatory overflow/);
    expect(read(QUEUE_README)).toMatch(/consumable/i);
  });

  it('advisor-plan queue step names both kinds and no longer sends all overflow through the deferred header', () => {
    const text = read(SKILL_MD);
    expect(text).toMatch(/Mandatory overflow[\s\S]{0,200}?without `QueueIntent`/i);
    expect(text).not.toMatch(/the rest become queued blueprints[^\n]*with the queue header/);
  });

  it('fullstack sends Backlog reporting only to deliberate-future blueprints', () => {
    const text = read(FULLSTACK);
    expect(text).toMatch(/deliberate-future[\s\S]{0,200}?Backlog: <slug>|Backlog: <slug>[\s\S]{0,200}?deliberate-future/);
  });
});

describe('round 2 — round cap escalates, never approves by cap, never strands', () => {
  for (const [label, rel] of [
    ['create', CREATE],
    ['fullstack', FULLSTACK],
  ]) {
    it(`${label}: an unresolved round escalates once to a fresh independent smart-tier review`, () => {
      const text = read(rel);
      expect(text).toMatch(/escalat/i);
      expect(text).toMatch(/fresh independent (?:smart-tier )?review/i);
      expect(text).toMatch(/Escalation 1/);
      expect(text).toMatch(/escalation is already recorded|escalation is spent/);
    });

    it(`${label}: exhausted escalation marks flagged tasks needs_breakdown, never ready and never Approved`, () => {
      const text = read(rel);
      expect(text).toMatch(/needs_breakdown[\s\S]{0,160}?never `ready`/);
      expect(text).toMatch(/never[^\n]*Approved/i);
      // No "wait for the human to verify" stop for local findings.
      expect(text).not.toMatch(/so a human or a fresh independent review verifies it/);
    });
  }

  it('the planner agent carries the same escalation and needs_breakdown rule in both copies', () => {
    for (const rel of [PLANNER, PLANNER_OMP]) {
      const text = read(rel);
      expect(text, rel).toMatch(/escalat/i);
      expect(text, rel).toMatch(/needs_breakdown/);
    }
  });
});

describe('round 2 — durable source snapshot and reviewer compares the whole chain', () => {
  it('advisor-plan persists SOURCE.md with the original path, sha256 and a verbatim copy before chunking', () => {
    const text = read(SKILL_MD);
    expect(text).toMatch(/SOURCE\.md/);
    expect(text).toMatch(/sha256/);
    expect(text).toMatch(/verbatim/i);
    expect(text).toMatch(/[Ss]ource snapshot[\s\S]{0,200}?before chunking/);
  });

  it('NOTES.md confirmed entries carry a verbatim owner quote', () => {
    expect(read(REFERENCE_MD)).toMatch(/`confirmed`[^\n]*verbatim/i);
  });

  for (const [label, rel] of [
    ['claude', REVIEWER_CLAUDE],
    ['omp', 'template_project/.omp/agents/code-reviewer.md'],
  ]) {
    it(`${label} code-reviewer reads SOURCE.md and NOTES.md and checks source to NOTES to LEDGER to tasks`, () => {
      const text = read(rel);
      expect(text).toMatch(/SOURCE\.md/);
      expect(text).toMatch(/NOTES\.md/);
      expect(text).toMatch(/sha256/);
      expect(text).toMatch(/NOTES[^\n]*LEDGER[^\n]*tasks/);
    });
  }

  it('create and fullstack plan review name SOURCE.md and NOTES.md', () => {
    for (const rel of [CREATE, FULLSTACK]) {
      const text = read(rel);
      expect(text, rel).toMatch(/SOURCE\.md/);
      expect(text, rel).toMatch(/NOTES\.md/);
    }
  });
});

describe('round 3 — chain starts at SOURCE, snapshot hashes original bytes, queued draft is not runnable', () => {
  it('reviewer chain starts at SOURCE.md and treats NOTES.md as optional, in both copies', () => {
    for (const rel of [REVIEWER_CLAUDE, 'template_project/.omp/agents/code-reviewer.md']) {
      const text = read(rel);
      expect(text, rel).toMatch(/Start from the original/);
      expect(text, rel).toMatch(/SOURCE[^\n]*classification[^\n]*tasks/);
    }
    for (const rel of [CREATE, FULLSTACK]) {
      const text = read(rel);
      expect(text, rel).toMatch(/starting from the original: `SOURCE\.md`/);
      expect(text, rel).toMatch(/SOURCE → classification \(LEDGER\) → tasks/);
    }
  });

  it('snapshot hashes the original bytes and accepts a chat message origin', () => {
    const ref = read(REFERENCE_MD);
    expect(ref).toMatch(/sha256` of the original file's bytes/);
    expect(ref).toMatch(/message id|transcript/);
  });

  it('amendment writes the revised PLAN only after the history entry and uses an unused rev dir', () => {
    for (const rel of [CREATE, FULLSTACK, PLANNER, PLANNER_OMP]) {
      const text = read(rel);
      expect(text, rel).toMatch(/never reuse one|never reuse or overwrite/);
      expect(text, rel).toMatch(/only after that entry is in the composed text|after that entry is in the composed text/);
    }
  });

  it('queued root keeps a draft INDEX with queued_blueprint rows, never ready', () => {
    expect(read(CREATE)).toMatch(/status=queued_blueprint/);
    expect(read(CREATE)).toMatch(/never `ready`/);
  });
});

describe('round 4 — shipped queued README template, cap repair markers, classification, in-flight queueing', () => {
  const TEMPLATE_QUEUE_README = 'template_project/docs/AI_HANDOFF/queued/README.md';

  it('ships a generic queued README template with the four Queue* tokens and mandatory-overflow kind', () => {
    const text = read(TEMPLATE_QUEUE_README);
    for (const token of ['QueueIntent: deliberate-future', 'QueueOrder:', 'QueueDrain: separate-backlog', 'QueueSource:']) {
      expect(text, token).toContain(token);
    }
    expect(text).toMatch(/Mandatory overflow/);
    expect(text).toMatch(/status=queued_blueprint|queued_blueprint/);
  });

  it('count excludes repair markers; escalation recorded once; non-progress goes to Unresolved', () => {
    for (const rel of [CREATE, FULLSTACK]) {
      const text = read(rel);
      expect(text, rel).toMatch(/repair-only|Repair <N>|`### Repair/);
      expect(text, rel).toMatch(/Escalation 1/);
      expect(text, rel).toMatch(/non-progress/i);
    }
    for (const rel of [PLANNER, PLANNER_OMP]) {
      expect(read(rel), rel).toMatch(/Repair markers[^\n]*never counted|never counted/);
    }
  });

  it('an independent new request is queued even while a cycle is in flight, never refused', () => {
    const text = read(CREATE);
    expect(text).toMatch(/still planned and written under the queued root/);
    expect(text).not.toMatch(/Planning is the one phase where stopping is correct/);
  });

  it('SKILL classifies only feasible/adapted as executable tasks; rejected/proposal never promoted', () => {
    const text = read(SKILL_MD);
    expect(text).toMatch(/Only `feasible`\/`adapted` rows map to executable tasks/);
    expect(text).toMatch(/executable acceptance criterion/);
    expect(text).toMatch(/proposal, example, or rejected are not promoted to tasks/);
    expect(text).toMatch(/each maps to an executable acceptance criterion/);
    expect(text).toMatch(/Semantic record \(mandatory; Source-only notes live in NOTES\.md\)/);
  });
});

describe('round 2 — an amendment preserves prior content before overwrite', () => {
  it('create and fullstack copy prior versions to amendments/rev-NN before overwrite', () => {
    for (const rel of [CREATE, FULLSTACK]) {
      expect(read(rel), rel).toMatch(/amendments\/rev-<NN>\//);
    }
  });

  it('amendment history records per-item changes and the evidence it invalidates', () => {
    for (const rel of [CREATE, FULLSTACK, PLANNER, PLANNER_OMP, SKILL_MD]) {
      const text = read(rel);
      expect(text, rel).toMatch(/Amendment History/);
      expect(text, rel).toMatch(/invalidated/);
    }
  });

  it('a task carrying an executor report is superseded, never overwritten by an amendment', () => {
    expect(read(PLANNER)).toMatch(/executor report[\s\S]{0,200}?-R<n>|-R<n>[\s\S]{0,200}?executor report/);
  });
});

describe('round 5 — signature, prohibition, executable coverage, overflow naming', () => {
  it('reviewer emits <location> :: <claim> so the planner can derive the finding signature', () => {
    for (const rel of [REVIEWER_CLAUDE, REVIEWER_OMP]) {
      expect(read(rel), rel).toMatch(/<location> :: <claim>/);
      expect(read(rel), rel).toMatch(/lowercased, whitespace collapsed, claim truncated to 120 characters/);
    }
  });

  it('create and fullstack persist ### Signatures Round <N> and compare signature sets for non-progress', () => {
    for (const rel of [CREATE, FULLSTACK]) {
      expect(read(rel), rel).toMatch(/### Signatures Round <N>/);
      expect(read(rel), rel).toMatch(/open-signature set equals the previous round's `### Signatures` set/);
      expect(read(rel), rel).not.toMatch(/finding IDs/);
    }
  });

  it('prohibitions are confirmed exclusions with a referenced negative test when enforceable', () => {
    expect(read(REFERENCE_MD)).toMatch(/Prohibitions are confirmed exclusions/);
    expect(read(REFERENCE_MD)).toMatch(/referenced negative test/);
  });

  it('ledger footer carries Executable coverage M/K separate from disposition coverage', () => {
    expect(read(REFERENCE_MD)).toMatch(/Executable coverage: M\/K/);
    expect(read(REFERENCE_MD)).toMatch(/disposition coverage is not implementation coverage/);
  });

  it('mandatory overflow is named queued/<plan-slug>-overflow-<NN>/ with collision suffix', () => {
    expect(read(REFERENCE_MD)).toMatch(/queued\/<plan-slug>-overflow-<NN>\//);
    expect(read(REFERENCE_MD)).toMatch(/append `-2`, `-3`/);
  });
});

describe('round 7 — paused clear preservation and explicit recovery exception', () => {
  it('create does not claim handoff-clear sets Phase done or removes RUN.md; it pauses and queues', () => {
    const text = read(CREATE);
    expect(text).not.toMatch(/sets `Phase: done` \/ removes `RUN\.md`/);
    expect(text).toMatch(/Paused: yes/);
    expect(text).toMatch(/never sets `Phase: done` and never erases/);
    expect(text).toMatch(/new request is written under\s+the queued root/);
  });

  it('create and fullstack prohibit further review only outside the explicit Recovery exception', () => {
    for (const rel of [CREATE, FULLSTACK]) {
      const text = read(rel);
      expect(text, rel).toMatch(/Recovery exception \(explicit, at most once per plan\)/);
      expect(text, rel).toMatch(/### Recovery 1 — consumed/);
      expect(text, rel).toMatch(/never removed or re-created/);
      expect(text, rel).toMatch(/except the \*\*Recovery exception\*\*/);
    }
  });

  it('planner adapters carry the same Recovery exception and consumed marker', () => {
    for (const rel of [PLANNER, PLANNER_OMP]) {
      const text = read(rel);
      expect(text, rel).toMatch(/### Recovery 1 — consumed/);
      expect(text, rel).toMatch(/at most once per plan/);
      expect(text, rel).toMatch(/Recovery exception[\s\S]{0,400}?escalation is spent/);
    }
  });
});

describe('round 6b — planner signature persistence and overflow naming', () => {
  it('planner copies persist ### Signatures Round <N> from reviewer <location> :: <claim> lines', () => {
    for (const rel of [PLANNER, PLANNER_OMP]) {
      expect(read(rel), rel).toMatch(/### Signatures Round <N>/);
      expect(read(rel), rel).toMatch(/<location> :: <claim>/);
    }
  });

  it('planner copies name the default mandatory overflow blueprint dir queued/<plan-slug>-overflow-<NN>/', () => {
    for (const rel of [PLANNER, PLANNER_OMP]) {
      expect(read(rel), rel).toMatch(/queued\/<plan-slug>-overflow-<NN>\//);
    }
  });
});

describe('round 6 — contradiction repairs and bounded recovery', () => {
  it('create and fullstack no longer claim every LEDGER row maps to a task', () => {
    for (const rel of [CREATE, FULLSTACK]) {
      expect(read(rel), rel).not.toMatch(/Each LEDGER row maps to a task/);
      expect(read(rel), rel).not.toMatch(/every LEDGER row and (every )?requirement is covered/);
      expect(read(rel), rel).toMatch(/every `feasible`\/`adapted` row and every requirement not explicitly deferred, blocked, or classified as rejected\/proposal\/example/);
    }
  });

  it('reviewer exempts deferred, blocker, and rejected rows from the Completeness finding', () => {
    for (const rel of [REVIEWER_CLAUDE, REVIEWER_OMP]) {
      expect(read(rel), rel).toMatch(/exempt when their queue entry, owner decision, or classification is recorded/);
    }
  });

  it('REFERENCE treats the semantic record as mandatory, not proposal-level optional', () => {
    expect(read(REFERENCE_MD)).not.toMatch(/proposal-level aid, not an obligation/);
    expect(read(REFERENCE_MD)).toMatch(/semantic record is mandatory/);
  });

  it('cap recovery is one bounded root-cause round with owner routing and no identical retry', () => {
    for (const rel of [CREATE, FULLSTACK, PLANNER, PLANNER_OMP]) {
      expect(read(rel), rel).toMatch(/Recovery exception \(explicit, at most once per plan\)|Recovery exception \*\*/);
      expect(read(rel), rel).toMatch(/root-cause/);
      expect(read(rel), rel).toMatch(/owner decision/);
      expect(read(rel), rel).toMatch(/precise diagnostic/);
      expect(read(rel), rel).toMatch(/signature set is unchanged/);
    }
  });
});
