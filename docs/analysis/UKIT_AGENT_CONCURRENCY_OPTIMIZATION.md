# UKit — Agent Concurrency Audit (Phase A, read-only)

> **STATUS: PROVISIONAL — superseded in part by the revision in progress.** The peak-9 / histogram figures below used a spawn matcher that missed multi-task spawn results (656 of 910 deliveries were matched). Re-parsed on the same fixed snapshot (612,424,624 bytes): 956 spawned, 910 delivered, 0 deliveries without a spawn, 46 spawned never delivered; outstanding peak 15 (not 9); time share with 0/1/2 running jobs 31.3/25.7/17.7%. These are *outstanding/delivery-derived* intervals, not host-confirmed active workers. The sequential-dispatch, review-bottleneck and "blocked explains idle" inferences are withdrawn pending the revision. Do not use this file to pick a pilot yet.

Date: 2026-10-22 · Canonical UKit 3.4.54 (git HEAD c5ca0815; npm `@ngockhoale/ukit` = 3.4.54).
Scope: Phase A only. No pilot run, no code change, no BAGuide mutation, no npm publish.
Labels: **[M]** measured · **[I]** inference · **[E]** estimate · **[U]** unknown.

## 1. Executive finding

There is **no evidence yet that a concurrency cap is throttling BAGuide**. There is also no evidence against it.

- The only number labelled "2" is UKit's `handoff.maxParallelAgents: 2` **[M]**. It is a *prompt-level batching instruction* for handoff waves, not a host or scheduler limit.
- The live OMP BAGuide session **exceeded** that number: peak **9** simultaneously running background jobs **[M]**. The host cap is not 2.
- Time-weighted, the session ran with 0 active jobs 37.7% of the time and exactly 1 active job 28.3% of the time **[M]**. The mean is about 2.0 active jobs *while any job was active*, and about 1.25 overall **[E]**.
- Low occupancy together with a host cap far above the observed peak means "slots exhausted" is **not demonstrated**. Idle/1-active periods point to dependency chains, the blocked-on-operator gate, main-session work, or dispatch behaviour. These are unverified **[I]**.
- I could **not** show any independent, eligible task that waited only because no slot was free. The needed data (a runnable-queue timeline) does not exist in the logs **[U]**.

Verdict on the advisor's hypothesis: **not confirmed, not refuted — insufficient evidence**. Raising workers to 4 is a cheap, reversible trial for the *next* session. It is not a justified fix, and there is no basis yet for 6.

## 2. Advisor observation vs cross-check

The advisor's text was not provided and is not on disk **[U]**. I treated the stated claim as "active agents stay low (~2) and independent tasks wait."

| Claim | Cross-check |
|---|---|
| Few active agents | **Confirmed [M]**: 66% of the 73.8 h had ≤1 active job. |
| Cap is the reason | **Unproven**. Host cap is 32 (default) and the session reached 9. |
| UKit limit of 2 exists | **True but narrower than assumed**: it is `handoff.maxParallelAgents`, a prompt instruction (see §4). |

## 3. Provenance

| Item | Value | Source |
|---|---|---|
| Canonical repo | 3.4.54, HEAD c5ca0815 | `package.json`, `git log` |
| npm latest | 3.4.54 | `npm view` |
| BAGuide local install | `.ukit/storage/config.json` `version` 3.4.54 | file read |
| BAGuide agent adapter | `"agent": "claude-code"` in config, yet the long session ran on OMP | config + `~/.omp/agent/sessions/` |
| OMP host | 18.12.5 (`~/.local/bin/omp`) | `omp --version` |
| Claude Code runtime version | **[U]** not probed | — |

Local install matches canonical/npm on version. Content parity (hooks, commands) was **not** diffed **[U]**.

## 4. Configured / effective / observed concurrency

