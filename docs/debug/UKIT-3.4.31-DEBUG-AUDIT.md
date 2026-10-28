# UKit 3.4.31 — debug audit (unreleased)

Date: 2026-10-11. Target label only: **package version remains 3.4.30**.
Baseline: `main`, `b20cc8b3a456ee948c97c7edd8df0e47ec5dc898`, initially clean.
No version bump, commit, push, tag, GitHub release or npm publish was performed.
**Not shipped — still missing push/release/npm. Not a release-readiness approval.**

## Method and boundaries

Historical ChatGPTWeb2API observations are hypotheses, not current-HEAD proof.
Investigation used source inspection, disposable local fixtures and targeted tests.
ChatGPTWeb2API source, production services, security settings and model tiers were not changed.
After the user's recovery instruction, execution stayed in the current main agent: no agents, remote isolation or session worktrees. No new handoff cycle was created.

3.4.30 already shipped wrapped-runner receipt detection, retained PASS history, pipeline trust diagnostics, scoped checkout evidence, structured handoff intent, agent claims and finalized-cycle predicates (CHANGELOG and existing tests). These are not new fixes in this audit.

## Case inventory

Status totals: **4 Fixed (bounded scope), 3 Already Fixed (tested behavior), 2 Not Reproduced, 2 Open**. CASE-001/002 share one root cause; these totals are case dispositions, not four independent product defects.

| Bug ID / status | Observed → expected | Subsystem; file/function | Actual root cause / evidence | Fixed in 3.4.30? / current HEAD reproduction / fix needed |
|---|---|---|---|---|
| CASE-001 — Fixed, bounded | Cron cancellation demanded edits/tests → native state proof without source mutation | Claude settings; execution-ledger `recordExecutionReceipt`, `evaluateCompletionContract` | Native CronDelete/CronList absent from collector/matcher; inherited mutation evidence contract. New operational fixture proves empty final state completes with no write credit. | No / yes / yes: separate PostToolUse cron matcher and operation receipts. |
| CASE-002 — Fixed, bounded | Operational evidence confused with code evidence → task-specific proof | execution-ledger completion contract | Source-only evidence recovery had no narrow cron-operation valve. Whole-prompt anchored classifier rejects mixed cancellation/code requests; failed deletion and nonempty/old list remain unmet. | No for cron / yes / yes; not a generic operation framework. |
| CASE-003 — Fixed, bounded | Same HEAD remained current after dirty source changed → invalidate changed workspace | execution-ledger `verdictCurrent`, `verificationDirtyFingerprint`, `mintVerificationVerdict` | HEAD-only fast path ignored working-tree content. RED fixture additionally proved an untracked source file was invisible. Snapshot now hashes tracked diff and nonignored untracked content, excluding runtime receipts/router state. | No / yes / yes; HEAD/patch-id logic retained. |
| CASE-004 — Fixed | Breaker said nothing was verified → report unaccepted evidence without inventing execution history | loop-state `applyLoopBreak` | Release wording asserted more than policy could prove. Regression checks honest wording, NOT approval and unchanged safety denial. | No / yes, source/message fixture / wording fix only. |
| CASE-005 — Open | Waiting/background-agent polling → bounded, notification-aware waiting without duplicate work | stop-coordinator `deriveGoalStatus`, `evaluateHandoffCursor`; goalCompletion tests | Existing reentrant/no-progress caps and active-agent predicate pass. These do not prove native background waiting avoids polling. Historical sleep loop was not reproduced. | Partly / native waiting not reproduced / no speculative scheduler change; live waiting trace still needed. |
| CASE-006 — Not Reproduced | Documentation mentioning `.env.example` reportedly blocked → benign literal allowed, real secret access blocked | sensitive-data-guard; new fixture and existing suite | Quoted heredoc literal passes; `cat .env` blocks. Exact historical planner command was not reproduced; no guard defect established. | Tested behavior already correct / no for fixture / no security change. |
| CASE-007 — Already Fixed, tested scope | Masked runner exit and repeated command guidance → trust actual runner status | execution-ledger command classifier; stopGateReceiptCapture | 3.4.30 rejects unproven pipeline exit and gives direct-run/pipefail recovery. Wrapped direct runners and PASS retention pass existing regressions. No evidence UKit generated the historical invalid command loop. | Yes / no current defect proven / no new fix. |
| CASE-008 — Open | Completion/commit with incomplete tests/review/integration → no unsupported completion claim | execution-ledger; stop-coordinator goal predicate | Failed/absent verification and active agents prevent goal completion in tested fixtures. Review policy is advisory; this audit has not established a complete commit/review/skip/integration state-transition guarantee. | Partly / full scenario unverified / further scoped acceptance evidence needed. |
| CASE-009 — Not Reproduced | Historical ~43-second hook delay → bounded measured local cost | execution-ledger currency hot path; hook-chain/timeout tests | No matched full-hook trace reproduces 43 seconds. Local microbenchmark below measures added snapshot cost, not network/provider or total hook latency. | Unknown for historical cause / not reproduced / no speculative latency fix. |
| CASE-010 — Already Fixed, tested scope | Compaction/resume loses consistency or duplicates work → preserved identity/ownership | handoffResumeIntent, resumableRunWiring, executionLedgerDrainCommitRace; goalCompletion claims | Existing intent/resume/journal race tests pass; second claim inside TTL rejected, same owner renews, expiry takeover works. No actual compaction corruption reproduced. | Existing safeguards / no current defect proven / no new fix. |
| CASE-011 — Already Fixed policy; assistant violation | Repeated unsupported fork/remote calls → stop deterministic retries, use supported direct execution | assistant execution; existing CLAUDE retry contract | Exact host error: `Fork cannot use isolation: "remote" — a remote session cannot inherit the conversation context. Omit isolation (or use "worktree"), or spawn a named agent type for remote work.` Repeated calls were assistant fault; no UKit instruction forcing fork/remote found. Existing bounded retry policy already forbids one-strategy loops. | Policy present / assistant violation occurred / no unsupported product attribution or production patch. |

