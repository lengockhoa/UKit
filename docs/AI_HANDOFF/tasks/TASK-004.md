# TASK-004 — Stage-key shadow rollout: shipped config flip + rollback doc

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005; §7; §13; §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Roll `routing.rigor.stage`, `routing.fastPath.stage`, `routing.escalation.stage`
from `off` to `shadow` in the shipped config (and this repo's own install config),
keeping `routeSchema` at `off` and code defaults at `off`, and update the
named-keys table in MIGRATION_ROLLBACK.md.

## Target Files

- `template_project/ukit/storage/config.json` + `.ukit/storage/config.json` — set `routing.rigor.stage`, `routing.fastPath.stage`, `routing.escalation.stage` to `"shadow"`; `routeSchema.stage` stays `"off"`. `.ukit/storage/config.json` currently has NO `routing` block — add it with all four keys (routeSchema `off`, three at `shadow`) so the two files carry the same block.
- `docs/pstack/MIGRATION_ROLLBACK.md` — named-keys table: the three rows' default column → `"shadow"` (shipped), with a note that the code default remains `off` and rollback = `stage:"off"` or key removal.
- `tests/manifest/stageRollout.test.js` (new) — pins the rollout state.

## Progress

<!-- Executor appends milestone entries here per tasks/_TEMPLATE.md contract. -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | shipped config carries shadow | `template_project/ukit/storage/config.json` → `routing.{rigor,fastPath,escalation}.stage === 'shadow'` AND `routing.routeSchema.stage === 'off'` | real file |
| 2 | happy | repo's own config matches | `.ukit/storage/config.json` `routing` block deep-equals the shipped `routing` block | real file |
| 3 | happy | code defaults stay off | `buildDefaultRuntimeConfig().routing.{rigor,fastPath,escalation,routeSchema}.stage === 'off'` | `src/core/runtimeConfig.js` |
| 4 | happy | validator accepts the flipped config | `validateRuntimeConfig` on the shipped config → no `routing.*` errors | real file |
| 5 | edge (rollback) | deleting the `routing` block reverts to off | `readMergedRuntimeConfig`-equivalent merge of `{}` over defaults → all stages `off` (assert via `buildDefaultRuntimeConfig` merge or `resolveRouteStage(null, key) === 'off'`) | in-memory |
| 6 | edge (malformed) | `stage: 'loud'` in a user config | `resolveRouteStage` → `'off'`; `validateRuntimeConfig` reports the invalid value (existing behavior — regression-pinned here) | in-memory config object |

## Test Files

- `tests/manifest/stageRollout.test.js` — cases 1, 2, 4 (new file; path convention: manifest/settings targets → `tests/manifest/`).
- `tests/core/runtimeConfig.test.js` — cases 3, 5, 6 (extend existing file; tests-map selection for `src/core/runtimeConfig.js`).

## Verification Commands

```bash
yarn vitest run tests/manifest/stageRollout.test.js tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/consistency/configDocsSync.test.js tests/core/runtimeConfigCompactDefault.test.js
node -e "const c=require('./template_project/ukit/storage/config.json'); console.log(JSON.stringify(c.routing))"
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Both config files carry the same `routing` block: three keys `shadow`, `routeSchema` `off`.
- [ ] `buildDefaultRuntimeConfig()` unchanged (`off` everywhere) — rollback = delete key.
- [ ] `MIGRATION_ROLLBACK.md` named-keys table updated.
- [ ] Không regression ở suite liên quan (runtimeConfig*, parity, configDocsSync).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-003 (flipping to `shadow` before shadow suppresses Stop-gate enforcement would silently activate the `verification-evidence` demand — an accidental canary)

## Interfaces

- Consumes: `riskEscalation.stage` stamped by TASK-003 — the ledger must already skip enforcement on `stage:'shadow'` before these keys roll.
- Produces: `(none)` — config/docs only.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Rollout lever is the shipped config, not `buildDefaultRuntimeConfig` — code floor
stays `off` so deleting the key is a free rollback (SPEC §14). `routeSchema` is
deliberately excluded: C48 names rigor/fastPath/escalation; routeSchema is the
M01.1 additive-fields gate and a separate rollout decision. Verified during
planning: no existing test asserts shipped `routing.*` values
(runtimeConfigParity covers subagents/codeIntel; configDocsSync covers handoff;
runtimeConfigCompactDefault covers compact) — executor re-verifies via the
Verification Commands.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
