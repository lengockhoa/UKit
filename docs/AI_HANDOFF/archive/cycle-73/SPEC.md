# SPEC — C73 data-foundation W3 G3 (DF-06/07 measurement/analytics)

> 2026-09-25. Canonical spec for cycle C73. Implements queued
> `queued/data-foundation/PLAN.md` §3 row W3 G3 (DF-06, DF-07) + §4–§6 gates,
> re-based onto main @ `f0be153a` (post-C72). The C54 DF stack already ships
> parsers, stream aggregates, digest and deterministic rebuild; C72 closed
> the W2 recorder/durability gate. This slice **audits, gap-closes, and
> proves** the measurement/analytics layer against the W3 gate — it is NOT a
> greenfield re-implementation. Analytics are read-only derived views:
> staged at `shadow`, rollback = drop the derived cache/index output (never
> the retained facts). MUST applies only to this slice.

## 1. Problem and evidence

W3 G3 requires: parsers over retained segments; a rebuildable index or
stream aggregates; provenance/context/token/latency adapters; a
deterministic digest; and four exit-evidence proofs — (a) deterministic
rebuild vs canonical retained facts (byte-identical digest), (b) unknown
usage reported as an explicit UNKNOWN cohort, never silently 0, (c)
critical-path parallel test (parallel branches never summed) and cohort
denominators (every aggregate carries numerator/denominator/coverage),
(d) staged `shadow` promotion with rollback that drops the derived
cache/index without touching facts.

Inventory of what already exists on main (audit verified this cycle):

- `src/core/observability/analytics/summary.js` — `summarizeTrace(records)
  → TraceSummary`; pure, no IO/clock/randomness; causal critical path
  (parallel branches take max, never sum); percentile minimum-sample rule
  (null below n, never fabricated); `METRIC_VERSION='df-m1'`; resource
  totals null when no numeric value reported; `telemetry_complete=false`
  on any drop/gap/UNKNOWN.
- `src/core/observability/analytics/rebuild.js` — `rebuildIndex(root,opts)
  → { summaries, coverage, ok }`; streams `readSegments`, groups by
  `trace_id`, summaries sorted by trace_id; coverage carries records_read,
  untraced_records, corrupt/partial/quarantined/expired/degraded gap
  counters; writes nothing.
- `src/core/observability/analytics/digest.js` — `renderTraceDigest(summary,
  evidence) → string`; deterministic markdown, 8KB hard cap with explicit
  truncation marker, `unknown` rendering for null metrics, drill-down
  record_ids.
- `src/core/observability/analytics/fingerprints.js`,
  `opportunities.js` — deterministic structural fingerprints and
  opportunity ranking (W5 surface; read this cycle only as consumers of
  TraceSummary stability).
- `src/core/observability/adapters/{routeAdapter,decisionAdapter,
  contextAdapter,hookTelemetryAdapter,common}.js` — read-side transforms:
  decision receipt provenance (`applied` vs `shadow`, never conflated),
  context item usage (`potentially_unused`, never `wasted`), token
  `resource.source` ∈ PROVIDER/ESTIMATED/UNKNOWN (UNKNOWN → null value,
  never fabricated), latency `duration_ms` from owner timings.
- `src/core/observability/segments/readSegments.js` — the parser: sealed
  then active order, typed coverage gaps, `ok` flag.
- `scripts/bench/data-foundation.mjs --analytics` — end-to-end chain:
  corpus → recorder → segments → rebuildIndex → per-trace summaries.
- `tests/core/observability/{analytics,digest,adapters,baseline,
  schema}.test.js` — causal critical path, null-percentile rule, rebuild
  equivalence to direct analysis, corrupt-tail coverage gaps, UNKNOWN
  token stamping, corpus seed determinism.

Gaps the W3 audit surfaces (candidates; executor re-verifies each before
touching code):

- **G-a — No store-level deterministic digest.** Per-trace
  `renderTraceDigest` is proven byte-stable, but W3 exit evidence is a
  *store* digest: rebuild the same retained facts twice → byte-identical
  whole-store digest. No `storeDigest` artifact or hash exists today;
  `rebuildIndex` returns JS objects (key order deterministic, but no
  canonical serialization contract is asserted).
