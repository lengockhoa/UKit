# TASK-007 — Memory + retrieval instrumentation (metadata-only emits)

- Status: `ready`
- Size: `M`
- Wave: `4`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR08, §6 Security
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Emit `memory.write` / `memory.retrieved` / `retrieval.query` records from
the real memory paths — recordStore/mutateMemory writes and
retrieval/storeV2Loader reads — carrying ONLY metadata: record counts,
kind buckets, opaque refs, result counts, durations. Content strings never
enter payloads (allowlist gates this).

## Target Files

- `src/core/memory/recordStore.js` — emit `memory.write` at durable-write completion (counts, record kind, opaque record ref via sha256 of id — never content).
- `src/core/memory/mutateMemory.js` — same emit at mutation commit (skip if recordStore already covers the write path — verify call graph first; emit once per persisted write, not per call).
- `src/core/memory/retrieval.js` — emit `retrieval.query` per query (candidate count, returned count, duration_ms, freshness buckets); emit `memory.retrieved` per returned record (kind + opaque ref only).
- `src/core/memory/storeV2Loader.js` — if retrieval delegates row loading here, emit at the load boundary instead (choose ONE emit point per event — no duplicates).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | v2 store write → exactly one `memory.write` record | emitted with counts+kind+opaque ref; no content strings in payload | in-memory recorder spy + tmp store |
| 2 | unit | retrieval query → one `retrieval.query` + N `memory.retrieved` | result counts match returned set | seeded store |
| 3 | edge-empty | query with zero hits | `retrieval.query` emitted with returned=0; no `memory.retrieved` | empty store |
| 4 | edge-privacy | record containing path/secret-like value | payload carries no raw value; sanitize passes; scan finds no secret substring in emitted JSON | fixture with planted `sk-...` |
| 5 | edge-disabled | stage off | zero records; hot path unchanged (no measurable emit cost) | off config |
| 6 | unit | emit failure inside recorder | write/read path unaffected (never-throw contract) | throwing writer stub |

## Test Files

- `tests/core/observability/memoryEmit.test.js` — NEW.

## Verification Commands

```bash
npx vitest run tests/core/observability/memoryEmit.test.js
npx vitest run tests/core/memory
npx vitest run tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; memory suite + observability suite green.
- [ ] Static check: emitted payloads contain no record text fields (asserted by scanning emitted JSON in test 4).
- [ ] No duplicate emits for one logical write/query.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (semantic names), TASK-005 (`getRecorder` for call sites)

## Interfaces

- Consumes: `getRecorder({projectRoot,config})` (TASK-005) → `recorder.emit(record)`; registry names from TASK-001.
- Produces: live `memory.*`/`retrieval.*` records in segments — consumed by analytics/anomalies/projection (downstream, no API change).

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Config access at these call sites: memory paths don't currently receive project config — use the same config-resolution pattern the emit layer expects (`resolveStage(config)`); if none is threaded, emit through `getRecorder` with the runtime config the CLI already loads, and degrade to no-op when config is absent (stage off). Keep emit O(1): build the record once, no JSON.stringify on hot path — recorder owns serialization.

#### 2026-09-26 · planner · validator-dismissal
`needs_breakdown` (4 target files > 3) dismissed: one emit-per-logical-event requires a single owner deciding between recordStore/mutateMemory and retrieval/storeV2Loader emit points; splitting write-side vs read-side across two tasks guarantees duplicate emits at the boundary.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