## Patch scope and compatibility

Changed shipped files:
- `template_project/.claude/ukit/runtime/execution-ledger.mjs`: native operation receipts, narrow completion valve, workspace currency snapshot.
- `template_project/.claude/ukit/runtime/loop-state.mjs`: honest breaker message.
- `template_project/.claude/settings.json`: **separate** CronDelete/CronList PostToolUse matcher; original Read/Grep/Glob matcher retained.
- `tests/hooks/operationalCompletionRegression.test.js`: 15 deterministic regression tests, expanded untracked-source coverage.

An intermediate adapter regression failed because combining cron names with Read/Grep/Glob changed a matcher that omp parity tests look up exactly. Splitting the matcher restored compatibility; the adapter regression then passed. This is a corrected patch regression, not a baseline defect.

Claude: template matcher and actual record-hook module exercised. Live settings-watcher/native Cron end-to-end invocation was not exercised; installed `.claude/` runtime was not overwritten.
Codex: 12 staging/session fixtures pass; shared runtime remains usable. No claim of native Claude Cron tools or pre-tool hook parity in Codex.
omp: 130 bridge, 6 spawn-unavailable and 16 context-layer tests pass. Its tool-name mapping does not provide Claude Cron native parity, and its object-shaped response is not accepted by the narrow string-only empty-list proof. Unsupported native operations therefore gain no fabricated completion credit; original read/write/test bridge behavior stays intact.

## Regression acceptance map

PASS below means the named deterministic behavior, not live-provider acceptance.

