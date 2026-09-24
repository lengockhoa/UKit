# TASK-003 — Semantic schema, registry and validation

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (W0)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF-FR01, DF-FR02, DF-FR03; §7; §8
- Supersedes: `(none)`
- Supersedes by: `(none)`

## Goal

Implement the versioned semantic envelope validator, the frozen semantic-name + reason-code registry, and JSON schemas — the stable semantics everything downstream reads.

## Target Files

- `src/core/observability/schema/` (new dir) — `constants.js` (`SCHEMA_VERSION=1`, `ENVELOPE_FIELDS`, `PRIVACY_CLASSES`, `IMPORTANCE_LEVELS`), `registry.js` (semantic-name + reason-code registries per SPEC §7: definition, privacy class, retention hint, introduced version), `validate.js` (`validateSemanticRecord(record): { ok, errors }`) — ONE module target
- `schemas/observability/v1/` (new dir) — `envelope.schema.json` + `reason-codes.json` JSON-Schema mirrors — ONE schema target
- `tests/core/observability/schema.test.js` (new)

<!-- milestone entries per template format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | validates every corpus record | `validateSemanticRecord` returns `ok: true` for all `tests/fixtures/observability/corpus.json` records after fixture shapes normalized to SPEC §7 envelope | TASK-002 corpus |
| 2 | unit | registry uniqueness | no semantic name or reason code registered twice; each entry has definition, privacy class, introduced version | registry scan |
| 3 | edge | unknown optional field tolerated | record with extra `payload.vendor_hint` validates ok; unknown REQUIRED top-level field (`schema_version: 2`) rejected with error containing `unsupported schema version` | synthetic records |
| 4 | edge | malformed identity/chronology | duplicate writer sequence, orphan `parent_span_id`, `monotonic_ns` with wall-time-only causality claim → `ok: false` with concrete error strings; validator never invents causality | synthetic records |
| 5 | edge | empty/null record | `validateSemanticRecord(null)` and `validateSemanticRecord({})` → `ok: false`, errors non-empty, no throw | — |

## Test Files

- `tests/core/observability/schema.test.js` (new)

## Verification Commands

```bash
yarn vitest run tests/core/observability/schema.test.js
```

Lint/typecheck: N/A (no such script in package.json).

## Acceptance Criteria

- [ ] `validateSemanticRecord` exists with SPEC §8 signature; corpus round-trips green.
- [ ] Registry frozen for this cycle: adding a name later requires new entry (no in-place semantic change) — enforced by registry test asserting `introduced_version` present on every entry.
- [ ] Observed/derived/evaluated/decision layers distinguishable via `record_type` + `origin` fields; JSON schema mirror validates the same records as JS validator.
- [ ] Tests PASS after RED.

## Dependencies

- (none — reads TASK-002's corpus.json as data only, no import; same-wave file-disjoint)


## Interfaces

- Consumes: `tests/fixtures/observability/corpus.json` (TASK-002, data-only dependency — reads the file, does not import its code)
---

## Discussion

### 2026-09-24 · planner · unic-smart (devin/swe-2)
→ @executor: same-wave as TASK-002 but file-disjoint; if corpus fixture shapes need envelope normalization, normalize INSIDE the test (fixture stays planner-frozen) or coordinate via Discussion — do not edit `tests/fixtures/observability/corpus.json` (TASK-002 owns it).

---

<!-- Phase 3 executor append `## Executor Report` below this separator. -->
