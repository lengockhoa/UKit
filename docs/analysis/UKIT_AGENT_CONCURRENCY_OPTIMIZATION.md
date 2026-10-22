# UKit — Agent Concurrency Audit (Phase A, read-only)

## Revision 6 (2026-10-22) — corrects R5.1; see `CONCURRENCY-CHECKPOINT-2026-10-22.md`
- R5.1's "peak 9" and "lower bound" are retracted. Real child start/end (child transcripts) give peak **14** (launch->delivery 15 as an upper bound); delivery lags completion for auto-delivered jobs (median 5.8 s, max 2,498 s) but not for `wait` jobs. Review median is 623 s (not 571 s), p90 1,641 s. The cap of 2 never refused or queued a call; OMP's built-in default is unknown.
- Shipped: 3.4.61 omp bash call-shape guard (R5.4 proposal implemented; guidance + bridge block, not host enforcement).

## Revision 5 (2026-10-22) — runtime-verified from the BAGuide session log; governs where it conflicts with R3/R4

Source: `~/.omp/agent/sessions/--Volumes-KHOA_EXTENAL-DOCKER_CREATE-BAGuide--/2026-10-19T00-29-03-509Z_01a1518f-….jsonl` (read-only, streamed; 68,633 lines, 2026-10-19 → 2026-10-22, 77.5 h span). BAGuide queue read at `/Volumes/KHOA_EXTENAL/DOCKER_CREATE/BAGuide/docs/AI_HANDOFF/queue/project-intelligence/` (R4 wrongly said it was not on disk: the search path was wrong). Evidence copies: `/tmp/gate-evidence/r5/`.

### R5.1 Observed concurrency (runtime data, not agent report)
- 848 child jobs settled (async-result events with durations): code-reviewer 420, scout 201, feature-implementer 129, reviewer 37, task 33, sonic 16, bug-debugger 7, security-reviewer 4, planner 1; 842 completed, 6 failed(exit 1). 839 `task` calls (711 with 1 task, 70 with 2, 40 with 3, 9 with 4, a few up to 10), 66 `wait` calls.
- Active-job time, rebuilt from each job's end time minus its reported duration (a lower bound; start events without a matching settle make a start/end count meaningless, it gave a bogus peak of 157): peak **9** concurrent; of the 77.5 h span, 0 active 24.4 h, 1–2 active 35.0 h, 3–4 active 15.5 h, 5–8 active 2.5 h. The 0-active share includes owner/overnight gaps and cannot be split from real idleness without the session's turn timeline.
- Consequence: the session ran well above 2 children (up to 9) so **the configured cap of 2 was not what limited it**: either it is not applied to this workflow or it was not followed. That settles "cap=2 bound the workers": **no**. It does not show the host's hard limit (if any) is above 9.
- Roles: ~half of settled jobs are code reviewers (median 571 s, p90 1,645 s) against implementers (median 148 s, p90 517 s) and scouts (median 60 s). Review is the long pole per task, in line with the 4 tasks waiting on verdicts.

### R5.2 The four candidates (queue read, read-only)
| Task | Status in INDEX | Dependencies | Runnable now? |
|---|---|---|---|
| PIP-P4-06 | BLOCKED_EXTERNAL | P4-02 IN_PROGRESS, P4-03 DONE | **No** (hard dep not done) |
| PIP-P10-06 | queued | P10-05 IMPLEMENTED_LOCAL_PENDING_LIVE, **P9-03 BLOCKED_EXTERNAL**, P1-11 (not checked) | **No** |
| PIP-P3-15 | DONE_VERIFIED | — | Already done |
| PIP-P8-07 | ready (task file) | **P8-04 BLOCKED_EXTERNAL, P8-06 BLOCKED_EXTERNAL**, P5-06 DONE | **No** |
None of the four is a safe extra task now; the agent calling them candidates was an unverified assumption. Ownership/shared-resource overlap was not assessed beyond dependency status (P1-11 unchecked).

