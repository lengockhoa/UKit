# TASK-001 — B1+C8: hook-chain-runner decision short-circuit and invalid `:N` suffix warning

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §4 (#1-#4), §7 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-006, §10, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Make `--emit-verdict` stop the chain the moment a child emits a `hookSpecificOutput`
permission decision (so denied tool calls run no later script and stdout stays pure
decision JSON), exempt that case from `skippedFailClosed`, and warn on stderr when a
`:N` timeout suffix is invalid instead of falling back silently. It also records, per telemetry
`scripts[]` entry, whether the runner treated that step as a fail-closed gate (`failClosed`),
for the doctor check in TASK-007 to read without re-deriving the private gate list.

## Target Files

- `templates/.claude/ukit/runtime/hook-chain-runner.mjs` — add the decision break + `skippedFailClosed` exemption + `parseScriptArg` warning + the additive `failClosed` boolean on each telemetry `scripts[]` entry
- `.claude/ukit/runtime/hook-chain-runner.mjs` — byte-identical mirror (asserted by `tests/consistency/templateParity.test.js`)

## Progress

(no entries yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | deny decision with exit 0 short-circuits the chain | stdout === decision JSON only, exit 0, later script's probe file absent | `--emit-verdict - s1:8 s2:8`; s1 prints `hookSpecificOutput` and exits 0; s2 writes a probe file |
| 2 | edge | decision emitted by the LAST script still emits cleanly | exit 0, stdout === decision JSON, nothing reported skipped | chain whose only script is the decision emitter |
| 3 | edge | decision short-circuit with fail-closed gates left unrun is not converted to exit 2 | exit 0 (not 2), stdout parses as the decision JSON | s1 (decision) + unrun `protect-files.sh:8` |
| 4 | edge | `:0` and `:-1` suffixes warn on stderr and still run with the default budget | stderr matches `[ukit] ignoring invalid timeout suffix`, script runs, result code 0 | `ok.sh:0`, `ok.sh:-1`; also `:abc` stays a literal path (no warn) |

## Test Files

- `tests/hooks/hookChainConsolidation.test.js` — existing suite for `:N` suffixes and `--emit-verdict` semantics; add the four cases above.

## Verification Commands

```bash
yarn test tests/hooks/hookChainConsolidation.test.js
yarn test tests/consistency/templateParity.test.js
```

## Acceptance Criteria

- [ ] All 4 test cases above pass with fresh output pasted into the Executor Report.
- [ ] A decision-emitting child at exit 0 prevents every later script from spawning.
- [ ] Under `--emit-verdict` stdout is exactly the decision JSON (no context text before or after) when a decision exists.
- [ ] `skippedFailClosed` is false when a decision was already emitted, so the verdict stays exit 0.
- [ ] `:0`/negative suffixes print the warn line on stderr and use the default child budget; valid `:N` and suffix-less args are unchanged.
- [ ] Template and installed runner remain byte-identical.
- [ ] No regression in `tests/hooks/` chain suites.

## Dependencies

- (none)

## Interfaces

- Consumes: `parseScriptArg(arg) -> {scriptPath, timeoutMs|null}` and `chainFailureKind(processResult)` already in the runner; `resolveChainChildBudgetMs()` from `templates/.claude/ukit/runtime/hook-chain-budget.mjs`.
- Produces: the `--emit-verdict` contract that TASK-004 pins in regression tests and that TASK-011 extends with `stdinStageMs`. Unchanged public shapes: `run()` still returns `{results, elapsedMs, budgetMs, budgetExhausted, skippedFailClosed}`; JSON (non-verdict) mode output is untouched.

---

## Discussion

### 2026-09-21 · planner · unic/unic-code
Dismissal for the task-budget validator: 2 target files, 4 test cases, 1 verification file
— within all thresholds. No violation to dismiss.

B1 note for the executor: the guard's own precedent says a decision wins the verdict
(`TASK-234` comment at the top of the `--emit-verdict` branch). The break must happen
inside the `run()` loop so the skipped scripts are never spawned — not merely filtered out
at emit time, or the side effects (`pre-edit-backup.sh` writing a backup for a denied edit)
still leak. Keep the existing detection predicate (`stdout.includes('"hookSpecificOutput"')`)
so behaviour matches the already-shipped `decisionResult` lookup in `SPEC.md` §14.

C8 note: warn only. Do not hard-fail — a typo must not block every tool call in a
fail-closed chain (SPEC §14).

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
