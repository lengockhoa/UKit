# Concurrency / throughput checkpoint — 2026-10-22 (continuity record)

Not AUTO-002 (owner's file, untouched). Companion to `UKIT_AGENT_CONCURRENCY_OPTIMIZATION.md` (R1–R5). Where this file and R5 differ, this file governs.

## 1. Goal and authorization
- Original goal: debug and improve active-agent throughput of the BAGuide/OMP workflow; fix identified errors first, then decide on concurrency.
- Owner authorized: a UKit guidance/validation patch compatible with OMP for the bash-call error (no further question needed); no OMP binary edits, no change to the meaning of user commands, no hot patch into the running BAGuide session; any code/instruction fix must reach npm plus a consumer check. **No paid pilot before owner approval. No dispatch or edit in BAGuide.**
- Closed gate cases (3.4.57–3.4.60) are not reopened without new evidence.

## 2. Releases
- 3.4.60 (da3ddc85, tag, GitHub Release, npm parity, clean-consumer replay PASS): background completion needs the host `<task-notification>`; the output-file footer is only a cross-check. Background capture produced a receipt in the previous session.
- 3.4.61: omp bash call-shape guard (see §3). Status: see §8 - 3.4.61 RELEASED 2026-10-22: commit `d99d92e1` on main, tag `v3.4.61`, GitHub Release (latest), npm `@ngockhoale/ukit@3.4.61` (`dist-tags.latest` = 3.4.61). `node scripts/release/verify-release.mjs --post-publish` exit 0 (package.json = registry = 3.4.61). The first `npm view` after publish still showed 3.4.60 (cache/propagation; publish ran once); `--prefer-online` showed 3.4.61.
- Verifier: one bare `yarn release:verify` run as a host background task, host task-notification exit 0, log footer `[exited with code 0]`, 642 files / 9674 passed / 3 skipped, 432 s. The Stop gate repeatedly reported the verification as "ran in a pipeline" even though the command had no pipe (root cause traced in §12: missing Read ingestion, not the `cd ...;` prefix); not loosened, noted as a gate false-positive candidate.
- Consumer check (clean `npm i @ngockhoale/ukit@3.4.61`): guard blocks name+timeout and name+async, allows finite+timeout, service+ready and the corrected retry; `withTransientFsRetry` with a 5 ms deadline rethrows after 1 call; STALL-02 text present in shipped CLAUDE/AGENTS templates. macOS/Node 22 only; the live omp service-allowed path is still unverified.
- 3.4.62 RELEASED 2026-10-22 (wording only: `maxParallelAgents` semantics in the handoff commands): commit `ad4b7580`, tag `v3.4.62`, GitHub Release, npm 3.4.62 (registry API showed it after ~75 s; publish ran once). Bare `yarn release:verify` host-notification exit 0, 642 files / 9674 passed, 419 s; `verify-release --post-publish` exit 0; clean consumer install has the new wording in all three commands and the guard still blocks/allows correctly..

## 3. Bug closed — omp bash `name` + `async`/`timeout`
- Evidence: BAGuide 1,771 service-mode errors / 6,541 bash calls; failing calls all carry `name` + `async`/`timeout`; 0 failures out of >4,700 calls without `name`; 66 retries that dropped `name` succeeded.
- Schema (omp 18.12.5, read from `/Users/lenk/.local/bin/omp` strings, bash `execute`): `name` non-empty = service mode; `async===true` or any `timeout` => "Service mode does not accept async or timeout; use ready.timeout for readiness."; no `name` => `async`/`timeout` valid, `ready` only ignored with a warning. Readiness field is `ready: {log|port, timeout}` (seconds). Service output is read via `proc://<name>`.
- Fix: `template_project/.claude/ukit/runtime/omp-bash-call-guard.mjs` + bridge `tool_call` hook (block-only, stateless) + STALL-02 instruction line in core.md (rendered to CLAUDE/AGENTS). Tests: `tests/hooks/ompBashCallGuard.test.js`.
- Live smoke (isolated temp project, omp 18.12.5): hook runs BEFORE the host validator (name+timeout blocked with the UKit text); finite command and the corrected retry ran. Genuine service NOT verified live (model kept adding `timeout`; one attempt hung, stopped, no leftover process).
- Flaky `transientFsRetry` root cause: `Date.now()` deadline vs early `setTimeout` -> extra attempt; fixed with `performance.now()` + injected clock tests.
- Earlier capability statement: the bridge can block (`runToolCall` returns `{block, reason}`), proven by the existing `task` preflight. Whether omp runs `tool_call` hooks before its own validator for every call is unverified live; where it validates first, this is guidance only, not hard enforcement. The session running in BAGuide keeps its old UKit until it is updated and restarted.

## 4. Review freshness (R5.3 follow-up)
- Reproduced at UKit level: review PASS, then a later product edit, then Stop. Existing test `tests/hooks/playbookReview.test.js` "an approval that predates a later product edit is stale" (12/12 pass): `review-stale`, verdict NOT_PASS, because `reviewer.seq > changeSeq` is required. So for the feature-implementation playbook a source change after approval does NOT stay accepted.
- Bash-mutation path now reproduced for real (git fixture): `sed -i` via Bash -> changeSeq up -> `review-stale` + `edited-after-verification`; test `playbookReviewBashMutation.test.js`.
- Not reproduced: a false PASS. Limit: this is ordering by ledger sequence (any later successful write invalidates, including unrelated files); there is no per-diff hash. The BAGuide INDEX queue is a separate process-level ledger and is not UKit-enforced. No patch made.

## 5. Concurrency timeline reliability
R5.1's "peak 9, lower bound" is RETRACTED: it assumed delivery == completion. Real start/end exist in the child transcripts (child starts 0-5 s after launch; child's last assistant message = real end; reported duration matches within 1 s). Measured: delivery lags completion for auto-delivered jobs (median 5.8 s, p90 57 s, max 2,498 s, 18 jobs > 120 s); jobs collected via `wait` do not (median 0.0 s, max 0.5 s). Details in §9.

