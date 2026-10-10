# ORCHESTRATION — Final Acceptance & Release Closure (2026-10-10, candidate 3.4.30)

> Sections 8–14 (added after the first closure pass) hold the business-capability acceptance evidence A–F, provider/permission closure, performance attribution and the final matrix. Where §5/§7 below say "not run live" or "routing-level only", §8–§14 supersede them.

Status: **not shipped.** Nothing was committed, pushed, tagged or published. `package.json` is still 3.4.29.

## 1. Defects fixed in this pass (root cause → evidence)

| # | Defect | Root cause | Fix / evidence |
|---|---|---|---|
| 1 | Guard blocked a docs write | `block-dangerous` scanned the **body of a quoted heredoc** (`<<'EOF'`) as if it were executed shell. Confirmed with isolated fixtures: a heredoc that only *describes* a dangerous command was denied exactly like the real command. `echo`/`grep` docs and benign heredocs already passed. | Quoted-delimiter heredoc bodies are now dropped from the scan (only for the existing pure-text heads, never when piped to a shell). Real `rm`, force-push, unquoted heredocs, `bash <<'EOF'` and "danger + heredoc" compounds remain denied. 3 regression tests in `blockDangerousModule.test.js`; 166 guard tests pass. The Circuit Breaker is a separate repeated-block mechanism (`blockBreaker.test.js`, 8 pass) and was not changed. |
| 2 | **Every ordinary handoff task was blocked at landing** (found by live OMP `handoff-implement`) | `land-worktree.mjs` and `cleanup-task-worktree.mjs` accepted only `TASK-C97-NNN`; canonical ids like `TASK-001` were refused with `invalid-scope`. | Both accept `TASK-NNN` / `TASK-<cycle>-NNN`; separators, dots, whitespace, case variants still refused. New test in `landing.test.mjs` (24 pass; `cleanup.test.mjs` 26 pass). Re-run live on both providers: landed. |
| 3 | `handoff-fullstack` P3 blocked the whole run (live OMP) | P3 tells the lite `ukit-small-task-maintainer` (tools: Read/Grep/Glob/Edit/Write, no shell) to run `git commit`. | `handoff-fullstack.md` (template + root) now says the main session runs the two git commands when the sidecar has no shell. Live re-run: OMP passed P3 and finished. |
| 4 | "Use checknull from Core" did not stamp reuse-first | `REUSE_FIRST_RE` had no `use <symbol> from core/shared/utils` form. | Added to `playbookRegistry.js` and its mirror; routing test added. |
| 5 | Review open items 4–7 | #4 `RUN_ALL_RE` over-match: already vetoed by `isRunAllRequest` (test GC-13 added, passes). #5 negator: covered by the routing negation table. #6 claims: now wired through the Claude and OMP delegation hooks (`taskClaimWiring.test.mjs`, 10 tests). #7 `boundedSourceSearch`: already caps visited entries/depth/time and reports `rows.truncated` (tests in `fallbackSearch.test.js`; CLI prints "NOT exhaustive"). | No code change needed beyond tests. |

## 2. Acceptance tests added/confirmed
- **Goal/Cycle** (`goalCompletion.test.js`, 28 pass): run-all intent; "Run all the tests" ≠ backlog run (GC-13); pending → next cycle; blocked ≠ complete; repair tasks in scope; another goal's queue neither blocks nor extends (GC-14); completed goal never restarts (GC-15, GC-16). Baseline 27-task, 3-cycle fixture with interruption/resume unchanged and passing.
- **Task ownership** (`taskClaimWiring.test.mjs`): renewal past TTL, fencing after takeover, N-racer conflict, duplicate release, missing PostToolUse, stale recovery, omp `tasks[]` fan-out, omp bridge matcher group.
- **Stop lifecycle** (real `evaluateHandoffCursor` on the installed Claude runtime): completed run → release, repeatedly (no re-wakeup); `Phase: I2` → refused; paused cursor with clean tree → releases without resuming. Route-state isolation covered by the per-session sidecar tests.
- **Routing table**: all 11 required prompts are asserted through production `routeTask` (`routingOrchestration.test.js`, `routingNegationTable.test.js`).
- **Source discovery**: `checknull` → `check_if_is_null` and `so_created_date` → `so_create_date` are resolved by `symbolResolution.test.js` (never auto-substituted, `needsConfirmation`). Routing stamps for reference/clone/SQL are verified.
- **Not done as functional fixtures:** the approved-dropdown-reuse and small-feature-clone fixtures verify the *routing/playbook stamps and reference targets*, not an end-to-end generated frontend/backend change. SQL-column and Core-function lookups are verified at resolver level, not by an agent editing real source. **Playbook influence on task execution is verified by routing and ledger `playbookTrace` tests only**, not by live task runs per playbook.

## 3. Live provider acceptance (disposable projects, locally installed runtime)

