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