## 6. Decision (concrete)
- Shipped to cut waste: the bash guard (about 27% of BAGuide bash calls were self-inflicted errors).
- Cap: keep `handoff.maxParallelAgents` as is. Config=2 was not what limited the session (it ran up to 9 children by the delivery-based estimate; actual maximum depends on §9). Raising the cap is not justified by slot-bound waiting.
- Instruction clarity: `maxParallelAgents` text should state (a) main is outside the cap, (b) the cap is total children across roles, (c) it applies per wave/review set in handoff commands only. Prompt-level text only, no hook counts children. Shipped in 3.4.62 (see §10).
- Rolling dispatch: weak evidence now exists (steps with 0-1 children while 5 candidate tasks were queued), but runnability is unverified and the main may have been legitimately busy. Treat as a pilot question, not a finding.
- Cap: do not raise on throughput grounds; the session ran up to 14 children without the cap acting. The open question is the cost/benefit of many reviewers, not a higher cap.

## 7. Pilot (prepared, NOT run; needs owner approval; revised 2026-10-22, pass 3)
Status: fixture and probe are in `docs/analysis/concurrency-pilot/`. Probe passes (cap 2 peak 2, cap 4 peak 4, 12/12 jobs exit 0). Fixture is red by design (4 files, ModuleNotFoundError at collection). No paid run.

Withdrawn: the earlier 1.3M-per-arm child-only proposal and extrapolated cost figures; they excluded the main session and were not a whole-workflow budget. The revised allocation below is a ceiling proposal, not a forecast from BAGuide medians.

