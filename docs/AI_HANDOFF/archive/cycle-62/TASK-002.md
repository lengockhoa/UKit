# TASK-002 — end-to-end matrix: install/update/uninstall, corrupt DB, concurrent write, invalidation, offline, hook budget

- Status: `pending_review`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-006, §10, §11
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Prove the memory stack end-to-end on the real artifact: fresh
install/update/uninstall lifecycle, corrupt DB handling, concurrent
writers, cache invalidation, offline decision fallback, and hook-budget
degrade — across the shared path used by Claude/Codex/omp on Node >=20.
Test files only; no src edits (disjoint from TASK-001).

## Target Files

- `tests/integration/memoryE2e.test.js` (new) — lifecycle + fault matrix
- `tests/cli/installCommand.test.js` (extend) — install leaves memory store functional
- `tests/cli/uninstall.test.js` (extend) — user memory data preserved
- `tests/integration/packageArtifact.test.js` (extend) — packed artifact contains memory modules + mirrors
- `tests/hooks/sessionEpisodeHook.test.js` (extend) — hook budget abort degrades typed, secret/owner gate intact

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | fresh install → memory write + recall | record persisted + recalled | tmp project, `ukit install` |
| 2 | happy | update over existing install | store preserved, records intact | v2 fixture store + update |
| 3 | edge | uninstall | `.ukit/storage/memory/` user data preserved; no owner file deletion | installed fixture |
| 4 | edge | corrupt v2 JSON | typed `corrupt` loader state; file NOT overwritten; not trusted-empty | malformed store file |
| 5 | edge | two concurrent writers | no lost update (RMW/backup path) | parallel mutateMemory calls |
| 6 | edge | file change between recalls | stale label / cache-key bust | evidence file modified |
| 7 | edge | offline decision (no gateway) | deterministic fallback, bounded latency, no hang | gateway unreachable |
| 8 | edge | hook deadline exceeded | typed degrade; secret/owner gate still enforced | budget-exceeding fixture |
| 9 | regression | `npm pack` artifact | memory src modules + `.mjs` mirrors present in tarball | `npm pack --dry-run --json` |

## Test Files

- `tests/integration/memoryE2e.test.js` (new)
- `tests/cli/installCommand.test.js`, `tests/cli/uninstall.test.js`, `tests/integration/packageArtifact.test.js`, `tests/hooks/sessionEpisodeHook.test.js` (extend)

## Verification Commands

```bash
yarn vitest run tests/integration/memoryE2e.test.js
yarn vitest run tests/cli/installCommand.test.js tests/cli/uninstall.test.js
yarn vitest run tests/integration/packageArtifact.test.js tests/hooks/sessionEpisodeHook.test.js
npm pack --dry-run --json
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Matrix covers install/update/uninstall, corrupt DB, concurrent write, cache invalidation, offline decision, hook budget.
- [ ] No user DB/owner file deletion; hook abort degrades without bypassing secret/owner protection.

## Dependencies

- (none) — runs wave 1 parallel with TASK-001; flag-behavior e2e cases are covered by TASK-001/004 tests, not here.

## Interfaces

- Consumes: existing `loadRecords` typed loader states (`disabled|corrupt|empty|ok`), `mutateMemory` RMW contract, `storeBackup` restore path, install/uninstall CLI entry points.
- Produces: e2e evidence for G6; no new APIs.

---

## Discussion

(chưa có comment)

---

## Executor Report

- STATUS: DONE — all 9 §Test Cases covered and passing; changes UNCOMMITTED in `.worktrees/task-002`.
- FILES: `tests/integration/memoryE2e.test.js` (new, 10 tests); extended `tests/cli/installCommand.test.js` (+1), `tests/cli/uninstall.test.js` (+1), `tests/integration/packageArtifact.test.js` (+1 test + ceiling notes), `tests/hooks/sessionEpisodeHook.test.js` (+3).
- COVERAGE: case 1 fresh install→write/recall via real `runInstallPipeline`+`mutateMemory`; case 2 reinstall preserves store bytes; case 3 real `uninstallUkit` preserves `.ukit/storage/memory/` + `PROJECT_IMPORTANT.md`; case 4 corrupt doc → typed `corrupt`, bytes untouched, write fails `corrupt` (no trusted-empty); case 5 in-process + cross-process concurrent writers, zero lost updates; case 6 file-evidence fingerprint change → `stale`/`file-changed`; case 7 offline decision → `unavailable`/`transport-error` (real refused port) and `timeout`/`deadline-exceeded` (hanging transport), bounded; case 8 secret write → `rejected`/`secret-detected`, labels only; case 9 tarball ships memory src modules + `.mjs` mirrors + `session-episode.sh`.
- VERIFY: `yarn vitest run tests/integration/memoryE2e.test.js` 10/10; `installCommand`+`uninstall` 19/19; `packageArtifact`+`sessionEpisodeHook` 20/20; `npm pack --dry-run --json` OK (615 files).
- NOTE: pre-existing artifact ceilings breached on the merged tree (packed 2,557,701 > 2,492,000; unpacked 8,263,714 > 8,024,000) — raised once each to measured + ~1% headroom per repo convention, with C62 notes. Not caused by this task's test-only change.

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL: not recorded on task file — standing Model-Tier Guard Override applies (PLAN.md §Model-Tier Guard Override, OVERRIDE_APPROVED_BY: human, 2026-09-25; single-model host, executor = devin/swe-2).
- VERIFICATION_RERUN: PASS — memoryE2e 10/10; installCommand+uninstall 19/19; packageArtifact+sessionEpisodeHook 20/20 (reviewer-run, this tree).
- FINDINGS:
  - Matrix covers all 9 §Test Cases incl. cross-process concurrent writers, corrupt-doc bytes-untouched, real refused-port + hanging-transport offline cases, and tarball mirror check. Real runInstallPipeline/uninstallUkit used — no mocks of the surface under test.
  - Ceiling raises scrutinized: packed 2,492,000→2,583,000 (measured 2,557,701, +0.99% headroom); unpacked 8,024,000→8,346,000 (measured 8,263,714, +1.00%). Growth consistent with the memory/decision src wave in this diff, not this task's test-only change; single raise per ceiling with measured justification + C62 comments matches repo convention. Minor: ~1% headroom is tight — next src wave will likely trip both ceilings again; acceptable since each raise forces measured re-justification.
  - Minor: EXECUTOR_MODEL field absent from task header (covered by override, but should be stamped for audit trail).
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C62 precedent). Reviewer independently re-ran Verification Commands.