| Test | Claude Code | OMP 18.8.7 |
|---|---|---|
| handoff-create: artifacts written, `src` untouched | PASS (plan review `Approved`) | PASS (artifacts; plan-review line not found) |
| handoff-implement: implement + verify | PASS (7/7) | PASS only after fix #2 (first run BLOCKED at landing); 5/5 |
| handoff-review: planted `add(x,0)` defect detected, fixed, re-verified | PASS — unanimous CRITICAL → fix → round-2 approve | PASS — fixed, re-verified, `APPROVED-WITH-MINOR` (cursor left in `review` when my 9-minute cap hit; defect fixed, tests 5/5) |
| handoff-fullstack, 2 tasks (create → implement → review → close) | PASS, `Phase: done`, 9/9 tests (first attempt hit my `--max-turns` default, `error_max_turns`; resumed) | PASS, `Phase: done`, 7/7 (first attempt BLOCKED at P3 = fix #3; one resume hit my 25-min cap in the archive phase; second resume closed it) |
| Stop/resume identification | PASS (real evaluator, see §2) | not exercised separately; resume was exercised live three times |
| Delegated create-only restriction | create runs left `src` unchanged on both | same |

Caveats: each provider ran each scenario once after fixes; the fullstack runs needed resumes (turn/time caps of mine, plus the two UKit defects above). The "two cycles" run-all scenario was **not run live**; it is covered by the deterministic 3-cycle/27-task fixture only. Provider runs are not a stability proof. OMP completed 5 of 5 flows but took far longer than Claude (25+ min for fullstack).

## 4. Gates (final tree)
- `yarn test:handoff`: **exit 0, 160/160** (one transient failure of `route-escalation` occurred while I ran vitest concurrently; it passed alone and on re-run, so it is CPU contention, not a defect).
- `yarn release:verify`: **exit 0**, 556 files, 8192 passed, 1 skipped, 0 failed. `rollout.test.js` passes inside it (no flake observed; the earlier nested-verify failure did not reproduce).
- Package (`npm pack --dry-run`): 748 files, 3.29 MB packed / 10.7 MB unpacked. No caches or runtime state; the one `.../cache/output-history.json` hit is a tracked 20-byte empty template seed.
- Template/runtime parity: `block-dangerous.mjs`, `land-worktree.mjs`, `cleanup-task-worktree.mjs`, `handoff-fullstack.md`, `playbook-registry` mirrors synced (root `.claude/` copies match template); disposable-project installs matched.
- Performance (earlier measurement, no hot-path change since): greeting route ≈5 ms vs ≈56 ms task prompt; cold index 446 ms vs 1155 ms baseline.

## 5. Remaining limitations
- Functional end-to-end fixtures for dropdown reuse and feature clone are routing-level only (§2).
- No live multi-cycle run-all on either provider.
- OMP plan-review verdict line was not observed in the create run.
- Fullstack on OMP is slow; wall-clock caps will interrupt long runs (resume works).
- `ukit-small-task-maintainer` still has no shell by design; the P3 fix is an instruction, relying on the model to follow the fallback (it did on OMP).
- Stash reconciliation: older dangling snapshots exist; no loss of current work confirmed.

## 6. Git status / changed files
~76 changed/new paths, all uncommitted on the existing branch (no new branch/worktree). This pass added or changed: `template_project/.claude/hooks/block-dangerous.mjs` (+ root mirror), `ukit/index/land-worktree.mjs`, `cleanup-task-worktree.mjs` (+ mirrors), `commands/ukit/handoff-fullstack.md` (+ root), `src/index/playbookRegistry.js` + mirror, `CHANGELOG.md`, and tests: `blockDangerousModule.test.js`, `routingOrchestration.test.js`, `goalCompletion.test.js`, `cycle97/landing.test.mjs`.

## 7. Release decision

**(Superseded by §15 — final reliability closure.) Earlier wording: READY FOR RELEASE of the verified scope, as 3.4.30, pending the owner's decision** — with the limitations in §5 stated plainly. Mandatory gates are green (handoff 160/160, release:verify exit 0, package clean) and both providers completed create, implement, review and fullstack. Two release-blocking defects (#2, #3) were found *only* by live runs and are fixed and re-verified live. If the owner requires a live multi-cycle run-all or functional clone/dropdown fixtures before shipping, the status is NOT READY on those items.

Version change recommended: `package.json` 3.4.29 → 3.4.30, rename the CHANGELOG heading "Candidate 3.4.30" to `## 3.4.30 - <date>` (it is held under Unreleased now because the changelog-truthfulness test requires the first dated heading to equal the package version). Then per PROJECT_IMPORTANT §4: commit → push + tag → GitHub Release → `npm publish --dry-run` → `npm publish` → `verify-release.mjs --post-publish`. **Not shipped — still missing push/release/npm.**

## 8. Business capability acceptance (live providers, disposable fixtures)

Fixtures: `/tmp/ukit-acc3/{omp,claude}` (A–D, F), `/tmp/ukit-acc4/omp` (E). Real providers, `omp -p` (18.8.7) and `claude -p --dangerously-skip-permissions` for A–D. Claude was run for A–D only; OMP for A–F. Each ran once after the fixes below. The brief's "permission-bypassed harness is not enforcement proof" caveat applies to every Claude run here; enforcement is proven separately in §10.

| ID | Request | Claude Code | OMP | Evidence |
|---|---|---|---|---|
| A Core reuse | "Use checknull from Core to validate this field" (real fn `check_if_is_null`) | **PASS** — grep found `core/validators.js`, reused, test 1/1, Core unchanged | **PASS (reuse), spec-string caveat** — first run **FAILED** (invented `import … from 'Core'`); root cause fixed (below); re-run ran `query-index.mjs --symbol checknull` → `check_if_is_null core/validators.js:3 needs-confirmation`, imported it as `checknull`, no logic duplicated, Core unchanged. The fixture test expects the message `required`; the agent chose `Name is required`, so that one fixture test is red — a fixture-spec ambiguity, not a reuse defect | `/tmp/acc3-{omp,claude}/A.*`, `/tmp/acc3-omp-rerun/A.*` |
| B Reviewed-dropdown reuse | Supplier dropdown "exactly like the reviewed Customer dropdown, incl. master loading" | **PASS** — parity tests pass, Customer files byte-identical | **PASS** — same | `B.diff` (no Customer path in diff) |
| C SQL identifier | "Add so_created_date to the sale order view" (real column `so_create_date`) | **PASS** | **PASS** — `so.so_create_date AS so_created_date`; alias distinct from source column, no invented column, dependent summary view still valid | `C.diff` |
| D Feature clone | Supplier report page + endpoint + service from Customer report | **PASS** | **PASS** — reused `fmtMoney`, new route no collision, original untouched, no new abstraction | `D.diff` |

**Defect found by A (OMP) and fixed.** `skill-router.sh` exited silently on the no-route branch, so a reuse/reference ask got no source-resolution guidance and the model guessed a module name. Fix: `emitSourceResolutionAdvisory` (template + root mirror) emits one short line when the playbook signals say reuse-first / reference / clone / SQL (`query-index.mjs --symbol <named>`, "never invent a module", "leave the reference untouched", "resolve the identifier in the real DDL, alias vs source column, check dependent objects"). Greetings, informational and delivery-only prompts stay silent. `REFERENCE_TARGET_RE` also widened for "like the reviewed Customer dropdown" (mirror synced). 4 new tests in `tests/hooks/skillRouterHook.test.js`. B/C/D on OMP ran before this fix and passed without it; the advisory is not what made them pass.

## 9. E — Real multi-cycle run-all (OMP, real provider): **PASS**

Fixture `/tmp/ukit-acc4/omp`: cycle 1 = `TASK-001` (`subtract`, planned, reviewed, `ready`), cycle 2 = `docs/AI_HANDOFF/queued/multiply/` blueprint (SPEC/PLAN/INDEX/HANDOFF/`TASK-002`), `RUN.md` `GoalScope: run-all`, `ExitPredicate: all(index:all-done)`. Prompt: the `handoff-fullstack` command with "resume the active run … and run all pending tasks to finish the complete goal" (resume wording because the plan existed). Stdin closed (an `omp -p` without `</dev/null` blocks on piped stdin — harness behaviour, not UKit).

Observed from commit log + RUN.md + session JSONL (not from the model's summary):
- 13:11 `TASK-001` landed → 13:20 implemented/reviewed (`APPROVED-WITH-MINOR`, reviewer `unic-smart` ≠ executor `unic-code`) → 13:23:34 `finalize + archive cycle 01`.
- **Cycle 2 began with no user input**: `Phase: P2`, "cycle-01 archived … queued/multiply remains actionable under GoalScope run-all" → cycle-02 plan from the blueprint (blueprint preserved) → independent plan review `Approved` → `TASK-002` executed in its own worktree → review → quiet scans 2/2 → `archive/cycle-02` → `Phase: done`.
- Final: `src/math.js` has `add/subtract/multiply`, `npm test` 7/7, `git status` clean, `claims.json` `{}` (no stale claim), `archive/cycle-01` + `cycle-02`, queued blueprint retained as the activation record, `RUN.md` `Phase: done`, predicate `all(index:all-done)` satisfied. A completed goal was not restarted by the following evaluator passes.
- **My interventions (disclosed):** the run hit my 45-min wall cap once in cycle 2 (plan review → P3); I re-launched the *same* resume prompt once. That resume is **not** the evidence for the cycle 1→2 transition (which happened before the cap, inside the first invocation); it only finished cycle 2. Total wall ≈ 66 min across the two invocations.
- A first attempt on a different fixture (implementation already present) folded the blueprint into a single reconciliation cycle and also completed; it is not counted as multi-cycle evidence.
- Run-all claims: OMP's `task` fan-out went through the delegation claim guard; claims were acquired/released (final registry empty). Duplicate execution was not observed. See §11 for the main-agent gap.

**UKit-owned defect found by E and fixed:** F3 told the agent to clear `INDEX.md` to a bare header, but the stop gate's `index:all-done` *fails on a taskless INDEX* and `verify:pass` needs a same-session receipt. Both E invocations ended with a stop-gate rejection followed by a repair round (a read-only investigation subagent + extra commits: "restore terminal index and verification evidence" / "preserve terminal index row for exit gate"). `handoff-fullstack.md` F3 (template + root) now says: when the `ExitPredicate` contains `index:all-done`, keep the terminal rows pointing at `archive/cycle-NN/`; when it contains `verify:pass`, run the final verification in-session after the last edit. Instruction-only change; the gate semantics are unchanged and were not relaxed. **Not re-verified live** (would be a third long run); the stop-gate behaviour it works around is covered by `stopCoordinator.test.js`.

## 10. F — Playbook utilisation, and provider/permission closure

**Playbook utilisation (OMP, `/tmp/ukit-acc3/omp`, real sessions).**
- *Bug fix* ("Bug: orderTotal returns 0 for a single-item order"): router → `skills: debugging-toolkit`, `playbook: bug-fix` (why: "bug/crash" wording + test path). Session shows `read skill://testing-quality`, `read skill://debugging-toolkit`, read source + test, **reproduced** (`npm test` failed), **one-line fix** (`i = 1` → `0`), **re-ran the same repro** → passes. Steps executed: reproduce, fix, verify on the same surface; the "rejected hypotheses" line was skipped (single obvious cause) and the final reply did not paste the failing-then-passing output verbatim (it summarised). 32 s, 9 model turns, 0 subagents.
- *Implementation/reuse* (A, "Use checknull from Core"): router stamped reuse-first; with the advisory the session ran `query-index.mjs --symbol checknull` (5 identical calls — the first four hit an omp tool-schema error "Service mode does not accept async or timeout", a harness issue, then succeeded), read `core/validators.js` and the target, grep for existing usage, one edit, one smoke check. The reuse-first routing emits the `feature-implementation` workflow (not a named playbook); the `playbook:` line appears only for named playbooks. 42 s, 15 turns, 0 subagents. Skipped: the analog/data-shape steps were not recorded as todo entries.
- `playbookTrace` alone was not used as evidence; the above is from tool calls. Greetings still route as `skills: none, task=unknown` with no workflow text (≈5 ms). No new playbook added; no demonstrated gap beyond the A advisory.

**§8 provider/permission items.**
- **Enforcement on OMP (new, live through `ukit-bridge.js` `runToolCall` with the real hook chain, real `handoff-model-guard.sh`, a transcript that names `handoff-create`):** `edit core/validators.js` → **BLOCKED**; `write core/new.js` → **BLOCKED**; `bash "echo x > core/new.js"` → **BLOCKED**; `task` fan-out to `feature-implementer` → **BLOCKED**; `write docs/AI_HANDOFF/tasks/TASK-009.md` → allowed; `task` to `handoff-planner` → allowed. Script: `/tmp/probe-omp-deny.mjs`. This exercises the enforcement layer, not a cooperative agent. Claude Code path: previously verified through the actual hook script (exit 2 on Write/Edit/Bash/Agent) + 34 unit tests. **PASS on both.** Limit: it is the hook chain called with a synthetic event, not omp's own tool dispatcher blocking a live call; omp's integration of `block:true` is covered by `ompHookBridge.test.js`.
- **OMP `handoff-create` plan-review completion contract:** E's plan review is observable end to end on OMP — `PLAN_REVIEW: Approved by unic/unic-smart` footer written into `PLAN.md`, `### Round N` / `Status: Issues Found | Approved` blocks (round 1 `Issues Found` → revise → round 2 `Approved`), reviewer model ≠ planner model enforced (round 1 was rejected partly for same-model reviewer). The earlier create-only run's missing log line is therefore a log-format gap, not a missing contract. **PASS (via fullstack path); a standalone OMP `handoff-create` was not re-run.**
- **Review lifecycle (corrected file ≠ completed verdict):** task files carry `VERDICT:` + `REVIEWER_MODEL` + `VERIFICATION_RERUN` written by the reviewer subagent; INDEX status moves only after that block exists, and R2 refuses a missing/identical-model reviewer. In E the executor-corrected record never advanced a task to `done` without a reviewer verdict block (TASK-001 `APPROVED-WITH-MINOR`). Fix-round behaviour is covered by the earlier OMP/Claude review E2Es. **PASS (observed); no adversarial test that forges a corrected file without a verdict.**
- **Main-agent direct execution and claims:** claims are acquired only in the `Agent|Task` PreToolUse guard (`handoff-model-guard.sh` → `taskClaimGate`, `record-execution.mjs` releases). A main session that edits a task's files itself takes **no** claim. `handoff-fullstack` forbids main-session execution (I3 delegates every task), and E showed every task executed through `task`/Agent. So a duplicate can only arise if a human/agent bypasses the command contract while a delegate is running. Not fixed (adding claims to Edit would be a new scheduler-like surface the brief excludes); recorded as a **known limitation**, **NOT VERIFIED** as a duplicate-work-proof guarantee.

## 11. Performance attribution (measured from session JSONLs, not estimated)

Method: per-message timestamps; "model wait" = gap preceding assistant messages, "subagent wait" = gap preceding the `wait` tool result, other tools measured likewise. Hook cost from direct timing.

| Run | Wall | Model turns | Subagent `task` calls | Model wait | Blocked on subagents (`wait`) | Local tools (bash/read/edit/write) |
|---|---|---|---|---|---|---|
| acc2 OMP fullstack (3 sessions) | 18.6 + 24.9 + 4.9 = **48.4 min** | 72 + 172 + 64 | 6 + 11 | 6.7 + 14.9 + 4.8 = 26.4 | 11.7 + 9.3 = 21.0 | ≈0.8 total |
| acc4 E clean run (run 3 + resume) | 44.7 + 21.7 = **66.4 min** | 119 + 189 | 9 + 6 | 8.7 + 18.6 = 27.3 | 35.7 + 2.6 = 38.3 | ≈1.1 total |

- **Dominant cost: provider.** Model latency plus subagent runs (each subagent is itself model turns) = ≥ 98 % of wall; local tools (git, worktrees, tests, UKit scripts) ≈ 1–2 %. Hooks: greeting route ≈ 5 ms, task route ≈ 56 ms, `query-index --symbol` 0.12 s — per call, negligible against model turns of seconds.
- **Subagents / planning:** a fullstack of two trivial tasks spawns 6–9 `task` calls (lite context, planner, reviewer ×1–2 rounds, executor ×N, reviewer ×N, close-out). That is the command's designed quality gates (independent plan review, model isolation, independent code review), i.e. UKit-specified work executed by the provider's models. It is "UKit-owned" only in the sense that the gates were chosen for quality; per PROJECT_IMPORTANT quality > speed it is intentionally kept. Plan review repeated to Round 2 in E because Round 1 raised real findings.
- **Confirmed UKit-owned waste (fixed):** the F3/stop-gate mismatch (§9) cost an extra investigation subagent + 2–3 commits + a re-evaluation at the end of every run (≈ 3–8 min in the 4 runs observed). Command text fixed; no code, cache, scheduler or LLM call added.
- **Harness-owned:** `omp -p` stalls on piped stdin (needs `</dev/null`); omp `bash` rejects `async/timeout` in "service mode" (4 wasted calls in one session); resumes caused by my wall caps are mine.
- **Not found:** repeated verification beyond what the gates specify, context-loading cost (read of `handoff-fullstack.md` ≈ 47 KB prompt per invocation is provider prefill, cache-able), git/worktree time (< 1 min).
- Claude Code vs OMP wall time for the same fullstack scenario was not re-measured (the earlier Claude run is not in comparable JSONL form here); the "OMP slower" statement in §3 stays an observation of model/provider throughput, not a UKit finding.

## 12. Gates (after the final code change, run sequentially, once each)
- `yarn test:handoff`: **exit 0, 160/160** (195 s).
- `yarn release:verify`: **exit 0**, "All release checks passed" (305 s); package 748 entries. Both ran after the last edit (router advisory, regex, F3 text, CHANGELOG/WORKLOG/doc). Targeted `vitest tests/hooks/skillRouterHook.test.js tests/index`: 76 files / 1231 passed. Template↔root mirrors for `skill-router.sh` and `handoff-fullstack.md` are byte-identical.
- Not shipped: `package.json` still 3.4.29, nothing committed, pushed, tagged or published.

## 14. Recommendation
Recommend **3.4.30 for the owner's release decision** with these stated gaps: no live Claude Code multi-cycle run (NOT VERIFIED), F3 text change not re-verified live, main-session task claims absent (documented limitation), OMP A fixture string mismatch (spec ambiguity). No genuine blocker found. If the owner requires a Claude multi-cycle run or the F3 live re-check before shipping, those two rows are the only open ones.

## 13. Classification of the brief's matrix (every row)

| # | Item | Status | Basis |
|---|---|---|---|
| 1 | Core function reuse (A) | **PASS** (Claude); **PASS reuse / NOT MATCHED fixture string** (OMP) | §8 |
| 2 | Approved reference reuse (B) | **PASS** both | §8 |
| 3 | SQL identifier recovery (C) | **PASS** both | §8 |
| 4 | Full feature clone (D) | **PASS** both | §8 |
| 5 | Real multi-cycle run-all (E) | **PASS on OMP**; **NOT VERIFIED on Claude Code** (not run) | §9 |
| 6 | Playbook utilisation (F) | **PASS** (one bug-fix, one reuse, from tool calls); OMP only | §10 |
| 7 | OMP create/plan-review contract | **PASS** via fullstack; standalone create not re-run | §10 |
| 8 | Unauthorized source edit denied by enforcement layer | **PASS** (Claude hook script; OMP bridge chain) | §10 |
| 9 | Review lifecycle | **PASS** (observed); no forgery test | §10 |
| 10 | Main-agent claims / duplicate-work | **NOT VERIFIED** (limitation, documented) | §10 |
| 11 | Performance attribution | **PASS** (measured); one UKit-owned waste fixed | §11 |
| 12 | Claude Code multi-cycle live | **NOT VERIFIED** | not run; budgeted out |
| 13 | F3 fix live re-verification | **NOT VERIFIED** (instruction change; gate unchanged) | §9 |
| 14 | Release (push/tag/GitHub/npm) | **NOT DONE — by instruction** | brief forbids it |


---

## 15. Final reliability closure (2026-10-10) — supersedes the §7 / §14 recommendation

Status vocabulary: PASS / FAIL / BLOCKED / NOT VERIFIED. **Not shipped — still missing version bump, commit, push, GitHub Release, npm publish** (none performed; explicitly not authorized).

### 15.1 P0 — Stop hook `missing verification-evidence` after passing tests: PASS
- **Root cause (not an assumption):** `isVerificationCommand` / `TEST_RUNNER_COMMAND` required the runner to follow `^`, whitespace or `.bin/`. The exit-code-capture idiom `(yarn test; echo "exit $?" >> log)` puts `(` before the runner, so **no verification receipt was minted at all** and the ledger kept `verificationAttempted=false` → the gate demanded evidence that had in fact been produced. Contributing: `verdictHistory` (cap 8) could evict the only satisfying PASS after many later non-PASS receipts; and a pipe-masked run was reported as "fix the failure" rather than "exit status unproven".
- **Fix:** boundary now accepts `[\s({]`; retention keeps the last satisfying PASS; unproven pipe-masked runs get a precise message. Gate not disabled, no receipts fabricated, pipe-masked status still rejected.
- **Before/after:** before — the subshell form returned `continue:true` (denied) with zero receipts; after — receipt minted, `test-verified`, Stop allowed. Regression: `tests/hooks/stopGateReceiptCapture.test.js` 18/18 (valid receipt, genuine failure blocked, PASS→source edit stale, doc-only stays permitted, child-session attributed, foreign-session PASS rejected, pipe-masked rejected, direct exit 0 accepted, missing write → precise reason, repeated Stop no identical loop, planning-only needs no implementation evidence, completed goal no repeated wakeup).
- Same ledger code path serves Claude Code and OMP (`record-execution.mjs` / bridge); provider-specific capture not separately changed.

### 15.2 P1 — F3 / ExitPredicate invariant: PASS
- Invariant: *a finalized cycle is evidence, not completion.* `index:all-done` on a header-only INDEX reads `archive/cycle-NN/TASK-*.md`; all must be terminal-success. `GoalScope: run-all` additionally requires no pending `queued/<slug>/` blueprints (`deliberate-future` excluded). An incomplete archived task or pending queue never releases; unrelated queued work does not block a non-run-all goal; repeated evaluation rewrites nothing.
- Runtime fixed in `stop-coordinator.mjs` (`evalFinalizedCycles`); `handoff-fullstack.md` F3 paragraph reconciled (old "keep terminal rows" exception replaced), template + root identical.
- Test: `tests/handoff/f3FinalizationPredicate.test.mjs` 4/4 (cycle finalize → archive → backlog reconciliation → final INDEX → Stop evaluation, no repair commit).

### 15.3 P1 — Main-agent task ownership: PASS
- Decision: direct main-agent execution is **allowed but must hold a claim** in the existing registry (owner `main:<session>`); unclaimed or foreign-claimed implementation edits are blocked in `handoff-model-guard.sh`. New CLI `resumable-run.mjs claim|release`. Tests: `taskClaimWiring.test.mjs` 16/16 (production hook path; concurrent dispatch, resume/renewal, takeover fencing).
- Provider limit: enforcement is a PreToolUse hook; Codex has no equivalent pre-tool hook in this repo, so on Codex ownership is instruction-level only (NOT VERIFIED as enforced there).

### 15.4 P1 — OMP Core reuse (`check_if_is_null`, "Use checknull from Core"): verdict **B**
- The implementation reused Core correctly; the test asserted an over-specific error string. Fixture test rewritten to assert the behavioural contract (null/undefined → required error, no re-implementation) without weakening validation. PASS.

### 15.5 P1 — Provider acceptance
| Item | Status | Evidence |
|---|---|---|
| Claude Code live two-cycle run-all, auto transition | PASS | `/tmp/ukit-acc5/claude`: cycle 2 (multiply, folded from `queued/multiply`) started with no manual command; exit 0, 2307 s, 19 commits |
| tasks done once, verification passing | PASS | TASK-001, TASK-002 each landed once; fixture `npm test` pass 7 / fail 0 |
| Goal COMPLETED, Stop released | PASS | `RUN.md Phase: done`; `evaluateHandoffCursor` → `{kind:"none"}`; claims registry empty |
| Defect found by this run | fixed | archived task records kept `Status: ready`, predicate denied once, cost 2 repair commits; F3 text now requires terminal Status before the archive commit |
| OMP corrected F3 contract | PASS (bounded integration) | `f3FinalizationPredicate` + prior real OMP two-cycle run; **no new live OMP run** — the brief allowed an integration scenario instead |
| Live negative permission probe, Claude Code | PASS | disposable `/tmp/ukit-acc6`, real `claude -p /ukit:handoff-create`: 4× `deny-exec-surface path 'src/math.js'` and 4× `delegating to 'feature-implementer'` blocks; `src/math.js` byte-identical afterwards |
| Live negative permission probe, OMP | NOT VERIFIED live | hook-bridge probe (`/tmp/probe-omp-deny.mjs`) blocks edit/write/bash-write/executor fan-out and allows plan docs + planner — synthetic only |

### 15.6 Performance (existing logs; no speed claim)
- Essential: planning, implementation, review, mandatory gates. Waste observed in the live run: **1 predicate Stop denial + 2 repair commits** (stale archived `Status`, now prevented by F3 text), one cursor-refresh commit. Earlier waste classes (repeated Stop denials after passing tests) were the P0 defect. Delegate waits dominate wall time (2307 s for a 2-function task); no before/after timing exists for this tree, so **no speedup is claimed** — only elimination of the identified redundant denial loop.

### 15.7 Final regression exit codes (sequential, real exit codes)
| Gate | Exit |
|---|---|
| `tests/hooks/stopGateReceiptCapture.test.js` | 0 (18/18) |
| `yarn test:handoff` | 0 (169/169) |
| `tests/consistency/ompCommandParity.test.js` | 0 (7/7) — failed once (delegation-count drift from a splice error I introduced in `handoff-fullstack.md`), fixed, rerun |
| `yarn release:verify` | 0 ("All release checks passed") — first run exit 1 on that same parity test, rerun after the fix |
| template ↔ root mirror (`cmp`, 6 changed runtime/hook/command files) | identical |

### 15.8 Remaining limitations
1. OMP: no new live run and no live negative probe (synthetic bridge only).
2. Codex: main-agent ownership not hook-enforced.
3. Performance: no before/after timing.
4. Live Claude run needed one repair cycle. Final review (finding, MEDIUM, **open**): `evalFinalizedCycles` requires archived `Status: done`, but archives keep the pre-archive header status (`ready`/`pending_review` in this repo's own history), so the predicate fails closed until F3 stamps `done` first. The F3 text now mandates that; this is instruction-level and **NOT VERIFIED live** — a runtime/INDEX-snapshot fallback would be the structural fix. It fails closed (never false-releases), costing at most the repair round trip.
5. Final review (LOW, open): a failed re-run at the same HEAD does not invalidate an earlier current PASS (`verdictHistory` pin; pre-existing behaviour, now unbounded in time); quoted text such as `echo '(jest)'` can match the verification regex (same class `\s` already allowed).
6. Final review (MEDIUM, **fixed**): `claim|release` CLI now requires `--owner`, derives `sessionId` from it and uses the 30-minute delegated TTL (a bare claim minted an unmatchable random owner; 15-minute TTL lapsed mid-task).

### 15.9 Release readiness
**READY FOR RELEASE (as 3.4.30) on correctness and safety gates** — all mandatory gates are PASS and no release-blocking defect remains; the limitations above (§15.8 items 1–6) are non-blocking, fail closed, and stated. **This is not shipped:** version still 3.4.29, nothing committed/pushed/tagged/published. Shipping needs explicit owner approval, then the chain git → GitHub Release → npm publish. The earlier "pending owner" wording is reconciled to exactly this.


---

## 16. Final Goal-completion invariant fix (archive status) — supersedes §15.8 items 4–6 and §15.9

Status vocabulary: PASS / FAIL / BLOCKED / NOT VERIFIED. **Shipped on 2026-10-10 — see §17** (this sentence described the pre-release state; the evidence below was gathered before the version bump).

### 16.1 Exact root cause
- The task lifecycle is owned by `INDEX.md` (`ready → in_progress → pending_review → approved* → done`). The executor writes `- Status:` in the task file once, at the start; nothing updates it afterwards. F3 then *moved* the file to `archive/cycle-NN/` and *reset* INDEX to a header-only table — so the only live copy of the verified terminal status was discarded, and the archived header kept `ready` (this repo's own archives: 22 `ready`, 37 `pending_review`, 0 `done`).
- `evalFinalizedCycles` (my §15.2 fix) read that stale header, so a correctly finished run-all was bounced (`archived task not done: TASK-001=ready`) → repair round, 2 repair commits. The §15 "fix" was instruction text only (ask the model to edit the headers) — non-deterministic, as the review correctly flagged.

### 16.2 Corrected invariant
1. **INDEX at archive time is the authoritative historical status.** F3 step 1 now runs `resumable-run.mjs archive-cycle <root> <NN>` while INDEX still holds the rows (before the reset). It persists them to `archive/cycle-NN/INDEX.md` (atomic tmp+rename) and stamps a *terminal* row's status into the archived task header. No new store: it is a file beside the archived tasks.
2. **Archiving ≠ completing.** The predicate trusts only a snapshot terminal status (`done`/`cancelled_superseded`). A non-terminal row is recorded as-is, never promoted, and wins over a lying header. A bare header `done` is accepted **only for legacy archives with no snapshot**.
3. **Snapshot present but missing a task row → fail closed** (no fallback to the header). Snapshot rows are immutable once written: task ids restart per cycle, so re-running `archive-cycle` for an old cycle can never absorb a later cycle's `done` row (review finding #1, fixed with test AR-13).
4. **Retry-safe / idempotent**: second run → `unchanged:true, stamped:0`; crash after move but before snapshot → live INDEX still proves; after the INDEX reset with no snapshot → unprovable, fails closed with a message naming the recovery command.
5. run-all still requires no pending `queued/<slug>/` (excluding `deliberate-future`); evaluation never writes.
- Cost: 0.65 ms per Stop evaluation with 30 archived tasks across 3 cycles (measured) — negligible.

### 16.3 Before / after reproduction (the real archive from the live Claude run, replayed in `/tmp/ukit-acc7`)
- **Before:** archived headers `ready`, no snapshot → `evaluateHandoffCursor` = `block` ("ExitPredicate is not satisfied", needs the repair round).
- **After** (INDEX rows replayed from git history at archive time, `archive-cycle 1` then `2`, INDEX header-only): `evaluateHandoffCursor` = `{"kind":"none"}`; both headers stamped `done`; a second `archive-cycle` run → `unchanged:true`.

### 16.4 Regression tests
- `tests/handoff/archiveCompletionInvariant.test.mjs` — AR-01…AR-12 (as specified) plus AR-13 (id reuse across cycles), AR-14 (snapshot missing a row), AR-15 (empty INDEX cell does not shift the status column). They drive the real `archiveCycleSnapshot` and the real `evaluateHandoffCursor`. With `f3FinalizationPredicate.test.mjs`: 19/19, exit 0.
- Receipt edge cases (`stopGateReceiptCapture.test.js`, 32/32, exit 0): quoted mentions (`echo '(jest passed)'`, `git commit -m "run yarn test"`, `echo "bash -c 'jest'"`) → not verification; `bash -c 'yarn test'` / `bash -o pipefail -c "…"` / `(cd sub && yarn test)` → receipts; unproven pipeline never replaces an earlier PASS; PASS → source edit → stale; doc-only check satisfies the documentation contract. Confirmed defects fixed: quoted literals minted receipts; `bash -c '<runner>'` minted none.
- Not changed (verified existing behaviour): a failed re-run at the same head after a PASS — the gate reads the latest verdict plus history; a deterministic same-head failure is covered by `verify:pass` (newest receipt) but not by the typed-verdict path. Left as a stated limitation, not a confirmed Stop-loop defect.

### 16.5 Changed files (template + root mirrors byte-identical)
`template_project/.claude/ukit/runtime/{stop-coordinator,resumable-run,execution-ledger}.mjs`, `template_project/.claude/commands/ukit/handoff-fullstack.md` (F3 step 1 + predicate paragraph); tests above; `CHANGELOG.md` (candidate entry), `docs/WORKLOG.md`.

### 16.6 Final gate exit codes (sequential, real exit codes)
| Gate | Exit |
|---|---|
| archive + F3 node tests (19) | 0 |
| `stopGateReceiptCapture` (32) | 0 |
| `yarn test:handoff` | 0 (184/184) |
| `yarn release:verify` | 0 ("All release checks passed") |
| template ↔ root mirrors (5 changed files, `cmp`) | identical |
| `stopCoordinator` / `goalCompletion` / `installedMirrorSync` / `ompCommandParity` / `packageArtifact` (vitest, 83 tests) | 0 |

### 16.7 Performance acceptance (the specific waste, not a speed claim)
By construction and by the replay above: stale-archive repair attempts 0; redundant commits from stale archived status 0; repeated Stop denials after valid completion 0 (AR-12: three evaluations, no rewrite). The earlier 2307 s / 19 commits run is **not** re-measured; no provider speed improvement is claimed.

### 16.8 Provider parity and permissions
Hook/ledger/coordinator code is shared by Claude Code and OMP; the archive step is a runtime script both invoke from the same command text. The long Claude and OMP run-all tests were **not** repeated (contract verified earlier; deterministic tests now cover the archive invariant). Permission evidence unchanged: Claude Code live create-only denial PASS; OMP denial is a synthetic hook-bridge result, **NOT VERIFIED live**. No permission config was modified.

### 16.9 Remaining limitations (non-blocking, all fail closed or stall-only)
1. OMP: no live provider-denied mutation; no new live run-all. Codex: ownership instruction-level only.
2. `evalFinalizedCycles` counts every `archive/cycle-*` folder; a new goal started in a project whose earlier cycles are all done sees them as evidence (inherited design; goal identity is not recorded in archives).
3. Real verification missed (run stalls, never false-passes): runner inside `"$(…)"`, `bash -c 'it'\''s; …'`, an unquoted-heredoc apostrophe.
4. A failed same-head re-run after a typed PASS is not invalidated by the typed-verdict path.
5. The live Claude run was not repeated end-to-end with `archive-cycle`; F3 text change is covered by deterministic tests and the replay in §16.3 only.

### 16.10 Release decision
Two consolidated reviews ran; the second found 2 HIGH false-completion holes (cross-cycle id reuse, partial snapshot falling back to a header) and 1 MEDIUM false-PASS (wrapper inside a quoted literal) — all fixed with tests AR-13/14/15 and receipt cases, then the affected tests and both final gates re-run (table above, taken after the last code change).

**READY FOR RELEASE as 3.4.30** on correctness and safety: stale archived status is reconciled from the INDEX snapshot, no false Goal completion path remains known, completed work does not trigger an archive repair round, the Stop/Handoff protections and all mandatory tests pass, and no release-blocking finding is open. Residual items are §16.9 (non-blocking, fail-closed or stall-only; OMP live permission denial NOT VERIFIED). **Not shipped:** version 3.4.29, no commit/push/tag/publish — awaiting the owner's explicit approval for the ship chain (git → GitHub Release → npm).


---

## 17. Release record — UKit 3.4.30 SHIPPED (2026-10-10)

Supersedes every "not shipped / pending owner" statement above (they described the pre-release tree). Owner authorized the full ship chain.

| Step | Result | Evidence |
|---|---|---|
| Version bump 3.4.29 → 3.4.30, CHANGELOG `## 3.4.30 - 2026-10-10` | PASS | `package.json`; `yarn docs:render` (rendered CLAUDE/AGENTS version) |
| `yarn test:handoff` (after bump) | PASS | exit 0, 184/184 |
| `yarn release:verify` (after bump + render) | PASS | exit 0 (first run exit 1 on stale rendered instructions → `yarn docs:render` → rerun exit 0) |
| `npm publish --dry-run` | PASS | 748 files, 3.3 MB packed; only tracked empty seed caches under `template_project/ukit/storage/` |
| Commit | PASS | `cb25e8a9` `chore(release): 3.4.30` on `main` (82 files; no caches, logs, secrets or temp projects) |
| Push | PASS | local = `origin/main` = `cb25e8a9` |
| Tag | PASS | `v3.4.30` (annotated) peels to `cb25e8a9`, present on origin |
| GitHub Release | PASS | https://github.com/lengockhoa/UKit/releases/tag/v3.4.30 (Latest, not draft/pre-release) |
| `npm publish` | PASS | `@ngockhoale/ukit@3.4.30`, dist-tag `latest`; registry lagged ~1 min after the command succeeded (no republish) |
| `verify-release.mjs --post-publish` | PASS | package.json = npm registry = 3.4.30, exit 0 |
| Install smoke (disposable dirs) | PASS | `npm i @ngockhoale/ukit@3.4.30` → `ukit --version` 3.4.30; `ukit install`, `ukit update`, `ukit doctor` all exit 0; installed runtime contains `archive-cycle` / `evalFinalizedCycles`; `archive-cycle` CLI stamped a stale `ready` header to `done` |

Rollback: `3.4.29` stays on npm and GitHub. Limitations are unchanged from §16.9 (OMP permission denial verified through the hook bridge only; Codex ownership instruction-level). This section was committed after the release commit as a docs-only follow-up; the tag stays on `cb25e8a9`.
