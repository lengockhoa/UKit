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
- 2026-09-24T00:43:53+0700 · milestone: green — C10 resumable-run module + tests · last-green: yarn test tests/core/resumableRun.test.js tests/consistency/installedMirrorSync.test.js (16/16 pass) · files: template_project/.claude/ukit/runtime/resumable-run.mjs, tests/core/resumableRun.test.js · drift: none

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

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:W2T006 (feature-implementer)
SUMMARY: Implemented template-native runtime/resumable-run.mjs — the versioned, bounded, redacted C10 record with validateResumableRun, writeResumableRun (fail-closed withAsyncLock + bounded JSONL journal, atomic tmp+rename, stage-gated on continuity.resumableRun.stage), readResumableRun (fresh|stale|invalid|absent + selective invalidation), invalidateResumableRun, RESUMABLE_RUN_SCHEMA_VERSION, safeTaskId, resumableRunPath. Installed-mirror sync is automatic: manifests/platform.full.yaml ships .claude/ukit/runtime as a directory item (ukit-runtime-scripts), verified by installedMirrorSync.test.js.
TEST_PLAN_FOLLOWED: task §Test Cases — all 7 cases covered (round-trip, schema validation, bounds, freshness/selective invalidation, corrupt, lock-timeout journal, redaction) plus absent/stage-off/boundary-reset/invalidate coverage.
FILES_CHANGED:
  - template_project/.claude/ukit/runtime/resumable-run.mjs: new module (validate/write/read/invalidate, journal reconcile, redaction via sensitive-value-scanner, fingerprints-only sourceSnapshot)
  - tests/core/resumableRun.test.js: new test file (12 tests)
TESTS_ADDED:
  - tests/core/resumableRun.test.js: validateResumableRun (3), write/read (4), freshness+invalidation (4), fail-closed lock discipline (1)
RED_OUTPUT: |
  $ yarn test tests/core/resumableRun.test.js
  FAIL  tests/core/resumableRun.test.js [ tests/core/resumableRun.test.js ]
  Error: Failed to load url ../../template_project/.claude/ukit/runtime/resumable-run.mjs
  (resolved id: ../../template_project/.claude/ukit/runtime/resumable-run.mjs) in
  /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-006/tests/core/resumableRun.test.js.
  Does the file exist?
   ❯ loadAndTransform ../../node_modules/vite/dist/node/chunks/dep-BK3b2jBa.js:51969:17
   Test Files  1 failed (1)
        Tests  no tests
VERIFICATION:
  command: yarn test tests/core/resumableRun.test.js tests/consistency/installedMirrorSync.test.js
  result: 16 pass / 0 fail / exit 0
  output_excerpt: |
     ✓ tests/core/resumableRun.test.js (12 tests) 170ms
     ✓ tests/consistency/installedMirrorSync.test.js (4 tests) 1528ms
       ✓ installed mirror sync tool > restores drifted mirror files — raw text and an unrendered token copy — and then reports clean 510ms
       ✓ installed mirror sync tool > compares settings.json section-wise: managed env keys are tolerated in either direction 364ms
       ✓ installed mirror sync tool > reports a mirror-only file instead of deleting it 360ms
     Test Files  2 passed (2)
          Tests  16 passed (16)
ISSUES: none — one mid-implementation fix: writeResumableRun now honors a caller-provided updatedAt so journal reconciliation ordering is deterministic (journaled newest-wins snapshots); invalidateResumableRun drains the journal inside its lock so invalidation applies to the newest known state.
HANDOFF_TO_REVIEWER: yes — STATUS DONE; per handoff protocol the reviewer is a separate session picking pending_review (INDEX.md update is the orchestrator's step, not the executor's).
NEXT: ready for review
```

---

---

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/core/resumableRun.test.js tests/consistency/installedMirrorSync.test.js
  result: 16 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — 7/7 rows: round-trip fresh, full-schema validation, 9-hypotheses/25-evidenceRefs bounds, changed-fingerprint stale + selective invalidation with receipts kept, corrupt JSON → invalid + one warning, lock-timeout journal + reconcile, promptText/secret-value redaction; plus absent/stage-off/boundary-reset/invalidate extras. RED_OUTPUT is real (module-not-found load failure pre-implementation).
FINDINGS:
  critical: none
  important: none
  minor:
    - file: template_project/.claude/ukit/runtime/resumable-run.mjs:~355 — `schemaVersion: record.schemaVersion ?? RESUMABLE_RUN_SCHEMA_VERSION` in `writeResumableRun` is unreachable: validation runs first and rejects a missing/non-integer schemaVersion, so the fallback can never fire. Harmless dead code; drop or keep as belt-and-braces.
    - file: template_project/.claude/ukit/runtime/resumable-run.mjs:~430 — a `stale` read returns the invalidated record but never persists it, so every subsequent read recomputes the same invalidation until a consumer re-writes. Idempotent and correct, but the wiring task (TASK-007) should persist the reconciled record to avoid repeated stale status.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Fail-closed discipline verified — busy lock journals (never writes unlocked), journal drains newest-wins inside the next lock, atomic tmp+rename with EXDEV fallback, stage-off refuses writes. Redaction covers forbidden key names (normalized) plus secret-shaped values via sensitive-value-scanner. Installed-mirror sync is automatic via manifests/platform.full.yaml `ukit-runtime-scripts` directory item (installedMirrorSync.test.js green). Executor model equals reviewer model — covered by Model-Tier Guard Override below.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: single-model harness (devin/swe-2 only); override approved by human 2026-09-23 for cycle C52
