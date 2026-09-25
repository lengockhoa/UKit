# TASK-003 — JSONL journal + guarded state + migration prototype + crash windows

- Status: `pending_review`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 W2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 (G1-FR03/05/06), §6 crash windows
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Implement `src/core/agentRuntime/eventStore.js`: append-only JSONL event
journal (fsync'd, seq cursor), guarded state file (journal is truth, state
file is cache), continuation register-before-start + idempotent consumption
via `consumptionKey`, and a repeatable `v0→v1` migration prototype. Cover the
SPEC §6 crash-window table with injected-failure tests.

## Target Files

- `src/core/agentRuntime/eventStore.js` — new module.
- `tests/core/agentRuntime/eventStore.test.js` — new test file.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | append 3 events then readJournal | ordered seq 1..3, cursor=3 | tmp dir |
| 2 | edge | truncated tail line on read | tail discarded+logged, last good seq is cursor | journal with partial last line |
| 3 | edge | migration N× same input → identical output | byte-identical after 3 runs | v0 fixture |
| 4 | edge | crash between event append and state write (injected failure) | replay derives state from journal; no lost event | fault hook after append |
| 5 | edge | consumption re-delivery | idempotent no-op via consumptionKey | same event delivered twice |
| 6 | edge | orphaned continuation (registered, op never started) | status `orphaned`, never auto-fired | register then no spawn |
| 7 | edge | corrupt journal line mid-file | typed error, no partial state | bad line at offset |

## Test Files

- `tests/core/agentRuntime/eventStore.test.js`

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/eventStore.test.js
```

## Acceptance Criteria

- [ ] All SPEC §6 crash windows either tested or explicitly marked non-simulatable with reason.
- [ ] Migration repeatable (N≥3 identical); corrupt input fails closed.
- [ ] Register-before-start invariant enforced (API makes it impossible to start-then-register).
- [ ] Reviewer APPROVED / APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (consumes contract.js validators + constants).

## Interfaces

- Consumes: `validateSemanticEvent`, `validateTransition`, `CONTRACT_VERSION` from `src/core/agentRuntime/contract.js`.
- Produces: `appendEvent(dir,event)`, `readJournal(dir,operationId)`, `migrateJournal(dir,from,to)` per SPEC §4.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_MODEL: devin/swe-2

- **Model:** devin/swe-2 (feature-implementer, worktree `.worktrees/task-003`)
- **RED:** `vitest run tests/core/agentRuntime/eventStore.test.js` failed (module missing) before implementation.
- **GREEN:** same command → 10/10 tests pass.
- **Files:** `src/core/agentRuntime/eventStore.js`, `tests/core/agentRuntime/eventStore.test.js` (both new, uncommitted).
- **§6 crash-window coverage:** all 5 rows tested — registration/orphaned (`recoverContinuations` → `orphaned`, consume rejects `orphaned_continuation`), truncated tail discard + cursor recovery, transition-commit gap via injected `hooks.beforeWrite` + `deriveOperationState` replay, consumption re-delivery idempotent via consumptionKey/eventId, migration atomic temp+rename + fail-closed on corrupt input (no partial output).
- **Notes:** register-before-start enforced structurally (module exposes no start API). Migration is deterministic (sorted files, fixed key order) — 3 runs byte-identical. Corrupt mid-file journal rejects reads AND appends (`journal_corrupt`). Flag wiring (`decisionRuntime.contract`, off default) is TASK-004's scope — this module reads no config.
