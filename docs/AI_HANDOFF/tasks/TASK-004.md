# TASK-004 — Flag wiring `off` default + no-op parity + ADR finalization

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 W2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 (G1-FR07), §5, §8
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Wire `decisionRuntime.contract` (pinned key) into `src/core/runtimeConfig.js`
feature-stage pattern with default `off`; prove flag-absent → no files written,
no behavior change. Finalize the storage ADR text (JSONL+guarded files chosen;
SQLite deferred with its own gate) inside SPEC §5-6 — already drafted; this
task confirms wording matches implementation.

## Target Files

- `src/core/runtimeConfig.js` — add flag default `off` (minimal diff, existing pattern).
- `tests/core/agentRuntime/flagOff.test.js` — new test file.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | flag enabled → contract module usable | flag reads `on`/enabled | config fixture |
| 2 | edge | flag absent → default `off`, no `.ukit/storage/agent-runtime/` created | dir absent, no writes | fresh tmp project |
| 3 | edge | malformed flag value → treated as `off` | conservative default | `decisionRuntime.contract: "bogus"` |

## Test Files

- `tests/core/agentRuntime/flagOff.test.js`

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/flagOff.test.js
```

## Acceptance Criteria

- [ ] Flag defaults `off`; absent/malformed → off.
- [ ] No new files/dirs created when flag off (parity).
- [ ] SPEC §5-6 ADR wording consistent with implementation.
- [ ] Reviewer APPROVED / APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (flag gates contract/eventStore usage paths).

## Interfaces

- Consumes: existing `runtimeConfig` feature-stage accessors (pattern at `src/core/runtimeConfig.js` decision-stage block).
- Produces: config key `decisionRuntime.contract` default `off` — consumed by future G2 supervisor gate.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_MODEL: devin/swe-2

- Status: done (pending_review)
- Model: devin/swe-2
- Files: `src/core/runtimeConfig.js` (+`decisionRuntime.contract` default `{stage:'off'}`, +validator block after `continuity`), `tests/core/agentRuntime/flagOff.test.js` (new, 5 tests), `docs/AI_HANDOFF/SPEC.md` §8 (pinned `decisionRuntime.contract.stage`).
- RED: 2/5 failing before impl (malformed/non-object cases); GREEN after.
- VERIFY: `yarn vitest run tests/core/agentRuntime/flagOff.test.js` → 5/5 pass. `contract.test.js` all pass; `runtimeConfig.test.js` 1 pre-existing env failure (`ENOENT .ukit/storage/config.json` — gitignored file absent in worktree; fails identically on clean stash), unrelated.
- Parity: `loadRuntimeConfig` on fresh tmp project with flag absent → stage `off`, `.ukit/storage/agent-runtime/` never created (ENOENT asserted).
- ADR: SPEC §5 (JSONL+guarded files, SQLite deferred) unchanged — implementation uses JSONL journal; §8 wording updated to match shipped stage-pattern key.

## Reviewer Verdict

- Verdict: **APPROVED-WITH-MINOR**
- REVIEWER_MODEL: devin/swe-2
- Model-Tier Guard Override: recorded — EXECUTOR_MODEL (devin/swe-2) equals reviewer model; PLAN.md OVERRIDE_APPROVED_BY: human applies.
- Verification re-run: `yarn vitest run tests/core/agentRuntime/flagOff.test.js` → 5/5 pass; sibling suite `tests/core/agentRuntime/` → 48/48 pass.
- Findings: Flag `decisionRuntime.contract.stage` defaults `off`; resolver falls back `off` for absent/malformed/non-object nodes; validator errors correctly name the pinned key; SPEC §8 wording matches shipped key path; no-op parity (no `.ukit/storage/agent-runtime/` writes) proven.
- Minor (non-blocking): test 2's "usable" check calls `validateTransition` unconditionally — contract module is not flag-gated, so the test proves module availability, not flag gating; gate semantics land with the future G2 supervisor.
- Blocking: none.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C63 precedent). Reviewer independently re-ran Verification Commands.
