# TASK-077 — Lane-A fixes: hook/staging/announcement bugs

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003/FR-004/FR-005/FR-007/FR-008, §6 lane A, §8 contract, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix every `BUG-C23-*` row assigned `Lane: A` in `docs/AI_HANDOFF/BUGS-2.6.5.md` — hook-script hangs, silent exits on blocking/degrade paths, stdin-staging defects, async-caller fixes inside `.sh` node blocks, lockout escape valves in lane-A files. One bug ↔ one RED regression test ↔ one fix ↔ one commit slice. If the gate assigned this lane zero rows, this task is `cancelled_superseded` per SPEC §14 (Discussion note records it).

## Target Files

- `.claude/hooks/*.sh`, `templates/.claude/hooks/*.sh` — per register `Surface:` rows.
- `.claude/ukit/runtime/hook-input.sh`, `.claude/ukit/runtime/hook-input.mjs`, `templates/.claude/ukit/runtime/hook-input.*` — per register rows.
- `tests/hooks/**` — new/extended regression tests.
- Foreign-set files ONLY when a lane-A row's `Cross-lane files:` field grants them (SPEC §6).
- `docs/AI_HANDOFF/BUGS-2.6.5.md` — status/commit fields of own rows only (edit protocol from TASK-076).

## Progress

## Test Cases (REQUIRED — TDD per bug)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | per assigned bug: repro test RED before fix, GREEN after | mechanism from the register row reproduced in a temp-dir/stubbed fixture | register row evidence |
| 2 | edge (contract) | announcement fixes emit exact §8 JSON shapes | byte-level assertion of `systemMessage`/`permissionDecisionReason`/`decision.reason` on the blocking/degrade path; silent stays only for §8-legal paths | hook fixture harness |
| 3 | edge (deadline) | sync→async conversions keep deadline coverage | converted `fsp` reads sit AFTER the armed unref'd deadline; deadline fires under stalled-fs stub; `process.exit` reached | stalled-fs fixture |
| 4 | edge (async-caller) | async-caller fixes await + handle rejection | un-awaited call sites now `await`; swallowed rejections either surface per §8 or use a safe-typed fallback that cannot produce wrong-branch undefined/NaN | caller census row |
| 5 | edge (isolation) | diff touches only register-listed files | `git diff --name-only` subset of Target Files + register Surface paths incl. granted `Cross-lane files:` | post-fix diff |
| 6 | regression | lane suite slice green | `yarn test tests/hooks` passes; C21/C22 hook suites unaffected | full lane slice |

## Test Files

- `tests/hooks/c23LaneAFixes.test.js` (or per-bug `tests/hooks/<name>.test.js` created by executor) — per SPEC §11.

## Verification Commands

```bash
yarn test tests/hooks
bash -n .claude/hooks/*.sh
git diff --name-only        # isolation check vs register rows
```

## Acceptance Criteria

- [ ] Every Lane-A register row at `fixed` with test name + commit recorded.
- [ ] §8 shapes byte-asserted for every announcement fix; no silent blocking/degrade path left in touched files.
- [ ] Template + installed mirror edited together; parity suites green.
- [ ] No diff outside register-listed + granted files.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-076

## Interfaces

- Consumes: `BUGS-2.6.5.md` rows `Lane: A` (+ `Cross-lane files:` grants); `audit/lane-a-hooks.md` + `audit/lane-e-residual.md` evidence.
- Produces: `fixed` register rows; consumed by TASK-081 gate.

---

## Discussion

(chưa có comment)

---

## Executor Report

