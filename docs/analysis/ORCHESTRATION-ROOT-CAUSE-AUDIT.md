# ORCHESTRATION — Root Cause Audit (2026-10-10, UKit 3.4.29 → 3.4.30 candidate)

Extends `HANDOFF-ROOT-CAUSE-AUDIT.md` (handoff authority + Stop semantics). Labels: CONFIRMED · FIXED · EXTERNAL BLOCKER · UNVERIFIED.

## 1. Status of the 14 known findings

| # | Finding | Status | Evidence |
|---|---|---|---|
| 1 | create crossed planning-only boundary | FIXED (prior wave) | `createDelegationGuard`, `handoffPhaseCompletion` tests green |
| 2 | completion gate blind to Handoff intent | FIXED | `resolveStopPhase` → `evaluateCompletion({phase})` |
| 3 | `release:verify` verdict incomplete | FIXED | `executionLedgerReleaseVerify` 19/19 |
| 4 | OMP child session id ≠ parent | CONFIRMED, mitigated | `parentSession` chain walk (max 3) |
| 5 | parentSession covers only identifiable lineage | CONFIRMED limit | missing lineage falls back to transcript scan / marker, fail-open with notice |
| 6 | missing lineage weakly enforced | CONFIRMED limit | see 5; known-protected workflow with *unverifiable* lineage is not widened (HD-11 test) |
| 7 | Claude spawned ~14 planners, no artifact | see §2 | live E2E result in FINAL-VERIFICATION |
| 8 | planner isolation / workspace ownership | FIXED in prompt+guard | create spawns without `isolation:"worktree"`; block-breaker stops identical respawn after 3rd refusal |
| 9 | OMP `boolean false schema rejects all outputs` | UNVERIFIED / not UKit | string absent from every UKit source; plain `task` and `handoff-planner` (repo agent config) both return output on omp 18.8.7 |
| 10 | OMP `stream_disconnected` | EXTERNAL (provider/gateway) | UKit deliberately does not treat it as quota (goal-status test) |
| 11 | load-sensitive release-core tests | FIXED (2 deterministic causes) | §3 |
| 12 | live-provider workflow verification incomplete | see FINAL-VERIFICATION | |
| 13 | docs/capability matrix stale | FIXED | WORKLOG, this set |
| 14 | uncommitted changes | ACCOUNTED | all preserved; see FINAL-VERIFICATION §git |

## 2. Planner spawn loop (finding 7)
Trace: user command → `handoff-create.md` Step 2 → Agent(handoff-planner) → hook refusal or worktree isolation → model respawns. Root cause chain: (a) an isolated worktree discards `docs/AI_HANDOFF/**` so "no artifact" looked like failure; (b) every refusal said only `BLOCKED`, so the model retried with a new agent (field evidence: 140 respawns, ~22M tokens). Fixes already in tree: no-isolation instruction + do-not-respawn rule in `handoff-create.md:158`, `block-breaker.mjs` (3rd identical refusal gets a STOP directive). Residual: breaker is advisory — a model may still ignore it (bounded by the Stop gate, not by hard kill).

## 3. Load-sensitive tests (finding 11)
| Test | Cause class | Fix |
|---|---|---|
| `tests/index/routeResolver.test.js` BL-019 | shared-state race: detached hook writers (decision shadow/run state) still creating files under `.ukit/storage` while `fs.rm` ran → `ENOTEMPTY` | `fs.rm` with `maxRetries:8,retryDelay:50` |
| `tests/hooks/executionLedger.test.js` rotating replay loop | too-short timeout: ~250 ledger CLI spawns = 2.7 s alone, >5 s default under parallel suite | explicit 30 s budget on that one test (work is fixed, not a hang) |
Not changed: global timeouts.

## 4. Routing gaps (CONFIRMED by probe, now FIXED)
Greetings routed `shared-edit` (mutating) through the full pipeline; Vietnamese edit verbs (`sửa/đổi/thay`) missing; `đừng sửa code` still attached debugging-toolkit; no reference/clone/SQL/reuse/run-all signals.

## 5. Playbook utilization gaps (CONFIRMED, FIXED)
Playbook was only a text cue (`read playbooks/<id>.md`); nothing recorded selection reason, loaded, steps done/skipped, outputs; only bug-fix had a hard gate. Now: `ledger.playbookTrace` (bounded, no LLM), advisory-only for non-bug-fix.

## 6. Source discovery gaps (CONFIRMED, FIXED)
`checknull`≠`check_if_is_null`; no global-registered function symbols; SQL had no references/columns; caller detection name-only; no fallback when index build fails.

## 7. Goal/cycle gaps (CONFIRMED, FIXED)
No cycle-vs-goal distinction; `done` with no ExitPredicate released on phase; no quota pause; no resume claim; no run-all intent.
