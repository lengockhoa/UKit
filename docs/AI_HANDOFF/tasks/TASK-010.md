# TASK-010 — Provenance adapters over existing owners

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (W3)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF-FR07, DF-FR08, DF-FR09; §1; §8
- Supersedes: `(none)`
- Supersedes by: `(none)`

## Goal

Build read-only adapters that join safe metadata from existing owners — route audit (`src/diagnostics/routeOutcomes.js`), execution ledger, decision receipts (`src/decision/shadow.js` outputs), output history, retrieval lane — into the evidence graph without copying raw content, and emit `decision.made` observability records for the emitted stream.

## Target Files

- `src/core/observability/adapters/` (new dir) — `routeAdapter.js` (wraps `collectRouteOutcomes(projectRoot, { limitLedgers })` into safe refs), `decisionAdapter.js` (reads decision receipts → `decision.made` records, `applied=false` without acknowledgement), `contextAdapter.js` (selected/injected/referenced provenance; unreferenced = `potentially_unused` signal only) — ONE module target
- `tests/core/observability/adapters.test.js` (new)

## Progress

<!-- milestone entries per template format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | routed task joins safely | fixture route outcome + ledger row → adapter emits record with linked safe codes/timings/receipt refs; raw paths/content from source rows absent from output record | fixture rows |
| 2 | unit | decision receipt provenance | decision receipt with `acknowledged: true` → `decision.made` record `applied: true`; without acknowledgement → `applied: false` (selected ≠ applied) | fixture receipts |
| 3 | edge | raw content never crosses | fixture rows containing raw tee paths, free-text feedback, absolute paths → adapters drop/redact; zero such bytes in emitted records (serialized scan) | leak-corpus.json |
| 4 | edge | missing host model data | `model.*` record carries `resource.source: 'UNKNOWN'`; no fabricated tokens/spans; context item injected-not-referenced marked `potentially_unused` with evaluator caveat field, never `wasted: true` | fixture rows |
| 5 | regression | owners unaffected | existing `src/diagnostics` route/learning suites and decision suites stay green (adapters are read-only importers) | full targeted suites |

## Test Files

- `tests/core/observability/adapters.test.js` (new)

## Verification Commands

```bash
yarn vitest run tests/core/observability/adapters.test.js tests/core/observability/privacy.test.js
yarn vitest run tests/decision
yarn vitest run tests/core/routeOutcomes.test.js
```

(If `tests/core/routeOutcomes.test.js` is not the exact current route-outcomes suite path, resolve via `.cache/index/tests-map.json` for `src/diagnostics/routeOutcomes.js` and run that file.) Lint/typecheck: N/A.

## Acceptance Criteria

- [ ] Three adapters exist; every emitted record passes `sanitizeObserved` before returning.
- [ ] Provenance fields distinguish selected/injected/referenced and provider/estimated/unknown cost.
- [ ] No second completion gate, no default decision calls, no owner-file modifications.
- [ ] Existing owner suites green; tests PASS after RED.

## Dependencies

- TASK-003 (record validation), TASK-004 (sanitize gate), TASK-006 (records written into segments via recorder from TASK-007)

## Interfaces

- Consumes: `collectRouteOutcomes(projectRoot, { limitLedgers? })` (existing `src/diagnostics/routeOutcomes.js` export); `validateSemanticRecord` (TASK-003); `sanitizeObserved` (TASK-004); decision receipt file format from `src/decision/shadow.js` (read-only)
- Produces: `adaptRouteOutcomes(rows): records[]`, `adaptDecisionReceipts(receipts): records[]`, `adaptContextItems(items): records[]` (consumed by TASK-011 fingerprints, TASK-012 evaluation corpora, TASK-014 rollout shadow checks).

---

## Discussion

### 2026-09-24 · planner · unic-smart (devin/swe-2)
→ @executor: do NOT modify any file under `src/decision/`, `src/diagnostics/`, or `template_project/.claude/ukit/runtime/` — adapters are importers only. The decision receipt file location/format: read `src/decision/shadow.js` first and mirror its reader logic; if receipts are unavailable in a bare source repo (they're produced by the installed hook), tests use fixtures shaped per that module.

---

<!-- Phase 3 executor append `## Executor Report` below this separator. -->