### 7.1 Enforcement (external, not omp config)
- The proposed harness must enforce its cap with the external admission semaphore demonstrated by the mock probe, `docs/analysis/concurrency-pilot/semaphore-probe.mjs`. Every child process (across all roles: implementer, reviewer, retry) is counted; a spawn happens only when `active < cap`.
- Deterministic probe: `run-probe.mjs` (cap 2 and 4, 12 mock jobs). Result: peak 2 at cap 2, peak 4 at cap 4, 12/12 started and exited 0.
- What this does NOT prove: that omp's own `task` tool honors `task.maxConcurrency`. The omp setting exists (default 32, 0 = unlimited) but I did not find a runtime gate for it in the binary and did not run a live probe. Therefore the pilot cap must come from the harness semaphore, and the host setting is not relied on. This is an explicit limitation, not a UKit runtime fix.
- Pre-run preflight (must pass before arm A): (1) run `run-probe.mjs`, expect the peaks above; (2) confirm the harness wraps every child spawn in the semaphore (no direct spawn path); (3) record the omp version and effective host concurrency configuration as context only (do not invent a CLI subcommand).

### 7.2 Complete proposal and admission limits
- Concrete workload/spec/review, same-snapshot isolation, pinned models/effort, budgets and stop protocol: [pilot README](concurrency-pilot/README.md). Four disjoint fixtures exist, not a request for owner-selected live tasks.
- Per arm: main 100k + four impl ×50k + four review ×50k + retry reserve 100k = **600k non-cache input+output**; pair **1.2M**. Cache-read separately **4M/arm**, cache-write **200k/arm**. Sum-of-disjoint-fields conditional budget **4.8M/arm, 9.6M/pair**, not a dollar cap. 45 min/arm, 90 min pair.
- Raw input/output/cacheRead/cacheWrite must be reported separately; normalize only after provider schema confirms overlap/exclusivity. Never add totalTokens to its components or job cumulative counters to message usage. Historical ~145k review-job cumulative tokens do not prove a ≥100k-input request.
- Full serialized input <100,000/request (main/routine/children); token count and worst-case output reservation BEFORE every request. Close admission/cancel/terminate supervised process groups at ceiling; preserve results, mark incomplete. Mock process semaphore is verified, but real-host request metering/reservation/cancellation wiring is a **pre-paid preflight requirement**, not claimed implemented. Unsupported full-request counting/usage semantics -> no paid start.
- Both arms must pass all frozen AC + integrated tests and current independent review. B provisionally favorable only with ≥20% speed gain, no extra rework/quality loss. Single pair preliminary. Owner decision is only whether to fund this bounded proposal; no pilot executed.

### 7.6 PENDING_LIVE dependency rule (open)
- Convention text (`EXECUTION_LEDGER.md`: IMPLEMENTED_LOCAL_PENDING_LIVE = queue-local verified, live pending canonical M2) and `TASK_WRITING_GUIDE.md` (dependencies copied from INDEX) do not state whether PENDING_LIVE satisfies a dependency. Not inferred from status. Runnable-task count in §9 is therefore unverified.

## 8. Release status
- 3.4.61 RELEASED 2026-10-22: commit `d99d92e1` on main, tag `v3.4.61`, GitHub Release (latest), npm `@ngockhoale/ukit@3.4.61` (`dist-tags.latest` = 3.4.61). `node scripts/release/verify-release.mjs --post-publish` exit 0 (package.json = registry = 3.4.61). The first `npm view` after publish still showed 3.4.60 (cache/propagation; publish ran once); `--prefer-online` showed 3.4.61.
- Verifier: one bare `yarn release:verify` run as a host background task, host task-notification exit 0, log footer `[exited with code 0]`, 642 files / 9674 passed / 3 skipped, 432 s. The Stop gate repeatedly reported the verification as "ran in a pipeline" even though the command had no pipe (root cause traced in §12: missing Read ingestion, not the `cd ...;` prefix); not loosened, noted as a gate false-positive candidate.
- Consumer check (clean `npm i @ngockhoale/ukit@3.4.61`): guard blocks name+timeout and name+async, allows finite+timeout, service+ready and the corrected retry; `withTransientFsRetry` with a 5 ms deadline rethrows after 1 call; STALL-02 text present in shipped CLAUDE/AGENTS templates. macOS/Node 22 only; the live omp service-allowed path is still unverified.

