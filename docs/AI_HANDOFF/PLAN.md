# PLAN — Cycle C43: Stall/hang fixes from AI_REPORT 2026-09-21-NORMAL_CHAT_STALL

## §1 Intent

Problem: normal chats stall on "Creating..." — episodic wedges in UKit's hook
chains and Stop-gate paths across Claude Code, omp, and Codex. The research
report (`docs/AI_REPORT/2026-09-21-NORMAL_CHAT_STALL.md`) root-caused the stalls
and listed fix directions; this cycle implements the highest-impact ones.

Success definition: the indefinite-stall producers (breaker-freeze RC-4 family,
runner event-loop pinning F-RC-2, omp receipt double-record, torn route-state
writes, omp missing handoff-cursor lane) are fixed in `templates/` with
regression tests; `yarn test` green.

P0 decisions (resolved by orchestrator per Autonomy Contract "decompose into
sequential cycles"; one user decision taken mid-run — see Override below):
implement §D priority items 1–9 + F-RC-2 this cycle; defer §D item 10 hardening
and the RC-3 latency amplifiers to C44.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human (interactive ask, 2026-09-21)
SCOPE: cycle C43 only — PLANNER_MODEL and REVIEWER_MODEL tier checks.
REASON: this omp gateway resolves every modelRoles tier (smol/default/slow) to
`devin/swe-2`; no opus/unic-smart model is reachable. Two `handoff-planner`
spawns stalled 60min/40min with zero output before diagnosis. The human
approved proceeding on the available tier. Guard support for honoring this
section at plan/task/review gates was added to
`.claude/hooks/handoff-model-guard.sh` + `templates/.claude/hooks/...` this
cycle (previously the override was honored only at `git push`).

## §2 Scope

In scope (8 tasks, all edits in `templates/` — installed `.claude/`/`.omp/`/`.codex/`
are gitignored copies synced by `ukit install`; verified `diff -q` identical,
`git check-ignore` true):

- TASK-001 — CX-8: atomic + locked route-state/route-audit writes
  (`templates/.claude/ukit/index/route-task.mjs`)
- TASK-002 — OMP-3/F-2: omp receipt dedupe + UKIT_HARNESS + extractExitCode
  (`templates/.omp/hooks/pre/ukit-bridge.js`,
  `templates/.claude/ukit/runtime/execution-ledger.mjs` — extractExitCode lives
  at :406-424, reviewer-corrected)
- TASK-003 — RC-4+OMP-1+F-3+F-4: breaker-freeze family
  (`templates/.claude/ukit/runtime/async-lock.mjs`, `stop-coordinator.mjs`,
  `execution-ledger.mjs`, `templates/.omp/hooks/pre/ukit-bridge.js`)
- TASK-004 — F-5/F-5b: withFileLock policy + safe stale reclaim + EXDEV
  (`templates/.claude/ukit/runtime/token-utils.mjs`)
- TASK-005 — F-15: verifier-classification
  (`templates/.claude/ukit/runtime/execution-ledger.mjs`,
  maybe `templates/.claude/hooks/verification-guard.sh`)
- TASK-006 — F-RC-2: runner exits after verdict
  (`templates/.claude/ukit/runtime/hook-chain-runner.mjs`)
- TASK-007 — F-10/OMP-2: omp Stop parity — cursor lane, dedupe, lock budget
  (`templates/.omp/hooks/pre/ukit-bridge.js`)
- TASK-008 — OMP-6+F-8+CX-10: staging deadline, omp sessionId, codex
  requiredBeforeCompletion (`templates/.claude/ukit/runtime/hook-payload-store.mjs`,
  `templates/.omp/hooks/pre/ukit-bridge.js`, `templates/.codex/settings.json`)

File-conflict serialization (same file ⇒ dependency, never same wave):
- `ukit-bridge.js`: TASK-002 → TASK-003 → TASK-007 → TASK-008
- `execution-ledger.mjs`: TASK-002 → TASK-003 → TASK-005

Waves: W1 {001, 002, 004, 006} → W2 {003} → W3 {005, 007} → W4 {008}.
Batches of ≤2 per `handoff.maxParallelAgents`.

Out of scope (queued for C44): §D item 10 hardening (F-1 bank cap, F-13
resume-intent GC, OMP-5 SessionEnd, OMP-9 warning surfacing, CX-9 session-id
ownership, F-6/F-7/F-9/F-11); latency amplifiers RC-1b (stop_hook_active),
RC-3a (vision transcript sweep), RC-3b (memory recall cap), RC-3c
(resolveContext deadline), RC-3d/e (timeout shrink, async telemetry); and
report bugs outside §D — OMP-4 (HIGH: Edit|Write fail-closed transport under
lock contention — deferred because its fix overlaps the S3/S4 lock-policy work
and needs that landed first), OMP-7/8/10/11, CX-11–14, F-12 (CX-0 codex
transport needs an owner decision). Reason: cycle size; the in-scope set
removes every *indefinite* stall producer.

## §3 Approach

- Fix at the shared-runtime layer (`templates/.claude/ukit/runtime/`,
  `templates/.claude/ukit/index/`, `templates/.omp/hooks/pre/`,
  `templates/.codex/`) so all three engines inherit the fix — per
  PROJECT_IMPORTANT.md multi-engine rule.
- Prefer fail-open-with-counting for breakers (a breaker that can freeze is
  worse than no breaker); prefer fail-closed+journal for state RMW (a recorded
  lost update beats silent corruption).
- Reuse async-lock's claim+quarantine reclaim inside withFileLock rather than
  inventing a second protocol.
- Trade-off accepted: withFileLock callers lose the unlocked-write fallback —
  mitigated by journaling the drop; callers already tolerated lost updates.
- Rejected: fixing RC-3 amplifiers now (bounded latency, not hangs — defer);
  building a Codex enforcement transport (CX-0 needs an owner decision, not a
  drive-by).

## §4 Test Plan

Per-task TDD (each task file carries its own table). Cross-cutting:

- Happy: each fixed path works normally (lock acquired → write committed;
  verdict emitted → process exits; single receipt per tool result).
- Edge (different kinds): (a) lock-busy/stale-lock timing — stall streak and
  crash streak advance even when the lock is unavailable; (b) boundary —
  journal-full continuation counter still reaches MAX_CONTINUATIONS;
  (c) error — counter write failure releases instead of blocking forever;
  (d) cross-engine — omp stop honors RUN.md cursor; codex settings render only
  existing scripts.
- Regression (bugfix — mandatory): tests that fail on pre-fix code: stale lock
  reclaimed within caller budget; runner exits despite pinned loop; one receipt
  per tool result; broad-approved suite satisfies evidence.

## §5 Verification

```bash
yarn test                                            # full suite green
node --check templates/.omp/hooks/pre/ukit-bridge.js
node --check templates/.claude/ukit/runtime/async-lock.mjs
node --check templates/.claude/ukit/runtime/token-utils.mjs
node --check templates/.claude/ukit/runtime/execution-ledger.mjs
node --check templates/.claude/ukit/runtime/stop-coordinator.mjs
node --check templates/.claude/ukit/runtime/hook-chain-runner.mjs
node --check templates/.claude/ukit/runtime/hook-payload-store.mjs
node --check templates/.claude/ukit/index/route-task.mjs
node -e "JSON.parse(require('fs').readFileSync('templates/.codex/settings.json','utf8'))"
```

## §6 Acceptance

- [ ] All 8 tasks PASS executor verification + reviewer approved/approved_minor.
- [ ] `yarn test` green; `node --check` clean on every touched file.
- [ ] No same-wave file conflicts; worktrees/branches cleaned.
- [ ] No engine broken: claude + omp hook paths still parse and run; codex
      settings.json valid JSON.
- [ ] Out-of-scope items recorded for C44.

## Planner Report

PLANNER_MODEL: devin/swe-2 (orchestrator — human-approved override; no smart-tier model reachable on this gateway, see Model-Tier Guard Override)

PLAN_REVIEW: Approved by devin/swe-2 (Round 2 — human-approved tier override)

## Plan Review Log

### Round 1 — 2026-09-21 · devin/swe-2
Status: Issues Found

COMPLETENESS:
  - §D items 1–9 + F-RC-2 are fully mapped (S1–S8 ↔ TASK-001–008), but report bugs outside §D are neither planned nor recorded as deferred: OMP-4 (HIGH — Edit|Write fail-closed transport under lock contention), OMP-7/8/10/11, CX-11–14, F-12. Record them in the C44 queue; OMP-4 is a per-edit stall producer and deserves an explicit deferral rationale.
CONSISTENCY:
  - SPEC S2: "Harden extractExitCode (~:541-544)" cites ukit-bridge.js, but extractExitCode lives in execution-ledger.mjs:406-424 (the report's own citation). Fix must land there — or the spec should instead say "normalize the omp payload shape in the bridge". As written it points at the wrong file.
  - SPEC S2: record-execution.mjs harness default is at :72 (`env.UKIT_HARNESS || 'claude-code'`), not :37. Cosmetic.
  - SPEC S3: "if the lock is older than the caller's remaining budget, allow claim+quarantine reclaim" literally permits stealing a 700ms-old lock held by a live pid, contradicting the spec's own edge case. State the intended reading explicitly: effective staleMs = min(LOCK_STALE_MS, caller's remaining budget) AND owner provably gone via the existing claim+quarantine protocol.
CLARITY:
  - SPEC S8 OMP-6: option (b) "bound the sync section and fail-open when the deadline is exceeded" cannot fix the stated bug — a stalled synchronous fs call never returns, so no deadline check can fire; the host loop is already frozen. Only option (a) (async fs + deadline race / offload staging) addresses OMP-6. Drop (b) or scope it to cumulative-cost bounding only.
  - SPEC S1 × S4 interaction: route-task.mjs adopting withFileLock inherits S4's fail-closed skip-on-timeout, so "concurrent writers must not lose updates" then holds only via the drop journal. Acceptable, but the executor should record the choice — async-lock (fail-closed) is the stronger match for the CX-8 contract.
SCOPE:
  - Wave structure verified: W1{001,002,004,006} → W2{003} → W3{005,007} → W4{008}; no same-wave file conflicts; ukit-bridge.js (002→003→007→008) and execution-ledger.mjs (003→005) serializations correct.
  - Deferrals reasonable: every in-scope item is an unbounded/indefinite producer; deferred items are bounded (MAX_CONTINUATIONS=6, HARD_BLOCK_CAP=2, 3-crash release, 7.5s ceilings).
YAGNI:
  - none — all eight tasks trace to report findings; Model-Tier Guard Override is documented and human-approved (not flagged).

NOTES: Spot-checked anchors verified accurate against templates/: CX-8 writeJson :3858-3861, bumpHandoffStallCount :474-487/:513, handleEvaluateCrash :1646-1655, withFileLock fail-open :206-208 + stale reclaim :161-175, runner emit paths :565-635 (exitCode only, no process.exit), createPayloadReference :71-95 (deadline checked once at t≈0), codex requiredBeforeCompletion :360-366 (lint/typecheck absent from package.json), MAX_JOURNAL_RECORDS=128 :791/:861, omp double-record (:54-56 chain + :772 direct call, no env on pi.exec :543-547), no cursor lane/dedupe/lock-budget in runSessionStop. Findings are spec-anchor corrections for the executor, not re-planning.

### Round 2 — 2026-09-21 · devin/swe-2
Status: Approved

COMPLETENESS:
  - Resolved: OMP-4 (with explicit deferral rationale — its fix overlaps the S3/S4 lock-policy work), OMP-7/8/10/11, CX-11–14, F-12 now recorded in PLAN §2 C44 queue and mirrored in INDEX.md.
CONSISTENCY:
  - Resolved: SPEC S2 extractExitCode anchor corrected to execution-ledger.mjs:406-424 (verified in source); TASK-002 Target Files + TASK-003 Dependencies updated; ledger chain 002→003→005 consistent with waves.
  - Resolved: SPEC S2 harness default now cites record-execution.mjs:72 (verified). Residual (minor): TASK-002.md:62 Interfaces still says "(:37 default)" — cosmetic; executor reads :72.
  - Resolved: SPEC S3 stale-reclaim now states min(LOCK_STALE_MS, caller's remaining budget) AND owner provably gone; live-pid locks never early-reclaimed; isPidAlive PID-reuse fix consistent (live pid ⇒ reclaim only at full LOCK_STALE_MS).
CLARITY:
  - Resolved: SPEC S8 OMP-6 rewritten async-only (async fs + deadline race / offload staging); the impossible sync-deadline option dropped.
  - Residual (minor): S1×S4 note not propagated — TASK-001 Interfaces still offers withFileLock without recording that post-TASK-004 it fails closed (journaled drop) rather than bounded-wait fail-open. Spec permits either; executor should prefer async-lock or record the choice in Discussion.
SCOPE:
  - Wave structure re-verified after TASK-002 retarget: W1{001,002,004,006} → W2{003} → W3{005,007} → W4{008}; no same-wave file conflicts; all task dependency declarations match the serialization chains.
YAGNI:
  - none.

NOTES: All Round-1 findings resolved; residuals are cosmetic/executor-guidance only. Minor: TASK-002 Verification Commands lack `node --check` on its new target execution-ledger.mjs — covered by plan-level §5 and by TASK-003/005 checks on the same file.
