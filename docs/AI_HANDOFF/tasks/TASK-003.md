# TASK-003 — Delivery skill: solution-selection ladder + index-first scan fix (roadmap PT-03, part 1)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (PT-03a), §3

## Goal

Patch the delivery skill — loaded in coding sessions — with the canonical solution-selection ladder (smallest option that fully meets requirements; reuse → stdlib/native/installed dep → custom) and the explicit carve-outs, and fix the observed instruction conflict where "Tier 2 — Structure Scan" mandates Glob/Grep even when the project index exists. Before editing, read `.claude/skills/skill-quality/SKILL.md` (repo rule for template skill changes).

## Target Files

- `templates/.claude/skills/delivery/SKILL.md` — add ladder section; demote Glob/Grep to index fallback
- `.claude/skills/delivery/SKILL.md` — active mirror; apply the same wording (template carries `{{…}}` placeholders, so mirror by hand, not `cp`)
- `tests/consistency/solutionDisciplineDelivery.test.js` — (new) the consistency test below

## Progress

<!-- Append milestone entries per the fixed format; see template comment. -->
- 2026-09-14T00:41:51+0700 · milestone: ladder + index-first fix GREEN · last-green: yarn vitest run tests/consistency/solutionDisciplineDelivery.test.js tests/consistency/configDocsSync.test.js → 70 passed · files: templates/.claude/skills/delivery/SKILL.md, .claude/skills/delivery/SKILL.md, tests/consistency/solutionDisciplineDelivery.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | ladder present in template copy | all anchors matched: `smallest solution that fully meets`, `same semantics`, `standard library, native platform API, or an already-installed dependency`, `custom code or a new dependency`, `Never drop validation, security, accessibility`, `root cause`, `No speculative abstraction` | current SKILL.md lacks them (RED) |
| 2 | happy | ladder present in active mirror | same anchors in `.claude/skills/delivery/SKILL.md` | mirror stale (RED) |
| 3 | edge (instruction conflict) | unconditional scan mandate removed, index-first fallback added | `Glob file tree → know what exists where` and `Grep function/class/export signatures` ABSENT; wording present matching `index/resolver` … `Glob/Grep` … `only when` (stale/missing/no-match fallback) | current Tier 2 text |
| 4 | edge (no weakening) | existing protections retained | docs-first principle, `Source is always truth`, `No drive-by refactors` still present verbatim | current SKILL.md |
| 5 | regression | Execution Rules intact | `Smallest correct change set` rule line still present | current SKILL.md |

## Test Files

- `tests/consistency/solutionDisciplineDelivery.test.js` — contains tests 1–5, reading both copies.

## Verification Commands

```bash
yarn vitest run tests/consistency/solutionDisciplineDelivery.test.js tests/consistency/configDocsSync.test.js
```

No lint/typecheck script exists in this repo (see PLAN §5) — N/A.

## Acceptance Criteria

- [ ] RED captured (anchors absent on current wording), GREEN after patch.
- [ ] Ladder text is the canonical PLAN §3 wording — do not paraphrase the anchors.
- [ ] Tier 2 becomes: prefer index/resolver first; raw Glob/Grep only when index is stale, missing, or returns no match; never skip reading actual source before editing.
- [ ] No new mode/command/config/hook/dependency; docs-noise sections untouched; `{{project.name}}`/`{{project.stack}}` placeholders preserved.
- [ ] `configDocsSync` suite still green (active mirror kept in sync).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: canonical ladder wording from `docs/AI_HANDOFF/PLAN.md` §3 (text pinned there).
- Produces: ladder + index-first wording in both delivery copies; anchor phrases consumed by TASK-004's test (same policy family). No code symbols.

---

## Discussion

### 2026-09-13 · planner · bao-opus
omp has no delivery-skill mirror (omp reads `.claude/skills/` directly) — only the two copies above. Keep the ladder as ONE section in Execution Rules area, not sprayed through every heading: the skill is loaded whole, repetition is token cost (the thing this cycle measures). Do not touch WORKLOG budgets or other docs drift (roadmap PT-03 scope line).

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: |
  Worktree is a fresh git checkout; gitignored `.claude/` and `.ukit/` were absent, so the
  active mirror and runtime config were bootstrapped from the main checkout before running
  the baseline (configDocsSync green: 62 passed). New test then failed for the expected
  reason:
  FAIL tests/consistency/solutionDisciplineDelivery.test.js > templates/.claude/skills/delivery/SKILL.md > carries the canonical solution-selection ladder and carve-outs
  AssertionError: missing anchor: smallest solution that fully meets: expected '---\nname: delivery\ndescription: Pro…' to contain 'smallest solution that fully meets'
  FAIL … > drops the unconditional scan mandate for an index-first fallback
  AssertionError: unconditional mandate still present: Glob file tree → know what exists where: expected … not to contain 'Glob file tree → know what exists whe…'
  Test Files 1 failed (1) / Tests 4 failed | 4 passed (8) / exit code 1
Verification Output: |
  $ yarn vitest run tests/consistency/solutionDisciplineDelivery.test.js tests/consistency/configDocsSync.test.js
  ✓ tests/consistency/solutionDisciplineDelivery.test.js (8 tests) 2ms
  ✓ tests/consistency/configDocsSync.test.js (62 tests) 15ms
  Test Files 2 passed (2)
  Tests 70 passed (70)
  exit code 0
Status: PASS
Note: Bootstrapped gitignored dev mirrors (.claude/skills, .ukit/storage, root CLAUDE.md/AGENTS.md) into the fresh worktree from the main checkout; these are gitignored so copy-back (`git diff` vs base) is unaffected. Tier 2 wording change applied to both template ({{…}} preserved) and active mirror by hand; the same-line Workflow step 2 "Scan" wording was updated for coherence. Other pinned anchors (Docs are the center, Source is always truth, No drive-by refactors, Smallest correct change set) retained.

## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: tests/consistency/solutionDisciplineDelivery.test.js:52 — the `(?:stale|missing|no match)` regex is non-discriminating on its own ("missing" pre-exists in SKILL.md's Docs Noise section, line 92); the ordered regex on line 51 carries the real fallback guarantee, so this is a belt-and-suspenders nit, not a coverage gap.
NEXT_STATUS_FOR_INDEX: approved_minor
