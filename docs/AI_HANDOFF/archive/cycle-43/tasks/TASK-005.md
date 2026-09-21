# TASK-005 — F-15: verifier-classification mismatch

- Status: `pending_review`
- Size: `S`
- Owner: `Exec005`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §S5
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

A user-approved broad suite (`vitest run` when the plan named `yarn test`)
records `scope='broad'`, but `evidenceSatisfied` demands
`targetedVerificationSucceeded` whenever routedCommands exist — Stop keeps
bouncing after a passing, explicitly-approved full suite. Honor
`explicitBroadRequested` in evidence evaluation.

## Target Files

- `templates/.claude/ukit/runtime/execution-ledger.mjs` — record path
  (:427-434,:560-565), evidenceSatisfied (:1443-1449)
- `templates/.claude/hooks/verification-guard.sh` — only if the flag originates
  there (:144-176); executor verifies

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | broad receipt + explicitBroadRequested → evidenceSatisfied true | satisfied | routedCommands present, broad pass recorded |
| 2 | edge | broad receipt WITHOUT explicitBroadRequested → still unsatisfied | not satisfied | same as above minus flag |
| 3 | regression | targeted receipt still satisfies as before | RED before fix (case 1), GREEN after; no regression on targeted | targeted pass recorded |

## Test Files

- `tests/hooks/executionLedger.test.js` — extend

## Verification Commands

