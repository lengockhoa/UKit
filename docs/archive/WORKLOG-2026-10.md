# Worklog archive 2026-09-28 to 2026-10-11 (rotated from docs/WORKLOG.md)

## 2026-10-11 — Completion contract lifecycle repair (NOT shipped)

- Root cause: an answer-only reroute (informational turn on a task that was already routed) deleted `routeSummary`/`requestKey` from the route state, so the next Stop saw "no completion contract was routed" and exited 0 as an advisory. Fix in `skill-router.sh` (+ mirror): the contract is parked as `suspendedContract` bound to session + task id, and restored only for the same session on a continuation or tool event. A fresh prompt, or another session, never inherits it. The Stop evaluator stays fail-closed.
- Classifier: a coding task that merely mentions config/OMP is `CODE_IMPLEMENTATION` (write + verification evidence), never `operation-verification`.
- Tests: `tests/hooks/completionContractLifecycle.test.js` (8) plus the REG-GATE/REG-CLS cases in `operationalCompletionRegression.test.js`. `hangScenarios` passes 3/3 in isolation and its source is untouched, so it is treated as load-sensitive. Not shipped.

## 2026-10-11 — Completion Gate task-scoped correction (IN PROGRESS, NOT shipped)

- Added independent task kinds, task-instance evidence ownership, bounded operation proof bank, strict native-result normalization, Claude failure-event recording and OMP result adaptation. Source/mixed obligations remain enforced; old-task journals quarantine instead of satisfying new work. Reviewed pre-existing native adapter/settings/fixture dependencies and dirty-workspace verification currency are included as required fix dependencies, not attributed as newly authored work; unrelated docs/benchmark/loop wording remain outside the commit scope.
- Fresh RED→GREEN regressions cover bilingual operation routing, task continuation/sidecar recovery, repeated identical CLI requests, mixed-source constraints, malformed goals, rejected observation retry, native result replay after replacement, bounded identity-history saturation and cross-task contended continuation budgets. Actual Claude recorder/Stop CLI and OMP callbacks are exercised with synthetic native results only.
- Final serialized full suite (isolated rendered copy, --maxWorkers=1) exit 1: nested core run 563 files passed / 2 failed; 8377 tests passed / 2 failed / 2 skipped (1177s); outer run also listed skillRouterHook latency (101 vs 100ms), indexDiscoveryLiveness stalled-stat, autoPermissionHooks concurrency, loopBreaker shape and the rollout wrapper (which wraps the nested run). Not a green run. None of these touch the changed code paths and all four files pass in isolation (4 files, 145/145); classified as load-sensitive timing/contention, not proven pre-existing on HEAD for every case (skillRouterHook cache latency reproduced on HEAD under load earlier). Earlier fixed: audit-lock saturation (final fingerprint-debounce skipped staged audit reconciliation; first requestKey-debounce remedy failed and was replaced; audit/concurrency checks 13/13) and the cache-write timing budget (test budget only, runtime deadlines unchanged). Targeted: operation/source/routing 63 and 57 tests; recorder/ledger 152 (overlapping). Live installed hooks untouched; isolated mirror check clean across 287 scoped targets.
- Package dry run includes both bounded proof modules at version 3.4.30; syntax, diff whitespace and docs rendering checks pass. Earlier entries below are pre-existing candidate evidence, not fresh proof for this correction. Final full regression and commit remain pending; no readiness claim. No version bump, npm publish, deploy or real cron action. Not shipped — still missing push/release/npm (shipping expressly prohibited for this task).

## 2026-10-10 — 3.4.30 RELEASED

- Commit `cb25e8a9`, tag `v3.4.30`, GitHub Release, npm `@ngockhoale/ukit@3.4.30` (latest); post-publish verifier + install/update/doctor smoke PASS. Record: ORCHESTRATION-FINAL-VERIFICATION.md §17. Earlier 'NOT shipped' entries below describe the pre-release state.

## 2026-10-10 — 3.4.30 candidate: archive/Goal completion invariant (NOT shipped — still missing push/release/npm)

