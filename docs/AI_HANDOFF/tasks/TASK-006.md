# TASK-006 — M04.1 compact resumable run record (C10) + validation + freshness

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (M04.1 owner choice)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-012, FR-013, FR-014; §7 (C10)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create the template-native `resumable-run.mjs` runtime module: the versioned, bounded, redacted C10 record with schema validation, atomic serialized persistence under `.ukit/storage/runs/`, and source/index freshness + selective invalidation. Wiring lands in TASK-007.

## Target Files

- `template_project/.claude/ukit/runtime/resumable-run.mjs` (new) — `validateResumableRun`, `writeResumableRun` (fail-closed lock/journal, atomic tmp+rename), `readResumableRun` → `{status:'fresh'|'stale'|'invalid'|'absent', record}`, `invalidateResumableRun`; bounds: hypotheses ≤8, decisions ≤12, evidenceRefs ≤24, escalationHistory ≤8; `sourceSnapshot` = fingerprints not file copies; sync installed copy `.claude/ukit/runtime/resumable-run.mjs`.

## Progress

<!-- milestone entries appended by executor -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | write → read round-trip | `status:'fresh'`, record preserves route/workflow/nextAction/hypotheses | valid C10 record |
| 2 | unit (happy) | schema validation of a full record | `validateResumableRun` → `{valid:true}` | complete fixture |
| 3 | edge (boundary) | arrays over bound (9 hypotheses, 25 evidenceRefs) | validation errors naming the bound | oversized fixture |
| 4 | edge (freshness) | source/index fingerprint changed after persist | `status:'stale'` + only dependent plans/receipts invalidated, completed fresh receipts kept | changed fingerprint |
| 5 | edge (corrupt) | truncated/invalid JSON record | `status:'invalid'` + one concrete warning, no throw | corrupt file |
| 6 | edge (concurrency) | write under lock timeout | event journaled, never unlocked write; reconciled on next lock | contended lock fixture |
| 7 | edge (redaction) | record carrying prompt/secret-shaped field | `validateResumableRun` → `{valid:false}` naming the field; record NOT persisted | sensitive fixture |

## Test Files

- `tests/core/resumableRun.test.js` (new)

## Verification Commands

```bash
yarn test tests/core/resumableRun.test.js tests/consistency/installedMirrorSync.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] Record is bounded, redacted, atomic, dual-read tolerant.
- [ ] Freshness invalidation is selective; corrupt state degrades safely.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (consumes `continuity.resumableRun.stage` config)

## Interfaces

- Consumes: `withAsyncLock`/`LOCK_MAX_SLICE_MS` (`runtime/async-lock.mjs`); `config.continuity.resumableRun` (TASK-001).
- Produces: `validateResumableRun(record)→{valid,errors}`, `writeResumableRun(projectRoot,record)`, `readResumableRun(projectRoot,{taskId,sourceFingerprint})→{status,record}`, `invalidateResumableRun(projectRoot,taskId,codes)`, `RESUMABLE_RUN_SCHEMA_VERSION`, storage path `.ukit/storage/runs/<safeTaskId>.json`.

---

## Discussion

(chưa có comment)

---
