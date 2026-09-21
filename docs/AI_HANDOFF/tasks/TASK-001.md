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