- Root cause: F3 discarded the verified INDEX status and archived task headers kept `ready`, so the predicate bounced a finished run-all. Fix: `archive-cycle` snapshot + predicate reads it (fail-closed, immutable per cycle). Receipt detection: quoted literals ignored, `bash -c` wrappers seen. 19 + 32 focused tests. See ORCHESTRATION-FINAL-VERIFICATION.md §16.

## 2026-10-10 — 3.4.30 candidate: final reliability closure (NOT shipped — still missing push/release/npm)

- P0 Stop-gate false denial: root cause = subshell-wrapped verification command minted no receipt; fixed in execution-ledger (+ verdict retention, precise unproven-status message). 18 regression tests.
- P1 F3/predicate consistency (`evalFinalizedCycles`), main-agent claim ownership + `claim|release` CLI, OMP Core-reuse verdict B (test asserted an over-specific error string; fixture test corrected).
- handoff-fullstack F3 "predicate terms" paragraph reconciled with runtime. See docs/analysis/ORCHESTRATION-FINAL-VERIFICATION.md.

## 2026-10-10 — 3.4.30 candidate: business-capability acceptance A–F (NOT shipped)

- Live OMP/Claude fixtures for Core reuse, reference reuse, SQL identifier, feature clone; OMP real two-cycle run-all PASS (cycle 2 auto-started, goal closed, claims empty); playbook utilisation and OMP enforcement probes. Evidence: `docs/analysis/ORCHESTRATION-FINAL-VERIFICATION.md` §8–§13.
- Fixed: router source-resolution advisory (+4 tests), widened `REFERENCE_TARGET_RE`, `handoff-fullstack` F3 predicate-compatible archive. Known limitation: main-session edits take no task claim.

## 2026-10-09 — Handoff remediation (create authority + Stop verification), Claude Code + omp (NOT released)

- RC-A: command authority now reaches the completion gate on both providers via shared `resolveStopPhase` (handoff-intent.mjs) → `evaluateCompletion({phase})`: create without source write → `planning-only` release; review/neutral without write → `phase-no-mutation`; source write, unknown or unreadable phase stay strict.
- RC-B: `release:verify` and `test`/`test:<suite>` are `test-verified` on success; lint/types/tsc/format/snapshots/update*/watch/clean/setup stay check-only; pipe-masked status stays `failed`.
- RC-C: intent enum adds `review` and `neutral` (status/clear); review no longer inherits an older create.
- Guard: `Agent|Task|MultiEdit|NotebookEdit` now reach `handoff-model-guard.sh` (settings group + omp `HOOK_EVENT_MAP`/`TOOL_NAME_MAP`: task, vibe_spawn, hub start/restart, multi_edit, notebook_edit); create allow-lists planner/reviewer/explore-class agents only; session phase marker (`.ukit/storage/cache/handoff-phase/<session_id>.json`, 12 h TTL) covers subagent payloads and oversized/missing transcripts; bounded deny audit `handoff-phase-audit.jsonl` (200 rows).
- Limits: Codex has no pre-tool hooks (guard advisory). Marker assumes subagent payloads reuse the parent `session_id`; real nested omp/Claude subagent payloads NOT captured (UNVERIFIED). No real-provider E2E run.
- Tests: executionLedgerReleaseVerify, handoffIntentReviewNeutral, handoffPhaseCompletion, createDelegationGuard (+ ompHookBridge, hookChainBudget updated).

## 2026-10-09 — 3.4.28 released; C100 closed; single-main workflow

- 3.4.28 published to npm (latest) from `main`; tag/Release `v3.4.28`. Includes U1/U2 config preservation, F5 safe `ukit update`, OMP fail-closed hooks + eval default-deny, Run A/B and C100 loop-breaker/telemetry work.
- C100 handoff closed (tasks 006-011 not completed, by owner decision) and archived in `docs/AI_HANDOFF/archive/cycle-100/`. Full pre-cleanup git bundle + manifest in `.ukit/archive/c100-closeout-20261009/` (git-ignored, local).
- Workflow from now on: edit `main` → test → bump version → push → `npm publish` → team runs `ukit update`. No RC/staging/worktree-per-task.

