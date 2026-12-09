# Changelog

All notable changes to UKit are documented here.

## 5.2.28 - 2026-12-10

### Features
- `verify-release --post-publish` also checks the `latest` dist-tag and that the published tarball integrity equals a local pack of the candidate (V5-01/V5-02).
- Route failures: a bare `403` in test or log text is no longer read as `permission-denied`; only `403 Forbidden`, a JSON error code or an API-error context counts (V5-05).

### Tests
- Last-slot dispatch race, per-session slot accounting, goalId across escalation (V5-04); owner steering invalidates a pending accept, zero model calls for routine instructions (V5-03); appendix closure, steering revisions, replay after evidence (V5-02); `ukit update` keeps owner tests, scripts, package.json, policy and memory byte-identical (UVE).

## 5.2.27 - 2026-12-10

### Features
- `schedule-report --evidence` shows the dispatch and heavy-job caps recorded on dispatch events; older journals read UNKNOWN (V5-04).
- Observed route failures: model-not-found records `missing-model`, a 403/permission refusal `permission-denied`; only quota/capacity opens a quota delay (V5-05).
- Release closure needs registry proof, plus consumer proof when a consumer/update test is required; a bare publish receipt no longer closes it, also for existing missions (record `--verified-ref`). `mission plan release --consumer-ref` (V5-10).
- A late `unic-decision` answer is refused (`controller-changed`) when the controller lease changed before accept (V5-03).
- Benches: mission intake timing (V5-01); per-agent failure class in the parallel-agents bench (V5-12).

### Tests
- A33 global update from 5.1.0, A38 proof kinds, accept fence, intake perf; store test deflaked.

## 5.2.26 - 2026-12-10

### Features
- Quota waits are recorded automatically: a dispatch that fails on quota or capacity opens a delay, and the next successful dispatch closes it. Works on the Claude hook and the Codex/omp CLI path (V5-19).
- Approval waits are recorded automatically on Claude Code through a Notification hook: a permission prompt opens the delay and the next tool call or prompt closes it. Codex has no such hook and stays manual (V5-19).
- A slow `unic-decision` answer that lands after the prompt was routed now applies at the next PreToolUse of the same prompt, from the cache only and through the same accept policy. A different prompt never receives it (V5-03).
- `ukit mission guard "<command>"` refuses `git commit/push/tag` and `npm/yarn/pnpm publish` while an owner STOP stands, and refuses a publish while the plan's release gates are unmet. Codex instructions now require it before those commands. It is instruction-enforced: nothing blocks a direct command (V5-09).
- Owner STOP names background jobs that are still alive (UKit cannot kill them) and settles jobs whose process is gone (V5-09).
- `ukit mission restore` lists every child dispatch with its state, task, revision, a STALE mark when the task was steered after launch, and the next action. A new session after compaction shows the mission goal from the previous session (V5-01).
- `ukit mission schedule-report --evidence [--json]`: per-dispatch lane, tier, heavy flag, declared files, start/end, outcome and denial, plus peak concurrency, heavy-cap hits, same-file denials, queue waits and idle gaps. Anything not recorded reads UNKNOWN (V5-04).
- `ukit mission metrics --compare <a> <b> [--json]` diffs two recorded runs (mission ids or saved `--json` files) as candidate minus baseline (V5-02).
- `ukit mission dispatch start` accepts `--task T-n`.
- The session controller lease now also fences every plan write and evidence writes (`ukit mission plan …`, `ukit mission verify`, playbook-reply evidence). It stays opt-in: with no lease nothing changes (V5-08).

### Fixes
- Codex recovery never records a sub-agent call made before the last goal close, even when a newer goal is active (it would hold a slot in that goal with its old start time).
- Evidence recorded as `UNKNOWN` or `unavailable` no longer verifies an acceptance criterion; `ukit mission verify` refuses it with the reason (V5-10 A38).
- Playbook routing: a negated release word ("do not publish") no longer adds the release playbook, and "update X to fix the crash" resolves to bug-fix instead of an ambiguous list (V5-06).
- Reply-contract checks match a section anchor only at a word start, so "unverified" no longer satisfies "verified" (V5-06).
- The dead-module audit follows string-referenced callers (`path.join`, template paths, hook entries) and the template runtime, so a module with a rare live caller is never reported as removable (V5-13 A23).

### Docs
- `docs/pstack/UNIC_DECISION_SPEC.md` §10.1 lists every advisory decision key with its reason; advisory keys never override STOP, permissions, safety or release gates.
- New scenario and journey tests: A02/A03 restore, A08 playbook, A14 Sol review, A20/A26 playbooks, A22 repeated failure, A23 removal candidate, A31 quota and approval delay, A33 memory survival across a real 5.2.24 → current update, A38 claim audit; held-out corpus overlap guard; UVE unused-export guard.
- V5 trace ledger updated with the new evidence; remaining gaps stay `partial`.

## 5.2.25 - 2026-12-09

### Features
- `ukit memory recall --explain [--json] "<task>"` shows why a memory was recalled: score parts (bm25 × type prior), identity/project match, source link, superseded-by, and counts of forgotten or superseded records. Forgotten content is never printed (V5-17).
- Sol review `status` adds `reviewer: {state, nextAction}` (idle, running, unavailable, findings-open, done) and `timing` (per-round review time, finding remediation time, total). A missing timestamp reports `null`, never 0 (V5-07).
- Mission tasks carry a `revision`. A refines, defect or supersedes prompt bumps it; the same steering text sent again is a no-op. Each dispatch records the task and revision it ran under, and `ukit mission restore` flags a worker still running on an older revision as `STALE dispatch` (V5-01).
- Worker route fallback: when the chosen worker tier is marked unavailable or prohibited in `orchestration.routeFallback`, the dispatch takes the nearest eligible tier and records `{from, to, reason}` on its event. The Director is never rerouted, a prohibited route is never picked, and with no eligible route the dispatch is denied with a reason (V5-05).
- Mission plans can carry a role flow (BA, Implement, Tester, QC). Every skipped role records a reason, QC runs on the integrated candidate, and the Director owns integration. `ukit mission plan` and `ukit mission restore` show it (V5-05).
- `ukit mission metrics [--all] [--json]` derives continuation efficiency from the mission journal: turns to verified completion, idle gaps between dispatches, and duplicate dispatches or verifications at the same task revision (V5-02).
- `ukit mission delay start|end|report` and `ukit mission diagnosis failure|cause` record quota or approval waits and diagnosis time. The report gives UNKNOWN when nothing was recorded (V5-19).
- New managed `rust` skill for the Cargo workflow: `--locked`, toolchain channel, `-p` and `--manifest-path`, declared features only, target discovery, and source inspection. The router selects it for `.rs` files, `Cargo.toml` and cargo prompts (V5-16).
- Cargo verification plans add `--locked` when `Cargo.lock` is committed and use a nested crate's `rust-toolchain` channel (`cargo +<channel> test`). Code behind `cfg(feature = …)` gets one extra run with exactly its declared features, never `--all-features` (V5-16).

- Dispatch scheduling: at most `orchestration.heavyJobCap` (default 1) heavy jobs (full test suite, release verify, build, bench) run at once, and two running dispatches may not write the same declared file; the denial names the owner. `ukit mission schedule-report [--json]` derives peak concurrency, admissions, denials and waits from the journal (V5-04).
- Observed quota or capacity failures (429, rate limit, overloaded, usage limit) mark the worker tier unavailable for `orchestration.routeCooldownMs` (default 15 min); later dispatches route around it, and a success or the cooldown restores it (V5-05).
- Ad-hoc worktrees created from a main-checkout session bind to that session only with proof: a claim written at `git worktree add` plus a HEAD that descends from the session base. Unprovable or foreign worktrees stay unbound with a reason. `ukit mission worktree claim|status` for Codex (V5-15 A25).
- `ukit mission close-check` reconciles every captured requirement: satisfied by current evidence, deferred or cancelled with a reason, or superseded. Anything else blocks closure and is listed (V5-10 A38).
- Codex jobs: `ukit mission job start … --pid N` records the process and its start time; `job status|reconcile` detect dead or reused pids. `ukit mission controller acquire|renew|release|status` adds an opt-in session controller lease with a generation fence on dispatch, job start and close (V5-08).
- `ukit mission reconcile-codex` (also run by `restore`) recovers sub-agent dispatches from this project's Codex session rollouts, idempotently. omp task payloads are parsed explicitly; an unknown shape is recorded as unknown (V5-02, V5-04).

### Fixes
- Codex rollout recovery now ends sub-agents the way real Codex reports them (`wait_agent` status, `close_agent`), so recovered dispatches no longer stay running and fill the subagent cap; an open recovered spawn is not double-counted while dispatches are recorded by hand, and `ukit mission restore` never re-activates a goal that close-check already closed (V5-02/V5-04).
- The controller lease release writes atomically, like grant and renew (V5-08).
- Two sessions of one mission that reused a host tool-use id merged their dispatches: the second start was deduped away and its end could close the first session's dispatch. Dispatch dedupe keys now include the session (V5-02 A05).
- The same defect text sent again after its fix was verified now reopens the work instead of being deduped. Steering dedupe applies only while the matched work is still open, including the fix task an earlier identical report created (V5-01).
- Memory recall parses the store once per recall instead of twice (V5-17).
- The mission spool drain removes leftover `pending.jsonl.*.tmp` files older than one minute.

