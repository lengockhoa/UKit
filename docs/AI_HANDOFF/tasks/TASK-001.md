# TASK-001 — Schema v1.1: additive envelope fields + new semantic names

- Status: `ready`
- Size: `M`
- Wave: `1`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR01, §7, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Extend the frozen C54 envelope additively (SCHEMA_VERSION stays 1): optional
`agent_id`, `project_instance_id`, `sampling:{policy_version,rate}` fields;
registry gains `memory.write`, `memory.retrieved`, `retrieval.query`,
`outcome.observed`, `anomaly.detected`, `telemetry.crashed` with
`introduced_version:'1.1'`. Allowlist accepts the new field names.

## Target Files

- `src/core/observability/schema/constants.js` — append optional fields to `ENVELOPE_FIELDS` (NOT `REQUIRED_ENVELOPE_FIELDS`).
- `src/core/observability/schema/validate.js` — validate optional field shapes (strings ≤128 chars; `sampling` object shape).
- `src/core/observability/schema/registry.js` — append 6 semantic names; each gets definition/unit/privacy_class/retention_hint/introduced_version:'1.1'/deprecated:null.
- `src/core/observability/schema/compatibility.js` — reader tolerance check for records carrying v1.1 fields.
- `src/core/observability/privacy/allowlist.js` — `ALLOWED_FIELDS` + payload allowlist entries for new semantic names (metadata-only fields: counts, kinds, opaque refs, verdict, detector, evidence_refs).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | record with `agent_id`+`project_instance_id`+`sampling` validates and round-trips through sanitizeObserved | `ok:true`; fields preserved | minimal valid record + optional fields |
| 2 | edge-malformed | unknown envelope field `bogus_field` | `ok:false` reject (unchanged behavior) | record + `bogus_field:'x'` |
| 3 | edge-boundary | `memory.write` emitted with privacy_class below registry floor (`internal`) | reject | floor is `sensitive` for memory.* names |
| 4 | unit | all 6 new names validate a well-formed payload | `ok:true` per name | corpus-shaped payloads per name |
| 5 | edge-empty | record without new optional fields | still validates (backward compat) | C54-shaped record |
| 6 | unit | `introduced_version` on every new entry is `'1.1'` | registry test asserts | registry object |

## Test Files

- `tests/core/observability/schema.test.js` — rows 1-6 (extend existing file).
- `tests/core/observability/compatibility.test.js` — v1.1-field record readable under v1 reader semantics.

## Verification Commands

```bash
npx vitest run tests/core/observability/schema.test.js tests/core/observability/compatibility.test.js tests/core/observability/privacy.test.js
npx vitest run tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; full observability suite green.
- [ ] No existing registry entry or envelope field renamed/removed (frozen rule).
- [ ] `semantic_name` allowlist emits for all 6 names; payloads metadata-only.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `validateSemanticRecord(record)`, `sanitizeObserved(record,opts)`, `SEMANTIC_REGISTRY`, `PRIVACY_CLASSES` — unchanged signatures.
- Produces: `SEMANTIC_REGISTRY['memory.write'|'memory.retrieved'|'retrieval.query'|'outcome.observed'|'anomaly.detected'|'telemetry.crashed']`; envelope fields `agent_id`,`project_instance_id`,`sampling` — relied on by TASK-006/007/008/011/013/014 emitters.

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Spec names `event_id`≡`record_id`, numeric importance≡enum — intentionally NOT aliased (frozen vocabulary); mapping lives in SPEC §14. `agent_id` source at emit sites: `UKIT_AGENT_ID` env or config `agent.id`.
#### 2026-09-26 · planner · validator-dismissal
`needs_breakdown` (5 target files > 3) dismissed: this is ONE atomic schema-freeze extension — envelope field, its validator, registry names, allowlist entries must land together; a half-schema state (name without allowlist, field without validator) fails validation at runtime and is worse than the file count.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
