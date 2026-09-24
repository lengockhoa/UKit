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

- 2026-09-24T17:45:40 · milestone: adapters-green · last-green: adapters.test.js 9/9 + privacy 118/118 + decision 71/71 + routeOutcomes 6/6 · files: src/core/observability/adapters/common.js, src/core/observability/adapters/routeAdapter.js, src/core/observability/adapters/decisionAdapter.js, src/core/observability/adapters/contextAdapter.js, src/core/observability/privacy/allowlist.js, tests/core/observability/adapters.test.js · drift: allowlist.js — added missing envelope field `origin` (required for record_type 'decision' per DF-FR01/DF-FR02); REDACTION_VERSION bumped to df-redact-2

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

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec010-2
SUMMARY: Built read-only provenance adapters (route/decision/context) under src/core/observability/adapters/ that join safe metadata from route-audit+exec-ledger rows, decision receipts, and context items into sanitized semantic records. Every emitted record passes validateSemanticRecord + sanitizeObserved; decision.made records carry origin.experiment and applied=true only on host acknowledgement; missing host usage stays {value:null, source:'UNKNOWN'}; injected-not-referenced context items are marked potentially_unused with an evaluator caveat, never wasted.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases implemented (join safety, receipt provenance, leak-corpus scan, UNKNOWN resource/potentially_unused, read-only regression)
FILES_CHANGED:
  - src/core/observability/adapters/common.js: shared envelope fill + validate + sanitize emit helper
  - src/core/observability/adapters/routeAdapter.js: adaptRouteOutcomes(rows) → execution.* + model.* records
  - src/core/observability/adapters/decisionAdapter.js: adaptDecisionReceipts(receipts) → decision.made records
  - src/core/observability/adapters/contextAdapter.js: adaptContextItems(items) → context.item.injected records
  - src/core/observability/privacy/allowlist.js: added `origin` to ALLOWED_FIELDS (envelope field required by decision records); REDACTION_VERSION → df-redact-2
  - tests/core/observability/adapters.test.js: new, 9 tests
TESTS_ADDED:
  - tests/core/observability/adapters.test.js: routed task joins safely (x2), decision receipt provenance (x2), raw content never crosses (leak corpus), missing host model data (x3), read-only contract
RED_OUTPUT: |
  FAIL tests/core/observability/adapters.test.js
  Error: Failed to load url ../../../src/core/observability/adapters/routeAdapter.js ... Does the file exist?
  Test Files 1 failed (1) — module absent before implementation
VERIFICATION:
  command: yarn vitest run tests/core/observability/adapters.test.js tests/core/observability/privacy.test.js
  result: 127 pass / 0 fail
  output_excerpt: |
    ✓ tests/core/observability/adapters.test.js (9 tests) 14ms
    ✓ tests/core/observability/privacy.test.js (118 tests) 87ms
    Test Files  2 passed (2) — Tests 127 passed (127)
  command: yarn vitest run tests/decision
  result: 71 pass / 0 fail
  output_excerpt: |
    ✓ client/registry/statePacket/shadow/lease + 2 more — Test Files 7 passed (7), Tests 71 passed (71)
  command: yarn vitest run tests/core/routeOutcomes.test.js
  result: 6 pass / 0 fail
  output_excerpt: |
    ✓ tests/core/routeOutcomes.test.js (6 tests) 48ms — Test Files 1 passed (1)
ISSUES: none — note: allowlist.js was missing the `origin` envelope field (decision records could never survive sanitizeObserved); fixed in place per module's own bump rule, no owner files touched.
HANDOFF_TO_REVIEWER: yes — handoff mode, STATUS DONE
NEXT: ready for review
```

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2 (same as executor — host has one model; PLAN.md `## Model-Tier Guard Override` OVERRIDDEN_APPROVED_BY: human → executor model unverified — human confirm)
- EXECUTOR_MODEL: devin/swe-2
- VERIFICATION_RERUN: PASS — adapters.test.js 9/9 + privacy 118/118, tests/decision 71/71, routeOutcomes 6/6 (re-run by reviewer)
- FINDINGS:
  - critical: none
  - important: none
  - minor:
    1. `routeAdapter.js` — `telemetry_complete: isPlainObject(row.ledger)` is false for flat owner rows (ledger fields carried at top level) even though ledger data is present; normalized `ledger` is always a plain object so the check should key off whether the row actually carried ledger evidence, not `row.ledger` shape.
    2. `decisionAdapter.js` — `applied` is true when `acknowledged === true` even if `status` is a non-applied value (e.g. 'rejected'); edge case unlikely in real receipts but the two signals can disagree.
    3. `emitRecord` silently drops records failing validation/sanitize — by design per spec, but a dropped-record counter would aid debugging; non-blocking.
- NEXT_STATUS_FOR_INDEX: done

OVERRIDE_APPROVED_BY: human (2026-09-24) — single-model host; reviewer==executor unavoidable; see PLAN.md ## Model-Tier Guard Override