### Docs
- CHANGELOG entries 3.5.21–3.5.40 moved to `docs/archive/CHANGELOG-3.5.21-3.5.40.md`, keeping the package under its size ceiling. Entries 3.5.41–5.0.15 moved to `docs/archive/CHANGELOG-3.5.41-5.0.15.md` for the same reason.
- The native-parity bench bounds each timed run (10 min) so a hung binary cannot stall it; a timed-out run is marked `timedOut` (the measured child under `/usr/bin/time` may outlive it).
- V5 trace ledger updated for the requirements above. New tests: A33 memory survival across a project refresh, A33 restore of a v5.2.24 mission journal, decision accept-cache lifecycle (legacy shape, STOP, duplicates).
- Removed the unshipped `src/core/agentRuntime/context.js` and its tests; a repo guard now fails on unreachable or unexplained test-only `src/` modules (V5-13).

## 5.2.24 - 2026-12-09

### Fixes
- Subagent cap: when the mission journal lock timed out, a finished agent’s `dispatch.end` was spooled to `pending.jsonl` and nothing drained it, so the slot stayed taken until the 6 h stale cutoff (live 8-agent run: the cap behaved as 7 and the 8th real agent was denied). `dispatchStart` now drains the spool before counting running dispatches (150 ms lock wait, so a contended lock leaves the hook budget to the cap check). Regression test in tests/mission/dispatchCap.test.js.
- The spool drain claims `pending.jsonl` by an atomic rename under the lock, so an entry spooled (without the lock) during a drain is no longer deleted unread; a claim left by a crashed drain is applied on the next drain. Spooled entries keep their `spooledAt` time, and the overlap bench uses it instead of the drain time.

### Evidence
- V5-04 live eight-way run through the real hook path (Claude Code Agent tool → PreToolUse mission-capture → dispatchStart, cap 8): 8 overlapping agents held for 1.6 s, the 9th denied, all 8 completed (docs/release/evidence/v5-04-live-8way-2026-12-09.json). New scripts/bench/v5-04-dispatch-overlap.mjs measures overlap from the mission journal. Trace V5-04 301-306, 308 and 319-320 done; 307 and 309 partial (no per-agent outcome, no host capacity/provider record); 310-312 and 317-318 partial (deny instead of queue; lightweight read-only workloads); 313-316 open (nested launch, interruption/takeover not exercised).

## 5.2.23 - 2026-12-09

### Fixes
- The user-playbook hash manifest (`src/core/data/userPlaybookShippedHashes.json`) lacked the shipped bytes of architecture-decision, autonomous-run, prototype and skill-evaluation, and the 5.2.20 bytes of feature-implementation and release. An unedited v3-era seed of those playbooks (no recorded hash) was kept as an owner edit instead of being refreshed. All six hashes are added, and a new test fails whenever a shipped playbook's bytes are missing from the manifest.

### Tests
- memoryBench case 2 (repo isolation) flaked under load: its snapshot excluded a growing list of lanes, and a lane written by a live session (not by the bench) changed an mtime. The snapshot now covers only the memory-store lanes the bench could write (storage/memory/, storage/learning/, storage/config.json), and a failure names the changed paths.
- stopGateReceiptCapture "verdict history bound" timed out at 15 s under load: it ran 12 masked runs where 9 already overflow the 8-entry history; now 9 runs with a 40 s budget (each receipt fingerprints a real Git fixture; no mock).
- routerDeadlineMarker: the arm and recovery router runs used the default 3 s hook self-deadline, so under load they were killed before the route was committed (ENOENT on kill-session.json). Only the kill cases keep the 2.5 s deadline; the other runs get 30 s.
- tests/mission/playbookReply.test.js resolves the playbook directory from the test file instead of the working directory.

## 5.2.22 - 2026-12-09

### Fixes
- The combined `decide` request asked only for each answer's `value`, so the route `intent.kind` answer carried no probability and the accept policy (selected-label probability ≥ 0.8) refused every answer as `no-confidence`. The accept question now opts in (`askProbabilities`) to an optional `<key>#probabilities` field (one number 0..1 per allowed value). It is validated fail-closed and the answer is kept either way: the distribution is dropped when a label is unknown, a number is out of range, the sum is not about 1, or the top label is not the chosen value. A kept distribution is marked `uncalibrated`. Other batches (review findings, route shadow) are unchanged.
- The accept policy now refuses any answer marked `uncalibrated` with the new reason `uncalibrated` (UNIC_DECISION_SPEC §7/§11: uncalibrated output must not cross a hard threshold). The stated probability is kept on the receipt as shadow evidence, nothing is applied, and a near-tied stated distribution does not offer the owner a choice list. Applying a model-stated distribution needs a held-out calibration that marks it `eligible`; this release does not include one, so auto-accept still does not apply live gateway answers.

### Changes
- The prompt hook's inline gateway ask is now opt-in: `decisionPlane.accept.hookInline` (default `false`). A live A/B on the real hook and gateway (`scripts/bench/v5-03-accept-ab.mjs`, evidence `docs/release/evidence/v5-03-accept-ab-2026-12-09.json`) showed that the inline ask delivered 0 of 4 answers in the same turn, because the gateway takes 1.7–3 s against ~1.9 s of hook budget, while adding ~1.8 s to every prompt (median hook 2.07 s vs 0.22 s). Cache-only delivered sooner (median 3.5 s, a lower bound because it needs the same prompt again, vs 5.4 s). Both arms delivered an accepted answer for 3 of 4 eligible prompts; the A/B ran before the `uncalibrated` gate, and every such answer matched the deterministic kind, so it measures delivery time only, not a change of action. The route helper (`route-task.mjs`) still asks inline (`accept.inline`).

### V5 trace
- V5-03 #460 done: the delivery-time choice above, measured on the same workload with policy checked per row.
- V5-04 335, 336 and 420 done, 340 partial: `tests/e2e/journeys/v5AcceptanceA10.test.js` (7) runs A10 on an installed project through `bin/ukit`, the installed hooks, task claims, `test-batches`, `land-worktree` with real git worktrees and `mission verify`/`close-check`. 340 stays partial: the workers are scripted, the heavy-job memory budget is checked at planner level only, and there has been no live 8-agent host run.
- A11 (task-specific route) runs on an installed project: `tests/e2e/journeys/v5AcceptanceA11.test.js` (7) puts a narrow investigation, an implementation and a high-risk schema migration under one main task. Each dispatch records its own lane, tier and effort (`find-cause`/code, `local-fix`/code, `shared-edit`/smart/high with the risk codes as the reason). The routed tier stays smart when a cheaper subagent model is requested: the cheaper model is recorded as `requestedTier` and the hook advises a smart-tier agent (advisory, not enforced), `modelTiers` aliases decide `requestedTier`, and the fix-loop escalation applies only to the looping assignment with an active lease. Not proven: the tier is advisory, not enforced (the cheaper model still runs); the dispatch record names no concrete model per lane, there is no provider-unavailable fallback, and the escalation lease is seeded through the installed escalation code rather than produced by a live fix loop.

