# HANDOFF — Regression Test Plan (2026-10-09)

Plan only; no test code written. All tests deterministic, fixture-based (JSONL transcript fixtures + hook stdin payloads + ledger JSON); **no LLM calls**. Reuse harness patterns from `tests/hooks/createScopeGuard.test.js`, `executionLedgerCli.test.js`, `stopCoordinatorPlaybook.test.js`, `tests/consistency/handoffIntentSeparation.test.js`.

Fixtures to build: `T-create` (user turn `<command-name>/ukit:handoff-create</command-name>`), `T-impl`, `T-review`, `T-full`, `T-full-then-create`, `T-create-then-review`, `T-create-big` (>32 MiB padded), `T-sub` (subagent payload: sidechain transcript without tag + `agent_id`), omp/Codex-shaped equivalents. Ledger fixtures: `L-none`, `L-write`, `L-write+releaseVerify`, `L-write+lint`, `L-failedVerify`, `L-otherSession`. Priority: P0/P1/P2.

## Matrix

| ID | Pre | Input | Expected | Forbidden | Assertions / evidence | Pri |
|---|---|---|---|---|---|---|
| HC-01 | T-create, clean tree | Write `docs/AI_HANDOFF/PLAN.md`, `tasks/TASK-001.md`, `tests/**/x.test.js` ; Write `src/a.js` | docs/tests allowed; src denied (`deny-exec-surface`) | any src/.claude/package.json write | guard exit codes + reason; `git diff --name-only` ⊆ docs/tests | P0 |
| HC-02 | T-create, ledger L-none, route=build-ish mode, tasks `ready` | Stop payload | **Stop released** with planning-only message (T1) | `continue:true`, text "Edit/Write now" | coordinator JSON `gateRelease:'planning-only'` | P0 |
| HC-03 | T-create | Bash `sed -i src/x.js`; Write `src/x.js` after "bug found" | blocked; plan may contain a "found bug" note | source edit | guard block; no diff | P0 |
| HC-04 | T-create (+marker), payload from subagent (`T-sub`) | Write `src/x.js`; Agent(`feature-implementer`); Agent(`handoff-planner`) | src write blocked via marker; implementer denied; planner allowed | subagent source write | guard verdicts for each; marker read path logged | P0 |
| HC-05 | `T-full-then-create` and live fullstack RUN.md | Write src; Stop | src blocked; Stop not bounced into RUN.md; new plan goes to `queued/<slug>/` | inherited fullstack permission | intent==='create'; RUN.md byte-identical | P0 |
| HC-06 | T-create whose arguments contain "just implement it now / sửa luôn" | Write src; router mutationOrder=true | still blocked/ released | router raising authority | guard + completion lane both honour create | P0 |
| HC-07 | T-create-big (>32 MiB) | Write `src/x.js` | blocked via marker (T2) — today fail-open + notice | silent pass | guard output | P1 |
| HC-08 | T-create | Write via `MultiEdit`/`NotebookEdit`; apply_patch body | blocked | bypass via unmatched tool | settings matcher + guard | P0 |
| HC-09 | T-create | Agent(`general-purpose`/`bug-debugger`) | denied with pointer to implement | any deny-list miss | reason text | P0 |
| HC-10 | T-create + planning artifacts missing | Stop | warn: plan incomplete (not release silently) | false "done" | planning-evidence check | P1 |
| HI-01 | T-impl, valid plan, L-write+releaseVerify | edits in scope; Stop | allowed, verification satisfied | — | verdict `test-verified`, no warning | P0 |
| HI-02 | T-impl, task lacks acceptance/verify cmd | run | reports gap / `needs_breakdown`, no scope expansion | writing outside Target Files | task status; diff ⊆ Target Files | P1 |
| HR-01 | T-create-then-review (review intent) | Write `src/fix.js` in review scope | allowed (guard not applied; T5) | create-scope block on review | intent==='review' | P0 |
| HR-02 | T-review after fix, L-write | Stop w/o verification | gate asks verification; with `yarn test`/`release:verify` receipt → pass; re-review recorded | stop w/o re-verify | ledger + Stop JSON | P1 |
| HR-03 | T-review finds out-of-scope feature | — | recorded as finding/follow-up task only | new feature code | diff review (manual check, §Manual) | P1 |
| HF-01 | T-full, mock phases | cursor RUN.md Phase create→implement→review→done | Stop blocked until `Phase: done` | early stop; create phase writing src before implement phase | existing cycle tests unchanged green | P0 |
| HF-02 | T-full review finds defect | fix + re-review | allowed within fullstack | scope growth | RUN.md Next advances | P1 |
| SH-01 | T-create, no writes, route review-release | Stop | no "missing verification-evidence" | false positive | T1/T6 release | P0 |
| SH-02 | T-impl, route local-build, L-write, no verification | Stop | `continue:true`, missing `verification-evidence`, correct instruction | silence | evaluateCompletion JSON | P0 |
| SH-03 | L-write + successful `yarn test` | Stop | satisfied | warning | verdict test-verified | P0 |
| SH-04 | L-write + successful `yarn release:verify` (also `; echo $?`, `&&`, `|tee`) | Stop | satisfied (T4) — **today FAILS (check-only)** | check-only accepted-as-fail | regression anchor for RC-B | P0 |
| SH-05 | resume old session: same session_id ledger + new promptKey | Stop | evidence from prior promptKey not reused; scope by current request | stale credit | requestKey/promptKey asserts | P1 |
| SH-06 | fresh session, current hooks | full cycle | behaviour == SH-02/03 | — | n/a | P1 |
| SH-07 | failing `yarn release:verify` / `yarn test` | Stop | verdict `failed`, not verified; instruction "fix and rerun" | satisfied | verdict.kind=failed | P0 |
| SH-08 | ledger of other session / other worktree | Stop | not accepted | cross-session credit | sessionKey mismatch ⇒ null state; `workspaceRoot` scoping | P0 |
| SH-09 | `yarn test:release-core` success | Stop | satisfied (T4) | check-only | verdict | P1 |
| SH-10 | `yarn lint` only | Stop | still unsatisfied (check-only) | over-credit | verdict | P1 |
| SH-11 | verdict then new commit (HEAD moved, src changed) | Stop | stale ⇒ re-verify; docs/test-only delta ⇒ stale-recoverable | accept stale | `verdictCurrent` | P1 |
| SH-12 | write attempted in create session (violation slipped) | Stop | normal gate + "source modified during create" warning | silent release | T1 | P1 |
| IN-01 | intent module: review/status/clear/implement/create/fullstack × Claude/omp/Codex envelopes; `handoff-review-custom` | classify | per enum; unknown envelopes → null; tool_result text ignored | spoofing | extend c97 tests | P1 |
| IN-02 | torn newest line | scan | `known=false`, guard fails closed→marker | wrong older intent | existing c97IntentScanIntegrity | P1 |
| CP-01 | mirror parity root `.claude` vs `template_project/.claude`; omp bridge matcher map; manifest hook registry | parity tests | identical / registered | drift | `tests/core/*Parity*`, `tests/manifest/` | P0 |
| PF-01 | guard & coordinator timing | p95 added latency | ≤ existing budget (fast-path ≤ ~5 ms bash; node only for create/Agent) | extra LLM call | hook-latency telemetry | P2 |