## 2026-10-09 — C100 Zero Endless Loops: loop-breaker verification closed, READY FOR LIVE VERIFICATION (not shipped)

- Baseline `0b20e285` vs candidate `b7dd7dec` full suite: identical 68 failures (EXISTING/ENVIRONMENT, mostly template↔installed mirror parity); 0 new, 0 fixed.
- Eviction risk confirmed and fixed (`5ce1e031`, branch `c100/loop-breaker`, `integration/c100-recovery` fast-forwarded): churn of >20 sessions/causes could drop a released loop's terminal record and re-arm it. Eviction now keeps the current record and evicts terminal records last; beyond 20 terminal entries the oldest gets one fresh bounded budget (bounded, not absolute). Tests 16d/16e; 29+ loop-breaker tests pass.
- Packed-size cap raised once, 3,220,000 → 3,230,000 (owner-approved; packed 3,220,135). Pack contains stop-coordinator, loop-state, handoff-intent, handoff-resume.
- Sandbox `/tmp/c100-sbx.6zl9` (final fix synced via the 4-file mirror script): backup/apply/rollback verified, Stop releases after 3 blocks, stays released across restart and 40-min gaps, PAUSED allowed. No live API; real project hooks untouched.
- Not shipped — no push/merge/npm/CI. Live host verification awaits owner approval; not a live PASS.

## 2026-10-09 — 3.4.27 release preparation: stop-gate evidence loop + worktree isolation

- Candidate: branch `fix/stop-gate-evidence-loop` (14 commits over `v3.4.26`, no C100 commits); version bumped via `package.json` (no bump script exists), CHANGELOG `3.4.27` added.
- First `yarn release:verify` (HEAD `1b02d816`, version still 3.4.26) failed at stage 1 `docs:render:check` (`DRIFT CLAUDE.md`, `DRIFT AGENTS.md`); stages 2-6 did not run. Not a code regression: renderer inputs are byte-identical to `v3.4.26`.
- Root cause: `node bin/ukit install` (run for the template mirror sync at 01:26) rewrites the gitignored root `CLAUDE.md`/`AGENTS.md` in the *install* flavour (no `repo` overlay → missing Release Policy section, different header). `yarn docs:render` produces the repo flavour. Any `ukit install` after a render re-introduces the drift; `worktree-preflight` only repairs drift at its own invocation time.

## 2026-10-08 — 3.4.26 P1 fix: Stop gate false `missing write-evidence` for Bash-made edits

- Root cause: `recordExecutionReceipt` classified by tool name only (Edit/Write = write; Bash only as verification), so `sed`/`python`/`git commit` edits left `writeAttempted=false` and the Stop gate kept demanding write-evidence.
- Fix (`8a7c156e`, `fa02b9f7`): Bash receipts carry a git workspace fingerprint (HEAD + `git diff HEAD` hash, tracked files); a changed fingerprint applies a synthetic write tiered `inferred` (`evidenceTier`), never `directWrite`, never verification. Read-only Bash and verification commands absorb the delta (no credit for background/subagent edits). Fail-closed on first observation, git failure, non-git dirs.
- Measured cost: 2 git commands p50 14-21 ms, p95 17-26 ms (n=30, small repo and UKit).
- Tests: `tests/hooks/bashMutationEvidence.test.js` (12 cases); `tests/hooks/` 82 files / 1456 tests green.
- Branch `fix/stop-evidence-3.4.26` based on release/3.4.25 (`07f1999f`); no C100 commits.
- Out of scope, still open: AWAITING_USER stop handling (second bug); `isVerificationCommand` does not recognise e.g. `yarn release:verify`.

## 2026-10-08 — 3.4.25 P0 hotfix: Stop hook loop on user pause/cancel

- Cherry-picked hotfix `13c2483c` (stop-coordinator user-interruption release + `stop_hook_active` handoff-cursor valve + 15 regression tests) onto `origin/main` as a minimal release; in-flight C100 commits and the uncommitted `docs/AI_HANDOFF/RUN.md` change were deliberately excluded.
- Out of scope, still open: ledger does not count Bash-based file writes as mutation evidence (false "investigation ended without a mutation" notice); model routing.

