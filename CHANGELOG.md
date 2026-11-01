# Changelog

All notable changes to UKit are documented here.

## 3.4.75 - 2026-11-01

- Publish receipts bind to artifact integrity.

## 3.4.74 - 2026-10-30

**Route publication protocol, handoff ownership authority and explicit legacy adoption; no live-host certification beyond the isolated native OMP A/B/C acceptance recorded in `docs/STATUS.md`.**

- Route publication: pending sidecar → shared write with UUID revision → final sidecar commit across all route writers/readers (`docs/ROUTE_PUBLICATION.md`); Stop coherence tests and a fault-injection matrix cover torn/concurrent publication.
- Handoff ownership: immutable run binding plus per-run authority record (generation/history) in `handoff-provenance.mjs`; `resolveCursorApplicability` yields OWNED / NOT_OWNED / UNKNOWN and UNKNOWN is never treated as ownership. Not described as fail-safe beyond what the tests prove.
- OMP case A: a Stop with unavailable route identity is released as NOT_OWNED only when a bounded transcript intent scan proves the session never targeted the handoff; torn or non-JSON-shaped transcript lines stay unknown. Intent only releases a non-claimant and never grants ownership. Claude/OMP Stop differences are documented and tested (`stopHostSemantics.test.js`); advisory or loop-breaker release is not completion evidence.
- Legacy adoption: owner-invoked `--adopt-legacy-run=<sha256>` only (never at session start or Stop), validated under lock against the cursor snapshot hash; preserves content and state and never declares a run done.
- Publication intent: `publicationScope` treats "do not publish until/unless …" as a temporary restriction rather than a task-wide prohibition (it never grants authorization); `evidenceStatement` masks the repo's own release-policy sentence so it is not read as an execution order; `SEMANTIC_ENGINE_VERSION` bumped so cached intent scans are invalidated.
- Release completion: `releasePublicationMissing` accepts only a task-owned, tool-use-attributed, non-masked publish receipt with a parsed `+ pkg@version` line followed by a later same-scope registry view (registry state alone is not proof); `cron-operation-adapter` reports publish receipts without that line as unproven; background completions apply the masked-exit check.
- Artifact budget: packed < 3,500,000 and unpacked < 11,300,000 bytes.

## 3.4.73 - 2026-10-28

- Git history proof tolerates unrelated untracked files; tracked/staged drift and explicit whole-tree clean obligations remain strict. No filename exemptions.
- Native ledger-to-Stop fixtures cover Claude Code/Codex/omp, repeated Stop and untracked shipped-source publication drift; not live-host certification.

## 3.4.72 - 2026-10-28

- Native evidence: reject background, masked and test-expression exits as operation/verification proof; retain supported foreground controls across shared Claude Code/Codex/OMP fixtures. No live-host certification.
- Completion: retained publication-only debt uses task-owned registry proof only without a real operation goal; unrelated Git/service duties remain enforced.
- Self-improve: serialize deferred AUTO queue replay/merge, retain snapshots/provenance and corrupt/legacy entries, drain only written tasks; dry-run remains read-only.
- Release recovery: bind mandatory phase exits and independent final review to unchanged candidate bytes; publish lifecycle refuses missing prerequisites. Local evidence files are integrity checks, not cryptographic identity proof. Final acceptance and isolated registry consumers remain pending; 3.4.71 incident evidence is preserved below.

## 3.4.71 - 2026-10-28

**F-7 intent scope, release-freeze coordination and Claude Code operation-receipt exit proof; no native-host certification.**

- Classification (F-7): an inspection verb followed by an interrogative object ("review how the publish and deploy flow works", "explain why update failed") no longer lets its coordinated fragments become orders. The collapse ends at `then` or any coordinator followed by an action verb, so real orders after the question (including bare-verb, Vietnamese and adverb-interposed forms) keep their kind. Independent review probed ~490 prompt pairs against 3.4.70 with no remaining executable-to-READ_ONLY regression except intended compound-noun cases.
- Self-improve: added a verifier freeze marker and deferred AUTO queue. Later review found repeated frozen passes could overwrite queued proposals; the original no-loss claim was incorrect.
- Completion evidence: added Claude Code clean-PostToolUse shell-exit inference. Later review found background-child attribution unsafe; shell success alone is not native-operation success. No live-host certification.
- Verification: full `yarn test` 698 files / 11,371 passed / 3 skipped, exit 0; official verifier PASS. Unpacked budget 11,200,000 owner-approved. Published before final independent CHANGES-REQUESTED review; normal-update testing also changed the owner's global installation instead of staying isolated. 3.4.71 was published, not fully accepted. Wrapper/correlation/stale-obligation and P2 work remained open.

## 3.4.70 - 2026-10-26

**Task-owned completion evidence and bounded reminder recovery; no native-host certification.**

- Classification: configuration comparisons, read-only output specifications and owner-approval reminders do not inherit mutation or verification debt. Explicit verification and publication orders retain their own obligations; private Git scope and later affirmative orders remain distinct. Descriptive acceptance-review prose — subordinator continuation fragments ("…, including source fixes F-3") and non-imperative goal/acceptance lines ("Final product goal: … normal ukit update pass") — no longer routes read-only reviews as implementation orders; any imperative fragment inside such a line still enforces write+verification.
- Completion: preserve truthful blocked outcomes, scoped exhausted-denial reconciliation and native Git/remote evidence. Launch acknowledgements, missing exit proof, masked commands, foreign receipts and stale parity cannot prove success. Docs-only Handoff creation honors the owner's explicit Git publication scope.
- Reminder recovery: reapply classified evidence obligations even when the task-kind signature is unchanged. Repeated read-only reminders need no artificial checkpoint verification; owned external blockers remain blocked rather than successful. No permission reset, receipt bypass or safety relaxation.
- Release verification: bind mandatory phases to candidate bytes and fail on drift; run existing live-documentation checks before expensive gates and retain external per-run result metadata. Mandatory lanes, artifact budgets and timeouts are unchanged.
- Evidence limits: targeted regressions and independent reviews cover shared Claude/OMP sources and fixtures; Codex remains advisory where no native hook exists. Historical failed verifier runs remain failed. The review integration fixture now has a measured, first-case-only 15s allowance after bounded child-latency reproduction; global/runtime timeouts are unchanged. Discovery deadline testing waits for the intended filesystem phase instead of racing startup I/O. No speculative performance fix or exact historical slowdown attribution is claimed.

## 3.4.69 - 2026-10-25

**Narrow shared-lock cancellation repair; no new unattended-Handoff certification.**

- Fix: cancellation after a successful lock owner stamp now passes through token-checked, best-effort release before returning `aborted`; the callback remains unexecuted. Deterministic regression verifies lock absence and immediate reacquisition.
- Tests: managed Handoff template cases pin owner-byte preservation, exact sidecar bytes/provenance and no-write aligned behavior. Preflight fixtures now use an independent temporary Git repository with ownership-checked cleanup, avoiding default dirty-worktree/sandbox accumulation without touching retained evidence.
- Verification: independent original and cleanup-only reviews approved with minor findings; full release verifier passed (core 10,741 passed / three skipped, isolated handoff 351/351, artifact 39/39). Cleanup review retains a non-blocking concurrency-sensitive source-inventory assertion and fail-loud fixture cleanup caveats.
- Limits unchanged: native isolation dispatch, clean unattended lifecycle/native-host acceptance, historical `ukitcmd25` loss and unidentified `79/1` remain unresolved. This fix is not established as the cause of those incidents. No 3.4.68 live-gate waiver is inherited or live acceptance claimed.

## 3.4.68 - 2026-10-25

**Stable hardening release; outstanding live acceptance explicitly deferred by the owner for the internal six-person team. This is not certification of unattended Handoff.**

- Planning: durable source snapshots, recorded validator/independent-review ready gates, amendment/plan-count/overwrite controls, and realpath-safe installed helper entrypoints.
- Runtime: authenticated asynchronous delegation completion, bounded recovery and claim fencing; landing coordinated with claims; explicit already-applied adoption and non-completing metadata reconciliation; completed-only archive/resume safeguards and three-engine adapter consistency.
- Owner preservation: managed Handoff templates refresh only with provenance, retain custom content/sidecars safely through update and uninstall; prevent shell-keyword/state-builtin permission minting, with provenance-only sanitizer.
- Classification/continuation: read-only output specifications and scheduled permission reminders no longer manufacture implementation work; real edit orders retain evidence obligations.
- Safety: existing-only delegation guard also honors restrictive runner policy without a RUN marker. Planning instructions omit isolation, but **actual native dispatch is not fixed**: the latest create10 failed at its first isolation-bearing Agent call (0/10 accepted, nine skipped). The guard remains; no payload stripping, trust/permission expansion or provider workaround.
- Known limits retained: clean unattended multi-plan execution, review-return/replan, blocked-independent scheduling, wait/no-duplicate, interruption/cycle resume, late-create frozen scope, pause/compact, current-candidate OMP lifecycle and missing native-host/platform coverage are not certified. Historical unidentified `79/1` and lost `ukitcmd25` (29/30) remain unexplained; later passing checks do not resolve them. Inspection-command friction also remains.
- Evidence: reviewed repair groups; full code-candidate suite 673 files / 10,771 tests passed, three skipped. Recovered roadmap 8/8, integration 61/61, completed-only archive and unchanged reinvocation remain recovery evidence, not a clean unattended PASS. The owner explicitly waived these outstanding live gates as release blockers, not technical/package/registry-consumer checks. No FAIL/BLOCKED evidence is relabeled PASS.

## 3.4.67 - 2026-10-23

- Fix: a wait/monitor/hold-only request ("keep waiting on the verifier job, read output to the footer, do not edit while the candidate is frozen") is now classified verification-only (`READ_ONLY`, `verification-evidence`) instead of the `CODE_IMPLEMENTATION` default that demanded `write-evidence` and forced an Edit/Write. A wait that also carries a real order ("wait, then fix src/app.js") stays an implementation. Vietnamese "rồi" now splits clauses for this check. Both classifier copies (`src/core/executionContracts.js`, installed `route-resolver.mjs`) changed together; regression in `tests/hooks/gateIntentClassification.test.js`.
- Test-only: `hookProcessTree` escapee regression budget no longer races a cold Node start under full-suite load.

## 3.4.66 - 2026-10-23

**Handoff hardening: scope-frozen runs, completed-only ARCHIVE, bounded repair, isolated verification.**
- Stop coordinator: INDEX task rows parse positionally (empty cells keep columns; malformed rows fail closed); an unreadable or vanished archive snapshot no longer falls back to stale task headers; optional `ScopeQueue`/`Cycle` freeze a run to its assigned scope so unrelated queued or archived history cannot prove completion; `Paused: yes` releases continuation without minting completion.
- Archive writer: canonical `docs/AI_HANDOFF/ARCHIVE/cycle-NN/`; refuses (before any write) symlinked docs/AI_HANDOFF/archive/cycle/INDEX/TASK paths, malformed or unreadable prior snapshots and any task-enumeration error instead of snapshotting a partial cycle; legacy lowercase archives stay read-only.
- Commands: create queues independent plans instead of overwriting, preserves sources and amendments; fullstack/implement/review commit with `git commit --only` explicit paths (unrelated staged and unstaged owner work preserved, proven against a real Git fixture); failures route to bounded repair or replan instead of blocked; one persisted Recovery exception after escalation; clear pauses and preserves unfinished work and keeps read-back write verification; blocked is reserved for external blockers or genuine owner requirement conflicts.
- `yarn test:handoff` now runs `tests/handoff/**` in a disposable copy with throwaway HOME, excluded live handoff state (any-case ARCHIVE), vetted symlinks, checked git setup, bounded children and explicit path validation; wired into `release:verify`.

## 3.4.65 - 2026-10-22

**Configuration capture: Vietnamese comparison is not a mutation order.**
- Original pilot prompt reproduced CONFIGURATION/external with no operationGoal: “Đối chiếu cấu hình đang hoạt động” normalized to `doi chieu`, then `doi` was mistaken for “đổi” (change). Exclude only `doi chieu` from config mutation verbs in the three shared classifier copies; do not change repository detection, operation receipts or completion gates.
- Exact prompt fixture, comparison variants and genuine change commands (including comparison followed by change) retain regression coverage. Existing Stop-boundary reconciliation corrects the stale classified contract without resetting task identity/counters; original rotated live contract is not reconstructed or sealed.
- Authorized one-pair CLI-worker experiment: cap2 COMPLETE 4/4; cap4 INCOMPLETE 2/4. No four-worker adoption, extra arm, global/BAGuide/default change or native OMP throughput claim. Experiment harness/report are repository evidence, not installed runtime.

## 3.4.64 - 2026-10-22

**Completion Gate: defect-contingent repair/release is not an unconditional publish order.**
- Exact approved pilot prompt reproduced false `release-publication`: line/comma splitting detached `release npm` from the preceding wrapped “Nếu gặp bug UKit…” condition. Standing policy/carryover is not needed to reproduce it.
- Preserve defect-repair sentence scope across line wraps; activate its release branch only after owned runtime writes. Direct publish commands still require registry verification, and foreign-task proofs remain rejected.
- Do not interpret hashed write-bank keys as paths; bank the runtime-write classification separately across same-task rekeys. Docs/test-only direct writes do not activate repair publication. Legacy pathless Bash deltas remain conservative (may demand release); no new path-attribution architecture added.
- Pilot preflight narrowed to existing host interfaces and exact condition-change options; no paid arms, no relaxed limits adopted, no BAGuide/default changes.

## 3.4.63 - 2026-10-22

**Completion recovery: background pending is not a pipeline.**
- Reproduced task `task-848c14831946f7c359cdf11faf45edd2` / `bk1n4wpks`: bare release verifier exited 0 in host notification; Bash/grep read did not ingest completion. Launch and masked-shell receipts share `exitStatusUnproven`; recovery falsely asserted pipeline and requested reruns.
- Diagnostic-only fix: background launch -> wait SAME job, no duplicate; host completion -> Read task output through footer, not rerun; masked shell -> wrapper status unproven, actual pipe only a possible cause. Receipt acceptance/freshness unchanged; unsupported hosts remain fail-closed.
- Regressions: pending, host completion+Bash vs Read, later launch not masking valid completion, failed runner, masked wrapper, analysis-doc freshness vs living STATUS; existing forged/mismatched/duplicate/foreign/stale controls retained.
- Release-gate fixture repair: TERM-ignoring grandchild now signals readiness after handler installation before the measured runner deadline starts (injected real child); retains ≥700ms grace/escalation and no-survivor assertions. Production hook-process unchanged.
- Independent four-task fixture pilot and whole-workflow budget proposal recorded; no paid pilot. OMP genuine-service live smoke remains unverified (deterministic RPC bash lacks name/ready); no claim of every-service coverage.

## 3.4.62 - 2026-10-22

**Handoff commands: state what `handoff.maxParallelAgents` counts (wording only).**
- The cap is child workers of ONE batch or review set, summed across roles (implementers and reviewers together); the main session is outside it; it is not a session-wide limit; it is prompt-level guidance (no hook counts children) and the host's own concurrency limit is separate. Added to `handoff-implement`, `handoff-fullstack` (implement batch + review set) and `handoff-review`.
- No default, config key, scope or behavior change. Basis: BAGuide field audit (peak 14 concurrent children while the cap text said 2, never refused), see `docs/analysis/CONCURRENCY-CHECKPOINT-2026-10-22.md`.

## 3.4.61 - 2026-10-22

**omp bash: stop sending the call shape the host rejects (`name` + `async`/`timeout`).**
- Field evidence (BAGuide session log, 2026-10-19..22): 1,771 of 6,541 bash calls failed with "Service mode does not accept async or timeout; use ready.timeout for readiness." Every failing call carried `name` with `async`/`timeout`; calls without `name` never failed and 66 immediate retries that dropped `name` succeeded. `name` was used as a label on finite commands.
- Host contract (omp 18.12.5 bash `execute`, read from the installed binary): `name` selects SERVICE mode, which rejects `async === true` and any `timeout`; readiness is `ready.timeout`. Without `name`, `async`/`timeout` are valid and `ready` is only ignored with a warning.
- Change: `omp-bash-call-guard.mjs` (block-only, stateless, never rewrites input or changes a command's meaning) wired into the omp bridge `tool_call` for `bash`; the block reason separates the two intents (finite command: drop `name`/`ready`; service: drop `async`/`timeout`, use `ready.timeout`). Same rule added to the Stall & Wait instructions (STALL-02) for all three engines.
- Live smoke (omp 18.12.5, isolated temp project with the template bridge, model `unic/unic-lite`, BAGuide and the omp binary untouched): `name`+`timeout` was blocked with the UKit preflight text (not the host's "Service mode..." text), so the `tool_call` hook runs before the host validator; a finite command ran; the corrected retry (name dropped) ran and was not blocked. NOT verified live: a genuine service call (the test model kept adding a top-level `timeout`; one attempt hung with no output and was stopped; no process was left running). The service-allowed path is covered only by the bridge-boundary tests. Guidance, not host enforcement.
- Flaky test root cause + fix: `withTransientFsRetry` compared `Date.now()` against a deadline while sleeping with `setTimeout`; node timers can fire up to ~2% early at small delays, so after a clamped sleep the clock still showed time remaining and an extra attempt ran. It now measures with `performance.now()` (injectable `now`/`sleep`) and stops after a sleep that exhausted the deadline. Regression: `tests/hooks/transientFsRetry.test.js` (controlled clock incl. early-timer skew, plus one real-timer smoke); 30/30 repeated runs.
- Review freshness through a real Bash mutation (git fixture, real PostToolUse receipt): review approved -> `sed -i` via Bash -> `changeSeq` advances, review is `review-stale`, verification is `edited-after-verification`; a no-op Bash keeps the approval. No defect reproduced; regression `tests/hooks/playbookReviewBashMutation.test.js`.
- Regression: `tests/hooks/ompBashCallGuard.test.js` (normal finite command with timeout/async allowed; genuine service with `ready.timeout` allowed; `name`+`timeout` / `name`+`async` blocked repeatably; blank `name` is not service mode; input never mutated).

## 3.4.60 - 2026-10-22

**Completion Gate: a background completion footer is no longer trusted on its own.**
- Gap: 3.4.59 accepted `[exited with code N]` at the end of `.../tasks/<id>.output` as the runner's exit status. That file holds the runner's own stdout, so a process (or a test fixture) that prints the footer while still running, or before a non-zero exit, could produce a false PASS.
- Fix: a completion is accepted only when the session transcript holds the HOST's `<task-notification>` for the same task id (queue event or plain user turn; tool-result text, including a Read of the output file, never counts) and its exit code equals the footer. No notification -> `no-host-notification`; disagreement -> `host-footer-mismatch`. A host-reported failure is recorded as failed.
- Regression: `tests/hooks/backgroundCompletionForgery.test.js` (footer printed while running, imitation notification inside a tool result, matching notification, mismatching exit, host failure, other task id); lifecycle tests now mirror the host notification.
- Limit: needs `transcript_path` in the hook payload (Claude Code provides it); without it a background completion stays unproven. omp/Codex shapes not covered; replay, not a live host.

## 3.4.59 - 2026-10-22

**Completion Gate: a host-backgrounded verification can now complete through a supported, provenance-bound result capture.**
- Gap: 3.4.57 made a background launch acknowledgement unproven, but nothing could later turn it into evidence, so the only route was re-running a long suite in the foreground. Claude Code delivers the completion as a task-notification the hooks never see; the host does write the runner's output to `.../tasks/<id>.output` ending in `[exited with code N]`.
- Fix: when the agent reads that file back, the ledger records a verification receipt bound to the launch receipt by `backgroundTaskId` (same task ledger, so another task/session finds no launch), exit status from the host footer, judged against the LAUNCH tree fingerprint. Rejected: no footer (still running / "passed" text only), no matching launch, duplicate completion, output file older than the launch. Exit 1 yields a failed verdict.
- Regression: `tests/hooks/backgroundCompletionLifecycle.test.js` (success, failure, partial, duplicate, other task, other session, late, stale file, unrelated file, Stop-gate outcomes). Also `tests/orchestration/schedulingHarness.test.js`: a deterministic offline scheduling-logic model (not a throughput benchmark).
- Limit: replay of the host file format observed on Claude Code; omp/Codex background shapes are not covered, and no hook receives the notification itself.

## 3.4.58 - 2026-10-22

**Completion Gate: plain publish orders create the registry obligation, new tasks do not inherit the previous task's evidence, and a Vietnamese status line about a config is not a config order.**
- Bug: "Please/Now npm publish the package", "Đưa package lên npm" and "Phát hành bản này lên npm" were not read as publish orders, so code + tests PASS completed the gate with nothing on the registry. `promptOrdersNpmPublish` now accepts polite/sequencing prefixes and the Vietnamese publish verbs; negations, `--dry-run` and prohibitions still create no debt.
- Bug: a new task inherited the previous task's classifier-owned contract fields and MIXED evidence (a stale `git-integrity push` goal and `operation-verification` under "npm publish the package"), so a correct publish run stayed blocked on an unordered push. `skill-router.sh` now resets them when a new task starts.
- Bug: "OMP version/config đã load lúc bắt đầu vẫn unknown" classified CONFIGURATION/external (`bat` in "bắt đầu", `tat` in "tất cả" read as toggle verbs), demanding operation proof for a status report. `bat`/`tat` no longer match those phrases; real "Bật/Tắt config" orders stay CONFIGURATION (3 classifier copies + mirrors).
- Regression: `tests/hooks/releaseCompletionEvidence.test.js` (resolver → contract → gate), `tests/hooks/configPreferenceNotOrder.test.js` + real-prompt fixture.
- Limit: the resolver still emits no release-specific contract field; the obligation is enforced gate-side from the prompt. Verified offline on macOS/Node 22; replay, not a live host.

## 3.4.57 - 2026-10-22

**Completion Gate: background launch acknowledgements are not verification evidence; stale-contract reconciliation covers all obligation fields and the Stop boundary.**
- Bug: a host-backgrounded Bash runner (`run_in_background`) answers with a launch acknowledgement (`backgroundTaskId` / "Command running in background with ID: …") that carries no exit status, yet the ledger minted a `test-verified` verdict from it. The ack now records an `unproven` verification receipt (`exitStatusUnproven`, not success); a foreground exit status is still required. Completion of the background job is a separate host event and is not accepted as evidence by this change.
- Stale contract (3.4.56 follow-up): reconciliation now compares kind plus `operationGoal` / `configurationScope` / `releasePolicy` / `reportArtifact` and replaces classifier-owned fields wholesale (no leaked stale `operationGoal`); the Stop evaluator (`execution-ledger.mjs --evaluate-stop`) also reconciles in memory, so read-only / Bash-only tasks (which never trigger the router) no longer stay stuck. Only `contractOrigin: classified` contracts are eligible; system-carried and status-report contracts, and genuine MIXED/OPERATIONAL contracts, are unchanged.
- Regression: `tests/hooks/backgroundLaunchAckNotEvidence.test.js`, extended `tests/hooks/staleContractRederive.test.js`.
- Verified offline on macOS/Node 22; replay, not a live host.

## 3.4.56 - 2026-10-22

**Completion Gate: a stale self-classified contract is re-derived from the task's own prompt on continuation.**
- Field case: after the 3.4.55 classifier fix, an in-flight task kept its previously stored MIXED contract (continuations reused `routeSummary.executionContract` verbatim), so the gate still demanded `operation-verification` the user's prompt never ordered.
- Fix (`persistRouteState` in `skill-router.sh`): on a non-system continuation whose stored contract was classified by the router (`contractOrigin` != `carried-system`, not a status report), the contract is re-classified from `lastExplicitUserPromptText`; it is replaced only when the taskKind differs. Genuine contracts re-classify identically and are kept; system-carried contracts are never touched. No gate loosening, no receipts added.
- Regression: `tests/hooks/staleContractRederive.test.js` (stale MIXED corrected, genuine MIXED retained, carried-system untouched, new task classified on its own).
- Verified offline on macOS/Node 22; hook replay, not a live host.

## 3.4.55 - 2026-10-22

**Completion Gate: preference, conditional-future and prohibition-list text is not an order (field false-block).**
- Field case: an audit prompt saying "Ưu tiên configuration change" (preference) and "Nếu chỉ cần configuration change:" (future branch) was classified `CONFIGURATION`/external, so the Stop gate demanded `operation-verification` for a config edit nobody ordered (task `task-0c7425cb…`, `accepted-count=0`). A follow-up prompt listing what an authorization does NOT allow as bullets ("không cho phép: - restart …") plus "Negative controls: … chỉnh config/restart/deploy" was classified `MIXED`/service-runtime.
- Fix (`neutralizeNonOrders` in all three classifier copies: `src/core/executionContracts.js`, `route-resolver.mjs` mirror, `skill-router.sh` inline): a config preference, a prohibition-header bullet list (bounded to its own sentence and ended by a blank line) and "negative/positive controls" test-case bullets are neutralized; the audit/inspect/review lead filter now tolerates bullet prefixes. Gate, ledger and loop-breaker logic untouched; genuine config/restart/deploy orders and mixed implementation tasks keep their obligations (negative controls in tests).
- Regression: `tests/hooks/configPreferenceNotOrder.test.js` (src + installed + hook copy; real prompt fixtures `concurrency-audit-config-preference-prompt.txt`, `authorization-boundary-bullets-prompt.txt`). Independent review found one false negative (header regex swallowed the whole line before it); fixed and pinned.
- Housekeeping: `docs/STATUS.md` rotated under its 150-line budget (verbatim archive), concurrency audit report registered in `manifests/documentation.yaml`.
- Verified offline on macOS/Node 22; classifier replay, not a live OMP/Claude Code/Codex session; Windows/Linux not run.

## 3.4.54 - 2026-10-22

**Completion Gate: a stated prohibition is not an operation order (field false-block).**
- Fix: `classifyTaskSemantics` (src + shipped `route-resolver.mjs` mirror) treated "Production deploy/restart vẫn bị cấm", "production deploy vẫn bị chặn", "forbidden deploy/publish" and a bare list item "Production restart." as actionable runtime operations, so an audit/report prompt became MIXED + service-runtime and the Stop gate demanded `operation-verification` for a restart nobody ordered.
- New guard `operationNotOrdered` applies to the git/runtime operation checks only: a prohibition attached to the operation, or a bare production-operation noun item, orders nothing. Lift/past markers ("was prohibited, owner now allows", "even though it is not allowed", "khong bi chan") keep the clause an order. Real orders (restart + verify, deploy to production, fix + restart) are unchanged.
- Regression: `tests/hooks/prohibitionNotOrder.test.js` (78 cases across src + installed copies) with the real field prompt fixture. Ledger, gates and release logic untouched.
- Verified offline on macOS/Node 22; OMP/Claude Code coverage is classifier replay, not live host.

## 3.4.53 - 2026-10-22

**Stop-level closure of the UNPROVEN verdict (follow-up to 3.4.52).**
- `recoveryInstruction`: a non-current `unproven` verdict no longer yields "verdict is stale, re-run at current head"; it names the real gap (masked pipe, exit status unproven) and never "fix the failure".
- `stop-coordinator`: the `verify:pass` predicate and `goalVerificationVerdict` treat `unproven` as unmet but report "unproven (exit status not proven)", not a verified failure; `unproven` never counts as a pass.
- New Stop-level regressions (`tests/hooks/executionLedgerStopLifecycle.test.js`, GC-03e): UNPROVEN neither failure nor PASS; exhausted retry budget ends visibly without a recovery loop or write demand; same-task same-command PASS clears its own blocker, a different command / UNPROVEN rerun / another task does not; a superseded failure stops producing recovery text.
- Note: `tests/handoff/**` is excluded from `vitest`; run `tests/handoff/goalCompletion.test.js` with `node --test` (vitest exits 1 with "No test files found").
- Verified offline on macOS/Node 22; no live host proof.

## 3.4.52 - 2026-10-22

**Verification-loop ledger integrity (post-3.4.51 follow-up).**
- Fix: the fd number of a redirection (`2>&1`, `2>/dev/null`, `12>&1`) leaked into the verification-loop fingerprint as an argument, so `... .test.js 2>&1 | tail` was reported as `... .test.js 2`. Genuine numeric arguments and quoted text are untouched.
- A masked-pipe exit (`exitStatusUnproven`) now carries its own non-satisfying `unproven` verdict kind and is no longer counted as a definite failure toward the verification-loop streak.
- A later valid PASS of the same command on the same task/ledger clears its own sticky `verification-loop` blocker; evidence never crosses tasks or ledgers. Wrapper exit 0 still never becomes PASS.
- Regressions: `tests/hooks/executionLedger*.test.js`, `verificationExitProof`. Verified offline on macOS/Node 22; live host (Claude Code/OMP) in-memory state unverified, reload/`ukit update` + restart needed to load the fix.

## 3.4.51 - 2026-10-21

**Handoff orchestration integrity (CKit/OMP 18.12.5 incident audit).**
- OMP `Task` preflight (block-only): an ordinary agent carrying `sourceSession`/`model` (any value, even empty) or batch-root `sourceSession`/`model` is blocked with exact remove-field guidance; args are never rewritten, seance stays native-owned. Retries are counted per session + task instance + fingerprint (prose/name/status excluded), hashed, bounded and persisted; STOP guidance after two identical blocks.
- Stop-gate continuation provenance: only positively native/system-origin continuations (OMP branch `session-stop-continuation` match) reuse the task contract; a user paste of the gate text mints a fresh task. Pending-continuation marker is session/task/reason-hash scoped and lock-serialized.
- Resumable records now require exact stored task-id equality (lossy filename normalization could collide).
- Classifier: diagnostic "which config changed" reports are READ_ONLY; forward configuration orders and mixed source mutation + report stay CONFIGURATION / CODE_IMPLEMENTATION.
- Review-panel aggregation: FAIL/NOT_RUN dominate, underscore verdict aliases normalized, executable N/A becomes NOT_RUN; explicit product / integration-evidence / status-only review kinds. Handoff commands carry retry-fingerprint and pending-review continuity rules.
- Audit: `docs/analysis/HANDOFF-INTENT-DISPATCH-AUDIT.md`. Historical CKit wrapper/contract origin remains unknown; verified offline on macOS/Node 22 only; no live host proof, no CI dispatch.

## 3.4.50 - 2026-10-21

**Verification exit-proof integrity (long-run OMP field audit).**
- Fix execution-ledger false PASS receipts: a bare `pipefail`/`PIPESTATUS` word (e.g. `echo pipefail`) no longer exempts a masked pipe; only real `set -o pipefail` before the pipe or an immediate `exit ${PIPESTATUS[n]}` with the correct index proves the runner status.
- A runner followed by `|| …`, backgrounded with `&`, inside a `for`/`while`/`case` flow, behind `bash -c` hiding a masked pipe, or followed by `exit 0`/`true`/`:`/leading `!` is recorded as `exitStatusUnproven` (not passing). Claude `tool_response.interrupted:true` now counts as failure.
- Bare runners, `cd repo; runner`, `&&` chains, real pipefail and terminal subshell/group runners stay accepted. Sequential consumers (including `; echo "exit=$?"`) and `if runner; then echo ok; fi` no longer receive PASS credit: recognizing a runner attempt does not prove its exit. Loop keywords as runner arguments (`vitest -t case`) are not loops.
- Audit report: `UKIT_LONG_RUN_ORCHESTRATION_AUDIT.md`. Verified locally on macOS/Node 22 only; OMP live host-ordering attribution remains UNVERIFIED. No CI dispatch.

## 3.4.49 - 2026-10-19

**Conditional consumer verification intent closure.**
- Fix a live Completion Gate false write obligation: a verification request ("Mục tiêu: xác nhận …") whose source repair/release steps apply only if a defect is found, plus a disposable test-project setup, was classified CODE_IMPLEMENTATION and demanded write-evidence even after a real `npm test` exit 0. The classifier now recognizes a declared verification goal with a narrowly structured conditional repair branch and `xác nhận` as a verify lead; unconditional trailing orders, quoted goals and non-repair conditionals still block.
- Safety preserved: when the conditional repair branch is actually taken (an owned in-project substantive source write), the evaluator re-activates the release-publication demand; explicit publish prohibitions dominate. Classifier copies (src, resolver, hook) are pinned by a mirror parity test.
- Reproduced through the npm 3.4.48 consumer router/record/Stop lifecycle with real native exits; no receipt fabrication, task reassignment or ledger reset. Direct `node --test` recognition is unchanged. Verified on macOS/Node 22 only; OMP live attribution UNVERIFIED; no paid OMP smoke or CI dispatch.

## 3.4.48 - 2026-10-19

**Completion evidence closure and reproducible multi-host installation.**
- Recognize standalone `git diff --check` as native Git verification rather than a dry-run mutation. Failed/masked mutations, piped verification, foreign-task evidence and release remote/tag divergence still block.
- Preserve task ownership through host-consumed coordination notices and continuations; bound Stop diagnostics without accepting incomplete work. Explicit no-publication lists and quoted/report-only references do not authorize a release.
- Integrate verified OMP child-session/model-ownership safeguards, delegation runtime, installer defaults migration, runtime package dependencies and reproducible scaffolds.
- Verified locally on macOS/Node 22. Claude/Codex/OMP asset installation is covered; OMP Full Playbook live correctness and trusted worker/dispatch attribution remain UNVERIFIED. No paid OMP smoke or cross-platform live PASS is claimed.

## 3.4.47 - 2026-10-18

**Supervisor subagent usage attribution and rendered-instruction parity checks.**
- Record subagent usage at the supervisor's terminal completion/cancellation boundary, using typed operation metadata and existing exactly-once guards. Provider-authenticated usage remains blocked; host transcript values are not relabeled as provider data.
- Add read-only `render-instructions.mjs --parity` to byte-compare rendered root instructions with existing root files, including fixture-target support and drift diagnostics.
- Add manual-only `/ukit:ci-check` cross-platform CI tooling; it remains opt-in and never pushes, merges, or publishes.
- Locally verified on macOS/Node 22. Q-C98-1 and Q-C98-3 remain blocked on provider-authenticated data/privacy approval; no provider identity/pricing/cache model is claimed.
## 3.4.46 - 2026-10-18

**Completion contract P0: forensic intent, attributable release evidence and conditional NO-GO.**
- Correct negated/quoted forensic requests and Vietnamese status questions; explicit report artifacts require owned writes and nonempty output. External scratch writes do not count as product changes.
- Conditional release contracts with a named `release:verify` preflight accept only current-task attributable native failure as terminal `RELEASE_NO_GO`, never publication success. Missing implementation writes still block; passing preflight retains publication obligations. Masked commands and stale receipts remain unproven.
- Accept standalone `npm view <package> version --prefer-online` evidence without republishing; improve task/obligation diagnostics. OMP artifact checks use the installed project cwd.
- Exclude only repository coverage/transcript audit scripts from npm; retain runtime and customer assets and the strict artifact budget.
- Verified locally on macOS/Node 22 with real isolated OMP child-hook chains; no provider calls or GitHub Actions dispatch. Historical release ledger replay remains partial; OMP mid-task freeze remains open. UNIC Decision stays unchanged/off.

## 3.4.45 - 2026-10-17

**P1 correctness repair: implementation prompts, release identity, large-transcript intent, continuation ownership.**
- Implementation prompts ("fix/apply ...", Vietnamese "van sua" defer-strip) are no longer misread as READ_ONLY; negation scope is bounded and covered by a classification matrix built from a real prompt fixture.
- Completion Gate release identity is decided by tag + shipped-file state, not HEAD==tag alone: a docs-only HEAD ahead of the tag passes; uncommitted/untracked shipped files, or a missing tag in a tagging repo, still require `release-publication`.
- Transcripts above 32 MiB use one shared incremental intent scan (project-local cache under `.ukit/storage/cache/handoff-intent`, never written into `template_project`), wired into the Claude guard, OMP bridge and Stop coordinator. The first inconclusive call is a visible advisory, never a silent allow; append, truncation, rotation and corrupt/forged cache never create false authorization. Bounded-scan limits are unchanged.
- Continuation phrases ("tiếp tục", "continue", "go on", ...) inherit only the active task instance's contract; completed, blocked, read-only and cross-session tasks do not leak authority or evidence.
- Known limits: live OMP and Windows/Linux not exercised; verified on macOS/Node 22.

## 3.4.44 - 2026-10-14

**Completion Gate scope and permission-choice preservation.**
- Publish refusals in Vietnamese, including accented/uppercase `chưa`, `không` and `ĐỪNG`, no longer create publication obligations. Real publication requests still require registry evidence and release-tag consistency.
- Conditional cron cancellation verifies the requested absence using a fresh native observation without inventing successful deletion. Existing in-flight contracts reconcile only the same conditional absence goal; mixed code tasks retain write/verification requirements.
- Blockers are task-scoped in Stop and unfinished-work detection. Current blockers end explicitly BLOCKED, never COMPLETE; previous-task blockers cannot discharge new-task verification.
- Preserve the established bypass startup template and explicit user permission choices. Instructions distinguish UKit workflow PLAN from host permission mode; these are preventive boundaries, not a runtime mode lock.
- **The reported Claude Code extension spontaneous permission-mode switch remains OPEN and is not claimed fixed.** The two VS Code User startup settings configured on the owner's machine are local settings, not distributed by this npm package.
- Includes the previously unreleased manual-only `/ukit:ci-check` tooling above; this release does not dispatch GitHub Actions.

## 3.4.43 - 2026-10-13

**Completion Gate: an ordered `git tag` is discharged by the tag itself, so the live release Stop is accepted.**
- Live root cause (3.4.42 still blocked this session): the prompt ordered a tag, so the git-integrity goal required target `tag`. A real tag created inside a compound command (`... && git tag ...; echo $?`) is a masked mutation and records as failed, and the independent remote-parity recovery only accepted `commit`/`push` targets, so `operation-verification` stayed missing although the tag, remote and registry were all correct.
- Fix: the gate-time git authority also lists the tags that dereference to live HEAD (`git tag --points-at HEAD`, peels annotated tags). When `tag` is a required target, a tag at HEAD plus the existing remote-parity proof (remote sha == HEAD on the tracking remote, clean tree, observed after every mutation attempt) recovers it. No tag at HEAD, a diverged remote, a dirty tree or a later mutation still blocks.
- Regressions in `tests/hooks/stopHookRelease.test.js`: masked tag with an annotated tag at HEAD -> ACCEPT (fails without the fix); no tag at HEAD -> BLOCK.

## 3.4.42 - 2026-10-13

**Completion Gate: `cd <repo>; <command>` is a checked command, so a finished release is recognized by the live Stop hook.**
- Live root cause (3.4.40/3.4.41 still blocked): agents run every Bash call as `cd <repo>; <cmd>`. The receipt classifier treated that `;` as shell masking, so `npm view`, `git ls-remote` and `git status --porcelain` minted no release/remote/clean-tree proof and Stop kept reporting `operation-verification, release-publication`. The runtime mirrors were byte-identical to the template; the evaluator was correct, the receipts never existed.
- Fix (`cron-operation-adapter.mjs`): exactly one leading `cd <dir>` followed by `;`/`&&` is dropped before classification (it prints nothing; the exit status is the next command's). Any other `;`, `||`, pipe, `echo $?` or second `cd` still masks, mints no proof, and cannot produce a false ACCEPT. A masked `npm publish > log; echo $?` still mints no publish receipt; release completion never required one: registry view == package.json version plus a tag that dereferences to HEAD plus live remote parity is the proof, so an immutable version is never republished to manufacture a receipt.
- Regressions: `tests/hooks/stopHookRelease.test.js` drives the real router, record and Stop hooks (bare, `cd ;`, `cd &&`; BLOCK then ACCEPT; wrong version, remote divergence, wrong tag, dirty tree, masked compounds, other session, runtime/template parity) and the adapter command shapes. Against the 3.4.41 adapter five of them fail.

## 3.4.41 - 2026-10-13

**Completion Gate: a published release is recognized, and tests no longer depend on the developer's real `~/.ukit`.**
- Root cause (release false block): the git-state `status` observation overwrote the standalone `git ls-remote` remote-parity proof stored under the same operation-bank key, so a verified release (registry, tag, remote, clean tree) still reported `operation-verification, release-publication` missing.
- Fix (`operation-evidence.mjs`): a later successful, complete git-state observation carries forward a still-valid remote-sync proof only when it was observed after every mutation attempt; the proof is judged against live HEAD/branch/tracking remote, so a diverged remote, wrong branch, other repo, dirty tree or later failed push still blocks.
- Verification integrity: the hook-spawning completion tests inherited the real user playbook directory when run inside the full suite (a bug-fix playbook then demanded repro receipts) and failed only there. They now run the hooks with an empty HOME.
- `integrationP1`: the external Laya offline harness is stale against its own server (NameError). That is reported as a loud per-test SKIPPED naming the cause instead of failing; it is not a UKit Completion Gate criterion. No `UKIT_LAYA_ROOT` bypass is used.
- Regressions: `tests/hooks/releaseCompletionEvidence.test.js` (R01–R08, R11, R13), extended `completionGateRequestScope.test.js` (R09, R10).

## 3.4.40 - 2026-10-12

**Completion Gate: a read-only request no longer owes `impact-evidence` it can never produce.**
- Root cause: a `READ_ONLY` contract (analysis of Markdown/logs/prompt text, read-only production inspection) carried `impact-evidence`, satisfied only by a source-read receipt. Answers drawn from docs, logs or text already in the prompt yield none, so Stop demanded further tool activity and looped into the loop breaker.
- Fix: for `READ_ONLY` with no named target files and no attempted write, `impact-evidence` is not applicable. A named target still needs its read; any attempted write (unauthorized side effect) keeps the obligation; mutation orders keep write/verification/operation proof.
- Regressions: `tests/hooks/completionGateRequestScope.test.js` (cross-request scope after an edit request, read-only inspection, missing contract, unauthorized write). Test allowlist gains the runtime-only `docs/AI_HANDOFF/RUN.md` cursor reference.

## 3.4.39 - 2026-10-12

**Completion Gate: unrelated compound commands no longer erase authoritative git evidence; seals honour operation freshness.**
- Root cause: a compound command such as `git rev-parse HEAD && git status --porcelain && npm view …` was parsed as a whole-tree `git status`, its mixed stdout read as a dirty tree, and that failed state record replaced the earlier valid `git ls-remote` proof (`missing operation-verification`).
- Fix: a git state observation is only minted from ONE unmasked, transport-successful command; compound/masked/failed ones mint nothing and cannot overwrite proof. A standalone dirty status or a diverged remote still invalidates earlier success.
- Seals now record the operation sequence: a later git mutation, failed state observation, or remote sha != HEAD voids the seal (previously only content fingerprint did).
- Regressions: `completionClosure.test.js` (full 7-step sequence through the real hook chain), `gitSyncPostcondition.test.js`. No real Windows run.

## 3.4.38 - 2026-10-12

**Completion Gate safety closure: mutation orders always get a contract; git sync needs authoritative remote proof.**
- Issue 1 root cause: `isInformationalPrompt`'s consult-shape (a stray "Should I …?" / "…hay không" / "có phải") overrode a surviving imperative, so a real mutation order routed `informational` with no completion contract and Stop released with a non-blocking "nothing was verified" notice. Fix (router + `route-task.mjs` parity): a consult shape never demotes a prompt that still has a mutation order. Pure consults ("Should I fix X?") stay informational and never demand write evidence.
- Issue 2: the 3.4.37 `git status -sb` `synced-state` proof read a local tracking ref (stale-able) and is removed. A masked commit/push is now discharged only by a standalone, unmasked `git ls-remote <remote> refs/heads/<branch>` observed after every mutation attempt whose sha equals live HEAD, on the branch's own tracking remote, with a clean worktree (gate-time `gitAuthority`). Remote behind, stale tracking ref, uncommitted changes, wrong remote/branch, forged/piped/failed output, other task/session: BLOCK.
- Regressions through the real hook chain: `tests/hooks/completionClosure.test.js`; unit: `gitSyncPostcondition.test.js`. No real Windows run.

## 3.4.37 - 2026-10-12

**Completion Gate: a clean, in-sync branch observation discharges a masked commit+push.**
- Root cause: commit/push run inside a heredoc/`;`/pipe chain correctly mint an exit-unproven (failed) mutation receipt, and no later independent observation could ever discharge the `git-integrity` goal, so a finished, published release kept blocking Stop with `operation-verification`.
- Fix: a standalone whole-tree `git status -sb` that prints exactly one `## branch...upstream` line (clean, no ahead/behind/gone) after every recorded git mutation attempt is a trusted `synced-state` proof for commit/push goals. Piped/failed/dirty/ahead/behind/no-upstream/earlier/other-task observations never count.
- Regression: `tests/hooks/gitSyncPostcondition.test.js` (RED on 3.4.36). No real Windows run.

## 3.4.36 - 2026-10-12

**Completion Gate: a finished task (incl. a release) stays finished across wakeups, compaction and repeated Stops.**
- Harness-injected turns (`/loop` wakeup: transcript `isMeta` + `turnOrigin: scheduled`/`promptSource: system`; compaction "session is being continued") now resume the SAME task instance and keep its contract. Previously each minted a new task id, blanked the ledger and re-derived a MIXED git-integrity contract from the wakeup's wording, re-demanding write + verification + operation evidence from read-only post-release checks. A human prompt or an unmarked lookalike is still a fresh task.
- Sealed completion: a Stop that evaluates COMPLETE from trusted receipts seals the task with the verified content fingerprint; later Stops of the same task are accepted until the content really changes. Seals are task- and session-scoped (no leakage to new tasks/sessions).
- Verdict currency also compares a content fingerprint, so committing/pushing already-verified work no longer stales the test verdict (HEAD moved, content identical).
- Release postcondition: a prompt ordering `npm publish` is complete only with trusted receipts (real unmasked `npm publish`, `npm view <pkg> version` printing package.json's version) and, if a release tag exists, its dereferenced commit equal to HEAD (never the annotated tag-object SHA). Unpublished/failed/fake claims keep blocking.
- Wakeup ownership: repeated wakeups are issued by the Claude Code harness (`ScheduleWakeup`), not UKit (no scheduler in UKit). UKit neutralizes their effect and EXEC-04 now says never to schedule a wakeup after terminal completion. Real Windows runtime validation was not performed.

## 3.4.35 - 2026-10-12

**Windows: `ukit update` no longer fails preflight with `npm is not runnable (spawnSync npm ENOENT)`.**
- Root cause: `update.js` (`npm root -g`, `npm install -g`) and `updateSafety.js` (`npm --version` preflight) called `spawnSync('npm', …)`. On Windows npm is `npm.cmd`, so a bare name fails with ENOENT even though npm works in PowerShell (and spawning a `.cmd` directly fails with EINVAL on Node >= 18.20/20.12/22, including 24).
- Fix: new `src/core/npmCommand.js` — on win32 npm runs through `%ComSpec% /d /s /c` (PATH/PATHEXT resolution, custom locations, paths with spaces); POSIX behavior is unchanged (direct spawn, no shell). Arguments are allowlisted so nothing cmd.exe treats specially can reach the command line. The preflight message now includes npm's first stderr line.
- Validation limit: no real Windows host was available; the cmd.exe path is covered by exact-invocation tests plus a POSIX stand-in for cmd.exe, which proves the spawn/exit-code/timeout/PATH plumbing, not real Windows behavior.

## 3.4.34 - 2026-10-12

**Hook interference fixes (P1): task intent, operation evidence, heredoc data, containment reporting.**
- **Task intent.** Forensic, negated or deferred wording ("fix", "implement") is no longer read as a mutation order; `mutationOrder` is kept across tool events and "continue". Read-only and forensic tasks release at Stop without Edit/Write.
- **Operation evidence.** Git push/clean and service restart + probe complete on matching operation receipts (whole-tree git state after the mutation, matching target/probe path/status, session- and task-scoped); dry-run, stale, failed, masked-exit and cross-task receipts are ignored. Mixed implementation + deploy keeps write evidence.
- **Dangerous Command Guard.** A quoted heredoc fed to a plain text tool behind `cd x;` / `cd x &&` is data; interpreters, unquoted delimiters, substitution and pipe-to-shell stay blocked.
- **Safe Patch.** `post-edit-verify` reports an out-of-project target as a scope refusal (still non-zero, never read) instead of a hook crash.
- Project `.omp/config.yml` now carries the per-agent `task.agentCompactionThresholdOverrides` block that `ukit install` already generates, so a clean worktree install no longer modifies a tracked file.

## 3.4.33 - 2026-10-11

**OMP token optimization, adaptive task decomposition and Completion Gate reliability.** Verified with the full suite and `yarn release:verify`.
- **OMP project compaction.** Project `.omp/config.yml` defaults `compaction.thresholdTokens` to 90K; legacy 350K values migrate; install/update merge safely, preserve user overrides and per-agent compaction thresholds; uninstall is ownership-aware. Global OMP config is never touched (OMP 18.8.9 compatible).
- **Adaptive task decomposition.** Context budget policy, cost-aware decomposition, runtime plan dispatch enforcement for tagged subtasks, dependency handling, resume/progress preservation and parent acceptance criteria; no redundant replanning.
- **Completion Gate.** Status/result lookups are classified READ_ONLY (no fake write/verification evidence); coding tasks still require write and verification evidence. Contracts are bound to task, session and source snapshot; a read-only or answer-only reroute parks the running implementation contract and a continuation restores it; new task ids never inherit old evidence.

## 3.4.32 - 2026-10-11

**UNIC-Decision integration P1: safety floors, ordinal score contract, request caps.** Verified with the full suite (566 files) and `yarn release:verify`; no live inference was run (offline fixtures plus an offline run of the Laya server translator).
- **Sidecar is deterministic-only.** The six `workflow.*` sidecar decisions always return the deterministic answer at every stage; no adapter call is made. `modelAnswer`/`agreement` are no longer emitted; `--fixture`, `--list` and the result schema keys are unchanged.
- **Escalation floors.** Fix-loop escalation never lowers verification depth (depth = max(deterministic floor, model), order `none<runnable<review-round<escalate`), never swaps the lane, and never applies model output at `shadow`. Fixed in both the template and the live `src/index/fixLoopEscalation.js`.
- **Review safety floor.** The verdict floor always runs over all findings: critical → `CHANGES-REQUESTED`; important/unknown → at least `APPROVED-WITH-MINOR`; `Act on` buckets cannot be downgraded; `shadow` keeps the deterministic verdict.
- **Score contract.** Ordinal `score` questions are sent as a string enum of ordered labels (rubric in the function description) and decoded as `indexOf(label)+1`; numeric answers are rejected. Wire format of `route.rigor.v1`/`preflight.rigor.v1` is now labels (`r0`..`r4`); parsed values stay integer 1..N.
- **Request caps.** `decisionPlane.maxBatchQuestions` (default 8) and `maxEnumLabels` (default 11) are enforced before transport (`unsupported`, deterministic fallback); duplicate question keys are `invalid`. Route shadow and review use partial coverage in ONE batch: skipped decisions are reported (`coverage`, `skippedDecisions`, `outcomeClass: partial`) and keep deterministic results; no request splitting.
- Limits: oversize requests outside route shadow/review fall back deterministically; escalation lane model answers are never applied; the server-side `unic-decision` model alias is unchanged. Details: `docs/UNIC-DECISION-INTEGRATION-P1-FIX.md`.

## 3.4.31 - 2026-10-11

**Completion Gate: task-aware operational completion (fixes the CronDelete/CronList false positive).** Verified with the full suite (`yarn test`, 566 files) plus focused six-scenario routing → recorder → Stop regressions.
- **Task kinds.** CODE_IMPLEMENTATION / OPERATIONAL / READ_ONLY / CONFIGURATION / MIXED are classified independently of write activity. Implementation still requires a source write plus risk-based verification; mixed tasks keep both obligations.
- **Operational evidence.** New bounded, tool-agnostic proof bank (`operation-evidence.mjs`) and strict native-result normalization (`cron-operation-adapter.mjs`): completion needs an accepted execution, matching target/scope, a fresh verified postcondition and active-task evidence. Unsupported result shapes fail closed.
- **Task-instance isolation.** Each request gets its own task identity; identical repeated requests are distinct tasks, while continue/resume keeps identity. Evidence and journals from an earlier task cannot satisfy a new one.
- **Receipt retention / replay protection.** Failed operations survive receipt eviction; native tool-use IDs are tracked (bounded, fail-closed on saturation) so an overwritten observation cannot replay as fresh proof.
- **Claude Code / OMP.** The Claude recorder and settings matchers cover `CronDelete`/`CronList` success and failure events; the OMP bridge normalizes `cron_delete`/`cron_list` results. Codex uses the shared policy helper (no native Stop enforcement claimed).
- **Negation-aware classification.** "Xóa cron …, không thay đổi code, Git hoặc Docker" / "Delete cron …. Do not modify source code, Git or Docker." classify as OPERATIONAL; negated source instructions no longer become source requirements.
- **No-route mutation.** A prompt that ordered a change but matched no skill (no routed contract) now ends with an explicit "nothing was verified" notice instead of a silent stop. This is a notice, not a block — a known limitation.
- Loop-breaker release note no longer claims no verification ran; docs retry-guidance wording aligned in the template instructions.
- Limits: classifier is lexical; the Cron adapter does not support an "ensure presence" goal (fails closed); no live native end-to-end run was performed.

## 3.4.30 - 2026-10-10

**Orchestration: routing, goal/cycle continuation, task ownership, discovery, landing.** Verified with `yarn test:handoff` (184/184) and `yarn release:verify`; live Claude Code two-cycle run-all and the Claude create-only permission denial were exercised on disposable fixtures. Known limits: OMP permission denial is verified through the hook bridge only, and Codex has no pre-tool hook for ownership enforcement. No performance gain is claimed beyond removing the identified redundant Stop-denial / archive-repair round.
- **Stop-gate evidence capture (P0).** `isVerificationCommand`/`TEST_RUNNER_COMMAND` now accept subshell/group openers, so `(yarn test; echo "exit $?" >> log)` mints a receipt (it previously minted none → endless `missing verification-evidence`). `verdictHistory` retention never evicts the last satisfying PASS; a pipe-masked run is reported as "exit status unproven" instead of "fix the failure". Pipe-masked status is still rejected. Tests: `tests/hooks/stopGateReceiptCapture.test.js`.
- **F3 ↔ ExitPredicate.** `index:all-done` on a header-only INDEX now reads `archive/cycle-NN/TASK-*.md`; `run-all` additionally requires no pending queued blueprints. Finalizing a cycle never implies run-all completion. Test: `tests/handoff/f3FinalizationPredicate.test.mjs`.
- **Archive/Goal completion invariant.** F3 now runs `resumable-run.mjs archive-cycle <root> <NN>` before the INDEX reset: the verified INDEX rows are persisted to `archive/cycle-NN/INDEX.md` and terminal statuses stamped into archived task headers; `index:all-done` reads that snapshot (header only for legacy archives, missing row fails closed, rows immutable per cycle). Removes the stale-`ready` repair round. Receipt detection ignores quoted literals and sees `bash -c '<runner>'`. Tests: `archiveCompletionInvariant.test.mjs` (AR-01…15).
- **Main-agent task ownership.** During implement phases the main agent must hold a claim (`main:<session>` owner) via the existing registry; new CLI `resumable-run.mjs claim|release <root> <TASK-ID> --owner <owner>`.
- **Routing.** Deterministic greeting fast-path; Vietnamese edit verbs; REFERENCE / CLONE / SQL / REUSE / RUN-ALL signals stamped in the route summary; negated and plan-only prompts never imply implementation; "run all the tests" is a test run, "chạy hết pending tasks" is goal-level run-all; "use <symbol> from Core" stamps reuse-first. Explicit handoff commands keep authority over inferred intent.
- **Goal vs cycle.** `deriveGoalStatus`; default exit predicate `all(index:all-done)`; quota pause marks `Paused: yes` (structured error records only); a finalized cycle (done cursor + header-only INDEX) releases once.
- **Task ownership.** Per-task claims with task identity, lease renewal, owner fencing and takeover; wired through the Claude Code and OMP delegation hooks; per-session route-state sidecars fix a cross-session collision. The main agent takes part in the same registry (see above).
- **Discovery.** Index schema 9: fuzzy symbol candidates (never auto-substituted), global and SQL symbols, caller proof with `unverifiedImpact`, bounded fallback search that reports truncation instead of posing as exhaustive.
- **Reuse/reference/clone/SQL advisory.** `skill-router.sh` now emits one short source-resolution line for reuse-first, reference/clone and SQL prompts (including the previously silent no-route exit): resolve the named symbol with `query-index.mjs --symbol`, never invent a module, leave the reference untouched, alias vs real column. Found by a live OMP run that invented `import … from 'Core'`. `REFERENCE_TARGET_RE` also accepts "like the reviewed Customer dropdown".
- **`handoff-fullstack` F3.** Archive step now snapshots verified INDEX rows (`archive-cycle`) so a finished cycle never needs a post-`done` repair round; the final verification for `verify:pass` runs in-session (the receipt is per-session).
- **Playbook observability.** `ledger.playbookTrace`, `--playbook-status`.
- **Fixes.** `land-worktree` / `cleanup-task-worktree` accepted only `TASK-C97-NNN`, so every ordinary handoff task (`TASK-001`) was blocked at landing; they now accept `TASK-NNN` and `TASK-<cycle>-NNN` (still no separators or whitespace). `block-dangerous` no longer blocks a quoted-delimiter heredoc whose body merely documents a dangerous command; real commands, unquoted heredocs and heredocs piped to a shell stay denied. `handoff-fullstack` P3 no longer blocks the run when the lite commit agent has no shell. `handoff-create` headless rule.

## 3.4.29 - 2026-10-09

**Fixes (no new features).**
- `ukit install` inside the UKit source repo no longer overwrites the hand-curated root `CLAUDE.md` / `AGENTS.md` (repo-only Release Policy was lost). Self-install now seeds but never overwrites them, like `docs/`; downstream projects still get them refreshed. Regression: `tests/core/buildPlan.test.js`.
- `ukit status` no longer reads the ambient project's `context-capacity.json` (CLAUDE_PROJECT_DIR/cwd); the capacity record is scoped to the reported project root, so `statusCommand.test.js` passes with or without a live runtime cache.
- Completion gate: `yarn release:verify; echo "exit=$?"` (and `&&`/`|` variants without a space) is now recognised as a verification command, so the green run records `verification-evidence`. Failed runs still record as failed. Regression: `tests/hooks/executionLedgerReleaseVerify.test.js`.

## 3.4.28 - 2026-10-09

**Release-safety close-out: config preservation, safe `ukit update`, OMP eval/Bash hardening (local RC; not yet published).**
- **U1 `.claude/settings.json` ownership merge.** User `model`, `permissions.allow|deny|ask`, `permissions.defaultMode`, user environment entries, `statusLine`, plugins and unknown keys survive install/update. UKit-owned: `hooks` (safety wiring) and the template's own environment keys. Permission lists are a union (template entries always present). Behaviour change: user-added top-level keys no longer count as drift.
- **U2 `.ukit/storage/config.json` ownership merge** (`src/core/runtimeConfigMerge.js`). User values (model routing, `autonomy`, `orchestration.permissionMode`, thresholds, unknown keys) win; new template keys are filled; `version`/`agent`/`_help` follow the release. The opt-in `orchestration.allowUnsafeEval` is reset to `false` on every upgrade and reported. A merge that would produce an invalid config leaves the file untouched; a corrupt file is replaced (timestamped backup first).
- **F5 safe `ukit update`.** Preflight (npm runnable, install metadata readable, project writable), project snapshot with sha256 manifest before `npm install -g`, automatic restore + hash verification when the project refresh fails. The global package is **never** rolled back automatically: the output says so and prints `npm install -g @ngockhoale/ukit@<previous>`. Last 3 snapshots kept under `.claude/ukit/.ukit/update-snapshots/`.
- **F1 OMP `eval` payload** (`{language, code}`) is now seen by the Bash guard chain (was an empty command).
- **F2 OMP `eval` default-deny** in the bridge itself (independent of `.omp/config.yml`): allowed only with `orchestration.allowUnsafeEval=true`. The guard is best-effort for eval; threat model in `docs/release/MULTI-ENGINE-RELEASE-GATE.md`.
- **F4 OMP Bash/eval fail closed** on hook-runner transport failure (no verdict = no execution). Read/Grep/Glob stay fail-open. User escape hatch: `UKIT_OMP_BASH_FAIL_OPEN=1`. The Stop lane is unaffected (no Stop loop).
- Known limits: OMP tools `task`, MCP, `browser`, `user_bash`, `user_python` have no UKit guard chain; the Read/Grep secret guard is advisory on a runner outage.

## 3.4.27 - 2026-10-09

**Stop-gate evidence loop hardening and linked-worktree isolation (follow-up to 3.4.26).**
- `execution-ledger`: `yarn`/`npm`/`pnpm release:verify` is recorded as a verification receipt. A verification command piped through `| tail`/`| grep` no longer journals as a pass unless `pipefail`/`PIPESTATUS` proves the real exit status. Verification verdicts are scoped to the checkout they ran in, and path-qualified runners are recognised; Bash work in sibling worktrees is attributed to the right checkout.
- `stop-coordinator` / `handoff-resume`: the Stop/SessionStart handoff cursor is scoped to the git-verified linked worktree, so a run in one worktree no longer blocks or resumes another.
- `safe-patch` / `pre-edit-backup`: Edit/Write targets inside git-listed linked worktrees of the same repo are accepted; backups are isolated per worktree even when two worktrees share one relative path.
- `hook-chain-runner --emit-verdict`: multi-document JSON on stdout from chained hooks is coalesced into one valid document.
- `auto-allow-bash`: a burst of concurrent hooks no longer silently loses allow rules. Dropped rules are journaled and the bounded lock slice is widened. Trade-off: worst-case lock wait under contention rises from ~1.2 s to ~3 s.
- Dev tooling: `scripts/dev/worktree-preflight.mjs` bootstraps the gitignored runtime in a fresh worktree via `ukit install`, re-renders drifted gitignored `CLAUDE.md`/`AGENTS.md`, warns on a symlinked `node_modules`, and bounds its git/render children with explicit timeouts. `manifests/documentation.yaml` declares `WORKLOG_ARCHIVE.md` as `local_only`.
- Test-only: route-audit `tmpDir` cleanup retries so a detached decision-shadow child cannot fail `afterEach` with `ENOTEMPTY`.
- Known limits: 1 of 165 stress iterations of the concurrent auto-allow burst still lost a rule (cause not yet identified). Existing checkouts must re-run `ukit install` to pick up the new runtime.

## 3.4.26 - 2026-10-08

**P1 fix: completion gate no longer reports `missing write-evidence` for tracked-file changes made through Bash.**
- `execution-ledger`: a Bash receipt records a git workspace fingerprint (HEAD + hash of `git diff HEAD`, tracked files only). When it differs from the previous receipt, a synthetic write is applied. First observation, git failure/timeout, non-git directories and untracked files record nothing (fail-closed).
- Strictly read-only Bash (`ls`, `cat`, `git status`, ...) and verification commands absorb the delta into the baseline instead of earning a write, so a background process or subagent edit is not credited to the main agent.
- Evidence tier: a Bash-derived write is `inferred` (`evidenceTier: 'inferred'`, supporting evidence); only Edit/Write is direct. Inferred writes never satisfy `verification-evidence`.
- Known limits: the first Bash of a session only seeds the baseline, so a mutation made by that very command is not credited; a delta that coincides with a non-read-only Bash is still attributed to it (inferred, not proof).
- Regression tests: `tests/hooks/bashMutationEvidence.test.js` (12 cases).
- Not included: AWAITING_USER stop handling (separate bug); `isVerificationCommand` coverage for commands such as `yarn release:verify`.

## 3.4.25 - 2026-10-08

**P0 hotfix: Stop hook no longer force-continues a run the user paused or cancelled.**
- `stop-coordinator`: a genuine user pause/cancel turn ("pause", "cancel", "tạm dừng", "dừng lại", ...) now outranks every Stop lane (completion gate, task watchdog, handoff cursor). The stop is released with a visible note and run state (RUN.md, tasks, branches, worktrees) is left untouched. The signal is read only from real user turns in the host transcript, never from agent text, tool output, sub-agent reports or hook feedback; a later resume turn wins; an unreadable or over-budget scan means "no interruption", so enforcement is never relaxed by a lost read.
- Handoff cursor reentrancy valve: when `stop_hook_active` is set and the same cursor signature repeats, the stop is released once with an advisory instead of waiting for the stalled-block cap. A cursor that moved keeps blocking.
- Regression tests: `tests/hooks/stopHookInterruption.test.js` (15 cases).
- Documentation registry: `docs/analysis/SUBAGENT-COST-AUDIT.md` (C99) is now classified in `manifests/documentation.yaml`; 3.4.24's consistency suite flagged it as an unregistered/orphan doc.
- Not included: no change to evidence/ledger accounting or model routing.

## 3.4.24 - 2026-10-08

**Honest per-category token usage record + report** (C98; capability only — no producer exists yet, so real stores report `no_data`).
- Schema v1.3 (additive): `model.completed`/`model.failed` payloads may now carry `usage_categories` — the five typed `{value, source}` resources `fresh_input_tokens`, `cache_read_tokens`, `cache_write_tokens`, `output_tokens`, `reasoning_tokens`. Absent categories stay `UNKNOWN`/null — never 0, never estimated. The registry stays append-only; old records remain valid.
- `routeAdapter` maps provider-reported categories when a producer supplies `usage.categories`; numeric values are accepted only from `PROVIDER` sources, and the legacy aggregate-token mapping is byte-unchanged.
- New read-only `ukit telemetry usage [--json]`: scans the segment store non-destructively (corrupt segments are skipped and reported, never quarantined by a read), prints a readiness verdict `no_data | aggregate_only | categorized`, per-source totals only (never combined), record counts (not unique runs), and labels `cache.hit/miss` as UKit-internal lookups, not a provider prompt cache. Exit codes: 0 normal, 1 usage error, 2 typed store failure. Creates no files.
- `readSegments(..., {readOnly: true})` new option: default quarantine behavior is byte-for-byte unchanged.
- Privacy: the five category keys + `usage_categories` joined the support-projection allowlist and `REDACTION_VERSION` bumped to `df-redact-7` (existing support bundles invalidate once). Counts and source tags only — never content.
- Not included: a producer that actually records provider token categories (queued Q-C98-1/Q-C98-2 — needs evidence the host exposes usage), any cost/price model or provider identity fields (Q-C98-3). No token-savings or cost claims are made or implied.

## 3.4.23 - 2026-10-08

**Core hook/gate reliability repairs** (C97; each backed by baseline RED, GREEN and independent different-model review).
- `stale-spec-check`: containment errors for external/traversal targets are caught at the checker boundary instead of crashing the hook chain.
- `hook-chain-runner`: bounded failure provenance and diagnostics while staying fail-closed.
- `docContracts`: `checkRenderVars` and `collectScannableDocs` prune isolated worktree checkouts; the walk skips `node_modules` and breaks symlink cycles by realpath (live-repo contract check 12.4s -> 0.3s).
- Handoff intent: exact command-suffix boundary, `handoff-implement` recognized, torn newest JSONL entry yields unknown instead of an older opposite intent; `handoff-create`-owned runs stay planning-only through Stop/resume.
- `protect-files`: backslash path spellings get the same protection as slash paths.
- `land-worktree`: complete base-relative copy-back (committed, staged, deleted, renamed, newline paths).
- `cleanup-task-worktree`: receipt-gated, recoverable cleanup with source/destination authority containment; no forced removal.
- Vision: already-pending unread image is idempotent; a corrupt pending marker is retained with a diagnostic.
- `output-compression`: a subagent's raw tool output no longer charges the parent's compact-pressure session (hard-cap gates unchanged).
- Not included: shell create-scope detection (TASK-C97-007) and decision-log lock reclaim (TASK-C97-013) failed final review and were reverted to the 3.4.22 behavior.
- Packed-artifact size cap raised 3.16 MB -> 3.17 MB.

## 3.4.22 - 2026-10-07

**Windows: `.sh` hooks no longer deny every Edit/Write/Bash.**
- `.sh` hooks are now launched through Git for Windows bash: `UKIT_BASH_BIN` → `CLAUDE_CODE_GIT_BASH_PATH` →
  default Git install paths → absolute `PATH` entries. WSL's `bash.exe` and a cwd `bash.exe` are never used.
- On Windows a `.sh` hook whose bash cannot be found or started is reported as `spawn-unavailable` and warned
  instead of denying every Edit/Write/Bash. POSIX behaviour is unchanged; timeouts, real blocks, missing gate
  files and `block-dangerous.sh` stay fail-closed.
- `ukit doctor` flags Windows hook launch failures.
- `*.sh` is pinned to LF (repo `.gitattributes` and a shipped `.claude/.gitattributes`) so a CRLF checkout cannot
  break hook scripts. Troubleshooting added to `docs/INSTALL.md`.

## 3.4.21 - 2026-10-07

**Hook runtime no longer burns CPU/disk on every tool call** (five measured bugs, C95).
- Retention sweeps (tee cache, hook-latency telemetry, execution ledger, hook payloads, omp hook errors) only
  looked at the first 128 directory entries, so old files past that window were never pruned and the
  over-cap rule deleted newer files instead. The scan window now rotates.
- Chained `.sh` hooks no longer each spawn their own `node hook-telemetry.mjs --finish`; `hook-chain-runner.mjs`
  writes the per-step rows (an Edit chain went from 11 node spawns to 5, same telemetry rows).
- `unic-decision` now honours its persisted circuit breaker (closed/open/half-open, fail-open): a rejected key
  or dead endpoint no longer costs a failed call on every prompt.
- The context hard-cap gate probes the transcript incrementally instead of re-reading the last 4 MB and
  rewriting `compact-pressure.json` on ~95% of calls; invalid persisted probe state falls back to a full scan.

## 3.4.20 - 2026-10-06

**`ukit update` now displays the NEW version.** The running process is the old code, so the
banner used to print only the stale "Current version" and read like the update had not
worked. It now prints `Updated: <old> -> <new>` (version read from the freshly installed global
package.json) right after `npm install -g`, repeats the new version in the final line, and says
"already the latest" when nothing changed.

**Release/verify tooling no longer wastes minutes on trivial work.**
- `release:verify` now runs the cheap deterministic gates first (`docs:render:check`, `tests/consistency`) and
  stops the ~4 min core suite after 5 failures (`--bail 5`); a stale instruction render or template/active
  drift is reported in seconds, not after the full suite.
- Single-instance lock: a second concurrent `release:verify` for the same repo exits 3 naming the live pid
  instead of racing the first (two concurrent suites made both slow and flaky).
- `rollout.test.js` no longer re-runs the entire `release:verify` from inside `release:verify` (that one test
  took ~307 s, doubling the release gate).
- Instruction core: "Long commands run once" rule (never duplicate a backgrounded/timed-out long run).
- Fixed a comment in `handoff-model-guard.sh` that the watchdog-coverage scan mistook for an unarmed inline
  `node -e` block (shipped red in 3.4.18/3.4.19 because only the hooks suite was run before release).

## 3.4.19 - 2026-10-06

**Create-scope guard: more read-only shell false positives removed (found by replaying 4vn's real blocked commands).**
`2>/dev/null;` / `2>/dev/null|` (operator glued to the redirect target) was read as a write to a file
named `/dev/null;`; commands after shell keywords (`for ...; do jq ...`, `then`, `else`, `while`) skipped the
read-only interpreter mask. Real writes (`>src/a.js;`, write APIs) still block. Test 14 in createScopeGuard.

## 3.4.18 - 2026-10-06

**Stops the token-burning respawn loop at its source.**
- New `block-breaker.mjs`: the hook chain counts identical PreToolUse refusals per session
  (paths/ids normalized); from the 3rd, the refusal text gains a "STOP — report verbatim, do not
  retry or respawn" directive. Advisory + fail-open; off via `blockBreaker.enabled=false` or
  `UKIT_BLOCK_BREAKER=0`. Loaded dynamically so a partially-updated runtime cannot crash the chain.
- Create-scope guard: read-only inline `node -e` / `python3 -c` / `jq` / heredoc analysis is no
  longer misread as a shell write (arrow functions, `n>1750`, identifiers like `ln`/`cp`);
  scripts that use write APIs (`writeFile`, `os.system`, `open(..,'w')`, ...) still block.
- `handoff-planner` / `handoff-create`: write PLAN.md (with `PLANNER_MODEL` footer) first, report a
  refused write verbatim instead of retrying, never run in `isolation: "worktree"`.

## 3.4.17 - 2026-10-06

**Planners can revise an unimplemented task that still carries the skeleton Executor Report.**
`handoff-model-guard.sh` blocked every Edit/Write to an existing `TASK-xxx.md` whose
`## Executor Report` (or `## Reviewer Verdict`) was still the Phase-2 skeleton, demanding
`EXECUTOR_MODEL` — so `/ukit:handoff-create` could create a task but never amend it after
plan review. The model gate now fires only when the phase section itself changes to real
content; edits elsewhere, unchanged skeletons and inert placeholders (`Not started.`,
`KEY: -`) pass. Real executor/reviewer reports without a valid model, lite-tier models and
real-model demotion stay blocked. Regression: `tests/hooks/taskSkeletonAmendment.test.js`.

## 3.4.16 - 2026-10-05

**Create-scope guard no longer blocks planner subagents running in a git worktree.**
`handoff-model-guard.sh` classified write targets against the main project root, so a
`handoff-planner` isolated in a worktree (`.claude/worktrees/<n>/`, `.worktrees/<n>/`, or a
sibling checkout of the same repo) writing `docs/AI_HANDOFF/*` read as `deny-.claude` /
`outside-root` — an unfixable block the agent retried blind. Targets are now scoped against
that worktree's own root (same-repo verified via git common dir); source/config stay denied
inside the worktree and unrelated outside paths stay denied. Test: `tests/hooks/createScopeGuard.test.js` #13.

## 3.4.15 - 2026-10-05

**Hook chain no longer masks a real gate block (stops blind-retry token burn).**
When a mid-chain gate exited 2 with its own reason (e.g. `handoff-model-guard.sh`:
`PLAN.md has no valid PLANNER_MODEL`), `hook-chain-runner.mjs` treated the unrun later gate
as "chain broke before fail-closed gate(s) ran: context-hardcap-gate.sh" and discarded the
real reason. Agents (notably `handoff-planner`) could not tell what to fix and were respawned
repeatedly. A completed exit-2 gate is now the verdict: its stderr/systemMessage is surfaced
and later gates stay unrun. Infra failures (timeout/signal/budget) still fail closed with the
"chain broke" message. Regression test in `tests/hooks/hookChainFailureSurface.test.js`.

## 3.4.14 - 2026-10-04

**New `advisor-plan` skill, a create-session write-scope guard, and a deliberate-future queue contract.**
`advisor-plan` turns an advisor opinion, reference document, roadmap or replan request
into a plan and nothing else (planning-only; it never implements). It builds a requirement
LEDGER where every row is dispositioned (`feasible`/`adapted`/`deferred`/`blocker`),
backed by feasibility evidence read from the current source and `git log`/`diff`/`status`;
drafts 2-3 candidate plans and scores them before picking one; gives every task detailed
TDD test cases (happy, edge, error) instead of "tests pass"; and applies a queue
threshold — at most 10 active tasks, the rest become queued blueprints. Ledger coverage
means rows dispositioned, not implemented.

- **Create write-scope guard.** While a session's latest handoff intent is `create`
  (`/ukit:handoff-create`), `handoff-model-guard.sh` (`createScopeVerdict`) allows docs
  and test files only and blocks source/config/hook/agent/skill/command/`AGENTS.md`
  writes. Claude Code is enforced through the PreToolUse `Edit|Write` and `Bash` chains;
  omp is enforced for the tools its bridge maps (`apply_patch`/`ast_edit` → `Edit`);
  Codex has no pre-tool hooks, so the scope is advisory only (instruction-mediated) and
  is not enforced. Patch-body edits (`*** Update File:`, unified-diff headers) are parsed
  for their targets. Known gaps: the shell check is a regex, not a parser, so writes via
  `node -e`, `python -c`, `ruby -e`, `wget -O`, `tar -x`, `unzip`, `git pull|switch|worktree add`, git aliases, `eval`/`bash -c` indirection and similar slip through, and a `>` or
  the word `install` in an argument can block a harmless command; a missing transcript
  fails open silently and an inconclusive intent scan fails open with a systemMessage.
  Kill switch: `handoff.createScopeGuard`.
- **Automatic routing.** A deterministic EN/VN classifier (`classifyAdvisorRequest`, three
  identical copies) force-loads `advisor-plan` into the first active-skill slot for advisor /
  reference / replan hand-offs and explicit "plan this task" requests; implementation orders
  that merely mention a plan or advisor do not load it. Known gap: `unic-decision` is not
  consulted for this recognition (its `route.intent-kind.v1` has no advisor value); wiring it
  in is queued follow-up work.
- **Deliberate-future queue.** Queued blueprints under `docs/AI_HANDOFF/queued/<slug>/`
  may carry `QueueIntent: deliberate-future`, `QueueOrder`, `QueueDrain` and
  `QueueSource` in their `HANDOFF.md` header. `/ukit:handoff-fullstack` reports them as
  `Backlog: <slug>` instead of folding them into the current cycle (an explicit slug
  drains one); blueprints without the header keep the legacy fold-in behaviour. No new
  INDEX status was added.
- **Route catalog.** `advisor-plan` (order 12.15) with a matching `advisor-plan-skill`
  manifest item. `classifyAdvisorRequest` stamps `advisorIntent` (`advisor` | `reference` |
  `replan`) on the route summary in English and Vietnamese (diacritics folded; "advisory
  lock", "legal advisor" and bug-fix-verb prompts stay null); mirrored in `taskRouting.js`,
  `route-task.mjs` and `skill-router.sh`.
- Docs: `docs/HOST_CAPABILITY_MATRIX.md` gains a per-host "Create write-scope guard
  (C94)" note; `STATUS.md`, `CODE_MAP.md` and `skill-audits/advisor-plan/` updated.
  Tests: `advisorPlanSkill`, `createScopeGuard`, `advisorReleaseDocs`, `advisorIntentRouting`,
  `advisorStatusDocs`, `routeCatalog`.

## 3.4.13 - 2026-10-04

**`/ukit:handoff-create` is strictly planning-only; the Stop gate follows the session's CURRENT handoff intent.**
`handoff-create` writes SPEC/PLAN/task files under `docs/AI_HANDOFF/` and stops with tasks
`ready` (queued) — it never edits product code, launches executors, or escalates itself
into implementation, even when an unfinished `RUN.md` exists or after compact/resume.
New shared `handoff-intent.mjs` classifies a transcript by its MOST RECENT structured
intent (`/ukit:handoff-create` vs `/ukit:handoff-fullstack` command tag, `Skill` call,
SessionStart resume banner). The Stop gate and `handoff-resume.sh` both use it: a session
that planned after an earlier fullstack run is no longer bounced into the stale run,
while a session actually driving `handoff-fullstack` (including create → fullstack
re-acquire) is still held to completion — the completion gate and ExitPredicate are
unchanged. Unknown/unreadable/windowed-out transcripts stay fail-closed. Claude Code,
Codex and omp share the same runtime, with native transcript envelopes normalized.
Planning alongside a live run preserves its cursor, index and tasks and writes a
separate queued plan instead. Tests: `handoffIntentSeparation`,
`handoffResumeIntent`, `handoffCreateQueueing`.

## 3.4.12 - 2026-10-02

**Handoff Stop gate is session-scoped — a stale `RUN.md` no longer hijacks unrelated sessions.**
Before, any session in a repo was bounced with "CONTINUE IMMEDIATELY" whenever
`docs/AI_HANDOFF/RUN.md` carried a live `Phase:` (or a `done` whose ExitPredicate
failed, e.g. `git:clean` on a dirty tree) — even a fresh session opened only to plan.
`evaluateHandoffCursor` now takes the session `transcriptPath` and enforces the
gate only when that session itself drives the run, proven by STRUCTURED transcript
evidence (a real user turn with the `/ukit:handoff-fullstack` tag, a `Skill` call for
it, or a SessionStart attachment carrying the resume banner). Marker strings in tool
output, bash commands or source files do not count. An unreadable/oversized
transcript keeps the legacy block (a real run is never released by a lost read).
The omp bridge passes the transcript path too.

- `handoff-resume.sh`: `startup`/`clear` sessions get an informational note (ignore
  unless asked; `/ukit:handoff-fullstack` to continue, `/ukit:handoff-clear` to
  discard) instead of a resume order; `compact`/`resume` still resume automatically.
- New config `handoff.fullstack.stopGateScope`: `"session"` (default) | `"project"`
  (legacy repo-wide gate).
- `reset-compact-pressure.sh`: staged-payload read is async (was a sync
  `readFileSync` inside the hook deadline window; fixes BUG-C22-03 test).
- `async-lock.mjs`: an `EEXIST` from the lock's PARENT-directory mkdir (a regular file
  squatting on the store path) is a hard error, not lock contention — it used to spin
  out the whole acquisition budget and hang crash-path hooks (`reinject-context`,
  `output-compression`) for ~15 s instead of failing fast with a systemMessage.
- `skill-router.sh`: restored a missing `};` (v3.4.11 syntax error that silently
  disabled the whole router).
- Hook-deadline conventions: no sync-fs mention in `verification-guard.sh`/
  `observability-emit.mjs`, explicit timeout on the codex probe's `spawnSync`.
- Test/doc hygiene: tests follow the cycle-91 inventory archive move; baseline
  reconciliation pins the major.minor line instead of exact patch; decision-coverage
  allowlist covers `deriveTypedDelegationAdvice`.

## 3.4.11 - 2026-10-01

**Gate posture is answer-first; only explicit change orders mint work debt.**
The router now stamps `routingContext.planOnly` (new `isPlanOnlyRequest` —
"chỉ lên plan", "plan thôi", "just plan it", "plan … không implement") next to
`mutationOrder`. The completion gate's `no-mutation-order` valve covers both:
when a prompt ordered no mutation or asked only for a plan/answer, missing
`write-evidence` AND `verification-evidence` release loud instead of forcing
an Edit loop. A prompt that does order a change — or a turn that already
attempted an edit — keeps the normal gate. To implement a reviewed plan:
"implement", "sửa", "làm luôn", or `execute this plan`.

## 3.4.10 - 2026-10-01

**sensitive-data-guard reads .env placeholders.** `classifySecretFile` now
exempts every dotenv name carrying a distributable marker
(`example|examples|sample|template|dist`) — `.env.example.local`,
`.env.production.example`, `.env.sample`, `.env.dist`, `.env.template`
alongside the old `.env.example` — for Read/Grep and Bash lanes alike.
Real env files (`.env`, `.env.local`, `.env.production`) stay blocked.

## 3.4.8 - 2026-10-01

(3.4.7 and 3.4.9 were lost to npm staged-version E409 limbo; 3.4.8 landed and its `latest` tag was assigned via `npm dist-tag`.)


**Completion gate no longer demands an edit for read-only questions.** The
skill router now stamps `routingContext.mutationOrder` (was the prompt a real
mutation order?) and the Stop gate releases with a loud reason when a
no-mutation prompt was misrouted into a write-debt mode — ending the
Stop → "make an Edit" → AskUserQuestion → Stop loop on questions like
"nút Excel gọi hàm nào?". A real edit attempt keeps the normal gate.

## 3.4.6 - 2026-09-30

Republish of 3.4.4 — npm staged-version E409 limbo (same content, version bump only; 3.4.5 hit the same wall).

## 3.4.4 - 2026-09-30

**Stop-hook blocks are now user-visible.** When the Stop gate refuses a
premature stop (missing completion evidence, mid-flight handoff run, watchdog
budget), Claude Code previously received only the model-facing `reason` — the
turn looked like a silent stall and users had to type "continue" blindly.
Every blocked stop now also emits a `systemMessage` shown in the transcript:
`[UKit] Stop blocked — <policyOwner>: <reason first line>`.

## 3.4.3 - 2026-09-29

Republish of 3.4.2 — npm staged-version E409 limbo (same content, version bump only).

## 3.4.2 - 2026-09-29

**Bug-sweep cycles C91–C93 — 42 fixes.** Handoff cycles C91 (26), C92 (13) and
C93 (3) closed the confirmed-bug backlog across deny-gates, install/uninstall
data-loss paths, agent-runtime supervision, index integrity, codeintel
freshness, telemetry durability, routing floors, and runtime CLI locking.

- Deny gates: quote/splice/IFS bypasses and compact `-c`/`eval` operand
  recursion in the PreToolUse guards (templateHooks + audit tests).
- Install/uninstall: typed `InstallMetadataError` on corrupt `install.json`
  (doctor), uninstall refuses corrupt/unreadable ledger instead of silently
  proceeding, plus other destructive-path hardening.
- agentRuntime: supervisor pgid kill-target fix, `cancel_pending` edge,
  dead `recovery.js` cancelled-branch removal.
- Index/codeintel: integrity checks, freshness/retrieval guards.
- Handoff machinery: model-tier guard override anchor (task-file declaration +
  `.ukit/storage/tier-override` marker), Release Policy mirror restored into
  root `CLAUDE.md`/`AGENTS.md`.

## 3.4.1 - 2026-09-28

Republish of 3.4.0 — npm staged-version E409 limbo (same content, version bump only).

## 3.4.0 - 2026-09-28

**Playbook system + subagent orchestrator.** Handoff cycles C84–C89 shipped the
full playbook backlog and the queued orchestrator blueprint:

- **24 playbooks shipped to `template_user/playbooks/`** — bug-fix, investigation,
  small-feature, feature-implementation (renamed from issue-implementation),
  refactor, performance, runtime-forensics, session-pickup, verification,
  skill-evaluation, autonomous-run, architecture-decision, migration, release,
  prototype + sub-playbooks (hillclimb, babysit, shipping, orchestrate,
  autopilot-full, autopilot-stack, worktree-cleanup, open-pr) mapped onto
  existing work-groups via `SUB_PLAYBOOK_WORKGROUP`. `ukit playbook show|list`
  and `ukit playbook doctor` report all of them; manifest seeds keep installs
  current.
- **Routing + measurement**: shared `routeResolver`/`playbookRegistry` twins
  (byte-parity enforced), session-history extractor, verification-map table +
  consumers, review-policy decision plane, cross-check depth, fix-loop
  escalation (`debugLoopThreshold`), measured-reliability tier selection,
  advisory-turn stop escape (waiting/no-change turns never mint write debt).
- **`ukit vm run`**: evidence-gated live lane for the Agent VM — real
  VmEngine+supervisor execution gated behind `decisionRuntime.vm` stages
  (off→shadow refuse; canary/default required), `lane:'live'` evidence records.
- **Subagent orchestrator (SO-001..007)**: frozen baseline corpus, `subagent.usage`
  provenance telemetry (off-default, typed resource provenance, never invented
  usage), TaskContract/ResultEnvelope validators + bounded artifact refs with
  claim-level resolution, `probeSubagentCapabilities` host matrix (enforced /
  advisory / unsupported), typed delegation advice in shadow, context manifest
  builders (isolated/curated, `fork_unavailable` honest label), golden eval +
  rollout verdict harness (INCOMPARABLE when evidence < 9-run floor).
- **Release-cluster contract (RCC-01)**: `docs/pstack/c82/RELEASE_CLUSTER_CONTRACT.md`
  — `gh`/git-over-Bash fallbacks for every release step + the land-authorization
  boundary (irreversible writes always ask; Codex gate is advisory).
- **`worktree-sweep.mjs`**: safety-gated stale-worktree reclamation
  (enumerate → classify → no-uncommitted/no-active-run gates → remove safe only).

Note: `npm pack` budgets raised once for the wave (packed 3.03MB, unpacked
9.88MB — attributed in `tests/integration/packageArtifact.test.js`).

## 3.3.3 - 2026-09-27

Republish of 3.3.2 — npm staged-version E409 limbo (same content, version bump only).

## 3.3.2 - 2026-09-27

**Agent VM driver + self-improve code lane.**  CLI (list/show/status/shadow-run/evidence),  driver producing promotion evidence into , self-improve  step (one shadow run per reference plan per pass), and  step (AUTO-<id>.md handoff task files mined from recurring failure patterns — whitelist fix classes, denylist protected lanes, ≤3/pass, never commits code). See docs/plans/AGENT_VM_DRIVER_PLAN.md + SELF_IMPROVE_CODE_LANE.md.


## Unreleased
- **Self-improve `codeProposals` step — the code lane (SELF_IMPROVE_CODE_LANE plan).** After telemetry, each rate-limited pass turns mined, recurring failure patterns into **AUTO handoff task files** (`docs/AI_HANDOFF/tasks/AUTO-<seq>.md`) on the standard `_TEMPLATE.md` skeleton — frozen pattern evidence, `ready`/`S`, executor + reviewer + tests stay the quality gate. Whitelist fix classes only (timeout/hang, missing-fallback, empty-output, stale-doc); denylist targets (`src/decision/`, `src/core/agentRuntime/`, runtimeConfig, auth/security code) are skipped, never proposed; ≤3 AUTO tasks per pass; signatures already carried by `tasks/` or `archive/` files dedupe to `duplicate`. `learning.selfImprove.codeProposals` (default `true`) gates the step; `learning.selfImprove.codeProposalsCommit` is hard-false — writing a task file is the ceiling, self-improve never writes code or commits. `ukit self-improve --proposals` prints the proposal list; `--dry-run` lists would-be AUTO tasks without writing.
- **`ukit vm` driver surface + shadow-run + evidence (agent-VM driver D-01..D-03).** New `src/cli/commands/vm.js` exposes `list`/`show <planId>`/`status`/`shadow-run <planId>`/`evidence <key>` over the plan library; all subcommands refuse `stage_off` (exit 2, zero writes) when `decisionRuntime.vm` is `'off'`. New `src/core/agentRuntime/shadowRun.js` `runShadowPlan(planId, {projectRoot, config, plansDir?, engineDir?, evidence?})` replays a pinned plan through a real `createVmEngine` rooted at `.ukit/storage/agent-runtime/shadow/<planId>/` with a stub `startFn` — deterministic synthetic events (RUN/WAIT_EVENT → `operation.completed`, BRANCH → first declared choice) until terminal, never throws, returns `{transitions, nodeStates, wallMs, irHash, planVersion}`. Each run appends one record to `evidence/vm.jsonl` (256 KiB rotation; `qualityDelta`/`wallP95Ratio`/`costRatio` stay `null` so shadow evidence can never self-promote); `ukit vm evidence vm` prints the `promote()` verdict verbatim without writing config.

- **Self-improve `vmShadow` step (agent-VM driver D-04).** After diagnostics, each rate-limited `runSelfImprove` pass now runs one shadow-run per `planLibrary` reference plan via `agentRuntime/shadowRun.js` when `decisionRuntime.vm.stage` is `'shadow'` or higher — the first live-path caller that accumulates evidence for `PROMOTION_CRITERIA`. `off` → step `skipped` (`stage_off`), zero writes under `.ukit/storage/agent-runtime/`; driver missing, refusing, or throwing → step status `error`, the pass never throws and later steps still run.

- **`ukit vm run` — evidence-gated live lane (BL-031).** `src/cli/commands/vm.js` gains `run <planId>`: a real `VmEngine`+`createSupervisor` path (`runLivePlan` in `src/core/agentRuntime/shadowRun.js`) that launches RUN-node specs declaring the supervisor contract (`spec.command`/`spec.argv` — descriptive `spec.cmd` prose is never shelled out, it fails typed), relays supervised terminal outcomes into the engine, and appends one `lane:'live'` evidence record. Stage gate: `off` → `stage_off` refuse (zero writes); `shadow` → `live_stage_required` refuse — execution requires `canary`/`default`. BL-031 promotion bar is recorded verbatim (`REPLAY_PROMOTION_BAR`: promote only if the VM catches ≥1 defect the doc pipeline missed OR cuts cycle time ≥25% at equal verdicts); `buildReplayComparison`/`recordReplayComparison` write a `replay-comparison` record to the evidence store and `ukit vm evidence` prints its verdict verbatim — `promote()` stays the only stage-advance mechanism.

## 3.3.1 - 2026-09-27

- **Republish of 3.3.0, content-identical.** npm staged 3.3.0 then returned E409 "previously staged version" on retry — same staged-limbo pattern as 3.0.11→3.0.12. Version bump only; parity verified below.

## 3.3.0 - 2026-09-27

**Zero-config self-improvement: every feature stage ships on, UKit collects and learns from its own data.** Fixes the gap where 2.6.8–3.2.0 built the machinery (flight recorder, memory v2, learning, decision plane) but nothing on the live hook path fed it — measured 1 telemetry record and 0 memory-v2 records after days of use.

- **`ukit self-improve` — the automatic collect → learn → apply pass** (`src/learning/selfImprove.js`, `src/cli/commands/selfImprove.js`). One bounded, rate-limited (10 min), lock-guarded pass that runs after every session: (1) backfills an episode for every idle exec-ledger — engine-agnostic, fixes omp session-id mismatch and Codex having no lifecycle hooks; (2) refreshes diagnostics (failure patterns, feedback, skill accuracy); (3) computes tuning suggestions and **auto-applies** them under `learning.tuning.applyMode: 'auto'` (new default) as clamped one-step moves into `.ukit/storage/learning/tuned.json` with a 24h per-key cooldown; (4) writes repeated failure patterns as pending pattern candidates (promotion still needs `ukit memory approve`); (5) ingests stored hook/ledger telemetry, flushes, refreshes the support view. Never throws; each step isolated.
- **`self-improve-trigger.mjs`** (`template_project/.claude/ukit/runtime/`): fire-and-forget launcher called from Claude `SessionEnd`/`session-episode.sh`, omp `session_stop` via the bridge, and Codex `route-task.mjs` (its only per-task entry). Detached child, returns in ms, silent no-op on any failure; opt out via `learning.selfImprove.enabled: false` or `UKIT_SELF_IMPROVE=0`.
- **CLI locator** (`.ukit/storage/cli.json`, `writeCliLocator` in `metadata.js`, written by `ukit install`): absolute node + bin paths so hooks spawning the CLI work on GUI-launched hosts whose PATH lacks nvm/volta. `resolveCliLocator` validates node basename, `bin/ukit` shape and `@ngockhoale/ukit` package identity before trusting it; PATH lookup stays the fallback.
- **All stage flags default on**: `routing.*` → `default`; `memoryV2.decision` → `default`; `learning.candidates`/`overlays` → `default`; `continuity.resumableRun` → `default`; `decisionRuntime.*` → `shadow` (diagnostics → `default`); `experiments.deliberation`/`dynamicWorkflow` → enabled; `observability.stage` added to code defaults (`default`). `learning.tuning.applyMode` accepts `'auto'`; tuned overlay merges via `inspectRuntimeConfig`. Rollback: per-key `stage: "off"`, `applyMode: 'manual'`, or delete `tuned.json`.
- **`ukit memory episode` refactored** onto shared `src/core/memory/episodes.js` (`resolveLedger`, `episodeText`, `writeEpisode`, `backfillEpisodes`) — one owner for the record shape between the single-session command and the self-improve backfill.
- Tests: 28 new (tunedOverlay clamp/merge/cooldown, episodes resolve/write/backfill dedupe, trigger locator validation + spawn contract); stale stage-default pins updated to the 3.3.0 contract.



## 3.2.0 - 2026-09-26

**Agent VM / Language-Compiled Runtime phase 2 (V-01..V-06)** — IR v2 flag-gated opcodes, decisionRuntime.vm stage-promotion machinery, plan library pins, VM decision nodes via unic-decision, host parity adapters, sanitized support bundle. All new surfaces ship `off`.

- **Host lane adapters for the owned runner (agent-vm-runtime V2).** `adapters.js` gains the frozen `HOST_ADAPTERS` registry plus `detectHost` (env-marker best-effort ambient engine resolution, ambiguous → `null`) and `probeHostAdapter` — honest per-host capability statuses `supported` / `unsupported-probe` / `unsupported` with typed reasons (`unknown_host`, `process_group_kill_unavailable`, `host_spawn_unavailable`, `live_host_e2e_unproven`); `supported` is reachable only via explicit `liveHostE2E` evidence, never inferred from primitive presence (G-V2). `buildHostCapabilityMap` in `runtimeSupport.js` exposes the map per lane; every lane reports `completionApi: 'eventStore-journal'` — no engine exposes a host-owned durable completion API. `createSupervisor` accepts `opts.host` and per-launch `spec.host` (precedence spec → opts → ambient detect → no lane); a lane probed `unsupported` refuses `start()` typed (`host_unknown`/`host_unsupported`, zero fs writes) while `unsupported-probe` lanes still run the identical spawn → journal → terminal contract. Live-E2E gap for claude-code/codex is documented in the task file — never claimed as supported.
- **Agent VM V-01 — IR v2 flag gate + versioned IR contract.** IR v2 ops (`PARALLEL`, `TIMEOUT`) now parse only behind an explicit opt-in — `ir.planVersion: 'v2'` on the artifact, `opts.irVersion: 'v2'` on `compilePlan`, a caller `allowedOps` list naming them, or a non-`off` `decisionRuntime.vm` stage forwarded by `planLibrary.loadPlan({config})`. Ungated v2 IR fails with `ir_v2_disabled`; unknown version literals fail `invalid_ir_version`. `contract.js` exports `IR_VERSIONS` (`['v1','v2']`) and `ValidatedPlan` carries `irVersion` derived from ops actually used — v1 plans compile byte-identical under every flag state (planVersion unchanged). RETRY lands as the bounded per-node `retry` policy (side-effect-class aware: non-auto-retryable classes can never claim `maxAttempts > 1`; a crashed non-idempotent node stays `recovery_required` and is never re-run blind). New fault coverage: TIMEOUT firing mid-node on deliver → deterministic `escalate` replay-identically; duplicate delivery at the join is idempotent across a crash (single `completed` fold in the wrapper journal); bounded fan-out honors `maxNodes`.

- **V4 plan library: release pinning + spec text.** `planLibrary.loadPlan` now returns `specText` (the human-authored spec each plan was compiled from) and `planVersion`, and enforces `PLAN_PINS` — a shipped plan whose compiled hash drifts from its pin fails with `plan_version_mismatch` instead of silently running a different workflow. Fourth reference plan `flag-promotion` (stage-promotion gate: baseline replay → shadow runs → promote/rollback branch, mirroring `promotion.js`) joins `bugfix-loop`, `handoff-review-batch`, `release-check`. Coverage: artifact-hash stability, vmEngine replay determinism per plan, malformed-artifact rejection, pin drift.
- **VM decision nodes via `unic-decision` (agent-vm-runtime V5).** `vmEngine` nodes may now carry a bounded `question` block (`{decisionKey?, instruction?, candidates?}`, validated by `validateNodeQuestion` in `contract.js` and carried through `planCompiler`). When `decisionRuntime.vm.stage` is promoted past `off` and no `classifyFn` is injected, unclassifiable events are routed by `createVmClassifyFn` (`src/decision/runtimeDecide.js`) through one bounded `runtime.node_route.v1` / `runtime.node_classify.v1` question — the only two keys a node may ask (registered `rolloutStage: 'off'`, owner `vmEngine`, deterministic escalate fallback). Model answers are data only (`tool_calls` never dispatched); `model_not_found`/timeout/invalid/adapter faults all resolve to the deterministic escalation lane with a `fallbackCode`, never a hard failure — a throwing `classifyFn` now escalates too. Stage `off` (default, absent, or malformed) installs no adapter: zero decision calls, byte-identical behaviour.

- **Agent VM V-06 — per-run support bundle** (`src/core/agentRuntime/diagnostics.js` `exportSupportBundle`, `eventStore.js` `readJournalExcerpt` + `summarizeEvent`, `telemetry.js` `buildTraceExcerpt`, `ukit telemetry export-run <operationId>`): one sanitized bundle per operation lands in the Data Foundation support layout — `Documents/UKit Support/proj-<sha256>/run-<sha256>/` with `journal.jsonl` (bounded code summaries only), `trace.jsonl` (double-gated span excerpt, deterministic pseudonyms), `SUMMARY.md` and a `ukit-support/1` manifest with sha256 checksums, importable via `ukit telemetry import`. Privacy: redaction before persist — secret/path/PII rules + `sanitizeForSupport` on trace records + a final assembled-bytes re-scan that blocks all writes on any residual secret; no raw prompt/diff/path content can appear. `decisionRuntime.diagnostics.stage: 'off'` → `skipped` with zero writes. Missing/corrupt journals still emit bundles with declared `gap` markers; a 256 KiB cap drops excerpt lines deterministically (`coverage.dropped_lines`).

## 3.1.9 - 2026-09-26

- **Checkpoint locked to `unic-decision` for all classes.** Owner decision: the single `unic-decision` model answers every decision (English, multilingual, unknown) — the provider swaps the backend (Lava/JEV) behind that name, so UKit no longer routes per-language. `checkpoints.{default,english,unknownLanguage}` all resolve to `unic-decision` in code + shipped config; `unic-decision-multilingual` removed from defaults (remains configurable via `decisionPlane.checkpoints` if ever needed). Endpoint config unchanged: `ukit decision` / `gatewayDecision.json` / `UKIT_DECISION_*` env.

- **Agent VM V-03 — stage-promotion machinery** (`src/core/agentRuntime/promotion.js`, `src/core/runtimeConfig.js`): new `resolveDecisionRuntimeStage(config, key)` resolves `decisionRuntime.<key>.stage` with `decisionPlane` semantics (absent/malformed → `off`); new pure `promote(config, evidence)` advances one family flag `off → shadow → canary → default` only when the frozen `PROMOTION_CRITERIA` hold on ≥ `minSampledRuns` sampled runs (quality delta ≥ `-QUALITY_SCORE_FLOOR`, wall-p95 and cost ratios ≤ baseline), and instant rollback (`evidence.rollback` or any forbidden failure) resolves `off` — deterministic owners authoritative, zero VM calls. `off` never self-promotes and one noisy run never flips a default. All `decisionRuntime.*` stages stay `off`: machinery only, no rollout flip.

## 3.1.8 - 2026-09-26

- **Agent VM IR v2**: `PARALLEL` (bounded fan-out, `join:'all'`) and `TIMEOUT` (deadline wrapper, `onTimeout: fail|escalate`, 30-minute ceiling) opcodes added to `planCompiler` + `vmEngine`; fault-injection coverage for crash-between-fan-out-and-join, non-idempotent child recovery, duplicate delivery. v2 plans hash under a `v2:`-prefixed serialization; v1 hashes unchanged.
- **Install seeds `.ukit/storage/observability/`** — the segment writer's safe `resolveRoot` rejects a missing parent, so the first emit on a fresh install previously failed with ENOENT. `ukit install` now creates the directory (advisory, never fails).

## 3.1.7 - 2026-09-26

- **Observability + memory recording enabled by default on install.** Shipped `config.json` now sets `observability.stage: 'default'` (recorder + analytics + projector + evaluation — the full Data Foundation pipeline) and `learning.episodes.autoWrite: true` + `learning.candidates.stage: 'shadow'` (ukit-memory records evidence without auto-applying anything). Privacy gates (`sanitizeObserved`, `sanitizeForSupport` default-deny) are unchanged. Code defaults in `runtimeConfig.js` updated to match. New: `planLibrary.js` + 3 versioned reference plans (`bugfix-loop`, `handoff-review-batch`, `release-check`) as the V4 artifact seed for the Agent VM phase-2 plan.

## 3.1.6 - 2026-09-26

- **Decision endpoint URL normalization**: a `UKIT_DECISION_BASE_URL` that already ends in `/v1` (OpenAI convention) no longer produces `…/v1/v1/chat/completions`; the client strips a trailing `/v1` before joining. Applied to `src/decision/client.js` and mirrored in `unic-decision.mjs`.

## 3.1.5 - 2026-09-26

- **Install/update warns when the decision lane has no API key.** After a project refresh, `ukit install` (and `ukit update`'s refresh) prints a bold-red warning with setup instructions — `ukit decision --base-url <url> --key <key>`, `~/.ukit/storage/gatewayDecision.json`, or `UKIT_DECISION_API_KEY` — whenever no dedicated decision key and no shared UNIC token are resolvable. When a key (or the shared UNIC token fallback) is found, a one-line confirmation is printed instead.

## 3.1.4 - 2026-09-26

- **`ukit decision` — user-facing decision-lane gateway setup.** Resolution order (per field): env `UKIT_DECISION_BASE_URL`/`UKIT_DECISION_API_KEY`/`UKIT_DECISION_SCHEME` → `~/.ukit/storage/gatewayDecision.json` (new per-lane file; `gateway<Lane>.json` pattern) → `~/.ukit/storage/config.json` `decisionGateway` → `openai.unicjsc.com` + shared UNIC token. File field names mirror the env vars; `scheme` selects `Authorization: Bearer` vs `x-api-key`. Both files are seeded by `ukit install` with the full key set (`mergeStrategy: skip` — `ukit update` never overwrites user values). Commands: `--status`, `--base-url/--key/--scheme`, `--set-unic`, `--clear`.

## 3.1.3 - 2026-09-26

- **`unic-decision-multilingual` becomes the shipped default checkpoint** — the variant is credential-bound on UNIC Provider (verified via live `health-probe` + `safe-vs-risky-lane` decision). `english`/`unknownLanguage` classes keep the bare `unic-decision` alias; `model_not_found` auto-fallback still covers unbound variants.

## 3.1.2 - 2026-09-26

- **Decision plane goes live on the UNIC provider** — the decision lane now resolves its own endpoint independent of the engine's LLM gateway, so UKit uses UNIC even when Claude Code/Codex/omp point elsewhere:
  - **Endpoint chain**: `~/.ukit/storage/gateway.json` `{decision:{baseUrl,apiKey,scheme}}` → env `UKIT_DECISION_BASE_URL`/`UKIT_DECISION_API_KEY` → default `https://openai.unicjsc.com`; credential falls back to the shared UNIC token (ANTHROPIC_*). New resolvers `resolveDecisionBaseUrl`/`resolveDecisionApiKey` in `src/core/gatewayProbe.js`, mirrored in `unic-decision.mjs`.
  - **Live transport fixes** (verified against the real gateway): SSE `data: [DONE]` trailer — sometimes glued to the JSON body — is stripped via balanced-object extraction; model answers use native arg names (`choice`/`noul`/`score`) now accepted alongside the schema's `value`; a `model_not_found` variant checkpoint retries once on the bare `unic-decision` alias.
  - **Checkpoints**: shipped defaults collapse to the bare `unic-decision` model (the credential-safe alias); `unic-decision-multilingual`/variants remain configurable via `decisionPlane.checkpoints`.
  - **Optional backlog drained**: injection-point contracts documented (deliberation `judge`, vmEngine `classifyFn`, completionGate `modelJudgment`), `memoryV2.decision` plane marked reserved, `resume.next-action.v1` + `verify.depth.v1` shadow questions wired, gatewayProbe marked migration-exempt.

## 3.1.1 - 2026-09-26

- **Decision plane — review + workflow families (UNIC_DECISION_MIGRATION S1–S4)** — the reserved `review` and `workflow` registry families are now populated and wired; all keys ship `rolloutStage: 'off'` so deterministic fallbacks stay authoritative (stage promotion is a separate owner decision):
  - **Registry** (`src/decision/registry.js`): `review.verdict.v1`, `review.finding-bucket.v1`, `review.panel-verdict.v1`, `workflow.sidecar-lane.v1`, `workflow.sidecar-risk.v1`, `workflow.routing-needed.v1`, `workflow.step-budget.v1`, `workflow.compact-now.v1`, `workflow.summarize-vs-keep.v1` — all `choice` kind, `off`, deterministic fallback owners recorded.
  - **Review adapter**: `src/decision/reviewVerdict.js` + installed twin `template_project/.claude/ukit/index/review-verdict.mjs` — findings (whitelisted `{id, severity, file, line, claim}`) in, stage-gated verdict + per-finding buckets out; reviewers still generate findings on the general model, only the bounded verdict moves to `unic-decision` when `decisionPlane.families.review.stage` is enabled.
  - **Sidecar adapter**: `template_project/.claude/ukit/index/sidecar-decision.mjs` answers the six `.codex/settings.json` `smallTaskModel.decisionPolicy.decisions` via a bounded `unic-decision` batch (stage-gated `decisionPlane.families.workflow.stage`); adapter failure → deterministic rule answer, never another LLM.
  - **Engine parity**: `.codex/ukit` is a symlink to `.claude/ukit` (installed layout), `decisionAdapter` hints in `.codex/settings.json`; all three index CLIs' `isMainModule` gates now use `realpathSync` + basename equality — symlinked invocation previously compared unresolved paths and silently exited 0 without running `main()`.
  - **Docs/tests**: `docs/pstack/UNIC_DECISION_GUIDE.md` (family keys + adapters), `docs/GATEWAY.md` §8, `docs/MEMORY.md`; parity + symlink-invocation coverage in `tests/index/{unicDecision,reviewVerdictCli,sidecarDecision}.test.js`.

## 3.1.0 - 2026-09-26

- **Flight recorder — Data Foundation wave (cycle C81)** — the observability pipeline grows from record/segment plumbing into a full local diagnostics surface; still opt-in behind `observability.stage` (default `off`, `off→shadow→canary→default` per seam, absolute kill switch):
  - **Envelope v1.1 + sampling**: additive `agent_id`/`project_instance_id`/`sampling` stamp fields and new semantic names (`memory.write`, `memory.retrieved`, `retrieval.query`, `outcome.observed`, `anomaly.detected`, `telemetry.crashed`); `observability.sampling` seeded-bucket keep-rates per importance level with `SAMPLED_OUT`/`CONFIG_INVALID` reason codes — `critical` is never sampled.
  - **Segments**: sealed segments compress to `.jsonl.zst` on Node ≥ 22.15 (plain `.jsonl` otherwise); readers, recovery, and quarantine handle both transparently.
  - **Crash capture + lifecycle**: bounded `crashes/crash-<boot>-<seq>.json` capture on uncaughtException/unhandledRejection/SIGINT/SIGTERM (≤10 files, FIFO, never throws); `getRecorder` memoized per (root, boot) with interval flush and deadline-bounded exit flush.
  - **Ingestion + instrumentation**: `ingestStoredTelemetry` pulls stored hook telemetry, route/decision ledgers, and memory/context items into segments; agentRuntime and memory/retrieval paths emit real trace/span ids with honest `UNKNOWN` resource provenance.
  - **CLI**: `ukit telemetry` — `status`, `collect`, `digest`, `export-support`, `import <path>`, `evaluate` (`--json` on status/digest/evaluate; exit 0/2, usage 1). `ukit doctor` gains a flight-recorder section (stage, segments, support lag, crashes — `unknown` when unavailable). `ukit feedback` emits `outcome.observed`.
  - **Support view**: `Documents/UKit Support` provisioned at install (never deleted by uninstall); support refresh is scheduled after collect and on the lifecycle interval, with crash list, anomaly section, and freshness lag stamped in `SUMMARY.md`; `import` validates bundles (manifest/checksums/traversal/decompression bounds).
  - **Anomaly detection + evaluation**: deterministic detectors (duration outliers, retry storms, cache-miss/drop-rate spikes, verification-failure clusters) produce `anomaly.detected` records with evidence refs; `runEvaluation` dispatches to a configured `observability.evaluator` provider — `skipped/no-provider` is the honest default — and appends validated findings to the optimization KB; expanded golden corpus with `--anomalies` bench flag.
  - **Docs**: `docs/OBSERVABILITY.md` — stages, privacy contract (what is never recorded), the support-folder zip-send flow, CLI and config reference.

## 3.0.12 - 2026-09-26

- Re-publish of the 3.0.11 content: npm staged-publish left 3.0.11 in limbo (E409 "previously staged version"); re-published as 3.0.12 — same tree, version bump only.

## 3.0.11 - 2026-09-26 (staged, never published)

- **C80 bug-sweep fix cycle — all 23 confirmed/high-confidence execution-path bugs fixed** (`docs/AI_HANDOFF/REPORT-C80-bug-sweep.md`):
  - Index CLIs (`query-index`, `triage`, `resolve-context`, `verify-context`, `impact-context`, `route-task`): top-level try/catch error boundary — unhandled-rejection crashes become clean exit(1) (C80-01..06).
  - `cache-utils.mjs` `readRecentCacheEntry(touch:true)`: touch-write failures degrade to in-memory entry, matching the token-utils prompt-cache contract — a full/unwritable cache can no longer reject a read (C80-02).
  - `index-core.mjs`: new `ensureIndexFresh` — cross-process `withFileLock` build lock + staleness re-check inside the lock; artifact caches invalidated before publish writes, not after (C80-07/08).
  - `frontend-vue` composables: `useRequest` ×3 `finally` decrement of `loading_count` (stuck spinner); `useWebSocket` retry dedup + cancellable timer + disposed guard; `useSession.getSession` corrupt-blob guard; `indexDBStore` promises now settle on transaction/clear errors (C80-09..16).
  - Skill scripts: `with_server.py` pipe deadlock + process-group kill; `init-project-docs.sh` sed escaping + backup-instead-of-rm; `document.py` deterministic `close()`; `rearrange.py` samefile compare; `find-polluter.sh` glob/quoting fixes (C80-17..22).
  - `supervisor.js`: listeners attach before awaited work post-spawn; liveness via injectable `probeImpl` (kill(pid,0)); `killGroup` revalidates ownership before signaling a possibly-recycled pgid (C80-23).

## 3.0.10 - 2026-09-25

- Re-publish of the 3.0.9 content: npm staged-publish left 3.0.9 in limbo (E409 "previously staged version"); re-published as 3.0.10 — same tree, version bump only.

## 3.0.9 - 2026-09-25 (staged, never published)

- **ukit-memory stack (cycles C57–C62, waves W1–W6)** — the full v2 memory layer lands behind staged rollout flags:
  - **Record store v2**: versioned `records.json` store (`src/core/memory/storeV2.js`, `recordStore.js`, `records.js`) with tombstones, generation counters, fingerprint dedupe, and a locked read-modify-write path in `mutateMemory`; automatic v1→v2 migration (`migrate.js`, `migrateMapping.js`) with `autoMigrate` config.
  - **Retrieval**: deny-by-default eligibility policy (`policy.js` — status/expiry/provenance/trust-tier/project-binding), generation-bound in-memory `recordIndex`, ranked hits (`memoryHit.js`, `retrieval.js`), and labeled `## Previous Context` injection that renders record text as data, never instructions.
  - **Freshness**: `memoryFreshness.js` resolves `evidence[].locator` with `lstat`+`realpath` containment — symlinks escaping `projectRoot` report `locator-unverifiable`, never `fresh`.
  - **Write safety**: `writeGuard.js`/`writeClassification.js` reject secret-bearing payloads before persist; `sensitiveValueScanner` shared.
  - **Backup/restore/purge**: `storeBackup.js` byte-copy backups with sha256 manifest (mode 0600), manifest boundary check (`backup-file-out-of-boundary`), tombstone precedence on restore; CLI `memory purge/export` lanes sweep `deletePromptCacheEntries` so purged content cannot resurrect from the prompt cache.
  - **Rollout flags (W6)**: `memoryV2.{eligibility,writer,index,decision}.stage` on the shared `off→shadow→canary→default` ladder, `canaryProjects`, and absolute `killSwitch` — read live on every operation, config-only reversal, no storage-format change. Ships at `default` for eligibility/writer/index, `off` for decision, `killSwitch: false`.
  - **Security review (W6)**: `tests/security/memorySecurity.test.js` (11 tests) — fixed symlink-follow in `resolveLocator` and manifest path escape in `restoreBackup`; 0 open high-severity findings.
  - **Gate G6**: canary delta clean (0 hit/query divergence on 2000-record seeded corpus), kill-switch drill pass on read and write legs — verdict **GO** (`docs/AI_HANDOFF/inventory/g6-verdict.md`).
  - **Installed mirror**: `template_project/.claude/ukit/runtime/memory-{flags,freshness,policy}.mjs` shipped for hook-side parity.

## 3.0.8 - 2026-09-24

- Re-release of the 3.0.7 content: npm staged-publish left 3.0.7 in limbo (E409 "previously staged version"); re-published as 3.0.8. Tag v3.0.7 exists on the same tree.

## 3.0.7 - 2026-09-24

- **Data foundation & flight recorder (cycle C54)** — new `src/core/observability/` pipeline, all behind `observability.stage` (default `off`, staged `off→shadow→canary→default` per seam with kill switch):
  - **Schema + privacy**: versioned record envelope (`schema_version: 1`), semantic/reason-code registry, and a two-gate privacy boundary — `sanitizeObserved` before any persistent write (allowlist + deny-list + redaction), `sanitizeForSupport` as an independent default-deny second gate.
  - **Recorder + segments**: bounded non-blocking `emit()` with live stage gate, span tracking, deadline-bounded flush, and append-only JSONL segments with rotation/retention and partial-tail recovery.
  - **Analytics**: deterministic trace summaries (p50/p95/p99, causal critical path, retry/drop/cache metrics), honest `telemetry_complete=false` on drops/gaps/UNKNOWN host usage, and rebuild-from-segments recovery.
  - **Support view**: `UKit Support` materialized projection under the OS-native Documents folder — bundle-local pseudonyms, atomic writes, byte caps, failure-promoted digests, and a validated import path (manifest/checksums/traversal/decompression bounds).
  - **Evaluation**: offline evaluator packet (summary → anomalies → digest → evidence) and an optimization knowledge base recording hypothesis → experiment → guardrails → decision → rollback.
  - **Rollout**: `resolveSeamStages`/`resolveSeamConfig`/`killSwitch` in `src/core/observability/rollout.js` — recorder activates at `shadow`, support projection at `canary`, evaluation at `default`; per-seam overrides are restrictive-only so a global `off` is an absolute kill.
  - **Privacy fix**: `error_detail` added to the deny-list (free-form text, not a code) and `REDACTION_VERSION` bumped to `df-redact-3` — fixture secrets can no longer persist in canonical segments.
  - **unic-decision docs**: `docs/pstack/UNIC_DECISION_GUIDE.md` documents the local Lava/JEV decision model (not an LLM), checkpoint IDs, typed `tool_calls` contract, and `modelRoles.decision` binding for omp.

## 3.0.6 - 2026-09-24

- Clarified the project owner's `unic-decision` contract in owner instructions, project memory, the technical spec, and shipped internals: a local Lava/JEV model in UNIC Provider, not an LLM; the OpenAI-compatible API is transport for convenient integration, not evidence of remote hosting or generative-model pricing.
- Documented the preferred bounded typed-decision usage and the existing stage-off rollout/fallback in package-side client/config comments and the installed adapter, without changing runtime behavior or enabling decision calls.


## 3.0.5 - 2026-09-24

- **Review-fix hardening (cycle C53 fix round 1)** — defects found by the release reviewer after 3.0.4 shipped:
  - **Memory**: `appendCompactHistory` read-modify-write now runs under the store lock — concurrent appends can no longer lose entries (unlocked RMW race).
  - **Installed mirror**: restored the missing `index-core` declaration in the installed `.claude/ukit/` mirror so dev-mirror parity checks pass on hydrated workspaces.
  - **Shipped hooks**: `sensitive-data-guard` no longer bypassed by wrapper commands (`sudo`/`env`/`bash -c`/`xargs`) or basename-obfuscated invocations — the guard now unwraps wrappers and matches on the real binary name.
  - **Test scoping**: `payloadDocs` stale-prose sweep restricted to shipped surfaces (root docs, `template_project`, `src`, `bin`, `scripts`) — it no longer walks `docs/AI_HANDOFF/**` reports or gitignored runtime dirs; `mirrorPayload` parity now tolerates stale/runtime files under the gitignored installed mirror.
  - **Installed-mirror resync**: stale `index/detectProjectContext.js`, query-index cache, lock dirs, and resolve-context cache regenerated so the installed mirror matches the template payload.

## 3.0.4 - 2026-09-24

- **Full source audit (cycle C53) — ~86 defects fixed across all 14 audit areas**; every fix carries a RED→GREEN regression test under `tests/audit/`:
  - **CLI** (`bin/ukit`, `src/cli/**`): watchdog `unref()` silent-exit-0 on hung `runCli`; `--tools=` empty value deselecting all adapters; `install --help` exiting 1; `update`/`status` silently ignoring positional/unknown args; unknown `--adapter` silently mapping to `.claude`; `--flag=a=b` truncation; `extractFlag` swallowing the next flag as a value; `memory` crash on null ledger receipt.
  - **Lifecycle** (`src/core` install/update/uninstall/plan): uninstall data loss — tracked *file* entries removed via recursive `fs.rm` (a user dir replacing a managed file was deleted wholesale); `cleanupEmptyParents` crash on ENOTEMPTY/ENOENT races.
  - **Hooks/policy/security**: `hookChainDoctor` TypeError on missing `projectRoot`; `permissionPolicy` non-array surface lists miscompiled/crashed → now fail-closed `UKIT_EPOLICY`; `unattendedDoctor` counted only `'prompt'` not `'ask'`; uppercase SHA-256 allowlist digests silently unmatched; `gatewayProbe`/`resolveGatewayApiKey` threw despite never-throw contracts; `detectCustomGatewayAsync` was a dead sync wrapper now truly async and wired.
  - **Handoff/contracts/compact/experiments**: 10 defects incl. forced anchors dropped past `maxLines` while still counted; unlocked read-modify-write race in `appendCompactHistory`; shallow freeze letting a judge hide hard-constraint violations; retry-corrupted `state.budget.remaining`.
  - **Codeintel/output/token**: duplicate call edges + edges to non-existent callee nodes; `JsonGraphStore` crash on corrupt codegraph; `semanticProvider` reading `raw.files` vs `{items}` shape (index-wide resolve always empty); `PATH_RE` misrouting "and/or"/"n/a"; `packetToText` never rendering `packet.memory`; `drainDirty` dropping `saturated` flag; `parseCheckLine` returning wrong stderr line; `summaries` provider bound to `process.cwd()`; `sweepTeeCache` unenforceable maxFiles cap; `appendOutputHistory` dropping empty-command entries.
  - **Memory**: `addRecord` never ran `ensureMigrated` (first v2 write stranded all v1 data); corrupt legacy JSON silently dropped and hidden from `needsMigration`; unbounded `observeLearningSignal` text; concurrent-run counter races.
  - **Index/routing**: `queryCodeIndex`/`queryAnalog` TypeError on non-string input; corrupt artifact `items` crashing `groupBy`; substring signal misclassification ('score'→'core', 'install '→'all '); importers ignoring aliased specifiers; `extends: "pkg"` resolving `pkg.json` not `pkg/tsconfig.json`; `shellEscape` dropping apostrophes; empty verification-plan floor; `test:*` scripts missed by `TEST_RUNNER_COMMAND`; installed index-core mirror drift re-synced.
  - **Decision plane**: `sanitizeValue` `__proto__` prototype mutation; half-open circuit breaker with no single-probe gate and never-refreshed `openedAt`; `invalidateLease` raw TypeError on malformed records.
  - **Diagnostics/render/skill/learning/stack/bug**: `ledgerFiles` omitted-limit NaN → empty results; `renderTemplate` `{{constructor}}`/`{{toString}}` rendering `[native code]`; `statusSkillAudit` crash on null entries; `knownSignaturesAndTexts` missing legacy `signature` collection; `detectStack` raw SyntaxError on corrupt package.json; `triageBug` ignoring declared `packageManager`.
  - **Scripts toolchain**: missing flag values silently defaulting across 9 scripts; unknown flags ignored; unhandled promise rejections; silent partial index on unreadable files; `audit-perf.mjs` unbounded `spawnSync`/`execFileSync` (hang) → 60s SIGKILL timeout.
  - **Shipped hooks** (`template_project/.claude/hooks`): `block-dangerous` deadline fail-open + missed bare `git push -f`; `record-execution` never armed deadline; `sensitive-data-guard` missed joined/`=` credential forms and wrapper-command bypass (`sudo`/`env`/`bash -c`/`xargs`); `session-episode` hardcoded stdin watchdog; `handoff-model-guard` silent crash exit; `auto-allow-bash` unquoted glob expansion corrupting allow rules.
  - **Template payload/manifests/docs**: stale dev telemetry shipped via `runtime-cache` manifest item; `pdf-processing-pro` frontmatter name mismatch; handoff-planner `§7` drift; PLAN.md seed format drift; `QUICK_START` `@ukit/cli` ref; `RULES.md` nonexistent `PLAN.md §7` reference; broken archive doc links.
  - **Test health**: `test:handoff` now self-installs UKit first (19/50 failures on fresh clones); stale pre-TASK-025 watchdog wiring assertion fixed; dead conditionals removed.

## 3.0.3 - 2026-09-23

- Same content as 3.0.2 (npm staged-publish never finalized; re-published as 3.0.3).

## 3.0.2 - 2026-09-23

- **v3 reshape leftovers + docs verify-and-close (cycles C49–C51)**:
  - Decision table v2: `MODEL_TIER_BY_CONTRACT` + `resolveModelTier` in `src/core/executionContracts.js` — contract→tier resolution is now data-driven.
  - `limits=` route-text segment behind `routing.rigor.stage` (`src/index/taskRouting.js` + `route-task.mjs` mirror; stage-off output byte-identical, 10-case suite).
  - Mechanical validators: `handoffDocValidator.js` + `reviewPanelAggregate.js` (+ `.mjs` CLIs) — handoff doc checks and review-panel aggregation now scriptable.
  - Exit-predicate loop in stop-coordinator; diversity-review contract; M05.1' program-gate verdict + pstack doc banners.
  - Docs: DOC-201..206 verified shipped (165/165 acceptance tests); stale STATUS.md queue pointer + 11 roadmap rows corrected.

## 3.0.1 - 2026-09-23

- **Template root split (breaking-scale layout change, kept on 3.0.x per owner decision)**: `templates/` → `template_project/` (project-level install surface) and `templates/user/` → `template_user/` (user-level `~/.ukit/` seeds). `buildPathConfig` gains `userTemplatesRoot`; `platform.user.yaml` sourceTemplates resolve relative to `template_user/`. Dev mirrors re-synced (C47 drift fixed). Pre-existing test debt fixed: `packageVersion` major pin, runtime config version, `routeCatalog` principle-skill map, `packageArtifact` negation handling, `artifactReferenceIntegrity` allowlist.

## 3.0.0 - 2026-09-23

- Same content as 2.8.0 — re-versioned as a major: the UserLayer/ProjectLayer split plus the new `templates/user/` template set is a breaking-scale change and belongs on 3.x. 2.8.0 is deprecated on npm.

## 2.8.0 - 2026-09-23

- **User-Level `.ukit` layer (cycle C46)**: new `~/.ukit/` layer resolved via `os.homedir()` (correct on Windows/Linux/macOS), immutable on `ukit update` (`level: "user"` manifests + `mergeStrategy: skip`).
  - Canonical API: `src/core/userPaths.js`, `src/core/memory/{recordStore,userMemory}.js`, `src/core/userPlaybooks.js`.
  - Merge-per-key precedence: project wins config keys, user wins personal data; `loadRuntimeConfig(projectRoot, {homeDir})` deep-merges defaults←user←project; invalid user-only config warns and falls back to defaults.
  - Install seeds the user layer (`manifests/platform.user.yaml` + `templates/user/`); router + `route-task.mjs` mirror are user-layer aware; new `ukit playbook` CLI; `ukit memory --user`; doctor user-layer section.
- **v3 pstack-derived specs**: playbook policies, principle index (15 leaf skills), `modelRoles`, typed verdicts + patch-id currency, decision log (`docs/pstack/SPEC-*.md`, `V3_RESHAPE.md`).
- **M01.1**: additive `ResolvedTaskRoute` v1 behind `routing.routeSchema.stage` (default `off` = byte-identical legacy route).

## 2.7.13 - 2026-09-22

- Same content as 2.7.12 (npm staged-publish never completed; re-published as 2.7.13).

## 2.7.12 - 2026-09-22

- **Token & latency diet (cycle C45)**:
  - Output compression now configurable: `tokenPipeline.outputMaxTokens` (default 600) and `outputMaxLines` (default 40); output already under budget passes through uncompressed — no tee file, no forced re-read.
  - omp sessions now write memory v2 episodes on session stop (`session-episode.sh` wired into the bridge), so memory recall accumulates under omp.
  - System prompt ~23% smaller (AGENTS.md 17.1KB → 13.1KB); all rule IDs preserved.
  - Unattended retry budget reduced to 2 attempts / 2 strategies (UNATTENDED-02).
  - Removed dead config: `memory.autoCapture`, all `advisor*` keys, `subagents.diffReview*`, `postEditReviewPolicy`, and the code-reviewer `REVIEW_TARGET_TYPE=diff` sidecar mode.
  - `memory.maxInjectionTokens` now honored within [160, 640] (was silently clamped to 320).
  - Hook deadline audit: all shipped hooks verified deadline-armed or bounded; watchdog coverage test extended.

## 2.7.11 - 2026-09-22

- **User permission mode is never overwritten**: `ukit install`/`ukit update`
  used to rewrite `.claude/settings.json` wholesale, so the template's
  `permissions.defaultMode: "bypassPermissions"` silently clobbered a
  user-chosen mode (e.g. `plan`) on every install. `defaultMode` is now
  user-owned in `merge_env_overwrite_with_backup`: excluded from the drift
  comparison and merged back into the written content. The template default
  still applies on fresh installs or when the user never set a mode.
  (`src/core/diffPlan.js`, +4 tests in `tests/core/diffPlan.test.js`)

## 2.7.8 - 2026-09-22

Stall/hang fixes — cycle C43 (TASK-001..008): the indefinite-stall producers
root-caused in `docs/AI_REPORT/archive/2026-09-21-NORMAL_CHAT_STALL.md` are fixed
across Claude Code, omp, and Codex runtimes.

- **CX-8**: route-state writes are atomic + locked — torn `skill-router-state.json`
  writes can no longer wedge the router.
- **OMP-3/F-2**: omp receipt dedupe — a tool result is recorded once; duplicate
  receipts no longer double-count execution records.
- **RC-4/OMP-1/F-3/F-4**: breaker-freeze family — budgeted reclaim, pstart
  stamps, fail-open streaks; continuation sidecar merge gate stamps
  `lastContinuationAt` strictly newer than its base and materializes counter
  state when the main ledger file is absent.
- **F-5/F-5b**: `withFileLock` policy + reclaim — stale locks reclaimed via
  pstart mismatch; recycled-pid regression tests added.
- **F-15**: verifier-classification — verification outcomes classified so a
  non-verification failure no longer masquerades as a test failure.
- **F-RC-2**: `hook-chain-runner` exits promptly after verdict — bounded stdout
  flush then `process.exit`; an abandoned in-proc step promise can no longer
  pin the event loop for the full registered timeout.
- **F-10/OMP-2**: omp Stop parity — omp sessions get the same handoff-cursor
  Stop-gate lane as Claude Code.
- **OMP-6/F-8/CX-10**: `createPayloadReference` staging runs under a deadline
  with fail-open to inline payload (never throws, host loop not frozen); omp
  SessionStart carries `session_id` so `reset-compact-pressure` no longer
  wipes every session's pressure records; codex `requiredBeforeCompletion`
  renders only commands that exist in `package.json`.
- Housekeeping: stale "Kilo" tool labels scrubbed from handoff docs, agent
  report contracts, and config help text (functional support was already
  removed; the regression tests and gateway comments documenting that removal
  are intentionally kept).

## 2.7.7 - 2026-09-21

Audit-report remediation + hook observability — cycle C42 (TASK-001..011): all 12
findings from the three 2026-09-20 reports closed; the reports moved to
`docs/AI_REPORT/archive/`.

- B1: `hook-chain-runner` short-circuits on a permission decision under
  `--emit-verdict`. A `hookSpecificOutput` decision on a step now owns the
  verdict and stops the chain there, so the decision JSON is emitted as the
  whole stdout instead of being concatenated in front of the next step's
  output, and a genuinely-skipped fail-closed gate is no longer exempted from
  the fail-closed verdict. C8 (same task): an invalid `:N` budget suffix
  (`:0`, `:-1`) warns and runs the step on its default budget instead of
  silently parsing; a non-numeric suffix stays a literal path.
- B2: `yarn test <files>` — the repo's dominant verification form — is now
  recognized by the verification-minutes estimator alongside `yarn vitest
  [run]`, so task budgets are no longer inflated by the 1-minute flat
  fallback.
- B3: doctor strips `{{...}}` placeholders before `parse()`ing the omp config
  template, so a placeholder in key position no longer makes the `yaml` lib
  emit "Keys with collection values will be stringified" on every run.
- C5: new scoped `scripts/install/sync-installed-mirror.mjs` (`--check` reports
  drift, bare run rewrites). It reuses the real install pipeline
  (`buildInstallPlan` → `diffInstallPlan` → `applyDiffResults`) so drift is
  decided by exactly the code `ukit install` uses, and it only ever touches
  `.claude/**`/`.omp/**` plan targets — never `src/`, `docs/`, or user-authored
  files. Parity coverage widened to `.claude/ukit/index/`.
- C7: hook-chain failure surfaces pinned by
  `tests/hooks/hookChainFailureSurface.test.js` (output overflow on a
  fail-closed gate, budget exhausted mid-chain, signal death); the decision to
  drop non-verdict stderr is documented in `UKIT_INTERNALS.md`.
- O1: telemetry wired into the four previously unmeasured hooks
  (`reinject-context`, `auto-prune-bash`, `reset-compact-pressure`,
  `session-episode`) via a no-staging arm path in the `hook-telemetry` engine.
  Four hooks now emit rows where they emitted none.
- O2: audit snapshots carry provenance (`generatedAt` + telemetry row/file
  counts), and `scripts/perf/diff-perf-findings.mjs` diffs two snapshots per
  finding id without touching live telemetry.
- O3: telemetry rows split stdin-stage time from execution time (`stageMs`),
  so a slow producer is distinguishable from a slow step.
- O4/O6: telemetry consumers audited and the consolidated row shape pinned
  (`tests/hooks/chainTelemetryRowShape.test.js`); doctor escalates when a
  failure actually landed on a chain carrying a fail-closed gate or exhausted
  its budget — purely additive to the existing detail/remedy.
- O5: telemetry append overhead measured; numbers recorded in
  `scripts/perf/perf-measure.md`.
- Fixed `tests/consistency/ompDocsSync.test.js` case 4: the frozen-history
  guard treated the `RULES.md` §Clear Handoff step-2 archive rotation (delete
  the oldest cycle, fold it into `HISTORY.md`) as tampering, so the test was
  red at HEAD and at the `v2.7.2`/`v2.7.5` tags. The guard now exempts a
  cycle-dir deletion only when a matching `HISTORY.md` row exists and the
  post-rotation archive is back within the 3-dir cap; rewrites, renames, and
  unrecorded deletions still fail.
- Fixed `src/core/memory/store.js`: the session-archive cap appended and
  `slice(-cap)`ed, so it evicted by insertion position instead of age — a
  session archived late carrying an older end time outlived a newer one written
  earlier. It now drops the oldest by end time (ties keep insertion order),
  matching the key `archiveSessions` already uses. The regression case in
  `tests/core/sessionArchiveBound.test.js` had a `Date.now()`-per-session
  fixture whose outcome depended on whether the clock ticked mid-array, so it
  passed on an unloaded box and failed under load; the fixture is now
  deterministic and the case fails against the old code.
- `withFileLock` (both `templates/.claude/ukit/runtime/token-utils.mjs` and its
  `src/core/fileOps.js` twin) is now fail-closed: a lock wait that exceeds
  `maxWaitMs` skips the mutation instead of running it unlocked, and the drop is
  journaled to `<file>.lock-drops.jsonl` (bounded 128-record JSONL). Both twins
  delegate to `async-lock.mjs`, so owner stamping (pid + token + pstart),
  recycled-pid detection, and claim+quarantine stale reclaim exist exactly once;
  a stale lock whose recorded pid was recycled is now reclaimed instead of
  wedging every mutation for that file. `writeJson`/`writeFileAtomic` fall back
  to copy+unlink when `rename` fails with EXDEV (cross-mount tmp dirs).

## 2.7.6 - 2026-09-20

Permission posture work — cycle C41 (TASK-001..004): omp prompts aligned to
Claude Code — routine commands auto-allow, gates kept only for destructive
operations.

- `rm -rf *` static catch-all removed from `templates/.omp/config.yml`
  `bash.patterns`, `templates/.claude/settings.json`, and
  `permissionPolicy.CANONICAL_DENY` (16→15). The `block-dangerous` hook remains
  the authority for generic `rm -rf <dir>` (fail-closed), so coverage for
  real destructive targets is unchanged while routine/safe cleanup paths no
  longer hit the static deny on both hosts.
- `ompConfigMerge` now coerces preserved legacy `prompt`/`ask` bash.patterns
  to `allow` instead of `deny` — under rendered `yolo` a broad preserved
  pattern (worst case `*`) could globally brick bash. Preserved `deny` still
  passes through; canonical deny + the hook still gate destructive commands.
- `permissionDoctor` new FAIL check `omp-approval-mode-not-pinned`: under
  `orchestration.permissionMode: unattended`, fires when omp `approvalMode`
  is missing or not `yolo`; plus an advisory audit of preserved bash.patterns.
  `applicable:false` when `.omp/config.yml` is absent or mode ≠ unattended.
- `sensitive-data-guard` added to `CANONICAL_PROTECTED` (no precedence
  change); new `tests/manifest/c41OmpPosture.test.js` asserts routine
  commands are not prompted, all destructive classes stay denied, and
  enumerates the full prompt-producing gate inventory (stale-spec-guard,
  sensitive-data-guard, bridge, FAIL_CLOSED).

## 2.7.5 - 2026-09-20

Hook performance work — cycle C40 (TASK-001..007): `.mjs` module steps,
fail-closed registry, and a hook budget guard.

- `hook-chain-runner` supports `"<path>.mjs[:N]"` module steps: the arg is
  imported in-proc and its `runHook(ctx)` is invoked with
  `{payload, payloadText, projectRoot, env, deadlineMs, signal}` — no child
  process spawn on the hot path. A throw reports `error`, a
  `deadlineMs`/`AbortSignal` breach reports `timeout` + `killed`; infra
  failures exit 2 when the step is fail-closed, else 1. Every step appends a
  `recordHookTiming` telemetry row under its `<name>.mjs` hook name, and
  `UKIT_HOOK_DEADLINE_MS` is scrubbed from `process.env`/`ctx.env` around the
  import so a stale host deadline cannot leak into module steps.
- Fail-closed registry extended: `sensitive-data-guard.mjs` and
  `block-dangerous.mjs` join `FAIL_CLOSED_SCRIPTS`, so module-step verdicts
  keep the same fail-closed posture as the `.sh` wrappers they replaced.
- `sensitive-data-guard`, `block-dangerous`, and `record-execution` ported to
  dual-mode modules: each `.mjs` exports `runHook(ctx)` for chain execution
  plus an `isDirectRun()` CLI path for standalone/debug invocation;
  `hookFailClosed` is exported per module (`true` for the two gates, `false`
  for the telemetry sink). The `.sh` files remain as thin wrappers — staging,
  salvage glue (`UKIT_SALVAGED_*` env), telemetry, then a single
  `node <module>.mjs` call — with byte-identical verdicts verified against the
  pre-port implementations. `record-execution.mjs` also exposes
  `setLedgerMessageEmitter` on `execution-ledger.mjs` so in-proc runs route
  the `noteSweepFailure` systemMessage through the emitter instead of fd 1.
- Settings + bridge wiring: `settings.json` chains and the omp bridge
  `HOOK_EVENT_MAP` now point at the `.mjs` steps; the bridge's
  `TIMEOUT_STAYS_CLOSED` / payload-stays-closed checks cover
  `block-dangerous.mjs` so verdicts stay identical after the swap.
- Hook budget guard: `tests/hooks/hookChainBudget.test.js` enforces ≤8 chain
  steps per group, requires a `:N` suffix on every `.sh|mjs` arg, and pins
  outer `timeout` ≥ Σ(:N) + 10s — adding or removing a hook without updating
  the outer fails loudly. The same suite asserts the settings↔bridge mirror
  1:1 for every event/matcher lane. The contract is documented under
  `UKIT_INTERNALS.md → Hook budget`.

## 2.7.4 - 2026-09-20

Deferred hook findings + residual risks — cycle C39 (TASK-001..005).

- `session-episode.sh` held-stdin stall fixed twice over: gate-first
  ordering — a pre-staging node probe evaluates
  `learning.episodes.autoWrite === true`; gate off / missing / corrupt
  config or absent node exits 0 immediately without touching stdin
  (~2084ms → ~14–40ms). The gate-on staged-read + `ukit memory episode`
  flow is unchanged. The gate probe itself is armed with an unref'd
  `UKIT_HOOK_DEADLINE_MS` deadline (default 2s → exit 0, gate-off safe
  default) so a wedged probe can never re-create the stall it prevents.
- SessionEnd residual spawn cost (`chain-sessionend-all`) resolved: the
  background watchdog subshell in `session-episode.sh` inherited the
  child's stdout/stderr pipes, blocking captured-stdio callers ~2s after
  script exit. Watchdog now detaches stdio (`>/dev/null 2>&1 &`) —
  residual 2050ms → ~40ms median; telemetry, per-script `:N` budgets,
  and fail-open posture preserved.
- Regression guard `chainTimeoutSuffixes`: every `"<path>.sh":N` budget
  suffix in template + installed `settings.json` is pinned against the
  script's original standalone timeout — drift in either direction
  (wrong N or missing suffix) fails the suite.
- `ukit doctor` gains a `Hook-chain checks` section
  (`src/core/hookChainDoctor.js`): bounded scan of recent
  `hook-latency/*.jsonl` rows reports fail-closed outcomes
  (timeout/error) as an advisory warning with remedy — never blocks,
  exit code untouched.

## 2.7.3 - 2026-09-20

AI freeze audit remediation — cycle C38 (TASK-001..007).

- OpenCode residual sweep: `rg -i opencode` inventory classified into
  keepers vs residuals; residual surfaces removed or steer-only, with a
  zero-residual manifest test guarding regressions.
- Unresolved-template-token repair: `mergeOmpConfig` + `diffPlan` detect
  literal `{{token}}` left in rendered artifacts, repair known tokens,
  report unknown ones via `unresolvedTokens` (never fabricate); install
  prints a repair line like the C35 migration line.
- `orchestration.allowUnsafeEval` (default `false`, optional-present):
  only an explicit `true` renders `tools.approval.eval: allow` in
  `.omp/config.yml` via the `omp.evalApproval` render variable; every
  other state renders `deny` — fail-closed, never prompt. Migrations
  never enable it; absence keeps the safe default.
- `src/core/permissionPolicy.js` — pure semantic compiler
  `compilePermissionPolicy({ permissionMode, allowUnsafeEval, host,
  surfaces? })`: canonical deny set + precedence tiers
  (hard-deny > protected-guard > host-deny > explicit-allow >
  mode-fallback), models `interactive`/`safe-auto`/`unattended` across
  claude/omp/codex, throws `UKIT_EPOLICY` on unknown mode. Render,
  doctor, and the matrix share it as single source of truth.
- `ukit doctor --permissions [--json]`: `src/core/permissionDoctor.js`
  compiles the policy against live surfaces and reports FAIL classes
  (unattended-prompt, deny-loss, unsafe-eval-mismatch,
  unrendered-token) with exit 1; reachable prompts under
  interactive/safe-auto report as INFO, absent host surfaces SKIP;
  compact section in the default doctor run, full table under the flag.
- No-freeze matrix (`tests/manifest/c38NoFreezeMatrix.test.js`):
  safe→allow, destructive→deny+recovery, unknown-in-unattended never
  asks, truncated payloads fail closed, merge idempotent, zero `{{`
  residuals.
- Canonical deny surfaces closed (R4.5 review): `templates/.claude/
  settings.json` now denies the full canonical destructive set
  (`git push -f`, `git clean -fd`, `git checkout .`, `git restore .`,
  `rm -rf .`, `rm -rf`, `dd if=/dev/`, `*> /dev/sda`, `mkfs`,
  fork-bomb) and the `gh pr create/comment` + `gh issue comment`
  entries moved `ask`→`deny` — static surfaces can't express
  ask-under-interactive-only, so deny is the only mode-safe posture
  (unattended runs must never reach a prompt). `templates/.omp/
  config.yml` gains `git push --force-with-lease*`. Report-only hosts
  (codex) no longer count toward doctor `deny-loss`.
- `ukit-bridge.js` (omp): `ask` verdicts now degrade to `block` with a
  recorded cause + recovery route instead of surfacing an interactive
  prompt under unattended mode (audit row 61).
- Docs: `docs/UKIT_INTERNALS.md` gains a Permission Modes + Unsafe Eval
  section — unattended ≠ all-destructive-allowed; a deny routes the
  agent to the next safer alternative, and the host-internal-wait
  guidance is unchanged.

## 2.7.2 - 2026-09-20

OpenCode adapter removal — cycle C37 (TASK-001..004).

- Removed the OpenCode adapter lane end to end: adapter registry key +
  aliases, `templates/adapter-presets/opencode/`, host-capability matrix
  entry, doc-benchmark `opencode.yaml` fixture + BMK-09, manifest/manifest
  wiring, `--tools` help listing, and root `opencode.json` dogfood file.
- Steer-not-break detection: a leftover `opencode.json` is a user file —
  install/status/doctor now detect it via `src/core/opencodeSteer.js` and
  print one canonical warning advising manual removal (`rm opencode.json`);
  the file is never written, merged, pruned, or auto-deleted.
- Legacy tolerance: stale `agent`/`agents`/`compact.agentContext.targets`
  values naming `opencode` are normalized away with a warning instead of
  hard-failing; `--tools=opencode` / `--adapter opencode` warn + ignore /
  fall back with exit 0; uninstall still removes a tracked `opencode.json`
  on explicit user request; `opencode.json` stays in gitignore advice.
- Packaging: `package.json` description/keywords/`files` and `.npmignore`
  no longer reference the deleted preset; `packageArtifact.test.js` asserts
  the tarball ships zero `adapter-presets/opencode` entries.

## 2.7.1 - 2026-09-20

omp native-tier steering — cycle C36 (TASK-001..005).

- `templates/.omp/config.yml` modelRoles now pins omp's native cost tiers
  `smol`/`default`/`slow` (→ `unic-lite`/`unic-code`/`unic-smart`) so omp's
  built-in tier steering resolves UKit's gateway aliases directly; `vision`
  stays `unic-vision` (capability lane — unic-code/unic-smart cannot read
  images on this gateway).
- Back-compat: `lite`/`code`/`smart` kept as independent alias keys (not
  references) resolving to the same unic-* values — a maintainer overriding
  a cost tier must edit the matching alias too.
- `.omp/agents/*.md` rebound from direct unic-* names to `@smol`/`@default`/
  `@slow`/`@vision` frontmatter so agents follow the modelRoles map.
- Migration: `mergeOmpConfig` merges `modelRoles` per key (user-pinned keys
  preserved, newly added template keys recorded via `addedModelRoleKeys`)
  instead of clobbering the whole map.
- `orchestration.modelTiers.*.ompRole` added to the runtime config template
  + `runtimeConfig.js` so each tier declares which modelRoles key it binds
  (lite→smol, code→default, smart→slow, vision→vision).

## 2.7.0 - 2026-09-20

OMP fully autonomous / unattended mode — cycle C35 (TASK-008..014).

- Product knob: `orchestration.permissionMode: "unattended"` declared in
  `.ukit/storage/config.json` (template + validation; `interactive`/`safe-auto`
  reserved for later cycles).
- omp approval surface: `templates/.omp/config.yml` pins
  `tools.approvalMode: yolo` + all ten `tools.approval.*: allow` — the C34
  key-omission decision is superseded now that unattended is a declared
  product mode (interactive global configs can no longer downgrade shipped
  installs to prompting).
- Migration: `mergeOmpConfig` + diffPlan wiring — installed `.omp/config.yml`
  upgrades preserve user `modelRoles`/keys/`bash.patterns`, strip legacy
  `prompt` policies, stay idempotent, and never clobber unparseable files.
- `ukit doctor`: new unattended section verifies `permissionMode`, the
  rendered approval map, zero residual `prompt` policies, and the deny set.
- Unattended completion loop: `## Unattended Completion Loop` guidance in
  core.md (rendered to CLAUDE.md/AGENTS.md) — turns end only on completion
  evidence, a real external blocker, or a deny; denies route to the next
  safer alternative instead of a question.
- `block-dangerous.sh`: name-allowlisted `rm` targets now require realpath
  containment inside the project root (symlink-out / `..` traversal closed;
  fail closed without realpath).
- Residuals recorded in `docs/AI_REPORT/AI_FREEZE_AUDIT.md` §8: eval stays
  `allow` ("dangerously autonomous, user-chosen" — eval-sandbox roadmap
  note); opencode `bash."*": "ask"` flip deferred pending deny-set
  expansion.

## 2.6.11 - 2026-09-20

Self-improvement roadmap phases 2–4 — cycle C32 (TASK-227..232).

- Feedback capture: `src/diagnostics/feedbackEvents.js` + shared
  `ledgerFiles.js` ledger helper record labeled wrong-route /
  manual-correction events; new `ukit feedback` CLI.
- Telemetry emitters: `skillIds` in route-audit entries
  (`route-task.mjs`); retriever lane stats appended to
  `.ukit/storage/cache/retriever-lanes.jsonl` (`retriever.js`).
- Metrics surfaces: `skillAccuracy.js` + `laneStats.js` collectors;
  `ukit metrics` gains `feedback`, `skills`, `retriever-lanes`, and
  `learning` sections (lazy-import, degrade to `n/a`).
- Memory promotion lanes: `ukit memory learn` mines failure-patterns into
  pending `ukit memory propose` candidates (`src/learning/patternProposals.js`);
  `ukit memory promote` writes approved project_rule/procedure records to
  MEMORY.md `## ukit-learned`; `ukit memory episode` writes a session-episode
  record (`--session`/`UKIT_SESSION_ID`/latest-ledger resolution) plus
  SessionEnd hook `session-episode.sh`.
- Tuning loop: `learning.*` config namespace (validated in runtimeConfig,
  template parity) + `src/learning/tuning.js` advisory lane-weight/threshold
  suggestions.
- Verification: per-task suites green on rerun; `.claude`↔`templates/.claude`
  parity diff-clean. 6/6 tasks approved, 0 fix rounds.

## 2.6.10 - 2026-09-20

Self-improvement roadmap phase 1 — cycle C31 (HK-401, SI-101..103).

- Hook contract fix: centralized `ukit_emit_permission_decision` in
  hook-input.sh (keyed on `UKIT_HOOK_CHAIN_RUNNER`); bypassPermissions probe
  replaced with locked fallback deny + exit 0 — dead `ask` path closed.
- Router v2-memory lane: `listMemoryItems` reads memory records.json;
  `record` branch added to buildMemorySegments.
- Outcome join: `routeOutcomes.js` joins route-audit × exec-ledger on
  requestKey; new `ukit metrics` command surfaces route accuracy.
- Failure mining: `failurePatterns.js` mines exec-ledger into
  failure-patterns.json (advisory, never-throws).
- Self-improvement surface audit + roadmap spec:
  `docs/research/2026-09-20_self-improvement-surface-audit.md`.

## 2.6.9 - 2026-09-19

Code Intelligence scale release — cycle C30 (CI-301..305, TASK-218..222).

- Vector lane: dep-free `vectorProvider.js` (FNV-1a feature-hashed embeddings,
  L2-normalized, cosine-ranked; injectable loader seam for real embeddings,
  degrade to hashed/null); wired as RRF lane w=0.6 between bm25 and semantic.
- Analogy lane: `analogy.js` fingerprints memory `procedure` records + index
  symbols/files; `analogy` compile mode ranks by Jaccard, hits land in
  packet.memory + L2 evidence.
- Co-change mining: `cochange.js` mines `git log --name-only` (spawnSync,
  bounded, core.quotePath=false) into `cochange.json`; impact sets gain a
  provenance-preserving co-change lane (kind:'cochange', confidence=count/10).
- L3 summaries: `summaries.js` extractive docblock/symbol summaries for
  deep_flow+analogy packets; `packetToText` renders `summary:` lines.
- Graph store: `graph.js` `codegraph.json` JsonGraphStore (imports+calls+
  cochange → nodes/edges, content-gated atomic write), contract-only
  scip/pdg/lsp stubs via `createGraphProvider`.
- Derived artifacts wired into `ukit index build|refresh`, stale-refresh,
  install, and index scripts via `buildDerivedIndexArtifacts` (config-gated,
  never fatal, outside the core build's atomic-rename contract).
- Config: `codeIntel.{embedding,analogy,cochange,summaries,graph}` +
  `retriever.weights.vector` validated in runtimeConfig with template parity;
  `enabled:false` honored for analogy/graph lanes.
- Verification: full suite 2720/2720 green; unpacked ceiling 6.9MB.

## 2.6.8 - 2026-09-19

Code Intelligence Plane + memory v2 release — cycles C26–C29
(TASK-001..011, CI-201..206, DOC-201..206, DOC-301..305).

- Memory v2: 4-type record model (`project_rule|derived_fact|episode|procedure`),
  atomic `records.json` store, backup-first idempotent migration from v1,
  `ukit memory v2` ops; legacy `.ukit/storage/memory/` layout and all
  `ukit memory *` subcommands stay compatible.
- Code Intelligence Plane: `compileContext` → Context Packet v1 with
  peek→expand→read levels and token budgets; Task Router v1; freshness
  identity (`HEAD + overlay + config`) with incremental dirty-gated reuse
  and per-branch snapshots; hybrid retriever (exact + symbol + BM25 + RRF
  rerank); `impact.js` multi-hop impact sets; post-edit `invalidation.js`
  dirty-set and `diagnostics.js` feeding packet `next_actions`;
  `TypeScriptSemanticProvider` (optional `typescript` import — no new deps,
  degrade-safe).
- CLI: `ukit code peek|search|context|impact` (`--depth`, `--diagnostics`),
  `ukit index status|doctor`, `ukit doctor --docs` (doc-contract checks).
- Docs governance: `docContracts.js` validator (links/stale-version/
  render-vars/commands/budgets/registry/templates/dead-docs/archive-suggestions),
  `context_layers` + `docs=` route segment, host capability matrix, BUG docs
  consolidated into `docs/BUG_INDEX.md`, PROMPT_CACHING canonical/vendor split,
  `templates/instructions/core.md` 210→157 lines.
- Benchmarks: `scripts/bench/runGold.mjs` scorecard + `--json` export.

## 2.6.7 - 2026-09-19

Canonical-instructions release — second roadmap slice (cycle C25,
DOC-101..107). Root instruction files are now generated from a single
canonical source; shipped contracts shrink ~25%; no runtime behavior
changes to install/update/uninstall flows.

- **DOC-102 — deterministic core/overlay renderer**: new
  `templates/instructions/` sources (`core.md` + host overlays +
  `layout.yaml`) rendered by `src/render/instructionRenderer.js` into
  `templates/CLAUDE.md`, `templates/AGENTS.md`, `templates/.omp/RULES.md`
  (plus repo roots). `yarn docs:render` regenerates; `yarn docs:render:check`
  fails CI on drift. Byte-stable, duplicate-heading and unreferenced-section
  errors enforced.
- **DOC-101 — rule IDs + markers**: `manifests/instructionRules.yaml`
  declares 48 rule IDs (kind/anchor/marker_in); `<!-- RULE: ID -->` markers
  embedded in the 4 marker-bearing artifacts; `instructionRules.test.js`
  validates schema, marker coverage, and anchor presence.
- **DOC-103 — parity → semantic tests**: `contextDocsParity.test.js`
  rewritten to generated-artifact checks (drift, rule coverage, overlay
  heading allowlists, Release Policy boundary) + mutation tests that fail
  on dropped/duplicate critical rules; shared helpers in
  `tests/consistency/helpers/semanticParity.js`.
- **DOC-104 — root contract shrink ≥25%**: `templates/CLAUDE.md` 288→214
  lines, `templates/AGENTS.md` 305→229 (all critical rule markers + anchors
  preserved). Internal-orchestration detail moved to new shipped doc
  `templates/docs/UKIT_INTERNALS.md` (manifest item `docs-ukit-internals`);
  baselines recorded in `docs/_baseline/root-instruction-lines.txt`.
- **DOC-105 — WORKLOG rotation + MEMORY cleanup**: live worklog ≤500 lines,
  rotated entries preserved in `docs/WORKLOG_ARCHIVE.md` (regression-tested);
  MEMORY.md trimmed to durable protocol/decisions/constraints (≤200).
- **DOC-106 — PROJECT_IMPORTANT_SPEC archived**: shrunk to a decision
  record; full body at `docs/archive/specs/PROJECT_IMPORTANT_SPEC.md`;
  `docArchiveLinks.test.js` guards link integrity.
- **DOC-107 — user-first README**: rewritten around `ukit install` +
  natural-language flow (115 lines); maintainer detail moved to linked docs.

## 2.6.6 - 2026-09-19

Documentation-hardening release — first slice of the
DOCUMENTATION_IMPROVEMENT_ROADMAP (cycle C24, DOC-001..006). No runtime
behavior changes: new manifest, new test lanes, doc cleanup, and a shipped
registry the remaining roadmap items build on.

- **DOC-001 — documentation ownership/source registry**: new
  `manifests/documentation.yaml` classifies every active/template/adapter
  documentation surface (owner, source_of_truth, merge_strategy, budget);
  `tests/consistency/docRegistry.test.js` enforces schema, coverage,
  manifest-skip consistency, and `error`-level budgets.
- **DOC-002 — cross-agent benchmark corpus**: spec + fixtures at
  `tests/fixtures/doc-benchmark/` (corpus index, 4 host files, 9+ task files);
  `tests/benchmarks/docBenchmarkCorpus.test.js` validates structure and
  registry cross-references. Host execution deferred — every host recorded
  `untested` (roadmap-permitted).
- **DOC-003 — artifact reference-integrity checks**:
  `tests/integration/artifactReferenceIntegrity.test.js` fails when a shipped
  instruction/skill doc references an internal command/file that does not
  resolve into the `npm pack` artifact (or the declared runtime-generated
  allowlist); wired into `yarn test:artifact`.
- **DOC-004 — owner-file preservation lifecycle tests**:
  `tests/integration/ownerPreservation.test.js` proves install/update/uninstall
  preserve exact bytes and symlink posture of every registry
  `merge_strategy: skip` file, including BOM/CRLF and absent-seed cases.
- **DOC-005 — STATUS.md live snapshot**: `docs/STATUS.md` shrunk to a ≤150-line
  live snapshot; historical body preserved verbatim at
  `docs/archive/status/STATUS-2026-09-19.md` with two-way links; registry
  budget for STATUS.md flipped to `error`.
- **DOC-006 — adapter stale-version cleanup**: zero stale `vX.Y.Z` literals on
  adapter doc surfaces (`templates/.codex/README.md`, `.codex/README.md`,
  `templates/ukit/README.md`, `.ukit/README.md`); Codex-specific mechanics
  retained; `tests/consistency/staleVersionProse.test.js` enforces.

## 2.6.5 - 2026-09-19

Stability release — third full audit pass on the 2.6.4 base (cycle C23). 15
confirmed hang / freeze / silent-idle / silent-hook defects fixed with root
causes (full register: `docs/AI_HANDOFF/BUGS-2.6.5.md`). Headline: the
cycle-lockout mechanism observed live — stall-breaker streak erased on every
Stop (BUG-C23-08) — is fixed, plus every blocking/degrading hook exit now
announces on stdout per the §8 contract.

- **Handoff stall-breaker streak erased every Stop (BUG-C23-08)**: the
  stop-coordinator dedupe write dropped the `handoff` streak slot, so a wedged
  RUN.md blocked forever; the merge now preserves the slot.
- **Silent non-zero hook failures (BUG-C23-01, -03, -07)**: stderr-only crash
  reasons in `output-compression`/`reinject-context`/`post-edit-verify`/
  `stale-spec-check` + safe-patch exit-2 blocks + skill-router/vision-router/
  task-watchdog crash paths now emit a stdout `systemMessage` before exit —
  stderr reaches the model, not reliably the user.
- **Lost/silent deadline emissions (BUG-C23-02, -04)**: compact-threshold's
  same-tick `stdout.write` + `process.exit(0)` discarded the announce on pipes
  (now `writeSync(1)`); deadline-expiry `exit 0` in four called `.mjs` modules
  and `handoff-resume.sh` now announces the abandoned work.
- **Fail-open/crash-posture defects (BUG-C23-05, -06)**: context-hardcap-gate's
  internal-error catch now announces its fail-open degrade on stdout;
  completion-gate's stop-coordinator spawn is deadline-bounded with forced
  kill routed to the crash-streak path.
- **Silent data loss + hot-path waste (BUG-C23-09, -10, -13, -15)**:
  compact-threshold double capacity read collapsed to one; sweep failures
  announce (bounded) instead of `.catch(() => {})` swallow; unguarded `main()`
  no longer runs on `import()`; route-audit merges stage to an append-only
  sidecar with a locked + exit fold instead of silently dropping entries.
- **Unbounded growth + unbounded stalls (BUG-C23-11, -12, -14)**: memory
  project archives capped; `permission-audit.log` rotates inside the prune
  pass; `bin/ukit` runCli got an overall deadline watchdog.

Regression gate: 138 files / 2360 tests green, liveness 120/120, §8 sweep
clean, template↔installed parity byte-identical, async-caller census clean,
all 25 C22 verdicts re-confirmed.

## 2.6.4 - 2026-09-19

Stability release — second full audit pass on the 2.6.3 base (cycle C22). 25
confirmed hang / freeze / silent-idle / silent-hook defects fixed with root causes
(full register: `docs/AI_HANDOFF/BUGS-2.6.4.md`), including the two carried C21
residual lineages: **R1** (sync fs inside the hardcap-gate deadline → BUG-C22-01)
and **R2** (sync fs inside handoff-resume deadline → BUG-C22-02).

- **Stalled-mount freeze in the compact/hardcap chain (R1, BUG-C22-01)**: the entire
  compact-threshold fs path (`readNegotiatedCapacity`, `buildCompactThresholds`,
  `resolveCompactPhase`, `buildCompactPressureState`, pressure registration, compact
  plan) converted to async `fsp`; every caller in hooks, `src/core/compact`, and
  `src/core/status.js` now awaits; `isDirectRun` in `execution-ledger.mjs` /
  `stop-coordinator.mjs` guards `realpathSync` behind a basename check so module
  import no longer does sync fs on the deadline path.
- **handoff-resume sync fs inside its deadline (R2, BUG-C22-02)** plus the same
  sync-fs-under-deadline class in `reset-compact-pressure` (BUG-C22-03),
  `auto-prune-bash` (BUG-C22-04) and `auto-allow-bash` (BUG-C22-06) — sync calls
  inside armed unref'd hook deadlines parked the event loop so the deadline itself
  could never fire.
- **Stop-gate crash → block-forever (BUG-C22-05)**: a `completion-gate` coordinator
  crash used to produce an unconditional `decision:block` on every subsequent stop.
  New crash-streak breaker (`.ukit/storage/cache/completion-gate-crash.streak`,
  byte-append counter, cap `handoff.fullstack.stopGateMaxCrashStreaks` default 3)
  fails closed up to the cap then releases *loud*; omp bridge got the identical
  try/catch + streak parity.
- **Silent `exit 0` / `exit(0)` clusters now announce (§8 contract)**: missing-script
  silent exits in 4 hooks (BUG-C22-07), deadline-expiry silent exits on 3 gated
  hooks plus the hardcap-gate sites (BUG-C22-08), and `verification-guard`
  stderr-only catch-all (BUG-C22-09) all emit the fail-open §8 JSON + stderr
  announcement instead of going quiet.
- **Unbounded spawned children get self-deadlines**: `compact-threshold.mjs`
  `runCli` (BUG-C22-15, `UKIT_COMPACT_CLI_DEADLINE_MS` default 4s — bounds the
  skill-router spawn too), `verify-release.mjs` spawn watchdog + tree-kill
  (BUG-C22-20), `parallel-agents.mjs` per-level `UKIT_BENCH_LEVEL_TIMEOUT_MS`
  30 min deadline with detached process-group SIGKILL (BUG-C22-21).
- **`withFileLock` busy-spin on persistent stat errors (BUG-C22-16 runtime twin /
  BUG-C22-17 core twin)**: a stat error inside the retry loop skipped both the
  `maxWaitMs` check and the backoff sleep → tight spin for the process lifetime.
  The budget check now lives inside the catch path in both copies.
- **Sweep caps that could never fire (BUG-C22-10/11/12/13)**: tee sweep,
  hook-telemetry sweep, exec-ledger sweep and omp hook-errors sweep computed the
  overflow from the scanned *sample* instead of the eligible count, so configured
  max-file caps (e.g. `TEE_MAX_FILES=500`) were unreachable.
- **Vision receipts eaten / orphaned (BUG-C22-14/18)**: the vision marker-dir sweep
  deleted `analyzed-*` receipts early → vision gate re-fired on every image; legacy
  top-level `vision/analyzed-*.json` orphans had no pruner at all. Both prunes are
  now TTL-coordinated with `isAlreadyAnalyzed`.
- **Unbounded `.bak` backup writer (BUG-C22-19)**: `.claude/ukit/.ukit/backups/`
  had no pruner; `pruneOldBackups` is now bounded.
- **Registered timeout < internal worst case (BUG-C22-22/23/24/25)**:
  `auto-allow-bash` 12→15s (internal worst 13s), `skill-router` 8→20s (worst
  ~18s), `stale-spec-guard` 8→11s, and omp chain child budget 4000→12000ms with
  ceiling 16000→52000ms — a hook can no longer be killed mid-work by a budget
  smaller than its own declared worst case.

Full fixed-bug enumeration (register `docs/AI_HANDOFF/BUGS-2.6.4.md`, all rows
`verified`):

- BUG-C22-01 (R1) — sync fs inside hardcap-gate deadline (compact-threshold + execution-ledger)
- BUG-C22-02 (R2) — sync fs inside handoff-resume deadline
- BUG-C22-03 — reset-compact-pressure: swallow-all + sync fs inside deadline
- BUG-C22-04 — auto-prune-bash: invisible prune failure + sync fs inside deadline
- BUG-C22-05 — completion-gate: persistent coordinator crash → block-forever (crash-streak breaker)
- BUG-C22-06 — auto-allow-bash: sync fs inside deadline
- BUG-C22-07 — missing-script silent `exit 0` cluster (4 hooks)
- BUG-C22-08 — deadline-expiry silent `exit(0)` on gated hooks (+ hardcap sites)
- BUG-C22-09 — verification-guard catch-all degrade on stderr only
- BUG-C22-10 — tee sweep count cap unreachable (`TEE_MAX_FILES=500` never enforced)
- BUG-C22-11 — hook-telemetry sweep count cap unreachable
- BUG-C22-12 — exec-ledger sweep count cap unreachable
- BUG-C22-13 — omp hook-errors sweep count cap unreachable
- BUG-C22-14 — vision marker-dir sweep deletes `analyzed-*` receipts → vision gate re-fires
- BUG-C22-15 — skill-router spawns `node compact-threshold.mjs prompt` unbounded (CLI self-deadline)
- BUG-C22-16 — `withFileLock` busy-spin, runtime twin (token-utils.mjs)
- BUG-C22-17 — `withFileLock` busy-spin, core twin (fileOps.js)
- BUG-C22-18 — legacy top-level `vision/analyzed-*.json` orphans never pruned
- BUG-C22-19 — `.claude/ukit/.ukit/backups/` `.bak` writer had no pruner
- BUG-C22-20 — `verify-release.mjs` spawns with no timeout (watchdog + tree-kill)
- BUG-C22-21 — `parallel-agents.mjs` N children, no timeout, partial-settle hang
- BUG-C22-22 — auto-allow-bash registered timeout < internal worst case (12→15s)
- BUG-C22-23 — skill-router registered timeout < internal worst case (8→20s)
- BUG-C22-24 — stale-spec-guard registered timeout zero margin (8→11s)
- BUG-C22-25 — omp chain child budget < every staged hook's worst case (4000→12000ms, ceiling 16000→52000ms)

## 2.6.3 - 2026-09-18

- **Informational side-questions no longer self-block at the Stop gate.** A no-route
  question ("còn task nào dang dở không", "is anything left?") carries the previous
  prompt's `routeSummary` + completion contract forward by design — but the prompt
  re-key also empties the effective ledger, so the gate unconditionally demanded
  write+verification evidence that a text answer can never produce. `evaluateCompletion`
  now releases silently when the turn is informational (routed `executionMode` or the
  no-route branch's `routingContext.executionMode` marker). The carried contract stays
  on disk, so real work after the question is still gated. One fix covers Claude Code
  and omp (shared `execution-ledger.mjs`). 3 regression tests.

## 2.6.2 - 2026-09-18

Stability release — 17 confirmed hang / silent-idle / silent-hook defects fixed with
root causes (full register: `docs/AI_HANDOFF/BUGS-2.6.2.md`), focused on the "system
goes quiet and does nothing" failure class.

- **No more silent degraded input (§8 contract, BUG-C21-01/02/03)**: every hook that
  stages stdin now *announces* when staging fails, stalls, or refuses — fail-closed
  hooks (`block-dangerous`, `protect-files`, `context-hardcap-gate`,
  `sensitive-data-guard`) emit an `ask`/`systemMessage` JSON + stderr `BLOCKED` +
  `exit 2`; advisory hooks emit a `systemMessage` + `exit 0`. The old bounded-cut
  silently truncated and proceeded. `sensitive-data-guard` now also fails closed
  (exit 2) on any non-refusal staging failure and mirrors its deadline block to
  stderr so the reason survives `process.exit` truncation.
- **Sync-fs defeats inside self-deadlines removed (BUG-C21-04)**: the
  deadline-guarded node blocks in `context-window-guard.sh` and
  `context-hardcap-gate.sh` no longer call synchronous `fs.*Sync` inside the kill
  window — a stalled `.ukit` mount can no longer freeze the gate so the unref'd
  deadline can never fire. (Residual call-frame past the grant boundary recorded
  as BUG-C21-R1/R2 for the next cycle.)
- **Host timeouts now cover internal budgets (BUG-C21-05)**: every hook registered
  in `settings.json` gets `timeout ≥ stage bound + node deadline + margin`; the
  regression test iterates *all* registered hooks instead of a hand-picked list,
  and four under-budgeted hooks (`auto-allow-bash`, `vision-router`,
  `auto-prune-bash`, `reset-compact-pressure`) were raised to 12s.
- **Missing `await` in skill-router (review major)**: an un-awaited async context
  snapshot could leave the router writing a stale/partial decision silently.
- **CLI hangs eliminated (BUG-C21-12/13)**: `ukit update`/`install` `spawnSync`
  calls now carry timeouts with `killSignal: 'SIGKILL'` (SIGTERM alone keeps
  waiting on signal-resistant children); a wedged `npm root -g` now reports
  `global-root-query-timeout` instead of hanging forever. `promptYesNo` resolves
  on stdin EOF / `ERR_USE_AFTER_CLOSE` instead of hanging or crashing.
- **Unbounded growth bounded (BUG-C21-07/09/10/11)**: `tee/` cache, hook-errors
  jsonl, hook-latency and exec-ledger session files now have count caps; the
  ledger protects receipt files (`.journal`, `.quarantine`, gate crash counter)
  from count-cap eviction, and the overflow basis uses `entries.length`
  (post-filter) everywhere.
- **Handoff machinery (BUG-C21-15)**: all four `RUN.md` `Phase:` consumers treat
  `done`/`blocked` as terminal — dead runs no longer nag forever.
- **Wiring/parity (BUG-C21-06/08/14/16/17)**: stale-spec-guard deadline exits
  distinguish "stall" from "match"; `provision-worktree` spawnSync calls carry
  timeouts; `task-budget-validator.mjs` is manifest-covered so the documented
  command works on fresh installs; `verification-guard.sh` is actually registered
  on PreToolUse Bash; shipped `config.json` regained `codex-context-budget` and a
  parity test now guards every array field under `subagents`.


## 2.6.0 - 2026-09-18

handoff-fullstack v2 — autonomous create→implement→review loop that runs to 100%
completion of all unfinished work, with a mandatory detailed SPEC gate.

- **Never-stall Stop gate**: `stop-coordinator.mjs` gained a `handoff-cursor` lane that
  reads `docs/AI_HANDOFF/RUN.md` and blocks stop while `Phase:` is not `done`/`blocked`,
  carrying the cursor's `Next:` step. Liveness breaker releases after
  `handoff.fullstack.stopGateMaxStalledBlocks` (default 12) un-advancing blocks; the lane
  is advisory-on-failure and `stopGateEnabled` disables it. This fixes the observed
  stall where runs went idle after a recap.
- **Mandatory SPEC.md**: `handoff-create` now writes `docs/AI_HANDOFF/SPEC.md` — a
  15-section template (FRs with Given/When/Then, fullstack scope, data model, API
  contract, test matrix, acceptance criteria, migration, chosen defaults) — before task
  files. Tasks carry `Spec references`; `handoff-model-guard.sh` hard-blocks fresh task
  creation without a filled SPEC (`handoff.fullstack.specRequired=false` bypasses).
- **Autonomous loop contract**: only `HANDOFF FULLSTACK COMPLETE` / `HANDOFF FULLSTACK
  BLOCKED` may end a run; `CHECKPOINT — WORK CONTINUING` replaces bare recaps. Phase 0
  sweeps INDEX, task files, HISTORY/archive, `docs/TASKS.md` Ready-for-AI, and
  uncommitted WIP. Stuck tasks recover via `cancelled_superseded` + `TASK-xxx-R<n>`
  replacement tasks. `idleWatchdogMin` (default 5) scheduled wakeups keep the loop
  alive off-Claude-Code; `quietScansRequired` (default 2) guards completion; Phase F
  runs docs sync → `archive/cycle-NN/` → `Phase: done` → marker report.
- **Agent + command wiring**: `handoff-planner` gained legacy-sweep and SPEC-authoring
  phases; `code-reviewer` reviews SPEC+PLAN against a 7-point spec quality gate;
  `feature-implementer` treats `Spec references` as outranking task-file wording;
  `handoff-implement`/`handoff-review` codify spec-is-the-contract and `-R<n>`
  recovery. `handoff-clear` archives SPEC and must close RUN.md; `handoff-status`
  reports run phase + spec presence.
- **Config**: `handoff.fullstack.*` keys (`stopGateEnabled`, `stopGateMaxStalledBlocks`,
  `quietScansRequired`, `idleWatchdogMin`, `autoArchive`, `specRequired`) with `_help`
  notes, in both config trees.

## 2.5.1 - 2026-09-18

Post-release fixes from C20 reviewer advisories.

- **`projectImportant` symlink fallback**: the odd-open-error fallback imported
  `stat` as `lstat`, which follows symlinks — a broken symlink degraded to `missing`
  and a symlink-to-file to `unreadable` instead of the correct `unsafe-type`
  (spec §6.1). Now uses real `lstat`; fixed in `src/core/projectImportant.js` and both
  installed-runtime mirrors (parity-locked).
- **`inspectProjectImportant` guard**: a non-string `projectRoot` threw `TypeError`
  before the try block instead of degrading to `unreadable`, violating the
  "no documented entry point throws" contract. Guard added (src + mirrors).
- **Uninstall backup exhaustion surfaced**: when all 101 backup-name candidates are
  occupied, `PROJECT_IMPORTANT.md` was silently preserved without a backup. Now emits
  a `backupWarnings` line telling the user to free a slot and rerun.
- **Test tightening**: the packed-install smoke now asserts `project-important.sh`
  occupies SessionStart index 0 (spec: must run first); corrected a stale "~5%
  headroom" comment on the unpacked-size ceiling.

## 2.5.0 - 2026-09-18

C20 feature release (14 handoff tasks + 3-lane review): project-owner instructions via a
seeded root `PROJECT_IMPORTANT.md`, delivered once per context epoch on every supported
host.

- **`PROJECT_IMPORTANT.md` seed-once ownership**: `ukit install` creates the file only
  when missing (`mergeStrategy: skip`, exclusive `'wx'` create, `lstat`-based existence);
  it is never rewritten, merged, chmodded, tracked in `install.json.files`, or deleted —
  reinstalls preserve it byte-for-byte, and delete + reinstall re-seeds.
- **Once-per-epoch injection**: Claude Code `SessionStart` (including
  `source:'compact'` post-compact) and omp `session_start`/`session_compact` (steer only
  — exactly one copy per epoch) render the file into advisory context; Codex and OpenCode
  get a static read-the-file pointer in `AGENTS.md` (pointer, not runtime delivery).
- **Bounded deterministic render** (`src/core/projectImportant.js` + installed-runtime
  mirror): 6,000-Unicode-code-point limit with an explicit oversized warning, strict
  UTF-8 decode (malformed input is never injected), BOM excluded from count and body,
  `O_NOFOLLOW`/`O_NONBLOCK` open so symlinks/FIFOs/devices are never followed or hung on,
  and a byte-identical envelope (no volatile metadata) for identical input.
- **Fail-closed secret gate** (`src/core/sensitiveValueScanner.js`): the exact body to
  be injected is scanned for high-confidence secret shapes; blocks report labels only —
  never a value, excerpt, or hash.
- **Uninstall backup**: `ukit uninstall` backs the file up to a sibling
  `PROJECT_IMPORTANT.md.ukit-backup[.n]` at project root (`COPYFILE_EXCL`, bounded suffix
  walk, byte-identical reuse, dry-run plans only) and aborts before any managed deletion
  if the backup cannot be made.
- **Honest-status surface**: `ukit status`/`ukit doctor` report per-check remediation
  classes (`owner-action`/`install-repairable`/`advisory-host-limit`) and label local
  prompt-cache stats as `Local p-cache` — provider telemetry is reported `unknown`, never
  zero.

## 2.4.3 - 2026-09-18

C19 liveness-hardening release (23 handoff tasks): a full sweep of the shipped hook and
runtime surface against the freeze/stall/orphan classes behind the recurring "session
stands still mid-turn" reports, plus the regression instruments that keep them closed.

- **Bounded hook stdin staging (H01)**: `hook-input.sh`/`hook-input.mjs` runtime helpers
  plus bounded-staging fallback blocks in all 16 hook wrapper templates — a producer that
  never closes the pipe can no longer hold a hook open (SIGKILL at the staging bound).
- **Deadline-aware hot-hook filesystem work**: hook runtime modules self-arm on
  `UKIT_HOOK_DEADLINE_MS` so a wedged read or lock wait exits inside the hook budget
  instead of orphaning a node child.
- **Process-tree + lock containment**: bounded process-tree kill when a descendant escapes
  its group, atomic quarantine of validated stale lock generations, owner-stamp failure
  no longer runs the callback under an ownerless lock, and deep-freeze + containment
  fail-closed for discovery snapshot reuse.
- **Liveness suite + classifier**: `src/diagnostics/classifyHang.js`, `tests/liveness/`,
  and the `test:liveness` script — evidence-only hang classification (an external signal
  is not a TERM→KILL leak) with regression scenarios pinned in tests.
- **Execution-ledger hardening**: bounded route-scoped ledger journal, overflow guard on
  drain commits, journal-local locking, and the Stop coordinator
  (`stop-coordinator.mjs`) with its extracted watchdog path.
- **Runtime shipping fix**: the install pipeline ships every packaged
  `.claude/ukit/runtime` module via the `ukit-runtime-scripts` directory item (TASK-035),
  closing the class where a new runtime module shipped to npm but never installed.

## 2.4.2 - 2026-09-16

Fix: the gateway resilience posture disabled the only recovery path a buffering gateway
leaves open — the direct client-side cause of the recurring "session stands still mid-turn
until the user interrupts and re-prompts" freeze. Live probes of the stall-class gateway on
2026-09-16 proved the full chain: the gateway still buffers entire streams (a 16-token
probe returned 23 SSE events in ONE body read), so a long generation is silent until it
finishes; the non-streaming route is healthy (HTTP 200 + valid Anthropic Message); and the
managed env shipped since 2.3.16 kept the non-streaming fallback DISABLED with a 10-minute
stream-idle watchdog — meaning the client sat in dead air and, on abort, had no recovery
path at all. The managed posture now flips to fail-fast-and-recover.

- **Posture flip** (`src/core/gatewayResilienceEnv.js`): `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK`
  managed default `'1'` → `'0'` (fallback stays enabled — on a buffering gateway a
  non-streaming POST is the one request shape without an idle watchdog), and
  `CLAUDE_STREAM_IDLE_TIMEOUT_MS` `'600000'` → `'120000'` (a silent stream aborts after
  2 minutes and recovers via the healthy non-streaming route instead of hanging for 10).
  Values equal to the previously shipped defaults are UKit's own earlier writes and are
  migrated on the next `ukit install` (new `GATEWAY_RESILIENCE_ENV_LEGACY_DEFAULTS` map +
  `migrated` report field, backup written as usual); genuinely user-tuned values are still
  never touched.
- **Probe misdiagnosis fixed** (`src/core/gatewayProbe.js`): the probe 404'd healthy
  alias-based gateways because it POSTed the built-in default `claude-sonnet-4-5`, which is
  not provisioned there ("No active credentials for provider: claude", `model_not_found`,
  reproduced live) while real sessions run on the `ANTHROPIC_DEFAULT_*_MODEL` lane aliases.
  The probe now resolves `ANTHROPIC_MODEL` → `ANTHROPIC_DEFAULT_OPUS/SONNET/HAIKU_MODEL`
  before the built-in default and reports the probed model. `anthropic-version` is now sent
  for the Bearer scheme too (live-verified accepted), and the API key is resolved through
  the same 3-tier order as the base URL (env → project settings → home settings) so plain
  terminals no longer probe keyless (`resolveGatewayApiKey`).
- **request-id re-classified** (same file, `docs/GATEWAY.md` §3): a missing `request-id`
  on an HTTP 200 + valid Anthropic Message is an advisory hint, not a FAIL — the real
  gateway ships no request-id even on healthy responses and sessions complete fine. The
  Message-shape hard gate still catches the 888-byte error-envelope class from 2.3.16.
- **Docs**: `docs/GATEWAY.md` intro/§1/§2/§3/§4/§5 updated for the fail-fast posture,
  the 2026-09-16 buffering reconfirmation, the legacy-value migration, and the probe's
  alias-model + key resolution.
- **Verification**: focused suites green (gatewayProbe 14, gatewayResilienceEnv 23,
  packageVersion 3); full `yarn test` green; live re-probe after the fix reports the alias
  model, a healthy non-streaming route, and the still-present buffering signature.
- **Orphan-leak class closed for the remaining hooks (2.4.1 follow-up)**: the 2.4.1 watchdog
  shipped in exactly one hook (`skill-router.sh`); the other 18 node-spawning hooks could still
  orphan a node grandchild to launchd when their work hung (wedged import, stalled mount — this
  repo lives on an external volume). Every remaining hook now arms the same wall-clock
  self-deadline: inline heredoc/`node -e` blocks carry
  `setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref()` directly, wrapper hooks pass
  `UKIT_HOOK_DEADLINE_MS` (default 3000 ms) and their runtime scripts (`execution-ledger`,
  `output-compression`, `reinject-context`, `post-edit-verify`, `pre-edit-backup`,
  `stale-spec-check`) self-exit only when that env var is present, so CLI usage is never
  self-killed. Lock-mutation blocks with a 5000 ms bounded wait (auto-allow-bash,
  auto-prune-bash, reset-compact-pressure) use an 8000 ms deadline so the watchdog can never
  fire while the mutation is legally waiting for the lock.
  `tests/consistency/hookWatchdogCoverage.test.js` enforces the coverage for every future hook.
- **Bounded stdin transport for the hook chain (C19 wave 1, H01)**: hook payloads no longer
  materialize unbounded in a shell variable or the exec environment — the exec-env path that
  made large PreToolUse payloads fail `exec` outright (E2BIG) on macOS. New
  `templates/.claude/ukit/runtime/hook-input.sh` (`ukit_stage_hook_input` via `mktemp` +
  byte-capped `head`, drained producer, overflow policies `truncate`/`temp-file`/`refuse`)
  and `hook-input.mjs` (streaming reader + CLI) stage every payload to a bounded temp file;
  all 16 node-spawning wrapper hooks now pass `INPUT_FILE`, never the payload, with a
  bounded inline fallback when the helper is absent. Sensitive-data-guard overflow is
  fail-closed (`refuse`, silent exit 2); 32 MiB receipts verified < 10 s.

- Machine-envelope lane in the sensitive-data gate: harness-injected notifications (task-notification / system-reminder / cross-session-message tags) now deliver with a redacted labels/counts advisory instead of being blocked when they quote secret-shaped test fixtures — ends the silent "Waiting for N background agents" stall. User-typed prompts, file/grep/bash channels, allowlist and overflow-refuse posture unchanged (fail-closed, default-ON, never echoes values).

## 2.4.1 - 2026-09-14

Fix: the skill-router hook could hang the session and leak an orphaned process. `skill-router.sh`
runs on the `UserPromptSubmit`/`PreToolUse` hot path. Unlike its sibling hooks
(`task-watchdog.sh`, `handoff-resume.sh`), its node heredoc had no self-deadline watchdog: when
indexed-context resolution hung (a wedged import, a stalled mount), the host killed only the bash
wrapper with the node grandchild reparented to launchd and spinning forever — one orphan per run,
hundreds accumulated over days, adding sustained RSS pressure that presented as UKit freezing with
no message. The hook now arms the same wall-clock watchdog its siblings carry
(`setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref()`, default 3000 ms, overridable via
`UKIT_HOOK_DEADLINE_MS`), so a hang can never outlive the hook. Early exit only drops the routing
hint — the same posture as a cache miss, and advisory-only as the hook already is. Applied
byte-identically to the live and shipped (template) copies.

## 2.4.0 - 2026-09-14

Solution-discipline wording + offline instruments. This release is **additive**: it changes
instruction text that is already loaded in daily sessions and adds offline test instruments
under `tests/`, which the published tarball does not ship. It changes no runtime, config,
route, hook, or gateway behaviour, and it removes no existing behaviour.

- **Solution ladder + carve-outs in the delivery lane.** `templates/.claude/skills/delivery/SKILL.md`
  (and its active mirror) now carry the canonical ladder: choose the smallest solution that fully
  meets the stated requirements and project conventions; prefer reuse of an equivalent codebase
  helper, then the standard library / native API / an already-installed dependency, and treat new
  custom code or a new dependency as the last resort. The carve-out is explicit: never drop
  validation, security, accessibility, error handling, compatibility, or required tests to reduce
  code, and never ship a weaker version and ask. The delivery "Tier 2 — Structure Scan" step now
  prefers the project index/resolver and falls back to raw Glob/Grep only when the index is stale,
  missing, or returns no match — understanding source before editing is never skipped.
- **Feature-implementer ladder (Claude Code + omp).** `templates/.claude/agents/feature-implementer.md`,
  its active byte-twin, and `templates/.omp/agents/feature-implementer.md` gain the same ladder plus
  a guard reminder that fewer lines are not a reason to drop a guard. The daily-mode test rule is
  left verbatim: the ladder must not become an excuse to cut tests.
- **Reviewer rubric (Claude Code + omp).** The `code-reviewer` copies gain 5 evidence-first
  solution-fit questions (duplicate semantics / standard library suffices / guard-dropping
  simplification / shared root cause / speculative abstraction) and a rule that says
  **never grade brevity or line count as a quality win**. The sidecar diff lane stays
  non-blocking with no auto-delete; verdict and model-isolation contracts are unchanged.
- **Offline instruments (not shipped).** A pure metric protocol
  (`tests/benchmarks/solution-discipline/protocol.mjs`), four acceptance fixtures under
  `tests/fixtures/solution-discipline/` (F01 reuse-helper, F06 trust-boundary, F09 keep-failure-path,
  F11 required-interface) with good/bad reference solutions, and a host driver core exercised through
  fake hosts (nonzero exit, timeout, malformed events, duplicate usage, missing terminal event).
  These live under `tests/`, which `package.json.files` does not publish, so they stay out of the
  tarball by construction; the release check confirms the packed file list contains no `tests/` path.
- **Deferred, with reasons.** The paid pilot (roadmap PT-06) and confirmatory benchmark (PT-09) are
  deferred: no spending cap is approved and no billable model call was made this cycle. The runtime
  lifecycle work (PT-07/PT-08 — shared renderer plus route/lifecycle/omp integration) is deferred
  because the evidence for instruction-only wording is sufficient to start and no runtime drift has
  been observed yet. The remaining fixtures and live-host probing are queued in
  `docs/AI_HANDOFF/PROPOSAL-C18-benchmark-fixtures.md` for the funded pilot cycle.
- **Evidence record.** The preflight inventory this release builds on is pinned in
  `docs/plans/ponytail-evidence.md` (revision pin, existing/proposed inventory, command map, blockers).
- **Truthfulness.** Savings are unverified until a paid benchmark pilot runs; no token/LOC reduction
  is claimed for this release.

## 2.3.24 - 2026-09-13

Post-2.3.23 routing and self-install audit. Two real defects fixed, plus the repo-local
Release Policy mirror restored and guarded.

- **`isInformationalPrompt` ported into the src canonical copy.** `src/index/taskRouting.js`
  was missing the informational-prompt guard that the shipped copies in
  `templates/.claude/ukit/index/route-task.mjs` and `templates/.claude/hooks/skill-router.sh`
  received in 2.2.14. The 2.3.22 `consultationOnlySignal` only catches question-shaped
  prompts (trailing `?`, a leading interrogative, or Vietnamese `…là gì / được không`), so a
  prompt with an **embedded** interrogative and no leading marker — `"please tell me what the
  auth module does"`, `"explain what files the installer writes"` — routed to `shared-edit`
  with a write+verification contract in src while the shipped templates routed it
  `informational`. That is exactly the fabricated-mutation-debt class 2.3.22 set out to fix,
  still live in the copy that drives `ukit index route`. The helper is now byte-equivalent
  across all three copies; implement/debug-worded questions still keep their lanes. Locked by
  a new `tests/index/taskRouting.test.js` regression (verified RED without the call site).
- **Self-install detection no longer misfires on a local install.** The 2.3.23 guard treated
  any `templates/` directory inside the install root as a self-install. A downstream project
  that installs UKit locally (`node_modules/@ngockhoale/ukit/templates`) therefore matched,
  and every `docs/` entry was downgraded to `skip` — so `ukit update` silently stopped
  refreshing that project's docs. `isSelfInstall` now requires the package root itself to be
  the project root (`<projectRoot>/templates` exactly) or the target `package.json` to name
  `@ngockhoale/ukit`. Locked by a new `buildPlan` regression for the `node_modules` shape
  (verified RED under the old containment test).
- **Release Policy mirror restored.** A `ukit install` run inside this repo (self-install)
  had overwritten root `CLAUDE.md`/`AGENTS.md` from `templates/`, wiping the repo-local
  Release Policy section that `docs/PROJECT.md` mandates at the top of both files. Restored
  from the byte-identical pre-wipe copy; a new `tests/consistency/configDocsSync.test.js`
  guard fails loudly if a future self-install wipes either copy again.
- **Verification.** `yarn test` 87 files / 1,553 tests green (also under `--sequence.shuffle`);
  `yarn release:verify` exit 0; artifact unpacked ceiling raised once to 5,960,000 with
  rationale in `tests/integration/packageArtifact.test.js`.

## 2.3.23 - 2026-09-13

Self-install no longer clobbers UKit's own canonical docs. Running `ukit install` inside the UKit
source repository (e.g. the global CLI invoked from the repo) overwrote `docs/PROMPT_CACHING.md` —
the canonical 368-line ruleset — with the distilled 127-line copy shipped under `templates/docs/`,
because the manifest item is `overwrite_with_backup` and self-install went undetected.

- **Self-install detection.** `buildInstallPlan` now recognizes an install targeting the UKit repo
  by two independent signals: the templates resolving inside the install target (the repo has a
  `templates/` directory, the global CLI does not), or the target `package.json` naming
  `@ngockhoale/ukit`. This covers the common case where the global CLI runs inside the repo, which
  the path-containment check alone misses.
- **Docs downgraded to seed-only.** On a detected self-install, every `overwrite_with_backup`
  entry whose target lives under `docs/` is downgraded to `skip`: a missing doc is seeded, but an
  existing canonical doc is never overwritten. Downstream projects are unaffected — their docs
  refresh on `ukit update` as before.
- **Verification.** New `buildInstallPlan` regressions cover the containment signal, the
  package-name signal, and the unchanged downstream path; the full suite stays green.

## 2.3.22 - 2026-09-13

Consultation-question routing fix — pure questions no longer fabricate mutation debt that the
completion gate then enforces against an answer turn. Observed live the same day: two Vietnamese
consultation questions (no English signal word, no target file) scored every candidate mode ≤ 0,
the mode ladder's upward bias resolved the find-cause/shared-edit tie to `shared-edit`, and the
gate blocked the answer turn six times ("missing write-evidence / verification-evidence") until
the continuation cap released it.

- **Consultation questions carry no completion contract.** A question-shaped prompt (trailing `?`,
  a leading English or ASCII-folded Vietnamese interrogative, or a `là gì / được không` tail) with
  no implement/review/debug/failure/impact signal and no target file routes `informational` — the
  same no-mutation-debt lane delivery-only requests already use. Applied to
  `src/index/taskRouting.js`, the standalone router `route-task.mjs`, and the hook-embedded
  routing copy in `skill-router.sh` (live twins byte-identical).
- **Leading interrogatives override action words.** The router's signal regexes are English-only,
  so Vietnamese how-questions mentioning an action ("Làm sao mà đo được khi tôi cài hệ thống
  này…?") kept a mutation contract. A leading interrogative (làm sao / thế nào / tại sao / phải
  làm gì / …) now marks the prompt consultative even when it contains implement verbs
  (sửa / thêm / cài / cài đặt / …) — asking HOW something is done is not ordering the action
  performed. Question-phrased edit orders ("bạn sửa giúp tôi… không?") keep their write contract.
- **Verification.** New routing regressions lock the two incident prompts to `informational` with
  empty contract evidence, and lock both guard directions (English signal-word questions and
  question-phrased Vietnamese edit orders stay in their lanes); full suite green.

## 2.3.21 - 2026-09-13

C16 release — the prompt-caching ruleset turns from research into shipped guidance, and the
prompt-assembly surfaces that inject into model context are made deterministic. No new commands
and no default runtime behavior changes: the tool-call policy ships as guidance only, pending the
A/B required before any behavior change.

- **Canonical prompt-caching ruleset (`docs/PROMPT_CACHING.md`, repo-local).** Distills the UNIC
  caching roadmap into CTX-01..10 (MUST), the SHOULD set, and the never-do list, with
  evidence-labeled vendor sections (Anthropic, OpenAI, DeepSeek, GLM, MiniMax) and an
  adopt/adapt/reject matrix. Upstream vendor docs are reference only — never UNIC guarantees
  (UNIC behavior is labeled `unknown`/`inferred`). Repo-local by design; not shipped.
- **Shipped caching guidance (`templates/docs/PROMPT_CACHING.md`).** The distilled CTX rules,
  never-do list, and short tool-call policy now ship with UKit installs through a new manifest
  item `docs-prompt-caching` (`mergeStrategy: overwrite_with_backup`, so `ukit update` refreshes
  it). `templates/CLAUDE.md` and `templates/AGENTS.md` gain a matching `## Prompt Caching`
  pointer section, and the repo-local `CLAUDE.md`/`AGENTS.md` carry a minimal pointer too.
- **Deterministic prompt assembly.** `templates/.claude/hooks/skill-router.sh` ordered
  model-visible memory-recall output by volatile `updatedAt` timestamps, so the same state could
  assemble different prompt bytes across runs and defeat prompt caching (CTX-01/CTX-04). Ordering
  is now a stable sort with a deterministic tiebreak and no volatile timestamps in model-visible
  output; the live `.claude/hooks/` twin is byte-identical. Locked by the new
  `tests/hooks/promptAssemblyDeterminism.test.js` plus an ordering regression in
  `tests/hooks/skillRouterHook.test.js`.

## 2.3.20 - 2026-09-13

C15 bug-fix release record — this release completes the silent-stop class on top of the
already-published 2.3.19 (published to npm 2026-09-13, registry verified, carrying the C14
valve removal); it adds no new features. npm is the distribution channel and `ukit update`
pulls from npm, so an install on 2.3.19 (or older) needs an update to receive these fixes.

- **`--evaluate-stop` never releases a routed stop silently.**
  `templates/.claude/ukit/runtime/execution-ledger.mjs` had a final dispatch with no `else`, so any
  evaluation result of `{continue:false, notify:false}` that was not `capped` wrote nothing at all
  — the Stop was allowed and the session idled with no visible reason. That default path is now a
  loud release: an invisible blocker and a route with empty/short completion evidence both emit a
  `systemMessage` naming the cause and how to resume, instead of silence. Malformed stdin no longer
  crashes the hook into a silent stderr exit — it blocks with the crash detail, bounded by a crash
  counter that loudly releases after the threshold and resets on a clean evaluate.
- **Fail-loud completion-gate wrappers.**
  `templates/.claude/hooks/completion-gate.sh` and `templates/.claude/hooks/record-execution.sh`
  exited 0 silently when the runtime script was missing or failed; both now emit a
  `systemMessage` naming the missing/failing runtime and the `ukit install` remedy.
- **omp reentrant stop gets the same never-silent contract as the CLI.**
  `templates/.omp/hooks/pre/ukit-bridge.js` released a reentrant stop with a non-blocking notice
  and no continuation; it now blocks with the actionable reason like any other stop, stays bounded
  by the ledger's continuation cap, and releases loudly at the cap.

## 2.3.19 - 2026-09-12

C14 bug-fix release record — one correctness fix is shipped; this release adds no new features.

- **Completion gate no longer silently releases a reentrant stop.** `templates/.claude/ukit/runtime/execution-ledger.mjs` (`--evaluate-stop`) had a `stop_hook_active` valve: when Claude Code re-fired `Stop` after the gate had already blocked once, the valve emitted only a `systemMessage` with no `decision` while completion evidence was still missing, so the turn ended and the session idled until the human typed "tiếp". The valve is removed — a reentrant stop is now evaluated like any other stop, blocking again with the actionable missing-evidence reason (produce the evidence or report a blocker), and the loop stays bounded by the existing visible continuation cap and the verification-loop blocker, so a finished task is never trapped.

## 2.3.18 - 2026-09-12

C13 bug-sweep release record — two wave-1 correctness fixes are shipped; this release adds no new features.

- **Task-budget validator heading and target-count fix.** `src/core/taskBudgetValidator.js` and the shipped twin `templates/.claude/ukit/index/task-budget-validator.mjs` now accept the template's `## Test Cases (REQUIRED — TDD)` heading without a false `missing-field` verdict and count only top-level `## Target Files` bullets, avoiding indented sub-bullet miscounts.
- **Task-progress guard multi-section fix.** `src/core/taskProgressGuard.js` now evaluates milestone entries across every `## Progress` section, so a fresh appended entry is not masked by an older first-section entry while malformed and drift checks remain active.

Verification: version pin and targeted regression suites pass; `yarn release:verify` is the closing release gate.

## 2.3.17 - 2026-09-12

Long-task resilience — a handoff run is now measured before planning, checkpointed during
execution, and auto-split on wall-clock overrun instead of silently wedging. Cycle C12 turns
three questions into enforced machinery: "is this task too big to hand to an executor?"
(answered with data before a task is ever marked `ready`), "did the executor actually record
where it last stood green?" (answered by a machine-checkable milestone protocol), and "what
happens when a task blows its time budget?" (answered by a watchdog that cuts the task in
half and keeps the pipeline moving). Also fixes a repo-level gitignore trap that could
silently swallow new template files.

- **Task-budget validator — `needs_breakdown` as data, not prose.** New
  `src/core/taskBudgetValidator.js` plus a behavior-identical shipped CLI twin at
  `templates/.claude/ukit/index/task-budget-validator.mjs` (self-contained, no `src/`
  dependency, so user installs get the same gate). Thresholds: `maxTargetFiles: 3`,
  `maxTestCases: 8`, `maxVerificationMinutes: 10`, with a table-driven verification-minutes
  estimator (`yarn test:release-core` = 3 min, `node scripts/release/verify-release.mjs` =
  2 min, `yarn vitest run` = 0.5 min per file argument, unknown commands flat 1 min) and an
  `investigate`+`first` prose rule for spike-vs-build splits. The `handoff-planner` agents
  (Claude Code + omp) run the twin on every candidate task and must mark over-budget
  `needs_breakdown` instead of shipping it as `ready`. Missing required sections emit
  `missing-field` reasons; the validator never throws and the CLI always exits 0 (advisory
  gate). TDD: 14/14 vitest cases + 4/4 ship-contract checks.
- **Executor milestone protocol.** Task executors now append `## Progress` entries in a
  fixed, parseable shape — `- <ISO-8601> · milestone: <name> · last-green: <what passed> ·
  files: <paths> · drift: none|<why>` — and both task templates gain a `- Size: S|M|L`
  line. New `src/core/taskProgressGuard.js` makes the entries machine-checkable, with the
  staleness boundary at exactly 2 × `milestoneIntervalMin` (inclusive = ok, beyond = stale).
  The feature-implementer agents (Claude Code + omp) and the `handoff-fullstack` command
  carry matching protocol text as byte-identical pairs. TDD: 6/6 unit cases + 4/4 protocol
  contract checks.
- **Wall-clock watchdog hook, `hardPolicy: "split"`.** New
  `templates/.claude/hooks/task-watchdog.sh` + `templates/.claude/ukit/runtime/
  task-watchdog.mjs`, wired through `.claude/settings.json` (Stop + PostToolUse Edit/Write,
  timeout 4) and `manifests/platform.full.yaml` (`hook-task-watchdog`). Budgets come from
  `handoff.taskBudgets`: S 8/15, M 15/30, L 25/45 soft/hard minutes, `milestoneIntervalMin:
  5` default, `hardPolicy` `"split"` (default) or `"pause"`. Soft overrun emits a visible
  "checkpoint a milestone now" advisory; hard overrun under split policy emits a Stop
  `decision=block` naming the follow-up `TASK-<id>-b` — blocking the stop IS the
  auto-split-and-continue mechanism — capped at 2 blocks per task before degrading to an
  advisory that hands back to the user. The hook can never hang a session: 3 s self-kill
  (`HOOK_DEADLINE_MS`), all-async I/O, 64 KB stdin cap, fail-open `exit 0` on every path;
  PostToolUse is advisory-only and never emits a decision. State lives at
  `.ukit/storage/cache/task-watchdog/state.json`; config load is fail-open to
  `DEFAULT_CONFIG`. TDD: 16 sandbox checks (hard-trip block, pause, cap, fail-open,
  wiring, no-undefined advisories) + config-docs sync coverage.
- **Gitignore trap fixed at both layers.** An unanchored `.claude/` pattern treats every
  directory named `.claude` at any depth as ignored, and `templates/.gitignore` is a
  per-directory ignore for the `templates/` subtree — so it silently hid NEW files under
  `templates/.claude/**` from `git status`/`diff`/`add` (already-tracked files were
  unaffected, which is why the trap stayed invisible). It ate the TASK-014 CLI twin, which
  a `git worktree remove --force` then destroyed. Root `.gitignore` runtime dirs are now
  anchored (`/.claude/`, `/.codex/`, `/.omp/`, `/.ukit/`, `/.worktrees/`) and the
  `templates/.gitignore` runtime-dir lines are removed with an explanatory NOTE; new
  template files no longer need `git add -f`.

## 2.3.16 - 2026-09-11

Gateway-stall root cause, part 5 — the operator's gateway stayed invisible in the repo. Wave 1
(TASK-011 + TASK-012) shipped the two client-side fixes that defend Claude Code against the
stall and the malformed-body incident; this release closes the loop with a written contract
the operator (UNIC or any other proxy in front of `ANTHROPIC_BASE_URL`) can be handed. The
two client-side fixes are also safe no-ops on the official Anthropic endpoint — they only
fire when a gateway is in the path, so uninstall does not need to clean them up.

- **Managed gateway resilience env defaults.** When `ANTHROPIC_BASE_URL` is non-empty (env,
  project `.claude/settings.json`, or home `~/.claude/settings.json`), `ukit install` now
  writes `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='1'` and
  `CLAUDE_STREAM_IDLE_TIMEOUT_MS='600000'` into the project `.claude/settings.json` `env`
  block via a new `merge_env_overwrite_with_backup` strategy. Never clobbers a user-set
  value (a non-default value moves into the report's `skipped` list); re-running `ukit
  install` is a no-op (`unchanged`); corrupt settings JSON fails safe without overwriting
  the file. New module `src/core/gatewayResilienceEnv.js` + wiring in
  `src/core/runInstallPipeline.js` and `src/cli/commands/install.js`. TDD: 12/12 unit
  cases + 5/5 installCommand wiring cases green.
- **`ukit doctor --gateway` live probe.** New opt-in flag on `ukit doctor` posts one tiny
  streaming and one tiny non-streaming probe to `/v1/messages` and prints a `✓`/`✗` per
  requirement. Streaming is flagged as `buffered` when the first body read alone already
  carries ≥2 SSE events (the exact stall signature). Non-streaming fails when the body is
  HTTP 200 but not an Anthropic Message **or** the `request-id` header is missing — the
  exact check whose absence let the 888-byte gateway error envelope slip through and kill
  the user's turn. New module `src/core/gatewayProbe.js` (`fetchImpl` injectable, fully
  hermetic test surface); wiring in `src/cli/commands/doctor.js` (`--gateway` added to
  `KNOWN_FLAGS` + help; verdict is advisory and MUST NOT set `process.exitCode` so
  scripted `ukit doctor` runs stay hermetic). TDD: 6/6 unit cases + 8/8 doctorCommand
  wiring cases green.
- **Gateway operator requirements doc.** New `docs/GATEWAY.md` states the three
  requirements the operator must satisfy — (1) SSE/bytes relayed incrementally (no
  full-response buffering), (2) idle streams kept alive ≥600 s under the watchdog, (3)
  non-streaming route returns a real Anthropic Message with a `request-id` header — plus a
  client-side knob table (`CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK`,
  `CLAUDE_STREAM_IDLE_TIMEOUT_MS`, `ukit doctor --gateway`) and the explicit safe-no-op
  guarantee on the official Anthropic endpoint. Probe hint lines from TASK-012's
  `gatewayProbe.js` point at this doc.

Residual unknown: `gatewayProbe.js` is exercised end-to-end against the real gateway only
through a hermetic `fetchImpl` (every test path uses an injected `ReadableStream`). A live
`ukit doctor --gateway` round-trip against the real gateway was NOT run in CI; it is a
manual post-release step on a gateway-connected machine. Recorded in `docs/STATUS.md`.

## 2.3.15 - 2026-09-11

Vision-lane root cause, part 4 — the analyst never looked at the image. Found by mining the
user's own failing sessions across four real projects (UnicDB, VSDB, BAGuide, AI-Gateway). The
decisive record: a failed analyst subagent transcript is THREE lines with ZERO Read calls — the
analyst refused by name ("I am running on unic-lite, which is not a vision-capable model … I
must refuse to open, describe, or guess") without ever probing. The user confirmed the gateway's
vision routing is stable by design: unic-vision (backed by minimax/glm/chatgpt in their setup)
always reads images; nothing falls back to a non-visual lane. The failure was entirely
UKit-side, two stacked defects:

- **Refusal by name instead of by probe.** The omp analyst template mandated refusing *before
  touching any image* when the runtime model could not be confirmed vision-capable — and any
  backend self-identification (`glm-5-turbo`, `MiniMax-M3`) or lite-lane label counted as "not
  confirmed". Both agent templates now decide ONLY by the first image Read (the probe): if the
  probe shows the image the lane reads it and reports the mapping it actually ran on in
  `MODEL:`; a probe that fails to deliver the image is still `STATUS: WRONG_MODEL`.
- **No fallback after a refusal.** The honored-lane hint ordered the parent to dispatch the
  specialist and simply continue, so a name-refusal left the image unread even though the parent
  could read it natively (`STATUS: OK` ×14 from main Claude lanes in one VSDB transcript). The
  hint now verifies the parent's own vision FIRST (step 2: Read the materialized files yourself,
  write the receipts, do NOT dispatch), dispatches the specialist only when the parent's own
  Read yields no image (step 3), and defines the fallback: on `WRONG_MODEL`/`NO_IMAGE` re-read
  natively, analyse from your own view for pasted images, and never fabricate when no reader can
  see it (step 4).

Unchanged doctrine: never guess at image contents — the fix removes the two paths that turned
"don't guess" into "don't read". omp mirrors synced. TDD: `vision-router-hint` tests 13-14 and
`vision-agent` test 13 written RED first, then GREEN; all vision suites pass.

## 2.3.14 - 2026-09-11

Vision-lane root cause, part 3 — the decisive one: the extractor could not see images in REAL
Claude Code transcripts at all. Found by reproducing the failure against the user's own real
session transcripts after they insisted the bug lived "right at the image" — grep proved the
transcripts contained `"type":"image"` while every extraction returned `imageCount: 0`. The
2.3.12/2.3.13 suites were green because the fixtures modeled an invented transcript shape.

**P1 — real transcript image envelopes were invisible to the extractor.** Verified against
real transcripts from four projects, Claude Code stores images in THREE shapes:

- flat: `message.content[i] = { type: 'image', source: { type: 'base64', … } }` — the only
  shape the pre-fix parser handled;
- pasted: a top-level `attachment` envelope (`type: 'attachment'`,
  `attachment.prompt[]` = content blocks) — every real pasted image lives here, NOT in
  `message.content`; the pre-fix parser extracted nothing from any pasted image;
- tool-returned: `message.content[i] = { type: 'tool_result', content: [ { type: 'image',
  … } ] }` — screenshots coming back from tools nest one level down; also invisible.

Fix: `extractImageBlocks()` now walks a bounded collector (depth ≤ 3) across
`message.content[]`, nested `content[]` arrays inside blocks, and the top-level
`attachment.prompt[]` / `attachment.content` envelopes. Same-base64 payloads across
envelopes dedupe by sha as before. Real-data validation after the fix: the same four
transcripts now extract valid images (PNG 2278×2154 from the paste envelope, JPEG 1400×884
from a tool_result, PNG/JPEG from the flat shape), and a live analyst dispatch read the
real pasted screenshot.

Tests: `tests/handoff/cycle10/extract-image-contract.test.mjs` gains three cases whose
fixtures copy the real envelope structures verbatim (RED pre-fix: `imageCount 0`), plus a
cross-envelope dedupe pin. All cycle10 + cycle4 vision suites green.

## 2.3.13 - 2026-09-11

Vision-lane root cause, part 2: the Codex model catalog could still deny the vision lane on
every gateway machine, even after the 2.3.12 plumbing sweep. Found by a fresh end-to-end
repro (install into a clean project → fire the hook → live dispatch) plus a live gateway
probe on 2026-09-11 that returned `STATUS: OK / MODEL: unic-vision` on a machine whose
`~/.codex/model-catalog.json` omits the alias.

**P1 — the Codex model catalog could deny the Claude Code vision lane from another tool's
config.** `unic-gateway.mjs` derived `aliasAvailable` solely from
`~/.codex/model-catalog.json`: a catalog that omitted `unic-vision` — or was missing
entirely, the default on any machine that never used Codex CLI — produced
`aliasAvailable: false`, and both consumers (the vision router hint and route-task's
`resolveVisionModel`) then force-downgraded the lane to "read natively / do NOT dispatch"
or a config fallback. The catalog is a different tool's config and says nothing about what
the gateway resolves server-side for this session — the same principle TASK-007 already
established for endpoints. Fix: the catalog may now only CONFIRM the alias (new
`catalogListed` field); silence (absent, malformed, or alias-omitting catalog) leaves the
lane honored, with an informational advisory instead of a denial. The analyst agent's own
`WRONG_MODEL` self-check remains the in-band safety net: a genuinely dead alias fails
loudly and never guesses. `aliasAvailable: false` is reserved for a future source of
positive unavailability evidence, so the dormant fallback branches in both consumers are
unchanged and still covered by tests.

Tests: `tests/handoff/cycle4/unic-gateway.test.mjs` and
`tests/handoff/cycle10/vision-lane-fallback.test.mjs` rewritten for the flip (catalog
silent → lane honored; catalog missing → lane honored; listing → positive confirmation),
with the strict `=== false` fallback contract kept as a source-level case.

## 2.3.12 - 2026-09-11

Vision-lane freeze-sweep (post-2.3.11): the four defects that stranded the vision image lane on
nearly every image are fixed, the second consumer of the same advisory now honors the fallback,
and the installed vision-agent file mode is corrected. The cycle10 + cycle4 scripts prove the
plumbing; a real UNIC round-trip dispatch is not covered by the suite (see `docs/STATUS.md`).

**P1 — `--detect` could not resolve absolute image paths outside the project, or paths wrapped
in quotes or trailing punctuation.** `extract-image.mjs`'s `--detect` arm accepted relative
paths and in-project absolutes, but the path-capture regex in `vision-router.sh` then refused an
out-of-project image ("did not resolve from the project root … Nothing was armed"), and
trailing punctuation / wrapping quotes (`'<abs>/x.png'.`, `"<abs>/x.png"`) broke the existence
check. Fix: `stripPathNoise()` in the extractor tries raw / soft-trailing-stripped /
wrapping-pair-stripped / both shapes against `fs.existsSync`; the hook-side regex now uses the
same tolerance. The interior of the path is never touched, and relative handling is unchanged.

**P1 — marker receipts were leaked into `images[]`, so the dispatch hint could carry a
`pending-*.json` path to the analyst.** `--mark-pending --json` returned each marker receipt
(`{ path: 'pending-<sha>.json', bytes: 0 }`) inside the same `images[]` array that was supposed
to carry materialized images; downstream code that filtered "bytes > 0" still sometimes passed
the marker through, and the dispatch hint could carry a `pending-*.json` path the analyst would
not have materialized. Fix: `images[]` is now the materialized-only invariant (empty in
`--detect` / `--mark-pending` mode; every entry has bytes > 0 and a non-`.json` extension
otherwise); receipts live in a new top-level `pendingMarkers[]` carrying
`{ path, sha, bytes: 0, … }` per detection. On-disk marker format (`pending-<sha>.json`,
`bytes: 0`) is untouched — only JSON presentation changed.

**P1 — the hook never forwarded the parent transcript, and default session discovery could
pick a newer-but-empty subagent transcript over the parent's image-bearing one.** When a
subagent spawn raced the paste, the subagent's empty transcript was the newest file in the
sessions root, so `discoverSessionFile()` returned it and the analyst got `imageCount: 0`. The
dispatch hint also lacked any `--session` argument, so the analyst could not materialize from
the parent transcript even when one was named in the payload. Fix: `discoverSessionFile()`
honors `CLAUDE_CONFIG_DIR` when set, calls `fs.realpathSync` so the macOS `/var` ↔ `/private/var`
symlinks do not drift the slug, and runs a bounded newest-first scan (`DISCOVERY_SCAN_BOUND = 5`)
with a cheap 64 KiB `transcriptHasImageHead()` peek — never an unbounded walk or full-content
parse. When nothing image-bearing is found, the script emits an explicit `STATUS: NO_IMAGE
scanned=<names>` (and a JSON line first under `--json`) instead of a fake success. The hook
hint now always carries `--session <payload.transcript_path>` whenever the payload provides one;
explicit `--session` still bypasses discovery and the NO_IMAGE branch entirely.

**P1 — when the vision lane was unavailable, both consumers forced a failing dispatch instead
of degrading to native read.** `unic-gateway.mjs`'s `aliasAvailable: false` advisory was
ignored by `resolveVisionModel` in `route-task.mjs` and by the hook's hint builder, so a
gateway without vision routed the analyst task with `[model: unic-vision]` and the agent model
itself had to read the image, only to fail mid-dispatch. Fix: both consumers now honor
`aliasAvailable === false` — `resolveVisionModel` returns a non-`unic-vision` (native/main-
model) lane and states the unavailability in the routed output; the hook hint omits
`[model: unic-vision]`, says `vision lane unavailable`, and instructs a native read instead of
dispatching the analyst. The missing-field case preserves today's default; the
`unicMode === false` short-circuit is unchanged. Also: installed
`.claude/agents/ukit-vision-analyst.md` is now mode 0644 (template stays `100644` in git) — a
stale 755 from a prior install that was never regenerated by `ukit install` because
`copyFileSafe` preserves template mode.

## 2.3.11 - 2026-09-11

Freeze-sweep wave 11 (post-2.3.10): the two deferred liveness candidates fixed via TDD, plus
a self-refresh downgrade trap repaired during verification. All template/live mirrors are
byte-synced.

**P1 — SessionStart hook could hang the session forever.** `handoff-resume.sh`'s "advisory,
always exit 0" rested on `|| true`, which never fires when the embedded node process wedges
(hung runtime import, unresolved lock wait, stalled file read) — session start stalls mid-run
with no visible reason. A 3s wall-clock watchdog (`UKIT_HOOK_DEADLINE_MS`, env-tunable) now
exits 0 unconditionally, and the RUN.md read is async so sync I/O cannot block the timer.

**P1 — router state writes could tear; route-audit merge lost entries.** All five
`skill-router-state.json` / `route-audit.json` writes were direct `writeFileSync`: a torn or
empty state parses as `{}` downstream and completion-gate.sh then releases a premature Stop
with no message. Writes now go through tmp+rename (`writeJsonFileAtomic`), and the audit
append runs under the standard PID + owner-token lock (5s bounded, fail-open). 16 concurrent
router runs previously kept only 13/16 audit entries; now 16/16.

**Incident — post-release self-refresh downgraded live hooks.** Running `ukit install` from a
global CLI older than the published release rewrote six live hook mirrors with pre-release
content, resurrecting just-fixed lock-theft bugs in the development workspace. Recovered by
upgrading the global CLI and re-installing; the deferred guard candidate is a stale-CLI
warning in `ukit install`.

## 2.3.10 - 2026-09-11

Freeze-sweep waves 7-10 (post-2.3.9): twelve verified mid-run-freeze defects fixed, each locked
by a regression reproducing the failure first. All affected template/live mirrors are byte-synced.

**P1 — continuation budget reset on every route re-key.** The router re-keys `requestKey` per
tool call (the target file is part of the key), but the Stop-gate continuation budget was keyed
on `requestKey` — the count reset to 0 on every re-key, the cap was unreachable, and omp looped
forever (no `stop_hook_active` valve). Budget identity is now the logical prompt hash
(`promptKey`) everywhere, and omp gained `stop_hook_active` parity via `noteStopProgress`.

**P1 — parallel execution receipts crashed and raced.** Same-process concurrent receipt writers
shared one temp path and crashed with ENOENT mid-hook; unlocked read-modify-write also dropped
receipts, and a missing/foreign route state could rebuild a session ledger from blank, erasing
banked evidence. Temp paths are unique, the whole receipt write runs under `withFileLock`, and
a missing route no longer blanks the ledger.

**P1 — ledger lock waits exceeded the hook child budget.** `withFileLock` waited up to 5s but
the hook chain kills children at 4s, so a contended lock got the recording hook killed and omp's
fail-closed Edit|Write chain then blocked the edit. Ledger lock waits now cap at 2.5s and fail
open — a lost receipt beats a killed hook.

**P1 — vibecode had no exit when verification kept failing identically.** Two adjacent identical
failed verifications (no edit between) now mint a visible `verification-loop` blocker; vibecode
additionally escapes after the same command fails 4× across edits.

**P1 — clean map-impact Stop loop.** A completed analysis-only `map-impact` route still demanded
write + verification evidence. A narrow visible release valve permits a completed impact read
with no mutation attempt and no failed verification; incomplete analysis and partial edits stay
gated.

**P1 — omp hook child timeouts falsely blocked edits.** A 4s-killed `protect-files` gate was
treated as its fail-closed verdict, freezing all edits on a slow machine. Timeouts now fail open
as infrastructure failures with a visible warning; `block-dangerous.sh` stays fail-closed. An
unknown mutation-shaped omp tool now normalizes to `Edit` and runs the normal safety chain
instead of emitting an impossible "add host mapping" block.

**P1 — hard-cap grace slots crossed session boundaries.** Global grace slots let one session
spend or reset another session's landing allowance, stranding it mid-edit. Slots and advisory
state are now session-keyed.

**P2 — transcript fallback rescanned up to 4MB per mutation.** A persisted, session-bound
2-second boundary-probe cache coalesces mutation bursts to one scan; `skill-router.sh` also
skips its redundant prompt-only Node spawn on tool payloads.

**P1 — lock stale-reclaim could steal a live owner.** The shared runtime lock used mtime-only
reclaim: a slow-but-alive holder was deleted after 10s, then deleted its successor's lock in
`finally` — lost receipts re-triggered completion debt. All lock implementations (runtime
mirror, verification guard, auto-allow, auto-prune, compact-pressure reset) now stamp
PID + random owner tokens, reclaim only provably-dead owners, and release only their own token.

**P3 — stale verification-guard enforcement env var froze runs.** An inherited
`UKIT_VERIFICATION_GUARD_ENFORCE=1` turned an advisory test-order recommendation into an
exit-2 block. The guard is now exclusively advisory; real safety gates keep enforcement.

Also in wave 7: piped/redirected verification (`yarn test 2>&1 | tail -6`) counts as targeted,
and delivery-only requests ("push this to git") route `informational` with no fabricated
mutation debt in all three routing copies.

Full suite: 81 files, 1,439 tests green (plus wave 9-10 focused regressions). No npm tag
policy change; artifact unpacked ceiling raised once to 5,785,000 with dated rationale.

## 2.3.9 - 2026-09-10

Freeze-sweep wave 5: fixes for completion-gate loops, worker-agent dead ends, and malformed
context-cap configuration that could otherwise halt all mutation progress.

**P1 — clean `find-cause` audits were forced into a Stop-hook loop.** A recommend-only
investigation that found no actionable bug still required write and verification evidence, so
the completion gate blocked the honest outcome and demanded a fabricated edit. The execution
ledger now permits that narrow clean-audit outcome while retaining normal recovery blocks after
a failed verification or incomplete mutation.

**P1 — routed workers could wait for a user they cannot contact.** The Claude Code and omp
`bug-debugger` / `feature-implementer` agents instructed workers to “ask the user” on unclear
or non-reproducible work. They now perform one bounded next diagnostic step and return a
structured `STATUS: BLOCKED` report with the exact missing artifact or decision to the parent
agent, which owns user communication.

**P1 — malformed context-cap configuration could brick mutations.** Invalid
`compact.hardCapTokens` could collapse the cap to one token, invalid
`hardCapGraceCalls` could eliminate the landing window, and wrong-shaped present
`hardCapBlock` values could unexpectedly leave the hard gate enabled. The shared source/runtime
threshold logic and Claude hook now accept only positive integer budgets, while malformed
non-boolean `hardCapBlock` values fail open; the documented absent-key default remains enabled.
The context-window advisory uses the same hard-cap validation. Regression coverage includes
negative/zero/fraction/string/boolean/null budgets and malformed toggle values.

Full suite: 81 files, 1,396 tests green.

## 2.3.8 - 2026-09-10

Freeze-sweep wave 4: every fix in this release targets the "agent silently stops working"
class — lost permission rules that turn into human-waiting prompts, a session start that
wipes a sibling session's near-cap warnings, torn state files, and lost concurrency
bookkeeping. All found by verified reproducers and fixed with regression coverage.

**P1 — SessionStart wiped a sibling session's compact-pressure state.** The SessionStart
reset hook deleted the whole project-wide `compact-pressure.json`, so starting a second
session in the same project zeroed the first session's pressure history: its near-cap
warnings stopped firing, it ran into the real context cap, and it stalled. Pressure state
is now a session-keyed document (`{"v":2,"sessions":{<session_id>:{…}}}`) with the newest
record's flat fields still projected at the top level for raw readers. Every writer and
reader threads the hook payload's `session_id` (compact-threshold CLI, output-compression,
reinject-context PreCompact, context-hardcap-gate); a brand-new session id starts clean
and never inherits a sibling's totals; the reset hook removes only the calling session's
record; sessions are pruned to the 8 most recent; a legacy flat file upgrades in place.
Ships in both `src/core/compact/threshold.js` and the runtime mirror.

**P1 — concurrent auto-allow invocations lost Bash permission rules.** The hook's
read-modify-write of `settings.local.json` and `permission-usage.json` was unlocked, and
30 concurrent invocations kept only 26/30 rules and 23/30 usage records — a lost rule
means the next run of that command prompts for permission again, i.e. the agent sits
waiting for a human click. Both files are now written inside one mkdir lock on
`<permission-usage.json>.lock` (protocol-compatible with `withFileLock`, fail-open ≤5s,
parent directory created before locking) with atomic tmp+rename writes, so Claude Code
can never observe a torn settings file either — a torn parse would drop the entire allow
list and prompt on every command. `auto-prune-bash.sh` now shares the same lock and
atomic writes.

**P2 — index cache writes lost entries under concurrency.** `cache-utils.mjs`
read-modify-write cycles were unlocked: 20 concurrent writers kept 2 entries. All cache
reads-modify-writes (write + touch paths) now run under `withFileLock` with atomic
compact writes (cache files stay single-line JSON by contract).

**P2 — verification-progress and execution-ledger counters lost concurrent updates.**
`verification-guard.sh` now records attempts through a locked re-read + merge (sync
`Atomics.wait` backoff so the hook's `process.exit` flow is untouched) and writes
atomically; `execution-ledger.mjs`'s continuation/notified counters re-read inside
`withFileLock` so parallel subagent Stop hooks cannot reset each other's budgets.

Full suite: 81 files, 1,373 tests green, including two shuffled runs.

## 2.3.7 - 2026-09-10

Bug-sweep wave 3: a data-loss escape in uninstall, cross-process races on shared runtime
state, one flaky test, and one vulnerable runtime dependency — all found by verified
reproducers and fixed with regression coverage.

**P0 — uninstall could delete files outside the project root.** Tracked-path ownership
checks were purely lexical: with `.claude` (or any parent directory) symlinked to an
external location, uninstall's recursive remove resolved through the symlink and deleted
whatever it pointed at — e.g. a shared dotfiles directory. Uninstall now inspects every
directory component between the project root and each tracked entry (the entry itself may
still be a tracked symlink, which is unlinked, never followed); entries with a symlinked
parent are refused, warned, and reported in a new `skippedSymlinkParents` field in both
dry-run and real results.

**P1 — concurrent state mutations silently lost updates.** `appendOutputHistory` and the
compact-pressure writers (prompt, output, plan, and the plain state write) performed
unsynchronized read-modify-write cycles on files under `.ukit/storage/cache/`. With
parallel subagents firing hooks in separate processes, 30 concurrent updates left a single
surviving output-history entry (of a 25 cap) and 17 of 510 accumulated sessionTokens —
understating context pressure and delaying compaction. All mutations now run under
`withFileLock`, a directory-lock protocol beside each state file (atomic `mkdir`, stale
reclaim after 10s, fail-open after 5s so a stuck lock can never freeze a hook). The lock
ships in both `src/core/fileOps.js` and the runtime mirror `token-utils.mjs` using the
same `<file>.lock` path, so CLI processes and hook processes serialize against each
other; mirror state writes also became atomic (tmp + rename). An interop test runs both
implementations against one project root to keep the protocols locked together.

**Flaky test** — the `--no-outline` index-tools test queued a `getFileOutline` once-mock
its own flag guaranteed would never be consumed; `vi.clearAllMocks()` drains no once-queues,
so test order leaked the stale value into the next test (18/30 shuffled solo runs failed).
The dead queue is gone; the full suite is now 3/3 green under `--sequence.shuffle`.

**Dependency** — runtime dependency `yaml` 2.8.2 → 2.9.0 (GHSA-48c2-rrv3-qjmp, stack
overflow via deeply nested YAML — UKit parses project-supplied manifests). Production
dependency audit is now 0 findings.

Full suite: 78 files, 1,359 tests green.

## 2.3.6 - 2026-09-10

Anti-stall coverage parity release: the compact-recovery and stop-reason directives that
UKit hooks inject at runtime on Claude Code and omp now also reach harnesses that have no
hook system at all.

A new `## Long-Run Continuity` section ships in both `templates/CLAUDE.md` and
`templates/AGENTS.md` (byte-identical, enforced by the per-section context-docs parity
test). Codex and OpenCode load no hooks, so root `AGENTS.md` is their only instruction
channel — before this release those sessions never saw the near-cap recovery order (LAND
one thing → DEFER the rest to `docs/STATUS.md` → DELEGATE broad work to subagents → only
then compact) or the post-compact discipline (no rereads of pre-compact context; if the
first turn after a compact still sits at ≥60% of the cap, recover by delegating or starting
fresh from disk state instead of burning the window again).

The same session closed the long-running stall investigation with debug-log evidence: the
observed "runs a while, then goes silent" behaviour is UNIC-gateway/network streaming
latency (repeated 30s slow-first-byte, one 300s byte-idle abort), not UKit hooks —
hook-error cache empty, exec ledgers healthy. When a dead stream ends a turn early, the
existing ≥2.3.3 Stop-hook completion gate blocks the premature stop, so staying current
(`ukit update`) plus restarting stale sessions (hook config loads at session start) is the
full remediation available in-repo; gateway-side idle/failover fixes belong upstream.

## 2.3.5 - 2026-09-10

Source-audit hardening release: the code index cannot corrupt itself, and a corrupt runtime
cache can no longer take down `ukit status` or `ukit memory`.

Index artifacts (`files`, `symbols`, `imports`, `calls`, `tests-map`, `hotspots`,
`archetypes`, `relations`, `analogs`, `meta`) are now written through same-directory
`.tmp-<timestamp>-<random>` files followed by an atomic `rename`, in both the source builder
(`src/index/buildIndex.js`) and the shipped `templates/.claude/ukit/index/lib/index-core.mjs`
runtime mirror. A build that crashes mid-write — or two builds racing in one repo — can no
longer leave a half-written artifact that poisons every subsequent index read; failed writes
clean their temp file up before rethrowing.

`ukit status` and `ukit memory` now read their cache/memory JSON through tolerant readers:
a corrupt `compact-history.json`, `compact-pressure.json`, `prompt-cache.json`,
`output-history.json`, or memory file prints a warning naming the exact file path and falls
back to defaults instead of crashing the whole command mid-report. `readJsonIfExists` itself
stays strict everywhere else, so genuinely bad callers still fail loudly.

Nested test layouts (`packages/widget/tests/unit/...`) are now recognized as tests by the
source path classifier and both runtime-mirror predicates — those files previously slipped
past test detection, broke archetype classification, and never appeared in the test map.

Each fix ships with regression coverage: a rename-spy test asserting all ten artifacts move
through temp files, corrupt-fixture tests asserting the warned paths and surviving output,
and a nested-`tests/` mapping/archetype test. Full suite: 77 files, 1,348 tests green.

## 2.3.4 - 2026-09-10

Silent-stall audit and compact-recovery release. Two themes: every block reports a
user-visible reason, and compaction must actually buy back context.

Security hooks can no longer be bypassed or silently disabled. `block-dangerous.sh` catches
split recursive/force flags (`rm -r -f`, `rm --force -r`) and evaluates every delete target
per shell segment, so one allowlisted word can no longer legitimise a sibling target
(`rm -rf dist /`); a bare `/` stays classified unsafe, wrapped forms keep the whole-command
fallback, and detections surface as structured `ask` decisions that never echo the raw
command. `block-dangerous.sh`, `protect-files.sh`, and `auto-allow-bash.sh` fall back to
Node when `jq` is absent (stock macOS), so a missing optional binary cannot disable a gate.
`protect-files.sh` matches exact sensitive basenames and directory components instead of
substrings — `.env.d.ts` and `app.envrc` are source files, not secrets — and emits a
structured human-decision response on real blocks. `sensitive-data-guard.sh` only treats
`-u/--user` as credentials on tools that authenticate with it, so `docker run --user
1000:1000` no longer false-blocks while `curl -u user:pass` still does.

Stops always carry a reason. `handoff-model-guard.sh` pairs its stderr refusal with a
structured `systemMessage`; the completion gate reports a lost route state after real
session activity instead of releasing silently; hard-cap grace and sensitive-data blocks
already speak `systemMessage` from 2.3.3. `Phase: done …` with trailing status text now
counts as finished (`^done\b`, not `^done$`) in `handoff-resume.sh`,
`context-hardcap-gate.sh`, and `context-window-guard.sh`, so annotated done-phases stop
being resumed forever. Multi-file resume intents survive compaction: identity is session +
prompt key, because the router re-keys `requestKey` on every tool call and that churn is
what made post-compact resume a silent no-op.

The hard-cap grace budget is race-proof. Parallel subagents hitting the cap in one episode
used to race a single read-modify-write counter and multiply the budget; each spent call
now claims an exclusive-create sentinel file, so the sentinels present are the true count
and one claim can never be counted twice (verified by an 8-process parallel test: exactly
the configured grants, the next call blocked).

omp payloads moved off argv. PostToolUse Bash payloads embed whole tool outputs and exceed
macOS's ~256KB-per-argument limit, failing exec with E2BIG before any hook ran. The bridge
now writes the payload to a temp file (`@path` marker, hourly sweep, inline fallback for
read-only roots) and `hook-chain-runner.mjs` reads the marker; raw JSON never starts with
`@`, so both forms stay unambiguous.

Compact recovery, directed. Near-cap advisories now order the work: land the smallest
finishable item end-to-end, defer the rest as one-line notes to disk, delegate broad
reads/searches to subagents, then ask the user to compact. A new post-compact check fires
once per compact boundary when the live context after the boundary is still ≥60% of the
cap: stop re-reading old files (the fastest way to re-inflate a just-compacted session),
delegate, or finish in a fresh session — UKit resume state carries the goal across with a
near-empty window. The reinjected PROJECT CONTEXT block carries the same discipline.

Also fixed: `ukit install|diff --with-codegraph` crashed before the flag was consumed;
`route-task.mjs` helper commands use POSIX single-quote escaping instead of `JSON.stringify`
(printed commands were open to `$(...)`/backtick expansion) and reject absolute outside-root
targets instead of routing foreign-file context.

## 2.3.3 - 2026-09-10

False-stop and long-context release. Four fixes that share one theme: UKit must run a prompt
to a finished result, and any stop must say why.

Session-bound completion gate. Project-scoped route state could outlive the session-scoped
execution ledger, so a new session could inherit an older session's completion contract and
stop with a false `missing write-evidence` message. `skill-router.sh` now binds fresh, cached,
and route-less state to `sessionId`; `execution-ledger.mjs` accepts route state only when its
session matches the hook payload and ignores unbound legacy state for session-aware payloads.
Same-session gating and prompt-scoped evidence carry remain intact. Regression coverage now
covers mismatched sessions, unbound legacy state, and prior-session route isolation.

Orchestration envelopes no longer corrupt the active route. `<task-notification>`,
`<tool-result>`, `<system-reminder>`, and `<local-command-caveat>…</local-command-stdout>`
payloads delivered through the prompt boundary were treated as explicit user prompts,
rewriting route/cache/audit state mid-run. `skill-router.sh` now ignores complete envelopes
before routing (fail-open, opening-tag attributes accepted); router exceptions surface on
stderr instead of disappearing. Related ownership fixes: Stop evaluation loads route state
with the current session payload, execution-ledger/route-task reject incompatible explicit
session ownership without inventing identity, subagent tool calls cannot rewrite the main
route, and cache entries are not touched before ownership is established.

Ordinary long-context tasks preserve and resume. A natural-language routed task with no
`docs/AI_HANDOFF/RUN.md` previously hit the hard-cap gate with no landing window and no
resume cursor after compaction. Ordinary ledger state now gets the existing finite
`hardCapGraceCalls` landing budget (only with explicit session ownership, matching
session/prompt/request identity, unfinished evidence, and no blocker); the first grace call
writes a 30-minute hash-only resume intent that `handoff-resume.sh` consumes once and
emits as a continuation instruction with no raw prompt/command data. The
`context-window-guard.sh` fallback moved from 220k to the shipped 500k default.

New `vibecode` autonomy level. One typed prompt must run to a finished result: with
`autonomy.level: vibecode`, the completion gate opts out of the continuation cap entirely and
keeps blocking (including the reentrant `stop_hook_active` Stop) until completion evidence
arrives or a genuine blocker is recorded — every block carries its reason. `deriveTaskRoute`
now propagates `autonomyLevel` and a `continuousExecution` policy
(`{ enabled, stopOn, maxContinuations }`) into `routeSummary` for every level, and
`validateRuntimeConfig` accepts the fourth level.

Dangerous commands are a human decision, not a silent block. `block-dangerous.sh` now emits a
structured `permissionDecision: "ask"` (PreToolUse JSON) with the raw command scrubbed from
all output — arguments and comments can carry secrets — while exit 2 still refuses the call
for harnesses that ignore structured output. The omp bridge chain layer translates the same
structured decision into an `ask` verdict; because omp has no native ask, its host boundary
surfaces it as a block carrying the decision reason.

## 2.3.2 - 2026-09-09

Docs-contract release. "Every stop says why — no silent idle" is now a shipping Execution
Contract rule, born from a real incident: a turn ended waiting for the user's `npm login`,
the request sat at the bottom of a long report, the user did their part (created
`~/.npmrc`), and the idle session looked exactly like a stall for 79 minutes.

The new contract (identical in `CLAUDE.md` and `AGENTS.md`, parity-test enforced): when a
turn ends only because the user must act (login, approval, protected-file edit), the reply
opens with one line naming the exact action — `WAITING ON YOU: <command/action>` — and a
one-shot wakeup (~20-30 min) is scheduled when the harness provides one, so the session
re-checks and auto-continues once the user has acted. An ended turn cannot observe
external/auth changes by itself; without that line the idle session is indistinguishable
from a stall. Companion rule: any error (failed command, hook, test, publish) is reported
verbatim in the same turn, never silently retried past the user.

Decision recorded in `docs/MEMORY.md` with the incident as the reason. Verified: all
doc-referencing suites 298/298 (incl. the CLAUDE↔AGENTS parity test, which caught the
first one-sided edit before it could ship), consistency 194/194.

## 2.3.1 - 2026-09-09

"1 prompt mà đứng 10 lần" is fixed at the root. Four stall vectors in the completion
gate and router are gone, no stop is silent anymore, and routine backend model swaps
are now worked through instead of stalled on. All found by root-cause debugging with a
failing regression test per fix.

1) Stop-hook recursion: `execution-ledger.mjs --evaluate-stop` re-blocked the reentrant
Stop event (Claude Code re-invokes Stop with `stop_hook_active: true` after a block), so
one block became a self-sustaining block/continue chain ending in a cap-forced mid-task
stop. The gate now honors `stop_hook_active` and, when evidence is still missing, emits
a user-visible `systemMessage` instead of silently ending.

2) requestKey churn wiped evidence: `skill-router.sh` rebuilds requestKey per tool call
(commandText/targetFile are hashed in), so the first verification command re-keyed the
route mid-request and `--record` took the freshLedger path, erasing the write/verification
evidence the same request had produced — the gate then re-blocked until the cap forced a
silent stop. The ledger now keys evidence identity by the user prompt text
(`promptKey`); a re-key within one logical request carries evidence forward, a genuinely
new prompt starts clean.

3) Subagent stalls: subagent tool calls run the same hooks against the same session
ledger and route state (docs-confirmed; sidechain payloads carry `agent_id`/
`agent_type`). A subagent's Edit could re-route the request to a different
executionMode, which both broke the old promptKey identity (wiping main evidence) and
replaced the main route's completionEvidence. Fixes: promptKey is the prompt text alone
(null prompt never carries), and `skill-router.sh` early-exits on sidechain payloads so
subagent tool calls never touch the main route state. omp's bridge invokes the same
script, so every harness is covered.

4) No silent endings: the non-gated modes' `notify` and the post-cap `capped` paths now
emit a `systemMessage` alongside their stderr line — previously these ended turns with
the user seeing nothing.

Gateway model swaps (limit hit → a different vendor model behind the same alias) are
detected from the transcript's per-assistant `message.model` and surfaced in
`context-window-guard.sh` as ONE routine line per hour: keep working, do not restart or
re-plan; if a tool call errors after a swap, re-check the tool and call it again. The
swap itself cold-reads the prompt cache once — that latency is transport-level and
cannot be removed by hooks; everything after it now continues automatically.

Integrated on top of 2.3.0 (rebased; not published as 2.2.17): 2.3.0's stricter gates
made the re-key carry load-bearing for `targetedVerificationSucceeded`/`sourceFiles`
too — without carrying them, a mid-request re-key re-demanded targeted evidence and
re-introduced the stall this release fixes (regression-tested RED→GREEN). The 2.3.0
notify test that expected a silent stdout was updated to the no-silent-stops contract.

Verified: executionLedgerCli 29/29, skillRouterHook 33/33, contextWindowGuard 18/18;
full suite 1280/1280 (74 files) and `release:verify` green on the integrated tree;
template↔live mirrors byte-identical (live settings.json re-rendered through the install
pipeline, not copied raw).

## 2.3.0 - 2026-09-08

Model-agnostic hardening release. Every configured model name is treated as a gateway
mapping whose backend can change at any time, so correctness now comes from stable role
contracts, explicit evidence, and regression fixtures — never provider identity.

**Sensitive-data gate (fail-closed, default ON).** NEW `sensitive-data-guard.sh` scans
PreToolUse Read/Grep paths, Bash commands (secret-dump shapes, inline credentials,
high-confidence token patterns like `sk-…`), and UserPromptSubmit text; on suspicion it
blocks with exit 2 and shows only redacted previews (3-char prefix + length + sha256
prefix) — never the value. The only approval path is the USER editing the protected
allowlist `.ukit/storage/security/allowlist.json` (sha256 of the value, or an allowed file
path); `security.sensitiveDataGate: true` ships as the default and the gate can be disabled
in `.ukit/storage/config.json` for debugging. Wired into Claude settings hook chains, the
omp bridge, and the install manifest. Live-fire verified across all four channels.

**Contract tables unified to one source.** NEW `src/core/executionContracts.js` is the
canonical table set (execution modes, contracts, contract→tier mapping, risk profiles).
`taskRouting.js` imports it, runtime config defaults derive from it, and the shipped
`route-task.mjs` keeps a literal copy locked by a new sync test — fixing a real drift where
route-task's `local-build` contract was missing verification evidence and the post-edit
review policy. `config.json` no longer duplicates `modelTier` per contract.

**Tier-role wiring.** Route state now carries a `tierLane` hand-off: silent when the
contract tier is `code` (the default implementation lane), an explicit "hand this to an
agent bound to the lite/smart tier" instruction otherwise, and it follows `escalatedTier`
on repeat failures. This surfaced and fixed a real gap: `compactRouteSummary` is a
whitelist and was silently dropping `expectedSourceFiles`, which made target-aware
completion evidence inert on the real CLI path.

**Evidence tightening.** Completion-gate `impact-evidence` now requires reading one of the
routed target files (any random read no longer counts), and verification receipts record
`targeted` vs `broad` scope against the routed verification plan; recovery instructions
name the exact files expected.

**Vision flow smoothing.** Already-analysed images no longer re-trigger route hints
(`alreadyAnalyzed[]` from `extract-image.mjs --json`); unresolvable image paths get a short
note instead of a wrong remedy; the vision analyst gets a capability self-check (first
image Read is the probe), a task envelope carrying the ORIGINAL user prompt verbatim, and
an observations-vs-inference output block; hook-chain budgets now scale with chain size so
growing Edit/Write chains never orphan the runner.

**Mapping fingerprint fixtures.** New consistency tests lock agent↔tier bindings across
Claude Code and omp, the omp modelRoles → `unic-*` labels, and the tier structure
(vision stays a capability tier outside the escalation ladder) — provider identities are
deliberately left unpinned so gateway mappings can change freely without breaking
behavior contracts.

Verified: `yarn test` 1277/1277 (74 files), `test:release-core` 1270, `test:artifact` 7,
`release:verify` all checks passed, 13/13 handoff node suites, sensitive-data-guard
live-fire 5/5 as designed.

## 2.2.16 - 2026-09-06

The vision gate is gone — image work is advisory-routed, never blocked. Since TASK-008, a
pasted image on the UNIC gateway armed `vision-gate.sh`, which refused every Edit/Write until
`ukit-vision-analyst` had produced receipts for ALL pending images. In practice this
repeatedly stranded sessions (receipts that never landed, one stale marker blocking
unrelated writes), so the maintainer retired the hard block: `vision-gate.sh` and its
manifest entry `hook-vision-gate` are removed from both the live tree and templates, the omp
bridge and `hook-chain-runner.mjs` no longer list it, and `vision-router.sh` now says "never
guess at image contents" instead of claiming edits are GATED. Routing to
`ukit-vision-analyst` still happens — on this gateway the main tier genuinely cannot read
images — but nothing blocks while it runs. Supersedes the 2.2.15 escape hatch, which patched
a message on a gate that no longer exists. Verified: vision-hook, route-vision,
vision-agent, install-wiring, provision-worktree, and ompHookBridge (52/52) all green.
(An interim 2026-09-05 patch that added an escape hatch to the block message is included
here and immediately superseded — the gate itself no longer exists.)

## 2.2.14 - 2026-09-05

The context hard-cap gate no longer bricks healthy sessions with a phantom token count. The
tracker behind `compact.hardCapTokens` accumulates every prompt and tool output across a
session, and it only reset on the PreCompact hook — which fires for a manual `/compact` but not
for every harness auto-compact path (SDK/VSCode being the known gap). A session whose live
context had been compacted down to almost nothing could therefore reach a tracked 528k against
the 500k cap: Read/Grep stayed open but every Edit/Write/Bash was refused, and the user saw the
assistant freeze with no error. Every real compaction — manual or automatic — now also leaves a
`compact_boundary` entry in the session transcript, so `compact-threshold.mjs` rebase the
counter from that record (`syncCompactPressureStateWithTranscript`, stamped
`lastCompactBoundaryAt` so each boundary resets exactly once). Both the prompt-time hook and
`context-hardcap-gate.sh` sync before acting, and the reset is persisted so the gate re-arms
instead of disabling itself.

When the cap is genuinely reached, the model is now ordered to tell the user instead of going
quiet. The hard-phase prompt warning and the gate's block message both lead with an explicit
directive — tell the user "gõ /compact ngay" as the first sentence of the reply, since typing
"continue" alone hits the same block — and the advisory soft phase tells the model to surface
`/compact` at the next natural pause. `context-window-guard.sh`'s overflow directive likewise
demands the compact instruction as the first sentence rather than a buried suggestion.

Vietnamese concrete bug reports route to the debug lane again. Signals such as `lỗi`, `sửa`,
`đăng nhập`, `đang ở đâu` were written inside `\b(...)\b`, but JavaScript `\b` is ASCII-only and
those words have diacritic edges, so the patterns could never match — "app bị lỗi khi đăng nhập,
sửa giúp tôi" fell through to informational lanes while the identical English prompt routed
correctly. All Vietnamese intent patterns in the router and catalog now use explicit
`(?<![A-Za-z0-9_])` / `(?![A-Za-z0-9_])` edges; regression tests cover the debug-lane prompt,
the open-ended status question, and hook-level state.

## 2.2.13 - 2026-09-05

Question-shaped prompts no longer get blocked by the completion gate. "Đây là lỗi gì?",
"model bạn đang dùng là model gì", or "what is this error?" route to the informational lane and
answer freely; only prompts that actually ask for a change (fix/sửa/build/…) still owe write and
verification evidence before claiming done. Two layered causes: the Vietnamese question pattern
only matched adjacent `là gì` (missing "là model gì" / "là lỗi gì"), and the `\blỗi` veto never
fired at all — JavaScript `\b` word boundaries don't exist around diacritic characters. A
`strongQuestion` signal (an explicit `?`, a leading interrogative, or the Vietnamese pattern) now
overrides error-wording vetoes, while "error when I run tests" and "why is build failing?" still
route to investigation.

The source-code index understands SQL from the canonical source, not just the installed mirror.
`CREATE TABLE/VIEW/FUNCTION/PROCEDURE/INDEX/TYPE` and `ALTER TABLE` statements are extracted as
symbols with schema-qualified names captured by their bare object name (`qas.fn_rpt_billing` →
`fn_rpt_billing`), and `.sql` files are tracked and code-indexed. The schema bump had previously
landed only in the runtime mirror; `src/index/` now carries the same v8 schema so the mirror-parity
test holds and the `scripts/index` lane benefits too.

The handoff model-tier guard closes an under-block found while scenario-testing it. Once a real
`EXECUTOR_MODEL` or `REVIEWER_MODEL` was on disk, an in-place rewrite could silently demote the
executor to a lite tier or set executor == reviewer; validation now also fires when an
already-real model line changes value (same-model rewrites and upward escalation stay free). The
push-time backstop was unaffected — this moves the rejection to write time, where it belongs.

`handoff.maxParallelAgents` template default is now 2, matching the operator setting; the config
help prose no longer claims a default of 12 one line above a configured 2.

## 2.2.12 - 2026-09-04

`ukit install` and `ukit update` now clean up broken Claude Code hook registrations automatically.

A hook whose stdout contains a `hookSpecificOutput` object without the required `hookEventName`
field fails Claude Code's schema validation on **every** tool call, surfacing as a repeating
`PreToolUse:<Tool> hook error — Hook JSON output validation failed`. Such a hook has no effect
either way, since its output is discarded — it produces nothing but noise.

New `src/core/repairBrokenHooks.js` detects that shape generically (not keyed to any one vendor)
across user settings, project settings, and `settings.local.json`, expanding
`$CLAUDE_PROJECT_DIR`/`$HOME`/`~` in hook commands and also catching hooks inlined into
`settings.json` instead of a script file. Offending registrations are removed after a
`.ukit-backup` restore point is written next to each settings file. Detection matches only real
key assignments, so prose mentions of the field in a hook's own comments or docstrings never
trigger a removal.

Wired into the install pipeline; since `ukit update` re-runs `ukit install`, both commands are
covered with no new flags or commands to learn — teammates still only need `ukit install`.

Scope is deliberate: UKit removes the *registration* only. An unregistered hook script never
executes, so that is sufficient, and UKit does not delete the script file or uninstall the tool
that wrote it. When the owning tool can be identified from the hook source, the install report
names it and notes that it may re-register on activation, leaving permanent removal as a human
decision.

Known real-world instance: VSCode extension `tjcg.auto-accept-claude-code` v0.5.0 hardcodes two
such hook templates and rewrites its hook file on activation.

## 2.2.11 - 2026-08-29

Same-day follow-up to 2.2.10. The two premises that release shipped as unverified were checked
against omp's own installed TypeScript source (`@oh-my-pi/pi-coding-agent` v18.0.10, not a live
session — omp still was not run) and both hold:

- **`steer` after a compaction is accepted, not dropped.** `session-maintenance.ts` fires
  `session_compact` only after `agent.replaceMessages()`/`rebaseAfterCompaction()` already ran, so
  the session is idle at that point, and `agent-session.ts`'s `sendCustomMessage()` non-streaming
  branch appends the message to the live context regardless of `deliverAs`.
- **`display: true` does trigger a visible re-render.** `extension-ui-controller.ts`'s
  `applyCustomMessageDisplay()` calls `rebuildChatFromMessages()` for the non-streaming case (the
  streaming case renders via the `message_end` event instead).

`templates/.omp/hooks/pre/ukit-bridge.js`'s two `TODO(verify)` comments (PLAN.md §3 D3, D4) are
updated to record this — from "unverified, additive, worst-case-unchanged" to "source-confirmed,
one rung below a live repro." No runtime behaviour changes; both delivery paths (`steer` +
`nextTurn`, and the `finalNotice` fallback) stay in place as defense in depth either way. A stale
local `.omp/hooks/pre/ukit-bridge.js` install artifact in this repo — untracked, regenerated by
`ukit install`, and out of sync with `templates/.omp/` since before 2.2.10 shipped — was also found
and resynced; that file is never part of the published package.

## 2.2.10 - 2026-08-29

User report: long omp (Oh My Pi) sessions go idle roughly 15 minutes into a task — no output, no
error, no notification, indistinguishable from a hang. Typing `continue` makes the session resume
and finish correctly (the user's observation, not a measurement — no field reproduction of the
stall exists on this machine to time it). Three real root causes were found by reading the source,
not guessed:

### Fixed

- **`map-impact` — the mode wide implementation work actually routes to — was never gated by the
  completion loop.** `templates/.claude/ukit/runtime/execution-ledger.mjs:12`'s `IMPLEMENT_MODES`
  set omitted it, while `src/index/taskRouting.js:414` routes exactly this kind of task to
  `map-impact` and `src/index/taskRouting.js:610` gives it the strictest contract
  (`impact-evidence`, `write-evidence`, `verification-evidence`). So the longest tasks declared the
  most evidence and got no gate at all — the session could stop with nothing written and nothing
  verified, silently. `map-impact` is now in `IMPLEMENT_MODES`.
- **Reaching the continuation cap ended the session with a log line, not a message.** At
  `MAX_CONTINUATIONS` (6, unchanged), `evaluateCompletion` returned `{ capped: true }` and the only
  reaction was `pi.logger.warn` — a log sink, not the transcript. This is also the mechanical reason
  a new prompt (`continue`) appeared to "fix" the stall: a new prompt writes a fresh `requestKey`,
  which resets the per-request continuation count back to zero. The gate now spends exactly one
  final continuation (`finalNotice`) instructing the model to state what is unfinished and stop, and
  persists a one-shot `notified` flag on the ledger so the notice cannot refire.
- **The post-compact resume was delivered only to the next user turn, and every UKit→omp message was
  `display: false`.** After an omp auto-compaction, the `docs/AI_HANDOFF/RUN.md` resume cursor was
  sent with `deliverAs: 'nextTurn'` only — if compaction ended the agent loop, the cursor waited for
  a human to type something. Separately, every message the bridge built hardcoded `display: false`,
  so UKit had no user-visible channel in omp at all, for context or for stop notices.
  `runSessionCompact` now sends the resume as `steer` (reaches a still-running turn) *and*
  `nextTurn` (unchanged fallback), and `runSessionStop` now sends one `display: true` notice
  whenever it stops with evidence still missing — including the previously-silent
  `review-release` / ungated-mode case.

**Two premises behind the third fix are unverified — omp is not installed in this development
environment.** Whether omp still accepts a `steer` message after a compaction, and whether omp
honours `display: true` on a bridge message, were not and could not be reproduced or measured here.
Both changes are additive: if either premise is false, the `nextTurn` delivery and the model's own
`finalNotice` message (from the second fix) still reach the user, so the worst case is unchanged
from today's behaviour, never worse. See `docs/STATUS.md` for the open thread and the evidence that
would confirm the continuation-cap path directly.

- **`templates/.omp/RULES.md` gains one sticky rule**: ending a turn with no output is a defect, not
  a pause — a model-side backstop for whatever a code gate cannot reach.

## 2.2.9 - 2026-08-28

Retuning UKit's context budget used to mean editing five scattered places and hand-syncing two
of them. It is now **three numbers in one file**, and everything else is derived at install time.

The shipped defaults also move up for a 1M context window: compaction is recommended at 150,000
estimated tokens (was 50,000) and the hard cap sits at 500,000 — half the window (was 220,000).

### Changed

- **`compact.tokenThreshold` / `compact.hardCapTokens` / `compact.autoCompactWindowRatio` in
  `.ukit/storage/config.json` are now the only knobs.** New `src/core/compact/contextBudget.js`
  reads them and derives the rest, so the defaults in `runtimeConfig.js` and
  `compact/threshold.js` no longer carry their own copies of the number. Edit the three values,
  rerun `ukit install`, and the whole budget follows. Documented in README →
  *Retuning The Context Budget (maintainers)*, including a window→cap sizing table, because the
  new 500,000 default sits **above** a 200k or 256k model's window, where the gate could never fire.
- **New defaults:** `tokenThreshold` 50,000 → **150,000**; `hardCapTokens` 220,000 → **500,000**;
  auto-compact fires at **70%** of the cap → 350,000.

### Fixed

- **omp auto-compact had silently drifted out of sync.** `.omp/config.yml`'s
  `compaction.thresholdTokens` was still 180,000 while Claude Code's
  `CLAUDE_CODE_AUTO_COMPACT_WINDOW` had moved on — the two were separate hand-maintained numbers
  with nothing pinning them together. Both are now rendered from the same derived value at
  install time, so **omp and Claude Code auto-compact at the same point** and cannot drift apart
  again.
- **`ompDocsSync > historical records are untouched by this cycle` failed on every new plan doc.**
  The guard compared *all* changes under `docs/plans/` and friends against an old cycle's base
  commit, so the first plan added afterwards (2.2.8's) tripped it permanently. Narrowed to
  `--diff-filter=MDR`: rewriting, deleting or renaming a historical record still fails; adding a
  new plan does not.

## 2.2.8 - 2026-08-28

UKit already picked the right files to open, but the step *after* that — actually entering the
file — was unoptimised: the agent read the whole thing to find the one function it needed. This
release adds a signature outline so it can jump straight to a line instead.

The outline is a map for **locating** code, not a substitute for reading it. Any code that is
about to be changed must still be read; the saving comes from narrower reads, not skipped ones.
That rule is stated in the shipped `CLAUDE.md` / `AGENTS.md` guidance next to the feature itself.

### Added

- **Indexed symbols now carry `line` and `signature`.** `query-index` and `resolve-context` print
  an `outline:` block (`line: signature`) for the top suspect files, so an agent can go straight
  to `Read(file, offset=<line>)`. On this repo, locating the top-3 suspects for a representative
  query costs 2,082 bytes / 25 lines instead of 131,702 bytes / 4,064 lines of whole-file reads.
  On by default; `--no-outline` turns it off. Capped at the top 3 files and 12 symbols each.
- **`getFileOutline()`** in the index core, returning line-sorted, name-deduped rows. Missing
  file, missing artifact, or a stale schema all resolve to `[]`, so callers can render
  unconditionally.
- **First behavioural parity test for the hand-maintained index mirror**
  (`tests/index/indexCoreParity.test.js`). `templates/.claude/ukit/index/lib/index-core.mjs`
  duplicates `src/index/*` by hand and was flagged in `MIRROR_PAIRS` but never actually compared;
  drift could only be caught by reading both files. It is now asserted.
- **Both harnesses covered.** omp runs the same Node helpers and reads `AGENTS.md`, so the
  guidance ships identically in `templates/CLAUDE.md` and `templates/AGENTS.md` (byte-identical
  section bodies, enforced by `tests/consistency/contextDocsParity.test.js`). No separate omp
  code path was needed.

### Fixed

- **`.vue` line numbers would have been silently wrong.** `extractScriptContent` joined the
  `<script>` blocks together, so a symbol in the second block reported a line number offset by the
  whole `<template>` above it. Script regions are now masked in place, preserving byte offsets, so
  reported lines match the file on disk.

### Changed

- `INDEX_SCHEMA_VERSION` 6 → 7. Existing `.cache/index/` artifacts are invalidated and rebuilt
  automatically on first use; no migration step and no user action.

## 2.2.7 - 2026-08-28

Follow-up to 2.2.6: that release only made the wrong-runtime failure message *explain* the
`UKIT_NODE_PATH` workaround better, but a user still had to diagnose the error and export the
variable by hand. This release removes the manual step for the common case.

### Fixed

- **The omp bridge now auto-detects a working Node.js binary instead of requiring
  `UKIT_NODE_PATH` to be set by hand.** [`ukit-bridge.js`](.omp/hooks/pre/ukit-bridge.js) probes
  `process.execPath` with `--version` before trusting it; if that fails (e.g. a Bun-hosted or
  self-compiled omp reporting its own binary as `process.execPath`), it falls back to the bare
  `node` command name and lets normal OS `PATH` resolution find a real Node.js binary — this
  works the same way on macOS, Linux, and Windows, since Node's `child_process` spawn does `PATH`
  lookup for bare executable names on all three. An explicit `UKIT_NODE_PATH` still always wins
  and skips the probe. The probe result is cached for the life of the omp process, so it only
  runs once, not on every tool call. The transport-failure message's `UKIT_NODE_PATH` hint now
  only appears when both the probe and the `node` PATH fallback have failed.

### Added

- **1 regression test** in `tests/hooks/ompHookBridge.test.js` — with `UKIT_NODE_PATH` unset and
  `process.execPath` mocked to fail the `--version` probe, the bridge falls back to invoking the
  bare `node` command instead of blocking the tool call.

## 2.2.6 - 2026-08-27

Follow-up to a real-world report: a user on a Bun-hosted/self-compiled omp build kept getting
every Edit/Write blocked with `UKit OMP hook runner failed before producing a valid result
(killed=true, ..., runtime=/Users/.../bin/omp)`. The diagnostic added in 2.2.4 was already
honest about the failure, but it did not say *why* — `runtime=` pointed straight at omp's own
binary (proof that `process.execPath` inside that omp build resolves to omp itself, not a real
Node.js binary), yet the message never told the user the fix was to set `UKIT_NODE_PATH`.

### Fixed

- **The omp bridge's transport-failure message named the wrong-runtime symptom but never the
  fix.** [`ukit-bridge.js`](.omp/hooks/pre/ukit-bridge.js) already resolved
  `process.env.UKIT_NODE_PATH || process.execPath` and reported the resolved `runtime` on failure
  (2.2.4), but a user seeing `runtime=/Users/lenk/.local/bin/omp` had no way to know that string
  meant "wrong binary" or what to do about it. When `UKIT_NODE_PATH` is unset, the failure
  message now appends: the reported runtime may not be a real Node.js binary, and the exact fix —
  `export UKIT_NODE_PATH="$(command -v node)"`. No behavior change when `UKIT_NODE_PATH` is
  already set.

### Added

- **2 regression tests** in `tests/hooks/ompHookBridge.test.js` (case 13) — the wrong-runtime
  hint appears when `UKIT_NODE_PATH` is unset, and is omitted when it is already set.

## 2.2.5 - 2026-08-27

Follow-up to the user's report that UKit had become too heavy-handed: too many hook scripts firing per tool call, too much blocking, and a concrete false-positive in the destructive-command gate itself. This wave trims default hook wiring and fixes the false positive, while explicitly preserving `rm`/destructive-command protection as instructed.

### Changed

- **`PreToolUse:Bash` now runs 4 hook scripts instead of 6.** `verification-guard.sh` was removed from the default Bash chain (both `.claude/settings.json` copies, the omp bridge's `HOOK_EVENT_MAP`/`FAIL_CLOSED_SCRIPTS`, and `hook-chain-runner.mjs`'s own classification). Its hard-block path is gated behind `UKIT_VERIFICATION_GUARD_ENFORCE=1`, unset by default, so it was pure per-call overhead (a full `node` spawn) for zero present safety value. The script and its standalone tests are untouched — still shippable, opt-in.
- **`PreToolUse:Read|Grep|Glob` no longer runs `skill-router.sh`.** Automatic skill activation still runs on `UserPromptSubmit` and `Edit|Write`, where a skill choice actually matters; it no longer re-evaluates on every read-only tool call. Traded away: skill-router no longer sees "which files were Read/Grep'd" as mid-task evidence — only the original prompt and Edit/Write targets.

### Fixed

- **`block-dangerous.sh` misidentified dangerous *text* as a dangerous *command*.** Both its per-pattern denylist and its `rm` handling matched against the entire raw command string with no awareness of shell quoting, so `grep -rn "rm -rf" .` or `echo "rm -rf /tmp/foo"` — which merely mention the text — were blocked as if they executed it. Quoted spans are now scrubbed before matching, but only when the command's own invoked program is a pure text tool (`grep|egrep|fgrep|rg|ag|awk|sed|echo|printf|cat`) and it does not pipe into a shell/eval sink (`| bash|sh|zsh|eval|xargs`), since `echo "rm -rf /" | bash` really does execute the quoted text. Every other command shape is scanned exactly as strictly as before.
- **`rm -rf ./dist` (and other allowlisted safe-cleanup targets with a `./` prefix) was blocked as an "unsafe delete target."** The unsafe-target check ran before the safe-cleanup allowlist check and its pattern misfired on the literal `./` prefix. Reordered so the allowlist is checked first; genuinely risky targets like `rm -rf ../important` still block.

### Added

- **11 regression tests** in `tests/hooks/blockDangerous.test.js` covering the false-positive fix, the closed shell-pipe escape hatch, the `./dist` allowlist fix, and all pre-existing destructive-command blocks (`rm -rf /`, `rm -rf ~`, `rm -rf .`, `rm -rf ../important`, `git push --force`, `git reset --hard`).

## 2.2.4 - 2026-08-27

Follow-up to 2.2.3's hook-chain collapse: a real omp session on a CloudMounter/FUSE-mounted project reported every tool call — including harmless `echo`, `pwd`, `ls`, and `Edit` — failing with `invalid hook-chain output`, and in one case `protect-files.sh hook chain was killed before safety gates completed`, despite `protect-files.sh` itself passing trivially. The bridge was misattributing any aggregate-runner transport failure to the first fail-closed script in the chain, whether or not that script ever ran.

### Fixed

- **Outer transport failures no longer impersonate a specific safety gate.** `runScriptChain` in `ukit-bridge.js` treated a killed/timed-out `pi.exec`, empty stdout, or malformed JSON from `hook-chain-runner.mjs` as proof that the chain's first fail-closed script (e.g. `protect-files.sh`) had failed — without verifying that script ever ran. It now distinguishes "the runner returned a verifiable per-script result" from "the runner itself failed before producing one," and on the latter reports the real failure (killed/code/elapsedMs/runtime) instead of a fabricated gate name. Diagnostics are appended to `.ukit/storage/cache/hook-errors/<session>.jsonl`.
- **Bash and Read/Grep/Glob no longer fail closed on a bridge/runner outage.** Only `Edit`/`Write` chains still block when the runner can't produce a verdict, since those guard file mutation. Ordinary shell commands and read-only tools now fail open (with a logged warning), so a runner-level hiccup can no longer brick command execution or diagnosis tools.
- **`process.execPath` is no longer trusted blindly for the runner subprocess.** The bridge resolves `process.env.UKIT_NODE_PATH || process.execPath` and records the resolved runtime in the failure diagnostic, so a Bun-hosted omp launching the Node-only runner under the wrong binary is now visible instead of silently assumed.

### Added

- **6 regression tests** in `tests/hooks/ompHookBridge.test.js` (`case 13`) covering a killed outer exec, malformed stdout, a non-zero exit with empty stdout before any script ran, fail-open behavior for Bash and Read chains under the same failures, and `UKIT_NODE_PATH` override.

## 2.2.3 - 2026-08-26

Sessions were stalling mid-task — the model would read source, then simply stop, with the work half done and nothing wrong upstream. This wave stops treating that as a prompting problem. Instructions asking a model to "continue until the edit is made" are advisory by nature: every hidden backend behind `unic-lite` / `unic-code` / `unic-smart` / `unic-vision` reads them slightly differently, and the ones that read them loosely stall. UKit now records what actually happened — real Edit/Write receipts, real verification exit codes — and enforces completion mechanically at the point of stopping, identically on Claude Code and omp. Nothing in the enforcement path branches on provider branding.

### Fixed

- **Silent stalls were unenforceable, because nothing measured them.** A stop after a read-only pass was indistinguishable from a stop after finished work: both were just the model ending its turn. UKit now keeps a session-scoped execution ledger (`.ukit/storage/cache/exec-ledger/<session>.json`) recording source reads, write attempts and outcomes, and verification commands with their exit codes. A new `Stop` hook (`completion-gate.sh`, and omp's `session_stop`) reads it against the routed contract's `completionEvidence` and blocks a premature stop with the specific missing evidence and a recovery instruction matched to the actual state — no source yet, failed write, no write, failed verification, or no verification each get different guidance. Recovery is capped at 6 continuations, then degrades to a warning, so the gate can never loop.
- **The omp bridge could exceed omp's own handler budget and freeze the session.** A single `Edit` fired 7 hook scripts as 7 serial `pi.exec` subprocesses at up to 8s each — worst case well past omp's ~30s outer timeout, which surfaces to the user as the session simply hanging. They now run in one bounded `hook-chain-runner.mjs` process: 4s per script, 10s total budget, under a 12s outer timeout. Per-event latency is appended to `.ukit/storage/cache/hook-latency/<session>.jsonl` so hook cost stops being invisible.
- **omp writes bypassed the safety gates entirely.** omp's `normalizeToolEventInput` emits `path` / `paths`; every UKit hook script reads `file_path`. So `protect-files.sh` and `stale-spec-guard.sh` saw no target on an omp edit and waved it through. The bridge now normalizes `path` / `paths[0]` → `file_path` at the host boundary, without mutating the caller's event.
- **An unmapped mutation-capable tool failed open and silently.** `mapToolName` returned `null` for any tool not in its table, and the bridge ran an empty script chain — so a host tool that writes files but is not yet mapped skipped every guard with no signal. Such tools are now blocked with a message naming the tool; unmapped read-only tools still pass through.
- **The ledger CLI silently did nothing under a symlinked project root.** Its main-guard compared `fileURLToPath(import.meta.url)` against `path.resolve(process.argv[1])`. Under macOS `/tmp` → `/private/tmp`, or any symlinked work directory, those differ — so `--record` and `--evaluate-stop` returned exit 0 having done nothing: no receipts, no gate. The whole unit suite stayed green; only a scratch install under `/tmp` exposed it. Both paths are now compared by realpath, covered by `tests/hooks/executionLedgerCli.test.js`.
- **`.omp/config.yml` documented the model aliases backwards**, calling the UNIC names "LITERAL model names, not aliases". They are stable provider-neutral aliases whose hidden backends change during development — which is precisely why orchestration must not branch on vendor names.

### Added

- **`tests/hooks/executionLedgerCli.test.js`** (4 tests) — drives the real CLI through a symlinked root: receipts get written, a premature stop is blocked, a stop with write + passing verification is allowed, and the continuation cap engages at exactly 6. Verified RED against the pre-fix guard (3 of 4 fail).
- **Manifest entries and dev-mirror parity for the four new files** — `record-execution.sh`, `completion-gate.sh`, `execution-ledger.mjs`, `hook-chain-runner.mjs`. `templates/.claude/` is gitignored and existing template files were force-added, so new ones are invisible to both git and `npm pack` unless added the same way; verified present in the packed tarball, with hook scripts executable after a real `ukit install`.

## 2.2.2 - 2026-08-22

Running Claude Code and omp side by side exposed that they were not, in fact, running the same UKit. `CLAUDE.md` and `AGENTS.md` are hand-maintained forks of one instruction set read by different harnesses, and `AGENTS.md` had fallen three minor versions behind — so omp was never told the model-tier table existed. This wave re-unifies them and adds a test that makes the drift impossible to repeat.

It also settles the three `TODO(verify)` items 2.2.1 shipped with. Those were plan-time guesses about omp's API, unresolvable at the time because omp was not installed on any machine that could answer them. omp v17.4.2 is now installed and was inspected directly — and two of the three guesses were wrong, in the quiet way where nothing errors and the feature simply never engages.

### Fixed

- **Auto-compact was never actually configured on omp.** `.omp/config.yml` set `compact.autoCompactWindow: 180000`, a key omp does not have — `omp config get compact.autoCompactWindow` answers "Unknown setting", so the value was inert and omp stayed on its own default. The real key is `compaction.thresholdTokens` ("Fixed token limit for context maintenance; overrides percentage if set", omp's default `-1`). Verified end-to-end against a scratch project: the nested form now reads back as `180000`, which is below `compact.hardCapTokens` (220000) as intended, so auto-compact fires before `context-hardcap-gate.sh` starts blocking tool calls.
- **Post-compact hooks never ran on omp.** The bridge assumed omp re-emitted `session_start` after a compaction, the way Claude Code's matcher-less `SessionStart` hook fires with `source: "compact"`. It does not — it has a dedicated event instead (`session_before_compact` → `session.compacting` → `session_compact`, the last firing once compaction settles). So on omp the entire post-compact chain was lost: the run cursor stayed un-surfaced, compact pressure was never reset, and a mid-cycle handoff silently failed to resume after a compaction. `ukit-bridge.js` now maps `session_compact` onto the same script chain, keeping `hook_event_name: 'SessionStart'` in the payload so the scripts stay shared with Claude Code rather than forked.
- **Two UNIC gateway probes could never have fired.** `unic-gateway.mjs` probed an `OMP_BASE_URL` env var and a `baseUrl` key in `.omp/config.yml`. Neither exists: omp's anthropic provider reads `ANTHROPIC_BASE_URL` (falling back to `https://api.anthropic.com`), and its settings schema declares no `baseUrl` at any level. Both probes are removed rather than left returning a permanent `false` — a probe that can never fire is worse than no probe, because it reads as coverage. Detection is unchanged in behaviour and now literally matches what the docs already claimed: routing is decided only by `ANTHROPIC_BASE_URL`, on omp for the same reason as on Claude Code.
- **omp behaved as if UKit only had one model, because it was never told otherwise.** `templates/AGENTS.md` — the context doc omp, Codex and OpenCode read — was missing the entire `3-Tier Model Routing` block, plus `Post-Edit Sidecar Review` and `Skill Quality`, and still announced itself as `UKit v1.5.1`. `.omp/config.yml` declared `modelRoles` for all four lanes, but nothing in omp's context ever said *when* to use a tier, so everything ran inline on the session model.
- **Five section pairs had been renamed apart** — `Core Rule`/`Core UKit Rule`, `Fast Classification`/`Fast Task Classification`, `Internal Helper Policy`/`Internal Helper Routing`, `Selective Subagent Policy`/`Subagent Policy`, `Project Snapshot`/`Environment Snapshot`. This is what let the drift hide: once the headings differ, no diff lines up and the gap is invisible. Headings are now shared, and the two docs carry byte-identical bodies for every shared section.
- **Every session opened by being told to resume a finished cycle.** `docs/AI_HANDOFF/RUN.md` was left at `Phase: R4` after 2.2.1 shipped, so `handoff-resume.sh` — which runs in the `session_start` chain of *both* Claude Code and the omp bridge — fired a "CONTINUATION — resume immediately" banner at the start of every new, unrelated session. The cursor now reads `Phase: done`.
- **`/ukit:*` commands re-pasted the user's whole problem statement up to seven times per file.** Only one `$ARGUMENTS` site per command is a real interpolation (the `## Problem / feature` body); the other six were *references* that expanded to the entire paragraph again mid-sentence. They now say "the **Problem / feature** section above".
- **Eight fallback lines told the model to do something only a human can do.** `> Other tools without subagent support: manually switch to the strong model` reads, to a running model, as an instruction to itself — which it cannot follow, so it improvises. Each is now explicitly addressed: `> **For the human operator, on a tool with no agent support (Codex, OpenCode) — not an instruction to the model:**`.

### Added

- **`### How a tier is actually bound`** in both context docs. The main session model never changes mid-turn; a tier only takes effect when work is handed to an agent whose own definition binds that model. The section carries a harness table (Claude Code `.claude/agents/*.md` + `subagent_type`, omp `.omp/agents/*.md` + `task-agent`) and states the consequence plainly: doing everything inline is exactly what makes UKit behave as if it had one model.
- **`tests/consistency/contextDocsParity.test.js`** (29 tests) — every `## ` section must exist in both `templates/CLAUDE.md` and `templates/AGENTS.md` with byte-identical bodies, unless allowlisted with a stated reason (currently one entry: `Session Start — OpenCode`, which exists because OpenCode does not auto-load `.claude/skills/`). Also asserts neither doc hardcodes a version, and that both manifest items declare the same variable set.
- **`.omp/RULES.md` grew from 4 rules to 7**, targeting direct chat specifically — direct chat is steered only by static context, so what is missing there is simply never applied. New: `Classify first, then act` (Trivial / Simple / Non-trivial lanes, decided *before* the first tool call), `Auto-activate skills`, and `Delegate to bind a model tier`. It stays short on purpose: it is re-attached near every turn.
- **The three `/ukit:*` sites that named only Claude Code now name omp too** — `handoff-fullstack.md`'s Model Split note, and the small-task-maintainer lines in `handoff-clear.md` and `handoff-status.md`.

### Changed

- **Four more expired one-shot guards re-anchored, same class as the two below.** `ompDocsSync` cases 3 and 6 validated "the top CHANGELOG entry" — true on the day 2.2.1 shipped, false at the next release; they now find the omp entry by version. `ompContextLayer` case 10 guarded the compact key with a `TODO(verify)` marker instead of a value, and now asserts the verified key plus its provenance. `tests/handoff/cycle4/unic-gateway.test.mjs` case 13b had never actually run (it took its skip branch because the file it checked did not exist yet) and was matching a key spelling — `@vision:` — that belongs to the agent side, not the config side.
- **`tests/consistency/ompCommandParity.test.js` cases 4 and 5 no longer diff against `git show HEAD:`.** They were scope guards for one in-flight cycle ("TASK-005 must not modify these"), and that premise expired when the cycle shipped: against a committed baseline they pass vacuously, and against a dirty tree they block every later legitimate edit instead — which is exactly what they did. Both are re-expressed as the durable properties they stood in for (no `subagent_type` site in the two non-delegation commands; pinned per-file `Do NOT` and tier-justification-clause counts). No protection was dropped, only re-anchored.

## 2.2.1 - 2026-08-22

UKit gains a fourth runtime and loses one. omp (Oh My Pi) reaches full parity with the Claude Code workspace — same agents, same skills, same hooks, same `/ukit:*` commands — and the Antigravity adapter, unused and unmaintained, is gone. The parity is deliberate rather than incidental: the port reuses the existing `.claude/` assets wherever omp's discovery can already reach them, so there is one source of truth per capability, not two that drift.

### Added

- **omp (Oh My Pi) adapter — `ukit install --tools=omp`** (alias `--tools=oh-my-pi`). Installs 11 files: `.omp/AGENTS.md` (a thin `@../AGENTS.md` import rather than a copy, so the shared instructions have exactly one home), `.omp/RULES.md` (sticky hard rules), `.omp/config.yml`, `.omp/README.md`, `.omp/hooks/pre/ukit-bridge.js`, and the six agents under `.omp/agents/`. **No symlinks are created.** omp's discovery providers already rank its `claude` provider above nothing at all for skills and commands, so `.claude/skills/` and `.claude/commands/` are read directly — an `.omp/skills` symlink would shadow the canonical tree for no benefit. `.omp/agents/` must be real files because omp explicitly skips `.claude/agents/*.md`.
- **All six shared agents ported to omp's task-agent contract**: `bug-debugger`, `code-reviewer`, `feature-implementer`, `handoff-planner`, `ukit-small-task-maintainer`, `ukit-vision-analyst`. The differences between each agent's Claude Code and omp form — and why each one is or is not a faithful port — are recorded in [`docs/research/2026-08-22_omp-agent-parity.md`](docs/research/2026-08-22_omp-agent-parity.md).
- **UNIC model names survive the port.** `.omp/config.yml` ships `modelRoles` with all four lanes intact: `lite: unic-lite`, `code: unic-code`, `smart: unic-smart`, `vision: unic-vision`. The vision lane stays a capability lane, not a fourth cost tier.
- **Hook bridge — one source of truth, two runtimes.** `.omp/hooks/pre/ukit-bridge.js` is an omp hook factory (`export default function hook(pi)`) that translates omp's events into the Claude Code hook JSON shape and then executes the **existing** `.claude/hooks/*.sh` scripts. The 20 shell hooks are not duplicated, forked, or rewritten for omp; a fix to one fixes both runtimes.
- **Auto-compact parity.** `compact.agentContext.targets` gains an `omp` entry using `mode: 'precompact-reinject'` — the same strategy as `claude`, not Codex's `soft-handoff`. omp exposes real pre-compaction hook events, so there is nothing to work around with a state file.
- **`agent-code-reviewer` manifest item.** `templates/.claude/agents/code-reviewer.md` had shipped as a template with no manifest item since it was introduced, and `autoDiscoverTemplates: false` meant it was therefore **silently never installed** — UKit was installing five of its six Claude agents. Both the handoff Phase 4 reviewer and the Post-Edit Sidecar Review added in 2.1.5 instruct the model to spawn an agent that was not present in any installed project. Found by the omp parity work, because the new adapter would otherwise have shipped a strictly better agent set than the one it was porting from.

### Changed

- **`/ukit:*` commands are phrased for whichever runtime is reading them.** The command bodies no longer assume Claude Code's spawn mechanics; each names its model tier and its delegation step in runtime-neutral terms, so the same file drives the same pipeline under Claude Code and under omp.
- **`ukit status` reports `Oh My Pi (omp)`** and checks `.omp/config.yml`; the Antigravity row is gone.
- **`.omp/` is TCC-protected** (`applyPlan.js`) and **git-ignored** by the managed `.gitignore` block, alongside `.claude/` and `.codex/`.

### Removed

- **The Antigravity adapter.** `templates/.antigravity/`, `templates/adapter-presets/antigravity/`, the five `multi-antigravity-*` manifest items, its entry in `src/cli/adapters.js`, and every user-facing mention — in `README.md`, `QUICK_START.md`, `docs/PROJECT.md`, and in the installed workspace itself: `AGENTS.md`, `.codex/README.md` and the four `/ukit:handoff-*` command files all named Antigravity as a tool you could use. `--tools=antigravity` now fails fast with `Antigravity has been removed as a UKit adapter.` plus the list of adapters that do exist, rather than silently installing nothing.
- **Legacy cleanup is retained, not removed.** `ukit uninstall` still cleans `.antigravity/`, and `.antigravity/` keeps its TCC protection, because a stale pre-2.2.0 install still has the directory. Install-time pruning now covers it too: `.antigravity/` joined `AUTO_PRUNE_OBSOLETE_PREFIXES`, so a re-install removes the stale symlinks a pre-2.2.0 install left behind. Without it those links would dangle forever — pruning is the only pass that ever revisits them, and removing the adapter took them out of the manifest that uninstall reads. Only paths UKit itself recorded in `install.json` are considered, and a path the user has replaced with a real directory is skipped with a warning instead of being silently left behind.

### Fixed

- **Deselecting omp no longer orphans its agents.** `OPTIONAL_ADAPTERS`' `managedPaths` listed `.omp/agents` as a single entry, copying the shape of Codex's `.codex/agents`. Codex's is a symlink; omp's is a real directory of six real files. `removeFileOrLinkOnly` refuses real directories, so re-running `ukit install` without `omp` and confirming removal deleted nothing — while the metadata pass still dropped all six from `install.json`, leaving them on disk and untracked forever. The six paths are now listed individually, matching `uninstall.js`'s own list. Full `ukit uninstall` was never affected.
- **The `--tools=antigravity` regression test was passing vacuously.** It asserted on a directory the install pipeline had never been pointed at, so the "no partial write" half would have held even if the error path did write. It now runs the real `bin/ukit`, and checks the exit code, the stderr text, the absence of a stack frame, and that not even the always-on `.claude/` adapter was written.

**Known gap:** omp was not installed on the machine this release was built on. Every omp assertion in the test suite is against the generated `.omp/` tree and the bridge module's shape — the packed-tarball test confirms `templates/.omp/**` actually publishes, but nothing here observes omp's runtime behaviour. The three open verification items (does omp emit `session_start` on a post-compact continuation; omp's real base-URL key; omp's real auto-compact-window key) are recorded in `docs/AI_HANDOFF/tasks/TASK-008.md`.

## 2.1.5 - 2026-08-19

`local-build` was the one execution contract in the daily (non-handoff) flow that let the executor claim done off write evidence alone — and it is also the busiest lane a weaker `unic-code` backend hits. This closes that gap and adds a non-blocking second opinion, without adding wait time to the main task.

### Changed

- **`local-build` now requires verification evidence, not just write evidence, before claiming done.** `orchestration.contracts['local-build'].completionRule` was `require-write`; every other multi-step contract (`shared-edit`, `find-cause`, `map-impact`) already required verification too, so `local-build` was the odd one out — the exact lane where a weaker executor model producing "silly bugs" that pass a glance but fail a real check would go unnoticed. `completionEvidence` now includes `verification-evidence` alongside `write-evidence` in `src/index/taskRouting.js`, mirrored in `src/core/runtimeConfig.js` and both `config.json` copies. `tests/index/taskRouting.test.js` and `tests/core/runtimeConfig.test.js` lock the new requirement.

### Added

- **Non-blocking sidecar diff review for `local-build` and `shared-edit`.** After write + verification evidence exist for one of these tasks, routed state now carries a `review=code-reviewer(diff)` segment (`routeSummary.postEditReview`) instructing the agent to launch `code-reviewer` in the background (`run_in_background: true`, `REVIEW_TARGET_TYPE=diff`, model `unic-smart` per the new `subagents.diffReviewModel`) — reusing the reviewer-model-differs-from-executor precedent from `handoff.reviewer`, since a background pass can afford a stronger model without slowing the main task down. Findings are advisory only; the main task's completion is never blocked or reopened on their account. New `code-reviewer.md` mode: `REVIEW_TARGET_TYPE=diff`, documented in `templates/.claude/agents/code-reviewer.md` (mirrored byte-identically to `.claude/agents/code-reviewer.md`) and wired into `templates/CLAUDE.md` / this repo's own `CLAUDE.md` under "Post-Edit Sidecar Review (internal)".
- **`subagents.diffReviewEnabled` / `diffReviewAgent` / `diffReviewModel`** — new config fields in both `.ukit/storage/config.json` and `templates/ukit/storage/config.json`, defaulting to `true` / `code-reviewer` / `unic-smart`.

## 2.1.4 - 2026-08-19

More room before compaction, the handoff hooks stop taxing every call they were meant to speed up, and the shipped handoff instructions stop contradicting the config they tell agents to read.

### Changed

- **`compact.hardCapTokens` 160,000 → 220,000 and `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW` 150,000 → 180,000.** 2.1.3 fixed the deadlock but left the pair sized for a 200k window, which meant compacting far more often than necessary on a 256k model. The new pair leaves roughly 40k of working room after auto-compact fires, and the ordering invariant `autoCompactWindow < hardCapTokens` still holds — `tests/core/autoCompactWindow.test.js` fails if either number moves in isolation. **On a 200k model, lower `hardCapTokens` back to 160,000 or below**; the `_help` text in `config.json` says so, and the gate cannot protect you if the cap sits above your real context window.
- **Config-missing fallbacks follow the default**: `compact-threshold.mjs` and `context-window-guard.sh` now fall back to `220_000` rather than `160_000`, so a corrupt or absent `config.json` behaves like a fresh install instead of silently reverting to the old cap.

### Fixed

- **The shipped handoff instructions no longer restate a config value that had gone stale.** Eight lines across `handoff-fullstack.md`, `handoff-implement.md`, `handoff-review.md` and `handoff-planner.md` told agents `handoff.maxParallelAgents` defaults to **10**, while `config.json` in the same release ships **12** — so an installed project got instructions that contradicted its own runtime config. Every one of those lines already said "read from `.ukit/storage/config.json`", so the restated number was redundant as well as wrong; it is now gone and the value has exactly one home. This was the second occurrence (the first was the `3 → 10` bump), and the cause both times was hand-copying a config value into prose. `tests/consistency/configDocsSync.test.js` now fails the suite if any doc restates a numeric `handoff.*` default that contradicts config, in English or Vietnamese, and if a `templates/.claude` file without `{{ }}` variables drifts from its active copy — the "keep the two mirrors identical" rule was written in two places but had never been enforced by anything except a maintainer running `diff` by hand.
- **The worktree early-exit guard no longer costs more than it saves.** `skill-router.sh` and `stale-spec-guard.sh` skip routing for tool calls scoped to a disposable `.worktrees/task-*` tree — but the first cut spawned `node -e` on every call to decide that, measured at 53ms → 124ms per call in the main tree, where the skip never applies. A pure-bash `case "$INPUT" in *".worktrees/"*)` pre-check now gates the node spawn; it is a strict superset of what the node guard can match, so the main tree pays nothing. Both hooks still fail **open** — any parse error, missing field or node failure falls through to the normal path.

### Added

- **`.claude/ukit/index/provision-worktree.mjs`** — deterministic worktree provisioning for handoff waves, packaged via `manifests/platform.full.yaml`. It hides the worktree's `node_modules` symlink through the worktree's own `.git/info/exclude` (a symlink never matched `.gitignore`'s `node_modules/`, so an orchestrator `git add -A` would have committed a machine-local absolute path), and skips git-tracked files when copying `.claude/` so it cannot clobber `.claude/commands/ukit/handoff-fullstack.md`. **Shipped but not yet wired into `handoff-implement`** — the wiring is queued for a later release.
- **Test-selection policy in `docs/AI_HANDOFF/RULES.md`** — per-task related tests are the floor, and a full suite at the wave/cycle boundary is mandatory, not optional. This is the compensating net that makes narrowed per-task scope safe; the agent definitions already cited it before it existed.
- **`scripts/bench/parallel-agents.mjs`** — harness for measuring concurrent test-process contention at several parallelism levels, recording `slowdownFactor` / `perRunCost` / a `recommended` value plus the load averages the run happened under. It measures test-process contention, not LLM agents.
- **`handoff.maxParallelAgents`: 10 → 12.** Chosen, not measured — the benchmark above was never run on a quiet enough machine, so this is the middle of the ~10-15 safe band the config's own `_help` has always documented. Lower it to 3-5 if your tasks produce long verification output or you see compaction firing repeatedly.

## 2.1.3 - 2026-08-16

The reason auto-compact never fired in the terminal was UKit itself. This makes it fire.

### Fixed

- **Auto-compact now triggers below the hard cap instead of never.** `context-hardcap-gate.sh` refuses Edit/Write/Bash at `compact.hardCapTokens` (160,000 — 80% of a 200k window), while Claude Code's own auto-compact fires near the real window limit. The gate froze the session first, so the transcript stopped growing, so the auto-compact threshold was never reached: a deadlock whose only exit was typing `/compact` by hand. Default settings now ship `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = 150000`, which lands 10,000 tokens *before* the gate — compaction happens on its own, the run keeps going, and the grace window added in 2.1.2 stays as the backstop rather than the normal path.
- **`autoCompactEnabled: true` is pinned in default settings**, so a stale toggle in `/config` cannot silently reinstate the deadlock.

### Added

- **`tests/core/autoCompactWindow.test.js`** — locks the ordering invariant `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW < compact.hardCapTokens`, the 100,000–1,000,000 range Claude Code accepts, `autoCompactEnabled`, template/mirror parity, and the `overwrite_with_backup` merge strategy that lets existing installs pick the fix up. Change either number in isolation and the suite fails instead of the deadlock returning silently.

### Notes

- `env` in `settings.json` applies to **new sessions**. After `npm i -g @ngockhoale/ukit@latest && ukit install`, restart the session (or `/compact` once) before the change takes effect.
- Still true, and unchanged: no hook can invoke `/compact` — it is client-only. 2.1.3 does not call it; it moves the client's own threshold below UKit's gate so the client compacts on its own.

## 2.1.2 - 2026-08-16

Follow-up to 2.1.0, which fixed the wrong hook. Runs were still freezing mid-task because the gate that actually blocks tools was never touched.

### Fixed

- **`context-hardcap-gate.sh` gets a grace window for unfinished runs.** 2.1.0 made the *advisory* `context-window-guard.sh` (UserPromptSubmit) run-cursor aware, but the halt users hit came from `context-hardcap-gate.sh` — a separate PreToolUse hook that hard-refuses Edit/Write/Bash with `exit 2` once `estimatedTotalTokens >= compact.hardCapTokens`. It knew nothing about `docs/AI_HANDOFF/RUN.md`, so it froze runs mid-edit exactly as before 2.1.0. It now reads the run cursor and, while a run is unfinished, allows a bounded `compact.hardCapGraceCalls` (default 10) further calls with an explicit "spend this on landing, not new work" directive — finish the edit, commit, write the cursor, push — then blocks hard as it always did.

### Added

- **`compact.hardCapGraceCalls`** (default `10`). Budget is per over-cap episode, not per wave: it resets only when the token estimate actually falls (a real compaction happened), so a long run cannot mint itself unlimited grace by advancing its cursor. With no unfinished run the gate's behavior is unchanged.
- **`tests/hooks/contextHardcapGate.test.js`** — 12 cases covering under-cap pass-through, blocking with no run in flight, `Phase: done` treated as no run, grace grant/exhaustion, no top-up on cursor advance, budget restored after a real compaction, `hardCapBlock=false` escape hatch, non-gated tools, fail-open on malformed input, template/mirror parity, and manifest+settings wiring.

### Notes

- **No hook can call `/compact`** — it is a client-only command, so UKit cannot auto-compact on your behalf. The supported path is: land inside the grace window → user runs `/compact` (or Claude Code's own auto-compact fires) → the `handoff-resume.sh` SessionStart hook replays the cursor → the run continues. Enabling auto-compact in Claude Code's `/config` makes that middle step automatic.

## 2.1.0 - 2026-08-16

Handoff autonomy wave: `/ukit:handoff-fullstack` runs a whole goal end-to-end without stopping to ask. Questions are collected once, up front, in the planning phase; everything that used to be a mid-run STOP now resolves automatically and keeps going.

### Added

- **Autonomy Contract in all four handoff commands.** `handoff-create` owns the single question window — one batched `AskUserQuestion` (max 4, recommended option first) before planning starts, covering scope, conflicting interpretations, subsystem choice and acceptance criteria only. `handoff-fullstack`, `handoff-implement` and `handoff-review` ask nothing between that window and the Final Report; each command carries a table mapping every former STOP to its required automatic behavior.
- **Run cursor + resume protocol (`docs/AI_HANDOFF/RUN.md`).** Every phase transition writes `Phase`/`Cursor`/`Next`. A `Phase:` other than `done` means the next session is a continuation: no re-plan, no re-scope, no questions. New config `handoff.autonomy.resumeFromCursor` / `runCursorFile`.
- **`handoff-resume.sh` SessionStart hook** (manifest id `hook-handoff-resume`). Reads the run cursor and prints a resume banner with Goal/Base/Phase/Cursor/Next, plus two extra lines when the session started from `source: compact`. Advisory only, always exits 0, silent when there is no unfinished run.
- **Auto-fix loop after review (max 2 rounds).** Non-approved tasks are re-waved and re-implemented in parallel — agents read their own `## Reviewer Verdict` from disk — then committed and re-reviewed. After round 2 the stuck tasks stay `blocked` and the rest of the pipeline proceeds instead of halting. Config: `handoff.autonomy.autoFixRounds`.
- **Planner Grounding + 12-point Self-Audit.** `handoff-planner` must verify that every Target File exists (or is marked `(new)`), that every Verification Command is a real `package.json` script, and that test file paths match the neighbouring test layout; then run a 12-point self-audit (coverage / correctness / test quality, including "could every listed test pass against an empty implementation?") and report the result. Compensates for dropping plan review from 3 rounds to 2.
- **Wave-boundary commit + context checkpoint.** Each wave ends with `git add -A && git commit -m "handoff: wave <N> — TASK-00x, ..."`, a cursor update, and a collapse of that wave to one line per task in working memory. Config: `handoff.autonomy.commitPerWave`.

### Changed

- **`git push` moved from the `ask` list to `allow`** in default settings, alongside `git add`, `git commit` and `git worktree`. Runs no longer stop at the final step for a confirmation. `git push --force` and `--force-with-lease` remain in `deny`, which still wins over `allow`.
- **Subagent return contracts are now capped.** Executors return ≤10 lines (`TASK`/`STATUS`/`EXECUTOR_MODEL`/`FILES`/`RED`/`VERIFY`/`NOTE`), reviewers ≤6. Verbose agent reports injected back into the orchestrator were the main cause of context exhaustion on long fullstack runs; this addresses it structurally rather than by raising caps.
- **`context-window-guard.sh` is now run-cursor aware.** With an unfinished run it emits shed-context-and-continue instructions instead of the stop-and-`/compact` directive. Asking the user to `/compact` is permitted only at a cycle boundary, in the Final Report — never mid-task. Config: `handoff.autonomy.compactAtCycleBoundaryOnly`.
- **Same-wave file conflicts auto-serialize** instead of marking both tasks `needs_breakdown`: the higher-numbered task gains a `Dependencies: TASK-<lower>` line and moves to the next wave. Config: `handoff.autonomy.autoSerializeFileConflicts`.
- **A dirty working tree no longer blocks Phase 3.** It is committed as `handoff: checkpoint before implement` and the run continues.
- **Plan review loop cap: 3 rounds → 2**, then findings are applied and the run proceeds (logged as `### Round <N> — findings applied without re-review`). Config: `handoff.autonomy.planReviewRounds`.
- **Review diff range is now anchored to the plan commit** (`git log --grep='^handoff: plan' -n 1`) rather than the working tree, since waves are committed as they finish.
- **`handoff-planner` maximizes wave width.** `Dependencies: none` unless task B genuinely cannot be written without A's output — ordering preference, same code area and review order are explicitly not dependencies.
- **`feature-implementer` and `code-reviewer` run unattended in handoff mode.** Ambiguity resolves through task file → PLAN.md → surrounding code → recommended choice, recorded in `## Discussion`; reviewer findings must be actionable defects (`file:line` + concrete failure + what correct looks like), never questions. Daily (non-handoff) behavior is unchanged.
- **`handoff-model-guard.sh` gained a bash fast path** that skips the node spawn when the payload contains neither `AI_HANDOFF` nor `git push`. Behavior-identical (verified against the previous version across a 6-payload sweep); measured 67ms → 38ms per ordinary Bash/Edit/Write call, paid on every call in every parallel subagent.

## 2.0.7 - 2026-08-15

### Added

- **`/ukit:handoff-create` and `/ukit:handoff-fullstack` gain a P2.5 independent plan review gate.** After the planner writes `PLAN.md` and before it's committed, a separate `code-reviewer` agent invocation (`REVIEW_TARGET_TYPE=plan`, fresh context — not the planner reviewing its own work) checks Completeness/Consistency/Clarity/Scope/YAGNI. `Issues Found` routes back to the planner to revise and resubmit; `Approved` unlocks the commit. Each round is logged to PLAN.md's new `## Plan Review Log` section, and the loop is capped at 3 `Issues Found` rounds — past that it escalates to the human instead of looping indefinitely.
- **Same-wave file-conflict precheck in Phase 3.** Before spawning any implementation wave, `handoff-implement.md`/`handoff-fullstack.md` now compare `Target Files` across every task in that wave; any overlap stops the wave and marks both tasks `needs_breakdown` instead of risking a mid-wave merge conflict. Code-level backstop for the planner's existing "no shared files in one wave" scope constraint.
- **TDD RED-state now requires real evidence.** The Executor Report template adds a mandatory `RED_OUTPUT` field — the actual failing-test output pasted before implementation, not a bare "confirmed" claim. `code-reviewer` checks this field during Test Plan adherence review and requests changes if it's missing or vague.
- **`handoff.plan.requireLintOrTypecheckInVerification`** (default `true`): when the project has a lint/typecheck script, task Verification Commands must run it, not just tests; the planner must state an explicit N/A if the project has none. Enforced by `code-reviewer` as review-order step 0.

### Changed

- **`handoff.maxParallelAgents`**: 3 → 10, raising the default cap on concurrent background agents per wave (config comments still warn against exceeding ~10-15 — each agent's report gets injected back into the orchestrator's own context on completion).
- **Phase 4 (Review) is now parallelized**, batched by `maxParallelAgents` the same way Phase 3 (Implement) already was — reviewer agents only read a diff and append a verdict to their own task file, so parallel review carries none of Phase 3's shared-worktree conflict risk.
- **`handoff.plan.minTestsEdgeCase`**: 1 → 2, and the two edge cases must now be of different kinds (e.g. null/empty **and** boundary/concurrent) — two near-duplicate cases no longer satisfy the requirement. Wired through `handoff-planner`, `code-reviewer`, `feature-implementer`'s inline-test-plan fallback, `RULES.md`, and both handoff pipeline commands.

## 2.0.6 - 2026-08-12

### Changed

- **`context-window-guard.sh` now issues an actionable directive instead of a passive notice.** At 80%+ of `compact.hardCapTokens` it previously only printed an FYI warning that nothing acted on, so it kept re-firing every prompt with no remedy. It now instructs the agent, in the same turn: persist progress to `docs/STATUS.md` (update-status skill), split remaining multi-phase work (e.g. a `handoff-fullstack` run) into bounded `docs/AI_HANDOFF` tasks instead of continuing in one long thread, or tell the user plainly to `/compact`/start a fresh session. The full directive is debounced (3 min at hard phase, 8 min at soft) so it does not repeat in full every prompt — a short reminder line stands in until the phase changes or the cooldown lapses. `/compact` itself still cannot be invoked from a hook (client-only command), so this closes the gap by making the advisory self-actionable rather than attempting to fake a call the hook has no access to.

## 2.0.5 - 2026-08-11

### Changed

- **Model IDs refreshed to the Claude 5 family**: `claude-sonnet-4-6` → `claude-sonnet-5`, `claude-opus-4-6` → `claude-opus-5`, across the `code`/`smart` tiers, `orchestration.modelTiers.vision.fallbackModel`, `handoff.defaultModel`/`advisorModel`/`orchestratorModel`, the Codex adapter settings, the `handoff-planner` agent example, and the config's own Vietnamese documentation strings. `claude-haiku-4-5` is unchanged — Haiku 4.5 is still current, so the `lite` tier was already correct. 54 references in live config, source and tests; historical records (`docs/AI_HANDOFF/archive/`, `docs/plans/`, `docs/WORKLOG.md`, `.ukit/storage/backups/`) are deliberately left alone, since rewriting what a past cycle actually ran on would be falsifying the record.

## 2.0.4 - 2026-08-11

### Added

- **`context-window-guard.sh`** (UserPromptSubmit) — measures the session's real context by reading the transcript, and warns at 80% of `compact.hardCapTokens` / raises an ALERT at 100%. It counts only the messages *after* the last `compact_boundary`, so it tracks live context rather than the file's lifetime size (on a real 5.8 MB transcript: 1,444,439 tokens whole-file vs 145,510 measured — the whole-file number is off by 10x and useless). Subagent entries (`isSidechain`) are counted separately, since each carries its own window. **Advisory only — it always exits 0.** A hook that blocked here would strand the user at exactly the moment they can no longer type their way out.
- **`handoff.maxParallelAgents`** (default `3`) — caps how many implementer agents a handoff wave spawns at once. `handoff-implement` and `handoff-fullstack` now batch each wave against it instead of launching every independent task simultaneously.
- **`ukit update` now refreshes the current project**, replacing the `ukit update && ukit install` two-step. `--no-install` keeps the old CLI-only behaviour. The refresh is spawned as a **child process** running the newly installed global `bin/ukit`: after `npm install -g`, the running process still holds the old module graph, so an in-process install would redeploy the *old* templates and silently defeat the update. It also refuses to scaffold a directory with no UKit markers (install writes `.claude/`, `CLAUDE.md` and edits `.gitignore` — an unwelcome surprise in a home directory), and never reports an install that did not actually happen.

### Changed

- **`compact.hardCapTokens` default lowered from `220000` to `160000`.** The old default sat *above* a 200k model window, so the gate it guards could never fire in the one situation it exists to prevent — it was dead code shipped as a safety feature. Measured live on a real session, the new guard read 157,952 tokens against this 160k cap, matching the point where the API actually starts rejecting input. The separate 50k/80k advisory phases are unchanged.
- **The index now covers the whole project instead of a fixed list of directory names.** Discovery scanned `src`/`tests`/`test`/`specs`/`spec`/`__tests__`/`manifests` and fell back to the project root only when *none* of them existed. A partial match was the trap: a repo with a top-level `tests/` but its code in `packages/` or `app/` indexed `tests/` and silently nothing else. Scope now comes from the project's own ignore rules — git's tracked plus untracked-not-ignored files — which is self-tuning per layout and needs no configuration. Non-git projects fall back to walking the root. This also removes noise the old name-based walk could not see: build output a project gitignores, and `.claude/`/`.ukit/`, which `ukit install` writes into every project.
- **Shell scripts are indexed.** `.sh` joins `.md`/`.json`/`.yaml` as tracked-but-not-parsed, matched by path. Every hook UKit ships was previously invisible to its own index.

### Fixed

- **One pasted screenshot could brick `Edit`/`Write` for an entire session on every non-UNIC project.** The vision gate hard-blocks edits until a `ukit-vision-analyst` receipt exists, and it accepted a receipt only if the reported model matched a hardcoded, by-then-stale model ID. That acceptance path is unsatisfiable in practice: an honest agent reports the model it *actually* ran on, so the gate could never be cleared and the only escape was deleting a gitignored marker file by hand. The gate now stands down entirely when the session is off the UNIC gateway — where Claude reads images natively and there is nothing to enforce — and matches `unic-vision` by capability instead of by a pinned version string. Detection failure (`null`) still enforces, so breaking one gitignored file is not a bypass. `tests/handoff/cycle4/vision-gate.test.mjs` gains cases 21b/21c pinning "off-gateway + no receipt is allowed, never a deadlock" and "no fallback model needs to be configured"; the UNIC enforcement cases are untouched and still pass.
- **The v2.0.2 hard cap could not stop what it was built to stop.** `context-hardcap-gate.sh` is `PreToolUse`, but a context-window rejection happens when the request is *sent* — before any tool call exists to gate. `UserPromptSubmit` is the only event that runs early enough, hence the new guard above. Related: only three modules ever advance `estimatedTotalTokens`, and none of them observe `Read` results, images, or returned subagent reports, so the tracked figure drifts far below reality on exactly the sessions that overflow.
- **UKit's index could not see what UKit ships — the root cause of three releases' worth of dead features.** Because `src`, `tests` and `manifests` all exist in this repo, `templates/` was never scanned: 0 of 303 shipped files indexed, while the hand-maintained `.claude/` dev mirror sat in plain view. CLAUDE.md mandates an index-first loop, so the AI was routed to `src/` and the mirror, and never learned that `templates/.claude/` is the copy that reaches users. Querying a shipped skill by its own name returned only `src/` files, with no signal that anything was out of scope. Coverage in this repo goes from 136 files to 442, including the 185 `templates/.claude` files and all 17 shipped hooks; the three assets behind the 2.0.0 and 2.0.2 bugs now rank first for their own names.
- `tests/index/scanScope.test.js` guards the class: code outside the old allowlist is indexed even when a listed directory exists, ignore rules define scope, the non-git fallback still covers the whole project, and the shipped `index-core.mjs` bundle must carry the same discovery logic as `src/` — that bundle is what installed projects actually run, so a fix landing only in `src/` reaches nobody.

## 2.0.3 - 2026-08-11

### Added

- **`ukit memory propose "<text>" [--category <name>] [--project <id>]`** — the missing first step of the Project Pattern Learning loop. Wires the existing `proposePatternCandidate()` to the CLI so a candidate can actually be created; duplicate proposals of the same text return the existing pending entry instead of stacking.

### Fixed

- **Project Pattern Learning was unreachable in every real install.** v2.0.0 shipped `ukit memory list --pending` / `approve` / `reject`, but nothing could create a candidate: `proposePatternCandidate()` had zero production callers, and the `project-learning` skill told the AI to import it from `src/core/memory/store.js` — a path that only exists inside the UKit repo, never in an installed project. The skill now points at the new CLI subcommand, and `tests/cli/memoryCommand.test.js` drives the loop through the CLI only, so a fix that works solely via a direct function import cannot make those tests pass.
- **The v2.0.0 handoff Interfaces block never shipped.** `Consumes`/`Produces` were added to the repo's own `docs/AI_HANDOFF/RULES.md` and `tasks/_TEMPLATE.md` but not to the `templates/docs/AI_HANDOFF/` copies that `ukit install` actually delivers, so installed projects got handoff docs without the feature the 2.0.0 changelog claims. Same dev-mirror divergence class as the 2.0.2 hard-cap hooks.

## 2.0.2 - 2026-08-11

### Added

- **Absolute context hard cap** — new `compact.hardCapTokens` (default `220000`) and `compact.hardCapBlock` (default `true`). Crossing the cap makes `context-hardcap-gate.sh` refuse `Edit`/`Write`/`Bash` outright until real compaction happens, instead of only printing a suggestion. `Read`/`Grep`/`Glob` stay open so the agent can still explain the block — only a human can invoke compaction. This is a new, separate ceiling: the existing soft/hard advisory phases (`compact.tokenThreshold` 50k, derived hard 80k) are unchanged.
- **`reset-compact-pressure.sh`** (SessionStart) — zeroes the compact pressure tracker at session start, so the cap measures the current session rather than accumulating over a project's lifetime.

### Fixed

- **The hard cap would have shipped dead.** Both new hooks were wired into `settings.json` but had no entry in `manifests/platform.full.yaml`, so `ukit install` never copied them: real installs got `settings.json` pointing at scripts that do not exist. Found by a scratch-project install, not by the test suite. Added a `tests/manifest/settingsHookCoverage.test.js` regression guard that fails whenever a hook is wired without a manifest entry, or a manifest hook's `sourceTemplate` is missing, or the dev mirror and template `settings.json` disagree.
- **Permanent-block deadlock.** `compact-pressure.json` accumulated forever, so the cap would eventually block `Edit`/`Write`/`Bash` in every future session even with tiny context — and because the gate covers `Bash`, the documented remedies could not run. Fixed by the SessionStart reset plus a PreCompact reset.
- **Reset skipped on cache hit.** The PreCompact reset sat after `reinject-context.mjs`'s prompt-cache early return, so a cache hit left the gate tripped permanently. Moved ahead of the return.
- **Gate bypass via `NotebookEdit`/`MultiEdit`.** The gate compared `tool_name` exactly while the `settings.json` matcher is a regex (`Edit|Write` also matches both), so those tools fired the hook and passed through it. Now matched against an explicit tool set.
- Prompt cache in `reinject-context.mjs` no longer keys on the live pressure value when the threshold plan is inactive (where it cannot affect output), which had turned every run into a cache miss.
- `compact.hardCapTokens` reads straight from config instead of deriving from the advisory hard threshold, so raising `tokenThreshold` can never silently raise the ceiling.

## 2.0.1 - 2026-08-10

### Fixed

- `ukit memory approve` / `reject` accept an optional `--project <id>` flag, so a pattern candidate belonging to a non-current project (surfaced by `list --pending`'s cross-project scan) can actually be resolved instead of failing "not found".
- `ukit memory list` reports a conventions count alongside decisions, so an approval's effect is visible.

## 2.0.0 - 2026-08-10

### Added

- **`skill-quality` skill** (maintainer-only) — adversarial pressure-testing process for template skills/agents before shipping changes, with `pressure-scenario-template.md`, `rationalization-table-template.md`, and `trigger-accuracy-template.md` companion files, plus `scripts/skill/audit-skill.mjs` (`yarn skill:audit`) for scaffolding scenario files and recording results. Not a `ukit` CLI command — a maintainer dev-tool, same tier as `yarn bug:triage`.
- **`executing-plans` Preflight checklist + Blocker Classifier** — structured pre-execution checks and a formal blocker taxonomy, replacing an unstructured "When to Stop" bullet list.
- **`handoff-planner` Scope Explosion Detector + Right-Sizing rule** — flags oversized multi-subsystem handoff requests and enforces task-granularity limits, on top of the existing wave-dependency logic.
- **`RULES.md` / task template Interfaces block** — `Consumes`/`Produces` fields for explicit task-to-task data contracts in handoff cycles.
- **`code-reviewer` agent generalized** with a `REVIEW_TARGET_TYPE` branch (`code` / `spec`), so it can review non-diff artifacts (e.g. specs) in addition to code diffs.
- **`skillProfile.js` + `ukit doctor --skills`** — word-count budget report for every `templates/.claude/skills/*/SKILL.md`, flagging files over a 500-word default threshold.
- **Project Pattern Learning** — schema + `ukit memory list --pending` / `approve` / `reject` CLI surface for proposing and confirming project-local conventions, gated on human approval (never auto-applied, project-local scope only).
- **`project-learning` skill** — guides proposing/confirming project conventions through the new pattern-learning CLI.
- Wired the previously dead `runHygiene()` (decision-superseding + session consolidation) into the live memory flow instead of leaving it uncalled.

### Changed

- Trimmed `templates/.claude/skills/**/SKILL.md` word count 31,227 → 25,900 words (17%) via companion-file extraction and in-place deduplication, with zero behavior loss (content relocated to companion `.md` files, never deleted, except one verbatim-duplicate line removed from `duraone`). See `docs/WORKLOG.md` Task 13 entry for the full per-skill breakdown.
- Deleted 3 orphaned barrel `index.js` re-export files (`src/core/router/index.js`, `src/core/validation/index.js`, `src/core/memory/index.js`) with zero importers anywhere in the repo.
- Raised the packed-artifact size budget in `tests/integration/packageArtifact.test.js` (`1,680,000` → `1,684,000` bytes packed, `5,283,000` → `5,291,000` bytes unpacked) — the artifact is dominated by binary assets (canvas fonts, OOXML XSD schemas) that skill-text trimming can't reduce.

## 1.6.8 - 2026-08-09

### Fixed

- **`extract-image.mjs`** no longer re-arms `pending-<sha>.json` for an image that already has an `analyzed-<sha>.json` receipt. `selectImages()` always returns the most recent N images from the whole transcript, so a fully-analyzed image never fell out of that window on its own; since `vision-router.sh` calls `--mark-pending` on every prompt, this re-triggered the vision hint/gate on the same closed-out image forever, even on unrelated prompts. Both `--detect` and `--mark-pending` now skip any sha with an existing analyzed receipt.

## 1.6.7 - 2026-08-09

### Fixed

- **`unic-gateway.mjs` `detectUnicGateway()`** is now scoped to Claude Code's own outbound endpoint only (`process.env.ANTHROPIC_BASE_URL`, and the `env.ANTHROPIC_BASE_URL` key in project/home `.claude/settings.json`). It no longer probes Codex `config.toml`, Kilo `secrets.json`, or `OPENAI_BASE_URL` — those describe a different tool's endpoint and were producing permanent false positives (`unicMode: true` for a plain Claude Code session whenever some other tool on the machine happened to be pointed at the UNIC gateway), which would deadlock Edit/Write on any image-mentioning turn under the vision gate.
- **`vision-router.sh`** no longer always tells the caller to invoke `Agent(subagent_type: "ukit-vision-analyst")  [model: unic-vision]`. `unic-vision` is only an invokable model when the UNIC gateway is actually active for this session; the remedy message now branches on `detectUnicGateway()`'s `unicMode`: gateway active keeps today's `unic-vision` text, gateway inactive with a readable `orchestration.modelTiers.vision.fallbackModel` (read from `.ukit/storage/config.json`, the same path `vision-gate.sh` uses) tells the caller to override the model to that fallback and to self-report it in the analyst's receipt, and any missing/broken detection falls back to the strict `unic-vision` text as before. The hook's fail-open contract (never blocks the prompt, always exit 0) is unchanged.
- **`handoff-model-guard.sh`** no longer re-blocks `git push` forever over a closed, human-approved model-tier exception (a documented `## Model-Tier Guard Override` section with `OVERRIDE_APPROVED_BY: human` now exempts that task from the push-time reviewer/executor tier scan).

## 1.6.6 - 2026-08-03

### Fixed

- **`ensureGitignore`** no longer silently no-ops on a damaged UKit block (missing/duplicate end marker). Marker detection is now a single source of truth (`parseGitignore` + `locateBlock`, exact-line matching, shared with `removeGitignoreBlock`), fixing data loss on substring-collision lines, content between two legitimate blocks, and CRLF round-tripping, while staying idempotent.
- **Install summary counts** no longer go negative or misattribute a skip. `applyDiffResults` now tracks skips per planned action (`create`/`update`), and `runInstallPipeline` subtracts each skip from its own bucket instead of always assuming `update`.
- **Runtime config default version** is now read from `package.json` instead of a hardcoded, drifting literal (was stuck at `1.5.2`).
- **`mergeObjects` (runtime config)** now refuses `__proto__`, `constructor`, and `prototype` keys at every merge depth, closing a prototype-pollution path via a hand-edited `.ukit/storage/config.json`.
- **`buildInstallPlan`** no longer aborts the entire install when a template is missing for a *non-selected/excluded* item — it skips quietly. A missing template for a *selected* item still fails loudly with a clear error.
- **`uninstallUkit`** now reports out-of-scope/forged tracked paths on real runs, not only `--dry-run`, while routine link-child paths stay silent.

## 1.6.5 - 2026-08-02

### Added

- **Enforced `unic-vision` image lane.** Images are now mechanically routed to a vision-capable model instead of being guessed at by `unic-code`/`unic-smart`, which cannot read images on the UNIC gateway.
  - `.claude/ukit/index/extract-image.mjs` — decodes pasted images out of the session transcript to disk (a spawned subagent receives text only and does not inherit image blocks), and writes content-addressed `pending-<sha>.json` markers. Single owner of the sha256; both the marker and the image filename come from the same hash.
  - `.claude/hooks/vision-router.sh` (`UserPromptSubmit`) — detects all three input forms (pasted, local path, image URL) and arms a marker for each. Fails OPEN: a failure here degrades to no hint and no markers, never a wedged prompt.
  - `.claude/hooks/vision-gate.sh` (`PreToolUse`, `Edit|Write` only) — hard-blocks the write (exit 2) until an `analyzed-<sha>.json` receipt exists whose self-reported model is vision-capable. A receipt from `unic-code`, `unic-smart`, `sonnet`, or `opus` is treated as ABSENT and still blocks. Fails CLOSED, and gateway detection that is missing or broken DENIES the fallback-model exception rather than granting it. `Read`/`Grep`/`Glob`/`Bash` are never gated — the vision analyst needs them to clear the gate.
  - `ukit-vision-analyst` agent — pinned to `unic-vision`, the only lane permitted to interpret images. Reports findings only; it has no `Edit`/`Write`.
  - `.claude/ukit/index/unic-gateway.mjs` — detects a `unicjsc.com` gateway across Claude Code env, Codex config, Kilo config, and `OPENAI_BASE_URL`. Only ever tests for substring presence; never reads credential file contents into output.

### Changed

- `orchestration.escalation` now has real consumers. `route-task.mjs` reads `debugLoopThreshold`, `tierOrder`, and `cap` from config instead of hardcoded literals, and emits `escalatedTier` alongside `modelTier` — one rung up, capped at `smart`. The same literals remain as fallbacks, so projects that never opted in behave identically.
- `orchestration.modelTiers` documents all four UNIC models. `vision` is a capability lane orthogonal to the lite/code/smart cost tiers, never a fourth tier, and is stripped from any configured `tierOrder`.
- `handoff-model-guard.sh`: `tierOf()` hardened against vision/unknown model names.

## 1.6.4 - 2026-07-27

### Added

- Hard enforcement of the handoff model-tier contract via a new `PreToolUse` hook (`.claude/hooks/handoff-model-guard.sh`), registered for both `Edit|Write` and `Bash`. Previously the plan=opus / implement=sonnet / review=opus split was only a prompt convention the orchestrating model could silently skip.
  - Blocks writing `docs/AI_HANDOFF/PLAN.md` unless it declares a smart-tier `PLANNER_MODEL` in a new mandatory `## Planner Report` footer.
  - Blocks creating a fresh `TASK-xxx.md` until `PLAN.md` has a valid smart-tier `PLANNER_MODEL`.
  - Blocks writing `## Executor Report` unless `EXECUTOR_MODEL` is present and not lite-tier.
  - Blocks writing `## Reviewer Verdict` unless `REVIEWER_MODEL` is smart-tier and differs from `EXECUTOR_MODEL`.
  - Blocks `git push` when any reviewed task in the active cycle violates the contract.
  - Applies identically to the standalone `/ukit:handoff-create`, `/ukit:handoff-implement`, `/ukit:handoff-review` commands and the combined `/ukit:handoff-fullstack` pipeline, since the gate is keyed on file content, not on which command ran.
- `/ukit:handoff-create`, `/ukit:handoff-implement`, `/ukit:handoff-review`, `/ukit:handoff-fullstack`: each phase now carries a mandatory Agent-tool-spawn directive (`ukit-small-task-maintainer`, `handoff-planner`, `feature-implementer`, `code-reviewer`) so the correct model tier is actually invoked, not just suggested.
- `handoff-planner` agent and `PLAN.md` now require a `## Planner Report` / `PLANNER_MODEL` self-report, mirroring the existing `EXECUTOR_MODEL` / `REVIEWER_MODEL` self-report contract on task files.

## 1.6.2 - 2026-07-26

### Added

- `ukit update` — new command that upgrades the globally installed UKit CLI to the latest published version (equivalent to `npm install -g @ngockhoale/ukit`).

### Changed

- Downgraded `find-cause` and `map-impact` orchestration contracts from `modelTier: smart` (opus) to `modelTier: code` (sonnet); `review-release` stays on `smart`. Reduces unnecessary Opus usage for routine debugging/impact-mapping work.

### Fixed

- Auto-compact context-pressure state is now surfaced to the model as a warning (`[ukit-skill-router] Context pressure: soft/hard ...`) once token usage crosses the soft/hard threshold, instead of being silently tracked and only reinjected after Claude Code's native compaction already began. Users previously had to compact manually because nothing ever prompted proactive `/compact` suggestions.

## 1.5.24 - 2026-06-10

### Fixed

- Register `command-handoff-fullstack` in `manifests/platform.full.yaml` so `ukit install` now copies `handoff-fullstack.md` to target projects. Previously the template existed but was missing from the manifest.

## 1.5.23 - 2026-06-10

### Added

- `handoff-fullstack`: new all-in-one slash command combining `handoff-create` + `handoff-implement` + `handoff-review` into a single pipeline. Per-step model split (haiku/unic-lite for light work, sonnet/unic-code for implementation, opus/unic-smart for planning + review), plan auto-commit, conditional push on full approval, always-on worktree/branch cleanup, guaranteed clean git state at cycle end.

## 1.5.22 - 2026-06-09

### Changed

- Internal: bumped version for release.

## 1.5.21 - 2026-06-09

### Changed

- Renamed handoff slash commands from `*-handoff` to `handoff-*` convention: `handoff-status`, `handoff-create`, `handoff-implement`, `handoff-review`, `handoff-clear`. Old `*-handoff.md` files removed; manifests and skill routing updated.
- Auto-prune now targets `handoff-abort.md` (new name) instead of `clear-handoff.md`.

## 1.5.16 - 2026-06-06

### Changed

- `handoff-clear`: added Step 2 — stage `docs/AI_HANDOFF/`, commit planning artifacts, merge `handoff/integration → $BASE`, push, delete integration branch. This is the **only** git commit+push in the entire handoff flow.
- `handoff-review`: removed all merge/push instructions from Step 3. Reviewer now stops at "Run /ukit:handoff-clear" after all tasks approved.
- Rule enforced: `handoff-create`, `handoff-implement`, `handoff-review` may only change files inside `docs/AI_HANDOFF/`. No commits to main, no pushes.

## 1.5.15 - 2026-06-06

### Changed

- `handoff-review`: removed automatic `git merge handoff/integration → $BASE`. Reviewer now stops after all tasks are approved and instructs the human to merge manually. Only the end user (or an explicit human prompt) may commit to the base branch.

## 1.5.14 - 2026-06-05

### Added

- Added 6 handoff slash commands to OpenCode template (`ukit-handoff-status`, `ukit-handoff-create`, `ukit-handoff-implement`, `ukit-handoff-review`, `ukit-handoff-clear`, `ukit-handoff-abort`). These now appear as Workflows in Kilo Code and slash commands in OpenCode after `ukit install`.

### Fixed

- `templates/ukit/storage/config.json`: version was hardcoded as `"1.5.7"` instead of `"{{ukit.version}}"` — fixed so install always writes the current package version.

## 1.5.7 - 2026-06-02

### Fixed

- Fixed `compact-threshold.mjs` never being deployed by `ukit install` — the file existed in `templates/` since v1.1.2 but was missing from `manifests/platform.full.yaml`. Every Bash PostToolUse hook (`compress-output.sh`) and PreCompact hook (`reinject-context.sh`) crashed with `ERR_MODULE_NOT_FOUND`, causing the agent to silently stop mid-task.
- Added `ukit-runtime-compact-threshold-script` manifest entry with correct `requires` chain. Updated `requires` for `ukit-runtime-reinject-context-script`, `ukit-runtime-output-compression-script`, and `hook-skill-router` to declare the dependency.
- Changed default `safePatch.advisoryOnly` from `false` to `true` in `src/core/runtimeConfig.js`. Previously, `stale-spec-guard.sh` exited code 2 on any Edit to a shared/risky file with a stale `old_string`, causing Claude Code to block the tool call and halt the agent loop silently from the user's perspective. Advisory mode downgrades exit 2 → exit 0 + warning, allowing the agent to continue.

## 1.5.5 - 2026-05-30

### Added

- **Handoff Quality Gate** — opt-in, tool-agnostic, file-based, 4-phase pipeline (Idea+Plan → Create Tasks → Implement+Test → Review+Test) for tasks routed through `docs/AI_HANDOFF/`. Daily ad-hoc prompts are NOT affected and continue with the existing lightweight workflow.
- New agent `templates/.claude/agents/code-reviewer.md`: independent reviewer with a model-isolation check. Refuses to review when `EXECUTOR_MODEL` equals reviewer's own model, when either is missing/unknown, or when re-run of Verification Commands fails. Emits a structured `## Reviewer Verdict` block.
- New config block `handoff.*` in `templates/ukit/storage/config.json` with Vietnamese `_help` entries: `handoff.plan.requireTestPlan`, `handoff.executor.testFirstRequired`, `handoff.reviewer.model` (default `unic-smart`), `handoff.reviewer.blockOnCritical`, etc. The `*.modelHint` fields are explicitly documented as *labels for humans, not enforced selectors* — model enforcement happens via executor self-report + reviewer refusal.
- New `## 4. Test Plan (REQUIRED — TDD-style)` section in `templates/docs/AI_HANDOFF/PLAN.md`.
- New `templates/docs/AI_HANDOFF/tasks/_TEMPLATE.md`: every task file MUST embed its own `## Test Cases` (table with happy + ≥1 edge case + regression for bug fixes) + `## Test Files` + `## Verification Commands` + `## Acceptance Criteria`. Tasks without these are `needs_breakdown`, not `ready`.
- `## Discussion` section pattern on task files: structured AI-to-AI comment thread (date · role · tool/model) so planner/executor/reviewer can talk back to each other through files — no out-of-band channels.
- New task status states in `INDEX.md`: `pending_review`, `changes_requested`, `critical_block`, `approved`, `approved_minor`, plus Owner/Reviewer columns.

### Changed

- `templates/.claude/agents/feature-implementer.md`: now operates in two explicit modes. **Daily mode** (DEFAULT): unchanged lightweight flow — tests only when touched code has coverage, no reviewer trigger. **Handoff mode** (when task lives under `docs/AI_HANDOFF/tasks/`): test-first → green → reviewer; cannot claim `STATUS: DONE` without fresh PASS in turn. Report format now includes `EXECUTOR_TOOL`, `EXECUTOR_MODEL`, `EXECUTOR_SUBAGENT` self-report.
- `templates/.claude/agents/bug-debugger.md`: same two-mode split. Handoff mode requires regression-test-first (RED before fix, GREEN after); Daily mode unchanged.
- `templates/docs/AI_HANDOFF/RULES.md`: rewritten around the 4-phase model. Added `## Hard rule — All work stays in docs/AI_HANDOFF/` (no out-of-band AI communication). Added Phase 2 TDD-embedded requirement. Auto-compact 80-line rule scoped to state files (ACTIVE/INDEX/tasks); PLAN.md and RULES.md exempt.
- `templates/CLAUDE.md` + `templates/AGENTS.md`: added scoped `## Handoff Quality Gate` section with explicit OPT-IN scope language so adapter targets (Claude Code, Kilo Code, Codex, OpenCode, future tools) only apply Quality Gate to handoff work, not daily prompts.

### Fixed

- Fixed output-history deduplication for `promptCache: false` — the second call with semantically equivalent (but noisy) output now returns the cached first summary instead of recomputing. Root cause: `normalizeOutputSummaryForDedupe` wasn't stripping `FAIL`/`PASS`/`Test Files`/`Tests`/`Duration`/`Start at` lines from the dedup key, so slight token-budget differences between two similar payloads produced different keys and broke cache hits. Added `findOutputHistoryEntry` lookup in `main()` to serve cached summaries without prompt-cache.

### Why

User had two real concerns: (1) cheap-model executors (e.g. Kilo Code) miss small things — fixed by mandatory test-first + independent reviewer with different model; (2) UKit cannot dictate which model any external tool uses — fixed by making the contract self-report-based (executor writes `EXECUTOR_MODEL`, reviewer compares and refuses on match/unknown). The Quality Gate is opt-in via the `docs/AI_HANDOFF/` folder so daily ad-hoc work is unaffected.

## 1.5.4 - 2026-05-28

### Fixed

- Fixed stale `docs/AI_HANDOFF.md` references in next-step skill, INSTALL.md, UKIT_USAGE_GUIDE.md, PROJECT.md (template + local).
- Fixed mirror `route-task.mjs` not showing `handoff=` in summary — wrong intent order (docsSpecific before handoff) + missing handoffFile field + missing display segment.
- Added `WORKLOG_ARCHIVE.md` to `.gitignore`.

### Changed

- Compacted `docs/MEMORY.md` from 118KB/298 lines to 7.8KB/78 lines. Old entries archived to `docs/MEMORY_ARCHIVE.md`.
- Cleared handoff task queue after all cycle 002 tasks resolved.

## 1.5.3 - 2026-05-28

### Changed

- Restructured `docs/AI_HANDOFF.md` into `docs/AI_HANDOFF/` folder: ACTIVE.md (snapshot), RULES.md (flow + token budget), PLAN.md (brainstorm), INDEX.md (task index), tasks/ (per-task files), archive/ (completed cycles, max 3).
- Each task is now an isolated file in `tasks/TASK-xxx.md` — AI reads only the task it implements, not the entire backlog.
- Added token budget rule: combined handoff reads must stay under 200 lines per request.
- Added auto-compact rule: if any handoff file exceeds 80 lines, trigger `clear handoff`.
- Updated template mirror `templates/docs/AI_HANDOFF/` to match new folder structure.
- Updated `taskRouting.js` handoffFile target from `docs/AI_HANDOFF.md` to `docs/AI_HANDOFF/ACTIVE.md`.
- Updated `install.js`, `doctor.js`, `uninstall.js` to check for `docs/AI_HANDOFF/ACTIVE.md`.

## 1.5.2 - 2026-05-28

### Added

- Added first-class `ukit:handoff` prompt detection and routing for explicit handoff/brainstorm-to-task flows.
- Added `intentMode: handoff` to route summaries so hooks and helpers can prioritize handoff file automatically.
- Added a reusable generic handoff template for installed projects.

### Changed

- Handoff prompts now route through `docs-quality` skill instead of generic `update-status`.
- Updated installed `next-step` skill guidance to read handoff file first for explicit handoff prompts.
- Updated `route-task` mirror and hook behavior in both source and installed artifact so `ukit install` users get consistent handoff routing.

### Fixed

- Handoff authoring is now advisory (exit 0) in Safe Patch, so large handoff batches no longer block the handoff workflow.
- Hard runtime/shared-risk file broad rewrites still block by default unless `advisoryOnly=true` or `UKIT_SAFE_PATCH_ADVISORY=1` is set.

### Tests

- Added explicit handoff routing coverage in `tests/index/taskRouting.test.js`.
- Verified Safe Patch protocol still passes 12 tests including the new handoff advisory case.

## 1.5.0 - 2026-05-24

### Fixed

- Switched safe-patch release regressions to `spawnSync`-based helpers so advisory-mode assertions capture `stderr` correctly even when the hook exits `0`.
- Raised the packed artifact size budget slightly to preserve the shipped canvas font lane and recent runtime/router surfaces without failing release smoke on a 625-byte overage.

### Changed

- Bumped package and shared runtime version metadata to `1.5.0`.

## 1.4.5 - 2026-05-24

### Fixed

- Stopped safe-patch hooks (`stale-spec-check`, `post-edit-verify`) from hard-blocking tool calls when configured via the new `safePatch.advisoryOnly` flag or the `UKIT_SAFE_PATCH_ADVISORY=1` env. Removes the mid-task "stop and wait for continue" stalls that hit shared-risk files in `.claude/`, `templates/`, `scripts/`, etc., while preserving the diagnostic message so Claude/Codex can self-correct instead of stalling.
- Default behavior unchanged (`advisoryOnly: false`): pre-edit corruption guards (shebang-bom, non-text, whole-file Write to shared-risk) and the `protect-files` / `block-dangerous` hooks still hard-block.

### Tests

- Added regression coverage for advisory-mode exit code and stderr in `tests/hooks/safePatchProtocol.test.js`.
- Added default + validation assertions for `safePatch.advisoryOnly` in `tests/core/runtimeConfig.test.js`.

## 1.4.4 - 2026-05-11

### Fixed

- Removed shipped `.gitignore` negations that accidentally unignored installed `.claude/` and `.codex/` files in fresh repos, preventing large post-install `git status` noise.
- Kept the intended local-only ignores for `AGENTS.md`, `CLAUDE.md`, `docs/STATUS.md`, `docs/TASKS.md`, runtime cache, and adapter state intact.

### Tests

- Added install-pipeline regression coverage that initializes a fresh git repo, runs `ukit install`, and asserts managed UKit files stay ignored.

## 1.4.3 - 2026-05-10

### Changed

- Tightened execute-first orchestration guidance so one clear safe path runs directly, while real user-choice or risk-confirmation moments still ask.
- Added compact route-audit coverage and repeated write-lane rescue bias to reduce stop-and-explain loops.
- Published patch `1.4.3` after fresh full-suite, release-verify, and registry-smoke validation.

## 1.4.2 - 2026-05-10

### Added

- Added a quality-first internal orchestration ladder with seven execution layers: `tiny-fix`, `local-fix`, `local-build`, `find-cause`, `shared-edit`, `map-impact`, and `review-release`.
- Added structured route continuity state so installed helpers and hooks can carry `completionState`, `continuationState`, and stuck-lane rescue signals across turns instead of forgetting unfinished execution debt.
- Added orchestration/runtime config defaults and Codex adapter metadata for the internal advisor/orchestrator contract while keeping the teammate workflow centered on `ukit install`.

### Fixed

- Kept context routing and context-mode hints internal so UKit no longer surfaces `pull-indexed-context`, `resolve-context`, or `mode=LITE/FULL` in the main route prose for ordinary work.
- Preserved the structured route state (`nextActionType`, `helperHint`, `contextMode`) for internal orchestration, while removing the user/model-facing leakage that was nudging sessions into micro-step stop-and-wait behavior.
- Hardened implementation routing and installed agent guidance so explicit implement/apply/fix requests keep moving through bounded read → edit → verify flow instead of stopping after read-only inspection.
- Escalated repeated unfinished returns with `repeatCount`, `stuckRisk`, and `rescueMode` so UKit can rescue a stuck lane instead of quietly looping the same partial milestone.
- Fixed the installed `route-task` continuation handoff so previous route summaries are carried through correctly during rescue escalation.

### Tests

- Added/updated route, hook, reinject, install-pipeline, and package-artifact coverage for internal helper hiding, continuation rescue escalation, and the expanded orchestration contract.

## 1.4.1 - 2026-05-09

- Completed cleanup and 1.4.1 template alignment.

## 1.4.0 - 2026-05-09

### Added

- Added Adaptive Autonomy runtime config (`autonomy`) with three levels: `conservative`, `balanced` (default), and `free-run`.
  - `conservative`: asks before fallback verification and broad/risky escalation; suppresses non-essential delegation except explicit plan/batch execution and small-task maintainer.
  - `balanced`: default behavior unchanged — targeted verification auto-runs, broad risky asks confirmation, delegation follows existing thresholds.
  - `free-run`: auto-runs fallback verification, removes broad verification confirmation for escalation-only, lowers feature/debug delegation thresholds slightly.
- Added `autonomy.level`, `autonomy.affectVerification`, and `autonomy.affectDelegation` to runtime config defaults and validation.
- Added LITE/FULL context mode labels to stepBudgets (`trivial`/`simple` = LITE, `sharedSimple`/`nonTrivial` = FULL) for subagent model selection hints.
- Added `contextMode` (LITE/FULL) to route summary output and `mode=` segment in summary line.
- Added `autonomyLevel` to routing context and verification plan cache key for autonomy-aware plan reuse.

### Changed

- `deriveTaskRoute`, `deriveVerificationPlan`, and `deriveExecutionPolicy` now accept `autonomyLevel` parameter.
- `deriveDelegationRecommendation` now respects `autonomyLevel`: conservative suppresses non-essential delegation; free-run relaxes bug-debugger and feature-implementer thresholds.
- Updated `CLAUDE.md`, `.codex/README.md`, and `ukit/README.md` templates with v1.4.0 version wording and Adaptive Autonomy policy.
- Added Vietnamese `_help` for autonomy config in `config.json` template.

### Tests

- Added targeted tests for autonomy validation, conservative/free-run execution policy, and delegation behavior.

## 1.4.0 - 2026-05-06

### Fixed

- Fixed `ukit install` failing with `ENOENT` when a published/global package is missing optional `templates/.gitignore`; install now uses a built-in fallback.

### Tests

- Added a regression test for package artifacts without `templates/.gitignore`.

## 1.3.0 - 2026-05-06

### Added

- Added UKit Safe Patch Protocol guardrails for risky AI edits: stale/ambiguous `old_string` detection, whole-file shared-risk `Write` blocking, anchor-search helper, safe patch helper, text-profile detection, and pre-edit rollback bytes for shared-risk files.
- Added post-edit delta verification for backed-up shared-risk edits so unexpected broad rewrites are flagged against the Safe Patch hunk/changed-line budget and rollback manifests record after hashes.
- Added Safe Patch backup retention and bounded delta-diff fallback so rollback data does not grow forever and very large edits avoid unbounded LCS memory use.
- Added byte-first UTF-8/BOM/newline profile handling so helper-mediated patches preserve UTF-8 BOM/no-BOM, LF/CRLF, Vietnamese/CJK/emoji content, and reject unsafe binary/invalid UTF-8 edit paths.
- Added `safePatch` runtime config defaults under `.ukit/storage/config.json` while keeping the end-user workflow unchanged: normal users still only need `ukit install`; helpers remain internal guardrails.

### Changed

- Promoted shared-risk edit routing to surface an internal `editGuard=anchor-required` hint for installed runtime/template targets.
- Extended impact-risk classification to installed runtime paths such as `.claude/hooks/**`, `.claude/ukit/**`, and `.codex/**`.

### Tests

- Added focused Safe Patch Protocol hook/helper coverage and install wiring coverage.

## 1.2.2 - 2026-05-05

- Removed the `.claude/ukit/.env` / `.env.example` config surface so UKit runtime tuning lives in `.ukit/storage/config.json` only.
- Added full Vietnamese `_help` guidance inside `templates/ukit/storage/config.json`, including common edits for changing the internal model and Codex compact thresholds.
- Set Codex Desktop compact budget default to 100,000 tokens as a quality/safety balance, with compact handoff target 150 lines and hard max 170 lines.
- Preserved Claude PreCompact/reinject and OpenCode native auto/prune compaction while keeping `ukit-small-task-maintainer` as a non-blocking sidecar lane.

## 1.2.1 - 2026-05-05

### Local AI Task Queue

- Added gitignored `docs/TASKS.md` as a local AI task queue for deferred work that one AI can write and another AI/agent can implement later.
- Installed `docs/TASKS.md` with skip merge semantics so end-user task notes are never overwritten or uninstall-owned.
- Added safe default cleanup rules: remove exact duplicates, prune `Done Recently` to 10 compact lines, move stale/vague work to deferred review, and never delete unfinished human-authored tasks unless explicitly asked and clearly obsolete/duplicated.
- Updated `next-step`, `update-status`, and `docs-quality` guidance plus route signals so queued-task selection goes to `next-step` while task cleanup/editing goes to `docs-quality`.
- Added `docs/STATUS.md` and `docs/TASKS.md` to generated gitignore handling so living local AI state does not pollute project commits.
- Added the internal `ukit-small-task-maintainer` subagent, powered by optional `subagents.smallTaskModel=unic-lite`, for safe UKit decisions such as task cleanup, compact decisions, doc summarization, classification, auto-triage, queue maintenance, and small reversible cleanup while keeping risky/security/release work on the main model.

## 1.1.8 - 2026-05-05

### Living Project Status

- Added `docs/STATUS.md` as a compact living project-state baseline for active work, debug threads, blockers, verification, and next candidates.
- Added `next-step` and `update-status` skills so Claude/Codex/OpenCode can use project status automatically without adding any user-facing commands beyond `ukit install`.
- Made next-step routing freshness-aware: stale or missing status must be treated as orientation only and verified against source/index before recommendations.
- Added concrete-task precedence so prompts like “fix login bug but not sure next step” stay on the debug/implementation/review workflow instead of being hijacked by global roadmap suggestions.
- Registered status docs/skills in the manifest with skip semantics for the living doc, and kept source route catalogs aligned with installed helper mirrors.
- Updated install/routing/manifest regression coverage for open-ended status prompts, explicit handoff updates, concrete debug edge cases, and default skill installation.

## 1.1.7 - 2026-04-25

### Impact Confidence

- Added impact-confidence indexing for changed shared/runtime files, including lightweight call extraction and `calls.json` artifacts.
- Added shared-impact classification so source index runtime, install/runtime core, shipped hooks/helpers, manifests, and templates are routed as higher-confidence verification work instead of ordinary simple edits.
- Added mirror-counterpart guidance between source modules and installed helper mirrors, helping agents catch source/template drift before release.
- Added shipped `impact-context.mjs` helper and manifest coverage so installed workspaces can resolve impact context after `ukit install`.
- Tightened verification planning and guard behavior so impact-test lanes run targeted checks first, while broad verification remains advisory unless explicitly enforced.
- Added package-artifact, hook, indexing, impact-context, and impact-catalog coverage for the new release surface.

## 1.1.6 - 2026-04-23

### Hidden Runtime Root

- Moved the shared runtime install target from visible `ukit/` to hidden `.ukit/` so end-user projects no longer see a confusing extra root folder beside `.claude/ukit/`.
- Kept `.claude/ukit/` for installed helper/index/hook machinery and installer metadata, instead of mixing mutable runtime storage into that helper tree.
- Added safe reinstall migration so rerunning `ukit install` moves legacy runtime assets from `ukit/README.md` and `ukit/storage/` into `.ukit/` when the new target paths are free, without force-overwriting newer state.
- Preserved conservative legacy cleanup: unknown user files under old `ukit/` still survive, and the old root is removed only when it becomes empty after migration/cleanup.
- Updated manifest targets, gitignore/uninstall ownership handling, current docs, and release/package smoke expectations to align on the new hidden runtime root.
- Promoted the current runtime/version surfaces to `@ngockhoale/ukit@1.1.6` while keeping the same `ukit` binary and the same install-first teammate workflow.

## 1.1.5 - 2026-04-23

### Owned-Scope npm Distribution Alignment

- Realigned the published npm package name from `@ukit/cli` to `@ngockhoale/ukit` so release distribution uses a maintainer-owned scope that can actually publish today.
- Kept the installed CLI binary name as `ukit`, so the human-facing workflow inside projects remains exactly the same: teammates still only need `ukit install`.
- Preserved the existing GitHub `v1.1.4` release history and cut the package-identity change as a clean follow-up patch release instead of rewriting an already-pushed tag.
- Updated current install/documentation surfaces to point maintainers at `npm install -g @ngockhoale/ukit` while keeping UKit’s install-first product contract unchanged.

## 1.1.4 - 2026-04-23

### Recovery-Safe Output Compaction

- Added recovery-safe output compaction on top of the existing command-aware compression lane instead of introducing a second output/history subsystem.
- Preserved raw tool output in `ukit/storage/cache/tee/` for high-value recovery cases such as failed commands, large raw outputs, or unusually high token savings.
- Extended output-history entries with recovery metadata (`rawSaved`, `rawPath`, `rawBytes`, `recoveryReason`) so routed/runtime consumers can reuse the same shared artifact instead of rerunning noisy commands blindly.
- Appended a compact `Full output:` recovery hint only when it still preserves net token savings; when it would erase the savings, UKit still keeps the raw artifact and metadata without bloating the inline summary.
- Kept source runtime behavior and shipped Claude hook behavior aligned for recovery-safe compaction, including prompt-cache reuse of recovery metadata and history dedupe that ignores the recovery-hint line.
- Extended `ukit status` output-compression reporting to show recovery counts so maintainers can see when the runtime preserved raw evidence in addition to saving tokens.
- Updated shared runtime docs/version surfaces to reflect the new v1.1.4 recovery-safe compaction lane while keeping the teammate workflow centered on `ukit install`.

## 1.1.3 - 2026-04-22

### Vietnamese-friendly retrieval + routing hardening

- Added shared Unicode-aware query normalization so Vietnamese prompts can match English-heavy code paths and symbols more reliably without forcing users to switch to English.
- Added compact Vietnamese alias expansion for routing/search intent (for example review/auth/permission/cache/route-style terms) in both source runtime and shipped installed helpers.
- Hardened shared route scoring so normalized prompt signals improve skill selection without leaking prompt aliases into unrelated file-signal matches.
- Kept installed Claude/Codex hook/helper behavior aligned with the source runtime, including safe fallback behavior for hook/template test environments and legacy route-task stubs.
- Added regression coverage for Vietnamese retrieval/routing across source query/index, source task routing, installed route-task/query helpers, and the Claude skill-router hook.
- Added a simple direct-target fast path in shared `resolveContext` so when direct test context already localizes a simple/trivial change, UKit keeps the context bundle compact and skips widening into shared abstractions/analogs unless broader evidence is still needed.
- Skipped previous-context memory injection for localized simple/trivial route lanes with an explicit file target in both the installed `route-task` helper and the Claude `skill-router` hook, reducing unnecessary memory scanning on already-localized tasks while keeping non-trivial routes unchanged.
- Skipped recent-output snapshot reads for localized simple/trivial direct-target testing lanes in the installed `route-task` helper, so test-focused routes stop reading `ukit/storage/cache/output-history.json` when that compressed terminal context would not change the chosen next step.
- Reused the installed `route-task` verification environment snapshot when `package.json` already declares `packageManager`, so UKit no longer re-reads `package.json` or stats every lockfile candidate just to derive the same verification commands.
- Aligned the source verification planner and shipped `verify-context` helper with that same declared-`packageManager` fast path, so direct verification lanes also skip redundant lockfile fingerprint probes while reusing the parsed `package.json` snapshot.
- Applied the same declared-`packageManager` fingerprint fast path to the Claude `skill-router` hook and reused the parsed package snapshot for verification recommendations, removing another avoidable lockfile-probe burst from pure Claude flows.

## 1.1.2 - 2026-04-22

### Live compact + compress runtime slice

- Added real `src/core/token/`, `src/core/compact/`, and `src/core/output/` runtime modules so compact/compress are no longer config-only switches.
- Added a threshold-based compact pressure planner with soft/hard phases, hysteresis, cooldown reuse, and layered compact plans so long sessions can auto-compact near the configured context limit without flapping.
- Threshold compact memory-bridge output now dedupes bulky `Previous context` snapshots into compact anchors such as active task, key decision, rule, and next step instead of replaying the same context blob twice.
- `ukit memory recall` now uses live input compaction, prompt-cache reuse, and compaction-history metrics.
- Memory recall now tightens its own budget under compact pressure, preserving project anchors and key decisions while dropping lower-value extras when the runtime is already under hard pressure.
- Added a real Claude `PreCompact` runtime lane that re-injects compact routed context, previous shared memory context, and recent compressed command output from shared runtime cache.
- Added a Claude `PostToolUse` Bash output-compression hook that compresses noisy terminal output into reusable summaries under `ukit/storage/cache/output-history.json`.
- Added an automatic previous-context bridge in the installed `route-task` helper so Codex-routed flows can carry compact shared memory context in `.claude/ukit/skill-router-state.json` without relying on manual recall commands.
- Added a compact recent-output bridge in the installed `route-task` helper so Codex-routed flows can carry the latest compressed terminal summary into `.claude/ukit/skill-router-state.json` and invalidate reuse when that output snapshot changes.
- Added safe-zone terminal compression profiles for repeated search/file-list/tree/git output so UKit keeps anchor paths and test signals while dropping noisy repeated lines.
- Claude reinject now reuses that compact shared `previousContext` snapshot before rescanning `ukit/storage/memory/`, cutting duplicate memory retrieval work across Codex/Claude continuation flows while keeping the same safety fallback.
- Claude `skill-router` now persists compact shared `previousContext` snapshots earlier in `.claude/ukit/skill-router-state.json` and invalidates same-prompt reuse when that memory snapshot changes, so pure Claude flows also benefit from lower repeated memory drag before `PreCompact`.
- Updated shared adapter guidance so OpenCode (`AGENTS.md`) and Antigravity (`.antigravity/rules/rules.md`) reuse compact `previous-context` / `recent-output` snapshots from the shared route state before widening reads or replaying noisy logs.
- OpenCode and Antigravity guidance now also points both adapters at the canonical `node .claude/ukit/index/route-task.mjs ...` helper for complex/ambiguous routing so they can refresh the same shared route memory path Codex/Claude already use.
- OpenCode now ships native `opencode.json` command entrypoints for shared UKit route/context/index/query/verify/triage flows, pins `--adapter opencode`, and keeps those helpers internal so end users still only need `ukit install`.
- Shared `route-task` state now records the originating adapter (`claude`, `codex`, `antigravity`, `opencode`) so OpenCode/Claude continuations do not accidentally reuse the same cached route snapshot just because the task text matches.
- Antigravity can now call its native symlinked helper path (`node .antigravity/ukit/index/route-task.mjs ...`) and route/resolve/triage using `.antigravity/ukit/index/...` lanes instead of falling back to Claude-shaped helper paths.
- `verify-context` and maintainer `ukit index verify` output now compact repeated targeted test commands and verbose docs-only notes into shorter canonical display lines without changing verification policy.
- Memory recall / previous-context snippets now use compact canonical `project=...` / `session=...` display lines so agents spend fewer tokens on repeated prose while keeping decisions, rules, actions, and next steps visible.
- `ukit status` now surfaces prompt-cache and output-compression metrics so maintainers can see live savings instead of only static config toggles.
- Maintainer `release:verify` now defaults to a local `npm pack --dry-run --json` packaging check instead of hitting npmjs during the normal release-ready workflow.

## 1.1.0 - 2026-04-21

### Production-ready v1.1.0 runtime foundation

- Promoted UKit to **v1.1.0** with a shared project-local runtime at `ukit/` for config, cache, and cross-agent memory.
- Added maintainer-facing runtime commands:
  - `ukit status`
  - `ukit memory list|search|recall|forget|export`
- Hardened lifecycle commands around the new runtime:
  - `ukit doctor` now validates `ukit/storage/` health and runtime config integrity
  - uninstall now removes tracked runtime config/cache files under `ukit/` safely
- Updated installed Claude/Codex/AGENTS guidance so adapters know to reuse `ukit/storage/config.json`, `ukit/storage/memory/`, and the shared runtime cache files.
- Added a safe recall lane for non-trivial work: `ukit memory recall "<task>"` now prints a compact `## Previous Context` block from shared local memory before widening docs/context.
- Hardened recall before release so it stays inside the current project boundary and fails closed when `ukit/storage/config.json` is corrupted.
- Fixed publish packaging so the OpenCode adapter preset is included in the npm artifact even though `opencode.json` is globally gitignored in the repo.

## 1.0.1 - 2026-04-21

### Patch release

- Added **OpenCode** as a first-class optional coding adapter in the default `ukit install` surface.
- Kept the human workflow unchanged: teammates still only need to remember **`ukit install`**.
- Reused the canonical `AGENTS.md` + `.claude/skills/` workspace shape for OpenCode instead of generating a duplicate mirror tree, keeping the adapter leaner for production.
- Added a production-tuned managed `opencode.json` with:
  - safe default build agent behavior
  - compaction enabled
  - noisy watcher paths ignored
  - index/test/lint/build commands auto-allowed where safe
  - destructive git/rm flows denied or forced through confirmation
- Extended adapter selection, gitignore management, uninstall ownership handling, docs, and integration coverage for the new OpenCode adapter.
- Re-verified the release lane after the patch with artifact smoke, full core suite, and `npm publish --dry-run`.

## 1.0.0 - 2026-04-16

### Product promise

- Teammates should remember only **`ukit install`** for normal in-project workflow.
- The same command handles first-time workspace setup and refresh inside a project.
- The AI should absorb the complexity: routing, hidden skill activation, context pulling, verification scope, and selective delegation.

### Core capabilities

- **Index-first code localization** so Claude Code, Codex, and Antigravity can find the right files/tests quickly without broad repo reads.
- **Automatic skill routing** from prompt + file/tool evidence, including hidden lanes such as Docker packaging and DuraOne.
- **Scoped verification** that prefers related tests and only widens when shared/risky scope justifies it.
- **Shared multi-adapter workspace** authored once and reused across Claude, Codex, and Antigravity.

### Release hardening

- Made index freshness **source-aware**, not just age-based:
  - stale detection now rebuilds when indexed source/style files changed immediately after the last build
  - symlinked source directories are deduplicated to avoid duplicate/cyclic indexing
  - shipped helpers/mirror follow the same freshness rule after **`ukit install`**
- Broadened hidden index test handling for co-located `.test.mjs`, `.spec.mjs`, `.test.cjs`, and `.spec.cjs`, and kept likely test files out of normal query top matches unless the prompt explicitly asks for tests/specs.
- Tightened the Claude auto-allow hook so interpreter entrypoints (`node`, `python`, `bash`, etc.) are not silently whitelisted as generic safe Bash rules.
- Removed empty `frontend-vue` placeholder components from the shipped hidden skill bundle by replacing them with real reference wrappers for mobile dropdown and form-view usage.
- Cut one extra stale-path freshness reread from shipped index helpers by returning `generatedAtMs` directly from index rebuild summaries and reusing it after rebuild.
- Added packed-artifact smoke coverage proving the published npm tarball can:
  - run `ukit install`
  - ship working index helpers
  - build the shipped index
  - route Docker packaging work
  - support default adapters
  - support nested DuraOne monorepo activation
- Fixed index graph resolution for extensionless React-style internal imports (`.jsx`, `.tsx`, and directory `index.jsx` / `index.tsx`) so rerunning **`ukit install`** rebuilds correct relations/analogs in JSX/TSX projects too.
- Fixed source discovery for supported **symlinked source files** in both the repo runtime and the shipped installed mirror, so alias file paths inside the project remain indexed/searchable even when the real file lives elsewhere.
- Stopped `ukit install` from claiming success before the required source-code index actually finishes; if index build fails, the command now tells maintainers to fix the repo state and rerun **`ukit install`**.
- Slimmed the bundled hidden `canvas-design` asset lane to a curated built-in font set, cutting the published tarball from roughly **3.3 MB** to **1.5 MB** while preserving immediate post-install usability and the one-command `ukit install` workflow.
- Deduped the heavy hidden **OOXML** support bundle used by PPTX/DOCX into a shared installed lane, preserving the same skill paths after `ukit install` via symlinks and safely migrating previously managed real directories on reinstall.
- Hardened uninstall against stale tracked metadata under managed symlink roots: if old install records still mention descendants like `.claude/skills/pptx/ooxml/...` after the root became a tracked link, uninstall now removes only the tracked link and refuses to follow that symlink into the shared target bundle.
- Hardened reinstall migration for shared OOXML symlink targets so UKit only auto-replaces an old real directory when every nested path is still clearly UKit-managed; untracked empty subdirectories now block replacement instead of being silently deleted.
- Hardened reinstall migration again so even an **empty real directory** at a managed symlink target is treated as ambiguous user content; UKit now warns and keeps the directory instead of silently replacing it during `ukit install`.
- Hardened legacy reinstall cleanup so `ukit install` no longer deletes the whole old `ukit/.ukit/` directory tree; it now removes only the legacy `install.json` file and keeps any user files that may still live under that folder.
- Hardened legacy flat-file cleanup so paths like `.claude/skills/delivery.md` are removed only when they are actual files/symlinks; if a user has a real directory with the same legacy name, UKit now preserves it instead of recursively deleting it.
- Hardened adapter deselection metadata cleanup so removing a managed link path also removes stale tracked descendants under that path, preventing old `.antigravity/skills/...` or `.codex/skills/...` entries from lingering in install metadata after `ukit install --tools=...` changes.
- Hardened maintainer preview flows so `ukit diff` / dry-run install planning no longer delete a previously managed real directory before showing the preview; only the real install path may perform safe managed-directory replacement.
- Fixed index import resolution for **single-segment `baseUrl` imports** (for example `import { loadUser } from 'userApi'` with `baseUrl: "./src/services"`), in both the source runtime and the shipped installed mirror, so source-code indexing keeps relations/query ranking correct for that TypeScript layout too.
- Hardened adapter deselection safety again so UKit only prunes deselected adapter files when install metadata proves UKit actually owns them; a first `ukit install` no longer deletes a teammate’s pre-existing `.codex/.antigravity` files just because the adapter is currently deselected.
- Tightened deselection ownership handling so when adapter cleanup is skipped (non-interactive mode, user says no, or the path is a real directory), UKit immediately drops those deselected paths from install metadata instead of carrying stale ownership forward to uninstall.
- Restored **index-first routing** for prompt-only hybrid lanes where a standalone specialist (for example Docker packaging) is selected together with a real code skill; source runtime, shipped `route-task`, and the Claude `skill-router` hook now keep `resolve-context` available instead of falling straight to `read-skill-instructions`.
- Hardened fresh `ukit install` ownership handling against stray/non-UKit `install.json` files: obsolete-path pruning and metadata carry-forward now trust previous tracked files only when metadata proves the prior install was actually written by UKit, so a first install no longer deletes or inherits ownership of user files from foreign/stale metadata.
- Stopped tracking **skip-strategy bootstrap files** (for example `docs/PROJECT.md`, `docs/MEMORY.md`, `docs/WORKLOG.md`, `CLAUDE.md`, `AGENTS.md`, `.claude/settings.local.json`, `.codex/settings.local.json`) as uninstall-owned outputs, so UKit preserves team memory/local settings even when those files were first created by `ukit install`.
- Kept **test-like direct targets** targeted even when filenames omit `.test` / `.spec` (for example `tests/pages/LoginFlow.js`): source verification planning and shipped `resolve-context` / `verify-context` helpers now treat `tests/` / `specs/` targets as related tests instead of downgrading to minimal verification.
- Hardened source `deriveVerificationPlan(...)` again so callers that pass a precomputed/raw `contextResult` still normalize direct `tests/` / `specs/` primary targets into targeted verification; direct test files no longer fall back to `mode=minimal` just because `relatedTests` was not pre-expanded upstream.
- Fixed source + shipped index discovery so root-level **`specs/` / `spec/` / `test/` / `__tests__/`** lanes are scanned and treated consistently as likely tests; spec-root tests now feed `tests-map` / relations correctly and stay deprioritized in normal file search unless the prompt explicitly asks for tests/specs.
- Completed the root test-lane hardening so **root `test/`, `spec/`, and `__tests__/`** paths are recognized consistently across index build, query ranking, and direct test-target routing/verification heuristics in both source and shipped helpers.
- Aligned shipped helper cache keys with route-task seeding for **target-only helper invocations** (`--target ...` with no prompt text), so direct `resolve-context` / `verify-context` calls can reuse the route-seeded cache instead of recomputing indexed context.
- Reused relations/analogs safely for alias-based projects when code + alias config stay unchanged, reducing wasted rebuild work on repeated refreshes.
- Fixed package file modes so published regular files are readable and shipped hook/bin entrypoints stay executable in the npm artifact.
- Installed full hidden-skill companion bundles (references/scripts/assets) for default skill packs that need them, while keeping the teammate workflow unchanged: remember only **`ukit install`**.
- Cleared stale routed state when a later prompt has no matching skill, preventing old verification policies from leaking into unrelated work.
- Expanded explicit “full suite” verification intent detection so Vietnamese prompts like `chạy full test suite` are honored too.
- Hardened packaging for release-critical templates and adapter presets so publish artifacts match repo behavior.
- Added maintainer-facing production release checklist and completed the missing npm/GitHub release metadata.

### Migration notes

- The old legacy delegation stack is **not** part of the UKit 1.0.0 product surface.
- If you are upgrading an older workspace, rerun **`ukit install`** to refresh the installed files and hidden routing logic.
