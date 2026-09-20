# TASK-009 — O1: wire telemetry into the four unmeasured hooks

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §4 (#17-#18), §7 wave 2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007, §6 Performance, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Wire the no-staging telemetry arm from TASK-008 into `reinject-context.sh`,
`auto-prune-bash.sh`, `reset-compact-pressure.sh`, and `session-episode.sh`, so their cost
is measured rather than inferred from the chain total they sit inside.

## Target Files

- `templates/.claude/hooks/reinject-context.sh` — arm + EXIT trap
- `templates/.claude/hooks/auto-prune-bash.sh` — arm + EXIT trap
- `templates/.claude/hooks/reset-compact-pressure.sh` — arm + EXIT trap
- `templates/.claude/hooks/session-episode.sh` — arm + EXIT trap
- `.claude/hooks/reinject-context.sh` — byte-identical mirror
- `.claude/hooks/auto-prune-bash.sh` — byte-identical mirror
- `.claude/hooks/reset-compact-pressure.sh` — byte-identical mirror
- `.claude/hooks/session-episode.sh` — byte-identical mirror
- `tests/hooks/hookTelemetryWiring.test.js` — new suite

## Progress

(no entries yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | each of the four hooks writes exactly one telemetry row naming its basename | one row per hook with `hook` === basename and a finite `elapsedMs` | fixture `.ukit/storage/cache/hook-latency/` + a minimal payload per hook event |
| 2 | edge | a broken telemetry dir leaves hook exit code and stdout identical to the unarmed run | same exit code, same stdout, no throw | telemetry dir replaced by a regular file |
| 3 | edge | a missing runtime (pre-install tree) leaves the hook silently unarmed | exit code unchanged, no stderr noise beyond today's | hook copied to a tree without `ukit/runtime/hook-telemetry.sh` |
| 4 | regression | the gate-first fast paths still short-circuit before arming | `session-episode.sh` with `autoWrite` off exits 0 and writes no row | config with `learning.episodes.autoWrite` false |
| 5 | regression | all four hooks keep their always-exit-0 posture | exit 0 on every fixture | each hook invoked with an empty payload |

## Test Files

- `tests/hooks/hookTelemetryWiring.test.js` — new file containing all five cases.

## Verification Commands

```bash
yarn test tests/hooks/hookTelemetryWiring.test.js
yarn test tests/hooks/hookTelemetry.test.js tests/consistency/templateParity.test.js
```

## Acceptance Criteria

- [ ] All 5 test cases pass with fresh output in the Executor Report.
- [ ] Rows appear with `hook` equal to each script's basename (the `UKIT_TEL_HOOK` derivation used by the 18 already-wired hooks).
- [ ] Every hook keeps its documented exit posture (`reinject-context.sh`/`auto-prune-bash.sh`/`reset-compact-pressure.sh`/`session-episode.sh` always exit 0) and writes no decision JSON.
- [ ] No extra node spawn is introduced on the hook path beyond the existing bounded telemetry `--finish` child.
- [ ] Template and installed copies of all four hooks remain byte-identical.
- [ ] No regression in `tests/hooks/sessionEpisode.test.js` or `tests/hooks/reinjectContextHook.test.js`.

## Dependencies

- TASK-008 (the no-staging arm helper and the `--finish` env overrides this task calls)

## Interfaces

- Consumes: the no-staging arm helper and `UKIT_TEL_START_MS`/`UKIT_TEL_SESSION_ID`/`UKIT_TEL_EVENT` handling added in TASK-008; the existing `ukit_hook_telemetry_finish` EXIT-trap contract.
- Produces: telemetry rows for the four hooks, closing the "unmeasured" findings in `docs/AI_REPORT/2026-09-20-OBSERVABILITY.md` (O1) and the four deferred `*-unmeasured` entries in `scripts/perf/perf-findings.json`.

---

## Discussion

### 2026-09-21 · planner · unic/unic-code
Dismissal for the task-budget validator: 9 target files exceeds `maxTargetFiles=3`. This is
a deliberate dismissal under RULES.md "Task Gate" — the nine files are four hooks plus their
four mandatory byte-identical `.claude/` mirrors (enforced by
`tests/consistency/templateParity.test.js`) plus one new test file. The work is one atomic
change repeated four times; splitting it into four tasks would create four tasks that each
edit a template file AND its mirror, and it would separate the wiring from the single test
suite that proves it. Per RULES.md the mirror copies are not optional follow-ups, so the
count is structural rather than a sign the task is too large.

Note for the executor: TASK-008 must land first. Until its arm helper exists, sourcing
`hook-telemetry.sh` from a non-staging hook has nothing to call.

Do NOT convert these four hooks to source `hook-input.sh`. They deliberately skip stdin
staging for startup cost (SPEC §14); forcing staging would regress the exact hot path O1 is
trying to measure.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
