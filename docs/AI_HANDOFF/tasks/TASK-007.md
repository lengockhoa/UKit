# TASK-007 — O4+O6: audit telemetry consumers and escalate fail-closed-chain failures in doctor

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §4 (#25-#27), §7 wave 2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-010, FR-012, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close the O4 uncertainty by auditing every telemetry consumer against the consolidated
chain-row shape and pinning that shape with a regression test, and close O6 by making the
existing doctor check escalate when a failure outcome landed on a chain that actually
contains a fail-closed gate — the signal that a real budget is too tight, rather than the
generic "something timed out" the check reports today.

## Target Files

- `src/core/hookChainDoctor.js` — escalate when a row's `scripts[]` entry carries `failClosed: true` (or `budgetExhausted` is true); never duplicate the runner's gate list
- `tests/cli/hookChainDoctor.test.js` — escalate + unchanged-wording cases
- `tests/hooks/chainTelemetryRowShape.test.js` — new suite pinning the consolidated row shape

## Progress

(no entries yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | a failure outcome whose `scripts[]` entry is flagged `failClosed` escalates | severity `warning`, detail and remedy name the gate | chain row with a `protect-files.sh` entry carrying `failureKind: 'timeout'`, `failClosed: true` |
| 2 | edge | a failure outcome on a gate-free chain keeps today's wording | severity `warning`, detail equals the pre-change string | chain row with advisory scripts only |
| 3 | edge | the `budgetExhausted` flag alone escalates even when no per-script failureKind is present | severity `warning`, detail mentions the exhausted budget | chain row with `budgetExhausted: true` and all-ok `scripts[]` |
| 3b | edge | a `failClosed: true` entry with no failure (all-ok codes) does not escalate | unchanged wording from today | chain row where the gate ran fine and `failClosed` is true |
| 4 | edge | rows with a missing or malformed `scripts[]` never throw | returns a result object, no exception | chain row without `scripts`, and one with a non-array `scripts` |
| 5 | regression | the consolidated chain row shape is pinned | the five original keys present on each `scripts[]` entry (`scriptName`/`code`/`killed`/`failureKind`/`elapsedMs`) plus the additive `failClosed` boolean; the v1 reader contract is a SUBSET assertion, not an exact-key assertion | synthetic row written by the runner |
| 6 | regression | malformed telemetry lines are still skipped silently | existing pass behaviour unchanged | jsonl with a truncated line |

## Test Files

- `tests/cli/hookChainDoctor.test.js` — cases 1-4, 3b, 6 (extends the existing suite).
- `tests/hooks/chainTelemetryRowShape.test.js` — case 5, new file.

## Verification Commands

```bash
yarn test tests/cli/hookChainDoctor.test.js tests/hooks/chainTelemetryRowShape.test.js
node ./bin/ukit doctor
```

## Acceptance Criteria

- [ ] All 6 test cases pass with fresh output in the Executor Report.
- [ ] Escalation stays advisory: `severity` remains `warning` and `ukit doctor`'s exit code does not change (`remediationClass: 'advisory'` preserved).
- [ ] The doctor reads the runner-emitted `failClosed` flag on each `scripts[]` entry and does NOT import, copy, or re-derive `FAIL_CLOSED_SCRIPTS` — a second copy of a security-relevant gate list is a drift hazard.
- [ ] Every telemetry consumer named in SPEC §5 FR-010 is audited, and the audit conclusion is recorded in the Executor Report.
- [ ] No regression in `tests/hooks/hookTelemetry.test.js` or the liveness suites that feed `classifyHang`.

## Dependencies

- TASK-001 (adds the additive `failClosed` boolean to each `scripts[]` entry in `hook-chain-runner.mjs`; without it this task has no flag to read). Chained rather than same-wave because TASK-001 owns the runner file this task's contract depends on.

## Interfaces

- Consumes: telemetry JSONL rows at `.ukit/storage/cache/hook-latency/*.jsonl` written by `appendTelemetryRow`/`recordHookTiming` in `templates/.claude/ukit/runtime/hook-telemetry.mjs`; the runner's chain row shape `{v, ts, hook, elapsedMs, outcome, hookEvent, toolName, toolUseId, budgetMs, budgetExhausted, scripts[]}` where each `scripts[]` entry is `{scriptName, code, killed, failureKind, elapsedMs, failClosed}` (the last added by TASK-001).
- Produces: `inspectHookChainHealth({projectRoot, now}) -> {label, passed, failed, severity, remediationClass, detail, remedy?, counts}` — same shape, richer `detail`/`remedy`; consumed by `src/cli/commands/doctor.js`.

---

## Discussion

### 2026-09-21 · planner · unic/unic-code
Dismissal for the task-budget validator: 3 target files, 6 test cases, 2 verification
commands — within thresholds. No violation to dismiss.

Reuse, don't duplicate: the runner's fail-closed registry is name-based
(`protect-files.sh`, `stale-spec-guard.sh`, `handoff-model-guard.sh`,
`context-hardcap-gate.sh`, `block-dangerous.sh`, `sensitive-data-guard.mjs`,
`block-dangerous.mjs`). If a shared constant is not importable from `src/`, derive the set
locally in `hookChainDoctor.js` the same way the runner does and note the coupling in a
comment — copying the list without a comment is what lets it drift.

O6 is explicitly NOT a new alert channel (SPEC §14): extend the check that is already wired
into `ukit doctor`.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
