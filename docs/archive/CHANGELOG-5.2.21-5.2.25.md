# CHANGELOG archive — 5.2.21 to 5.2.25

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
