# TASK-001 — Deterministic rebuild + store digest + cohort denominators

- Status: `pending_review`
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

## Executor Report

EXECUTOR_MODEL: devin/swe-2

RED (pasted):

```
FAIL  tests/core/observability/rebuild.test.js
Error: Failed to load url ../../../src/core/observability/analytics/storeDigest.js
(resolved id: ../../../src/core/observability/analytics/storeDigest.js) —
Does the file exist?   0 tests collected, suite failed to load.
```

GREEN: `tests/core/observability/rebuild.test.js` — 6/6 pass:
byte-identical `digestStoreHash` over recorder-written corpus (case 1 +
input-order-shuffle canonicalization), `token_source=UNKNOWN` cohort with
records/traces denominators and null resource_total (case 2), truncated
tail + corrupt line + checksum-mismatch quarantine surfacing in digest
gap counters and cohort coverage.open_spans (case 3), deterministic +
capped render with explicit `[truncated: store digest exceeded byte cap]`
marker (case 4), untraced records counted as `untraced_records=3` and
never grouped into a phantom trace/cohort (case 6). Case 5 (parallel
critical path → max, never sum) audited: already GREEN in
`analytics.test.js` ("parallel branches take the max, never the sum") —
recorded, no manufactured RED; store-level causal path flows through
`cohort.aggregates.critical_path_max`.

Implementation: `analytics/storeDigest.js` (`renderStoreDigest`,
`digestStoreHash`, `STORE_DIGEST_MAX_BYTES=16KB`, stable-key canonical
serialization + sha256, trace order sorted by trace_id) and
`analytics/cohorts.js` (`cohortize` → Map sorted by key; keys
`operation=…|model_version=…|token_source=…|telemetry=…`; missing fields
→ `UNKNOWN`; sorted-unique sources `'+'`-joined for mixed). Both pure —
only `node:crypto` import, zero fs calls. `rebuild.js` unchanged: audit
found no nondeterminism gap (summaries already sorted by trace_id;
coverage already carries untraced/corrupt/partial/quarantined counters);
no edits without a failing test.

Verification: `rebuild.test.js` 6/6; `analytics.test.js` +
`digest.test.js` 10/10; `tests/core/observability/` 382/383 — the single
failure (`rollout.test.js` docs:render:check parity) reproduces
byte-identical on clean main (pre-existing environmental failure,
unrelated to this slice). `node scripts/bench/data-foundation.mjs
--analytics` green. Work left UNCOMMITTED per contract.

Frozen signatures (TASK-002/TASK-003 depend): `renderStoreDigest
(rebuildResult, opts?) → string`; `digestStoreHash(rebuildResult) → hex`;
`cohortize(summaries) → Map`.

## Reviewer Verdict

REVIEWER_MODEL: devin/swe-2 — EXECUTOR_MODEL match (Override: same-model review recorded; reviewed with fresh-eyes pass anyway).

Verdict: APPROVED-WITH-MINOR

Findings:
- Determinism is honest: `digestStoreHash` canonicalizes via stable key-sorted stringify + trace_id sort; test 1 proves byte-identity by sha256 hex equality over a recorder-written corpus plus JSON.stringify equality of summaries — not shape equality. Verified: rebuild.test.js 6/6 GREEN re-run.
- UNKNOWN never rendered as 0: `token_source=UNKNOWN` cohort carries real denominators (records>0, traces≥1); `resource_total`/`critical_path_max` stay `null` and render `unknown` via `fmtNum`, never coerced. Coverage gaps (corrupt_lines, partial_tail_bytes, quarantined, untraced_records) surface in digest head + cohort coverage.
- Pure/read-only: only `node:crypto` import, zero fs. rebuild.js untouched — audit found no nondeterminism gap, consistent with "no edit without failing test".
- Minor: cohort/trace sort uses `localeCompare` — deterministic within a runtime but ICU-locale dependent across environments; consider `String` comparison if cross-runtime byte-identity is ever required. Minor: byte-cap truncation may split a surrogate pair (cosmetic only, output stays bounded + marked).
- Non-blocking note: `tests/core/observability/` shows 1 failure (`rollout.test.js` docs:render:check parity) — owned by TASK-002's rollout.js seam, outside this diff's acceptance surface; TASK-001 target files all pass.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C72 precedent). Reviewer independently re-ran Verification Commands.
