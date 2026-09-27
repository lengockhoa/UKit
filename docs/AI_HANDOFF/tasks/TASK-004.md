# TASK-004 — Shared route resolver: end router split-brain (BL-006)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-004, §8 (`deriveRouteFields`), §14 (hook-path emission default)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

One resolver computes the rich route fields for both routers. Extract the derivation
logic currently inside `route-task.mjs`/`taskRouting.js` (`deriveRiskFloor` :319,
`deriveFastPath` :426, rigor/resumable/decision-shadow field construction in
`buildResolvedRouteFields` :518) into `route-resolver.mjs` (mirror) + `routeResolver.js`
(canonical). `route-task.mjs` and `taskRouting.js` consume it; `skill-router.sh`
imports the mirror via `pathToFileURL` (existing `cache-utils` pattern, :2827) and
writes the same fields to `skill-router-state.json` + route-audit entries — ending the
0-field split-brain (GTA §2 KEY FINDING).

## Target Files

- `src/index/routeResolver.js` (new canonical) + `template_project/.claude/ukit/index/route-resolver.mjs`
  (new parity-locked mirror, + installed `.claude/` copy via sync script) — the extracted
  derivation module; exports `deriveRouteFields(input)` plus the constants callers need.
- `template_project/.claude/ukit/index/route-task.mjs` (+ `.claude/` mirror) +
  `src/index/taskRouting.js` — replace inline copies with resolver imports (keep public
  export names via re-export — tests import `deriveRiskFloor` etc. from `route-task.mjs`;
  `WORKFLOW_POLICY_BY_MODE` untouched — TASK-007 owns it).
- `template_project/.claude/hooks/skill-router.sh` (+ `.claude/` mirror) — invoke the
  resolver via `pathToFileURL` (cache-utils pattern, :2827); merge `rigor`, `fastPath`,
  `riskFloor`, `resumable`, decision-shadow fields into `provisionalState`/`routeSummary`
  and the audit entry (extends TASK-002's `buildRouteAuditEntry` additively).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | M03 6-row corpus hook-vs-helper parity | RED before: hook state has no rigor/fastPath/riskFloor/resumable. GREEN: identical fields both paths on all 6 rows (color change, local guard, shared runtime, schema migration, auth, release) — zero divergence | corpus prompts per GAP M01 :138 |
| 2 | unit | `deriveRouteFields` high-risk signals | auth/schema-migration prompts → `riskFloor: high-risk` + reason codes; identical output imported from both `route-task.mjs` and `routeResolver.js` | fixture prompts |
| 3 | edge (empty input) | empty `promptText`/`commandText` | defaults (`rigor: null`, `fastPath: none`, `riskFloor: none`, `playbookId` n/a) identical on both paths | `""` input |
| 4 | edge (boundary) | fast-path eligibility boundary | `tiny-fix`/`local-fix` eligible per `FAST_PATH_MODES`; `shared-edit` not | mode sweep |
| 5 | edge (parity) | canonical↔mirror divergence guard | `routeResolverParity` test pins the mirrored export surface + literal contract blocks | both files on disk |

## Test Files

- `tests/index/routeResolver.test.js` (new) — cases 1-4.
- `tests/consistency/routeResolverParity.test.js` (new) — case 5.
- `tests/index/resolvedRouteContract.test.js`, `tests/index/taskRouting.test.js`,
  `tests/index/v3RouteCorpus.test.js` — must stay green (public API preserved via
  re-exports).

## Verification Commands

```bash
yarn test tests/index/routeResolver.test.js tests/consistency/routeResolverParity.test.js tests/index/resolvedRouteContract.test.js tests/index/taskRouting.test.js tests/index/v3RouteCorpus.test.js tests/index/routeCatalog.test.js
yarn test tests/consistency/executionContractSync.test.js tests/index/routeTaskAtomicWrites.test.js tests/index/routeTaskRiskEscalation.test.js
node scripts/install/sync-installed-mirror.mjs --check
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED output pasted).
- [ ] Hook-path route state + audit carry rigor/fastPath/riskFloor/resumable/shadow
      fields — `grep` in `skill-router.sh` no longer returns 0 for these fields.
- [ ] Zero divergence on the M03 fixture both directions (hook→mirror, helper→canonical).
- [ ] Resolver adds <10ms inside `HOOK_DEADLINE_MS`; hook latency p95 growth <20% on
      the `hook-latency/*.jsonl` comparison (measure + report).
- [ ] Existing `route-task.mjs` exports unchanged (re-export pattern).
- [ ] `sync-installed-mirror --check` clean.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-002 (same `skill-router.sh`/`route-task.mjs` — sequential waves)

## Interfaces

- Consumes: TASK-002's `buildRouteAuditEntry` schema (additive field merge point).
- Produces: `deriveRouteFields({promptText, commandText, targetFile, intentMode,
  taskType, executionMode, riskSignals, config}) → { rigor, fastPath, riskFloor,
  resumable, escalationTriggers, decisionShadow }` (exact signature set in executor's
  extraction — both twins export identical names); resolver state fields consumed by
  TASK-007's `playbookId` emission and TASK-008's `fastPath` assertion.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
Depends on TASK-002 (same files). The resolver must stay pure/deterministic — no IO
beyond config reads; registry IO (playbookId) belongs to TASK-007's registry module
per SPEC §8 separation. Keep `route-task.mjs`'s exported names via re-export so
`tests/index/*` and Codex instruction path don't break. The hook-path budget is the
real risk: measure `hook-latency/*.jsonl` before/after and report p95 — if >20%
growth, look for redundant catalog re-reads before shipping.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

---