- **G-b — No explicit cohort denominator surface.** `coverage` counts
  exist, but no defined cohort projection (by scenario/cohort key such as
  operation family, model version, telemetry completeness) with explicit
  numerator/denominator per cohort — and no UNKNOWN cohort bucket for
  missing usage/model fields. Unknown usage is stamped UNKNOWN on records
  but never *aggregated into a named cohort*.
- **G-c — Analytics staging/rollback not bound to rollout seams.**
  `rollout.js` defines seams `recorder|projector|evaluation` only.
  Analytics is a derived reader with no declared seam or min stage; the
  W3 "staged `shadow`" + "rollback derived cache/index" requirement has
  no documented or tested contract (no derived-index write exists — so
  rollback must be proven as *structural*: read-only, nothing to drop,
  facts untouched — or an explicit derived-cache path + invalidate test).
- **G-d — Adapter→analytics provenance chain unproven end-to-end.**
  Adapters are unit-tested in isolation and `rebuildIndex` is tested over
  recorder-written corpus; no test proves owner rows → adapter → emit →
  segments → rebuild → digest preserves provenance (`applied:false`
  receipts stay non-applied; `potentially_unused` context items; UNKNOWN
  token source) all the way through.

## 2. Goals (G3-FR)

- **G3-FR01 Parser contract.** `readSegments(root,opts)` is the only
  canonical-fact reader analytics uses; order = sealed-asc then active;
  coverage gaps are typed (`corrupt_line`, `partial_tail`,
  `quarantined`, `expired`, `degraded`) and surface in every downstream
  denominator — never silently filtered.
- **G3-FR02 Rebuildable derived index.** `rebuildIndex` derives
  `TraceSummary[]` solely from retained facts, writes nothing, and is
  byte-deterministic: two rebuilds over the same store produce identical
  `JSON.stringify` of `{summaries, coverage}`. Canonical serialization =
  stable key order + sorted trace order (assert by test; do not change
  implementation unless audit finds nondeterminism).
- **G3-FR03 Store digest.** New pure module
  `src/core/observability/analytics/storeDigest.js`:
  `renderStoreDigest(rebuildResult, opts?) → string` — deterministic
  bounded markdown over the whole rebuild result: store header (records
  read, traces, coverage gaps) then per-trace lines (trace_id, metric
  fingerprints of the summary — NOT the 8KB per-trace digest) then cohort
  table. Truncation deterministic with explicit marker. Plus
  `digestStoreHash(rebuildResult) → sha256 hex` over a canonical
  serialization — the byte-identity proof artifact.
- **G3-FR04 UNKNOWN cohorts, denominators.** New pure module
  `src/core/observability/analytics/cohorts.js`:
  `cohortize(summaries) → cohortMap` where each cohort carries
  `{ key, count, denominators { records, traces }, aggregates, coverage
  }`. Cohort keys: `operation` family, `model_version`, `token_source`,
  `telemetry` (complete/incomplete). Any missing/unattributable field
  maps to key `UNKNOWN` — never dropped, never coerced to 0. A summary
  with no resource values contributes a `token_source=UNKNOWN` cohort
  row, not a zero-token row.
- **G3-FR05 Critical-path + denominator honesty.** Parallel branches
  never summed (existing `summarizeTrace` rule — regression-guarded);
  every aggregate in the store digest carries numerator/denominator and
  coverage so a reader can see missingness. Unknown ≠ 0: asserted at the
  cohort layer, not just per-record.
- **G3-FR06 Staged `shadow` + rollback.** Analytics is a derived reader
  bound to rollout semantics: effective at stage ≥ `shadow` (it reads
  facts the recorder seam writes at `shadow`), off below it. Implement
  as documented contract in `rollout.js` semantics — either a named
  `analytics` entry in seam tables OR explicit documentation that
  analytics inherits the `recorder` seam stage; choose during task and
  record in SPEC/contract doc, but the chosen binding MUST be tested.
  Rollback = invalidate/drop derived output (delete derived cache if one
  exists; `rebuildIndex` itself writes nothing) while retained segments
  remain byte-untouched — proven by hashing segment files before/after a
  rollback run.
- **G3-FR07 Adapter→analytics provenance chain.** End-to-end test:
  owner-shaped rows → adapters → `emit()` → `flush()` → `readSegments` →
  `rebuildIndex` → `renderStoreDigest` preserving receipt-vs-applied
  semantics, context provenance, UNKNOWN token source, and
  latency/critical-path causality.

## 3. Non-goals

