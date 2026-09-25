# SPEC — C71 data-foundation W1 G1 (DF-02/03 semantics + privacy)

> 2026-09-25. Canonical spec for cycle C71. Implements queued
> `queued/data-foundation/PLAN.md` §3 row W1 G1 (DF-02, DF-03) + §4–§6 gates,
> re-based onto main @ `580f8e68` (post-C70). The DF runtime shipped in C54;
> C70 re-established the W0 evidence baseline (`inventory/w0-*`,
> `benchmark/w0-metric-definitions.md`, `tests/fixtures/observability/golden/cases.json`).
> This slice **audits, closes gaps on, and freezes** the semantic + privacy
> contract against the W1 gate — it is NOT a greenfield re-implementation.
> Flag stays off; no producer migration. MUST applies only to this slice.

## 1. Problem and evidence

W1 G1 requires: versioned event envelope + registries (reason codes, event
types), synthetic trace fixtures covering success/retry/crash/unknown, a
pre-persistence privacy classifier/redactor proven against a secret corpus,
and a compatibility validator. All of this exists on main from C54:

- `schemas/observability/v1/{envelope.schema.json,reason-codes.json}`
- `src/core/observability/schema/{constants.js,registry.js,validate.js}` —
  `SCHEMA_VERSION=1`, `RECORD_TYPES`, `PRIVACY_CLASSES`, `RESOURCE_SOURCES`,
  `SEMANTIC_REGISTRY`, `REASON_CODES`,
  `validateSemanticRecord(record, context) → ValidationResult`
- `src/core/observability/privacy/{allowlist.js,redaction.js,
  sanitizeObserved.js,sanitizeForSupport.js}` — `REDACTION_VERSION=
  'df-redact-3'`, `sanitizeObserved(record, options?)`,
  `sanitizeForSupport(record, options?) → {ok,record}|{ok:false,reason}`
- `tests/fixtures/observability/{corpus.json,leak-corpus.json,
  golden/cases.json}` — 9 golden cases (success×3, retry×3,
  gap-failure/dropped/unknown×3)
- `tests/core/observability/{schema,privacy}.test.js` — existing suites

What W1 G1 adds on top of C54 state: (a) an explicit **compatibility
validator** proving registry/code stability rules (no in-place meaning
change, additive-optional tolerated, incompatible major rejected); (b) a
golden-fixture conformance harness asserting success/retry/crash/unknown
traces round-trip validate + sanitize; (c) a **field-taxonomy → W0
capability-cell mapping** so every semantic field a producer could emit is
declared against `tested|observed|unsupported|unknown` host capability —
unknown cells stay `unknown`, never `0` or fabricated `observed`; (d) a leak
proof that runs `sanitizeObserved`→`sanitizeForSupport` over the full
`leak-corpus.json` and scans final serialized bytes.

## 2. Goals (G1-FR)

- **G1-FR01** Envelope/schema: `envelope.schema.json` + `constants.js`
  declare `schemaVersion`, `record_type`, `trace_id`/`span_id`/
  `parent_span_id`, `boot_id`/`writer_id`/`sequence`, `wall_time_utc`,
  `privacy_class`, `importance`, `payload`; unknown host fields remain
  explicitly `unknown` (`RESOURCE_SOURCES` includes `UNKNOWN`).
- **G1-FR02** Registries: `SEMANTIC_REGISTRY` + `REASON_CODES` +
  `reason-codes.json` carry definition, unit, introduced/deprecated
  lifecycle per entry; breaking semantic change requires a new major
  version — enforced by a validator/test, not convention.
- **G1-FR03** Synthetic fixtures: golden cases cover success, retry,
  crash/gap, unknown-host-usage; every case round-trips
  `validateSemanticRecord` and (for `expect.redacted`) `sanitizeObserved`.
- **G1-FR04** Privacy boundary: classifier/redactor runs before any
  persistence; zero `leak-corpus.json` secrets survive final serialized
  private or support output; `redaction_version` stamped; default-deny on
  unallowlisted payload fields; reasons never echo matched content.
- **G1-FR05** Capability-cell mapping: a field taxonomy maps each envelope
  field/registry producer onto `inventory/w0-df-capabilities.yaml` cells;
  every mapped cell value is drawn verbatim from the yaml — `unknown` stays
  `unknown`, `unsupported` stays `unsupported`, nothing is upgraded to
  `observed`/`tested` without a recorded probe.

## 3. Non-goals

No producer migration, no recorder/emit enablement, no flag or config
change, no new collector on hook hot paths, no support-folder projection
change, no real-user data in fixtures, no source→installed-mirror changes.
This cycle does not bump version or publish.

## 4. Deliverable shapes (frozen before tasks go `ready`)

| Artifact | Shape |
|---|---|
| `schemas/observability/v1/*.json` | additive-only edits; `schemaVersion` field present; no meaning change to existing keys |
| `src/core/observability/schema/registry.js` | `SEMANTIC_REGISTRY`, `REASON_CODES`; each entry: `definition`, `unit`, `introduced`, `deprecated`, `privacy_class` |
| `src/core/observability/schema/compatibility.js` (new) | `checkRegistryCompatibility(prev, next) → { ok, violations[] }`; `validateEnvelopeSchemaVersion(record) → { ok, reason? }` |
| `tests/core/observability/compatibility.test.js` (new) | version/registry lifecycle + golden-case round-trip |
| `tests/core/observability/privacy.test.js` | extended: full leak-corpus serialized-byte scan |
| `docs/AI_HANDOFF/inventory/w1-field-taxonomy.md` (new) | field → producer → capability-cell map; vocabulary = yaml cell values verbatim |
| `tests/consistency/w1Taxonomy.test.js` (new) | every mapped cell value ∈ {tested,observed,unsupported,unknown}; ≥N unknown cells preserved; no fabricated `tested` for claude-code/codex |

## 5. Privacy contract

Reuse `sanitizeForSupport`/`sanitizeObserved` conventions (drop-and-count,
salted-sha256, static reason codes) — no second redactor. Two boundaries:
observed gate (normalize + redact, `MAX_RECORD_BYTES 64KiB`) and support
gate (reject non-allowlisted, `MAX_SUPPORT_RECORD_BYTES 16KiB`). Leak
proof = run corpus through both gates, serialize output bytes, assert zero
forbidden substrings. A rejected record is a valid outcome (fail-closed),
not a failure — the test asserts either rejection or clean bytes, and that
rejections never echo secret content in `reason`.

## 6. Acceptance

- G1-FR01..05 each covered by ≥1 green test; `unknown` cells preserved
  verbatim in taxonomy + fixtures.
- `yarn vitest run tests/core/observability/` green; leak-corpus byte scan
  reports 0 leaks; `yarn test` clean at wave boundary.
- Zero changes to `src/core/observability/emit/`, `support/`, `segments/`,
  `analytics/`, `rollout.js`, runtimeConfig, flags, or producer call sites.
- Reviewer verdict APPROVED / APPROVED-WITH-MINOR after fresh re-run.

## 7. Explicit unknowns (carried, not resolved)

- `model-token-usage-events`, `prompt-cache-signal`: `unknown` on all three
  engines — taxonomy must carry `unknown`, fixtures must carry
  `RESOURCE_SOURCE: UNKNOWN` cases; no estimator back-fill.
- codex `tool-span-events`, `completion-event`, `hook-surface`:
  `unsupported` — taxonomy keeps the honest negative.
- network-FS durability: `unknown` (out of W1 scope; W2 concern).