## 2026-10-08 — Cycle C98 complete: honest per-category token usage record + report (3.4.24)

- User-reported ~700M tokens / ~6.5K requests / 24h was an unverified external signal; producer scan proved no local producer exists (`emitModelAttempt`/`recordSubagentUsage` zero callers, no `ledger.model` writer, all persisted numbers are chars/4 estimates, `cache.*` is UKit internal). Per user P0 decision the cycle built the record+report capability with absolute honesty rules: absent = UNKNOWN/null, never 0, never estimated, provider-reported categories only; the 700M figure is neither confirmed nor refuted.
- 7/7 tasks landed TDD and independently reviewed (opus reviewer ≠ sonnet executor): 001 readOnly segment reader (3be9cced, corrupt stores byte-identical, default mode unchanged); 002 schema v1.3 additive `usage_categories` via frozen PAYLOAD_EXTENSIONS, registry append-only, SCHEMA_VERSION still 1 (b948549b); 003 dual privacy gates + df-redact-6→df-redact-7 + template-mirror/JSON-schema parity (655e8917); 004 routeAdapter PROVIDER-only category gate, legacy aggregate byte-unchanged (653692e2); 005 pure usageReadiness verdict ladder (2c07518f + prototype-pollution fix e72fac55 from review); 006 read-only `ukit telemetry usage` CLI + honest docs (53000a83); 007 C97-007/011/013 records corrected to cancelled_superseded, carried deferred (69b7ee5c).
- Real-store acceptance: `ukit telemetry usage --json` on the live store scans 12,348 records → `verdict: no_data`, all totals null, internal-cache labelled `ukit_internal_lookup_not_provider_prompt_cache`, store byte-unchanged, exit 0. No doc claims producer evidence or cost.
- Wave gate disposition: test:release-core 7544/7552; all 8 failures non-C98 — 7 were stale gitignored installed CLAUDE.md/AGENTS.md render drift (fixed by `yarn docs:render`, no tracked diff; consistency lanes 182/182 after), 1 routeResolver load-flake (21/21 standalone). Installer-vs-render parity for installed instructions queued as Q-C98-4.
- Reviews: 6 APPROVED; 005 APPROVED-WITH-MINOR (finding fixed same cycle); 003 APPROVED-WITH-MINOR (JSON-schema per-category looseness deliberately accepted — JS validator enforces the real contract). Reviewer ruling: routeAdapter PROVIDER-only gate satisfies SPEC FR-05 (spec governs over the looser PLAN §3 wording).

## 2026-10-08 — C97 continuation, count11, not shipped

- Independently approved004 (three exact/latest-intent roots),005 torn-newest-record conservative scan,006 planning-cursor ownership,008 backslash protection,009 complete base-relative landing and012 idempotent pending-image markers; ledger count11 conservatively treats Stop/resume symptoms as one root.
- Actual RED/GREEN logs and five matched samples retained under `docs/AI_HANDOFF/benchmark/`.009 measured +235ms versus an incomplete cp loop; correctness cost explicitly reviewed.009 review F1 fixed with per-landing checkpoint-commit prose.
- 007 review caught false-negative writer regressions; auto-fix round1 executing with regression fixtures, not counted or approved.013 concurrent decision-header repair executing.010/011 queued; consolidated integration, shipping and quiet scans remain. No native Windows/Codex smoke or invented token savings claimed.
- Not shipped — still missing final repairs/reviews, integration gate, version/push/GitHub Release/npm/parity. Worktrees preserved.

## 2026-10-07 — C97 core hook repair in progress