### R5.3 Review freshness
UKit text still binds no verdict to a source state. BAGuide's queue handles it by process instead: INDEX rows record "round-1 CHANGES-REQUESTED -> remediated -> round-2 re-review APPROVED-WITH-MINOR" with the rerun result and independence note (e.g. P9-04). That is a convention in their ledger, not enforcement; a same-tree guarantee remains unproven. Reproduction of "stale verdict reused after source change" was not done; no UKit patch made.

### R5.4 Service-mode error — resolved to a deterministic call-shape rule
- 1,771 real tool-result errors (not compaction text), 750/687/264/70 per day, out of 6,541 bash calls (~27%). Every failing call carries `name` (the supervised-service mode) together with `async` or `timeout` (e.g. `{"async":false,"name":"p502-regression-test-run","timeout":300,"ready":{"log":"pytest","port":0,"host":"127.0.0.1","timeout":30}}`). Calls with `name` + filled `ready` + async=false: 1,245 failed, 1 ok; calls **without** `name`: 0 failed out of >4,700. 66 immediate same-command retries without `name` succeeded. The host's own loop detector fired 77 times on repeats.
- Attribution: host contract violated by the agent's call shape (service mode takes `ready.timeout`, not `async`/`timeout`). No UKit template, hook, skill or BAGuide instruction file mentions `ready.timeout` or tells the agent to set `name`. UKit cause: **not found**. Cost: roughly one in four bash round-trips wasted on a self-inflicted error (latency/tokens not measured).
- Proposal (not shipped): an omp-only guidance line "set `name` only for a long-lived service; then use `ready.timeout`, never `async`/`timeout`". Needs a decision because the same tool schema is owned by the host.

### R5.5 Completion-gate blocker (task-1deeed0c…)
- At 05:33:13 Stop said `missing verification-evidence` while verifier `bxie1tu7x` was still running (host exit notification at 05:39:23). That block was **correct at that time**, not a capture failure. After the exit, the next Stop (05:46:06) passed with no hook error. The old task's ledger was replaced by the next task, so the exact receipt accepted after the Read at 05:39:27 can no longer be shown (UNKNOWN); no receipt was edited and no cap was reset.
- Real bug found while checking: 3.4.59 trusted `[exited with code N]` at the end of the task output file. That file is runner-controlled stdout. Reproduced: 4 of 6 forgery cases passed the old code (footer while still running; footer imitated in a tool result; footer disagreeing with the host; notification for another id). **Fixed in 3.4.60**: completion needs the host `<task-notification>` (queue event / plain user turn) for the same id, and its exit code must equal the footer. Verified: targeted 16/16, full `yarn release:verify` exit 0 (395.65 s, one run), npm/tag/GitHub parity, clean consumer replay `forged -> rejected`, `0/0 -> test-verified/true`, `0 vs 1 -> rejected`. Limit: needs `transcript_path` in the payload; Claude Code only.

### R5.6 Recommendation
1. **Do not raise the cap**; the session already ran 3–9 children with no slot-bound waiting, and the four candidates are blocked by dependencies, not by slots.
2. **Review latency first**: code reviewers are ~50% of jobs with p90 ~27 min. Measure provider wait vs code reading vs test run vs duplicate verification before changing worker counts.
3. **Rolling dispatch**: only the barrier hypothesis remains; no observed case; defer.
4. Cheap wins: the service-mode guidance line (R5.4); make `maxParallelAgents` scope text explicit (main outside, per total children).
5. Smallest pilot: unchanged from R4.8; still not run and still needs your token budget.

## Revision 4 (2026-10-22) — governs where it conflicts with Revision 3

**Evidence labels:** [AGENT] = reported by the BAGuide agent, not cross-checked against runtime data. [CODE] = read in UKit source/prompts this revision. [OFFLINE] = deterministic logic model, not a host measurement. [U] = unknown.

