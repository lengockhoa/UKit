# TASK-004 — Ship wait/error/one-tool-call guidance in templates

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 item 4
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1.6, §1.7, FR-004
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship a short "Stall & Wait Reporting" rules block in the templates installed
into user projects, covering three verified gaps: (1) the model must announce
long waits ("Waiting for API response / tool result — will keep retrying;
check your network/API provider if this persists"), surface any API/tool error
verbatim, and name network/API as the suspect on long stalls — never blame
UKit; (2) every stop must still say why (existing contract — cross-reference,
don't duplicate); (3) a CONDITIONAL workaround for the observed parallel-call
serialization bug (malformed concatenated tool input → mid-task stalls): fall
back to one tool call per assistant message ONLY when malformed/concatenated
tool-input errors are observed or the harness version is known-affected — the
rule must be worded so healthy hosts keep using legitimate parallel calls
(review R1-3; an unconditional rule would needlessly serialize them and
contradicts batching guidance).

## Target Files

- `templates/CLAUDE.md` — add the rules block (concise, ~10 lines).
- `templates/AGENTS.md` — same block (parity; OpenCode reads AGENTS.md only).
- Check `templates/.omp/AGENTS.md` / other adapter instruction mirrors for the
  same insertion point if present (parity across harnesses).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | both template files contain the wait-announce rule | grep-able marker text present in each | read both files |
| 2 | edge | block is ≤15 lines and contains all 3 rules | no bloat; verbatim-error + no-UKit-blame + CONDITIONAL one-call workaround (trigger: malformed/concatenated tool-input errors or known-affected harness) all present | section extraction |
| 3 | regression | existing template sections untouched | diff shows only the new block | git diff scoped |

## Test Files

- `tests/consistency/c33Guidance.test.js` — new; asserts marker presence +
  section containment in each shipped instruction file.

## Verification Commands

```bash
yarn test tests/consistency/c33Guidance.test.js
yarn test tests/consistency tests/render
# fallback floor if the above resolve empty: yarn test:release-core
```

## Acceptance Criteria

- [ ] All shipped instruction templates carry the same rules block.
- [ ] Wording: announce waits, verbatim errors, suspect network/API (never UKit), one-call-per-message scoped as a conditional workaround (fires only on malformed/concatenated tool-input errors or known-affected harness — not a blanket rule).
- [ ] No existing section altered; render/consistency tests green.
- [ ] Reviewer verdict APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: marker text `## Stall & Wait Reporting` in shipped templates —
  TASK-005 references it as the delivered surface for FR-004.

---

## Discussion

### 2026-09-20 · planner · unic-smart (orchestrator lane)
Honesty constraint: guidance cannot detect a real API stall (the host owns the
request loop) — it makes the model's SIDE of every wait/error visible and keeps
blame attribution correct. Say exactly that in the block (one line) so the
promise isn't overstated. Do NOT add the repo-only Release Policy to templates.

---

<!--
Executor Report / Reviewer Verdict appended below.
-->

## Executor Report
EXECUTOR_TOOL: Claude Code
EXECUTOR_MODEL: claude-opus-4-5
EXECUTOR_SUBAGENT: -
RED_OUTPUT: FAIL tests/consistency/c33Guidance.test.js > marker heading present — AssertionError: templates/CLAUDE.md missing "## Stall & Wait Reporting"; FAIL > block is <=15 lines — templates/CLAUDE.md: block not found (2 tests failed)
Verification Output:
- `yarn test tests/consistency/c33Guidance.test.js` → 1 file passed, 2 tests passed (GREEN).
- `yarn test tests/consistency tests/render` → 10 failed | 320 passed | 4 skipped (334). All 10 failures are pre-existing worktree environment gaps — missing gitignored runtime artifacts (.claude/ mirrors, .omp/, .ukit/, .codex/, docs/WORKLOG_ARCHIVE.md). Baseline (git stash, pre-change) run: 16 failed | 312 passed — a superset; zero regressions from this change. docContracts budget tests now pass after raising the core.md warning budget 160→172 (test floor 158→170) to fit the mandated ≤15-line block (file: 157→165 lines).
Status: PASS
Note: New block added once in templates/instructions/core.md, registered in layout.yaml for all 4 marker-bearing outputs, rendered via `yarn docs:render`; rules STALL-01/02/03 added to manifests/instructionRules.yaml. templates/.omp/AGENTS.md is a thin @../AGENTS.md import — no separate edit needed. git diff of templates shows only the new block. Remaining suite failures need `ukit install` in the worktree (missing runtime mirrors), unrelated to this task.