- User authorized autonomous fullstack repair with actual RED/GREEN, independent reviews and all-engine compatibility; seek >=15 distinct real defects without inflating the count.
- Module 1 plan approved after two independent review rounds: advisory configuration preserved and pre-launch budget exhaustion explicitly distinguished from attempted-step failures. Planning checkpoints: `2ebd8d7a`, `67b13065`, `4bd4928d`.
- Two disjoint Sonnet executors produced actual RED/GREEN. Complete patches/tests/raw evidence landed on main `cc586d2f`; installed twins cmp equal. Opus approved 002 (56/56). Reviewer caught an introduced 001 dot-name containment bypass; fix1 RED/GREEN safely landed in `61c49e38`, independently re-reviewed 82/82 + cmp0. Confirmed distinct baseline defects: 2; introduced repair regression is not counted separately. Five remaining audit/release modules retained in INDEX; additive module2 plan under review.
- Mandatory wave `yarn test` ran once: 496/500 files, 7430/7435 tests passed, exit 1. Actual failures: STATUS budget overflow, rendered-surface validator scanning raw docs inside isolated worktrees, stale advisor freshness assertion, and rollout's nested release gate consequence. Log: `docs/AI_HANDOFF/benchmark/C97-module1-wave-test.log`. STATUS tail preserved in archive and current file reduced to 145 lines; validator regression repair being planned, no worktree deletion workaround.
- Validator repair003 independently approved116/116 after report metadata correction; confirmed distinct baseline roots now3. Fresh full-wave regression exit0:500 files7446 tests478.39s, complete log/result under `docs/AI_HANDOFF/benchmark/C97-module1-wave-reverify*`. No worktree deletion workaround.
- Module2 plan approved round2;004 intent TDD active. Module3 plan approved round2 with nested-writer controls and separately grounded counted patch-hunk candidate;008 protected separator TDD active,007→011 queued after004. Max2 implementation agents. Module4 safe landing/cleanup review and module5/6 additive planning continue.
- Executor/reviewer worktrees remain recoverable. Not shipped — still missing remaining repairs/reviews/final verification and push/release/npm.

## 2026-10-07 — C95: five measured bugs behind UKit slowness / resource use

- Owner: user report "UKit feels slow and heavy" → 5 bugs found by measurement, one task each (handoff-fullstack, 5/5 approved, 1 fix round).
- BUG-1 tee-cache sweep (`output-compression.mjs`, `src/core/output/index.js`): only the first 128 readdir names were scanned, so ~374/502 stale tee files were never removed and the over-cap rule deleted newer files; scan window now rotates (`random`).
- BUG-2 same head-of-readdir window in `hook-telemetry.mjs`, `execution-ledger.mjs`, `hook-payload-store.mjs`, `.omp/hooks/pre/ukit-bridge.js` (hook-latency dir 28 MB, files >14 d never pruned); rotating window, payload `scanned` counts eligible names only.
- BUG-3 every chained `.sh` hook spawned its own `node hook-telemetry.mjs --finish` (Edit chain: 11 node spawns → 5); `hook-chain-runner.mjs` now writes the per-step rows, `hook-telemetry.sh` skips the spawn when chained.
- BUG-4 `unic-decision.mjs` `requestBatch` ignored the circuit breaker (4,820 auth-rejected + 620 timeouts logged in `decisions.tsv`); persisted breaker (closed/open/half-open, fail-open) now skips the shadow call.
- BUG-5 hard-cap gate re-read the last 4 MB of the transcript and rewrote `compact-pressure.json` on ~95% of calls; incremental boundary probe, with safe-integer validation + full-scan fallback added in fix round 1 (invalid persisted `scannedSize` previously froze detection).
- Verification: targeted suites per task green; full `yarn test` 7354/7355 — the single failure (`tests/index/indexDiscoveryLiveness.test.js`, timing under load) passes 3/3 in isolation, unrelated. Installed twins in `.claude/` / `.omp/` synced + `cmp`-verified.
- Rollback: revert commits `handoff: wave 1` / `fix round 1` (per-task files are disjoint). Not shipped: no version bump / GitHub Release / npm publish in this cycle.
- Known leftovers: `decisions.tsv` growth and the detached `route-task.mjs` spawn per prompt (out of scope); two reviewer minors (replaced file with newline at old offset not detected in probe; extra stat call).

## 2026-10-04 — v3.4.14 (prepared): C94 advisor-plan skill + create-scope guard

- Owner: plan any task / advisor document into a ledger + bounded tasks + queue without a
  create session drifting into implementation.