No producer migration or recorder enablement (flag stays `off`; tests
drive the seam in-process); no `template_project/` hook edits; no
support-projector or evaluation-layer changes (W4/W5/W6); no SQLite or
binary derived index (stream aggregates are the W3 strategy; the
derived-DB decision stays deferred per queued PLAN §2 table); no
cross-platform durability claims; no version bump or publish; no
opportunity-detection changes (fingerprint/opportunity code is a
consumer — fix only if audit proves breakage in the W3 surface).

## 4. Deliverable shapes (frozen before tasks go `ready`)

| Artifact | Shape |
|---|---|
| `src/core/observability/analytics/storeDigest.js` (NEW) | `renderStoreDigest(rebuildResult, opts?) → string`; `digestStoreHash(rebuildResult) → hex`; pure, bounded, deterministic |
| `src/core/observability/analytics/cohorts.js` (NEW) | `cohortize(summaries) → Map<key,{count,denominators,aggregates,coverage}>`; UNKNOWN key for missing fields; pure |
| `src/core/observability/analytics/rebuild.js`, `summary.js`, `digest.js` | audit + additive gap fixes only; edits must trace to a failing test |
| `src/core/observability/rollout.js` | analytics stage binding — add seam entry or explicit docs + accessor; restrictive-only semantics preserved |
| `tests/core/observability/rebuild.test.js` (NEW) | byte-identical double rebuild, store-digest hash stability, cohort denominators + UNKNOWN buckets, truncated-tail coverage into digest |
| `tests/core/observability/chain.test.js` (NEW) | adapter→emit→segments→rebuild→storeDigest provenance end-to-end |
| `tests/consistency/w3Measurement.test.js` (NEW) | measurement-contract honesty: cited capabilities verbatim in `w0-df-capabilities.yaml`; no zero-loss/zero-cost claim; unknown stays unknown |
| `docs/AI_HANDOFF/inventory/w3-measurement-contract.md` (NEW) | digest format + cohort keys + denominator/unknown rules + analytics stage binding + rollback semantics + explicit unknowns |

## 5. Safety contract

Analytics code performs zero writes outside test tmpdirs: `rebuildIndex`,
`summarizeTrace`, `renderTraceDigest`, `renderStoreDigest`, `cohortize`,
`digestStoreHash` are pure/read-only — enforced by a source-scan test
(no `fs.write*`, `fs.mkdir*`, `fs.rm*` in `analytics/`). Rollback proof:
`sha256` of every file under the segment root is identical before and
after a derived-cache invalidation/digest render. Stage binding is
restrictive-only: malformed config resolves `off`; a bad value can never
promote analytics. Determinism: no `Date.now`/`Math.random`/unordered
`Map` iteration in rendered output paths — iteration order is sorted
keys only.

## 6. Acceptance

- G3-FR01..07 each covered by ≥1 green test or recorded artifact.
- Double rebuild over a recorder-written store produces byte-identical
  `digestStoreHash`; digest render is byte-stable across runs.
- A corpus trace with no provider usage yields `token_source=UNKNOWN`
  cohort with its own denominator — grep-proven, never `0`.
- Critical-path parallel test green: parallel child spans contribute
  max, not sum.
- Rollback test: segment-root file hashes unchanged after derived
  output dropped; facts untouched.
- `yarn vitest run tests/core/observability/ tests/consistency/` green;
  `yarn test` clean at wave boundary.
- Zero diffs in `template_project/`, `emit/`, `segments/`, `privacy/`,
  `support/`, `evaluation/` beyond audit-justified analytics/rollout
  edits.
- Reviewer verdict APPROVED / APPROVED-WITH-MINOR after fresh re-run.

## 7. Explicit unknowns (carried, not resolved)

- Provider-usage richness per engine (Claude Code/Codex/omp):
  `unknown` — UNKNOWN cohort is the honest bucket; capability matrix
  cells must not be upgraded by this cycle.
- Whether a persisted derived cache/index is ever warranted: `unknown`
  — W3 ships stream aggregates + in-memory digest; the SQLite/binary
  decision stays deferred behind a future benchmark gate.
- Analytics cost on stores at production scale: `unknown` — measured
  only on the seeded corpus this cycle; no throughput claim.
- Accuracy of `duration_ms`-based critical path when host clocks mix
  monotonic/wall sources across writers: `unknown` — summaries flag
  `telemetry_complete=false` on gaps; this cycle adds no clock model.
