# PLAN — Cycle C44: EAGAIN write failures, omp socket-closed, stale INDEX.md

## §1 Intent

Problem: user screenshots show (1) `EAGAIN: resource temporarily unavailable,
open '…/docs/AI_HA…'` failing Write calls to ACTIVE.md/PLAN.md/SPEC.md while
INDEX.md succeeded, (2) an omp "socket connection was closed unexpectedly"
error in a long session, (3) a stale INDEX.md showing C42 content after C43
finalized. Root cause (investigated this cycle, live-reproduced twice: on the
SPEC.md write and on this PLAN.md write — both succeeded on retry): transient
macOS `open()` EAGAIN on the external APFS volume under metadata churn —
surfaced raw because a fail-closed hook crash maps to a Write block, UKit
write paths have no transient retry, the omp bridge runs sync fs on the host
event loop, and the handoff procedure never verifies state-file writes
landed.

Success definition: transient fs errors are retried inside UKit paths; a
hook crash carrying a transient fs error degrades to a loud warning instead
of a raw-errno block; no sync fs remains on the omp host loop; handoff docs
require read-back verification of state writes; `yarn test` green.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human (interactive ask, 2026-09-21 — carried from C43;
same gateway condition persists)
SCOPE: cycle C44 — PLANNER_MODEL and REVIEWER_MODEL tier checks.
REASON: this omp gateway resolves every modelRoles tier (smol/default/slow)
to `devin/swe-2`; no opus/unic-smart model is reachable. The human approved
proceeding on the available tier in C43; the condition is unchanged.

## §2 Scope

In scope (3 tasks, all edits in `templates/` + `src/core/fileOps.js`;
installed `.claude/`/`.omp/`/`.codex/` are gitignored copies synced by
`ukit install`):

- TASK-001 — Transient-fs retry: shared `withTransientFsRetry` helper +
  application to `withAsyncLock` fs ops, `writeFileAtomic`, and the
  `analyzeTextFile` read in stale-spec-check
  (`templates/.claude/ukit/runtime/async-lock.mjs` (new helper, exported),
  `src/core/fileOps.js`,
  `templates/.claude/ukit/index/stale-spec-check.mjs`)
- TASK-002 — omp bridge resilience: transient-infra stderr → fail-open
  warning (FR-005/006, the C43-deferred OMP-4), de-sync host-loop fs
  (`templates/.omp/hooks/pre/ukit-bridge.js`,
  `templates/.claude/ukit/runtime/hook-payload-store.mjs`)
- TASK-003 — Handoff write-verification rule in command docs
  (`templates/.claude/commands/ukit/handoff-fullstack.md`,
  `templates/.claude/commands/ukit/handoff-clear.md`)

File-conflict check: no two tasks share a file — all three are wave 1.

Out of scope (recorded, not silently dropped):
- omp Write tool's own `open()` EAGAIN — harness binary, unpatchable here;
  mitigated by FR-008 read-back + reduced UKit churn. Residual risk noted.
- Retries for advisory cache writers that drop-on-error by policy
  (token-utils prompt-cache/compact-history, task-watchdog state,
  execution-ledger journal) — accepted loss, revisit on telemetry evidence.
- C43 §2 deferrals unrelated to these bugs (F-1, F-13, OMP-5, OMP-9, CX-9,
  F-6/7/9/11, RC-1b, RC-3a–e, OMP-7/8/10/11, CX-11–14, F-12).

## §3 Approach

- One shared retry helper in async-lock.mjs (the module every lock/write
  path already delegates to) — no second copy of backoff policy. Codes:
  EAGAIN, EBUSY, EMFILE, ENFILE, ESTALE. Budget-bounded: retries never
  extend a hook past its deadline (C43 doctrine).
- Fail-open translation for transient-infra stderr follows the existing
  INFRASTRUCTURE_FAILURE_KINDS doctrine: no verdict → "could not verify"
  warning, except block-dangerous (never fails open) and payload-integrity
  (corruption is not transient).
- De-sync: convert bridge fs helpers to fs.promises; add async twins in
  hook-payload-store.mjs including `cleanupAsync()` on the async
  reference (its `fs.rmSync` at :86/:129 is the same host-loop freeze —
  Round 1 finding); bridge awaits it at ukit-bridge.js:567. Keep sync
  exports for tests/CLI.
- FR-008 is a procedure-doc fix (the only writable surface for the
  harness-level EAGAIN consequence): read-back + one retry + loud stop.
- Rejected: retrying inside omp's Write tool (can't); switching locks to
  flock (mkdir protocol is correct and just hardened); retrying advisory
  drops (accepted-loss policy).

## §4 Test Plan

Per-task TDD (each task file carries its own table). Cross-cutting:

- Happy: transient EAGAIN injected once → op retries → succeeds; async
  probe/sweep/cleanup return identical results to sync twins.
