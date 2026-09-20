# TASK-004 — C7: pin the hook-chain failure surfaces and document the stderr-drop decision

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §4 (#14-#16), §7 wave 2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005, §6 Observability, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close the C7 gap by regression-testing the three failure surfaces the taxonomy maps onto
the single-command `--emit-verdict` contract but that no test pins today — output-overflow
on a fail-closed gate, budget-exhausted mid-chain with a gate unrun, and signal death —
and by writing the non-verdict stderr-drop decision into the internals doc so it stops
reading as an open question.

## Target Files

- `tests/hooks/hookChainFailureSurface.test.js` — new regression suite (three surfaces)
- `docs/UKIT_INTERNALS.md` — document the stderr-drop decision under the existing "Hook budget" section
- `templates/.claude/ukit/runtime/hook-chain-runner.mjs` — only if a pinned assertion exposes a real defect (comment-only clarification preferred)
- `.claude/ukit/runtime/hook-chain-runner.mjs` — mirror of any runner change

## Progress

(no entries yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | output-overflow on a fail-closed gate exits 2 and never leaks the truncated capture | exit 2, stdout carries no marker text | `protect-files.sh` fixture writing 3 MiB, run under `--emit-verdict` |
| 2 | regression | budget-exhausted mid-chain with a fail-closed gate unrun exits 2 | exit 2, stderr names the unrun gate | tiny chain budget via env + a late `context-hardcap-gate.sh` fixture |
| 3 | regression | signal death of a fail-closed script is classified and exits 2 | exit 2, `failureKind` is `signal` or `timeout` | fixture script that SIGKILLs its own process group |
| 4 | edge | a signal-killed ADVISORY script still fails open (exit 0), matching existing posture | exit 0 | advisory fixture script that SIGKILLs itself |
| 5 | edge | an overflowed ADVISORY script exits 0 and its capture is dropped | exit 0, stdout has no marker text | advisory fixture writing 3 MiB |
| 6 | regression | the taxonomy still names every failure kind the tests rely on | source contains ok/exit-code/output-overflow/timeout/signal/error/budget-exhausted | runner source read |

## Test Files

- `tests/hooks/hookChainFailureSurface.test.js` — new file containing all six cases.

## Verification Commands

```bash
yarn test tests/hooks/hookChainFailureSurface.test.js
yarn test tests/consistency/templateParity.test.js
node scripts/docs/render-instructions.mjs --check
```

## Acceptance Criteria

- [ ] All 6 test cases pass; the three regression cases are RED before any runner change and GREEN after.
- [ ] No test asserts on runner source text except the taxonomy-name check, which pins declared kinds rather than wording.
- [ ] `docs/UKIT_INTERNALS.md` states the stderr-drop decision explicitly (stderr is a diagnostic channel, not verdict payload; dropping it keeps stdout a clean single-JSON contract) and names where stderr IS replayed (the verdict-owner/last/fail-closed paths).
- [ ] Any runner change is mirrored byte-identically to `.claude/`.
- [ ] No regression in `tests/hooks/hookChainConsolidation.test.js` or `tests/hooks/ompHookBridge.test.js`.

## Dependencies

- TASK-001 (the decision short-circuit changes the same `--emit-verdict` branch these tests exercise; running before it lands would pin pre-fix behaviour)

## Interfaces

- Consumes: the `--emit-verdict` contract and `results[].failureKind` taxonomy from TASK-001.
- Produces: `tests/hooks/hookChainFailureSurface.test.js` as the regression net TASK-010's `stdinStageMs` change must keep green.

---

## Discussion

### 2026-09-21 · planner · unic/unic-code
Dismissal for the task-budget validator: 4 target files exceeds `maxTargetFiles=3`.
Deliberate dismissal under RULES.md "Task Gate": the runner pair
(`templates/.claude/ukit/runtime/hook-chain-runner.mjs` + its `.claude/` mirror) is listed
only as a conditional fallback if a pinned assertion exposes a real defect, and the mirror
is mandated by `tests/consistency/templateParity.test.js`. The load-bearing targets are the
new test file and `docs/UKIT_INTERNALS.md`. 6 test cases and 3 verification commands are
within thresholds.

Why dependent on TASK-001 rather than independent: both touch the same `--emit-verdict`
branch, and a regression suite written against pre-fix code would encode the bug. Same-file
rule also applies — wave 1 already owns the runner.

The stderr-drop decision is documentation, not a behaviour change. Do NOT start replaying
non-verdict stderr; the spec records it as a deliberate decision (SPEC §5 FR-005).

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