### Follow-through and end-to-end delivery (EXEC-05)
- Follow-through after a fix. Code fact: up to 3.10.4 a Stop hook (`completion-gate.sh`) blocked an unfinished completion; 4.0.0 made it `exit 0` and removed the Stop hook, and no later rule said what "related" work to finish after the reported line, while "Keep scope tight" and "no unrelated changes" favoured asking. (A 3.10.4 headless replay also stopped after the first fix, so how much the old gate caused V3's behaviour is unverified.) A new shared rule, EXEC-05, is now in CLAUDE.md, AGENTS.md, `.omp/RULES.md` and the bug-fix playbook. The agent now:
  - names the root cause as a searchable pattern and looks for it in one parallel read-only batch (callers, sibling paths, shared helper or contract);
  - fixes each lead with the same confirmed cause one at a time, and adds any new lead a fix exposes;
  - stops when no concrete lead is left, without scanning the whole repo;
  - runs the checks itself after the last edit, on every path it touched. An in-scope failure that check exposes goes back on the lead list. A "not verified" line about a path a tool can reach means the work is not done.
  
  A different-cause defect met in what the task reads or runs is fixed too when code, tests, docs or memory already state its intended behaviour and the fix is local and reversible; one that needs a product decision, a redesign or an irreversible step is reported with options, not changed. An advisor or reviewer finding confirmed in scope is fixed, not relayed. STOP, read-only and "only X" requests still win. small-feature and feature-implementation get the same same-cause rule.
- Memory → impact. The edit-graph hint (PostToolUse Edit/Write on Claude Code and omp; `resolve-context --target` on Codex) now also lists the target's callers (importers: top 3, plus an overflow count). It closes with an "impact leads" line: a same-cause defect in a mirror or caller is the agent's to fix, and the listed tests are rerun after the last edit.
- Playbook composition. When the router lists several playbook candidates (one prompt, several intents), the primary-intent playbook drives. The others' check, test and evidence steps are folded into one todo list and verified once after the last edit, instead of picking one playbook and dropping the rest. This applies to CLAUDE.md, AGENTS.md, `.omp/RULES.md`, the hook candidates line and the `route-task` candidates line.
- Pre-handoff sweep. Before the final reply the agent works through its own "Cần làm thêm": anything it would recommend and can do safely now (a missing regression test, a broken test script, a reachable check) is done and verified; a project test command the agent had to work around is fixed rather than silently bypassed. Only owner-only inputs, product decisions and irreversible steps are left for the owner. A different-cause defect found on the way is handled by the rule above and reported as a bug with its impact (crash, hang, wrong data). The final-report language line says the same.
- End-to-end delivery, not only crash fixes. A change can run without crashing and still leave the user's goal half done: a new view that the API returns but no UI column shows, or an FE form field that BE/DB never saves. A new or changed field, column, view, endpoint or enum now goes along the path an existing sibling of it already takes (DB/migration → query/view → API/serializer → types → UI column/form/filter → export → tests/docs) and is added on every layer that sibling reaches. A layer no sibling reaches is recommended, never invented. A feature counts as done when the user's need works and the reply shows the result; any part of the goal the agent cannot close safely ends the reply as a concrete recommendation. This is in CLAUDE.md, AGENTS.md, `.omp/RULES.md`, feature-implementation and small-feature.
- Secondary intents. When one playbook is injected and the prompt also asks for another stage (for example fix and then release), that playbook's check and evidence steps are folded into the same todo list. The release playbook marks its numbered steps as the UKit repo's own chain; in any other repo it follows that repo's release process in dependency order, runs every check it can, names the exact missing input (such as a staging token), runs a publish/deploy step only when the ask grants it, and stops before publishing when the ask was only to prepare.
- Edit hint: it names only the lead kinds that are present (mirror, caller, tests), under the 600-char cap drops whole lines (callers kept longest) with an omitted count and builds the leads line only from what is still shown, and no longer repeats callers under "often changed together".
- Speed: one read batch per round, reuse evidence already gathered, rerun a check only when an edit since its last run can change it; small-feature now says its test budget limits where new tests go, not which affected tests run.
- No Stop gate, no new command and no new review round. Unedited `~/.ukit/playbooks` refresh on `ukit update` through new shipped hashes.

### Evidence (follow-through)
A/B replay on the same base (registry 5.2.20 against this candidate, which differs only by this patch). Same prompt, Claude Code sonnet, isolated HOME:

| Fixture | 5.2.20 | Candidate |
|---|---|---|
| A→B→C chain | Fixed A only, then asked "sửa luôn" | Fixed A, B and C, checked all three after the last edit, did not touch products |
| Single bug, no sibling (3 runs each) | 4 turns, 11–14 s | 8–9 turns, 23–25 s; same one-line diff, plus a sibling search and a test run |

On the earlier 5.2.19 base:
- The scope control ("chỉ sửa users thôi") touched only users.js and reported B and C.
- A Codex smoke run and an omp smoke run each fixed A, B and C and verified them.

End-to-end field fixture (FE-only prompt "thêm field Ngày sinh vào form và cột bảng"; an existing phone field runs through migration, store, API, types, a CSV export job and the UI): 5.2.20 carried birthday to DB, API and types in 2/2 runs but to the export job in 1/2; the candidate reached every layer including export in 2/2. Two runs each is a small sample.

Upgrade check: a candidate refresh over a 5.2.19 install updated CLAUDE.md, AGENTS.md, `.omp/RULES.md`, the runtime and the user playbooks.

## 5.2.20 - 2026-12-09

### Features
- Mission dispatch hook (`mission/hooks.mjs` `dispatchStep`, PreToolUse on Claude Code / omp `task` batches / Codex `ukit mission dispatch`) now applies the fix-loop lane escalation persisted on the session's route state (`routeSummary.escalatedLane`) to the dispatch of the looping work only. All of these must hold: `routing.escalation.stage` is `canary` or `default` (shadow/off never change an action); the route state is this session's own committed record; the escalation lease is active (attempts left, TTL not passed); the dispatch's own router lane equals the lane that escalated (`lease.baseLane`), so an unrelated dispatch in the same session keeps its lane; the lane is never `review-release`/`informational`; the escalated lane is a known contract lane (never `blocked`). The tier is never lowered. The dispatch event records the new lane and the reason `lane <base>-><escalated> fix-loop: …`. Fail-open: any error keeps the router lane.
- `compactRouteSummary` now persists `escalationLease` with the escalation fields, so a reader of `skill-router-state.json` can tell a live escalation from a spent one.

### V5 trace
- V5-03 #500 done: decision → escalation → receipt → production dispatch hook is covered by `tests/mission/v5EscalatedLaneDispatch.test.js` (11 cases: default and canary positives; shadow, blocked, other session, unrelated lane, review, expired/spent/missing lease and incomplete publication negatives; removing the wiring, the lease check, the lane-scope check or the review guard each fails a case), and the live bench now drives the hook path (`gpt-6-luna` answered `find-cause`; evidence `docs/release/evidence/v5-03-live-decision-trace-hook-2026-12-09.json`).

## 5.2.19 - 2026-12-09

### Fixes
- Mission graph load (every prompt capture, TodoWrite sync and pre-compact) now reads only the journal events after the graph snapshot instead of the whole journal. It uses the tail only when it anchors at the snapshot event (same sequence and event id) and has no gaps, and falls back to the full read otherwise; the snapshot now records the anchor event id. On a 2 GB, 8.2M-event mission the load drops from 14.1 s / +3.8 GB RSS (full read) to 2.4 s / +509 MB (tail read), both measured in the same run (`docs/release/evidence/v5-03-lifecycle-metrics-2026-12-09.json`, m449).

### V5 trace
- V5-03 #500: one real fix-loop decision traced live (`gpt-6-luna` via the UNIC gateway → `find-cause` escalation → decisions.tsv receipt → dispatch with lane + reason → completed), plus a focused regression test. Still partial: the lane is passed to the dispatch by the test/bench; the production dispatch hook does not yet consume `escalatedLane`.
- V5-03 444/445/446/449/456: lifecycle metrics measured from the real mission journal, decisions.tsv and 188 transcripts (`scripts/bench/v5-03-lifecycle-metrics.mjs`).
- V5-03 494-498: Vietnamese final report `docs/release/v5-final-report-vi.md`. It states honestly that the route stage is still shadow, so no model decision changed an action on real data.
- V5-04 321-340 and 381-420 audited per id against the existing tests (17 covered, 39 partial, 4 with no test).

## 5.2.18 - 2026-12-09

### UVE evidence safety (repo-wide review, requirement 481)
- Full `test-batches run` freezes every file's evidence key before execution; a file whose inputs change during the run gets no cached evidence.
- A run whose verdict is `UNSAFE` (guarded path changed) never records pass evidence, in both full and `--changed` modes.
- A batch whose runner exits non-zero while every reported test passed (vitest unhandled error, jest teardown/coverage threshold) is now `FAIL`, never `PASS`.
- `run --changed` commits the native impact checkpoint only when the git changed-file set after the run equals the planned one, so a file edited mid-run outside the plan cannot be persisted as verified.
- Known limits (documented, unchanged): environment-variable values are not part of the evidence key; `uve-preflight.mjs` ships without a production caller.

### Fixes
- The episode CLI version probe now waits 5s instead of 2s, so a loaded host no longer times out the probe and accepts a PATH `ukit` that is older than the project runtime.
- The handoff same-session race test waits for its marker by condition instead of a fixed 2s sleep.

### V5 trace
- V5-03 421-500 re-audited against real evidence; V5-04 301-320 host-lane probe recorded (7 lanes launched, 5 proven overlapping; eight-way proof not met).

## 5.2.17 - 2026-12-09

### UVE benchmarks (requirements 774, 780, 795)
- 774: N=1 coordinator baseline (`docs/release/evidence/uve-coordinator-contention-n1-2026-12-09.json`, 5 reps): 8040 ms uncontrolled vs 7958 ms coordinated median, 0 failures; lease overhead is within noise. Completes the 1/2/3/4-session series.
- 780: new `scripts/bench/uve-affinity-arms.mjs` (plain vitest vs file isolation vs fixture affinity, interleaved, 3 reps; `uve-affinity-arms-2026-12-09.json`): plain vitest 2.7 s, file isolation 15.0 s, fixture affinity 15.1 s on a 2000-case synthetic project. Fresh-process batching buys isolation and accounting, not speed, on small fast suites; affinity shows no measurable gain there.
- 795: new `scripts/bench/release-wall-vs-cpu.mjs` measures release critical-path wall time (`/usr/bin/time` real + per-phase timeline from result.json) separately from total CPU-seconds (user+sys of the reaped tree); artifact `release-wall-vs-cpu-2026-12-09.json`: one passing release:verify took 449 s wall and 2195 CPU-seconds (cpu/wall 4.88, phase overlap 2.83).

## 5.2.16 - 2026-12-09

### UVE flaky-test policy (requirements 351-354)
- `test-batches` now reports tests that passed only on a retry (vitest/jest `retry`: a passed test with recorded failure messages) in `summary.flaky` and a FLAKY summary line, separate from the clean counts. A retried pass is never recorded as UVE evidence or learned into the coverage map (`evidenceOk` = `fileOk` and not flaky). Real failures still fail the run; there is no quarantine mechanism. Tests: `tests/index/uve/uveFlakyPolicy.test.js`.

### UVE security (requirements 421-440)
- New `docs/release/uve-threat-model.md` (assets, trust boundaries, mitigations with code + test refs, residual risks) and adversarial suite `tests/index/uve/uveAdversarial.test.js`: prompt injection in source/test text, forged and corrupted evidence, cross-project reuse, secret-like env values, symlinked stores, interleaved writers, foreign-platform artifacts. Known residual: `writeGate`/ledger lack a symlink check (it.todo).
- UVE safety-policy suite (`tests/index/uve/uveSafetyPolicy.test.js`: lockfile forces all, auth change without native proof never skipped, exported-module and schema expansion, rename never falsely cached (history not carried), semantic lane never upgrades authority) and `tests/release/nativeTargetVerifiedClaims.test.js` (no native target advertised verified without evidence, UVE 765).
- New tests: `tests/index/uve/uveDiscoveryConfig.test.js` (widening/narrowing the vitest include never drops a test from accounting; config change forces all required, UVE 789) and `tests/index/uve/uveConcurrentRuns.test.js` (two racing `run --changed` controllers: honest verdicts, only integrity-valid evidence, failures never masked, UVE 772).
- V5 trace: UVE 341-360, 421-440, 741-770 and 771-800 tracked per requirement (349, 355, 755, 773, 794 kept partial with explicit gaps); V5-04 A24 worker comparison and UVE 461-480 evidence added.

## 5.2.15 - 2026-12-09

### UVE runtime coverage lane (requirements 141-160)
- `test-batches.mjs run --learn-coverage` (or `learnCoverage: true` in `.ukit/storage/test-batches.json`) learns which source files each test executes: one file per fresh process (vitest/jest), inspector precise coverage through a `NODE_OPTIONS --import` preload, so workers, dynamic imports and spawned Node children are observed. Only complete, passing, single-file runs that observed the test file are recorded in `.ukit/storage/uve/coverage.json` (content hashes + instrument identity; a map from another instrument or Node major is ignored until relearned).
- `plan --changed` and verification-plan merge the map add-only: an unaffected or cached test that executed a changed file becomes required with reason `runtime coverage: …`; nothing is demoted. Runtime-only edges are listed in `plan.coverage.missingEdges`.
- Not covered yet: file/config reads, DB/queue/service dependencies, non-Node runtimes. Tests: `tests/index/uve/uveCoverageLane.test.js`.

## 5.2.14 - 2026-12-09

### Decisions and release grant (V5-14)
- Established default: `decisionPlane.accept.preferences` maps a decision key to a saved value. On a genuine tie the saved value applies automatically when it is one of the tied options and the guard allows it (reason `saved-preference` on the receipt); otherwise the one simple choice is shown as before.
- Candidate-bound release grant: `ukit mission plan grant <version> [--by owner]` records `release-grant` evidence bound to the current candidate and version. A plan that lists `release-grant` in `releaseGates` blocks only publication until the grant exists; independent milestones keep moving.

### Optional expansion (V5-15)
- `ukit mission plan expansion propose|accepted|declined` records a wider rewrite as an optional item with evidence, modules, value and scope. It never holds the accepted scope open; an accepted one becomes milestone `x-<id>`.

### Package
- Four repo-only scripts (trace-master, field telemetry/replay, test-speed inventory) are excluded from the npm tarball; size ceilings unchanged.

## 5.2.13 - 2026-12-09

### UVE benchmark v1 (repo-only, not shipped)
- 29 real cases (`scripts/bench/uve-benchmark.mjs`, frozen protocol, leakage + scorer tests). Report `docs/release/uve-benchmark-report.md`: 29/29 detected, 0 false greens, cost ratio 0.963 (≈ select-all); 8 timing runs p50 14.3 / p95 18.2 min, so the 10-minute target is not met. UVE stays early feedback only; release policy unchanged. `uve.mjs` and the gate are unchanged.

### Test fixtures
- rm-allowlist hook tests use a temp project instead of the checkout (a worktree's symlinked `node_modules` is correctly denied); hook unchanged.

### V5 acceptance
- **V5-03:** `nextStep` reports a ready milestone while dependency jobs run (`await-job.ready`), only when every running job names the milestone it gates and the candidate provably does not depend on a waiting one: its declared `after` ids are all done, or (no `after`) it comes before every waiting milestone in plan order. A downstream milestone is never offered, and a job without a gate still blocks all.
- **V5-05:** a failed Agent/Task dispatch is recorded via the `PostToolUseFailure` chain; repeated failures of the same assignment escalate one tier (cap smart) with a recorded reason. Other tools' failures exit before any import.
- **V5-02/10/14/15:** acceptance tests (goal replay, closure claim audit, grant scope). Open gaps: candidate-bound release grant, established-default key, backlog-expansion API.
- **Trace:** V5-12/V5-20 rows extracted (no raw text); stale matrix and `uve.md` claims corrected.

## 5.2.12 - 2026-12-08

### UVE gate: rerun on 5.2.11 rules, still CLOSED (win32-x64)
- All 20 shards of `uve-shadow.yml` run 48058226449 (`ci/uve-shadow` @90839ebd, `missRule: isolation-rerun-v2`) are in the ledger: `docs/release/uve-evidence/shadow-ci-<platform>-r48058226449-shard{1..4}.json`. Each platform has 48 comparisons on the current rules (24 from this run plus 24 from earlier evidence on the same rules hash), 0 errored.
  - **darwin-arm64** 0 confirmed misses (33 detected), **linux-arm64-gnu** 0 (28), **linux-x64-gnu** 0 (28), **win32-arm64** 0 (30).
  - **win32-x64**: **1 new confirmed miss** in shard 3: mutation #14 (`execution-contracts.mjs`, supported versions) -> `tests/core/stateFileLocks.test.js`, alone under the mutation fail/fail/pass/pass/fail (3/5), alone on the baseline 5/5 pass. Under `isolation-rerun-v2` that is a confirmed miss (3 > 0), and the job failed. With the 5.2.11 miss (#9) the ledger now counts 2 on win32-x64.
- The miss is kept as recorded. It looks like a Windows lock-timing flake rather than a selection hole: in the same shard the same file failed alone on the unmutated baseline 1/5 under #15 and 5/5 under #17, and its static imports (`fileOps.js`, `output/index.js`, `compact/threshold.js`, `compact-threshold.mjs`, `token-utils.mjs`) do not reach `execution-contracts.mjs`. A test that flakes on Windows can still be counted as a miss under the rule; that closes the gate, it never opens it.
- `gate.json` stays **CLOSED** on every platform (one confirmed miss anywhere closes all). `run --changed` keeps running the full set; release always runs the full suite.

### release:verify: transient Vite config bundle no longer drifts the candidate
- Two concurrent vitest phases (live documentation preflight and doc contracts) each write a transient `vitest.config.js.timestamp-*.mjs` next to the config while loading it. A phase that ended while the other phase's file existed saw a different candidate fingerprint and `release:verify` refused PASS ("did not run against the frozen candidate"; seen twice on the 5.2.12 candidate). `/vitest.config.js.timestamp-*.mjs` (root-anchored, so no file under `src/` or `template_project/` can be hidden from the fingerprint) is now in `.gitignore`, so the file is not a candidate input.

### Cross-platform CI on the shipped 5.2.11
- `cross-platform-ci.yml` run 48059915409 on 90839ebd (v5.2.11, ref `ci/xp-5.2.11`, dispatched with `ci-check`): **PASS** on windows-latest, windows-11-arm, macos-latest, ubuntu-latest and ubuntu-24.04-arm. Every job passed HOME isolation, hooks native gates, artifact checks, `npm pack` dry-run, a real v3 -> candidate upgrade through the old updater, and the User Layer check. Evidence: `docs/release/uve-evidence/ci-cross-platform-2026-12-08-v5211.json`. darwin-x64 has no runner.

## 5.2.11 - 2026-12-08

### UVE gate: Windows evidence added, gate CLOSED on every platform
- The 8 Windows shards of `uve-shadow.yml` run 48042358987 (`ci/uve-shadow` @7c2f7211, rules hash c9cd04ff…, shipped prebuilds) are in the ledger: `docs/release/uve-evidence/shadow-ci-win32-{x64,arm64}-shard{1..4}.json`, universe 553 each.
  - **win32-arm64**: 117 baseline failures excluded, 24 comparisons, 15 detected, 0 confirmed misses (would pass its criteria on its own).
  - **win32-x64**: 118-120 baseline failures excluded, 24 comparisons, 17 detected, **1 confirmed miss**: mutation #9 (`src/core/skillProfile.js`), `tests/core/cacheUtilsConcurrency.test.js` failed in the full run, was outside the selection (328/553), reproduced alone under the mutation within 3 reruns and passed alone 3/3 on the baseline (implied by `isolation-rerun-v1`; the per-run detail was not recorded by the harness at 7c2f7211). That makes it a confirmed miss under `isolation-rerun-v1`, and the job failed.
- One confirmed miss closes the gate everywhere, so `gate.json` is now **CLOSED** for darwin-arm64, linux-arm64-gnu, linux-x64-gnu, win32-arm64 and win32-x64. `run --changed` therefore runs the full set again on every platform; release always ran the full suite.
- The miss is kept as recorded, not reclassified by hand. It looks like a flake: the same file failed alone on the unmutated baseline (1 of 3) under mutation #10 in the same shard, is in the baseline-failure list of win32-x64 shards 1, 3 and 4, and its static import closure (`cache-utils.mjs` → `token-utils.mjs` → `async-lock.mjs`) does not reach `skillProfile.js`. A rerun decides.

### Shadow harness (repo-only)
- `uve-shadow-confirm.mjs`: the isolation rerun now runs both sides the same number of times (5 each, no early stop) and confirms a miss when the file fails alone more often under the mutation than on the unmutated baseline. Before, one baseline failure in 3 dropped the miss to unconfirmed, so a test that always fails under the mutation but flakes now and then could be hidden; now it stays a miss, and a flake that fails equally often on both sides is not attributed to the mutation. Confirmed misses keep their rerun evidence (`falseNegativeEvidence` in the artifact). New artifacts record `missRule: isolation-rerun-v2`; existing ones keep v1. Tests: `tests/bench/uveShadowConfirm.test.js`.

## 5.2.10 - 2026-12-08

### UVE gate: linux-x64-gnu opened on GitHub-hosted evidence
- First `uve-shadow.yml` run (48042358987, `ci/uve-shadow` @7c2f7211, rules hash c9cd04ff…, shipped prebuilds): the 4 `ubuntu-latest` shards cover all 24 mutations on linux-x64-gnu — universe 553, 25 baseline failures excluded, 14 detected, **0 confirmed misses**, 0 unconfirmed outside-selection failures. Raw: `docs/release/uve-evidence/shadow-ci-linux-x64-gnu-shard{1..4}.json`. `gate.json` now OPEN for darwin-arm64, linux-arm64-gnu and linux-x64-gnu. win32-x64 / win32-arm64 were still running when this release was cut and stay closed; darwin-x64 has no runner in the matrix and stays closed.

### Owner STOP
- A sentence after a stop that is only a resume word ("stop. ok continue", "dừng lại. ok tiếp tục đi", optionally + đi/nhé/please/now) is no longer read as STOP. Anything more after the resume word keeps the STOP ("dừng lại. tiếp tục sau", "stop. resume tomorrow", "stop. proceed only after I review"), as do a resume word asked as a question ("stop. continue? no", "dừng lại. tiếp tục?") and "stop. I will do it myself" / "stop. Thanks".

## 5.2.9 - 2026-12-08

### Owner STOP with a reinforcing tail (all engines)
- `classifyOwnerControl` now recognises a leading stop phrase followed only by reinforcing tokens ("dừng lại, không làm gì nữa", "dừng hết lại", "thôi dừng lại, chờ tôi", "stop, do nothing more", "stop now and wait"). A tail carrying any other word (a new task, a target) stays a normal prompt. Tests: `tests/mission/ownerStopTail.test.js`.
- The follow-up-task check after a stop sentence ("Sau đó …", "Và …") used an ASCII `\b`, which never matches after an accented letter, so "dừng lại. Sau đó chạy test" was read as STOP. It now uses a Unicode letter boundary.

### Mission requirements
- omp `@file` attachment wrapper lines (`<file name=...>`, `</file>`) are no longer journaled as requirements; the file content is kept.

### Evidence
- First live omp run (omp 18.20.0, UKit 5.2.8 from npm): context injection, mission capture, owner STOP blocking and the dangerous-command guard all observed live; the two fixes above came from it. `docs/release/uve-evidence/omp-live-2026-12-08.json`.

## 5.2.8 - 2026-12-08

### Selection gate is per platform (`uve.mjs`, shipped)
- Shadow evidence now records the platform it ran on (`prebuildKey()`), and `test-batches.mjs uve gate --evaluate` judges each platform separately. `gate.json` lists `platforms.<key>.open`; the gate opens only for the platform UKit is running on, so darwin evidence no longer opens the gate on Linux or Windows. Evidence without a platform never opens it, and a confirmed miss on any platform closes it everywhere. An older `gate.json` without `platforms` reads as closed until re-evaluated. Tests: `tests/index/uve/uveGatePlatform.test.js`.

### Shadow harness (`scripts/bench/uve-shadow.mjs`, repo-only)
- The harness no longer counts its own `node_modules` symlink as a changed file (on Linux it forced every plan to the full suite). Runs on Windows: junction link, vitest started through node.
- New manual workflow `.github/workflows/uve-shadow.yml`: the harness on 5 runners × 4 shards, uploads per-platform evidence. Not run yet.

### Evidence
- Shadow v5 (snapshot db3cb49f, 24 mutations each): darwin-arm64 and linux-arm64-gnu (container, non-root, shipped prebuild) — 14 detected, 0 confirmed misses, recall 1, mean selection 0.8182. Gate OPEN for darwin-arm64 and linux-arm64-gnu; closed elsewhere. `docs/release/uve.md`, `docs/release/uve-evidence/`.

## 5.2.7 - 2026-12-08

### Resource coordinator no longer starves small machines (`uve-slots.mjs`, shipped)
- In a memory-limited container (2.5 GB cgroup) every coordinated test run waited the full 600 s and failed: an unseen project is estimated at 2048 MB + 512 MB reserve, more than the container ever had free, and admission refused it although no other UKit run was active (pre-fix raw output: `docs/release/evidence/uve-coordinator-contention-cgroup-prefix-2026-12-08.txt`, 12 failures, makespan ~600 s). The memory check now only throttles while another UKit lease is held; with none held the next job starts. Critical OS memory pressure still blocks. Regression test in `tests/index/uveSlots.test.js`.
- Measured after the fix in the same container (4 projects, 3 reps): coordinated makespan 31.5 s vs 39.9 s uncontrolled, peak RSS sum 782 MB vs 2341 MB, minimum free memory 2085 MB vs 1344 MB (uncontrolled worst 147 MB), 0 failures in both. `docs/release/uve-coordinator.md`, `docs/release/evidence/uve-coordinator-contention-cgroup-2026-12-08.json`.

### Linux native prebuild lookup (`uve.mjs`, shipped)
- `repoPrebuiltBin` looked up `prebuilds/linux-<arch>/`, a key that does not exist (Linux prebuild keys carry the libc: `linux-<arch>-gnu|musl`), so on Linux the shadow harness and the gate's native probe never found the shipped binary. New `prebuildKey()` matches `prebuilds/manifest.json`; `tests/index/uve/uvePrebuiltKey.test.js` checks all 8 targets.

### Evidence
- Cross-platform CI run 48008619444 on 5.2.6: all 5 runners pass; both Windows runners executed the native impact/protocol-v2 suites (326 tests, 304 passed, 22 skipped; was 54 skipped). `docs/release/uve-evidence/ci-cross-platform-2026-12-08-v526.json`.

## 5.2.6 - 2026-12-08

### Native kernel tests run on Windows
- The UVE `impact` / protocol-v2 native suites (impact parity, checkpoint, recovery, scoped uncertainty, adoption parity, protocol v2, real-op bridge) no longer skip on win32: they resolve and run the shipped win32 prebuild. Windows execution is unverified until the next cross-platform CI run (the 5.2.5 run 48000084688 predates this change). Only cases that drive fake `/bin/sh` binaries keep a narrow win32 skip with its reason.
- Cross-platform CI now runs `tests/index/uve/uveNativeReal.test.js` and requires three impact/protocol-v2 tests to pass on every runner OS, so a future win32 skip fails CI.

## 5.2.5 - 2026-12-08

### Release playbook (shipped)
- `playbooks/release.md` now orders the two quality gates: independent review → fix → re-review until APPROVED, then `yarn release:verify` last on the same commit. A review finding forces a re-verify, a verify run never forces a re-review; any code change after verify reruns both. Installed projects get it through `ukit update`.

## 5.2.4 - 2026-12-08

### Faster tests for installed projects (`test-batches.mjs`, shipped)
- Lane-balanced batch packing when `workers` > 1: each file goes to the least-loaded worker lane and a batch closes when that lane is full, so lanes finish together. Simulated on seeded duration sets (300-1000 files, 4-8 workers) the time lost to batch tails dropped from about 25% to 9-17% over an ideal queue. The serial (`workers` = 1) plan, memory budget and one fresh process per batch are unchanged.
- vitest/jest batches get `NODE_COMPILE_CACHE` under `.ukit/storage/cache/node-compile` (Node >= 22.1 reuses compiled bytecode; older Node ignores it). Measured start-up on a 1-file vitest project: median 692 ms vs 899 ms. A user-set `NODE_COMPILE_CACHE` is never overridden; `UKIT_NODE_COMPILE_CACHE=0` turns it off. Tests: `tests/scripts/testBatchesSpeedups.test.js`.
- Not changed by default: worker count stays 1 unless set (`--workers`, `workers` config or the opt-in resource coordinator), because file-level parallelism can expose fixtures that share ports or temp dirs.

### Release pipeline (repo-only)
- Core suite lanes pull chunks from one shared queue (longest first, fail-first tier order kept, every file exactly once) instead of fixed batches, so no lane idles while another still has work.
- The publish guard no longer requires the independent review to finish after `release:verify`: the review runs first and `release:verify` is the last test before publish. Both stay bound to the exact candidate fingerprint, so a review of different bytes still never passes.
- A lane stops claiming new chunks after ~70% of the per-step deadline (the last lane never does), so a serial or load-throttled run cannot push one lane past the deadline; `release:verify` refuses PASS unless every chunk has a pass marker. The queue directory is only given to the core lanes. Phases are labelled `Core test suite (lane i/5)`.
- The adaptive heavy-phase cap discounts its own running phases with a decaying estimate that mirrors the 1-minute load average, and held phases are re-checked every ~3 s instead of ~10 s. Tests: `tests/release/coreQueue.test.js`, `tests/release/releaseDagOwnLoad.test.js`.

### Tests
- `tests/hooks/p0OmpAcceptance.test.js` raises the router hook deadline for its own run: on an overloaded host the 3 s hook watchdog could fire before the route was published and the test read the previous route. Routing semantics are unchanged; the production deadline stays 3 s.
- `tests/index/laneParity.test.js` sets a 20 s hook deadline on its hook spawns (p0OmpAcceptance uses 60 s) (it hit the 3 s watchdog under load in a release run). A suite-wide default was tried and rejected: hang-recovery hook tests rely on the 3 s default firing.

## 5.2.3 - 2026-12-08

### Fixes
- npm artifact: Python bytecode (`__pycache__/`, `*.pyc`) is excluded from the package. On CI the Python gate tests ran before the artifact check and their bytecode was packed, pushing the unpacked size over budget on every platform (cross-platform CI run 47977602638). Regression test: `tests/integration/packPycacheExclusion.test.js`.
- Windows: the protocol v2 bridge fake-binary tests are skipped on win32 like the existing nativeHash/nativeGrep fake-binary suites. Their stand-in binaries are POSIX `sh` scripts that Windows cannot spawn (`spawn-failed`), so these were test-environment failures, not bridge defects.

### Verification
- First manual cross-platform CI run on 5.2.2 (Windows x64 + arm64, macOS, Linux x64 + arm64): HOME isolation, documentation registry, hooks and user-layer safety stages passed on all five hosts; the two failures above are fixed here.

## 5.2.2 - 2026-12-08

### Fixes
- Worktree scope (V5-15): when a task is bound to one worktree, an Edit/Write into a sibling worktree is now denied by the installed hook chain (exit 2 with a deny reason). Before, the refusal was swallowed as an advisory backup error and the write went through. The direct `pre-edit-backup` CLI keeps exit 1. The deny applies only to targets inside a sibling linked worktree of the same repository; paths outside every worktree (e.g. `~/.claude/plans`) keep the advisory backup error (`tests/hooks/safePatchWorktreeDeny.test.js`).
- `review-verdict.mjs` (shipped): `truncate` no longer splits a UTF-16 surrogate pair (guard ported from the removed src copy).

### Lean code (requirement 798)
- 9 more modules with no production or repo-script caller removed (`taskProgressGuard`, `reviewPolicy` shim, `impactContext`, `reviewVerdict`, `sessionBoot`, `schema/compatibility`, `support/renderer`, `codeintel/manifest`, `classifyHang`); their tests now target the shipped `.mjs` copies. `scorecard`, `replay`, `perturbation` kept (used by `scripts/bench/data-foundation.mjs`). Audit: `docs/release/v5-lean-audit.md`.

### Acceptance and evidence
- End-to-end journeys for V5-03/04/05/06/07/13/15/16/17/18/19/20 through the real `bin/ukit` and installed hooks (`tests/e2e/journeys/v5AcceptanceA.test.js`, `v5AcceptanceB.test.js`).
- Linux: the four linux prebuilds (arm64/x64, gnu/musl) pass `tests/native` (160/160 each) in local Docker containers (x64 emulated); cgroup CPU/memory limits are read correctly in a constrained container. Not GitHub-hosted runners; Windows not executed.
- Coordinator: the N=2 queue gap is fixed and measured (queued 23–193 ms, was ~10 s; makespan within noise of uncontrolled).

### Tests
- Test helper children that never exit on their own (hang workers, lock holders) now exit when the spawning test process dies, so a killed vitest run leaves no orphan node processes (verified on macOS and in Linux containers).

## 5.2.1 - 2026-12-08

### UVE
- Impact selection (JS and native, same rule): a test file that imports `child_process` or `worker_threads` (including `node:` forms) is required whenever any code file changes, because the code it runs in a child process is invisible to the import graph. Reason shown: "starts a child process (...)". Mean selection on the shadow corpus rose from 0.7716 to 0.8145.
- Gate: the native-impact authority criterion applies only to non-forced comparisons; a comparison counts as forced only when it selected the whole universe. Misses must still be 0.
- Shadow harness: a failure outside the selection counts as a miss only if it reproduces alone under the mutation and passes 3/3 on baseline (`scripts/bench/uve-shadow-confirm.mjs`); otherwise it is recorded as `unconfirmedOutside`.
- Shadow v4 (`docs/release/uve-evidence/shadow-2026-12-08-v4.json`, darwin-arm64): 24 comparisons, 0 confirmed misses, recall 1.0 (v3: 0.9924). The UVE gate is open on darwin-arm64; Windows and Linux are not claimed. `gate.json` records no platform, so the open record is also read on other platforms; it is evidence for darwin-arm64 only.

### Native
- All 8 prebuilds rebuilt locally from current sources with the CI flags so installed users get the spawn rule. darwin-arm64 and darwin-x64 handshakes executed; linux and win32 binaries built, not executed.

### Tests and release
- Test runs keep their temp files in a run-scoped `ukit-test-run-*` dir (TMPDIR/TMP/TEMP redirected in globalSetup) and remove it at the end; the isolated handoff lane does the same.
- `release:verify` runs a temp-dir preflight: when TMPDIR holds over 20,000 entries it prunes UKit fixtures older than 2 h (120 s budget; release runs, test venvs and Claude dirs protected) and warns about orphaned processes. Long-lived UKit dirs (`ukit-npm-cache`, `ukit-uve-shadow-wt`, `ukit-stall-captures`) are protected too. Opt out with `UKIT_VERIFY_NO_TMP_PREFLIGHT=1`.
- The provisioned test Python venv is a persistent cache and still resolves from the real tmpdir (`UKIT_REAL_TMPDIR`, recorded by globalSetup before the redirect).

## 5.2.0 - 2026-12-08

### Native
- All 8 prebuilds rebuilt locally from current sources with the CI flags (darwin cargo, linux cargo-zigbuild with the glibc 2.17 floor, win32 cargo-xwin). darwin-arm64 and darwin-x64 handshakes executed; linux and win32 binaries built, not executed.
- Impact lock (JS and Rust, same behaviour): a failed reclaim always deletes its `.reclaim.*` tombstone; the owner releases by renaming the lock aside and deleting it only if it still holds its own record, and a release of a lock that no longer holds the owner's record leaves it untouched. The read-to-rename window is narrowed, not closed; the generation check still prevents corrupt writes. Tombstone names carry their creation time, and tombstones older than the 10 s staleness window are swept on acquire by that time (rename keeps the lock's old mtime).

### UVE
- Coordinator `maxSlots()` reads free memory from the same reader as admission (`vm_stat` on macOS, cgroup on Linux) instead of `os.freemem()`. One informal reading (not a saved artifact) showed about 950 MB from `os.freemem()` on an idle 24 GB Mac, which gives cap 1. This is the hypothesised cause of the ~8% N=2 makespan gap; the fix is not yet re-measured.
- Semantic lane live eval (req 740, `docs/release/uve-evidence/semantic-live-2026-12-08.json`, observed model `gpt-6-luna`): names-only prompt recall 0/5, same as deterministic; code-excerpt variant 5/5 in two passes (precision 5/5 and 5/7). Lane stays experimental and off by default (5 synthetic cases). `eval-semantic.mjs` now passes the home dir so the lane key is found, and gains `--out` and `--variant excerpts --merge`; `buildPrompt` accepts optional `testSnippets`/`maxSnippet`; test excerpts get the same absolute, `..` and root-escape checks as changed paths.

### Tests
- `prepare-release-worktree.mjs` preflight also runs the index gold gate, so a ranking regression fails in about 20 s instead of minutes into `release:verify`. The semantic-eval helper was renamed `withFabricatedSuggestions` because its old name outranked the expected file for a gold query.
- `test-batches.mjs` planner reads `// @test-size`: an app-heavy file takes 2 batch slots and the app-heavy case budget (ordering only; every file still runs once).
- New regression tests: impact lock tombstone, sweep-by-name and release race (JS 6, Rust 5), post-edit selection timeout, size-aware batch planning (6), `maxSlots` memory source.

## 5.1.11 - 2026-12-08

### Tests
- 11 more tests under `tests/scripts` resolve repo paths from their own file location (not `process.cwd()`); testing-quality skill now states the rule.

### UVE evidence
- 100k shared-core investigation (`scripts/bench/uve-shared-core.mjs`, `uve-evidence/scale-shared-core-2026-12-08.json`): the 446 s vs 307 s gap did not reproduce (100k full 133-140 s today). A real but smaller penalty remains when a near-full selection is passed to vitest as a file argv (+6% at 25k, +9% at 50k, +14-18% at 100k); a single directory pattern runs at full-suite speed. Bench-harness only: shipped UVE code never passes such a list.

## 5.1.10 - 2026-12-08

### Tests
- Release-verification tests (releaseDag, publishGuard, releaseCandidate, releaseTestAuditStep, verifyReleaseTimeout) resolve scripts and the repo root from their own file location instead of `process.cwd()`, so they pass when vitest runs from another directory with `--root`.

### UVE evidence
- Real-workload coordinator contention bench (`scripts/uve/bench-coordinator.mjs --contention`, `docs/release/evidence/uve-coordinator-contention.json`): N=2/3/4 concurrent 6000-case projects, 3 reps. Coordinated admission keeps makespan (N=3/4 within 0.2%, N=2 ~8% slower), finishes the median project 32-49% earlier and lowers peak RSS sum 30-47%; no failures either mode. OOM prevention not demonstrated (machine never near exhaustion); macOS only.

## 5.1.9 - 2026-12-08

### Release verification
- Boundary test pins the adaptive heavy cap at exactly 0.6 load per core (2 lanes, strict `<`); acceptance matrix evidence now says "adaptive heavy cap 1-3 lanes" instead of the stale "capped at 2".
- 5.1.8 was tagged and released on GitHub but never reached npm: its review transcript declared the final verdict twice, which the publish guard correctly refused. 5.1.9 ships the same change set plus these fixes.

## 5.1.8 - 2026-12-08

### Release verification
- Adaptive heavy cap runs 3 lanes while external load is under 0.6 per core (was 0.35). Measured on b28aa95d (10 cores): the old threshold stepped core batches 3-5 down to 2 lanes (491.5 s); 3 lanes passed in 382.7 s.

## 5.1.7 - 2026-12-08

### Release verification
- Core test suite split into 5 batches (was 4): with three adaptive heavy lanes, handoff + 4 batches left a second ~200 s wave on two lanes while the third idled. Same file set; every file still runs exactly once.

### Tests
- supervisor.test.js teardown removes runtime dirs with retries (ENOTEMPTY race with the closing supervisor under gate load); testing-quality js-vue lists the cause.
- 5.1.6 review minors: held-phase re-check assertion tightened; guidanceSupplementBinding route spawns get an execFile timeout.

## 5.1.6 - 2026-12-08

### Release verification
- Adaptive heavy-phase cap now discounts the verifier's own running phases from the load average (3 per running heavy phase); in 5.1.5 the handoff lane's own workers pushed load past the step-down threshold and core batches 1-2 waited until +125 s. Memory pressure is never discounted.
- A heavy phase held back only by the adaptive cap re-checks the cap periodically instead of waiting for the next phase to finish.

### Tests
- Concurrent real skill-router spawns that assert semantics (continuationContractOwnership, completionContractLifecycle, guidanceSupplementBinding) get router deadline headroom (UKIT_HOOK_DEADLINE_MS=15000); under three parallel heavy phases the 3000 ms self-deadline could fire before the route was published. testing-quality js-vue documents the rule.

## 5.1.5 - 2026-12-08

### Release verification
- The test-design audit no longer gates the heavy phases (it still runs and still fails the verify), and with `--changed` it collects only the changed test files instead of importing every test file (about 62 s on the 5.1.4 gate, measured 5 s in a loaded run).
- Adaptive heavy-phase cap: 2 by default, 3 on an idle machine (8+ cores, load per core under 0.35, 6 GB free), 1 under load or memory pressure; re-evaluated before each heavy start and never kills a running phase. `UKIT_VERIFY_CONCURRENCY` overrides.

### Tests
- Dogfood wave 3 of the `testing-quality` improve-suite workflow, covering about 50 of the slowest files: golden install or git seed per file with a clone per case, concurrent async spawns (stdin EPIPE handled), in-process skill-router cases with real-spawn boundary samples kept, and behaviour splits. Examples, measured alone: guidanceSupplementBinding 178→34 s, laneParity 34→8 s, uveCliRun 26→6 s, progressQuestionRouting 25→3 s, createScopeGuard 20→7 s, hookInputBounds 14→2 s, installPipeline.main4/main5 13→4 s, scriptsToolchain 17→3 s. Case counts unchanged; no test deleted, skipped or loosened.

### Hooks
- The `skill-router.sh` inline router is now `runtime/skill-router-core.mjs` (same output; the hook calls the module), so routing tests can run in-process.

## 5.1.4 - 2026-12-07

### Tests
- Dogfood wave 2 of the `testing-quality` improve-suite workflow: 12 of the slowest test files converted (shared golden fixtures, one-time `npm pack`, concurrent async spawns, in-process bulk cases with real-boundary spawn samples kept, shortened lock budgets). Isolated medians: guidanceSupplementBinding 182→84 s, historicalSemanticMetamorphic 47→17 s, routerDeadlineMarker 40→10 s, nativePublicationRouting 38→14 s, packageArtifact 48.6→19.1 s, interjectionTaskContinuity 26→17 s, playbookJournalReplay 22→6 s, sensitiveDataGuard 23→5 s, autoPermissionHooks 20→13 s, hookProcessTree 19→9 s, sessionPressureState 18.8→2.6 s, createOwnerGitPublish 19.9→14.5 s. Case counts unchanged (954), every conversion mutation-checked; no test deleted, skipped or loosened.

### Hooks
- `reset-compact-pressure.sh` honours `UKIT_PRESSURE_LOCK_WAIT_MS` (positive integer, can only shorten the wait: clamped to the 5000 ms default) so the fail-closed lock branch is testable without a real 5 s wait.

## 5.1.3 - 2026-12-07

### Tests
- Fail-first ordering: tests that failed on the last run, `--focus`/`UKIT_TEST_FOCUS` areas, changed tests and their directory mates run first (release core batch 1 and shipped `test-batches.mjs`); order only, every file still runs once. New `test-batches --fail-fast` stops after the first failing batch (verdict FAIL, unrun files listed). Fixed the vitest sequencer ignoring the planned in-batch order for priority files.
- New tests are ranked right after last-run failures. The fail-first order and dev loop (new tests → failing module → rerun → full confirmation run) are now a shipped rule in every installed project (CLAUDE.md, AGENTS.md, omp RULES) and in the `testing-quality` skill.

## 5.1.2 - 2026-12-07

### UVE
- Native impact scopes dynamic/unresolved-edge uncertainty to the owning tests instead of forcing the whole suite, and generated paths are excluded from impact nodes. The evidence-driven gate (`test-batches uve gate --evaluate`) and a 24-mutation shadow harness are in; the recorded gate is still CLOSED (shadow v2 was run before the scoping fix) and release verification always runs the full suite regardless of the gate.
- Fixture-affinity batch grouping and gated persistent worker reuse (`--persistent-workers`, `--fixture-affinity`): measured, both OFF by default.
- Machine-aware cross-process worker admission (`uve-resources`) behind `uve.resourceCoordinator`: OFF by default; the contention experiment measured no gain.
- Add-only runtime coverage seeds module (`uve-coverage.mjs`) with tests; it is not wired into `buildPlan` (no wiring instruction was recorded).
- Python and Rust import edges in the index, with uncertain-edge preservation (`lib/polyglot-imports.mjs`, now installed by the manifest).
- `post-edit-verify` selects tests through the verification-plan UVE planner (opt-in: `--json`/API callers only, so the hook never spends its 3 s deadline on it); trust-boundary tests and threat model; unsafe evidence keys and symlinked state dirs are refused.
- GPU: design doc and a measured wgpu closure spike only (`native/spikes/ukit-accel`, docs). No GPU code ships.

### Release verification
- Per-requirement trace ledger; flaky/failure policy for core batches (infra vs test failure, one logged infra re-run).

### Testing skill
- `testing-quality`: strict hard rules, single budget table, resource-based sizes, improve-suite workflow, review checklist, and the portable `test-speed-audit.mjs` helper.
- One size system: `test-batches` honors the `// @test-size small|medium|large` header (config category, then header, then path fallback); the audit no longer scans template-literal fixture text as executed code. Defects found while dogfooding are logged in `docs/plans/SKILL-DEFECTS.md`.
- Split rule now requires repointing every live reference to a split file's old path (heavy-first run order, impact test maps, inventories, allowlists); `tests/scripts/testPathReferences.test.js` checks the heavy list.
- Vietnamese final report sections are now "Đã làm / Đã kiểm chứng / Cần làm thêm" (owner request: the label "Còn dở" was unclear).
- Wave-1 test conversions (no case removed, no timeout raised): skillRouterHook in-process corpus run (103 s → about 33 s serial), handoffProvenance shared template and no 10.5 s sleeps (62 s → 16 s), releaseCompletionEvidence shared git fixture (46 s → 29 s), interjectionTaskContinuity snapshot restore, installPipeline golden-install clones; oversized hook files split by behaviour to their declared size budget.

### Fixes
- Impact lock reclaim is atomic in both engines (rename to a unique tombstone, re-verify the same dead owner, then delete; otherwise hand the lock back and retry). Regression tests simulate two reclaimers.
- Native `ps -o lstart=` start-token read has a 2 s deadline (matches the JS twin); a timeout means no token, so the lock is not reclaimed.
- Output-compression hook test no longer raises `UKIT_HOOK_STAGE_MS`; it feeds stdin from a file so staging is deterministic under load.
- Prebuilds: only `darwin-arm64` was rebuilt for the lock/timeout change; the other 7 targets still carry the 5.1.1 binary and need a `native-prebuilds` CI rebuild (they lack the atomic reclaim and ps timeout; the JS twin has the reclaim fix).

## 5.1.1 - 2026-12-07

### Release verification speed
- `release:verify` runs cheap gates first (test-design audit, new dead-code check, render, docs, skill audit) so cheap failures surface in seconds; 14 phases.
- `--collect-all` / `UKIT_VERIFY_COLLECT_ALL=1` runs every phase and reports all failures in one pass; PASS still requires every phase to exit 0.
- Core batches are planned by recorded per-file duration with last-failed and changed-since-tag files first; content hashes come from the Rust `hash` op (JS fallback); coverage union is asserted. Batch planning itself is still JS (no native scheduler op yet); no full-suite speedup is claimed.
- Hook stdin staging bound raised in the output-compression hook test to remove a load flake.

### UVE recovery
- Impact owner lock records `{pid, host, token}`; a lock whose owner is provably dead on the same host (or whose pid was reused) is reclaimed immediately in both the JS twin and the native kernel (dead-owner recovery 10.0 s -> 145 ms native). Unknown, live and foreign-host owners keep the 10 s timeout; the macOS start token is read under `LC_ALL=C TZ=UTC` so engines with different locale/TZ agree. Windows has no pid-reuse token (native keeps the timeout; the JS twin reclaims only a provably dead pid). All 8 prebuilds rebuilt.
- New recovery benchmark `scripts/bench/uve-recovery.mjs` (kill-all, cache delete, checkpoint corruption, concurrent recovery, dead-owner lock) with raw artifacts in `docs/release/uve-evidence/`.

### Mission
- `closureCheck` reports `status: 'stopped'` for a stopped goal or standing owner STOP.
- Normalization `mapping[]` entries carry `srcSpan` offsets into the original source.
- Approximate requirement spans use stemmed tokens; unprovable spans keep `span-unknown`.

## 5.1.0 - 2026-12-07

- Mission journals: `rechunkOversizedSegments` splits pre-cap oversized segments (events/journal/graph-archive) on line boundaries, byte-exact and order-preserving; later segments are renumbered contiguously, swap is crash-safe (fsynced temp chunks + intent marker, roll-forward on next call). Runs stat-only on `mission restore` and via new `ukit mission maintain`.
- UVE wiring (one selection path): `buildPlan` now takes "unaffected" proof only from the native `impact` op (protocol v2, `plan.authority` = `native-impact` | `conservative-fallback`, producer version recorded); native unavailable/uncertain/JS twin -> every closure-unaffected test is `required` (reason `native-unavailable` | `uncertain`), the JS closure survives only as an advisory `jsHint`. New `planWithUve` is the single entry used by `test-batches --changed` and `verification-plan.mjs` (its separate related/impact test selection is replaced by the uve plan; output contract unchanged, `uve:<authority>` reason added). Required tests ordered by `uve-rank` (reorder only); semantic add-only lane (`uve.add-test.v1`, now registered; `uve.semantic.enabled` default false) records `semantic: skipped|unavailable|applied`; `recordEvidence` re-hashes at record time and refuses evidence for inputs edited mid-run; native checkpoint committed only after a clean PASS.
- UVE safety: with the gate closed, `selectExecution` now runs the full set (required + cached + unaffected), so `test-batches --changed` can no longer PASS on an empty run list; a test linked to a changed file via text reference, dynamic/unresolved import or tests-map is never `cached` (the evidence key hashes only the import closure) and is `required` with a reason. An empty test inventory (nothing discovered) is `INCOMPLETE`, never PASS; an empty run list passes only when the gate is open and every test is cached or proven unaffected. `verification-plan` keeps cached direct dependents in its related tests (after the required ones).
- Playbook lane fallback: defect/symptom wording ("always produces an empty file", "returns 500", "không lưu được") now routes to bug-fix on the local-fix lane; standing-policy early return no longer swallows it.
- UVE coordinator (`uve-slots.mjs`): lease records with pid + process start-time ownership checks, fair cross-project admission (FIFO + bounded priority boost + aging), memory-pressure admission (macOS vm_stat, Linux cgroup v2/v1; Linux/Windows unverified), per-batch RSS telemetry, exclusive resource leases, queued-cancel, queued/exec/contention metrics, and `scripts/uve/bench-coordinator.mjs`.
- UVE M3 (experimental, add-only): `uve-semantic.mjs` deterministic trigger + validated semantic test suggestions via the existing decision contract (fabricated ids rejected, remove ignored, security tests kept, unavailable -> deterministic), hypothesis cache with model id + context digest, hidden-dependency eval fixture/script; not production-ready until independent eval.
- UVE worker protocol v1 (`uve-worker-protocol.mjs`, `uve-worker-hygiene.mjs`): control frames on a dedicated channel, receipt binding to action/attempt/snapshot/candidate/executed scope, crash or partial result is infra-failure never PASS, two-phase cancel ack (`cancel-received`, `tree-cleaned`), explicit-only retry, leak detector, process-tree kill (Windows path unit-tested by injection only), recycle policy; per-adapter `adapterManifest()`; `isolationPolicy()` diagnostics in test-batches plan/run output. Bench on 20 real tests: reuse 1.39x faster, no order dependence observed, but default stays fresh-process batching (`docs/release/uve-isolation.md`).
- Native kernel (UVE K1-K4): protocol v2 (envelope with requestId/candidateId, status vocabulary, typed errors, bounded input, NDJSON progress, cancel) alongside unchanged v1; new `impact` op (reverse-dependency closure, content-identity checkpoint with generation CAS, owner lock, reader leases and GC, uncertainty-first plan, native-only `provenUnaffected`); conservative JS twin `index/lib/impact.mjs`; `scripts/native/bench-impact.mjs`; decisions in `docs/design/UVE-KERNEL-DECISIONS.md`; darwin/linux/windows prebuilds rebuilt (non-darwin execution unverified).

## 3.5.21 – 3.5.40

Archived in `docs/archive/CHANGELOG-3.5.21-3.5.40.md` (GitHub repository).

## 3.5.9 – 3.5.20

Archived in `docs/archive/CHANGELOG-3.5.9-3.5.20.md` (GitHub repository).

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

## 2.2.1 - 2026-08-22

UKit gains a fourth runtime and loses one. omp (Oh My Pi) reaches full parity with the Claude Code workspace — same agents, same skills, same hooks, same `/ukit:*` commands — and the Antigravity adapter, unused and unmaintained, is gone. The parity is deliberate rather than incidental: the port reuses the existing `.claude/` assets wherever omp's discovery can already reach them, so there is one source of truth per capability, not two that drift.

### Added

- **omp (Oh My Pi) adapter — `ukit install --tools=omp`** (alias `--tools=oh-my-pi`).
- **All six shared agents ported to omp's task-agent contract**: `bug-debugger`, `code-reviewer`, `feature-implementer`, `handoff-planner`, `ukit-small-task-maintainer`, `ukit-vision-analyst`.
- **UNIC model names survive the port.** `.omp/config.yml` ships `modelRoles` with all four lanes intact:
- **Hook bridge — one source of truth, two runtimes.** `.omp/hooks/pre/ukit-bridge.js` is an omp hook factory (`export default function hook(pi)`) that translates omp's events into the Claude Code hook JSON shape and then executes the **existing** `.claude/hooks/*.sh` scripts. The 20 shell hooks are not duplicated, forked, or rewritten for omp; a fix to one fixes both runtimes.
- **Auto-compact parity.** `compact.agentContext.targets` gains an `omp` entry using `mode:
- **`agent-code-reviewer` manifest item.** `templates/.claude/agents/code-reviewer.md` had shipped as a template with no manifest item since it was introduced, and `autoDiscoverTemplates:

### Changed

- **`/ukit:*` commands are phrased for whichever runtime is reading them.** The command bodies no longer assume Claude Code's spawn mechanics;
- **`ukit status` reports `Oh My Pi (omp)`** and checks `.omp/config.yml`; the Antigravity row is gone.
- **`.omp/` is TCC-protected** (`applyPlan.js`) and **git-ignored** by the managed `.gitignore` block, alongside `.claude/` and `.codex/`.

### Removed

- **The Antigravity adapter.** `templates/.antigravity/`, `templates/adapter-presets/antigravity/`, the five `multi-antigravity-*` manifest items, its entry in `src/cli/adapters.js`, and every user-facing mention — in `README.md`, `QUICK_START.md`, `docs/PROJECT.md`, and in the installed workspace itself: `AGENTS.md`, `.codex/README.md` and the four `/ukit:handoff-*` command files all named Antigravity as a tool you could use. `--tools=antigravity` now fails fast with `Antigravity has been removed as a UKit adapter.` plus the list of adapters that do exist, rather than silently installing nothing.
- **Legacy cleanup is retained, not removed.** `ukit uninstall` still cleans `.antigravity/`, and `.antigravity/` keeps its TCC protection, because a stale pre-2.2.0 install still has the directory.

### Fixed

- **Deselecting omp no longer orphans its agents.** `OPTIONAL_ADAPTERS`' `managedPaths` listed `.omp/agents` as a single entry, copying the shape of Codex's `.codex/agents`.
- **The `--tools=antigravity` regression test was passing vacuously.** It asserted on a directory the install pipeline had never been pointed at, so the "no partial write" half would have held even if the error path did write. It now runs the real `bin/ukit`, and checks the exit code, the stderr text, the absence of a stack frame, and that not even the always-on `.claude/` adapter was written.

**Known gap:** omp was not installed on the machine this release was built on. Every omp assertion in the test suite is against the generated `.omp/` tree and the bridge module's shape — the packed-tarball test confirms `templates/.omp/**` actually publishes, but nothing here observes omp's runtime behaviour. The three open verification items (does omp emit `session_start` on a post-compact continuation; omp's real base-URL key; omp's real auto-compact-window key) are recorded in `docs/AI_HANDOFF/tasks/TASK-008.md`.

Entries for 3.5.41 through 5.0.15 are archived in the repository at `docs/archive/CHANGELOG-3.5.41-5.0.15.md`. Entries for 3.5.1 through 3.5.8 are archived in the repository at `docs/archive/CHANGELOG-3.5.1-3.5.8.md`. Entries for 3.4.76 through 3.4.85 are archived in the repository at `docs/archive/CHANGELOG-3.4.76-3.4.85.md`. Entries for 3.4.0 through 3.4.50 (except 3.4.14 and 3.4.22) are archived in the repository at `docs/archive/CHANGELOG-3.4.0-3.4.50.md`. Entries for 2.7.0 through 2.8.0 are archived in the repository at `docs/archive/CHANGELOG-2.7.0-2.8.0.md`. Entries for 2.5.1 through 2.6.11 are archived in the repository at `docs/archive/CHANGELOG-2.5.1-2.6.11.md`. Entries for 3.0.0 through 3.3.3 are archived in the repository at `docs/archive/CHANGELOG-3.0.0-3.3.3.md`. Entries for 2.1.0 through 2.2.16 (except 2.2.1) are archived in the repository at `docs/archive/CHANGELOG-2.1.0-2.2.16.md`; entries for 1.0.0 through 2.0.7 at `docs/archive/CHANGELOG-1.0.0-2.0.7.md` (neither is shipped in the npm package).