| ID | Result / evidence |
|---|---|
| REG-001 | PASS: delete + final empty list completes. |
| REG-002 | PASS: failed delete does not complete. |
| REG-003 | PASS: already-empty goal completes. |
| REG-004 | PASS: operation receipt is not source-write evidence. |
| REG-005 | PASS: existing read-only valve; readOnlyMisroute 25 tests. |
| REG-006 | PASS: cron completion needs no source tests. |
| REG-007 | PASS: source-modification request still requires mutation evidence; mixed request rejected. |
| REG-008 | PASS, scoped: native receipts do not discharge source contract; existing ledger suites cover missing verification. |
| REG-009 | PASS: tracked and nonignored untracked source changes invalidate snapshot. |
| REG-010 | PASS: rerunning after changed source restores current receipt; existing docs-commit recovery passes. |
| REG-011 | PASS: breaker does not assert zero verification. |
| REG-012 | PARTIAL: active agents prevent COMPLETED; no native polling/wait acceptance test. |
| REG-013 | PASS: real `.env` read blocked; guard suite 67 tests. |
| REG-014 | PASS: quoted documentation literal `.env.example` allowed. |
| REG-015 | PASS: unproven pipeline exit cannot mint PASS. |
| REG-016 | PASS, scoped: actual failing runner mints failed verdict; full skip/review/integration acceptance remains open. |
| REG-017 | PASS, scoped: resume/journal consistency and duplicate claim rejection; no live compact scenario captured. |
| REG-018 | PASS: release remains NOT approval and preserves unresolved blocker/safety wording. |
| REG-019 | PARTIAL: Claude hook module and all three scoped adapter fixtures pass; native cron parity not claimed. |
| REG-020 | PARTIAL: currency microbenchmark and timeout/chain regressions pass; matched cold/warm full-hook invocation benchmark not captured. |

## Executed verification

Final scoped shared-runtime gate: 11 Vitest files, **360 passed, 0 failed**, 32.00 seconds.
Files: operationalCompletionRegression, loopBreaker, executionLedger, executionLedgerCli, stopGateEvidenceScope, sensitiveDataGuard, handoffResumeIntent, resumableRunWiring, stopCoordinator, readOnlyMisroute, executionLedgerDrainCommitRace.

Adapter/settings gate: 8 files, **336 passed, 0 failed**, 5.78 seconds (includes the same 15 operational tests).
Files: operationalCompletionRegression, ompHookBridge, ompBridgeSpawnUnavailable, settingsHookCoverage, settingsTimeoutBudget, ompContextLayer, configDocsSync, task008StagingSessionCodex.

Receipt capture gate after final currency patch: **32 passed** (alongside already-counted ledger and operational tests).
Direct `node --test tests/handoff/goalCompletion.test.js`: **28 passed, 0 failed, 0 skipped**.
Deduplicated targeted total: **741 passed**. No reported framework skips. Partial/unexecuted acceptance rows above are not counted as passing live scenarios.

One earlier command named nonexistent `tests/hooks/stopGateReadOnly.test.js`; Vitest ran the other three matching files (85 tests), not that nonexistent file. Correct `readOnlyMisroute.test.js` was subsequently executed in the 360-test final gate.
Expected fail-closed fixture stderr (status 3, unsettled await status 13, continuation-cap messages) accompanies passing failure-path tests; it is not a product failure.
Final snapshot-error hardening: RED regression proved an explicitly null snapshot passed at unchanged HEAD. An initial fix caused two non-Git receipt tests to fail by comparing against the evaluator's unrelated working directory; restricting snapshot enforcement to verdicts with a recorded Git HEAD preserved existing non-Git semantics. Final re-run: operationalCompletionRegression + executionLedgerCli **113/113 passed**, 12.32 seconds. Other scoped ledger files had passed in the preceding 199-test run; its two failures were corrected, not omitted from the report.

`git diff --check` and runtime syntax/settings/version checks passed. Full suite/release gate intentionally not run; no release claim.

## Performance evidence

Local repo, same process, 10 calls per lane, `performance.now()` around `verdictCurrent`:
- Legacy HEAD-only lane: first 8.78 ms, all-call mean 10.73 ms.
- New snapshot lane: first 50.22 ms, all-call mean 42.26 ms; subsequent samples 40.54–42.39 ms.
- Approximate mean added cost: 31.53 ms per currency check on this dirty checkout.

First sample is **not** a proven cold filesystem-cache sample. Snapshot lane uses an intentionally mismatching fingerprint and returns stale after computing it. This isolates the snapshot branch, not full completion-gate latency. New lane executes `rev-parse`, `diff`, `ls-files` plus bounded local content reads; no LLM/network call. It does not establish invocation count per real host event or explain the historical 43 seconds.

## 2026-10-11 continuation — targeted closure

