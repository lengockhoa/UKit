# C97 — Evidence-first core hook reliability, module 1

## §1 Intent
User requests autonomous fullstack repair with full evidence and >=15 DISTINCT REAL bugs if reproducible; never fabricate quota. Module 1 success: external path scope no longer crashes this project-only checker, and infrastructure chain failures retain causal diagnostics without releasing skipped safety gates. All source findings remain candidates until actual RED. No product changes by planner. Canonical main base f0d4c08f03aadb79b09ac62ef0838446357bf6dd, version 3.4.22. Session model supplied as `unic-opus`; this exact ID is reported rather than an invented underlying suffix. Independent plan review follows before implementation.

## §2 Scope
Scope complexity: HIGH
Detected systems: [chain/path boundary, Stop/intent/resume, guard/platform safety, worktree copy-back, context/vision/router, release/integration]
Decomposition: 6 modules — module 1 planned now, modules 2–6 queued in INDEX. Queue draining is part of autonomous continuation: after reviewed module 1, planner expands module 2 before executors run it; do not close overall audit after these two fixes.

**In scope:** TASK-C97-001 owns stale-spec checker template/active twins, two regression tests and its evidence JSON; TASK-C97-002 owns runner template/active twins, its regression test and evidence JSON. Target paths are in task files and SPEC §6/11. All existing targets and new parents verified; new files explicitly marked. Same-wave tasks must not modify the same file. Neither task edits shared ledger/state; orchestrator merges after safe landing.

**Out of scope for this module, explicit queued rows:**
- MODULE-C97-02: Stop/intent/resume — parsed Command ignored; planning RUN forced fullstack; unknown transcript intent and historical done cursor; Skill intent and large-transcript scan. Candidates require independent RED, not assumed bugs.
- MODULE-C97-03: guard/platform safety — /dev/null metacharacters, patch `--- x`, uncovered writer forms, Windows protect-files backslashes. Preserve safety guarantees and all engine adapters.
- MODULE-C97-04: fullstack copy-back — committed/staged/add/delete/rename changes and cleanup safety. Preserve exploration worktrees; no force removal.
- MODULE-C97-05: context/vision/router — no-new-image notices, repeated agent notifications, matched latency/byte audit; bounded candidates only.
- MODULE-C97-06: consolidated integration/release — installed-project smoke, Claude/Codex/omp evidence, version/changelog/docs, Git push → GitHub Release → npm dry-run/publish → post-publish and explicit GitHub/tag/npm parity. Permanent publish authorization applies; no planner release. Plan exact commands after source-grounding this module.

**Phase 0 sweep disposition:** clean baseline except this planner's handoff writes; main commits 0053878a and f0d4c08f are docs checkpoints, not product fixes. INDEX C91–C96 rows done; ACTIVE idle; RUN C96 done; tasks contains only template, no stale task records or executor reports. HISTORY and C93–C96 plans carry no resumable tasks. queued contains only README, no sleeping live blueprint. `docs/TASKS.md` absent. Preserve C96 archive/history. Carry legacy queue explicitly: SO-008/SO-009 evidence gate unmet (8<9, INCOMPARABLE), roadmap GO measurement unavailable, planner-parity agent markdown gap. Historical C91 unaudited-file candidates remain outside this bounded audit unless source-evidenced in a later module; C95 decisions.tsv growth and detached route-task spawn remain candidates for module 5, not confirmed. C95 transient planner probe state is not tracked WIP. STATUS's stale parked-stash note must not trigger shared stash pop; no stash or exploration worktree modification authorized. Advisor unic-decision recognition and decision-runtime promotion/live-host E2E/C17 external cache contract stay deferred because unrelated/evidence-gated. No silent leftover omission. Before final closure, orchestrator preserves evidence-gated legacy rows in `docs/AI_HANDOFF/queued/README.md` (existing, verified), with reasons and next prerequisites, then removes only those deferred placeholder rows from active INDEX; actionable module rows are replaced by their executable task rows, never falsely marked done. Thus immutable index:all-done is satisfiable without fabricating legacy completion. Any newly actionable finding must be planned, not deferred merely to pass the gate.

## §3 Approach
Keep the project-only resolver strict; classify external absolute targets at the checker boundary and structure relative traversal/root errors. Preserve enforcing CLI exit 2 versus existing advisory CLI exit 0 for both safePatch.advisoryOnly config and UKIT_SAFE_PATCH_ADVISORY=1 override; the checker result stays blocked in advisory mode. Synthetic budget-exhausted results identify the scheduled-but-unexecuted step explicitly as unattempted, never as an attempted child. External skip is not authorization, and later gates still run. Runner adds provenance only in skippedFailClosed emission, not its bridge results, gate registry, budgets or decision ordering. Replay bounded already-captured non-overflow stderr once; generic systemMessage contains no raw diagnostic and is emitted only when stdout otherwise empty. This avoids invalid multi-document stdout and preserves overflow non-disclosure.

