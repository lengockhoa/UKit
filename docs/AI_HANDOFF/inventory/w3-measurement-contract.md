# W3 Measurement Contract — data-foundation G3 (C73)

This artifact is the W3 measurement contract. It records only what the
implementation and test suite actually prove: the store-digest format, the
cohort keys and UNKNOWN rule, the numerator/denominator/coverage contract,
the analytics stage binding as implemented, rollback semantics, and the
unknowns carried unchanged from SPEC §7.

Every claim below cites either an implemented symbol, a capability cell from
`w0-df-capabilities.yaml` (verbatim, never upgraded), or an exact test name
in the suite (`test: <file> :: <it/describe name>`). Nothing here resolves
an unknown the suite did not resolve.

## 1. Implemented artifacts

| Symbol | File | Role |
|---|---|---|
| `renderStoreDigest(rebuildResult, opts?) → string` | `src/core/observability/analytics/storeDigest.js` | bounded deterministic store-level markdown digest |
| `digestStoreHash(rebuildResult) → hex` | `src/core/observability/analytics/storeDigest.js` | sha256 over canonical serialization of `{ summaries, coverage, ok }` |
| `cohortize(summaries) → Map<key, cohort>` | `src/core/observability/analytics/cohorts.js` | honest cohort projection with UNKNOWN buckets |
| analytics seam binding | `src/core/observability/rollout.js` | `SEAM_NAMES` first-class `analytics` entry |

Evidence:
- test: tests/core/observability/rebuild.test.js :: two rebuilds over a recorder-written store produce a byte-identical digest hash
- test: tests/core/observability/rebuild.test.js :: digest hash is stable over canonical serialization (sorted traces, stable key order)

## 2. Store digest format

`renderStoreDigest` renders one bounded markdown document over the whole
`rebuildIndex` result: a store header (records read, traces, coverage gaps,
`ok` flag), one compact fingerprint line per trace, and a cohort table.
Contract (enforced in source and tested):

- Hard cap: output never exceeds `STORE_DIGEST_MAX_BYTES` (16 × 1024 bytes;
  `opts.maxBytes` overrides). Overflow truncates deterministically with an
  explicit marker — never silent.
- Deterministic: no clock, no randomness; trace order sorted by `trace_id`,
  cohort keys sorted.
- Row caps: at most 256 trace rows and 64 cohort rows per digest.
- Pure/read-only: the digest module performs no fs writes anywhere (SPEC §5).

Evidence:
- test: tests/core/observability/rebuild.test.js :: renders byte-identical output twice and stays bounded with an explicit truncation marker
- test: tests/core/observability/rebuild.test.js :: coverage gaps appear in the store digest and cohort denominators

## 3. Cohort keys + UNKNOWN rule

`cohortize` groups `TraceSummary` rows into cohorts keyed by four
components:

| Component | Source | Missing/unattributable → |
|---|---|---|
| `operation` | first root span's operation family | `UNKNOWN` |
| `model_version` | `summary.metric_version` | `UNKNOWN` |
| `token_source` | sorted unique `resource.sources` keys (`+`-joined when mixed) | `UNKNOWN` |
| `telemetry` | `complete` \| `incomplete` | — (always derivable) |

Rule: any missing or unattributable field maps to the literal key
`UNKNOWN` — never dropped, never coerced to 0. A trace with no provider
usage lands in a `token_source=UNKNOWN` cohort that still carries its own
denominator (records + traces), so unknown usage is visible, not silently 0.

Evidence:
- test: tests/core/observability/rebuild.test.js :: a trace with no provider usage lands in a token_source=UNKNOWN cohort with denominators, never a 0-token row
- test: tests/core/observability/adapters.test.js :: model.* record carries resource.source UNKNOWN, never fabricated

Capability cells carried verbatim (no upgrade this cycle):
- cell: model-token-usage-events.claude-code = unknown
- cell: model-token-usage-events.codex = unknown
- cell: model-token-usage-events.omp = unknown
- cell: prompt-cache-signal.claude-code = unknown
- cell: prompt-cache-signal.codex = unknown
- cell: prompt-cache-signal.omp = unknown
- cell: tool-span-events.omp = tested
- cell: completion-event.omp = tested
- cell: filesystem-guarantees.omp = tested

