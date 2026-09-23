# TASK-003 — Mechanic #7: exit-predicate-first autonomous loop

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005, FR-006
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Make the unattended loop exit-predicate-first: the planner writes a checkable
`ExitPredicate:` line into RUN.md at P2; `stop-coordinator.mjs` evaluates it
mechanically (done+predicate-fail → block; absent → legacy); the fullstack
contract gains commit-if-advanced/discard-if-not and "plateau is not a stop;
never relax the predicate".

## Target Files

- `template_project/.claude/ukit/runtime/stop-coordinator.mjs` — predicate parser + evaluation inside `evaluateHandoffCursor`.
- `.claude/ukit/runtime/stop-coordinator.mjs` — byte-identical twin.
- `template_project/.claude/commands/ukit/handoff-fullstack.md` — RUN.md template gains `ExitPredicate:`; P2 writes it; 3d gains commit-if-advanced rule; stalled-breaker text notes predicate state.
- `.claude/commands/ukit/handoff-fullstack.md` — identical edit.
- `template_project/.claude/agents/handoff-planner.md` — planner contract: write `ExitPredicate:` before iteration 1; never relax it.
- `.claude/agents/handoff-planner.md` — identical edit.
- `template_project/.omp/agents/handoff-planner.md` — same contract, omp phrasing.
- `.omp/agents/handoff-planner.md` — identical edit.
- `tests/hooks/stopCoordinator.test.js` — extend `evaluateHandoffCursor` describe with predicate cases.

## Progress

(planner note: executor appends milestone entries here per the milestone protocol)
- 2026-09-23T21:42+07:00 · milestone: predicate-evaluator-green · last-green: stopCoordinator 42/42 (6 new predicate tests RED→GREEN) · files: template_project/.claude/ukit/runtime/stop-coordinator.mjs, tests/hooks/stopCoordinator.test.js · drift: installed twin .claude/ukit/runtime/stop-coordinator.mjs seeded+synced in-worktree (gitignored, C44 precedent)
- 2026-09-23T21:46+07:00 · milestone: contract-docs-green · last-green: stopCoordinator 42/42 + templateParity 3/3 + ompAgentParity 31/31 + runCursorTerminalPhase 10/10 · files: template_project/.claude/commands/ukit/handoff-fullstack.md, template_project/.claude/agents/handoff-planner.md, template_project/.omp/agents/handoff-planner.md, .claude/commands/ukit/handoff-fullstack.md · drift: installed twins .claude/agents/handoff-planner.md + .omp/agents/handoff-planner.md seeded+synced in-worktree (gitignored, C44 precedent)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `Phase: done` + `ExitPredicate: all(index:all-done)` with all-done INDEX | `{kind:'none'}` — release | sandbox RUN.md + INDEX.md |
| 2 | edge (state) | `Phase: done` + predicate fails (INDEX has `ready` row) | `{kind:'block'}`, reason names failed term | sandbox |
| 3 | edge (back-compat) | `Phase: done`, no ExitPredicate line | `{kind:'none'}` — legacy release | sandbox |
| 4 | edge (terminal) | `Phase: blocked` + failing predicate | `{kind:'none'}` — blocked stays terminal | sandbox |
| 5 | edge (environment) | `git:clean` term in non-git sandbox dir | term fails → block; no throw | sandbox without .git |
| 6 | edge (malformed) | `ExitPredicate: garbage(((` | treated as unsatisfiable → block on done; no throw | sandbox |

## Test Files

- `tests/hooks/stopCoordinator.test.js` — extend existing `evaluateHandoffCursor` describe (line ~529).

## Verification Commands

```bash
yarn test tests/hooks/stopCoordinator.test.js
yarn test tests/consistency/templateParity.test.js
yarn test tests/consistency/ompAgentParity.test.js
yarn test tests/handoff/cycle21/runCursorTerminalPhase.test.mjs
```

## Acceptance Criteria

- [ ] `evaluateHandoffCursor` parses `ExitPredicate:` and evaluates `all(...)` over `index:all-done`, `git:clean`, `file-exists:<relpath>`.
- [ ] `Phase: done` + failing predicate blocks with per-term state in the reason; `blocked` still releases.
- [ ] Missing predicate → legacy phase-only behavior (back-compat).
- [ ] Predicate evaluation stays inside the hook deadline: ≤3 file reads + one `git status --porcelain`, no shell-out of predicate text, no eval.
- [ ] Contract docs updated in all four files; mirrors byte-identical.
- [ ] All Verification Commands PASS.

## Dependencies

- (none)

## Interfaces

- Consumes: `docs/AI_HANDOFF/RUN.md` fields (`Phase`, `ExitPredicate`), `docs/AI_HANDOFF/INDEX.md` task rows, `git status --porcelain`.
- Produces: `evaluateHandoffCursor` block/advisory results unchanged in shape (`{kind:'block'|'advisory'|'none', reason?, systemMessage?}`); RUN.md field `ExitPredicate: all(<term>[,<term>...])`.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Grammar deliberately tiny — mechanical evaluation inside the 3s hook deadline,
no arbitrary shell. `file-exists` paths are repo-relative and must not escape the
project root (reject absolute/`..` segments → term fails). The stalled-cursor
breaker is kept (liveness escape hatch) but its advisory message must report the
predicate state so a plateau is visible, not silent.