Rejected alternatives: catch every error and allow (weakens safety); broaden shared resolver (affects other writers); reattempt denied host plan path (forbidden); count fixtures or duplicate symptoms as bugs; combine all six systems into a mega-spec; chain independent tasks. Two tasks are independent and disjoint: one wave, max parallel two Sonnet/unic-code executors. Opus reviewer must differ from executor. Each task runs actual RED before product edit, GREEN, fresh targeted verification, independent rerun. Not reproducible → evidence disposition rejected, no invented fix; count only independently reviewed distinct root causes. Task budget validator is the authority; both files have target-count-only documented dismissals because mandatory twins/evidence belong to a single test cycle.

Evidence: planner-created `docs/AI_HANDOFF/benchmark/C97-evidence.json` (new) starts candidate-only. Executors own `C97-001-evidence.json` and `C97-002-evidence.json` (new, same directory), never the shared ledger. Logs on disk in evidence JSON/task reports; short returns. SPEC §7 defines fields. Five identical before/after fixture runs record milliseconds and UTF-8 output bytes with median/max and environment/base. >10% AND >20ms median regression requires reviewer explanation, not gate weakening. No token-savings claims. Worktree landing uses immutable base-relative complete changes including milestone commits and index/worktree changes; verify landing before cleanup. Never unstaged-only diff or force-clean unrelated work.

## §4 Test Plan
| Type | Test Name | Expected |
|---|---|---|
| happy | Internal unique strict Edit | status ok, specStatus exact (001) |
| happy | Successful chain | exit 0, stdout unchanged, no error (002) |
| regression | Absolute external temporary host plan | outside-project skip, exit 0, later sentinel executes; no external access (001) |
| empty edge | Missing file path | skipped/no-file (001) |
| security edge | Relative traversal/root target enforcing | blocked/invalid-project-target, CLI exit 2 and existing blocking systemMessage (001) |
| config/env regression | Invalid target advisory | blocked checker result; CLI exit 0 with ADVISORY/continuation stderr and no blocking systemMessage; independently config and env override (001) |
| regression/security | Missing internal anchor | blocked/stale-spec, exit 2 (001) |
| boundary | Nonexistent external target | outside-project skip before fs access (001) |
| regression | Exit 1 before later gate | exit 2, cause once with step/kind and skipped gates; sentinel absent (002) |
| empty edge | No diagnostic/stdout | one parseable generic systemMessage, no undefined (002) |
| budget edge | Budget spent before launch | exit 2; synthetic step budget-exhausted labelled unattempted, no undefined or sentinel execution; deterministic clock fixture, unchanged bridge result (002) |
| security edge | Overflow capture | exit 2, captured marker absent in both streams (002) |
| boundary | Long Unicode cause | at most 4096 UTF-8 bytes of excerpt plus marker, valid UTF-8 (002) |
| regression | Real decision/exit-2 priority | original reason, no chain-broke substitution, no second JSON document (002) |
| integration | Hosts, bridge and twins | normalized Claude/Codex/omp fixture outcomes; bridge unchanged; cmp equal (001/002) |

## §5 Verification
Actual package scripts read: `test`, `test:release-core`, `test:artifact`, `test:handoff`, `release:verify`, `docs:render:check`; **no lint/typecheck script exists**. Commands below run from `/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit`. Runtime/index and hook convention resolved neighbouring Vitest tests, so no empty selection or full-suite per-task default. `tests/index/c91SpecGuards.test.js` and `tests/hooks/hookChainFailureSurface.test.js` read for test layout/imports. New test parents verified.
```bash
# TASK-C97-001
yarn test tests/index/c97ExternalSpecPaths.test.js tests/hooks/c97ExternalSpecChain.test.js tests/index/c91SpecGuards.test.js tests/hooks/safePatchProtocol.test.js tests/hooks/transientFsRetry.test.js tests/index/indexCoreParity.test.js
cmp template_project/.claude/ukit/index/stale-spec-check.mjs .claude/ukit/index/stale-spec-check.mjs
# TASK-C97-002
yarn test tests/hooks/c97ChainFailureDiagnostics.test.js tests/hooks/hookChainFailureSurface.test.js tests/hooks/hookChainConsolidation.test.js tests/hooks/hookChainModuleSteps.test.js tests/hooks/hookChainSpawnUnavailable.test.js
cmp template_project/.claude/ukit/runtime/hook-chain-runner.mjs .claude/ukit/runtime/hook-chain-runner.mjs
# Planner budget gate
node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-C97-001.md
node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-C97-002.md
# Orchestrator boundary net (once, not per executor)
yarn test
# Consolidated release gate after all modules (once; read output, never duplicate)
yarn release:verify
```
Release module must source-ground shipping commands before becoming ready; no unverified release commands supplied here. No broad suites run during planning.