## 9. Timeline and review-latency evidence
Source: fork report `/tmp/gate-evidence/r6/report.md` (one pass over the 654,955,846-byte log; BAGuide untouched).
- Peak concurrent children: **14** from real child intervals (827 unique-id jobs); 15 launch->delivery (upper bound); 14 by the R5 method. Peak 2026-10-20T06:25:04Z (10 reviewers in one call at 06:24:04Z, a scout, then 4 more reviewers). >2 children ran ~22.4 h of the 62.2 h with any child active (36%).
- Unknown: 5 ids without usable child timestamps, 2 without a delivery record, 70 reused ids without a transcript interval; `ScoutPipQueue` 27.4 h span vs 89 s duration unresolved.
- Cap binding: **no**. No task call was refused or queued (844 results; only 28 "Unknown eval tool(s)" + 2 invalid-JSON errors). `handoff.maxParallelAgents: 2` exists in BAGuide only as planner-agent text, a hook warning string and PLAN docs; it is not an omp key. The real omp key is `task.maxConcurrency` (omp 18.12.5 binary: default 32, 0=unlimited; not set in BAGuide `.omp/config.yml` or `~/.omp/agent/config.yml`, which suggests default 32 but does not establish the running value; observed peak 14 is consistent, not proof). So: >2 workers occurred (yes), cap=2 bound (no), config=2 applied to this workflow (not enforced; text-only; not shown to have been followed).
- Review latency (420 code-reviewer jobs): median 623 s (R5's 571 s superseded), p90 1,641 s, max 4,200 s. Six sampled jobs: observed tool time 0.5-11% of wall time; the remainder is assistant-message generation time, NOT labelled provider wait (no telemetry). Only 2/6 ran tests, none repeating an implementer/sibling test command. Main-supplied prompts are small (204-1,116 chars); reviewers re-read 11-126 files themselves. Consecutive reviews of one task overlap in ~2-14 files. Biggest lever candidate: reviewer re-reading, not tests or prompt size (hypothesis, not proven).
- Slot use: of 21,008 main assistant steps, 2,966 had 0 children running, 4,581 had 1, 5,182 had 2, 8,279 had >2. Idle moments with <2 children while main worked: 2026-10-22T03:30:45Z, 04:16:10Z, 06:01:45Z, 06:21:58Z (0 children).
- Runnable backlog (read-only check 2026-10-22 07:26Z, INDEX statuses; BAGuide untouched): the earlier "5 runnable" is NOT supported. PIP-P11-06 is already IMPLEMENTED_LOCAL_PENDING_LIVE (not queued). PIP-X-09 (deps P3-12, P10-02 both DONE_VERIFIED, Gate A) is the only queued task whose deps are all DONE_VERIFIED. PIP-X-11 depends on P7-01 and P6-06 (both IMPLEMENTED_LOCAL_PENDING_LIVE) and Gate A + CFR:B-03; PIP-P10-08 on P10-03 (pending-live); PIP-P4-10 on P4-09 (pending-live). PENDING_LIVE convention (checked 2026-10-22): `EXECUTION_LEDGER.md` defines IMPLEMENTED_LOCAL_PENDING_LIVE as queue-local verified with live/deploy acceptance pending the canonical M2 gate; `TASK_WRITING_GUIDE.md` says dependencies are copied from INDEX and not to add ordering-only deps. No BAGuide text found that explicitly says PENDING_LIVE satisfies a dependency, so whether it does is UNKNOWN and the runnable count below assumes it does not (conservative). X-09 and P10-08 both touch `usePipTelemetry.ts`, and the BAGuide tree has uncommitted changes (Gate A "no overlapping owner" unverified). Therefore neither five runnable tasks nor a one-task upper bound is established. Dependency readiness and ownership remain unverified; the independent fixture pilot does not depend on this backlog.

## 10. Next concrete steps
1. 3.4.61 and 3.4.62 published, parity and consumer replay verified; 3.4.63 repairs recovery diagnostics (§12).
2. R5.1 corrected in the audit report (R6 note added).
3. `maxParallelAgents` semantics clarified in the handoff command templates (3.4.62; wording only: per batch/review set, summed across roles, main outside, prompt-level, no default or scope change).
4. Wait for owner approval before any pilot.

## 11. Paths
- BAGuide session log: `~/.omp/agent/sessions/--Volumes-KHOA_EXTENAL-DOCKER_CREATE-BAGuide--/2026-10-19T00-29-03-509Z_01a1518f-d695-77c0-a934-0f3bf597d109.jsonl` (654,955,846 bytes at last stat; R5 snapshot prefix 612,424,624 bytes).
- BAGuide queue (read-only): `/Volumes/KHOA_EXTENAL/DOCKER_CREATE/BAGuide/docs/AI_HANDOFF/queue/project-intelligence/` (INDEX.md, tasks/).
- Evidence copies: `/tmp/gate-evidence/r5/`, `/tmp/gate-evidence/r6/`, `/tmp/ev3.jsonl` (temp, may vanish).
- R4 reply from the BAGuide agent was received and is recorded in R4.1; it must not be requested again.

## 12. Gate trace / 3.4.63
- Original evidence: task `task-848c14831946f7c359cdf11faf45edd2`, launch `bk1n4wpks`, bare `yarn release:verify`; host notification exit 0, output lines 6235–6238 confirm all release checks passed / 418.98s / exit footer 0. Transcript lines 1480 launch, 1489 false pipeline instruction, 1512 host completion, 1513 Bash/grep output read, 1546 same false instruction, 1576 analysis-doc mutation, 1587 capped unfinished Stop.
- Ingestion in 3.4.60–62 is Read-only. Bash/grep did NOT create a completion receipt. Stop did not inspect the host event directly; the launch remained unproven. Shared diagnostic falsely asserted pipeline and requested a duplicate run. No evidence implicates `;` parsing here.
- Selection: verification checks all satisfying verdicts in current+history, not simply the last launch; a valid current completion is not masked by an unproven launch (regression). Last verification receipt is used only for recovery wording.
- Freshness: completion inherits launch fingerprints; analysis docs/CHANGELOG count, STATUS/WORKLOG/TASKS/MEMORY do not. The post-verification checkpoint edit adds real freshness debt, separate from missing ingestion. Regression checks both.
- Original Read attempted during investigation; ledger now belongs to a newer task with no matching launch, so no historical receipt can be minted safely. Original ledger was replaced by a genuine new prompt, not edited/reset. Transcript and original output retained; no full-suite rerun merely to green the old task.
- Patch changes recovery/advisory only: pending/unsupported evidence -> wait SAME job; host completion without ingestion -> Read, no rerun; masked wrapper -> status unproven, pipeline only a possible cause; ingested failure -> fix failed output; stale verdict -> current-tree verification. Acceptance unchanged.
- Scoped tests: background lifecycle/forgery/launch-negative controls 26/26; independent review found no confirmed defects. Claude-specific capture remains Claude-only; unsupported Codex/omp background shapes fail closed, foreground behavior unchanged. macOS/Node22 replay coverage only.
- OMP valid service limit: deterministic RPC `bash` accepts only command, not name/ready; cannot exercise that path without model/tool dispatch. No further model calls made; genuine service remains live-UNVERIFIED. Guard boundary tests and earlier live invalid-call/finite/retry smoke are not claimed as every-service coverage.

- Release preflight history: first attempt stopped at generated root instruction version drift (render repaired, policy retained). Next completed core suite with 9677 PASS / 2 failures: diagnostic phrase contract corrected to `exit status is unproven`; liveness fixture startup race (TERM before Node handler) repaired by post-handler readiness before arming the measured runner via spawnImpl. Full liveness 20/20 and gate regressions 61/61 PASS; escalation floor/no survivors retained, production runner unchanged. Final gate follows repaired tree.
