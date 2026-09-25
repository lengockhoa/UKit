# TASK-002 — G5: bounded runtime-context compiler

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 W1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G5-FR04, §4, §5
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Pure `compileRuntimeContext` module in `src/core/agentRuntime/context.js`:
compile goal / verified state / constraints / evidence / pending ops into a
frozen `BoundedContext` under a hard byte budget that **includes** framing
and provenance labels. Every included item carries `{source, ref, bytes,
age?}`; every omitted item is listed with `{source, ref, reason}`. Memory
records pass through `src/core/memory/policy.js` `eligible()`; ineligible
records are excluded and unverified records are labeled `unverified` —
never injected as instruction.

## Target Files

- `src/core/agentRuntime/context.js` — new module.
- `tests/core/agentRuntime/context.test.js` — new test file.

## Progress

(milestone entries appended by executor per template)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | complete task + evidence fits budget | `{ok:true}`, frozen `BoundedContext`; `packet` byte length ≤ budget incl. framing; `included[]` carries source/ref/bytes | small fixture, budget 4 KiB |
| 2 | unit | stale evidence (old `observedAt`) | stale item omitted or marked `stale`, never presented as current | evidence with old timestamp vs injected `now` |
| 3 | edge | input exceeds budget | hard cap never exceeded; `omitted[]` lists dropped items with `reason:'over_budget'` (or `{ok:false,code:'over_budget'}` when nothing fits) | oversized evidence list, tiny budget |
| 4 | edge | memory record failing `eligible()` | record absent from packet and `included`; listed in `omitted` with policy reason | record with scope/state that `eligible()` rejects |
| 5 | edge | unverified memory record | included only labeled `unverified`; packet contains no instruction-form phrasing of it | unverified record fixture |

## Test Files

- `tests/core/agentRuntime/context.test.js` — all tests above.

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/context.test.js
yarn vitest run tests/core/agentRuntime/   # regression
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED→GREEN with real RED_OUTPUT).
- [ ] Byte budget includes metadata/framing and is never exceeded on any
  fixture (asserted by measurement, not approximation).
- [ ] `omitted[]` is always populated for dropped items — omission is
  visible, never silent.
- [ ] `eligible()` gate applied to every memory record; no unverified
  record emitted as instruction.
- [ ] Pure module: no I/O, no runtimeConfig reads, no imports of
  adapters/completionGate; injectable `now`.
- [ ] No regression in `tests/core/agentRuntime/`; reviewer
  APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- (none — lands in parallel with TASK-001)

## Interfaces

- Consumes: `eligible` from `src/core/memory/policy.js` (read-only import —
  file unchanged); optionally `resolveContext` output shape as
  `verifiedState` input (no call — caller supplies it).
- Produces: `compileRuntimeContext({ task, verifiedState, evidence,
  memoryRecords?, budget, now? }) → { ok:true, context: BoundedContext } |
  { ok:false, code }` with `BoundedContext = frozen { packet, included,
  omitted }`. Signature frozen in SPEC §4.

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- STATUS: done (pending_review)
- FILES: `src/core/agentRuntime/context.js` (new), `tests/core/agentRuntime/context.test.js` (new)
- RED: `vitest run tests/core/agentRuntime/context.test.js` → 1 failed file, 0 tests collected (module not found) before implementation.
- GREEN: `vitest run tests/core/agentRuntime/context.test.js` → 5/5 pass; `vitest run tests/core/agentRuntime/` → 13 files, 135/135 pass (no regression).
- NOTES: pure module, injectable `now`; packet budget measured via `Buffer.byteLength` incl. header/footer framing; required items (goal, verified-state) that cannot fit → `{ok:false,code:'over_budget'}`; stale evidence omitted `reason:'stale'` via `observedAt` vs injectable `now` (ttlMs overridable); every memory record gated by `eligible()` with `projectId` derived from `verifiedState.projectId ?? task.projectId`; unverified eligible records labeled `unverified` and rendered as `>`-quoted lines (never instruction).
- Changes left UNCOMMITTED.

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: devin/swe-2 — standing Model-Tier Guard Override on record (PLAN.md §Model-Tier Guard Override, human-approved 2026-09-25); tier separation structurally unavailable on this host.
- VERIFICATION_RERUN: `yarn vitest run tests/core/agentRuntime/context.test.js` → 5/5 pass; `yarn vitest run tests/core/agentRuntime/` → 17 files, 168/168 pass (no regression).
- FINDINGS: (1) Measured byte accounting is correct and conservative — `lineBytes +1` and the measured framing prefix mean packet ≤ used ≤ budget on every path, asserted by `Buffer.byteLength` in tests. (2) `eligible()` is applied to every memory record with correct context shape (`projectId`, `now`); ineligible records are omitted with the policy reason verbatim — good traceability. (3) Unverified-but-admissible records (`legacy-unverified` per policy.js `NON_AUTHORITY_TRUST_TIERS`) are labeled `unverified` and `>`-quoted, never instruction-form — test asserts line prefix. (4) Stale evidence omitted with `reason:'stale'` via injectable `now` + per-item `ttlMs`; malformed inputs yield deterministic `{ok:false,code:'malformed_input'}` or per-item omission — omission is never silent. (5) Required-element overflow returns `over_budget` rather than emitting a goal-less packet — correct per contract. (6) Module is pure: no I/O, no runtimeConfig, no adapter/gate imports; only read-only import of `eligible`. Minor (non-blocking): user-scope memory records are denied `user-scope-not-included` since `includeUser` is never passed — stricter than callers, but safe (deny-by-default is the policy's stated posture); recorded as omission, not silent drop. No correctness or regression issues found.
- BLOCKING: none

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C67 precedent). Reviewer independently re-ran Verification Commands.
