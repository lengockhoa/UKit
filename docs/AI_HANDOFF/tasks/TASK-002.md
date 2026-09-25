# TASK-002 — end-to-end matrix: install/update/uninstall, corrupt DB, concurrent write, invalidation, offline, hook budget

- Status: `ready`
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