- Shipped in the cycle: `advisor-plan` skill (`template_project/.claude/skills/advisor-plan/`
  SKILL.md + REFERENCE.md; planning-only, phases A gather / B decide + ledger + candidate
  plans / C review / D separate implement; audits under `docs/skill-audits/advisor-plan/`);
  manifest item `advisor-plan-skill` + route-catalog entry (order 12.15).
- Create-scope guard: `createScopeVerdict` in `handoff-model-guard.sh` blocks source/config/
  hook/agent/skill/command writes and conservative shell write patterns while the session
  intent is `create`. Claude Code + omp enforced, Codex advisory only (docs/
  HOST_CAPABILITY_MATRIX.md); kill switch `handoff.createScopeGuard=false`.
- Routing: `classifyAdvisorRequest` in `src/index/taskRouting.js`, mirrored in
  `route-task.mjs` + `skill-router.sh`; route summary carries `advisorIntent`.
- Queue contract: `QueueIntent` / `QueueOrder` / `QueueDrain` / `QueueSource` header lines in
  `docs/AI_HANDOFF/queued/README.md` + create/fullstack command docs; fullstack reports
  `Backlog: <slug>` instead of folding deliberate-future blueprints in.
- Review: two independent opus review rounds (reviewer model differs from the sonnet executors) drove two auto-fix rounds: skill text (fullstack compatibility, default related-project research, haiku gatherer, sonnet code role), router force-include + implement-order gate, create-guard hardening (patch bodies, fd redirects, touch/patch/curl/awk/git global options). Recorded gaps: `unic-decision` is not wired into advisor recognition (queued follow-up, see STATUS.md); the shell guard is a regex, not a parser.
- Status: `package.json` bumped to 3.4.14; verification/publish pending (ship step); SO-008, SO-009, GO measurement stay queued.

## 2026-10-04 — v3.4.13: handoff-create planning-only + durable intent separation

- Owner: `/ukit:handoff-create` must only plan (no code edits, no implement, queue long
  plans); `handoff-fullstack` must stay full, uninterrupted completion.
- Fix: shared `handoff-intent.mjs` (latest structured intent wins); Stop gate and
  `handoff-resume.sh` consume it; command contracts for create/fullstack + RULES.md updated.
  Windowed-out scans are `known:false` (fail-closed). 201/201 targeted tests; RED probe
  proved the regression tests are not vacuous.
- Agents: planning-only-fix implemented; patch reviewed and copied back by parent; worktrees removed.
- Verification: `UKIT_ROLLOUT_NESTED=1 yarn release:verify` passed all release checks;
  `yarn docs:render:check` passed; npm publish dry-run succeeded (724 entries,
  packed 3,092,529 bytes). Artifact packed-size cap adjusted to 3,125,000 with measured
  ~1% headroom for the shared intent module and command contracts.
- Final review caught native omp envelopes bypassing fullstack ownership and create
  overwriting `ready` tasks in a live run. Both fixed: native omp/Codex transcript
  normalization + isolated `queued/<slug>/` planning root, preserving canonical run
  state. 47/47 focused tests; RED probe failed 6 native cases with old classifier.
  Actual on-disk omp sessions now classify fullstack. Boundary-fix worktree secured
  and removed before final release verification. Independent re-review APPROVED;
  250 focused tests passed. Final npm dry-run: 724 entries, packed 3,097,874 bytes.
  Actual Codex-host command expansion was not live-tested (native fixtures pass).
- Final full verifier passed: 480 core files / 7098 tests, artifact smoke 19/19,
  doc contracts 24/24. Git main + `v3.4.13` pushed, GitHub Release published,
  npm publish succeeded; npm latest 3.4.13 and post-publish verifier passed after
  registry propagation. Release complete.

## 2026-10-02 — v3.4.12: session-scoped handoff Stop gate

- Report: a fresh planning-only session was forced by the Stop hook to continue
  `docs/AI_HANDOFF/RUN.md` ("CONTINUE IMMEDIATELY"). Gate was repo-wide.
- Fix: `evaluateHandoffCursor` takes the session `transcriptPath`; enforces only when
  STRUCTURED transcript evidence shows this session drives the run (handoff-fullstack
  command tag in a user turn, `Skill` tool_use, SessionStart resume-banner attachment).
  Unknown/unreadable transcript → legacy block (fail-closed). Config
  `handoff.fullstack.stopGateScope` = `session` (default) | `project`. omp bridge passes
  the path; `handoff-resume.sh` startup/clear = informational note only.
