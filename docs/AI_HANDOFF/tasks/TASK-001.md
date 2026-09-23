# TASK-001 — Stage-key config plumbing (routing.rigor/fastPath/escalation)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, §6 Deployment and rollback
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add the three v3 stage keys (`routing.rigor.stage`, `routing.fastPath.stage`,
`routing.escalation.stage`) to config defaults, the shipped config template, and
`validateRuntimeConfig` — all default `off`, absent/malformed resolves `off`.

## Target Files

- `src/core/runtimeConfig.js` — add the three keys to `buildDefaultRuntimeConfig()` under
  `routing` (beside `routeSchema`, ~line 260); extend the `routing.*` validation block
  (~line 535-549) to validate each new `<key>.stage` against the existing
  `VALID_ROUTE_STAGES` set using the same object-check + stage-check pattern.
- `templates/ukit/storage/config.json` — mirror the three keys into the `routing` block
  (~line 86-88), same shape as `routeSchema`.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | defaults carry all three stage keys at `off` | `buildDefaultRuntimeConfig().routing.{rigor,fastPath,escalation}.stage === 'off'` | none |
| 2 | unit (happy) | validator accepts each stage value per key | `validateRuntimeConfig` returns no `routing.*` errors for `stage` ∈ off/shadow/canary/default on each key | config object literal |
| 3 | edge (malformed input) | invalid stage value rejected per key | `stage: 'loud'` on `routing.fastPath` → error naming `routing.fastPath.stage` | config object literal |
| 4 | edge (absent/legacy) | absent keys stay valid | config with only `routing.routeSchema` (pre-C47 shape) → no errors | config object literal |
| 5 | edge (type boundary) | non-object stage key rejected | `routing.rigor: 'off'` (string not object) → error naming `routing.rigor` | config object literal |

## Test Files

- `tests/core/runtimeConfig.test.js` — add cases 1–5 (match existing `routing.routeSchema` test style, ~line 916).
- `tests/consistency/runtimeConfigParity.test.js` — extend only if it enumerates `routing` keys explicitly; otherwise no change (verify by reading it first).

## Verification Commands

```bash
yarn vitest run tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/core/runtimeConfigCompactDefault.test.js
```

Lint/typecheck: N/A — no `lint`/`typecheck` script exists in `package.json`.

## Acceptance Criteria

- [ ] All 5 test cases PASS.
- [ ] `templates/ukit/storage/config.json` `routing` block carries the 3 new keys at `off`.
- [ ] Unknown siblings under `routing.*` remain valid (no regression to additive-namespace rule).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: config keys `routing.rigor.stage`, `routing.fastPath.stage`,
  `routing.escalation.stage` (values ∈ `off|shadow|canary|default`, default `off`) —
  consumed by TASK-002/003/004 via `resolveRouteStage(config, key)`.

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
All three keys land in one task because `runtimeConfig.js` + `config.json` are single-file
surfaces — splitting would force artificial serialization. Stage *resolution* helpers are
NOT here; they ship with their first consumer (TASK-002 adds `resolveRouteStage`).

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