### Newly confirmed and corrected

- Cron false negatives: other jobs remaining, successful retry after failed target delete, unrelated failed operations, and observed native `No scheduled jobs.` punctuation. Counterexamples first failed (4/27), then passed. Last target attempt and validated final list now govern completion. `operationProof` distinguishes `desired-state-only` from `executed-and-verified`; absence does not invent deletion execution. Wrong-ID deletion, still-present target, failed/malformed list/delete, cross-session receipts and mixed code/cron remain blocked. Final operational suite: **29/29**.
- Full-suite integration defects in this candidate: installed mirror drift, unregistered debug doc, STATUS line budget/freshness format, and changed non-Git verdict shape. Fixed by scoped mirror sync, registry entry, compact STATUS and omitting Git snapshot fields/work when no Git HEAD exists. Existing receipt parity is preserved.
- Existing memory-benchmark test race: it traversed excluded runtime cache before filtering; an ephemeral `hook-latency/*.lock` vanished and caused ENOENT. Fix prunes the same already-excluded cache/backups before traversal, without relaxing memory/config isolation assertions.

### CASE-011 attribution and prevention

Host rejects fork + remote isolation deterministically; this is an external capability restriction, not evidence of network failure. Repeating the invalid configuration was assistant error, not a UKit runtime retry loop. Existing UKit `STALL-01` said “will keep retrying” for waits, while the retry cap prohibited endless same-strategy retries; that wording could be misapplied, but causal contribution is not proven. Minimal canonical `template_project/instructions/core.md` clarification explicitly excludes invalid arguments/unsupported capabilities and requires a supported approach within user constraints. Generated Claude/AGENTS instructions rendered and conformance tests passed. **Instruction gap addressed; native retry suppression PARTIAL/BLOCKED** because this session forbids fork/subagents, so no repeated native invalid-call experiment was performed. No retry framework added.

### CASE-005 and CASE-008 acceptance disposition

- **CASE-005 PARTIAL/BLOCKED (native reproduction):** source `evaluateHandoffCursor` still says waiting is not completion and continues the active cursor; existing reentrant/stall breakers release bounded loops. Tests confirm active claims prevent COMPLETED and duplicate claims are rejected. They do not demonstrate host notification-driven waiting or no polling. User prohibits background agents; no live waiting test was possible. No speculative wait-state implementation.
- **CASE-008 PARTIAL / remains OPEN:** source review policy is explicitly advisory (`stop-coordinator.mjs`), verification-guard observes recipes and command order rather than rejecting arbitrary `git commit`; it returns early for nonverification commands. Current ledger PASS criteria do not attest that all mandatory integration tests ran or that zero tests were skipped. Thus a green unit command is not proof of full integration/review acceptance. Goal predicate rejects failed/absent verification and active agents (28 direct goal tests passed), but **there is no universal hard commit/review/skip/integration gate established here**. Not mislabeled fixed; building one would exceed this minimal correction without a defined mandatory acceptance contract. No commit/push performed.

### Matched performance benchmark

Reproducible helper: `scripts/dev/benchmark-verification-currency.mjs`; disposable local Git fixtures, 15 calls/lane, no cache/LLM/network. It executes the private helper verbatim without a production-only test export. 3002-file fixture is a measured scale point, not proof of performance on every large repo. First sample is not a cold-FS claim; repeated calls model repeated currency invocation, not full host hook E2E.

Median milliseconds, before → after (fingerprint / verdictCurrent):

| Scenario | fingerprint | verdictCurrent |
|---|---|---|
| Clean | 15.18 → 14.75 | 22.57 → 22.87 |
| Dirty tracked | 18.95 → 14.89 | 28.14 → 21.49 |
| Untracked | 16.93 → 15.41 | 23.89 → 21.81 |
| 3002 tracked files | 21.22 → 17.90 | 29.12 → 25.42 |
| 100 dirty files in large fixture | 26.85 → 25.59 | 32.42 → 32.60 |
| Snapshot failure (>16 MiB) | 26.16 → 25.62 | 6.76 → 6.80 |