- Also fixed: skill-router.sh missing `};` (router dead since 3.4.11), async-lock parent
  `EEXIST` spin (15 s hang on crash paths), reset-compact-pressure async read, deadline
  convention nits, decision-coverage allowlist, tests following the cycle-91 inventory
  archive move.
- Verification: full suite green except `rollout.test.js` (runs release:verify inside
  vitest — environment-bound).

## 2026-10-01 — v3.4.10/.11: .env placeholders + answer-first gate posture

- v3.4.10: `sensitive-data-guard.mjs` `classifySecretFile` exempts every
  `.env*` name carrying a distributable marker (example/examples/sample/
  template/dist) — Read/Grep/Bash lanes. Real `.env*` stays blocked.
  Tests: 67/67 green.
- v3.4.11: gate defaulted to implement-forcing on any mutating-mode route —
  a "chỉ lên plan" / lookup question minted write debt the answer could
  never produce (Stop→Edit loop). Router stamps
  `routingContext.mutationOrder` + `planOnly` (new `isPlanOnlyRequest`,
  both routingContext sites + compactRoutingContext); `evaluateCompletion`
  releases loud (`no-mutation-order`) when the prompt ordered no mutation
  and no edit was attempted; `hasUnfinishedCompletion` mirrors it.
  265 tests green; commit 478f027c. E409 limbo burned 3.4.7/3.4.9/3.4.11
  staged-first — `latest` re-tagged via `npm dist-tag` where needed.

## 2026-10-01 — v3.4.8: completion gate releases read-only misrouted stops

- User report: the gate demanded an Edit for a pure lookup question ("nút
  Excel gọi exportExcelMonat() rồi backend nào?") — Stop → "make an Edit" →
  AskUserQuestion → Stop loop; agent had to ask permission not to edit.
- Root cause: the router's question-shape heuristics (isInformationalPrompt /
  hasAdvisoryOnlyAssertion / consultationOnlySignal) miss read-only questions
  phrased with mutation/failure vocabulary as SUBJECT; the route lands on
  local-fix/find-cause and mints write-evidence debt no honest turn produces.
- Fix: router stamps `routingContext.mutationOrder` (hasMutationOrder on the
  raw prompt) at both routingContext write sites + persists it via
  compactRoutingContext. `evaluateCompletion` releases loudly
  (`gateRelease: 'no-mutation-order'`, user-visible reason) when
  mutationOrder===false + write-evidence missing + no write attempted;
  `hasUnfinishedCompletion` mirrors the valve for resume-intent continuity.
- Safety: absent/null flag keeps pre-stamp conservative path; a real edit
  attempt (writeAttempted) keeps the normal gate.
- Verify: 167 ledger/routing tests green (incl. fixed regression where the
  valve initially clobbered `if (unfinished) return true`); live
  evaluateCompletion smoke: mo=false releases, mo=true/absent still block.
- Release: E409 limbo burned 3.4.7 and 3.4.9; 3.4.8 published, `latest`
  re-tagged via `npm dist-tag add`; parity verified. Commit 1966faf0.

## 2026-09-30 — v3.4.6: stop-hook blocks now user-visible

- User report: Claude Code kept "đứng" mid-task — silent stalls. Root cause:
  the Stop gate (completion-gate.sh → stop-coordinator.mjs) emitted
  `{"decision":"block","reason":...}` where `reason` is model-facing only —
  Claude Code never displays it. A refused stop looked like a hang.
- Fix: block decisions now also emit `systemMessage` = `[UKit] Stop blocked —
  <policyOwner>: <reason first line>` (the one hook field Claude Code shows the
  user). Edited in `main()` emission only; merge logic and `reason` untouched.
- Mirrored identical in `.claude/ukit/runtime/` + `template_project/.claude/ukit/runtime/`.
- Verify: node --check both copies; live CLI smoke produced a real block JSON
  with the new systemMessage; 20/20 hangScenarios tests green.