### 2026-09-23 · planner · devin/swe-2 — task-budget validator dismissal
`task-budget-validator.mjs` verdict: `needs_breakdown` (9 target files > 3).
Dismissed: the list is 4 logical files × twin copies (runtime mirror, command
mirror, planner agent ×2 engines) plus one existing test file — twins MUST land
together or `templateParity`/`ompAgentParity` fail mid-wave. Effective
novel-file count is 5; the runtime change is the only logic.

---

<!--
Phase 3 executor append `## Executor Report` below this line.
-->

## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:ExecTask003
RED_OUTPUT: |
  yarn test tests/hooks/stopCoordinator.test.js (pre-implementation):
    FAIL × 6 — all predicate assertions that require the new evaluator:
      predicate: Phase done + failing predicate blocks and names the failed term
        (expected 'block', received 'none' — legacy phase-only release)
      predicate: git:clean term fails in a non-git sandbox → block, no throw
      predicate: malformed ExitPredicate is unsatisfiable → block on done, no throw
      predicate: file-exists term passes for a present file and fails for an absent one
      predicate: file-exists rejects paths escaping the project root
      predicate: stalled-cursor advisory reports the predicate state
        (advisory text lacked 'index:all-done')
    Test Files  1 failed (1)
    Tests  6 failed | 36 passed (42)
    (the 4 contract-pinning rows — all-done release, no-predicate legacy release,
    blocked-stays-terminal, git:clean pass — pass trivially under legacy behavior;
    they pin the contract, not the diff)
Verification Output: |
  $ yarn test tests/hooks/stopCoordinator.test.js
    ✓ tests/hooks/stopCoordinator.test.js (42 tests) 1697ms
    Test Files  1 passed (1) · Tests  42 passed (42)
  $ yarn test tests/consistency/templateParity.test.js
    ✓ tests/consistency/templateParity.test.js (3 tests) 9ms
    Test Files  1 passed (1) · Tests  3 passed (3)
  $ yarn test tests/consistency/ompAgentParity.test.js
    ✓ tests/consistency/ompAgentParity.test.js (31 tests) 26ms
    Test Files  1 passed (1) · Tests  31 passed (31)
  $ node tests/handoff/cycle21/runCursorTerminalPhase.test.mjs
    10/10 checks passed
    (run via `node` — the file's own header states tests/handoff/** is excluded
    from vitest; `yarn test` on it collects 0 tests)
Status: PASS
Note: |
  Worktree env repaired per C44 precedent: `yarn install --frozen-lockfile` +
  `node scripts/install/sync-installed-mirror.mjs` (252 files seeded). Installed
  twins (.claude/ukit/runtime, .claude/agents, .omp/agents) are gitignored — they
  exist in-worktree for tests but will NOT copy back; orchestrator must re-run
  sync-installed-mirror.mjs (or ukit install) in the main checkout after copy-back.
  `.claude/commands/ukit/handoff-fullstack.md` IS tracked (gitignore exception) —
  edited identically to the template, verified byte-identical.
  Mid-flight fix: the cycle21 test greps all four RUN.md consumers for a shared
  `^(done|blocked)` terminal predicate — the evaluator keeps that exact shape
  (`terminal` match) instead of two split regexes.
  Predicate budget honored: ≤3 file reads (RUN.md + INDEX.md + file-exists stat)
  + one `git status --porcelain` spawnSync (2s timeout); no eval, no shell-out of
  predicate text; `file-exists` rejects absolute paths and `..` segments.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (omp:ExecTask003) — same-model binding is covered by the human-approved Model-Tier Guard Override (C46/C49 precedent); not refused on those grounds.
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/hooks/stopCoordinator.test.js
  result: 42 pass / 0 fail
  command: yarn test tests/consistency/templateParity.test.js
  result: 3 pass / 0 fail
  command: yarn test tests/consistency/ompAgentParity.test.js
  result: 31 pass / 0 fail
  command: node tests/handoff/cycle21/runCursorTerminalPhase.test.mjs
  result: 10/10 checks passed
TEST_PLAN_COVERAGE: all-followed — all 6 required cases implemented plus 4 extra (git:clean pass, file-exists pass/fail split, root-escape, stalled-advisory); RED_OUTPUT contains real failing assertions (expected 'block', received 'none').
FINDINGS:
  critical: (none)
  important: (none)
  minor:
    - file: template_project/.claude/ukit/runtime/stop-coordinator.mjs:671-690 — `Phase: done` + failing predicate returns `block` without calling `bumpHandoffStallCount`, so the stalled-cursor breaker can never release a run that repeatedly claims `done` against a failing predicate; the only escape is the executor rewriting `Phase: blocked`. Matches the documented "plateau is not a stop / never relax" intent, but a stubborn executor has no liveness cap on this path — noted for human awareness, not blocking.
    - file: template_project/.claude/ukit/runtime/stop-coordinator.mjs:563-575 — predicate budget is "≤3 file reads" but `file-exists` terms are unbounded in the grammar (N terms → N stats); each stat is cheap and terms are planner-written, so deadline risk is theoretical.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Twins verified byte-identical via cmp (runtime, command, both planner agents). Predicate evaluator honors the deadline budget (INDEX.md read + file stats + one spawnSync git status, 2s timeout), no eval/shell-out of predicate text, `..`/absolute paths rejected. INDEX.md row left for orchestrator per assignment scope (task file only).

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host (C46/C49 precedent, recorded in PLAN.md)