No fingerprint-algorithm optimization was made between these matched runs, so differences are run-to-run variation, **not claimed speedups**. Correctness checks verify same-HEAD changes and snapshot failures are rejected. Only established safe reduction: non-Git verdict minting no longer runs snapshot Git commands or adds a null field. Two Git calls plus content reads remain necessary for this implementation; stat/mtime-only caching would miss same-size changes or need unproven invalidation. No cache introduced. Full-hook synchronous cost and giant-untracked-file-count risk remain.

### Final verification evidence

- First full run: exit **1**, 559 files, 8266 pass / 11 fail / 1 skip, 294.49 s. Failures repaired, not hidden.
- Second full run: exit **1**, 8275 pass / 4 fail / 1 skip, 295.74 s. STATUS marker, benchmark child timeout and memory snapshot race corrected.
- Final `yarn test`: exit **0**, **559 files passed; 8279 passed, 1 skipped / 8280 total**, **495.90 s**. Includes nested rollout `release:verify` and render/artifact checks; no publish performed. Full log: `/tmp/ukit-3431-full-test-verified.log` (machine-local).
- Targeted final Claude settings/record hook, omp bridge (130), Codex session (12), security (67), Stop coordinator (50), operational (29): **288 passed**. Goal ownership/verification acceptance: **28/28** direct node tests.
- One targeted command named nonexistent `tests/hooks/verificationGuard.test.js`; it did not execute that filename. Actual hook suites are covered by the full-suite gate; no fabricated named-test PASS.
- No dedicated lint/typecheck/build script exists in package scripts; no claim that such commands ran. Render, artifact and syntax checks are the available verification surfaces.

**Final release assessment (supersedes earlier OPEN/BLOCKED readiness labels): eligible to proceed to a separately authorized release with the disclosed limitations below; not an unqualified native-E2E certification.** No confirmed outstanding P0/P1 defect or failing regression remains in the evaluated patch. Unknown native behavior is not proof of a release blocker. Package remains 3.4.30; no commit/push/bump/publish.

## Remaining risks / release gates

- Operational matcher intentionally recognizes a small whole-prompt English/Vietnamese cron-cancellation grammar, not arbitrary natural language or generic operations.
- Empty native string `No scheduled jobs` with optional final period and validated structured `{jobs:[{id,...}]}` receipts are supported. Nonempty native string-list format is still unverified and fails closed; structured fixtures are not proof of actual host serialization.
- Target ID is correlated with the last target-delete attempt; retry success supersedes target failure, unrelated failures do not poison it. Wrong-ID-only deletion cannot earn execution credit. Receipt-window eviction can still lose proof; bounded storage is not a durable operation history.
- Currency snapshots exclude ignored files and runtime state. A failed snapshot capture is explicitly null and cannot satisfy currency in a Git checkout; legacy verdicts without the field retain legacy HEAD behavior. Non-Git lanes preserve existing untracked semantics.
- Committing a verified dirty tree changes the diff fingerprint and conservatively requires re-verification, even if source content was unchanged. No relaxation was invented.
- Snapshot enumeration/content work adds synchronous cost; each Git command is bounded and content is capped at 16 MiB, but a full-hook event latency budget still needs measurement.
- REG-012/019/020 remain partial native/performance evidence, not proven failing regressions. No independent-agent review was run (user prohibited agents); assessment was in the main agent.

## Final case dispositions — 2026-10-11

This section is authoritative for readiness; inventory and continuation entries above retain the investigation history.