- Release: npm staged-E409 burned 3.4.4 + 3.4.5 (both visible in versions but
  never tagged); 3.4.6 published, `latest`=3.4.6, parity verified.

## 2026-09-28 — C90 full-project bug sweep (read-only audit)

- Re-audited the entire codebase for real execution-path bugs after the C78/C79/C80 fix cycles. 20 new confirmed/high-confidence bugs, each with root cause + evidence, in `docs/AI_HANDOFF/REPORT-C90-bug-sweep.md`. Highlights: `safe-patch.mjs` `$`-substitution corrupts patch output (C90-01); `block-dangerous` quote-concat bypass `r''m -rf` (C90-04); hook-input salvage flat key-scan returns wrong nested field → deny gates fail open on truncated payloads (C90-14); `handoff-model-guard` `TASK-\d+` regex never matches `TASK-Cxx-NNN` → push gate inert (C90-12); `memory promote` wipes docs/MEMORY.md on non-ENOENT read error (C90-11); template↔installed drift (C90-06/07/18); generated git hook runs full index rebuild synchronously with no timeout (C90-17).
- Method: 2 waves × 6 slice scouts + orchestrator verification of every claim; rejected candidates recorded in the report.

## 2026-09-28 — C89-007 golden eval + rollout verdict (final wave)

- `scripts/bench/subagent-orchestrator-eval.mjs`: pure `evaluateSubagentOrchestrator` replays frozen-corpus runs per arm and gates through the existing `computeGateComparison` per task class — `evaluation.js` needed no extension. Verdict GO/NO_GO/INCOMPARABLE; NO_GO beats INCOMPARABLE beats GO; critical defect is an independent blocker — savings never overrides quality.
- Provenance: savings via corpus `computeSavings` (provider-only both sides, unknown never reported as zero); T-002→T-001 casing gap reconciled in `normalizeUsageSource` (RESOURCE_SOURCES UPPER_SNAKE ↔ corpus lower-kebab). VM lane consumes `readEvidence` + `promote()` verbatim; replay-comparison artifacts excluded from sampled runs.
- Live verdict: INCOMPARABLE — zero scored fixture runs, zero VM evidence records; stage unchanged (operator chooses rollout); SO-008/009 stay deferred pending real evidence. Verdict doc: `docs/AI_HANDOFF/benchmark/subagent-orchestrator-verdict.md` (generated, reproducible via CLI).

## 2026-09-28 — C89-004 host capability truth + safe disclosure

- `probeSubagentCapabilities(host,opts)` in `agentRuntime/adapters.js`: 9 SPEC §12 capabilities × 4 lanes (3 engines + owned-vm), statuses supported/advisory/unsupported/unverified. Shared `probeRunnerPrimitives` extracted from `probeHostAdapter` (behavior identical); `supported` only via owned journal (completionSignal) or `liveHostE2E`+evidenceRef; `advisory`/`unsupported` are fixed bounds evidence never promotes. Ambiguous env → host:null, all unverified/unsupported, never a guessed lane.
- Truth table published in the SAME manifest: `manifests/hostCapabilities.yaml` `subagentOrchestration` + `docs/HOST_CAPABILITY_MATRIX.md` § Subagent orchestration; consistency test extended (schema + doc-mirror + honesty bound vs probe defaults + codex ≤ advisory ceiling).
- Owned-vm spawn `supported` via `runLivePlan` evidence (shadowRun.test.js real supervisor launch); engine-lane spawn stays `unverified` until live host E2E declared.

> Older entries rotated to docs/WORKLOG_ARCHIVE.md (DOC-105 rotation). Historical
> lines may reference `templates/` template roots — consult the archive, not this file.

Budget rules: keep this file under the doctor's 600-line budget. Oldest-dated complete
entries move to `docs/WORKLOG_ARCHIVE.md` (gitignored, machine-local; newest-first, matching
this file's order) as contiguous blocks — entries are moved, never copied. Overlap check
after each move, stated concretely: every moved entry title is grepped verbatim
(`grep -Fc "<entry title>"`) and must show exactly 1 hit in the archive and 0 in this file,
so no non-header line of a moved entry exists in both files.