## §6 Acceptance
- [ ] TASK-C97-001: actual RED/GREEN for external scope and structured invalid target, strict internal checks preserved; FR-001.
- [ ] TASK-C97-002: actual RED/GREEN for dropped provenance; exit 2/decision priority/overflow security unchanged; FR-002.
- [ ] Both: mirrored pairs cmp equal; actual evidence with distinct root cause, host fixture labels, latency/output bytes; FR-003.
- [ ] Both: independent different-model reviewer reruns verification and records verdict; rejected/duplicate candidates not counted.
- [ ] Orchestrator module boundary: full test net once, safe complete landing, ledger merge and immutable predicate retained.
- [ ] Queued modules 2–6 and legacy deferrals remain explicit; overall audit is not claimed complete or shipped by module 1. Module 6 owns ultimate release/parity evidence.

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: Round1 advisory config/env and synthetic-unattempted budget coverage corrected; kept two independent tasks disjoint through per-task evidence JSON; documented validator target-count dismissals; explicit legacy/stash/evidence-gated deferrals; prohibited denied-path reproduction; distinguished module completion from overall shipping.
Known gaps: no RED or native live-host evidence yet (executors must produce it); >=15 is an audit goal, not two-task guarantee; modules 2–6 require bounded plans before execution; no lint/typecheck scripts exist; underlying provider model version is not supplied, so exact advertised ID unic-opus is recorded.

## Plan Review Log
### Round 1 — 2026-10-07 · independent reviewer unic-opus · Issues Found
1. Applied: invalid-project-target exit 2 is enforcing-mode only; preserve existing config and UKIT_SAFE_PATCH_ADVISORY=1 advisory exit 0. Added explicit TASK-C97-001 config/env regression and SPEC/PLAN matrix coverage.
2. Applied: synthetic budget-exhausted result denotes scheduled-but-unexecuted step, not an attempted child. Added deterministic TASK-C97-002 pre-launch budget fixture with exit 2, accurate kind, no undefined and no sentinel execution; aligned SPEC/PLAN.
RULES:201 mandatory wave-boundary full yarn test remains once by orchestrator; no per-executor broad suite. No product edits or RED/GREEN claims. Ready for second independent plan review.

### Round 2 — 2026-10-07 · independent reviewer unic-opus · Approved
Both advisory-mode and scheduled-but-unattempted budget contracts resolved. No remaining blocking planning findings; approval covers module 1 only, not implementation or shipping.

## Wave-repair addendum — TASK-C97-003 (authorized 2026-10-07)
### Intent and scope
Repair actual wave validator contamination only; module2 expansion remains deferred until module1 verdicts. Wave log `docs/AI_HANDOFF/benchmark/C97-module1-wave-test.log` lines 820–830 names render-vars failures from nested isolated checkout CHANGELOG/raw docs, final summary 4 failed files/5 failed tests. STATUS budget maintenance is already coordinator-owned, not a distinct runtime bug; planner must not edit STATUS or its archive. Task003 owns `src/core/docContracts.js`, existing `tests/consistency/docContracts.test.js` and new `docs/AI_HANDOFF/benchmark/C97-003-evidence.json`; no collision with 001/002 and no shared ledger write.
### Approach
Render-only directory descent excludes exact isolated checkout component prefixes `.claude/worktrees/` and `.worktrees/`; keep ordinary active .claude content, root instructions, lookalike directories and unrelated walker consumers enforced. Sibling roots outside current root are naturally outside traversal, not a new alleged defect. Reject blanket .claude skip, raw literal allowlists, disabling registry checks, deleting worktrees or modifying STATUS. One independently testable repair; actual disposable RED before edits, minimal GREEN and independent Opus rerun. Source signature and neighbouring Vitest fixture helpers read; source/tests/new evidence parent verified.
### Test plan
| Type | Test Name | Expected |
|---|---|---|
| happy | Clean active rendered files | render-vars passed true |
| regression | Nested .claude/worktrees raw literals | passed true; no nested path detail; fixtures unchanged |
| boundary | .worktrees under derived root | passed true; no isolated path detail |
| security | Active artifact unresolved | passed false with actual active file path |
| scope edge | Lookalike + sibling | lookalike unresolved still fails; sibling irrelevant |
| regression | Root instruction unresolved | passed false for CLAUDE.md/AGENTS.md |
### Verification and acceptance
Tests-map `src/core/docContracts.js` tests array resolves docContracts and agentRuntime contract; docRegistry added for integration. No lint/typecheck script exists.
```bash
yarn test tests/consistency/docContracts.test.js tests/core/agentRuntime/contract.test.js tests/consistency/docRegistry.test.js
node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-C97-003.md
```
- [ ] TASK003 implements SPEC FR-004 with actual RED/GREEN and fresh targeted independent review.
- [ ] Real active installed artifact/root checks remain effective; report contract/unrelated walkers unchanged; worktrees preserved.
- [ ] Unique task evidence contains actual commands/exits/root cause and matched measurements; no shared-ledger race or fabricated count.
- [ ] Coordinator full wave net reruns once after current suite completes and reviewed repair lands; executor never runs broad suite.
Addendum self-audit: coverage/grounded paths/real script/test expectations/file independence checked; candidate not yet counted. Existing module1 sections, reports and review log preserved. Model: unic-opus.

### TASK-C97-003 addendum review — 2026-10-07 · independent unic-opus · Approved
No blocking plan defects. Disposable RED, exact subtree pruning, active/root negative tests and independent rerun specified; task budget ok and whitespace check PASS. Approval covers this additive plan only, not implementation or release.

## Planner Report
PLANNER_MODEL: unic-opus