| Case | Final disposition | Basis / remaining boundary |
|---|---|---|
| CASE-001 | FIXED | Native receipt collection and bounded cancellation proof; 29 operational regressions green. Native nonempty text format is not certified. |
| CASE-002 | FIXED | Operation evidence cannot fabricate source writes; mixed/code requests retain strict implementation verification. A bounded tool-specific evidence adapter, not a generalized architectural exemption. |
| CASE-003 | FIXED | Tracked/untracked same-HEAD changes and null snapshots rejected; existing HEAD/patch-id behavior preserved. Ignored files and runtime exclusions remain disclosed. |
| CASE-004 | FIXED | Loop release states NOT approval without inventing zero verification. |
| CASE-005 | DEFERRED | PARTIAL/UNVERIFIED native waiting. No trace proves UKit caused the historical polling; no waiting framework warranted. Capture a native notification/wait trace before any fix. |
| CASE-006 | ACCEPTED LIMITATION | Benign documentation fixture passes, actual secret read blocks. Exact historical command unverified; no confirmed guard defect. |
| CASE-007 | FIXED | Existing 3.4.30 pipeline/runner-status safeguards verified; no additional patch required. |
| CASE-008 | ACCEPTED LIMITATION | Mandatory handoff acceptance remains a workflow contract plus scoped runtime checks, not universal commit/reviewer attestation. No reproduced mandatory-acceptance COMPLETE bypass established by this assessment. |
| CASE-009 | DEFERRED | Historical 43-second delay unverified; snapshot benchmark is measured, not a full-hook latency certification. Obtain matched hook trace before optimization. |
| CASE-010 | FIXED | Existing resume/identity/journal/ownership regressions verified; live compact E2E not certified. |
| CASE-011 | ACCEPTED LIMITATION | Canonical retry clarification is rendered into template/root CLAUDE/AGENTS; native behavior remains PARTIAL. Host capability rejection is deterministic and repeated invalid calls were assistant error. No fork experiment. |

### Exact skipped test

`tests/consistency/testHomeIsolationCrossPlatform.test.js:240`: `[NATIVE win32] support resolution follows USERPROFILE, not HOME`. `it.skipIf(process.platform !== 'win32')` intentionally skips on this darwin host because it needs native Windows path/filesystem behavior. It tests Windows support-directory resolution, not changed cron, currency, loop wording or retry logic. It is not mandatory acceptance for these fixes; native Windows coverage belongs on Windows CI. The 8279-pass result is not a claim that this Windows case executed.

### CASE-008: acceptance versus advisory policy

`handoff-fullstack.md` R2–R5 and `docs/AI_HANDOFF/RULES.md` require independent reviewer/model, fresh Verification Commands, approved → done; F1/F3/F4 require terminal tasks, consistent archive and final verification when declared. Per-wave commits can precede final review, so a commit is not handoff COMPLETE. Stop review-policy and verification-guard are advisory by design.

`evaluateHandoffCursor` evaluates the declared ExitPredicate for `Phase: done` and blocks failed terms; archive snapshots reject nonterminal tasks. The generic `verify:pass` term accepts a successful verification receipt, not attestation of each mandatory command, reviewer identity or zero skips. Legacy no-index and evaluator-error releases also mean that allowing Stop is not itself authoritative proof of handoff acceptance. These enforcement boundaries are real, but isolated Stop release/`COMPLETE_AND_STOP` telemetry is not a demonstrated `HANDOFF FULLSTACK COMPLETE` workflow claim with unmet acceptance. No such causal native trace or failing acceptance regression was established. Do not weaken mandatory workflow steps or add a universal Git commit gate.

### Final assessment verification

Documentation-only final updates: 4 focused Vitest files **99/99 PASS** (docRegistry, instructionRender, handoffPhaseCompletion, operationalCompletionRegression); direct goalCompletion **28/28 PASS**, zero skips. `sync-installed-mirror --check`: clean **285 scoped targets**; `yarn docs:render:check` and `git diff --check`: exit 0. No full-suite rerun; no production-source changes in this assessment. STATUS remains within its 150-line budget. Existing diff/untracked files are the previously verified patch and audit artifacts, not release actions.

### Readiness conclusion

No further source change is justified by confirmed evidence in this final assessment. The release may proceed after user authorization with these limits documented, without claiming native waiting, nonempty CronList serialization, native retry suppression, independent review or Windows E2E certification. Cron parsing fails closed for unsupported nonempty native text; structured fixtures are not native serialization proof. Existing code implementation evidence remains strict. No full-suite rerun solely for documentation/assessment; the source is the previously verified 8279-pass candidate.

Security guards remain enabled and unchanged. Package remains 3.4.30. **Not shipped — still missing push/release/npm; release actions are explicitly withheld pending user approval.**

## Architectural follow-up — shared operation evidence policy

