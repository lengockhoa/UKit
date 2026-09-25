# TASK-003 — G6: flag wiring + safe integration fallback

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 W2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G6-FR05/06, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Wire the W1 policies behind two new pinned stage keys —
`decisionRuntime.promotion` and `decisionRuntime.resourcePolicy` (stage
`off` default) in `src/core/runtimeConfig.js`'s existing per-key validation
loop — and integrate them at the supervisor wait-decision and scheduler
submit path so `off` is byte-identical to today, `shadow` evaluates+records
the decision without changing behavior, and malformed input falls back to
the prior code path deterministically.

## Target Files

- `src/core/runtimeConfig.js` — two pinned keys + comment update.
- `src/core/agentRuntime/supervisor.js` — consult `selectWaitPolicy` at the
  caller-wait decision only when `decisionRuntime.promotion` resolves
  non-`off`; `shadow` logs receipt, serves prior wait semantics.
- `src/decision/runtimeScheduler.js` — consult `selectResourcePolicy` on
  submit only when `decisionRuntime.resourcePolicy` non-`off`; malformed
  decision → prior enqueue behavior.
- `tests/core/agentRuntime/flagOffG6.test.js` — new test file.
- `tests/core/agentRuntime/promotionWire.test.js` — new test file.

## Progress

(milestone entries appended by executor per template)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `decisionRuntime.promotion.stage='off'` (or absent) | supervisor wait path behaves byte-identically to pre-G6; `selectWaitPolicy` never invoked | config `{}` and `{decisionRuntime:{promotion:{stage:'off'}}}` |
| 2 | unit | promotion `shadow` | policy evaluated, receipt recorded (bounded), served wait mode = prior semantics | injected spy policy; stage `shadow` |
| 3 | edge | malformed stage value / missing key | resolves `off`; zero files under `.ukit/storage/agent-runtime/`; no throw | `stage:'bogus'`, `stage:42`, key absent |
| 4 | edge | scheduler under `resourcePolicy` `shadow` + critical-pressure fixture | critical events still `emit`ted in order; progress may coalesce; queue never drops terminal | injected pressure fixture, terminal+progress burst |
| 5 | edge | integration fallback on policy throw/malformed decision | supervisor/scheduler catch → prior behavior path; no unhandled rejection | policy spy that throws |
| 6 | edge | rollback | flipping both keys `off` mid-suite → prior wait/enqueue behavior; pending operations truth preserved (journal intact) | toggle config between calls |

## Test Files

- `tests/core/agentRuntime/flagOffG6.test.js` — tests 1, 3, 6.
- `tests/core/agentRuntime/promotionWire.test.js` — tests 2, 4, 5.

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/flagOffG6.test.js tests/core/agentRuntime/promotionWire.test.js
yarn vitest run tests/core/agentRuntime/ tests/decision/   # regression
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED→GREEN with real RED_OUTPUT).
- [ ] `off`/absent/malformed → prior behavior byte-identical, zero writes.
- [ ] `shadow` evaluates+records without changing served behavior.
- [ ] Critical events never dropped under injected pressure.
- [ ] No promotion of any key beyond `off`/`shadow`; no default-stage
  change; no edits to TASK-001/002 modules beyond import.

## Executor Report

- Status: `done` (uncommitted in .worktrees/task-003)
- EXECUTOR_MODEL: devin/swe-2
- FILES: `src/core/runtimeConfig.js` (two pinned keys `decisionRuntime.promotion` + `decisionRuntime.resourcePolicy` `{stage:'off'}` defaults; validation loop extended; comments updated), `src/core/agentRuntime/supervisor.js` (PROMOTION_FLAG, `waitPolicyFn`/`durationProfile`/`resourcesFn` injection seams, `consultWaitPolicy` at the `start()` caller-wait decision behind stage≠'off', bounded 128-entry frozen `waitPolicyReceipts()`), `src/decision/runtimeScheduler.js` (RESOURCE_FLAG, `resourcePolicyFn`/`resourcesFn`/`config` injection seams, `consultResourcePolicy` on `submit` behind stage≠'off', bounded `resourcePolicyReceipts()`), `tests/core/agentRuntime/flagOffG6.test.js` (new, 7 tests — cases 1,3,6), `tests/core/agentRuntime/promotionWire.test.js` (new, 8 tests — cases 2,4,5).
- RED: pre-implementation run failed 11/15 — missing `waitPolicyReceipts`/`resourcePolicyReceipts`, malformed keys validated clean, consults never invoked.
- GREEN: `yarn vitest run tests/core/agentRuntime/flagOffG6.test.js tests/core/agentRuntime/promotionWire.test.js` → 15/15 PASS.
- VERIFY: `yarn vitest run tests/core/agentRuntime/ tests/decision/` → 33 files, 332/332 PASS.
- DESIGN: shadow consults evaluate + record receipts only; served wait/enqueue path is always the prior code. Policy throw or malformed decision ({mode∉foreground|handle} / {action∉emit|coalesce|defer}) → receipt with `policy:null`/`error`, prior path served — deterministic fallback, zero unhandled rejections. `decision`-priority items consult as `progress` eventClass (fail-open, only coalescible class); critical submits consult as `terminal` before the critical push so receipts capture every submit. Receipts are in-memory bounded (cap 128, FIFO), never fs — off/absent/malformed still yields zero `.ukit/storage/agent-runtime/` writes. Rollback toggles stage at read time (`resolveConfigStage` per call) — flipping config mid-suite restores prior behavior with pending queue truth preserved.
- ACCEPTANCE: all §Test Cases PASS; no key promoted beyond off/shadow wiring; no edits to TASK-001/002 modules beyond import; off parity spy-proven (`selectWaitPolicy`/`selectResourcePolicy` never invoked, receipts empty).

## Reviewer Verdict

- REVIEWER_MODEL: devin/swe-2 · DATE: 2026-09-25 · VERDICT: **APPROVED**
- Model-Tier Guard Override (PLAN.md §Model-Tier Guard Override) recorded — same model as executor; single-model host.
- VERIFICATION_RERUN: `yarn vitest run tests/core/agentRuntime/flagOffG6.test.js tests/core/agentRuntime/promotionWire.test.js` → 15/15 PASS; regression `tests/core/agentRuntime/ tests/decision/` → 34 files, 345/345 PASS.
- Reviewed `git diff 90ecd9df` for runtimeConfig.js, supervisor.js, runtimeScheduler.js:
  - Both keys pinned `{stage:'off'}` in defaults and added to existing validation loop; malformed → error + `resolveConfigStage` fallback `off`. Off path byte-identical — consult gated by `stage() !== 'off'`, zero fs writes (in-memory receipts only).
  - Shadow consults record bounded (128, FIFO) frozen receipts; policy throw / malformed decision → receipt with `policy:null`/`error`, prior path always served — deterministic fallback, no unhandled rejections.
  - `waitPolicyFn` called with extra `policy` arg vs 3-param `selectWaitPolicy` — harmless (ignored), useful for injected spies.
  - Scheduler consult runs before critical push so receipts capture every submit; unknown priority → `progress` fail-open; critical events never dropped (enqueue path untouched).
  - Rollback: `resolveConfigStage` read per call — mid-suite toggle restores prior behavior.
- BLOCKING: none.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C68 precedent). Reviewer independently re-ran Verification Commands.