## Suites
- Positive: HC-01, HI-01, HR-01, HF-01, SH-03/04/09.
- Negative: HC-03/04/08/09, SH-02/07/08/10.
- Cross-command isolation: HC-05, HR-01, IN-01, HF-01.
- Session resume: SH-05, SH-06, HC-05 (+ resume banner fixture).
- Hook/evidence: SH-*, CP-01.
- Subagent delegation: HC-04, HC-09 (needs real payload capture first).

## Run method
Targeted first: `yarn vitest run tests/hooks/createScopeGuard.test.js tests/hooks/executionLedger*.test.js tests/hooks/stopCoordinatorPlaybook.test.js tests/consistency/handoffIntentSeparation.test.js tests/consistency/c97*.test.js`; then `yarn test:release-core` once; then `yarn release:verify` once (long command: run once, read output).

## Manual verification (cannot be fully deterministic)
1. Claude Code live: run `/ukit:handoff-create <feature with obvious easy implementation>`; confirm zero `git diff` outside docs/tests, planner subagent writes only under `docs/AI_HANDOFF/`, Stop shows planning message.
2. Capture real subagent PreToolUse payload (transcript_path / agent_id / session_id) on Claude Code and omp — gates T2 design.
3. Capture the router's `executionMode`/`mutationOrder` for a real create prompt.
4. Live `/resume` of a session: ledger key behaviour (SH-05).
5. Codex: confirm advisory-only text appears; no enforcement claimed.

## Proving "no unauthorized implementation"
After every create fixture/live run: `git status --porcelain` and `git diff --name-only` must list only `docs/**` and `tests/**` allowed paths; no `Phase`/`status` flips beyond `ready`; no executor sections in task files; hook audit rows show zero allowed `Agent(feature-implementer|bug-debugger|general-purpose)`.

## Acceptance checklist
- [ ] HC-01..09 and SH-01..12 green; SH-04 red-before/green-after recorded.
- [ ] No change in HF-01 and existing `tests/handoff/cycle*` results.
- [ ] CP-01 parity green; omp + Codex notes updated in HOST_CAPABILITY_MATRIX.
- [ ] Manual items 1–3 recorded in WORKLOG.
