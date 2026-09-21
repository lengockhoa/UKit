# TASK-001 — Transient-fs retry: shared helper + lock/write-path application

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002, FR-003, FR-004; §8 signatures; §10 edge cases
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add one shared `withTransientFsRetry` helper (exported from async-lock.mjs)
and apply it to every UKit fs op that can surface a transient EAGAIN/EBUSY/
EMFILE/ENFILE/ESTALE to the user: the lock protocol's fs ops, writeFileAtomic,
and the stale-spec-check target read. A kernel flake must be retried inside
the caller's existing budget — never escape as an untyped throw or a raw
errno block.

## Target Files

- `templates/.claude/ukit/runtime/async-lock.mjs` — add + export
  `withTransientFsRetry`; wrap fs ops in `withAsyncLock` (mkdir parent,
  mkdir lockPath, owner-stamp writeFile, stat, readLockOwner readFile,
  claimReclaim/quarantineReclaim rm+rename+writeFile, release rm) with
  retries bounded by the caller's remaining acquisition budget.
- `src/core/fileOps.js` — `writeFileAtomic`: retry temp writeFile, rename,
  and the EXDEV copyFile+rm fallback on transient codes. Import the helper
  from `../../templates/.claude/ukit/runtime/async-lock.mjs` (same pattern
  as the existing line-7 import).
- `templates/.claude/ukit/index/stale-spec-check.mjs` — wrap
  `analyzeTextFile(resolved.absolute)` (~:74) AND
  `pathExists(resolved.absolute)` (:69 — same transient-EAGAIN surface,
  Round 1 finding) in `withTransientFsRetry` bounded ~800ms (inside the
  existing UKIT_HOOK_DEADLINE_MS self-deadline); on final failure rethrow
  with a message classifying the error as transient-fs so the crash
  handler's stderr is identifiable.

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone. Format is fixed so
`src/core/taskProgressGuard.js` can audit it:

  - <ISO-8601 local timestamp, e.g. 2026-09-12T10:30+07:00> · milestone: <name> · last-green: <what passed, e.g. tests/core/x.test.js 6/6> · files: <comma-separated paths> · drift: none|<one line why>
-->
- 2026-09-22T01:16+07:00 · milestone: RED — 8/8 transientFsRetry + 2/2 fileOpsTransientRetry + 1 new asyncLock case fail on pre-fix code (helper missing; raw EAGAIN escapes) · last-green: n/a (pre-implementation RED) · files: tests/hooks/transientFsRetry.test.js, tests/core/fileOpsTransientRetry.test.js, tests/hooks/asyncLock.test.js · drift: all three are §Test Files entries, not under `## Target Files`.
- 2026-09-22T01:20+07:00 · milestone: GREEN + verify — withTransientFsRetry exported from async-lock.mjs; lock-protocol fs ops, writeFileAtomic, and stale-spec-check target reads wrapped; all §Verification Commands pass · last-green: transientFsRetry 8/8, asyncLock 17/17, fileOpsTransientRetry 2/2, node --check ×3 clean · files: templates/.claude/ukit/runtime/async-lock.mjs, src/core/fileOps.js, templates/.claude/ukit/index/stale-spec-check.mjs, tests/hooks/safePatchProtocol.test.js, docs/AI_HANDOFF/tasks/TASK-001.md · drift: tests/hooks/safePatchProtocol.test.js fixture now copies async-lock.mjs into its fake install (new import dependency; real installs ship all of runtime/ via ukit-runtime-scripts).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `withTransientFsRetry` returns op result on first success | resolves value, op called once | op resolves 'ok' |
| 2 | unit (retry) | EAGAIN once then success | resolves value, op called twice | op rejects {code:'EAGAIN'} then resolves |
| 3 | edge (error-class) | non-transient code throws immediately | rejects EACCES, op called exactly once | op rejects {code:'EACCES'} |
| 4 | edge (boundary) | deadlineMs shorter than one backoff aborts | rejects last error within ~deadlineMs, op called once | op rejects EAGAIN, deadlineMs=5 |
| 5 | edge (abort) | aborted signal stops retry | rejects, no further op calls | signal pre-aborted or aborts mid-backoff |
| 6 | regression | `withAsyncLock` with EAGAIN on lockPath mkdir | lock acquired after retry, fn runs, `{ok:true}` | fs.mkdir stubbed to EAGAIN once on lockPath |
| 7 | regression | `writeFileAtomic` with EAGAIN on rename | file committed with correct content | rename stubbed EAGAIN once |
| 8 | regression | `checkStaleSpec` with EAGAIN on each target read — `analyzeTextFile` EAGAIN×2 then ok; `pathExists` EAGAIN once then ok | returns verdict object in both runs (not a throw → exit 1) | fs.readFile stubbed EAGAIN×2; fs.access/stat stubbed EAGAIN once on target |