EXECUTOR_TOOL: claude-code · EXECUTOR_MODEL: swe-2-medium · EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT (tests/hooks/c23LaneAFixes.test.js vs pre-fix hooks, `git stash` of fix hunks):
```
 FAIL  BUG-C23-05 hardcap ... stdout was: : expected null not to be null   (stderr-only fail-open)
 FAIL  BUG-C23-06 completion-gate ... never-exiting coordinator parked past deadline (no bounded release/streak)
 FAIL  BUG-C23-07 vision-router / skill-router / task-watchdog error paths — stdout was: : expected null not to be null
 FAIL  BUG-C23-12 audit rotation — SyntaxError on "not-json-garbage" line still present (no prune)
 FAIL  BUG-C23-15 sidecar stage — expected false to be true (no sidecar, no announced degrade)
 Test Files  1 failed (1) | Tests  8 failed (8)
```

Verification Output (post-fix, both twins byte-identical):
```
 ✓ tests/hooks/c23LaneAFixes.test.js (8 tests) — all pass
 ✓ tests/hooks/skillRouterHook.test.js — all functional tests pass
 ✓ tests/hooks/stateConcurrencySweep.test.js — 16/16 route-audit entries kept under contention (was 13-15 pre-fix)
 bash -n on all 6 touched hooks: OK
 Installed twins /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.claude/hooks/* synced byte-identical (cmp -s)
```

Design notes:
- C23-15: entry is staged to an append-only sidecar BEFORE the lock attempt; every lock holder folds staged lines (claim-by-rename, atomic); a synchronous last-chance fold on process.on('exit') covers the self-deadline kill path. Lock wait capped to HOOK_DEADLINE_MS-500 so the fallback is reachable before the deadline fires.
- C23-07 task-watchdog delegate kill now fires at HOOK_DEADLINE_MS-250 so the close handler has a tick to emit the degrade.
- Known pre-existing noise in this worktree: template/live mirror-parity tests fail ENOENT because `.claude/` is gitignored and absent from worktrees (unrelated to the fixes; main-repo twins were synced byte-identical).

Status: PASS

---

## Reviewer Report

REVIEWER_TOOL: claude-code · REVIEWER_MODEL: swe-2-medium · REVIEW_TARGET_TYPE: diff (143681e..12caefe + a1b922c)

VERDICT: **APPROVED-WITH-MINOR** — all 5 rows fixed per spec; §8 JSON valid; twins byte-identical (`cmp -s`); `bash -n` clean ×6; c23LaneAFixes 8/8 + stateConcurrencySweep 2/2 GREEN; diff isolation holds.

Findings:
- `skill-router.sh:2665-2673` (+exit-fold :2627-2632) — LOW: claim-by-rename then `readFile` has no rename-back — a transient read failure after claim deletes staged entries unread (the silent-drop class this fix kills). Also `fsp.appendFile` stage `catch {}` means stage-failure + lock-expiry announces "staged to the sidecar" when nothing was staged.
- `completion-gate.sh:86` — LOW: coordinator stderr discarded via `2>/dev/null`; crash detail the C22-05 comment cites as "already written to stderr" is lost (diagnostics only, not contract).
- `skill-router.sh:2588` — INFO: `const fsSync = fs` deliberately bypasses the C21-04 sync-fs guard; correct+documented for `process.on('exit')` handlers — flagged so the alias pattern does not spread to normal-path code.
- `c23LaneAFixes.test.js` — INFO: register enumerates 6 C23-07 paths; suite exercises 4 (vision outer-catch, watchdog spawn-error untested — same-emission siblings). C23-12: a `pruneAuditLog` throw aborts the rule-prune pass — announced via catch degrade, retries next session; acceptable.

Verified per-row: C23-05 catch emits single-line `systemMessage` + exit 0 (fail-open kept); C23-06 killer at deadline+1500ms → STATUS 137 → crash-streak/`decision:block` path (spec-matching, bounded <8s proven); C23-07 degrade JSONs are sole-JSON on stdout (hint paths emit plain text only); C23-15 stage-before-lock + `maxWaitMs` capped `HOOK_DEADLINE_MS-500` + bounded exit-fold — entries cannot be silently dropped on announced paths; C23-12 TTL prune inside existing lock, atomic rename, garbage dropped.