## 4. Numerator / denominator / coverage contract

Every aggregate a cohort reports is honest about its denominator:

- `denominators: { records, traces }` — every cohort carries the count of
  records and traces that produced it; aggregates are never rendered
  without them.
- `aggregates: { resource_total, resource_numeric, resource_unknown,
  critical_path_max, dropped_count, retries }` — `resource_unknown` counts
  values that could not be attributed; it is reported, not folded into a
  total.
- `coverage: { spans, open_spans, orphan_spans, duplicate_ends }` —
  structural gaps (open/orphan/duplicate spans) surface in every cohort.
- Untraced records are counted as `untracked_records` in the digest header
  and never fabricated into a phantom trace or cohort.
- Coverage gaps from rebuild (truncated tail, corrupt sealed segments,
  mixed schema versions) flow into both the digest header and cohort
  denominators.
- Critical path is causal: parallel child spans contribute max, never
  sum; sequential children accumulate via wall-clock extent.

Evidence:
- test: tests/core/observability/rebuild.test.js :: records lacking trace_id surface as untraced_records and never as a phantom trace or cohort
- test: tests/core/observability/rebuild.test.js :: coverage gaps appear in the store digest and cohort denominators
- test: tests/core/observability/analytics.test.js :: critical path is causal: parallel branches take the max, never the sum
- test: tests/core/observability/analytics.test.js :: missing/sampled data is flagged; percentiles and resource totals stay null, never fabricated

## 5. Analytics stage binding (as implemented)

The `analytics` seam is a first-class entry in
`src/core/observability/rollout.js`:

- `SEAM_NAMES = ['recorder', 'analytics', 'projector', 'evaluation']`
- `SEAM_MIN_STAGE.analytics = 'shadow'` — the seam resolves through the
  same `resolveSeamStages` / `resolveSeamConfig` / `killSwitch` machinery
  as the other seams.
- Restrictive-only semantics: an override can lower the analytics stage,
  never raise it above the global stage.
- Malformed values resolve `off` for that seam only — a bad value can
  never promote analytics.
- Below `shadow` the seam stays gated even while the recorder runs.

Evidence:
- test: tests/core/observability/rollout.test.js :: analytics seam: shadow+ effective, malformed off, override restrictive-only
- test: tests/core/observability/rollout.test.js :: resolves effective stage per seam: recorder+analytics@shadow, projector@canary, evaluation@default
- test: tests/core/observability/chain.test.js :: analytics seam stays gated below shadow even while recorder runs

## 6. Rollback semantics

Derived analytics — `rebuildIndex`, `renderStoreDigest`, `cohortize`,
`digestStoreHash` — write nothing. They are pure/read-only projections over
retained facts (SPEC §5). Rollback therefore means **deleting derived
output only**; canonical facts under the segment root are never touched.

Facts-untouched contract: `sha256` of every file under the segment root is
byte-identical before and after a digest render plus derived-output drop.
No file is created inside the segment root by analytics.

Evidence (segment-hash invariance proof):
- test: tests/core/observability/chain.test.js :: digest render + drop leaves segment-root file hashes byte-identical
- test: tests/core/observability/chain.test.js :: failing writer → typed degradation, chain never throws, digest still renders with gaps

## 7. Explicit unknowns (carried, not resolved)

These unknowns are carried verbatim from SPEC §7 — this cycle did not
resolve them and nothing above may be read as doing so:

- Provider-usage richness per engine (claude-code/codex/omp): `unknown` —
  the UNKNOWN cohort is the honest bucket; capability matrix cells
  `model-token-usage-events.*` stay `unknown` and were not upgraded.
- Whether a persisted derived cache/index is ever warranted: `unknown` —
  W3 ships stream aggregates + in-memory digest only; the SQLite/binary
  decision stays deferred behind a future benchmark gate.
- Analytics cost on stores at production scale: `unknown` — measured only
  on the seeded corpus this cycle; no throughput or cost claim is made.
- Accuracy of `duration_ms`-based critical path when host clocks mix
  monotonic/wall sources across writers: `unknown` — summaries flag
  `telemetry_complete=false` on gaps; this cycle adds no clock model.
