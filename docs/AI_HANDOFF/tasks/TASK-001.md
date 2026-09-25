# TASK-001 — Semantic contract freeze: envelope/registries + compatibility validator + golden fixtures

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G1-FR01/02/03, §4
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the C54 semantic layer against W1 G1, close gaps additively, and add a
compatibility validator that enforces registry lifecycle rules (no in-place
meaning change, additive-optional tolerated, incompatible major rejected)
plus golden-fixture round-trip coverage for success/retry/crash/unknown.

## Target Files

- `schemas/observability/v1/envelope.schema.json` — additive-only gap fixes (audit `schemaVersion`, `deprecated` presence)
- `schemas/observability/v1/reason-codes.json` — additive-only gap fixes
- `src/core/observability/schema/constants.js` — audit/extend enums; no value removal or meaning change
- `src/core/observability/schema/registry.js` — audit `SEMANTIC_REGISTRY` + `REASON_CODES` entries for `definition`/`unit`/`introduced`/`deprecated`/`privacy_class` metadata; fill missing additively
- `src/core/observability/schema/validate.js` — extend `validateSemanticRecord` only if audit finds G1-FR01 gap
- `src/core/observability/schema/compatibility.js` — NEW
- `tests/core/observability/compatibility.test.js` — NEW
- `tests/core/observability/schema.test.js` — extend with golden-case round-trip
- `tests/fixtures/observability/golden/cases.json` — add cases for crash-gap/`UNKNOWN` resource/orphan-parent if absent

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `checkRegistryCompatibility` accepts additive optional entry | `{ ok: true, violations: [] }` when next adds a new reason code / optional field | synthetic prev/next registry objects |
| 2 | unit | `checkRegistryCompatibility` rejects in-place meaning change | `{ ok: false, violations: […meaning_changed…] }` when a reason code's `definition` or `unit` mutates without major bump | synthetic mutated registry |
| 3 | edge | `validateEnvelopeSchemaVersion` rejects incompatible major | `{ ok: false, reason }` for `schemaVersion: 99`; tolerates record with unknown optional field | envelope fixture w/ extra field |
| 4 | edge | orphan parent / wrong duration unit / duplicate writer sequence | validator marks malformed without inventing causality; no throw | crafted fixture |
| 5 | happy | golden cases round-trip | every `golden-*` case passes `validateSemanticRecord` + declared `expect` | `tests/fixtures/observability/golden/cases.json` |

## Test Files

- `tests/core/observability/compatibility.test.js` — cases 1–4
- `tests/core/observability/schema.test.js` — case 5 (extend existing)

## Verification Commands

```bash
yarn vitest run tests/core/observability/compatibility.test.js tests/core/observability/schema.test.js
yarn vitest run tests/core/observability/baseline.test.js
```

Lint/typecheck: N/A (no project scripts).

## Acceptance Criteria

- [ ] All §Test Cases PASS; RED output for new tests recorded in Executor Report.
- [ ] `SEMANTIC_REGISTRY`/`REASON_CODES` entries carry definition+unit+lifecycle metadata; no existing entry's meaning changed.
- [ ] Golden fixtures include success/retry/crash-gap/unknown-host-usage; `unknown` never rendered as 0.
- [ ] No diff outside Target Files (esp. none in `emit/`, `privacy/`, `support/`).
- [ ] Reviewer verdict APPROVED / APPROVED-WITH-MINOR.

## Dependencies

- (none) — wave 1

## Interfaces

- Consumes: existing `validateSemanticRecord(record, context) → { ok, errors? }` (src/core/observability/schema/validate.js:117); `SEMANTIC_REGISTRY`, `REASON_CODES` (registry.js:316,429); `SCHEMA_VERSION=1` (constants.js:526)
- Produces:
  - `checkRegistryCompatibility(prevRegistry, nextRegistry, options?) → { ok: boolean, violations: Array<{ code: string, key: string }> }` — `code` ∈ `meaning_changed | removed | deprecated_resurrected | major_required`; static codes only.
  - `validateEnvelopeSchemaVersion(record) → { ok: true } | { ok: false, reason: string }`
  - Frozen registry/taxonomy surface consumed by TASK-003's `w1-field-taxonomy.md`.

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Audit-first: most of the C54 semantic layer already satisfies G1-FR01/02;
new code is limited to `compatibility.js` + tests unless the audit finds a
real gap. Do not rename/reorder existing registry keys — additive only.
`golden/cases.json` already has 9 cases; only add crash-gap/orphan/
wrong-unit negatives if not already present.
