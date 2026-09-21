# TASK-006 — F-RC-2: hook-chain-runner exits after verdict

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §S6
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

In-proc `.mjs` chain steps run under `Promise.race`; on timeout the verdict is
emitted but the abandoned promise keeps live libuv requests, pinning the event
loop — the host waits the full registered 30–73s timeout per tool call. After
the verdict is written, the runner process must exit promptly.

## Target Files

- `templates/.claude/ukit/runtime/hook-chain-runner.mjs` — Promise.race step
  wrapper (:166-219), verdict emit paths (:565-635)

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | verdict emitted → process exits within a small bound (e.g. <2s) even when a step's promise never settles | process gone, verdict on stdout | step that hangs forever |
| 2 | edge | stdout verdict fully flushed before exit (no truncated JSON) | stdout parses as complete verdict JSON | slow/large verdict write |
| 3 | regression | timed-out in-proc step → host does NOT wait full registered timeout | RED before fix (process lingers), GREEN after | pinned-loop step |

## Test Files

- `tests/hooks/chainWiringModuleSteps.test.js` or `tests/hooks/hookChainRunner*.test.js` — extend nearest existing; else new `tests/hooks/hookChainRunnerExit.test.js`

## Verification Commands

```bash
yarn test tests/hooks/
node --check templates/.claude/ukit/runtime/hook-chain-runner.mjs
yarn test
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: (none)
- Produces: (none) — emit contract (verdict JSON on stdout) unchanged

---

## Discussion

(chưa có comment)

---

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (same-model permitted — human-approved Model-Tier Guard Override, cycle C43; task file carries no Executor Report, model taken from orchestrator assignment)
VERIFICATION_RERUN:
  command: yarn test tests/hooks/ && node --check templates/.claude/ukit/runtime/hook-chain-runner.mjs && yarn test
  result: hooks suite 52 files / 1010 tests PASS (incl. hookChainRunnerExit 3/3); node --check OK; full suite 3383 pass / 7 fail — all 7 in consistency/manifest checks on batch-level state (templateParity ×3 + hookWatchdogCoverage on 6 diverged mirror files across sibling lanes, c38NoFreezeMatrix on TASK-008's invalid templates/.codex/settings.json, docContracts/docRegistry on unclassified handoff docs); zero failures attributable to this diff
TEST_PLAN_COVERAGE: all-followed — 3/3 cases implemented; RED proven independently by reviewer: base-commit runner + pinned-loop step is SIGTERM'd at the 8s host timeout (signal=SIGTERM, status=null), matching the test's RED signal; post-fix exits 0 in ~1s
FINDINGS:
  critical: none
  important: none
  minor:
    - file: docs/AI_HANDOFF/tasks/TASK-006.md — no Executor Report section was appended (FR-013 header contract); evidence verified from diff + independent RED/GREEN rerun instead.
    - file: .claude/ukit/runtime/hook-chain-runner.mjs — live mirror is stale (byte-identical to base template, lacks flushAndExit); this repo's own hooks invoke it (.claude/settings.json:69), so the fix is inert here until the batch-level mirror sync. Task file's Target Files deliberately excludes the gitignored mirror; templateParity already red on 5 other files from sibling lanes — orchestrator-level sync, not this task's diff.
    - file: templates/.claude/ukit/runtime/hook-chain-runner.mjs:447 — UKIT_HOOK_FLUSH_EXIT_MS parses without a Number.isFinite guard; a non-numeric env value yields NaN → setTimeout(NaN) fires immediately → flush skipped → possible truncated verdict. Guard in a later touch.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: flushAndExit is correct — bounded flush (2s, unref'd timer), every emit path converted, exitCode semantics preserved via process.exitCode ?? 0, and ending stdout/stderr before exit also prevents an abandoned step's late writes from corrupting the verdict. Runner is only ever spawned (never imported), so top-level await is safe.

## Reviewer Verdict (round 2 — C43 batch 3)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (same-model permitted — human-approved Model-Tier Guard Override, PLAN.md §Model-Tier Guard Override; Executor Report stripped from task file by 3620f577, recovered from commit 15e33c93: EXECUTOR_TOOL omp, EXECUTOR_SUBAGENT Exec006, real RED output present)
VERIFICATION_RERUN:
  command: yarn vitest run tests/hooks/hookChainRunnerExit.test.js
  result: 3/3 PASS in 2.28s (each pinned-loop case ~1s vs 12s host-timeout SIGTERM pre-fix)
  command: node --check templates/.claude/ukit/runtime/hook-chain-runner.mjs
  result: exit 0
TEST_PLAN_COVERAGE: all-followed — 3/3 cases assert real behavior: (1) JSON-envelope pinned-loop exit asserts signal=null, status=0, elapsed<10s, failureKind='timeout', killed=true; (2) --emit-verdict pinned-loop exit; (3) 1MB verdict flush on both emit paths (full JSON parse + verbatim byte-length). RED evidence real (executor report + round-1 reviewer reproduced SIGTERM on base).
FINDINGS:
  critical: none
  important: none
  minor:
    - file: templates/.claude/ukit/runtime/hook-chain-runner.mjs:447 — UKIT_HOOK_FLUSH_EXIT_MS lacks a Number.isFinite guard; a non-numeric env value → NaN → setTimeout(NaN) fires ~immediately → flush skipped → possible truncated verdict (carried from round 1; env-var-only edge).
    - file: docs/AI_HANDOFF/tasks/TASK-006.md — Executor Report section absent from the file (removed by 3620f577 reset); recoverable from git history, so not blocking.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Independently confirmed round 1: every emit path (stdin-truncated deny :535, try-tail :631, catch :637) funnels through flushAndExit; no stray process.exit or 'exit' listeners in runner or its imports; verdict stays on stdout, diagnostics on stderr; process.exitCode ?? 0 preserves the exit-code contract; stream.end(cb) flush + bounded unref'd timer is correct, and ending the streams also blocks an abandoned step's late writes from corrupting the verdict. INDEX already reads approved_minor — unchanged.