```bash
yarn test tests/hooks/executionLedger.test.js
node --check templates/.claude/ukit/runtime/execution-ledger.mjs
yarn test tests/hooks/
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- TASK-003 (shares `templates/.claude/ukit/runtime/execution-ledger.mjs`)

## Interfaces

- Consumes: TASK-003's execution-ledger.mjs changes (same file, sequential)
- Produces: (none)

---

## Discussion

(chưa có comment)

---

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp (Oh My Pi)
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec005
SUMMARY: Threaded `explicitBroadRequested` into `evidenceSatisfied` per SPEC §S5
  option (a). The ledger now mirrors verification-guard.sh's
  `isExplicitBroadVerificationRequest` prompt-text detection (cross-referenced in
  both files) and derives the flag from `state.routingContext`
  (`lastExplicitUserPromptText`/`promptText`) — the only live source, since the
  route cache strips prompt text (route-task.mjs *ForCache deletes it).
  `evidenceSatisfied`'s third parameter changed from `routeSummary` to `state`
  (both call sites updated); when routedCommands exist, a passing scope='broad'
  receipt (`verificationSucceeded`) now satisfies verification-evidence iff the
  user explicitly requested/approved a broad suite. Targeted passes satisfy as
  before; broad passes without the flag still bounce. Covers claude + omp + codex
  — all three evaluate through the shared ledger with the same route-state shape.
TEST_PLAN_FOLLOWED: task §Test Cases — all 3 cases implemented.
FILES_CHANGED:
  - templates/.claude/ukit/runtime/execution-ledger.mjs: added
    isExplicitBroadVerificationRequest + explicitBroadVerificationRequested;
    evidenceSatisfied(evidence, ledger, state) accepts broad receipts when the
    flag is set; call sites at hasUnfinishedCompletion and evaluateCompletion
    pass `state`
  - templates/.claude/hooks/verification-guard.sh: comment-only — sync
    cross-reference at the flag's origin (no behavior change)
  - tests/hooks/executionLedger.test.js: new describe 'explicitly-approved broad
    verification satisfies the routed gate (F-15)' — 3 tests
TESTS_ADDED:
  - tests/hooks/executionLedger.test.js: broad pass + explicitBroadRequested →
    satisfied; broad pass without flag → unsatisfied; targeted pass → satisfied
RED_OUTPUT: |
  FAIL tests/hooks/executionLedger.test.js > explicitly-approved broad
  verification satisfies the routed gate (F-15) > a passing broad suite
  satisfies verification-evidence when the user asked for the full suite
  AssertionError: expected [ 'verification-evidence' ] to deeply equal []
  (1 failed | 23 passed — cases 2 and 3 pass pre-fix as expected)
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/hooks/executionLedger.test.js (worktree; vitest via main-repo node_modules — worktree has none installed)
  result: 24 pass / 0 fail
  command: node --check templates/.claude/ukit/runtime/execution-ledger.mjs
  result: OK (exit 0)
  command: bash -n templates/.claude/hooks/verification-guard.sh
  result: OK (exit 0)
  command: ../../node_modules/.bin/vitest run tests/hooks/ (full hooks suite)
  result: 971 pass / 20 fail — ALL 20 are environmental: worktree lacks the
    gitignored installed mirrors (.claude/, .omp/ live copies), so every
    "template and installed mirror byte-identical" / settings-parity test
    ENOENTs. Zero failures in execution-ledger-related files; matches the
    known worktree condition noted in the run constraints.
  output_excerpt: |
    ✓ tests/hooks/executionLedger.test.js (24 tests) 288ms
    Test Files 1 passed (1) — Tests 24 passed (24)
    Full hooks: Test Files 13 failed | 38 passed (51); Tests 20 failed | 971
    passed (991) — every failure is ENOENT on .claude//.omp/ installed mirrors
    (sessionEpisode, skillRouterHook, recordExecutionModule, ompHookBridge,
    chainWiring*, contextHardcapGate, contextWindowGuard, handoffResumeHook,
    hookChainConsolidation, sensitiveDataGuard*, chainSessionEnd,
    chainTimeoutSuffixes)
ISSUES: none — the 20 suite failures are missing installed mirrors in the
  worktree (gitignored install artifacts), not regressions; no ledger test
  regressed.
HANDOFF_TO_REVIEWER: yes — all 3 task test cases pass; spec §S5 contract met
  (passing explicitly-approved `vitest run`/`yarn test` satisfies Stop evidence
  when the plan named a targeted command).
NEXT: ready for review

## Progress

- 2026-09-21T21:48:00+07:00 · milestone: RED · last-green: none · files: tests/hooks/executionLedger.test.js · drift: none
- 2026-09-21T21:49:00+07:00 · milestone: GREEN · last-green: 24/24 executionLedger + node --check + bash -n; hooks suite 971/991 (20 environmental mirror-ENOENT) · files: templates/.claude/ukit/runtime/execution-ledger.mjs, templates/.claude/hooks/verification-guard.sh, tests/hooks/executionLedger.test.js · drift: none

---

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (same-model permitted via human-approved override, cycle C43)
VERIFICATION_RERUN:
  command: node_modules/.bin/vitest run tests/hooks/executionLedger.test.js
  result: 24 pass / 0 fail
  command: node --check templates/.claude/ukit/runtime/execution-ledger.mjs
  result: OK (exit 0)
  command: bash -n templates/.claude/hooks/verification-guard.sh
  result: OK (exit 0)
  command: node_modules/.bin/vitest run tests/hooks/
  result: 1010 pass / 0 fail (main repo — executor's 20 ENOENT failures confirmed worktree-only missing installed mirrors, environmental)
TEST_PLAN_COVERAGE: all-followed — 3/3 cases (broad+flag satisfied, broad w/o flag unsatisfied, targeted regression); RED_OUTPUT shows a real assertion failure
FINDINGS:
  critical: none
  important: none
  minor:
    - templates/.claude/ukit/runtime/execution-ledger.mjs:1497 — under explicitBroadRequested the gate accepts `verificationSucceeded` (any passing verification receipt incl. tsc/eslint/build and no-scope receipts), slightly wider than SPEC §S5's "scope='broad' receipt" wording; equivalent in practice since non-matching commands classify scope='broad' anyway. Advisory only.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Regex list verified identical to verification-guard.sh:222-239 (16 patterns); both files carry keep-in-sync cross-references. Both evidenceSatisfied call sites (:317,:1623) updated to pass `state`; routingContext fields match the guard's collectRecentPromptTexts.