### R4.1 BAGuide agent reply (kept separate from runtime data)
- [AGENT] ~4–5 reviewers ran concurrently; no example of a task that waited only because cap=2; PIP-P9-04, PIP-P6-09, PIP-P4-09, PIP-P3-09 waiting on review verdicts; the agent kept working while reviewers ran; current queue = `docs/AI_HANDOFF/queue/project-intelligence/INDEX.md` + `tasks/*.md` + `EXECUTION_LEDGER.md`; omp version/config loaded at session start [U]; implementation candidates' dependencies not fully verified; log ends with "Service mode does not accept async or timeout; use ready.timeout for readiness."
- Not cross-checked: the BAGuide queue files are outside this checkout and the session was not touched. PIP-P4-06, PIP-P10-06, PIP-P3-15, PIP-P8-07 are **not** assessed here (their dependency acceptance, ownership and shared resources need a read-only look at that queue).
- Consequence for the cap question: "no slot-only wait" [AGENT] is consistent with the cap not binding, but is a self-report; the waits it does name (review verdicts) are not slot waits.

### R4.2 `handoff.maxParallelAgents` scope [CODE]
- Consumers are prompt text only (handoff-implement, handoff-fullstack I3 / R2–R4 / fix rounds, handoff-review) plus an advisory line in `context-window-guard.sh`. Scope = the batch of one wave or one review set (including the review panel's per-task members); consecutive batches of at most N; a batch finishes before the next starts.
- It does **not** say whether the orchestrator itself is inside N, whether N is per role or across roles, or what applies to workflows that are not these commands. Shipped default 2.
- Therefore 4–5 concurrent reviewers is **not** a demonstrated violation: the observed workflow may be outside the policy's scope, the agent may not have followed a prompt-level rule, or the config may differ. Policy not enforced vs policy ambiguous vs out of scope: **ambiguous AND unenforced by code** (no hook counts children against it) — [U] which of the three applies to BAGuide. Config loaded at session start [U]; reading it later proves nothing about earlier.

### R4.3 Worker-count vocabulary (mandatory in every proposal)
State: (a) total concurrently active child workers; (b) split coding / review / scout / test; (c) whether main is inside the cap (UKit text: main is outside; children are counted); (d) "N total" vs "N additional". BAGuide read "4 slots" as 4 **additional**; this report means **4 total children, main excluded**, nothing is raised to 8, and no BAGuide setting was changed.

### R4.4 Rolling dispatch vs barrier [OFFLINE + CODE]
- `tests/orchestration/schedulingHarness.js` models slot filling, acceptance-gated dependencies, file ownership, integration gate and the cap in abstract ticks (8 tests). It shows only that barrier batching **can** idle a free slot behind the slowest member and rolling dispatch cannot, and that a serial dependency chain is insensitive to the cap. It says nothing about real OMP/Claude Code throughput.
- Barrier cost on BAGuide stays a **hypothesis**: the agent kept working while reviewers ran, and no observed moment of "worker finished → slot free → runnable task waiting only for the batch" is documented. Needed: one such timestamped instance, or conclude it does not occur.
- Do not lower the dependency rule from "accepted" to "file exists" to create runnable work.

### R4.5 Review independence and freshness [CODE]
- A read-only reviewer does not make concurrent implementation safe. In the UKit reviewer/panel prompts and aggregate script no field binds a verdict to the reviewed commit/diff hash was found by search (negative result, moderate confidence). If a task's source changes after a verdict, nothing in UKit visibly invalidates it; the BAGuide queue ledger may do so itself [U].
- Proposal (not implemented; needs design): verdicts record `reviewedHead` + diff hash; acceptance compares to the task's current diff, otherwise re-review only the changed scope.

### R4.6 Review/test latency
Components to separate in the BAGuide session file (not done; needs timestamps): provider/queue wait, code reading, test execution, test contention (shared DB/ports), duplicate verification, rework/re-review. Prefer targeted tests when coverage suffices; keep integration/full-suite at the required gates. Unmeasured here.

### R4.7 Service-mode error
"Service mode does not accept async or timeout; use ready.timeout for readiness." exists in the omp host binary (omp 18.12.5 on this machine; the BAGuide session's version [U]). No UKit template, hook or source in this repo emits async/timeout service parameters. Most likely the agent's own call shape against that host schema; UKit-caused is **not supported** by anything found. Not reproduced; the failing invocation was not repeated. Needed: the exact invocation + tool response from the BAGuide log.

### R4.8 Smallest pilot (still not run — no approved budget)
Two single-variable comparisons, run **separately**, small first:
- **A (worker count):** same dispatch policy, total children 2 vs 4 (main excluded).
- **B (dispatch):** same cap, barrier vs rolling.
- Round 1 = A only, 2 runs (one per arm) of one bounded task set with a fixed ≤45 min wall-clock cap per run (≤1.5 h total) and a per-run token ceiling set by the owner [U]; stop early on: any cap breach, a shared-file collision, a review verdict made stale by a later change, or token ceiling reached. Round 2 (B) only if round 1 or the R4.4 hunt shows idle runnable work.
- Cost: sum the per-session usage records from the host; USD stays **unknown** unless the owner supplies trusted per-token prices — no invented dollars.

### R4.9 Gate fixes shipped during this audit (UKit correctness first)
3.4.57 background ack not evidence; 3.4.58 plain/polite/Vietnamese publish orders create the registry obligation, new tasks do not inherit prior evidence, status line "…config… unknown" not a config order; 3.4.59 provenance-bound background completion capture. All npm/tag/GitHub parity verified; replay on macOS/Node 22, not live hosts.

### R4.10 Answers
- Is the cap binding? Not demonstrated; [AGENT] says never slot-bound.
- Policy mismatch to fix? Ambiguity yes (counting rules); enforcement none — a proposal only.
- Which tasks can run more safely, when? Not assessable until the four candidates' dependencies/ownership are read in the BAGuide queue.
- Raise workers, fix dispatch, or address review latency first? Evidence points to review-verdict waits, so measure review latency (R4.6) and run the timestamp hunt (R4.4) before raising any cap.

## Revision 3 (2026-10-22) — governs where it conflicts with Revision 2

**Still not sufficient to choose a pilot.** Revision 3 closes one Revision 2 unknown (the 46 "undelivered" jobs) and adds the UKit-side dispatch review; the BAGuide-side questions (R4) remain open and only the owner can send them.

### R3.1. The 46 accepted-but-undelivered jobs are NOT a delivery loss (verified, read-only, same 612,424,624-byte snapshot)
- Method: for each of the 46 job ids, searched the session file for every other record that names it (`/tmp/und.mjs`, `/tmp/wait.mjs`, `/tmp/one.mjs`).
- **45 of 46** appear in a `wait` tool result whose snapshot reads `Completed … Delivery: not auto-delivered; recovered by this snapshot.` with a `<task-result … status="completed" duration=…>`. They finished; the orchestrator received the result through `wait`, not through an `async-result` message.
- **1 of 46** (`ReviewP110FollowupAfterReport`) has no `wait` record; the host's job listing (rows dated 2026-10-21 → 2026-10-22) shows it as `aborted`.
- Consequence: "46 undelivered" must not be read as lost work or a delivery bug. Result-delivery accounting for this run = 910 auto-delivered + 45 recovered via `wait` + 1 aborted = 956 accepted.
- **Still unknown [U]:** why those 45 were not auto-delivered (host behaviour while the orchestrator was blocked in `wait`, compaction boundaries, or another cause). The spawn acknowledgement text says "Results auto-deliver; NEVER poll. Completely blocked? Call `wait`", so `wait` is the documented recovery path. Not a UKit-code defect from this evidence; not proven to be host-side either.

### R3.2. UKit-side dispatch review (what UKit code can and cannot throttle)
- `handoff.maxParallelAgents` (default 2) has exactly one kind of consumer: **prompt text** in `handoff-implement.md`, `handoff-fullstack.md` (I3 implement waves, R2–R4 review batches, fix-round spawns) and `handoff-review.md` ("split into consecutive batches of at most that many; finish one batch … before starting the next"), plus an advisory line in `context-window-guard.sh` under context pressure. No hook, gate or router code counts live agents or blocks a spawn.
- The batching text is **barrier-style**: a batch must finish (including copy-back / verdict append) before the next starts. With cap 2 and uneven durations (reviews: median 557 s, long tail 43 min) the barrier leaves a free slot idle until the slowest member returns. This is a **design property of the prompt**, measured nowhere yet as lost time [U]; it is the only UKit-owned mechanism found that could serialize independent tasks.
- Distinguishing the three layers: **host hard cap** (OMP `task.maxConcurrency`, default 32 inferred; Claude Code unknown) — not binding in the observed run (≥14 executing). **UKit policy cap** — a prompt-level instruction; whether the BAGuide orchestrator obeyed it is R4 question 1. **Orchestrator behaviour** — observed 3–5 concurrent ~25% of the time, i.e. not held to 2.
- No reproduced bug that serializes independent tasks or holds slots wrongly was found. Nothing was changed for concurrency; no number was raised.

### R3.3. If configuration alone is the lever (not yet justified — do not apply)
- Key/path: `.ukit/storage/config.json` → `handoff.maxParallelAgents` (per project; also `template_project/ukit/storage/config.json` for new installs). Scope: read by the handoff command prompts at the start of each wave/review batch, so it takes effect for the **next batch**, not mid-batch; a running orchestrator that already read it keeps its value until it re-reads. Do not edit it in the running BAGuide session; apply it to the next session.
- Verification: confirm what the orchestrator reports it will use (R4 q1) and read the spawn log after the change.
- Rollback: restore the previous number; no other state is written.

### R3.4. Pilot (needs owner-approved budget; not started)
Unchanged from R6 below, with one addition: arm B should also test **rolling dispatch** (start the next ready task as soon as a slot frees) only if R4 shows barrier idling; otherwise B = `maxParallelAgents: 4` alone. Dollar budget and per-token cost remain the owner's input **[U]**. The R4 prompt below is the first step.

## Revision 2 (2026-10-22) — governs where it conflicts with §1–§18 below (first pass)

**Is Phase A sufficient to choose a pilot? No — not yet.** Host-side activity is now measured, but three things are still unverified: (a) which OMP version/config the 74 h session actually loaded, (b) what the BAGuide agent itself understood `maxParallelAgents` to mean, (c) any runnable-but-waiting task. Do not start Phase B on this report alone; send the prompt below first.

### R1. Parser semantics (one fixed snapshot: 612,424,624 bytes of the session file; one pass; `/tmp/ev3.jsonl`)
| Event | Source record | Meaning |
|---|---|---|
| spawn request | assistant `task` toolCall | main asked; not proof of start |
| host accepted | `toolResult` "Spawned N background agents … (job X)" / "Spawned agent X" | job id exists, immediate return |
| worker finished | `<task-result id agent status duration>`: `delivery_time − duration` ≈ start | duration is host-reported execution time |
| result delivered | `async-result` custom message timestamp | main saw it |

- First-pass defect: the matcher only parsed the single-agent form, so 296 multi-task deliveries had no spawn ("613/909 matched"). Re-parsed: **956 accepted, 910 delivered, 0 deliveries without a spawn, 46 accepted but never delivered, 907 completed / 3 `failed (exit 1)`, no duplicate ids.** The 46 undelivered are spread across the 74 h (not one session boundary); cause **[U]** (candidates: delivery expiry ~5 min if unconsumed, cancel, nested job). Treated as unknown, excluded from intervals.
- Metric renamed. "Active jobs" → **outstanding** (accept→delivery) and **executing** (delivery−duration→delivery). Window 74.3 h (first→last event, last = 2026-10-22T02:47Z).
- **Peak is NOT 9.** Outstanding peak 15, executing peak 14; both are from a few moments (≥10 executing ≈0.2% of time). Peak reliability: single-timestamp, depends on clock alignment between records; treat as "≥ ~9, order of 10–15", not exact.
- Executing-share of time: 0 → 31.3%, 1 → 25.7%, 2 → 17.7%, 3 → 13.1%, 4 → 7.0%, 5 → 3.3%, ≥6 → 1.9%. Mean 1.58. Outstanding is within ~2 points of this. **Manual spot check:** `P108Backend`/`P108Frontend` (call `call_2b29…`, 00:41:08): both accepted 00:41:08, delivered 00:50:02 / 01:24:19 with durations 8m52s / 43m10s — consistent with the table.
- Start lag (delivery − duration − accept): p50 7 s, p90 57 s, p99 193 s, max 2,499 s; 81 jobs >60 s. For the 81, others executing at mid-lag: 0 for 12 jobs, 1 for 15 … ; the five longest (>1,800 s) had 0–1 others running. **Lag with an idle host cannot be slot-waiting.** Cause **[U]** (model/provider queue, `duration` excluding startup, or main-side timing).

### R2. Corrected inferences
| First-pass claim | Status |
|---|---|
| "Peak 9, 0/1/2-active shares 37.7/28.3/17.6" | **Withdrawn**; replaced by R1 numbers |
| "677 single-task calls ⇒ sequential dispatch" | **Withdrawn.** 600 of 803 `task` calls were issued while ≥1 job was already outstanding; median gap between calls 160 s. Single-task calls overlap. |
| "488 code-reviewer vs 149 implementer ⇒ review bottleneck" | **Downgraded to workload composition.** Unique jobs: code-reviewer 444 (median 557 s, 86.2 job-hours), feature-implementer 134 (median 147 s, 11.4 h), scout 229 (5.1 h), reviewer 40 (11.7 h). Reviews are ~7× implementer job-hours; whether reviews *delayed* implementation is **[U]**. |
| "Idle time explained by blocked-on-operator" | **Withdrawn as an explanation for the window.** BAGuide `RUN.md` is `Phase: blocked`, mtime 2026-10-22 03:36 (inside the session), Cursor names the Cycle-132 merge `e2330007…`; the earlier "2026-10-17" was the cycle date, not file age. It describes the *end* state; it does not date the idle periods. Idle causes **[U]**. |
| "Cap 2 is not binding because peak > 2" | **Stands, stronger**: the orchestrator ran 3–5 concurrent for ~25% of the time, so it was not holding itself to 2. This does not show what it understood the key to mean (ask, below). |

### R3. Config provenance (five separate things)
| Layer | Finding |
|---|---|
| On disk now | BAGuide `.ukit/storage/config.json` `handoff.maxParallelAgents: 2`; `~/.omp/agent/config.yml` has no `task.maxConcurrency` |
| Loaded by the session | **[U].** The session started 2026-10-19; the file may have changed since; no load-time record |
| Prompt policy the orchestrator received | **[U].** Handoff prompts say "batches of at most that many"; whether this orchestrator saw them depends on which command it ran. Absence of code enforcement ≠ no effect: the C97 note (UKit repo) shows an orchestrator obeying it |
| Host hard cap | OMP `task.maxConcurrency` default 32 from binary strings (evidence: strings of the on-disk omp binary, 18.12.5 and the .bak 18.10.4). The session ran the **older** binary (18.10.4), so applicability of "32" to that run is **inferred, not verified**. Claude Code cap: **unknown** (no verified key) |
| Observed | ≥14 executing at once ⇒ host cap ≥14 held in that run |

### R4. Prompt for the BAGuide agent (owner sends; session not stopped or changed; answer from existing evidence only)
> Without pausing or changing anything, answer from what you already know: (1) How did you interpret `handoff.maxParallelAgents` — a limit you apply to yourself, a host limit, or something you did not use? Did you ever hold a spawn back to stay at 2 (give 1–3 examples with task ids/times), or never? (2) Give examples of tasks that were eligible (dependency-free, file-disjoint, unblocked) yet waited, and say what they waited *for*: a free worker slot, a reviewer verdict, an owner decision, a shared file, tests/DB/ports, or your own turn. If you cannot name a slot-only wait, say so. (3) For the long stretches with 0–1 jobs running, what were you doing/waiting for? (4) Which file or queue do you treat as the current source of truth for what to do next (RUN.md, ACTIVE.md, INDEX.md, other), and which did you last update? (5) Which omp version and config were loaded when this session started, if you can see it?

### R5. Completion Gate false-block (logged verbatim; fixed in 3.4.55)
- Stop-hook text: `UKit completion gate: missing operation-verification. … [task=task-0c7425cb80fb831789b0fce334bfeab8 contract=CONFIGURATION accepted-count=0 rejected=none]`.
- Classifier verdict on the real prompt (replayed): `CONFIGURATION`, `configurationScope: external`. Triggering clauses: line 23 "Ưu tiên configuration change; chỉ patch code khi có evidence cần thiết." (preference) and line 478 "Nếu chỉ cần configuration change:" (conditional future branch). Mapping `CONFIGURATION`+external → `operation-verification`. A separate coarse detector `hasMutationOrder` set `mutationOrder=true` ⇒ loop-breaker reported IMPLEMENTATION; it is not an acceptance signal and was left unchanged (**limit**).
- Follow-up prompt misclassified `MIXED`/service-runtime by the "không cho phép:" bullet list and "Negative controls" bullets. Both now classify `CODE_IMPLEMENTATION` in src, installed mirror and hook-inline copy; genuine config/restart/deploy and mixed orders unchanged (48 regression cases). Contract leakage across tasks: not observed (later tasks received new ids); the `continue` path reuses the prior contract by design — **not changed, not proven safe in every case**.

### R6. Bounded pilot plan (Phase B — needs owner-approved budget; not started)
- Run only after R4 answers show a slot-only wait. Otherwise skip: nothing here shows a cap is binding.
- Environment: throwaway repo copy, not BAGuide; OMP only; same models/effort; frozen task list.
- Workload: 8 independent small implementation tasks (file-disjoint) + 4 independent reviews + 2 scouts, one fixed decomposition.
- Arms: A = current behaviour (`maxParallelAgents: 2`), B = `maxParallelAgents: 4`. No 6 unless B wins with no new contention.
- Runs: 3 per arm, alternating A/B order; 6 runs total.
- Max time: 90 min wall per run (hard stop); total ≤ 9 h wall.
- Proposed cap: token budget per run = 1.5 × the first arm-A run's measured tokens; total ≤ 6 × that. The dollar figure is **the owner's** — no cost-per-token or per-task cost has been measured here **[U]**.
- Stop conditions: any file conflict ≥2; any provider throttling/429; a run exceeding the per-run token cap; a failed verification that is not reproducible; owner stop.
- Success (proposed): ≥25 % more verified tasks/hour, ≤20 % more tokens/task, no more rework/conflicts than A.

### R7. Pre-existing dirty files
`.omp/config.yml` (modified) and `docs/AI_HANDOFF/tasks/AUTO-002.md` (untracked) were already dirty before this work; source of change **unknown**; not touched or committed.

---
**Everything below is the first-pass text; Revision 2 above overrides it.**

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
