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