- Edge (different kinds): (a) error-class — non-transient code (EACCES)
  throws immediately, no retry; (b) boundary — deadline shorter than one
  backoff aborts and rethrows; (c) policy — block-dangerous with identical
  EAGAIN stderr still blocks; payload-integrity failure still blocks;
  (d) regression — stale-spec-check with EAGAIN×2-then-ok produces a
  verdict (pre-fix: exit 1 → Write blocked).
- Regression (bugfix — mandatory): tests that fail on pre-fix code:
  EAGAIN on lockPath mkdir escapes untyped pre-fix; fail-closed script
  exit 1 + EAGAIN stderr blocks pre-fix; sync fs present on bridge path
  pre-fix.

## §5 Verification

```bash
yarn test tests/hooks/transientFsRetry.test.js
yarn test tests/hooks/asyncLock.test.js
yarn test tests/core/fileOpsTransientRetry.test.js
yarn test tests/hooks/ompHookBridge.test.js
yarn test tests/hooks/task008StagingSessionCodex.test.js
yarn test                                          # full suite green
node --check templates/.claude/ukit/runtime/async-lock.mjs
node --check templates/.claude/ukit/runtime/hook-payload-store.mjs
node --check templates/.claude/ukit/index/stale-spec-check.mjs
node --check templates/.omp/hooks/pre/ukit-bridge.js
node --check src/core/fileOps.js
grep -n "Sync" templates/.omp/hooks/pre/ukit-bridge.js   # expect: spawnSync probe + comments only
awk '/export async function createPayloadReferenceAsync/,/^}$/' templates/.claude/ukit/runtime/hook-payload-store.mjs | grep -n "Sync"   # expect: no output — async variant incl. cleanupAsync uses fsp only (Round 1: bridge grep alone misses the rmSync living in payload-store)
grep -n "read-back\|read back\|verify.*write" templates/.claude/commands/ukit/handoff-fullstack.md templates/.claude/commands/ukit/handoff-clear.md
```

Note: package.json defines `test` (vitest run), `test:release-core`,
`test:artifact`, `test:liveness` — there is NO lint or typecheck script in
this repo; `node --check` is the syntax gate.

## §6 Acceptance

- [ ] All 3 tasks PASS executor verification + reviewer approved/approved_minor.
- [ ] `yarn test` green; `node --check` clean on every touched file.
- [ ] No same-wave file conflicts (verified: disjoint target files).
- [ ] `grep "Sync" ukit-bridge.js` → only spawnSync node-probe remains;
      `createPayloadReferenceAsync` body (incl. `cleanupAsync`) has no
      `*Sync` call.
- [ ] Simulated transient EAGAIN no longer produces a user-facing block —
      produces a warning or a retried success.
- [ ] Both handoff command docs carry the read-back verification rule.
- [ ] No engine broken: claude + omp hook paths parse and run; codex
      untouched.

## §7 Global Constraints

- Node >= 18 (existing floor); no new dependencies — node: builtins only.
- All edits in `templates/` + `src/core/fileOps.js`; never edit installed
  `.claude/`/`.omp/`/`.codex/` copies directly.
- Retry codes limited to EAGAIN, EBUSY, EMFILE, ENFILE, ESTALE; semantic
  errors (EACCES, ENOENT, EISDIR, EEXIST, EPERM, EIO) never retried.
- Retry budgets are bounded by the caller's existing deadline — a retry
  must never extend a hook past its self-deadline.
- block-dangerous (.sh/.mjs) never fails open; payload-integrity failures
  never downgrade.
- Sync exports of payload-store helpers remain for tests/CLI; only bridge
  request paths go async.
- Multi-engine rule (PROJECT_IMPORTANT): changes must not break Claude
  Code, Codex, or omp hook paths.

## Planner Report

PLANNER_MODEL: devin/swe-2 (handoff-planner — human-approved override; no
smart-tier model reachable on this gateway, see Model-Tier Guard Override)

## Planner Self-Audit

Checklist: 14/14 pass
Fixed during audit: split TASK-002's payload-store async work out of
TASK-001 (originally grouped under "retry/resilience") to keep
hook-payload-store.mjs single-owner; dropped a fourth task (retries for
advisory cache writers) as YAGNI — those callers drop-on-error by policy.
Known gaps: the omp Write tool's own `open()` EAGAIN is harness-level and
cannot be patched in this repo — mitigated, not eliminated (FR-008
read-back catches the stale-write consequence; SPEC §3 records it).

## Plan Review Log

### Round 1 — 2026-09-22 · devin/swe-2
Status: Issues Found

