# TASK-228 — Telemetry emitters: audit `skillIds` + retriever lane JSONL

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §4 (FR-202), §9
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Emit the two signals phase-2 roll-ups consume: `skillIds` on every
route-audit entry, and per-retrieval lane telemetry JSONL from
`codeintel/retriever.js`.

## Target Files

- `.claude/ukit/index/route-task.mjs` — `buildRouteAuditEntry` gains `skillIds`.
- `templates/.claude/ukit/index/route-task.mjs` — byte-identical copy of the above.
- `src/core/codeintel/retriever.js` — append lane event to `.ukit/storage/cache/retriever-lanes.jsonl` after merge.

## Progress

(planner: executor appends milestone entries per `handoff.milestoneIntervalMin`)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | audit entry carries skillIds | entry JSON contains `skillIds:['code-review']` when activeSkills set | spawn/import standalone route-task.mjs |
| 2 | edge | empty skills → `skillIds:[]` | field present, empty array | route fixture w/o skills |
| 3 | regression | dedupe/fingerprint unchanged | same inputs → same requestKey/fingerprint as before (no skillIds in dedupe inputs) | compare vs pre-change key |
| 4 | unit | lane JSONL appended | after `retrieve()`, jsonl line has `lanes`, `mergedPaths`, `merge`, hashed `query` (64-hex, not raw) | tmp project + index fixtures |
| 5 | edge | telemetry failure non-fatal | unwritable cache dir → `retrieve()` still returns merged result | chmod 000 or stub fs |
| 6 | edge | early return / no lanes | retrieve returning empty → no jsonl write | missing-index project |

## Test Files

- `tests/handoff/cycle32/route-audit-skillids.test.mjs` — cases 1-3 (node --test).
- `tests/index/retrieverTelemetry.test.js` — cases 4-6 (vitest).

## Verification Commands

```bash
node --test tests/handoff/cycle32/route-audit-skillids.test.mjs
yarn test tests/index/retrieverTelemetry.test.js tests/consistency/cliAndMirrorSafety.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] `route-task.mjs` copies byte-identical (parity tests green).
- [ ] No raw query text persisted (sha256 only).
- [ ] `retrieve()` observable output unchanged; telemetry fire-and-forget.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`.
- Produces: audit entry field `skillIds: string[]` (SPEC §4a); jsonl line
  `{ts, query:<sha256>, mode, lanes:{<lane>:{hits,weightUsed,omitted?}}, mergedPaths:string[], merge}`
  at `.ukit/storage/cache/retriever-lanes.jsonl` (SPEC §4b) — consumed by TASK-229.

---

## Discussion

(chưa có comment)

---