## Test Files

- `tests/hooks/transientFsRetry.test.js` — cases 1–5, 8 (new file; import
  helper via pathToFileURL on templates/.claude/ukit/runtime/async-lock.mjs,
  same pattern as tests/hooks/asyncLock.test.js).
- `tests/hooks/asyncLock.test.js` — case 6 (extend existing file).
- `tests/core/fileOpsTransientRetry.test.js` — case 7 (new file; import
  src/core/fileOps.js directly like tests/core/fileOpsLockSpin.test.js).

## Verification Commands

```bash
yarn test tests/hooks/transientFsRetry.test.js
yarn test tests/hooks/asyncLock.test.js
yarn test tests/core/fileOpsTransientRetry.test.js
node --check templates/.claude/ukit/runtime/async-lock.mjs
node --check templates/.claude/ukit/index/stale-spec-check.mjs
node --check src/core/fileOps.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (cases 6–8 RED on pre-fix code).
- [ ] Không regression ở suite liên quan (`yarn test` green).
- [ ] Retry codes limited to EAGAIN/EBUSY/EMFILE/ENFILE/ESTALE; EEXIST
      contend path and EISDIR mapping unchanged.
- [ ] Retries bounded by caller's remaining budget — never extend a hook
      past its deadline.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — helper is new.
- Produces:
  - `withTransientFsRetry(op, { retries = 3, baseDelayMs = 15, maxDelayMs = 150, deadlineMs = Infinity, signal } = {}) -> Promise<*>` exported from `templates/.claude/ukit/runtime/async-lock.mjs`; rethrows last error on exhaustion/deadline/abort; non-transient codes throw immediately.
  - TASK-002 does NOT consume this helper (its work is translation + async conversion, not retry).

---

## Discussion

### 2026-09-22 · planner · devin/swe-2

Root cause verified live: this cycle's own SPEC.md and PLAN.md writes each
failed once with `EAGAIN: resource temporarily unavailable, open
'…/docs/AI_HANDOFF/*.md'` and succeeded on immediate retry — transient, not
a held lock. No flock/fcntl/O_EXLOCK anywhere in UKit; locks are mkdir-based.
The helper belongs in async-lock.mjs because fileOps.js and token-utils.mjs
already delegate there — one backoff policy, no drift. Executor: keep the
retry wrapper thin (one try/catch around each existing await, or a small
local `retry(op)` closure inside withAsyncLock); do NOT restructure the
lock protocol.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:Exec001-2
- RED_OUTPUT: |
    tests/hooks/transientFsRetry.test.js (8 tests | 8 failed)
      × returns the op result on first success → withTransientFsRetry is not a function
      × retries EAGAIN on analyzeTextFile → Error: EAGAIN: simulated transient fs error (checkStaleSpec threw)
      × retries EAGAIN on the existence probe → expected { status: 'skipped' } to match { status: 'ok' } (EAGAIN swallowed into "new-file")
    tests/core/fileOpsTransientRetry.test.js (2 tests | 2 failed) → Error: EAGAIN on rename / temp writeFile
    tests/hooks/asyncLock.test.js (17 tests | 1 failed) → new case: Error: EAGAIN escapes withAsyncLock untyped
- STATUS: DONE
- SUMMARY: Added exported `withTransientFsRetry` (+ `TRANSIENT_FS_CODES`) to async-lock.mjs with jittered exponential backoff bounded by retries/deadline/signal; wrapped every lock-protocol fs op in `withAsyncLock` (parent mkdir, lockPath mkdir, owner-stamp write, stat, owner/reclaim reads, claim/quarantine rm+rename, release rm) with retries bounded by the caller's remaining acquisition budget (post-acquisition release ops use the LOCK_RESERVE_MS cleanup reserve); wrapped writeFileAtomic's temp write/rename/EXDEV copy+rm; wrapped stale-spec-check's existence probe + analyzeTextFile at an 800ms deadline with transient-fs classified rethrow.
- TEST_PLAN_FOLLOWED: task §Test Cases — all 8 cases implemented (cases 1–5 + 8 in tests/hooks/transientFsRetry.test.js, case 6 in tests/hooks/asyncLock.test.js, case 7 in tests/core/fileOpsTransientRetry.test.js).
- FILES_CHANGED:
    - templates/.claude/ukit/runtime/async-lock.mjs: new TRANSIENT_FS_CODES + withTransientFsRetry exports; retry param threaded through readLockOwner/readReclaimOwner/claimReclaim/releaseReclaimClaim/quarantineReclaim; withAsyncLock wraps all protocol fs ops in budget-bounded retry
    - src/core/fileOps.js: writeFileAtomic retries temp writeFile, rename, EXDEV copyFile+rm on transient codes; EISDIR mapping + EXDEV fallback unchanged
    - templates/.claude/ukit/index/stale-spec-check.mjs: probeExists (surfaces transient codes the shared pathExists swallows) + analyzeTextFile wrapped at 800ms deadline; final failure rethrown as `transient-fs <code> on target read: …`
    - tests/hooks/transientFsRetry.test.js: new — cases 1–5, 8
    - tests/hooks/asyncLock.test.js: case 6 + vi import + restoreAllMocks in afterEach
    - tests/core/fileOpsTransientRetry.test.js: new — case 7 (+ temp-write variant)
    - tests/hooks/safePatchProtocol.test.js: fixture copies async-lock.mjs (new runtime dependency of stale-spec-check)
- TESTS_ADDED:
    - tests/hooks/transientFsRetry.test.js: 8 tests (helper contract + checkStaleSpec EAGAIN regressions)
    - tests/core/fileOpsTransientRetry.test.js: 2 tests (rename EAGAIN, temp-write EAGAIN)
    - tests/hooks/asyncLock.test.js: 1 test (lockPath mkdir EAGAIN → acquired)
- VERIFICATION:
    command: yarn test tests/hooks/transientFsRetry.test.js
    result: 8 pass / 0 fail
    command: yarn test tests/hooks/asyncLock.test.js
    result: 17 pass / 0 fail
    command: yarn test tests/core/fileOpsTransientRetry.test.js
    result: 2 pass / 0 fail
    command: node --check templates/.claude/ukit/runtime/async-lock.mjs && node --check templates/.claude/ukit/index/stale-spec-check.mjs && node --check src/core/fileOps.js
    result: all clean (exit 0)
    command: regression — vitest run tests/hooks/{withFileLock,safePatchProtocol,stateConcurrencySweep,executionLedgerDrainCommitRace,executionLedger,executionLedgerConcurrency,taskWatchdog,task008StagingSessionCodex,stopCoordinator,c21LaneAFixes,c22LaneAFixes,c23LaneAFixes}.test.js tests/core/{fileOpsLockSpin,stateFileLocks,directoryLink,graphStore}.test.js
    result: 189 pass / 0 fail across 16 files
    output_excerpt: |
      ✓ tests/hooks/transientFsRetry.test.js (8 tests) 99ms
      ✓ tests/hooks/asyncLock.test.js (17 tests) 2346ms
      ✓ tests/core/fileOpsTransientRetry.test.js (2 tests) 37ms
      Test Files 5 passed (5) / Tests 87 passed (87)  [ledger+watchdog+staging+stop batch]
      Test Files 5 passed (5) / Tests 66 passed (66)  [fileOps consumers + lane fixes batch]
- ISSUES: |
    Deviation note: the task text says "wrap pathExists(resolved.absolute)" — the shared safe-patch-core pathExists swallows ALL errors into `false`, so a literal wrap could never see EAGAIN and would silently degrade a transient failure into "new file" (skipping the stale-spec check on an existing file). Implemented `probeExists` locally: identical false-mapping for non-transient misses, transient codes rethrown into the retry wrapper. safe-patch-core.mjs untouched (not a target file; other callers keep the swallow contract).
    safePatchProtocol.test.js needed a fixture update (copy async-lock.mjs into the fake install) — real installs already ship it via ukit-runtime-scripts.
- HANDOFF_TO_REVIEWER: yes — handoff mode, STATUS DONE
- NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (same-model override approved by human this cycle)
EXECUTOR_MODEL: devin/swe-2 (from worktree commit 79791fc6 — Executor Report was lost in copy-back; restored verbatim to this file by reviewer)
VERIFICATION_RERUN:
  command: yarn test tests/hooks/transientFsRetry.test.js
  result: 8 pass / 0 fail
  command: yarn test tests/hooks/asyncLock.test.js
  result: 17 pass / 0 fail
  command: yarn test tests/core/fileOpsTransientRetry.test.js
  result: 2 pass / 0 fail
  command: node --check templates/.claude/ukit/runtime/async-lock.mjs && node --check templates/.claude/ukit/index/stale-spec-check.mjs && node --check src/core/fileOps.js
  result: all clean (exit 0)
TEST_PLAN_COVERAGE: all-followed — 8/8 cases implemented (1–5+8 in transientFsRetry.test.js, 6 in asyncLock.test.js, 7 in fileOpsTransientRetry.test.js); RED_OUTPUT contains real failing-test output; ≥2 edge cases present (deadline, abort, non-transient)
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - file: tests/hooks/transientFsRetry.test.js:82-93 — deadline test asserts `op` called exactly once with deadlineMs=5; a sub-ms first attempt plus a ~4.5ms timer can land inside the deadline and call op twice (narrow flake window). Tighten to `toBeLessThanOrEqual(2)` or use deadlineMs=1.
    - file: docs/AI_HANDOFF/tasks/TASK-001.md — Executor Report + Progress entries were lost in copy-back (the stale-write bug this cycle fixes); reviewer restored the worktree version from commit 79791fc6 (verified strict superset of plan-commit version).
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Implementation is correct and minimal: TRANSIENT_FS_CODES excludes EEXIST (contend path preserved), retries are bounded by remaining acquisition budget, release ops use the LOCK_RESERVE_MS cleanup reserve, and the probeExists deviation is justified — a literal pathExists wrap would silently degrade EAGAIN into "new-file". fileOps.js keeps EISDIR mapping and EXDEV fallback unchanged.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human (interactive ask, 2026-09-21 — carried from C43;
same gateway condition persists; see PLAN.md §Model-Tier Guard Override)
SCOPE: cycle C44 — EXECUTOR_MODEL and REVIEWER_MODEL tier checks for this task.
REASON: this omp gateway resolves every modelRoles tier (smol/default/slow)
to devin/swe-2; no opus/unic-smart model is reachable. The human approved
proceeding on the available tier in C43; the condition is unchanged.
