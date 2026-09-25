# TASK-001 — Deterministic rebuild + store digest + cohort denominators

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G3-FR02, G3-FR03, G3-FR04, G3-FR05; §4
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Prove byte-identical deterministic rebuild over retained facts and add the
store-level digest + cohort denominator surface W3 requires: canonical
serialization + sha256 store digest, cohort projection with an explicit
`UNKNOWN` key for missing usage/model fields, and coverage gaps flowing
into every denominator.

## Target Files

- `src/core/observability/analytics/storeDigest.js` — NEW:
  `renderStoreDigest(rebuildResult, opts?) → string` (bounded markdown,
  deterministic, explicit truncation marker); `digestStoreHash(rebuildResult)
  → sha256 hex` over canonical serialization (stable key order + sorted
  trace order).
- `src/core/observability/analytics/cohorts.js` — NEW:
  `cohortize(summaries) → Map<key, {key, count, denominators{records,traces},
  aggregates, coverage}>`; cohort keys = operation family, model_version,
  token_source, telemetry(complete|incomplete); missing/unattributable →
  `UNKNOWN`.
- `src/core/observability/analytics/rebuild.js` — audit + additive gap
  fixes ONLY; every edit must trace to a failing test.
- `tests/core/observability/rebuild.test.js` — NEW.
- `tests/core/observability/analytics.test.js` — extend ONLY on confirmed
  gap.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | recorder-written corpus store → two `rebuildIndex` runs → `digestStoreHash` byte-identical | two hex strings equal; summaries/coverage `JSON.stringify` equal | corpus emitted via `createRecorder` into tmp segment root |
| 2 | edge | trace with no provider usage → `token_source=UNKNOWN` cohort exists with denominators | cohort map contains key with `UNKNOWN`; count≥1; denominator records>0; no `0`-valued token aggregate row | corpus `gap`/unknown-usage trace |
| 3 | edge | truncated tail + quarantined sealed segment → coverage gaps in cohort denominators and store digest | digest contains gap counters; cohort `coverage` shows non-zero gap counts; ok flag false | crafted store: append corrupt bytes to active.jsonl; corrupt sealed file |
| 4 | edge | `renderStoreDigest` deterministic + bounded | two renders byte-identical; output ≤ cap; overflow shows explicit truncation marker | oversized synthetic rebuildResult |
| 5 | regression | parallel child spans contribute max not sum at store level | critical_path_ms == parent causal path (audit: expect existing GREEN — record if already passing) | span fixtures parallel branches |
| 6 | edge | untraced records counted, never grouped into a phantom cohort | `untraced_records` > 0 in coverage; no trace named ''/undefined in digest | records lacking trace_id |

## Test Files

- `tests/core/observability/rebuild.test.js` — cases 1,2,3,4,6
- `tests/core/observability/analytics.test.js` — case 5 only if audit finds gap

## Verification Commands

```bash
yarn vitest run tests/core/observability/rebuild.test.js
yarn vitest run tests/core/observability/analytics.test.js tests/core/observability/digest.test.js
yarn vitest run tests/core/observability/
```

## Acceptance Criteria

- [ ] All Test Cases pass; byte-identity proven by hash equality, not shape equality.
- [ ] `UNKNOWN` cohort proven present with denominator when usage absent.
- [ ] No regression in `tests/core/observability/`.
- [ ] `analytics/` files carry no write-path fs calls (pure/read-only).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `rebuildIndex(root,opts) → {summaries, coverage, ok}` (analytics/rebuild.js); `summarizeTrace(records) → TraceSummary`; `createRecorder` (emit/recorder.js); `readSegments` (segments/readSegments.js)
- Produces: `renderStoreDigest(rebuildResult, opts?) → string`; `digestStoreHash(rebuildResult) → hex`; `cohortize(summaries) → Map` — TASK-002 chain test and TASK-003 contract doc rely on these exact signatures.

---

## Discussion

(chưa có comment)
