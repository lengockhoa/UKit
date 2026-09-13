# TASK-004 — Feature-implementer: ladder in Plan/Implement steps, three mirror copies (roadmap PT-03, part 2)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (PT-03b), §3

## Goal

Add the canonical solution-selection ladder to the feature-implementer agent's Plan Approach and Implement steps, in all three loaded copies (Claude template, active byte-identical twin, omp mirror), without weakening the daily-mode test rule or any handoff Quality Gate contract. Before editing, read `.claude/skills/skill-quality/SKILL.md`.

## Target Files

- `templates/.claude/agents/feature-implementer.md` — canonical edit: ladder bullet in `### 2. Plan Approach`, one guard line in `### 4. Implement`
- `.claude/agents/feature-implementer.md` — active twin; must stay BYTE-IDENTICAL to the template (`configDocsSync.test.js` enforces this for non-`{{` files) → sync via `cp`
- `templates/.omp/agents/feature-implementer.md` — omp mirror: same ladder wording in body; frontmatter (name/model `@code`/tools) untouched
- `tests/consistency/solutionDisciplineImplementer.test.js` — (new) the consistency test below

## Progress

<!-- Append milestone entries per the fixed format; see template comment. -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | ladder anchors in Claude template | body matches `smallest solution that fully meets`, `same semantics`, `Never drop validation, security, accessibility`, `No speculative abstraction` under Plan/Implement sections | current file lacks them (RED) |
| 2 | happy (mirror integrity) | byte-twin equality | `templates/.claude/agents/feature-implementer.md` byte-equals `.claude/agents/feature-implementer.md` (buffer.equals) | drift fails |
| 3 | edge (omp parity) | omp copy keeps harness contracts AND gains ladder | omp body contains the 4 anchors AND `Daily/ad-hoc` AND `docs/AI_HANDOFF/`; frontmatter `model === '@code'`, tools array unchanged | ompAgentParity expectations |
| 4 | edge (no test-policy weakening) | daily-mode rule survives verbatim | `Tests only when touched code already has coverage` still present in both Claude and omp copies | current wording |
| 5 | edge (worker-standalone) | omp body self-contained, not pointer-only | ladder anchors found in omp BODY (not just a cross-reference), since workers get the body alone | omp copy |

## Test Files

- `tests/consistency/solutionDisciplineImplementer.test.js` — contains tests 1–5.

## Verification Commands

```bash
yarn vitest run tests/consistency/solutionDisciplineImplementer.test.js tests/consistency/configDocsSync.test.js tests/consistency/ompAgentParity.test.js
```

No lint/typecheck script exists in this repo (see PLAN §5) — N/A.

## Acceptance Criteria

- [ ] RED captured, GREEN after patch.
- [ ] Ladder is the canonical PLAN §3 wording; `### 4. Implement` gains only one guard line ("do not weaken guards/tests to shorten the diff" sense) — no rewrite of the workflow.
- [ ] Byte-twin synced via `cp` and verified equal; omp frontmatter untouched; handoff-mode Test Plan/reviewer rules untouched.
- [ ] No new mode/command/config/hook/dependency.
- [ ] Both consistency suites (configDocsSync, ompAgentParity) green.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: canonical ladder wording from `docs/AI_HANDOFF/PLAN.md` §3; anchor family shared with TASK-003.
- Produces: ladder wording in all three feature-implementer copies; the pressure behavior these copies must exhibit is demonstrated offline by TASK-006/007 fixtures (F09 bad = dropped-failure solution loses; F11 bad = fewer-LOC-but-wrong solution loses). No code symbols.

---

## Discussion

### 2026-09-13 · planner · bao-opus
Task-budget validator: `VERDICT: needs_breakdown` on target-file-count (4 bullets > 3). Dismissal: three of the four files are one canonical file plus two mirrors mandated by existing suites (`configDocsSync.test.js` byte-parity twin; `ompAgentParity.test.js` omp mirror). Mirrors are not independently designed files — splitting them into another task would chain waves for a `cp` plus a hand-adapted copy with zero independent review value.

## Progress

- 2026-09-14T00:40:32+0700 · milestone: RED→GREEN→verify · last-green: `yarn vitest run tests/consistency/solutionDisciplineImplementer.test.js tests/consistency/configDocsSync.test.js tests/consistency/ompAgentParity.test.js` = 69/69 pass · files: docs/AI_HANDOFF/tasks/TASK-004.md, tests/consistency/solutionDisciplineImplementer.test.js, templates/.claude/agents/feature-implementer.md, templates/.omp/agents/feature-implementer.md, .claude/agents/feature-implementer.md · drift: none

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: |
  FAIL tests/consistency/solutionDisciplineImplementer.test.js > test 1 > Plan Approach + Implement contains "smallest solution that fully meets"
  AssertionError: expected false to be true // Object.is equality
  FAIL test 2 — active twin ENOENT (absent .claude/agent in worktree)
  FAIL test 3 — omp body missing all four ladder anchors ("missing anchor: smallest solution that fully meets")
  FAIL test 5 — omp body missing all four anchors
  Test Files  1 failed (1) / Tests  12 failed | 5 passed (17)
Verification Output: |
  ✓ tests/consistency/configDocsSync.test.js (21 tests)
  ✓ tests/consistency/solutionDisciplineImplementer.test.js (17 tests)
  ✓ tests/consistency/ompAgentParity.test.js (31 tests)
  Test Files  3 passed (3) / Tests  69 passed (69)
Status: PASS
Note: File `templates/.omp/agents/feature-implementer.md` sits in the same folder as TASK-003's worktree (unrelated). `.claude/agents/feature-implementer.md` is gitignored in this repo, so it is synced via `cp` for byte-parity but will not appear in `git diff --name-only` copy-back; the template is the tracked source of truth. Frontmatter (name/model `@code`/tools) untouched.

## Reviewer Verdict

VERDICT: approved
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: tests/consistency/solutionDisciplineImplementer.test.js:41 — expect() inside section() runs at describe-collection time, so a missing heading fails as a collection error rather than a named test; tests 3 and 5 overlap on omp body anchors (test 5 is mandated verbatim by the task Test Cases table) — informational only.
NEXT_STATUS_FOR_INDEX: approved