COMPLETENESS:
  - FR-007 / TASK-002 misses one sync fs call on the omp host loop: `payloadReference.cleanup()` (ukit-bridge.js:567) invokes `fs.rmSync` inside the reference objects built by BOTH `createPayloadReference` (hook-payload-store.mjs:86) and `createPayloadReferenceAsync` (:129). A stalled mount freezes the loop here exactly like the sweep/probe paths being converted — same mechanism as the socket-closed bug. Fix: add an async cleanup (e.g. `cleanupAsync()` on the async variant, or `await fsp.rm(finalPath, {force:true})` at the call site) and await it in runScriptChain.
  - Minor, non-blocking: `pathExists(resolved.absolute)` at stale-spec-check.mjs:71 is also a transient-EAGAIN surface not wrapped by FR-004; a crash there still exits 1 but is backstopped by FR-005's fail-open translation — acceptable, though wrapping it too is one extra line.
CONSISTENCY:
  - SPEC §12 / PLAN §5 acceptance `grep -n "Sync" templates/.omp/hooks/pre/ukit-bridge.js` cannot detect the cleanup() survivor above — the rmSync lives in hook-payload-store.mjs. Extend verification (grep the payload-store request-path functions, or assert the async variant's cleanup uses fsp) so the §2 goal "no synchronous fs on the host loop" is actually checked.
CLARITY:
  - none — FRs are Given/When/Then, task test tables name exact inputs/outputs, and the transient-infra regex is pinned to errno-code + fs-syscall context.
SCOPE:
  - none — 3 tasks, disjoint files, all wave 1; out-of-scope items recorded with reasons.
YAGNI:
  - none — advisory-writer retries and lock-protocol changes explicitly excluded; single shared helper avoids a second backoff copy.

NOTES: All file/line claims verified against current source (fileOps.js:7 import, bridge :250/:384/:413/:466/:521/:566-568, payload-store :86/:129/:156/:172/:207). One revision round should add the async cleanup to TASK-002 and strengthen the de-sync acceptance check; everything else is execution-ready. Reviewer runs on devin/swe-2 — same tier as planner/executor per the human-approved Model-Tier Guard Override (no other tier reachable on this gateway).

#### Planner revision — 2026-09-22 · devin/swe-2

Applied: (1) FR-007/TASK-002 — added `cleanupAsync()` (fsp.rm) to the
`createPayloadReferenceAsync` reference + await at bridge :567; the
`fs.rmSync` inside `cleanup()` (hook-payload-store.mjs:86/:129) was the
missed host-loop survivor. (2) De-sync verification extended — awk-grep
of the async variant's body added to PLAN §5 / SPEC §12 / TASK-002
checks since the bridge-only grep cannot see payload-store internals.
(3) Minor finding applied — `pathExists` (stale-spec-check.mjs:69) added
to FR-004/TASK-001 wrap scope; its regression case merged into TASK-001
case 8 (same kind — transient read on the spec target; keeps the task
under maxTestCases). SPEC §14 records the decision. New test case 8 in
TASK-002 covers the async cleanup path.

### Round 2 — 2026-09-22 · devin/swe-2
Status: Approved

COMPLETENESS:
  - Round 1 findings verified applied: `cleanupAsync()` (fsp.rm) is now in FR-007, SPEC §8 signatures, SPEC §10 edge cases, SPEC §11 test matrix, TASK-002 target files + case 8 + interfaces; `pathExists` wrap is in FR-004, SPEC §14, TASK-001 target files + case 8. Source re-verified: `fs.rmSync` still lives at hook-payload-store.mjs:86/:129 inside both reference objects, bridge calls `payloadReference.cleanup()` at :567 — the plan correctly targets it.
  - Advisory (non-blocking): the de-sync awk-grep covers only `createPayloadReferenceAsync`; the three NEW async functions (`probePayloadIntegrityAsync`, `sweepStalePayloadsAsync`, `maybeSweepStalePayloadsAsync`) have no equivalent `*Sync` check — an executor slip there would escape the acceptance grep. Same class as the Round 1 survivor. Executor/reviewer should extend the awk-grep to each new async function (or assert no `*Sync` in their bodies in case 6/8 tests).
CONSISTENCY:
  - none blocking — SPEC §11 stale-spec-check row still reads "analyzeTextFile EAGAIN×2 then ok" and omits `pathExists` (FR-004 and TASK-001 case 8 were updated; the matrix row was not). Cosmetic drift only; task file is authoritative.
CLARITY:
  - none — revision discussion entries name exact lines and constructs; awk range verified to capture the full async body incl. cleanup methods (indented braces never hit `^}$` early).
SCOPE:
  - none — still 3 tasks, disjoint files, all wave 1; no scope creep introduced by the revision.
YAGNI:
  - none — `cleanupAsync` is a required fix, not speculative; no new abstraction added.

NOTES: Plan is execution-ready; both advisories are cheap insurance for the executor/reviewer, not revision blockers. Reviewer runs on devin/swe-2 — same tier as planner/executor per the human-approved Model-Tier Guard Override (no other tier reachable on this gateway).