### OMP
| Question | Answer |
|---|---|
| Host setting | `task.maxConcurrency`, **default 32**, described as "Maximum number of subagents running concurrently" (strings from the omp binary) **[M]** |
| Overridden? | Not in `~/.omp/agent/config.yml` or BAGuide `.omp/config.yml` (only `task.enableEffort`, `maxEffort`, compaction overrides) **[M]** → effective 32 **[I]** |
| UKit limit | `handoff.maxParallelAgents: 2` — read by `handoff-implement/-review/-fullstack` prompts ("batches of at most that many") and `context-window-guard.sh` text. **No scheduler code enforces it**; grep found no `.mjs`/`.js` consumer other than tests that check doc sync **[M]** |
| Observed peak | **9** concurrent (session `01a1518f…`, 2026-10-19→10-22, 73.8 h) **[M]** |
| Spawn semantics | `task` returns immediately ("Spawned agent … Results auto-deliver"); completion arrives as an `async-result` message **[M]** |
| Pool | Single pool: scout, feature-implementer, code-reviewer, reviewer all go through `task`. Counts: code-reviewer 488, scout 250, feature-implementer 149 task entries **[M]** |

Concurrency histogram (653 spawn results, 909 completion notices, 613 matched by id; matching is approximate **[E]**):

| Active | Share of 73.8 h |
|---|---|
| 0 | 37.7% |
| 1 | 28.3% |
| 2 | 17.6% |
| 3 | 8.6% |
| 4 | 4.6% |
| 5 | 2.4% |
| 6–9 | ~0.9% |

Tasks per `task` call: 1 task in 677 calls, 2–6 in ~122, 10 in one. Main mostly dispatches single-task calls, so any parallelism comes from overlapping calls **[M]**. Two jobs ended `failed (exit 1)`; the rest completed. Main used `wait` 132 times.

### Claude Code
| Question | Answer |
|---|---|
| Host cap | Not documented by any key I could verify; none set in `~/.claude/settings.json` **[U]** |
| Observed (BAGuide) | Sessions are short: 130 Agent spawns over 9.3 h and 14 over 0.8 h; peak **1** active; no `run_in_background` **[M]**. Agent calls were foreground/sequential. |
| Interpretation | On Claude Code the limiting factor is *how the main dispatches* (one blocking call at a time), not any slot cap **[I]**. The 65 h workload is on OMP, so Claude Code data here has little bearing on the advisor's claim. |

Not determined for either host: whether main counts against a limit, whether waiting-on-tool workers hold slots, stale/orphaned slots, nested-agent pools **[U]**. OMP's own documented guidance is that results auto-deliver and `proc://` lists jobs. Slot-leak checks need a live `read proc://` snapshot, which I did not take because it would touch the running session.

## 5. Queue / dispatch / lifecycle

- 37.7% of wall-clock had zero active jobs. BAGuide `RUN.md` is `Phase: blocked` and `ACTIVE.md` says "WAITING ON OPERATOR: clear TASK-022/M2" **[M]**. Part of the idle time is therefore operator-gated, not capacity-gated.
- The BAGuide run's own cursor notes record a waiting reason ("QUEUED … explicitly instructed not to edit until slot free"), but those are from the UKit repo's C97 handoff (`docs/AI_HANDOFF/benchmark/C97-continuation.md`, MaxParallelAgents2). That is evidence the *prompt-level* cap of 2 does queue tasks **when the orchestrator obeys it** — the only slot-wait instance found, and it is from a different repo/session **[M]**.
- Runnable-but-waiting-for-slot tasks in BAGuide: **[U]**. The logs record spawns and completions, not "eligible time".

## 6. Bottlenecks (evidence status)

| Candidate | Status |
|---|---|
| Worker slots | Not shown; host cap 32, peak 9 |
| Prompt cap `maxParallelAgents=2` | Plausible for handoff waves; BAGuide exceeded it so it is not binding in practice **[M]** |
| Main sequential dispatch | Plausible **[I]**: 677 single-task calls; Claude Code peak 1 |
| Operator/gate blocking | Confirmed present **[M]** |
| Reviewer backlog | 488 `code-reviewer` vs 149 implementers — review-heavy workload **[M]**; backlog timing **[U]** |
| Provider rate/latency, CPU/mem, DB, test contention | **[U]** no data collected |
| Compaction overhead | 10+ compaction events in the first ~15 minutes alone; total overhead **[U]** |

## 7. Benchmark baseline / 2 / 4 / 6

**Not run.** No approved budget. Bounded pilot plan:

- Host: OMP only first (setting verified). Claude Code only if a verified cap mechanism is found.
- Environment: throwaway repo copy (not BAGuide); frozen task decomposition and acceptance criteria; same models/effort.
- Workload: ~8 independent small implementation tasks + 4 independent reviews, one workload group (independent implementation + independent review).
- Levels: baseline = effective 32 with the real orchestrator prompt (behaviour, not the nominal cap); then `maxParallelAgents` 2 → 4 only. 6 only if 4 wins and shows no new bottleneck.
- Runs: 3 per level, max ~12 agent-runs per level; abort on token spend > owner budget or 2 file conflicts.
- Decision criteria (proposed): ≥25% more verified tasks/hour, ≤20% token/task increase, rework+conflicts not higher than baseline, no provider throttling.

Coverage matrix: independent implementation — not run · coding+review — not run · scout+implementation — not run · shared-file — not run · test-heavy — not run · long-run/compaction — not run (observed only in the live log). Replay/simulation — not run.

## 8–9. Trade-offs and 4-worker allocation

No measured throughput/token/cost data exists **[U]**. Allocation 2 implementation + 1 independent reviewer + 1 flexible: sensible by workload mix (review is the largest share), but `maxParallelAgents` is one number with no role pools, so it cannot express this split; the orchestrator must apply it. The cap counts workers, not main. Independence of reviewers is already a UKit rule (reviewer model ≠ executor).

## 10. Adaptive scheduler

**Deferred.** No evidence that static config is insufficient. If revisited it must have: hard cap, observation window, cooldown, safe default, bounded retries, decision log, kill switch, stale-worker rules. It must reduce dispatch only, never cancel running workers. It must not compete with the host scheduler.

## 11. Ownership / resource safeguards

Existing handoff conventions (worktree per task, copy-back, wave dependencies) stay. Raising workers does not relax them. Shared files, lockfiles, generated output, test DB and ports must serialize; test processes are limited separately from worker count. No new worktree strategy proposed.

## 12. Verification matrix

| | macOS | Linux | Windows |
|---|---|---|---|
| OMP live | Audit only (this machine) | not run | not run |
| Claude Code live | log read only | not run | not run |

No PASS is claimed for any cell; this is an audit.

## 13–15. Safe default, BAGuide recommendation, when it applies

- Safe default / rollback: `handoff.maxParallelAgents: 2` in `.ukit/storage/config.json` (value verified present). Rollback = set back to 2.
- Candidate for BAGuide, **next session or next handoff run only**: `handoff.maxParallelAgents: 4`. This key and path exist and are read by the handoff prompts. It takes effect when a prompt re-reads config, but I do not recommend editing it under the running session.
- `task.maxConcurrency` (OMP, `~/.omp/agent/config.yml`) need not be touched: default 32 already exceeds the proposed 4.
- No role-split key exists. "2 impl + 1 reviewer + 1 flexible" would be a proposed feature, not a config.
- I did not modify BAGuide.

Caveat: since BAGuide already runs up to 9, setting 4 could *lower* its peak if the orchestrator obeys it. Verify with the owner's agent which dispatch path produced peaks above 2 before changing anything.

## 16–17. Patch / npm

No bug found, so no patch and no release. Telemetry gap candidate (propose only, needs approval): log an "eligible-but-undispatched" count per wave so slot-wait becomes measurable. If approved it follows the full chain: implement → regression → cross-check → bump → push/tag → npm publish → verify from npm.

## 18. Unknowns and data needed

Advisor's original text; Claude Code host cap; slot release/leak behaviour; runnable-wait timeline; cost/token per verified task; provider throttling; machine load; content parity of BAGuide's local install.

Short prompt for the BAGuide agent (no need to stop work): "Without pausing work, report: (1) at the moments you saw only ~2 agents active, how many tasks were dependency-free, file-disjoint and unblocked? (2) did you ever delay a spawn because you chose to stay at 2 (maxParallelAgents) versus the host refusing it? (3) typical idle periods: what were you waiting for?"

## Method notes

Data: OMP session `~/.omp/agent/sessions/--Volumes-KHOA_EXTENAL-DOCKER_CREATE-BAGuide--/2026-10-19T00-29-03-509Z_01a1518f….jsonl` (read-only, streamed; spawn = `Spawned agent` tool result, end = `async-result` message). Claude Code logs from `~/.claude/projects/…BAGuide/`. A first pass keyed on `tool_execution_start` events gave invalid concurrency numbers and was discarded. Match rate 613/909 means peak/histogram are approximate.