The earlier description of cron as an adapter was insufficient: source inspection found native intent parsing and deletion/list semantics directly inside `evaluateCompletionContract`. Non-cron RED fixtures demonstrated missing write/verification debt despite valid operation evidence (4 failed / 43 passed). This follow-up supersedes the earlier no-source-change readiness conclusion; final verification must cover the refactored candidate.

### Classification and policy boundary

Existing `src/index/taskRouting.js` / rendered `route-task.mjs` classify execution modes, task complexity and read-only mutation intent; they do **not** automatically distinguish every operational/configuration/mixed natural-language request. No new classifier or LLM call was introduced. The existing execution-contract carrier now supports explicit `taskKind: operational` plus `operationGoal: {domain, target, desiredState}`. Explicit source/configuration/mixed kinds and any actual write attempt retain the existing implementation contract. Read-only behavior remains the existing valve. Configuration file edits remain real writes and require the existing verification evidence; native external configuration can use an operational goal only when its adapter/contract explicitly owns it.

Unrecognized non-cron prompts without an explicit operational contract still take the conservative original route and may retain write debt. This is **not** claimed solved for arbitrary natural language: generic receipts cannot infer or reclassify a task safely. Contract/adapter producers must supply the goal. This preserves the user's no-new-classifier boundary.

### Source and evidence contract

- `runtime/operation-evidence.mjs`: tool-agnostic goal evaluation; normalized receipts carry `operation: {domain, role: mutation|state, target, state?, presentTargets?}`. Successful final state must match the domain/target/desired goal and follow mutation. Failed last target attempts, wrong-target-only attempts and failed/out-of-order state verification cannot pass. Retry success supersedes earlier target failure. State-only proof reports desired-state-only, never fabricated execution.
- `runtime/cron-operation-adapter.mjs`: all Cron-specific whole-prompt intent recognition and native text/object parsing. Persists validated IDs only, not scheduled prompts. Nonempty native text serialization remains unverified/fails closed.
- `execution-ledger.mjs`: collector invokes adapter, shared compact/journal fields retain normalized operation evidence; `recordLedgerEvent` is the existing ingestion API for trusted adapters. Raw generic tool payloads or assistant assertions are not automatically accepted as operation evidence. Completion consumes shared policy; no CronDelete/CronList branches remain in the gate. Operation policy replaces only source-write/source-test requirements for a pure operational goal, preserves additional evidence and the bug-fix floor. Receipts never set source-write success.

### Regression and integration evidence

Two synthetic adapter domains: service-control and remote-resource. Each covers success, desired-state-only, failed mutation, failed state, wrong target, ordering, source/configuration/mixed negative cases, actual-write protection, additional mandatory evidence, and round-trip persistence through the real ledger. No real service/resource action performed. Existing 29 cron/security/currency regressions retained; expanded file now 51 tests.

Initial integration exposed sandbox fixtures omitting new imported modules (`ERR_MODULE_NOT_FOUND`); fixture dependency lists corrected without weakening assertions. 8 affected runtime/Claude/Codex/omp/contract/render suites passed 443 tests before the additional-evidence hardening. Its RED test found 2 failures, then a local variable shadowing error was corrected; final 5 receipt/playbook/resume suites passed 117 tests. Installed mirror check: clean 287 scoped targets. Final `yarn test` completed exit **0**: **559 files passed, 8301 passed / 1 skipped (8302 total), 501.89 s**; log `/tmp/ukit-operation-policy-full-final.log`. An earlier run was deliberately stopped before final evidence hardening and is not counted as PASS. The sole native Windows skip remains unchanged. Final mirror check clean **287 scoped targets**, render/docRegistry (20 tests) and diff checks PASS. No release actions.

**Updated conclusion:** the confirmed Cron-specific gate exception has been replaced by a shared operational evidence policy, with Cron parsing confined to its adapter. Two non-cron domains prove the policy and ledger path; arbitrary native operations/natural-language classification are not claimed implemented. All existing regressions and final full suite pass. Candidate is eligible for a separately authorized release with the previously accepted limitations and explicit-contract boundary; package remains 3.4.30, not shipped.

