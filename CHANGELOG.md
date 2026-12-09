# Changelog

All notable changes to UKit are documented here.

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

### Fixes — follow-through and end-to-end delivery (EXEC-05)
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

## 5.0.15 - 2026-12-07

- Ships 5.0.14 as well: 5.0.14 was committed and tagged locally but never pushed or published.
- Instruction audit path: the `skill-evaluation` playbook gains an "Instruction audit" branch (inventory → classify → land the check → pre-register A/B/C → apply the rule), kept under the 2400-char injection cap; details live in `docs/INSTRUCTION_AUDIT.md`.
- Routing: English and Vietnamese requests to audit AGENTS.md/CLAUDE.md/skills/playbooks/agent rules/instruction context select `skill-evaluation`; bug-fix, verification, release, session resume and incidental skill mentions keep their routes (`tests/index/playbookInstructionAuditRouting.test.js`, owner prompt as fixture).
- `yarn audit:instructions inventory|scorecard`: inventory of the agent-facing surface (bytes, labelled token estimate, origin/mirror, owner, delivery) and the registered pruning rule (`src/core/experiments/scorecard.js`: per-task winner, failed probe never compensated by score, inconclusive propagates).
- Checks replacing prose: playbook delivery budget (every built-in playbook body fits the injection cap, so steps and Reply are actually delivered) and playbook reference lint (referenced files/commands exist). `autonomous-run.md` tail that was being truncated and a stale `deliberation.js` reference fixed.
- Audit report `docs/audits/instruction-audit-2026-12-07.md`: 18-run blinded A/B/C evaluation (2 tasks × 3 arms × 3 reps). Registered rule → overall inconclusive (T1 no eligible arm; T2 minimal arm sufficient), so no bundle-level guidance removal.

## 5.0.14 - 2026-12-07

- Bare `/sol-review` now works in Claude Code: install writes `.claude/commands/sol-review.md` (same template as `/ukit:sol-review`); typing `/sol-review` previously gave "Unknown command" (V5-01).
- Playbook selection: tiny-fix lane gets no playbook; a concrete change order nobody claims falls back to the lane's playbook (local-fix → bug-fix, local-build create → small-feature, shared-edit → feature-implementation, map-impact → migration/investigation); wider investigation/forensics triggers; questions and pre-release checks never route to `release`. Owner-reviewed held-out corpus: playbook 46.7% → 83.3%, lane 91.7% unchanged (V5-03/V5-14). Caveat: the 46.7% → 83.3% figure was measured after tuning against that set, so it is not an untouched estimate; a fresh held-out set is needed. After the review fixes (local-fix fallback now requires a defect signal) the same set scores 80.0%.
- Held-out route labels reviewed by the owner (49 confirmed, 11 corrected) (V5-03/V5-14).
- omp: background bash jobs end from the observed `async-result` completion notice (`message_end`, `details.jobs[]`) (V5-08).
- Decision registry: every advisory-only key carries an `advisoryReason`; the registry validator rejects one without it (V5-03).
- Native prebuilds rebuilt for all 8 targets from current source with a local Rust toolchain (fmt/clippy clean, `cargo test` 18/18; macOS + Linux binaries handshake-verified; Windows built, not executed) (V5-16).
- Test hardening: router latency retry is counted and bounded.

## 5.0.13 - 2026-12-07

- `/ukit:sol-review`: a bare `@word` (scoped package, decorator, handle) that is not a project file stays goal text; only an explicit `--master` path blocks when unreadable. Bash commit-credit scope uses the payload `cwd` binding too (omp); in-root `..name` files are no longer refused (V5-01, V5-15).
- Requirement source spans can cover 2–3 adjacent master sentences when a rewording spans them (V5-01).
- Worktree binding follows the hook payload `cwd` (Claude Code, omp bridge) before `process.cwd()`; fixes omp where hooks run from the project root (V5-15).
- Memory bench gold set gains 8 stale cases (supersede, forget, re-learn, edit): superseded/forgotten/edited entries never resurface; persisted index equals full rebuild (V5-17).
- Sol `runReview` calls are traced as `sol:plan|final|review` spans; background dispatch end span is locked by tests (V5-19).
- End-to-end test: owner STOP survives bare acknowledgements through the real router + gate; explicit resume lifts it (V5-09).
- Sol advise and review paths report a distinct `unavailable` status with `unavailableReason` (timeout / quota / auth / no-cli / error) instead of `failed`; exit code 3 and "NOT approval" unchanged (V5-07).
- Mission evidence without file hashes now goes stale when the candidate changes, but stays fresh when the verified diff is committed unchanged (content compare against the recorded HEAD); closure reports `candidate-changed` (V5-08).
- omp `bash` with `async: true` attaches as a mission job even when only the text ack (`Backgrounded as job bg_N`) is returned (V5-08).
- `/ukit:sol-review` accepts a master file (`--master <path>` / `@path`, confined to the project root) and journals the full text through the mission capture path; reworded requirements get an approximate source span (`kind:'approx'`, token overlap ≥ 0.6) (V5-01).
- Mid-sentence advisory clauses are attached to their requirement as suggestions instead of becoming binding (V5-01 / V5-06).
- Dispatch start writes goal activation + dispatch (+ end) as one batch: one fsync and one meta write (V5-12).
- `scripts/audit/dead-modules.mjs`: import graph from shipped entries; 0 unreachable modules (V5-13).
- Native: `cargo fmt` clean, clippy zero warnings, `cargo test` 18/18 on a real toolchain; source-index schema 12 → 13 so old Rust caches rebuild with const/macro rows (V5-16).
- Telemetry: agent dispatches and Sol advise calls are recorded as `work` spans on the session+goal trace (kept out of hook p50/p95); running dispatches are listed as pending (V5-19).
- A session running inside a linked git worktree with no handoff allocation binds writes to its own worktree (sibling writes refused, sibling commits not credited); main-checkout sessions unchanged (V5-15).
- Test hardening: Windows abnormal-termination (0x80000004) spawn retry in the sensitive-data guard test.

## 5.0.12 - 2026-12-07

- Faster subagent dispatch: the Agent PreToolUse lane lookup now asks the router for the execution mode only (`routeTask({modeOnly:true})`), skipping the code-index freshness check and the pasted-image probe it never used; dispatch stage p50 ~480 → ~135 ms on the bench (V5-12).
- omp background Bash jobs now attach to the active mission (start and end by host job id), and mission capture accepts omp payload shapes and `PostToolUseFailure` (V5-08).
- Sol candidate revision is content-based (untracked files hashed, not mtime); findings without a bound revision are re-checked instead of silently trusted (V5-07).
- Ad-hoc worktrees bind to the active mission when ownership is provable; otherwise they stay unbound with an explicit reason (V5-15).
- Direct (non-chain) hooks join the session + goal telemetry trace (V5-19).
- `yarn dead-code` (repo-only import-graph scan); removed the test-only `agentRuntime/completionGate.js` (V5-13).
- Same-turn accept: an explicit gateway abstain is cached so the detached pass does not ask twice; the detached refresh reuses the shared batch builder (V5-03 / V5-14).
- `scripts/native/build-all-local.mjs`: build all 8 native targets on one macOS dev machine (zigbuild for Linux, cargo-xwin for Windows) and stage them for `collect-prebuilds.mjs` (V5-16).

## 5.0.11 - 2026-12-07

- The Claude Code / omp hook path (`skill-router.sh`) now applies the accepted `route.intent-kind.v1` decision in the same turn. On a cache miss it asks the gateway inline through an async child, bounded by what is left of the hook deadline (minus a publish reserve) and by `decisionPlane.accept.hookInlineMs` (default 1500 ms); the child is killed at the deadline. A timely answer changes this route and is cached; a slow or failed one keeps the deterministic value, and the detached `--decision-shadow` pass fills the cache as before (it no longer asks a second time when the hook already cached an answer). `decisionPlane.accept.inline: false` restores cache-only. Default config (accept off) is unchanged (V5-03 / V5-14).

## 5.0.10 - 2026-12-07

- The last reply of a session is now checked against the active playbook's Reply contract: `mission-capture.mjs` runs on Claude Code `SessionEnd` and omp `session_stop`, records the same advisory `playbook-reply` evidence the next-prompt check records, emits nothing and never blocks; the check still runs once per reply, and a subagent's stop (omp) does not consume the parent's check. Codex has no hooks, so `ukit mission reply-check [--playbook <id>] --file <reply.md> | "<text>"` does the same check from the CLI (exit 1 when items are missing). The transcript reader now also understands omp session files and Codex rollout files (V5-06).

## 5.0.9 - 2026-12-07

- `ukit mission normalize` now fills `mapping[]` without an LLM call: the source master and its English representation are split into blocks (blank lines, headings, numbered items, fenced code kept whole), sections aligned by heading sequence (an added or dropped English heading does not shift later sections), blocks paired by label within their aligned section (lists restarting `1. 2. 3.` under each heading stay in place), then by labels unique in both texts, then by order, with exact line ranges. Each source block lists the literals (backticked code, paths, versions, ids, flags) missing from its paired English block (token-boundary match; bounded regex, ~50 ms on a 200 KB token), and the CLI reports coverage plus the first gaps. An explicit mapping still wins; the budget stays 1 normalization per source (V5-20).

## 5.0.8 - 2026-12-07

- Mission graph writes are now optimistic: `mutateGraph` loads, applies, and persists only if no other graph event landed since the load (checked under the mission lock, tail-only read), otherwise reloads and redoes the change (3 attempts, then the old unconditional write). Two prompts captured at the same moment no longer mint the same R-/T-/AC- ids and silently drop one requirement. Used by prompt capture, the todo/task mirror and `ukit mission verify`; captureStep p50 unchanged within noise (~45 ms on a small mission).
- Graph event dedupe keys now carry a per-writer nonce. Before, a writer that loaded between another writer's event append and its `graph.json` write reused the same keys, the store dropped its events as duplicates, and its requirement was silently lost (reported `ok`). The final unconditional attempt after repeated conflicts now reports `persisted.forced`.

## 5.0.7 - 2026-12-07

- New `ukit mission verify <AC-n|T-n|all> <receipt|test|commit|review> <ref> [--files a,b]` records evidence that verifies acceptance criteria from the CLI. Codex has no hooks, so this is its route to a closable mission; it uses the same graph rules as the hooks (foreign-mission evidence refused, replay credited once, unknown kinds refused) (V5-02 / V5-10).
- The plan fold cache never trusts a tail with a seq gap and never persists a fold read across a segment rotation (5.0.6 review follow-up).

## 5.0.6 - 2026-12-07

- `readPlan` keeps an incremental cached fold (`plan-fold.json`, validated against the event it was built from; any doubt rebuilds from the log). On a mission with ~8.2M events it drops from ~5.6 s to ~17 ms warm; the first read after an invalid cache still folds the whole log.
- Playbooks architecture-decision, feature-implementation and prototype now have steps that produce every item their Reply asks for; the catalog audit test requires zero issues (V5-06).

## 5.0.5 - 2026-12-07

- Mission closure now refuses to close a goal that is still stopped even when no owner STOP prompt is standing (V5-10).
- A subagent brief written in Vietnamese gets an advisory pointing at the cached English representation of the owner's prompt, or asking for the single normalization first (V5-20).

## 5.0.4 - 2026-12-07

- **A STOP sent during a dispatch now applies to that dispatch.** `dispatchStart` reads the standing owner STOP after it takes the mission lock (it was read before). A STOP that lands while the dispatch waits for the lock now refuses that start.
- **Installed projects classify verification risk more strictly (5.0.3 follow-up).** Since 5.0.3 one `verification-plan.mjs` serves both `verify-context` and `route-task`. In installed projects, shared-simple edits and edits with known impact now count as risky. Their verification falls back to the full test command with `confirm-then-broad`. Plans also carry `verdictKind` and `context`. In the repo CLI, `ukit index verify` now resolves context through the template `index-core` resolver.
- **Skill-router route-corpus test no longer flakes under load.** Both arms get the same 20 s hook deadline. Under suite load, the default 3 s deadline sometimes exited without printing a `Route:` line.
- Comment fixes: `readKeyedEvents` states when older segments are read; the `resolveEditTarget` JSDoc sits above its function again.

## 5.0.3 - 2026-12-06

- **The subagent cap no longer leaks slots on a large journal.** Ending a dispatch or a job used to parse the whole mission journal. On a 2.1 GB journal that ran out of heap, so `dispatch.end` was never written, and eight finished agents kept their slots: every new agent was then denied ("8 already running"). Ends now use a bounded keyed lookup that reads newest-first and stops at the segment with the opening event. Goal, plan and working-memory folds read only the event kinds they use. On the real 2.1 GB journal, `readPlan` went from out of heap (4 GB) to 5.9 s and 0.99 GB RSS.
- **Journal segments respect the 4 MiB cap during batch writes.** A requirement fan-out batch once wrote segments of up to 426 MB. Batches now rotate as each segment fills.
- **A task bound to a worktree stays in that worktree (V5-15).** While a handoff run is live and exactly one worktree is allocated for its cycle, edits to a sibling worktree of the same repo are refused, and a commit made in a sibling no longer counts as write evidence. A finished run, or an allocation left from an older cycle, no longer binds anything.
- **Owner STOP also denies new subagents at dispatch (V5-09).** The `vibecode` autonomy level skips the routine broad-verify question, as `free-run` does (V5-14).
- **Rust (V5-16):** nested crates get `cargo test --manifest-path <crate>/Cargo.toml`. The Cargo parser accepts single quotes, spacing and CRLF. Rust char literals, raw strings and lifetimes no longer shift brace depth in symbol extraction.
- **5.0.2 review follow-ups:**
  - `memory forget` with a legacy spelling (`project:<id>`, `session:<id>`, `user`) now scrubs the topic notes of every archived record.
  - A scrub that cannot rewrite a page now prints a warning instead of failing silently.
  - The topic Evidence `notes:` line keeps whole refs only.

## 5.0.2 - 2026-12-06

- **Forget reaches derived memory pages.** `ukit memory forget` / purge now removes the note from `docs/memory/topics/*` ("Notes naming this module" bullets and Evidence refs), so a forgotten note no longer survives in a generated page (V5-17).
- **Safe Patch refuses a race.** The file is read once, every check runs on that buffer, and the file is re-hashed just before writing; an edit made in between is refused with "Stale snapshot" and preserved. Results carry `sha256.before/after` for the next `expectSha` (V5-18).
- **Stalled-task diagnosis.** The support timeline lists running jobs past the stale threshold separately, with their age and a "check the host task before any retry" hint (V5-19).
- Async-launch detection only matches the start of the result text, so a foreground agent whose output quotes "Async agent launched" no longer holds its slot until the stale timeout.
- `dispatchAsync` reports `jobReason` (e.g. `owner-stop`) when the background job is refused.
- 5.0.1 note: when more than 5 requirements tie under a supersede cue, only the first 5 are marked conflict/linked; the rest stay live (bounded fan-out by design).

## 5.0.1 - 2026-12-06

- **Subagent cap holds on live Claude Code.** Claude Code launches agents asynchronously even without `run_in_background` and acks the launch with `{isAsync:true,status:'async_launched'}` ("Async agent launched"). That ack used to end the dispatch, so slots were freed seconds after launch and a 9th agent was never denied. The ack now marks the dispatch as background (`dispatch.async` event, plan job started), and only its `<task-notification>` frees the slot. Live check in this repo: 8 overlapping agents running, 9th denied ("8 subagents already running for this task"), all 8 slots freed by their notifications. omp and Codex paths are unchanged.
- **Mission journal no longer fans out on long prompts.** A long master that tied with many live requirements under a supersede cue produced one ambiguous target per tied requirement, and every new requirement re-marked every target as `conflict` (2 events per candidate × target, even when already in conflict). One live store reached ~8.1M events / 2.4 GB and `ukit mission plan` ran out of heap. Tie targets are now capped at 5 and conflict marks are idempotent (regression test: 300 marks before → ≤35 after).
- `ukit mission --session <key> <command>` now works with `--session` as the first argument.
- `scripts/release/migration-check.mjs` removes its temp directory when it finishes (`UKIT_MIGRATION_KEEP_TMP=1` keeps it).

## 5.0.0 - 2026-12-06

UKit v5: hand over one master prompt and UKit runs it as one main task, from intake to a verified result. Requirement status is in docs/release/v5-acceptance-matrix.md and measurements are in docs/release/v5-speed.md.

- **Long master intake.** The full redacted master is kept beside the mission journal, with its sha256 checked. Requirement extraction, recall and Sol read the whole text, so requirements near the end of a long prompt are no longer lost.
- **One Goal per main task.** On Claude Code and omp the Goal starts automatically at the first agent dispatch (tool hooks). Codex has no tool hooks: it uses `ukit mission capture` / `restore` / `close-check`, and the Goal is not activated automatically there. Background agents, background shell commands and Sol calls attach to it. Goal state is cached, so reading it takes 4–5 ms (was 79 ms).
- **Up to 8 subagents.** `orchestration.maxConcurrentSubagents` (default 8) caps concurrent subagents. A 9th dispatch is denied with a reason on Claude Code and omp; an omp `task` batch counts each `tasks[]` assignment. Codex has no hook, so the cap is guidance there. Each dispatch records the tier, effort and reason chosen for its assignment: read-only work → lite, implementation and tests → code, text-borne high risk (security, schema, destructive) → smart with High effort. This is advisory; the host still picks the model.
- **Auto Decision.** An eligible `unic-decision` recommendation is applied in the same turn. Keys that touch publish, auth, data loss or destructive actions stay advisory. Near-equal options produce a simple choice list. Every apply or choice is written to `decisions.tsv` with its reason.
- **STOP covers the whole task.** On Claude Code and omp an owner STOP records a checkpoint, marks the Goal stopped, denies further writes and lists the running subagents for the agent to stop (UKit cannot kill host-owned subagents itself). Only an explicit resume order lifts it; a question, a prohibition or a bare "ok" keeps it. On Codex the STOP is recorded through `ukit mission capture` and shown by `restore`, but no hook enforces it.
- **Language.** UKit works in English. A Vietnamese master is normalized to English once and the result is cached (`ukit mission normalize`). The final report is always in Vietnamese.
- **Playbooks as evidence.** The active playbook is recorded. The next reply is checked against its Reply contract, as advisory evidence that never blocks. The Reply section is now always included in the injected playbook text, even past the length cut.
- **Master from a file.** `ukit mission capture --master <file>` stores a file master exactly like a pasted one; requirements record their source span when the sentence is verbatim.
- **Closure check.** `ukit mission close-check [--json] [--close] [--session <key>]` checks every requirement of the master against verified ACs. It refuses requirements whose source text is incomplete or redacted, and reports running jobs, STOP and blockers. The Goal closes only when everything is closable.
- **Sol sees revisions.** Later prompts are labelled as steering. Each review bundle carries the candidate revision, and findings from an older revision are shown for re-check.
- **Memory index.** A persisted incremental BM25 index gives the same ranking as before. The ranking step is 7–9× faster. Set `UKIT_MEMORY_BM25_CACHE=0` to disable it.
- **Source index.** File discovery uses a single git spawn. A new basename-coverage signal ranks a file higher when the query contains every word of its name. Gold queries: top1 89.5%, p95 67.7 ms → 40 ms.
- **Rust.** Rust projects are verified with `cargo test -p <crate>` (a cargo adapter in test-batches). The Rust extractor also indexes `const`, `static` and `macro_rules!`. There is a manual cargo CI workflow, and native install reports a specific reason when it is skipped.
- **Telemetry.** Each hook-chain run is one trace with a span per hook, keyed by session and Goal. `ukit telemetry timeline` shows one task's hooks, latency and failures. The added cost is about 0.008 ms per hook.
- **Lean code.** Eight modules with no production caller were deleted (about 1,360 lines). Where a `src/` copy duplicated a shipped `.mjs` script, the shipped script is now the only copy.
- **Director binding.** `orchestration.director` defaults to `{engine: "claude-code", model: null}` (null = the host's default model). `ukit status` shows it. Config validation rejects an unknown engine, a non-string model, a `maxConcurrentSubagents` outside 1–8 and an unknown tier in `modelRoles`; the runtime then falls back to defaults. `ukit update` keeps saved values.
- **Suggestions stay suggestions.** Advisory wording ("Consider…", "You could optionally…", "Có thể cân nhắc…") is classified as a suggestion and kept as context without a task, unless it also says must/required. A later prompt that adopts it creates the requirement.
- **Evidence is bound.** Recorded evidence carries its mission, candidate revision and the hashes of the files it covers. Evidence from another mission is rejected, a replay credits once, and changing a covered file makes only that criterion stale.
- **Safe patch.** `safe-patch.mjs` accepts `--expect-sha` and refuses a patch when the file changed after it was read.
- **Memory.** A moved project keeps its memory (only when the old path no longer exists; a same-name copy stays separate). `ukit memory forget <id>` accepts the `mem_…` ids that `list` and `recall` print.
- **Telemetry timeline.** Shows `no_data` instead of 0 when nothing was measured, deduplicates replayed hook rows, and lists a Goal's running jobs as pending.
- **Update check.** `scripts/release/migration-check.mjs` installs the real predecessor from npm, updates it to the candidate, then rolls back. It checks that owner files, a custom skill and playbook, config edits, memory, an active mission and its STOP are preserved, that a second update changes nothing, and that an update interrupted mid-apply recovers on rerun with a single runtime.
- **Prompt context merges.** In the hook chain, a context-only `UserPromptSubmit` output (for example mission capture's per-prompt line) now merges with the skill router's route lines instead of replacing them.

## 4.0.1 - 2026-12-06

Patch release closing engineering gaps left open in the 4.0.0 acceptance matrix.

- **ExecutionPlan v2.** The plan now carries `goal` (the task classification), `routing` (skills, lane, playbook) and `decision` (the UNIC accept result, null when the plane is off). Readers accept plan versions 1 and 2. The task classifier has a single implementation (`publication-intent.mjs`); the router hook imports it instead of embedding a generated copy.
- **Per-worker observed model.** When a subagent returns, its own model is read from its transcript and written to the dispatch record. When it cannot be observed, the record says `UNKNOWN`; the main session's model is never copied in.
- **Safer `ukit update`.** After installing the new global package, update checks its name, version and (where npm records it) tarball integrity against the registry before running any new code. If the project refresh fails, the global CLI is rolled back to the previous published version as well as the project files (skipped for linked/dev installs).
- **Install fix.** The skill-tombstone router modules are now listed in the install manifest. Without this, a fresh install from the post-4.0.0 branch failed; 4.0.0 itself was not affected.
- **Journeys.** New end-to-end journeys run each native op (discover, hash, grep, strip) through the installed runtime, and drive Project Intelligence snapshot → change → compare through the installed helper.

## 4.0.0 - 2026-12-06

UKit v4 stable. Published on `latest`, so `ukit update` from v3 or a 4.0.0 RC moves here. Open items are listed in docs/release/v4-acceptance-matrix.md.

- **Windows migration verified.** On `windows-latest` and `windows-11-arm`, CI installs the real published v3, then the old v3 `ukit update` moves to the candidate. `ukit doctor` is clean after the update, and a second update is a no-op (cross-platform-ci run 47624021432, 5/5 runners). Doctor no longer reports the PROJECT_IMPORTANT hook as non-executable on Windows, which has no POSIX exec bit.
- **win32-arm64 prebuild executed.** The shipped binary passes the native hash/grep/strip parity suites on a real arm64 Windows runner. All 8 targets have now run.
- **Retired skills are tombstoned.** `pdf-processing`, `root-cause-tracing`, `testing-anti-patterns` and `frontend-design` are listed with their replacements. On update, an unedited copy is pruned. An edited copy is kept and reported with its replacement.
- **Superseded `.sh` hooks retired.** Seven hook scripts that have `.mjs` steps are no longer shipped. The omp bridge runs the `.mjs` steps, and update prunes the old scripts when their content hash is known (installs from 4.0.0-rc.3 on). Copies from a v3 install have no recorded hash, so they are kept with a "kept obsolete path" note. Nothing calls them any more.
- **Fewer duplicate implementations.** `routeResolver`, the decision protocol/checkpoint and 43 task-routing functions now re-export the shipped `.mjs` modules (−1.4k lines).
- **Decision probabilities validated.** `normalizeProbabilities` rejects values outside [0, 1] again.
- **Root CLAUDE.md/AGENTS.md keep owner sections.** Owner-added sections survive install/update in place, and the replaced file is also backed up.

## 4.0.0-rc.3 - 2026-12-06

v4 rollout prerelease (not stable v4). Native prebuilds now ship for all 8 targets, and this release closes the audited v4 gaps listed below. Remaining open v4 work is listed in docs/STATUS.md.

Published on the `next` dist-tag. `latest` stays on 4.0.0-rc.2, because `ukit update` follows `latest` and must not jump between prereleases. It moves only when 4.0.0 stable ships. Install with `npm i -g @ngockhoale/ukit@next`.

- **All 8 native prebuilds ship.** The 4 linux binaries (gnu, with symbols up to GLIBC_2.30, and musl) passed native parity tests in containers. darwin-x64 passed under Rosetta 2, and win32-x64 passed the hash, grep and strip parity suites on a real Windows CI runner. win32-arm64 is cross-compiled and checksum-verified, but has never been executed. A host whose binary fails the handshake uses the JavaScript backend. Native parity tests now run against the host's shipped prebuild, and the manual cross-platform CI requires them to pass on every runner OS.
- **One execution plan.** The router, resolver, ledger and reinject consumers all use `buildExecutionPlan`. The skill-router hook's contract table, mode order and risk profiles are a generated copy of `execution-contracts.mjs`, and a drift check enforces it. As a result, the hook's `local-build` contract now matches the CLI and asks for verification evidence as well as a write.
- **Observed model in the route audit.** `orchestration.effectiveModel` is the model the host transcript reports it served (the last non-synthetic assistant record). If the transcript reports none, it is `UNKNOWN`. It is never inferred from the requested tier.
- **Decision telemetry.** Decision results and eval receipts carry `contractVersion` and the model id the gateway reports, or `UNKNOWN`.
- **Seeded playbooks refresh.** On update, a `~/.ukit/playbooks` file you never edited is refreshed to the current template. An edited file is kept and reported. `~/.ukit/install.json` records a sha256 for each seeded file.
- **Safer managed prune.** `install.json` records a sha256 for each overwrite-managed file. An obsolete managed file is deleted only while it still matches that hash. An edited file is kept and reported in `prune.keptModified`. Files recorded by an older install have no hash, so the first update keeps any obsolete ones and prints a warning instead of deleting them. Remove them yourself if you no longer want them.
- **Release test-design audit.** `release:verify` runs `test-batches audit --changed --since last-tag` (`yarn test:audit-cycle`), so the cycle's new test files are checked even on a clean tree. It must run before the release is tagged.
- **Fewer hand-kept twins.** `src/index/{tierSelection,crossCheckMatrix,reviewPolicy,fixLoopEscalation}.js` re-export the shipped modules.

## 4.0.0-rc.2 - 2026-12-06

v4 rollout prerelease (not stable v4): native Rust batch capabilities (`discover`, `hash`, `grep`) ship as a darwin-arm64 prebuilt; every other platform keeps the JavaScript path until the manual `native-prebuilds` workflow builds them.

- **Native `grep` capability (protocol v1 unchanged).** `ukit-native` can probe an explicit file list for lower-cased literal needles in one request (per file `size`, matching `lines` capped by `maxMatchesPerFile`, per-file `reason`; same containment rules as `hash`). The `queryCodeIndex` content lane (`scanContentLane`, identical in `index-core.mjs` and `src/index/queryIndex.js`) fetches probes 240 files at a time when the binary reports `grep`; the JS read/lower-case/line scan stays the reference for every file native does not answer authoritatively and for any failure, so ranking, caps and `contentLaneTruncated` are unchanged. New `scripts/native/bench-grep.mjs`, darwin-arm64 prebuild rebuilt.
- **Native `hash` capability (protocol v1 unchanged).** `ukit-native` can content-hash an explicit file list under a root in one request (`size`, `mtimeMs`, `sha256|null`, per-file `reason`; traversal and root-escaping symlinks refused). Index builds use one batch in full discovery, incremental updates and style files when the binary reports `hash`; any failure or older binary falls back to the streamed JS `hashFileContent`, which remains the reference. New `scripts/native/bench-hash.mjs`, darwin-arm64 prebuild rebuilt.
- **Native prebuilds (not stable v4).** `prebuilds/<key>/ukit-native[.exe]` + `manifest.json` + `SHA256SUMS` ship in the npm package for 8 targets (darwin arm64/x64, linux x64/arm64 gnu and musl, win32 x64/arm64); `ukit install`/`update` copy only the host binary and a generated manifest into `.claude/ukit/native/`, skipping with a diagnostic (JS fallback) when absent or failing its checksum. Manual-only `native-prebuilds` workflow, `scripts/native/collect-prebuilds.mjs`, `scripts/native/bench-discover.mjs`. Only darwin-arm64 is built so far; see `docs/release/v4-native-prebuilds.md`.

## 4.0.0-rc.1 - 2026-12-06

UKit v4 rollout prerelease: the Stop subsystem is replaced. Ending a turn never blocks and never requests another model turn. This is a prerelease, not stable v4: the native backend still falls back to JavaScript because the prebuilt binaries are not shipped yet.

- **Stop never blocks.** UKit registers no hook on `Stop`, `SubagentStop`, `TaskCompleted` or `TeammateIdle`. Legacy entry points (`completion-gate.sh`, the `task-watchdog.sh` Stop branch, OMP `session_stop`) exit 0 with empty output. Ending a turn does not mark a task complete, failed or suspended.
- **Owner STOP is enforced where work starts.** The `owner-stop-gate` PreToolUse step refuses new tools for a stopped session, and the mission plan returns `stopped` for the next step and for publication. A status question does not lift a STOP; a new work order does.
- **Automatic progress runs through the executor.** When milestone A is done, the plan names milestone B. An intermediate release does not complete the parent goal.
- **File guard for concrete dangerous operations only.** `protect-files` refuses writes, moves and deletes of credentials, private keys, credential stores, `.git` internals, system paths and owner-protected assets. The refusal names the action, the category and the rule ID (`FG-*`) and blocks only that one operation. Config, lockfiles, CI files, migrations, fixtures and `.env.example` are no longer protected by name.
- **Retired vetoes.** Model-tier mismatches in `handoff-model-guard` are advisory; dispatch, claim and ownership violations still block. Completion-derived vetoes (playbook, receipt, reviewer, delegation) and the Stop counters are gone. Release checks run only in an explicit release (`yarn release:verify`, publish guard).
- **D1–D4.** The runner exit status is preserved with `pipefail`. Stop makes no publication demands. The counters are retired. A receipt for an unknown mutation fails with exit 1.
- **Migration.** `ukit update` replaces UKit-managed hook entries with the current template and keeps user and third-party hooks. It removes retired UKit Stop entries from `.claude/settings.local.json` and `~/.claude/settings.json`, with a `.ukit-v4-backup` copy, and prunes the retired runtime files. Tested on a fresh install, on v3.0.12, v3.5.3 and v3.10.4 layouts (one customized), and on a real npm 3.10.4 install upgraded in place. Projects that never run `ukit update` keep their old copies.
- **Deleted:** `stop-coordinator.mjs`, `loop-state.mjs`, `usage-capture.mjs`, `uiux/stop-reminder.mjs`, the Stop-release readers in `block-breaker.mjs`, and about 45 test files that only asserted the retired blocking behaviour. New contract tests: `tests/contract/v4StopReplacement.test.js`, `tests/core/stopRetirementMigration.test.js`.
- Details, coverage limits and host results: `docs/release/v4-stop-replacement.md`.

## 3.10.4 - 2026-12-05

Faster Edit/Write hooks, with unchanged behaviour.

- **Three more PreToolUse Edit|Write steps run in-process** in the hook-chain runner. Each gives the same verdict as its `.sh` (parity tests); the `.sh` files remain for hosts that spawn hooks directly. Median per-call time on macOS arm64:
  - `stale-spec-guard` (fail-closed): 68 → 29 ms;
  - `pre-edit-backup` (advisory): 66 → 28 ms; same backup files and manifest rows;
  - `protect-files` (fail-closed): 51 → 26 ms; the same protected paths; a truncated payload is judged only when the file path is provably complete, otherwise denied.
- The Edit|Write chain now has one remaining bash step (`skill-router`). A native (Rust) path is not justified for these steps: each costs 2–5 ms above the runner's fixed cost.

## 3.10.3 - 2026-12-05

Faster PreToolUse hooks, with unchanged behaviour.

- **Four PreToolUse steps run in-process** in the hook-chain runner instead of a bash wrapper plus a second node process. Each step produces the same verdict as its `.sh` (parity tests). The `.sh` files remain for hosts that spawn hooks directly. Median per-call time, measured on macOS arm64 over 30 runner runs:
  - `verification-guard`: 63 → 27 ms;
  - `context-hardcap-gate`: 69 → 32 ms; still fail-closed at the hard cap;
  - `auto-allow-bash`: 62 → 26 ms; uses the same settings lock, and a timeout abandons the step only before its write starts;
  - `handoff-model-guard`: 57 → 27 ms on ordinary calls. The full check still runs in the unchanged `.sh` whenever the fast-path markers match. If that script cannot be run, the call is blocked.
- **Project Intelligence.** `snapshot --out-dir` must resolve inside the project root. Relative escapes and symlinks that point outside (including dangling ones) are refused.
- **Benchmarks.** The routing benchmarks detect direct execution portably, so they also run on Windows.
- **Tests.** New regression test: upgrading a project that has the TDD skill enabled keeps owner-added files in the skill folder and prunes nothing.

## 3.10.2 - 2026-12-05

Faster PostToolUse hooks, and a mission-plan fix.

- **Bash output compression runs in-process.** The PostToolUse Bash chain now runs `hooks/compress-output.mjs` as an in-proc step of the hook-chain runner. It replaces the bash wrapper and its second node process. It produces the same output as `compress-output.sh` (parity tests), always exits 0 (advisory), honours the chain deadline, and announces a failed or late runtime instead of passing silently. Measured on darwin-arm64: one small call drops from 69 to 29 ms p50; the full PostToolUse Bash chain drops from 124 to 77 ms. A native implementation was evaluated for this path and not justified (the runner floor is ~26 ms). omp bridge mapping updated; `compress-output.sh` stays for hosts that spawn hooks directly.
- **Mission plan.** A failed or timed-out job that ended before a later post-publish-verified release no longer drives recovery as the next step.

## 3.10.1 - 2026-12-05

Durable plans for long, multi-step work, so it can resume and keep going without the owner watching.

- **Mission plan (`ukit mission plan`).** Substantial goals with milestones, background jobs or releases keep one canonical plan, stored as typed events in the existing mission store (`.ukit/storage/mission/<id>/events.jsonl`). It sits outside release-candidate inputs, so writing it never changes a frozen candidate fingerprint. Small and read-only tasks never create a plan. It records:
  - objective, scope, revision, and milestones with acceptance and status;
  - the current candidate and the evidence bound to it (a candidate change marks that evidence stale);
  - jobs with their host task id, an independence key and the next action they block;
  - side-effect intent and receipt for commit, tag and publish;
  - releases with their post-publish verification reference;
  - scoped decisions, including rejected experiments;
  - blockers with their cause, the exact prerequisite and an optional milestone scope;
  - the last verified action and the next eligible action.
- **Resume safety.** `plan reconcile` compares the stored plan with the real candidate, registry and live host jobs before any side effect.
  - A side effect with an intent but no receipt is UNKNOWN, so it is reconciled, never replayed. The intent records git HEAD, and reconcile flags a HEAD that moved since the intent (the mutation probably happened).
  - A job past its deadline is reconciled by host id before any retry, and a late result is applied once.
  - A version the registry already serves is never republished. It counts as delivered only once post-publish verification is recorded.
  - Owner STOP survives resume.
- **Automatic continuation.** On Claude Code, the Stop gate turns the plan's next step into a bounded continuation. It releases while a recorded job is still running, and releases with an advisory on a global blocker. When there is no progress, it records an honest SUSPENDED state instead of claiming that work is running. It says whether the suspend was actually persisted, and a worker past its deadline is reported as UNKNOWN, never as stopped. SessionStart/compact restore and the Codex `ukit mission restore` path show the plan. An intermediate release never completes the parent goal.
- Instructions (`CLAUDE.md`, `AGENTS.md`) gain the durable-plan rule in Long-Run Continuity. The omp `RULES.md` overlay has no Long-Run Continuity section and is unchanged.

## 3.10.0 - 2026-12-05

New Project Intelligence capability, plus cost-aware model orchestration and a leaner set of skills and playbooks.

- **Project Intelligence (new `project-intelligence` skill).** Ask in plain language, in English or Vietnamese, for full technical documentation of a project, a portable export for another AI, an update, a saved version, a comparison across versions, or an accuracy check. One skill composes the operations; no command or mode needs to be picked.
  - The deterministic helper `.claude/ukit/index/project-intel.mjs` (zero-dep, Node and git) provides `collect`, `snapshot`, `validate`, `compare` and `plan-update`.
  - **collect:** file inventory, languages, manifests and dependencies (npm, cargo, pypi, go), entry points, components (workspaces, `src` groups), tests, CI, VCS state and a source fingerprint. Credential files are never read, symlinks are never followed, and package scripts are recorded by name only.
  - **snapshot:** immutable files created with exclusive create. Each snapshot gets its own id, separate from the `content_sha256` checksum. Provenance covers commit, branch, dirty counts, scope, generator, methodology, evidence time and previous snapshot. A source change since collect marks the snapshot `inconsistent`. Secrets fail closed unless `--redact` is passed, and redaction leaves labels only.
  - **validate (read-only):** cited `path:line — symbol` references must exist, be in range and contain the named symbol. Bare basenames are resolved or flagged as ambiguous. It also reports uncovered components, cited files changed since the snapshot commit, integrity, the evidence-status vocabulary, secrets and absolute home paths.
  - **compare (documents only, no repo needed):** N snapshots, section hashes, a component identity chain (id, then declared rename, then path, then similarity, with an explicit uncertain list), dependency and metric diffs with incomparable values labelled, plus schema, scope and methodology caveats.
  - **plan-update:** maps changed files to affected sections and components through the index reverse-import closure. Manifest, lockfile, CI and config changes count as global triggers. A full analysis is required whenever the baseline cannot be trusted.
  - Snapshots go to `docs/project-intelligence/` by default. They are never committed, pushed, published or deleted by tooling.
- **Model orchestration.** The default main session is Tier 2 (Sonnet). On a non-smart main:
  - `tiny-fix` stays inline.
  - Smart lanes ask the new read-only `ukit-deep-reasoner` agent (or `code-reviewer` for review) for the verdict, and the main session implements it.
  - A provenance-guarded settings migration (`orchestrator-sonnet-v2`) moves only UKit-written Opus defaults. Owners pin Opus in `settings.local.json`.
  - Deterministic routing simulation (`scripts/bench/tier-routing-eval.mjs`, no LLM calls) on the 28-case route corpus: routine cases routed to Opus fell from 11/25 to 0/25, and all 3 review cases still get Tier 3 judgment. This checks the routing rules, not observed model behaviour.
- **Leaner skills and playbooks.**
  - `pdf-processing` was merged into `pdf-processing-pro`.
  - `root-cause-tracing` was merged into `systematic-debugging/references/`.
  - `testing-anti-patterns` was merged into `test-driven-development/references/`.
  - Playbooks `autopilot-stack`, `orchestrate`, `open-pr` and `babysit` were merged into `autopilot-full`, `autonomous-run` and `shipping`. `shipping` now stops at the phase the request names.
  - Existing user copies of retired playbooks are left untouched.
- **Decision-service docs.** `unic-decision` is documented as an LLM-based decision service (Luna through the UNIC gateway; a gateway probe showed model `gpt-6-luna`). The older local Lava/JEV wording is kept only as history. The code, contract and fallbacks are unchanged.

## 3.9.2 - 2026-12-05

Closes the two uiux gaps found in real `claude -p` runs on 3.9.1.

- **Verify reminder on Stop.** An agent that edited UI files and then stopped without running `uiux.mjs verify` gets one continuation, once per task: run verify against the running page, or name the concrete reason it cannot run.
  - Fires only when the uiux skill is installed, git shows UI files (route-catalog uiux file regex) changed since the task started, and no newer `.ukit/storage/uiux/evidence/*/evidence.json` exists.
  - Never overrides another block, a re-entrant stop, a loop-break, a quota pause or a handoff wait. Fail-open; `UKIT_UIUX_STOP_REMINDER=0` turns it off.
  - Claude Code (stop-coordinator) and omp (bridge Stop path) behave the same. Plain `.js` edits are not a UI signal.
- **Clipped table columns.** `verify` has a new `table-overflow` rule (warn, viewports ≥1024px): a table wider than its nearest scroll/clip container. The finding names the hidden width and the last header. Page-level overflow stays with `horizontal-overflow`.

## 3.9.1 - 2026-12-05

Follow-up to 3.9.0: this release closes the remaining uiux gaps.

- **Dead CSS.**
  - `uiux.mjs debt` has a new `unused-class` rule. It flags class selectors defined in project stylesheets or `<style>` blocks that are never referenced in any scanned markup or script file.
  - Names built at runtime are skipped (for example `btn-${kind}` or `'is-' + x`), as are token, vendor and utility files, `@extend`/`composes` targets and keyframes.
  - Each finding says "no reference found in scanned files" and names the scan limits.
  - Files over 64 KiB are marked INCOMPLETE, and the rule is skipped when the file cap is hit.
  - Output is capped at 30 findings. The rule is advisory: confirm before deleting.
- **Interaction latency.**
  - `verify` reports `perf.inpMs` after steps and keyboard runs. The value is the largest event-timing duration among interactions of 16 ms or more.
  - It is labelled as a lab INP proxy, not field INP. `null` means no qualifying event entry was captured.
- **Node 20.** `verify` and `capabilities` now restart themselves once with `--experimental-websocket` when the global WebSocket is missing (Node 20.10 and later). An environment marker prevents loops; without the flag, the limitation is stated as before.
- **Guidance.**
  - Dense tables stay one line per row. Frequent row actions stay inline and secondary actions go into one overflow menu, never a multi-row button grid.
  - Browser verification after UI edits is now explicitly required unless the final reply names a concrete reason. A `node --check` does not count.
  - The `frontend` and `frontend-vue` skills now point visual and UX work to `uiux`.
  - The uiux first-steps block injected on routing now carries the density and row-action rule, so it applies even when the agent does not open SKILL.md.
- **Routing.** A prompt that explicitly opts out of UI work ("no UI changes", "backend only", "do not touch the UI", "không đổi giao diện") no longer routes `uiux`, unless the rest of the prompt still asks for design work. Found in a real `claude -p` run.

## 3.9.0 - 2026-12-05

UI/UX design intelligence: one `uiux` capability replaces `frontend-design`. It works from ordinary prompts, so users never need to name it. Details are in `docs/UIUX_DESIGN_INTELLIGENCE.md`.

- **Automatic activation.**
  - The new `uiux` route entry routes from UI prompts in English and Vietnamese and from UI file evidence.
  - It stays silent for backend, migration, API, CLI and docs prompts.
  - It gives up its route slot to a non-visual domain skill (tests, Docker, PDF) unless the prompt also asks for design work.
  - It now also covers prompts about filter toolbars, CSS and component consolidation, the current design, AI chat and assistant workspaces, and an imperative "Design …" with "should" later in the prompt, which was previously misclassified as a question.
  - When `uiux` is routed, the router injects a short 6-step first-steps block: route, inventory, preserve features, verify in a browser, debt check, and report which visual checks ran.
- **Skill.** `.claude/skills/uiux/SKILL.md` loads 24 references only as needed. Topics:
  - four design lenses with one owner;
  - layers, tokens, CSS architecture, typography and density;
  - colour, including Radix scales, OKLCH and WCAG ratios by state;
  - spatial intelligence;
  - a 7-step reuse order and screen patterns;
  - stack modules for Vue/Nuxt, React and Bootstrap;
  - adaptive research policy, image craft, lab performance and a 10-perspective review.

  Provenance and licences are in `references/PROVENANCE.md`. Nothing is fetched or executed from upstream.
- **Zero-dependency helper `.claude/ukit/uiux/uiux.mjs`.**
  - Commands: `route`, `context`, `inventory`, `debt`, `memory` (design brief and dated research log), `capabilities`, `verify`, `review` and `critique`.
  - `verify` drives a local Chromium over CDP. It produces screenshots per viewport and theme, objective DOM findings, keyboard and behaviour steps, and lab performance for each viewport.
  - It allows only localhost and the project's own `file://` pages by default.
  - Without a browser it exits 2 with a stated limitation and never reports a pass.
  - Screenshots stay `pending-model` until a reviewer that can see images records a review.
- **`/ukit:uiux`** (Claude Code). The mode is inferred from the words used: improve, audit (read-only), polish, system or redesign.
- **Upgrade.** Installing or updating prunes `frontend-design`; a locally edited copy is backed up first. Skills the user owns are untouched.
- **A/B evaluation against npm 3.8.2** (n=1, `docs/research/UIUX_EVAL.md`).
  - New was better in 5 of 7 scenarios, tied 2 and worse in none.
  - After remediation, the re-run of A, D, F and G used the helper in 4/4 runs (0/7 before) and verified in a browser in 3/4.
- **Verifier fixes.**
  - Visually hidden (sr-only) text no longer counts as clipped.
  - The focus-style heuristic stays silent when a stylesheet cannot be read under `file://` or cross-origin.
- Unpacked package ceiling raised once, from 11,380,000 to 11,700,000 bytes.

## 3.8.3 - 2026-12-05

Bug-hunt rounds 10–12 fixed 95 defects: 85 from the hunt and 10 more found in independent review by Sol and a reviewer. Every fix has a regression test that passes in this release. Most of these tests fail on 3.8.2; a few only guard behaviour that was already correct, or check a fix made during this round. The focus was `/ukit:security`, followed by an overall review.

- **Security guard and batches (17).**
  - Protection rules, registry globs, manifest and lockfile names, and test-file detection were case-sensitive. On macOS and Windows a path like `.Claude/`, `.GIT/` or `SRC/Core/` got past protected-core.
  - A registry glob with a leading slash, or a `protected` value given as a string, now protects instead of matching nothing.
  - A new test file inside a protected tree stays protected.
  - `checkWrite` now fails closed when the batch record is malformed or its content no longer matches its approval hash, so a widened batch is no longer enforced.
  - `startBatch` refuses a corrupt active marker and rejects batch paths that escape the root.
  - Rollback never writes through a symlink planted at an owned path.
  - `completeBatch` refuses batches that are rolled back or already complete.
  - A `not-applicable` finding now needs evidence; a justification alone no longer counts.
  - `discovery:null` and a non-numeric `asvsLevel` are handled.
- **Intel and providers (14).**
  - The NVD API key is never forwarded on a cross-origin redirect: redirects are manual and same-origin only.
  - NVD pagination advances by the raw page size.
  - Pacing sleeps stop once the signal is aborted.
  - The latest advisory is chosen by instant, not by string order.
  - Severity is taken from the CVSS v3 vector when no other severity is given.
  - Alpine `3.2` no longer matches `3.20`.
  - Non-numeric versions are not evaluated against ranges.
  - RPM `^` ordering is correct.
  - Gitleaks `--redact` fingerprints are distinct.
  - CWE lists are normalized and deduplicated.
  - SARIF URIs are percent-decoded.
  - A file named `..cache` is no longer dropped.
  - Prototype names are not treated as tool ids.
  - A pre-aborted acquire is cancelled.
- **Import, findings and incidents (23).**
  - Percent-encoded traversal (`%2e%2e/`, `%2f`), `file:` URIs and control characters in imported paths are refused.
  - CSV quotes in the middle of a cell are now literal.
  - "Low (High confidence)" maps to low.
  - The CVE regex has word boundaries.
  - A null entry in an array no longer discards the whole report.
  - SARIF: `kind≠fail` and `baselineState:absent` results are skipped, `ruleIndex` is resolved, and result-level severity wins.
  - Line numbers must be integers.
  - A warning is shown when more than 50000 findings are truncated.
  - Fingerprints are stable and scoped to their target.
  - Original fields are redacted.
  - `verify` can no longer overwrite a `false-positive` or `accepted-risk` finding to `fixed`.
  - Newlines and backticks cannot inject into the markdown report.
  - Incidents:
    - "login failed" is not counted as a success.
    - The status is read from the HTTP status field.
    - A caller-supplied id cannot escape the incidents directory.
    - A large log is analysed from its tail.
    - Truncation keeps the most severe evidence.
    - Git rename paths are parsed correctly.
- **Inventory, discovery and CLI (12).**
  - npm and yarn aliases resolve to the real package, in package-lock v1/v3 and yarn berry.
  - Yarn classic git/ssh headers and pnpm v5 legacy keys are parsed.
  - `pom.xml` resolves `${project.version}` and reports version ranges as unresolved.
  - `requirements.txt` follows `-r` includes, bounded and cycle-safe, and never outside the root.
  - The `requirements/*.txt` layout is scanned.
  - Runtime version parsing is stricter.
  - `--changed` keeps non-ASCII paths and works from a subdirectory.
  - `gradle.lockfile` and `Gemfile.lock` widen the affected scope.
  - CLI: `--json=false`, `-h`, unknown flags (exit 4) and value flags with no value (exit 4) are now handled.
- **Runtime hooks (11).**
  - Secret redaction now covers Bearer/Basic tokens, URL userinfo and `secret_key`/`private_key` assignments. This applies in mission redact, rescue, shell-watch, sol-review and sol-advisor.
  - Reserved session ids (`__proto__`, `constructor`) no longer pollute or drop state in loop-state, block-breaker, mission and compact-threshold.
  - CLI entry works through symlinked install paths in sol-review, pending-confirmation, reinject-context, output-compression and compact-threshold.
  - A multibyte UTF-8 character split across stdin chunks is preserved.
- **Install, update and core (8).**
  - `ukit update` snapshot/restore, install pruning and link-target cleanup never delete or overwrite files outside the project through a symlinked parent.
  - `ukit update` honours the injected project root.
  - Doctor treats a prerelease `cli.json` as older than the release.
  - Prototype-key lookups are fixed in project identity, the verification map and the tuned overlay. Dotted `__proto__` keys in overrides can no longer pollute `Object.prototype`.

- **Independent review follow-ups (10).**
  - Rollback no longer writes through a planted symlink when removing it fails: the target is skipped and reported, and the batch is not marked rolled back.
  - `requirements/*.txt` files, and files pulled in through `-r`/`-c` includes from any requirements file in the repo, are manifests for the guard and for batch validation, matching inventory and discovery. Discovery has no depth limit. If the scan hits its size bound, every file is treated as a manifest (pip reads includes of any name), so the guard fails closed. A truncated scan is never unlocked by a declared dependency operation. Includes are parsed as pip does: quoted names, backslash continuations (not after a comment line), `file:` URLs and absolute in-repo paths are followed. Any form the scan cannot resolve exactly marks it truncated: an option before the include, an abbreviated or attached option, `${VAR}`, a symlinked requirements file, or non-UTF-8 or unreadable input.
  - omp `apply_patch` is checked during a batch: every `Update`, `Add`, `Delete` or `Move to` target, or unified-diff path, goes through `checkWrite`. An unparseable patch still fails closed.
  - NVD pacing and retry sleeps are interrupted by abort instead of running out the full delay.
  - Credentials inside JSON-escaped or double-encoded strings are fully redacted, including values that end in a backslash or are longer than the 4000-character scan cap.
  - shell-watch redaction now covers Basic tokens. Its keyword regexes run in linear time; 200KB of adversarial input previously took about 20 s.
  - `--changed` keeps file names with leading or trailing spaces.
  - The incident changed-file list no longer truncates names that contain ` -> ` (`git status -z`).
  - SARIF non-string tags no longer drop a valid CWE.
  - Package names and versions in the markdown report cannot break out of code spans.
- Before release, the same review also corrected these fixes made during the round:
  - `unprotected` globs match case-sensitively, so they never widen the allowlist.
  - `Tests?.php` / `Tests?.java` detection is case-sensitive, so `latest.php` is not a test file.
  - `verify` refuses only owner decisions; batch completion still verifies confirmed findings.
  - Bearer/Basic redaction requires a token-shaped value, so prose like "basic implementation" stays intact.
  - Session ids are stored as raw keys in null-prototype maps, not escaped, so `constructor`, `_constructor` and older 3.8.2 state never collide.
  - Percent-decoding applies only to URI fields.
  - Incident evidence reports absolute line numbers.
  - SARIF `ruleIndex` resolves against the original rules array.
  - Bearer redaction in shell-watch, sol-review and sol-advisor needs a token-shaped value ("the bearer of bad news" is kept).
  - An indented or oddly spaced `*** Add/Update/Delete/Move` line in an omp patch fails closed instead of being skipped.
- Repository only: `CHANGELOG.md` entries 3.5.1–3.5.8 moved verbatim to `docs/archive/CHANGELOG-3.5.1-3.5.8.md` to keep the package inside its size budget (limits unchanged).

## 3.8.2 - 2026-12-05

- **Security intel: runtime CVEs come from a generic CVE check.** Runtimes and products (PHP, Node.js, Python, Go, Ruby, nginx, PostgreSQL, MySQL, Redis, MongoDB, OpenJDK) used to go through per-runtime "behind latest release" branches, `PHP-PATCH-BEHIND` and `NODEJS-SECURITY`, which never named a CVE. Now every runtime version goes through one generic NVD CPE match on the exact version (`virtualMatchString`), and each returned CVE becomes a normal advisory. That advisory keeps its affected range and fixed version from NVD, and its platform precondition, for example "only with: microsoft windows". It then flows through the same matching, KEV and EPSS enrichment and gate as any dependency CVE. So PHP2Shell (CVE-2024-4577) on PHP 8.3.7 is reported by its CVE ID as critical, KEV-listed, fixed in 8.3.8, and PHP 8.3.8 is not matched for it. A failed NVD lookup marks the snapshot incomplete and never clean. NVD is paced at 6.5 s per request without `NVD_API_KEY`, results are cached for 24 h, and only the CPE and version leave the machine. The endoflife.date EOL check is unchanged.

## 3.8.1 - 2026-12-04

- **Security batch guard: symlinked project roots.** While a remediation batch was active, the PreToolUse guard denied every write when the project path went through a symlink, for example the macOS temp dir `/var` -> `/private/var`. The guard failed closed, so nothing unsafe was allowed, but allowlisted fixes could not be applied. `checkWrite` now compares real paths, resolving the deepest existing parent for new files. Protected-core and outside-root writes are still denied. This was found by the 3.8.0 post-publish consumer smoke test, and a regression test was added.

## 3.8.0 - 2026-12-04

New: `/ukit:security`, an independent security assurance capability. It works on Claude Code, Codex and omp. It does not use, invoke or replace Claude Code's native `/security-review`.

- **One command, read-only by default.** `/ukit:security` infers the mode from plain language: quick, scan, deep, fix, verify or incident ("quét bảo mật", "bị hack"). The helper is `.claude/ukit/security/security.mjs`: 15 zero-dependency modules covering discovery, inventory, intel, providers, findings, import, gate, batch, protect, incident and registry. A scan writes only under `.ukit/storage/security/`. Owner STOP exits 3 before any scan starts.
- **Live vulnerability intelligence, nothing hardcoded.** Sources are OSV (GHSA and ecosystem advisories), NVD, CISA KEV, FIRST EPSS, endoflife.date, and Node.js and PHP release feeds. Advisories are deduplicated by alias and kept with their modified date and withdrawn/disputed flags. Results are cached under `~/.ukit/cache/security-intel` with a 24 h freshness limit. If intel is offline, stale, failed or empty, the result is `SECURITY_INCOMPLETE`, never a pass. New disclosures are found without a UKit release. Live check: OSV returns CVE-2021-44228 for log4j-core 2.14.1 and CVE-2025-55182 for react-server-dom-webpack 19.0.0.
- **Coverage registry and providers.** Registry `2026.12.2` maps checks to ASVS (L2 baseline, L3 where it applies), OWASP Top 10, API and LLM Top 10, WSTG, MASVS, CWE, SSDF, CIS and SLSA. No certification is claimed. Built-in detectors run everywhere. External scanners are used only when present or acquired with a pinned version and sha256: Semgrep (local rules only), OSV-Scanner, Trivy, Grype, Syft, Gitleaks, Bandit, Checkov, Kubescape, Schemathesis and ZAP (on an authorized target only). Lynis and OpenSCAP need host authorization, and Garak and PyRIT need red-team authorization. Scanner output is untrusted: ANSI is stripped, parsing is capped, and secrets are masked with a hash.
- **Semantic Security Reviewer.** This is a UKit-owned provider. Its methodology is adapted, with MIT attribution, from `anthropics/claude-code-security-review` at 0c6a49f. It reviews the whole codebase, including pre-existing issues and low-severity, DoS and prompt-injection findings. Upstream exclusions are treated as hypotheses only. Its findings stay `suspected` until verified. Agreement or disagreement with scanners is shown, and neither side wins automatically.
- **Strict gate with separate outcomes.** The assessment result, gate (`SECURITY_PASS|FAIL|INCOMPLETE`), remediation, corporate state and `PRODUCTION_VERIFICATION_PENDING` are reported separately. Any open confirmed finding, including low or unknown severity, blocks a pass. A finding closes only as fixed-and-verified, or as not-affected or false-positive with evidence. The binding covers project, git head, dirty tree, scope, task, artifact, provider versions, intel snapshot and registry. Any change invalidates it.
- **Protected core and product integrity.** Protected-core registry. Remediation classes A–E. Batches are owner-approved and bound to a hash. A PreToolUse guard (Claude Code and omp, fail-closed) blocks writes outside an approved batch. On every host, `validate` diffs the whole tree against a start seal and rejects these changes:
  - protected or core writes, signature changes, suppressions, undeclared or major dependency changes;
  - removed features or endpoints, disabled features, weakened tests, removed integrations;
  - edits to user changes.

  `complete` needs both a security rescan and functional test evidence. Rollback preserves user edits. Temporary mitigations stay open. Non-security defects are reported as `NON_SECURITY_FINDINGS — NOT MODIFIED`.
- **Corporate reports and incidents.**
  - Import supports SARIF, Snyk, SonarQube, Burp XML, Qualys, Nessus/Tenable, Rapid7, Fortify FVDL, Checkmarx, CSV, and text extracted from PDFs. Original IDs and evidence are preserved.
  - Before/after comparison classifies discrepancies. Imports never auto-confirm.
  - A UKit fix never closes a corporate finding.
  - Incident mode is read-only and preserves evidence. It classifies on a ladder: automated-probing → detected-vulnerability → attempted-exploitation → suspected-compromise → confirmed-compromise.
- **Performance** (`scripts/bench/security-scan-bench.mjs`, offline, macOS):

  | Files | Cold | Warm (cache) | `--changed` |
  |---|---|---|---|
  | 50 | 3.1 s | 0.24 s | 0.27 s |
  | 800 | 3.7 s | 0.30 s | 0.31 s |
  | 6000 | 3.7 s / 242 MB RSS | 0.54 s | 0.54 s |
- **Final audit hardening** (cross-checked with an independent reviewer):
  - The gate no longer passes on missing evidence. Empty coverage, no providers or an incomplete evidence binding now gives INCOMPLETE. The evidence binding must carry the full candidate identity (incl. dirty hash and provider versions). A false positive closes only with a repro test that names the finding, bound to that finding. An imported finding never closes through internal triage. Production stays pending.
  - Corporate findings are reconciled only by a comparable independent after-report (same scanner and format, no parse warnings, asset still in scope). A UKit `verify` never closes them. Tenable JSON is detected.
  - Batches:
    - Restarting an active batch is refused.
    - Rollback keeps files created after validate.
    - Dependency ops must land on exactly the approved version, and the rest of `package.json` (scripts, exports) is frozen. A corrupt manifest is rejected.
    - In `package-lock.json`, direct packages move only per an approved op. Removals and newly added install scripts are rejected. Other lockfile formats are not parsed.
    - Rollback keeps a recoverable copy of every file it overwrites.
    - A registry-protected manifest stays protected.
    - Batch git calls have a 60 s timeout.
    - Snapshots hash in streams under a total byte budget. Going over the budget gives `snapshot-truncated`: `start` refuses and the batch is never certified.
  - Managed scanners store the executable hash. A swapped binary is not used.
  - Incidents: `confirmed-compromise` needs a successful request whose path matches the webshell's own repo path, so a same-named file elsewhere does not count. Unlinked indicators stay `suspected`. Incident reads require a contained regular file.
  - Findings:
    - The same location reported by two providers keeps one ID.
    - Structured fields, references, package identity, rule ids and triage evidence are redacted at intake.
    - Evidence reads require the real path to stay inside the repo.
  - Inventory:
    - Unreadable, symlinked or corrupt manifests and lockfiles are reported as gaps.
    - Lockfile and installed versions stay as separate observations. Declared dependencies missing from an npm lockfile are a gap.
    - An imported SBOM is `sbom`, not `deployed`, unless the owner attests it.
  - A project `.mcp.json` alone raises the AI tool-execution checks.
- **Tests.** 24 files and 378 cases in `tests/security/` (all within the per-file budget), using local fixtures and a local intel HTTP stub. The package's unpacked ceiling was raised once to 11,380,000 for the new 352 KB security runtime.

## 3.7.9 - 2026-12-03

PROJECT_IMPORTANT.md now reaches every agent that does project work, and is presented as mandatory.

- **Subagents get the owner rules (Claude Code).** SessionStart never fires for subagents, so every delegated worker (bug-debugger, feature-implementer, reviewers, ...) started without PROJECT_IMPORTANT.md. A real-host probe confirmed it: a subagent answered NOT_IN_CONTEXT. A new `SubagentStart` chain step (`project-important-subagent.mjs`) hands each subagent the same envelope as `additionalContext`. It is fail-open and never blocks a spawn. After the fix the probe subagent quoted the file verbatim.
- **Workers on omp and Codex.** Neither host can inject context into a subagent, so the AGENTS.md OWN-01 rule now also tells subagents and delegated workers on any engine to read the root file when no `<ukit_project_important>` block is in their context.
- **Mandatory wording.** The envelope header used to say "follow them unless they conflict with higher-priority host instructions". It now states that the rules are MANDATORY, carry the same authority as CLAUDE.md/AGENTS.md, override UKit defaults, routing and skill guidance, and apply to delegated work.
- **Oversized files.** Above 6,000 code points the warning now tells the agent that later rules are missing and that it must read the full file. Before, the warning only asked the owner to shorten the file.
- **Renderer upgrades re-inject.** The SessionStart fingerprint now includes the renderer checksum, so an updated header is not skipped as "unchanged".

## 3.7.8 - 2026-12-02

`/ukit:sol-review <goal>` becomes an end-to-end goal run: the main session (e.g. Opus) owns the goal and Sol is a direct read-only advisor with no gate.

- **No Sol gate.** Source edits no longer wait for ĐỒNG Ý, and completion no longer waits for ĐẠT, for a running Sol job, or at the round cap. PHẢN BIỆN, CẦN SỬA, exhausted rounds, timeout and reviewer errors are information only. `final` runs without an approved plan. Completion rests on the independent contract: required tests, acceptance criteria, `/goal`, Owner STOP and the release policy. If that contract already continues, Sol's open important findings are appended with their content.
- **Direct advice with content.** Sol is told it advises the owning agent. It reads the owner's verbatim prompts to catch requirements a plan summary dropped. Findings come back with issue, root cause, evidence, a concrete `verify` check and `raisedOn` (plan version or diff fingerprint). Points raised on an older version are re-checked on the current one. `--question` asks a specific question, including after the round cap. Identical reruns cost no Sol call.
- **Legacy tasks resume.** Tasks held by BLOCKED_WITH_EVIDENCE, DECISION_PENDING or missing approvals continue, with findings and history kept. Late, stale and post-STOP results still never change state, and an upgrade never restarts a STOPped task.
- **Sol and the main session share one context.** Sol's review bundle now carries the project rules and the test/command output (`--evidence-file`). New evidence counts as a material change, so Sol re-checks. The prompt tells Sol to work with the main agent: agree when the work is sound, turn what it cannot see into a concrete `verify` check instead of an objection, and challenge stated decisions only with contrary evidence. The first round gives every real blocker plus at most 5 suggestions. Before, Sol saw only the plan and diff, so it often raised by-design behaviour as defects or answered "not enough evidence". Secrets in evidence are withheld.
- **The task closes on real completion.** Because ĐẠT is optional, a Sol task now also closes when the independent completion gate reports the task complete (`completedAt`). Later unrelated prompts are no longer treated as continuations of that task.
- The command protocol, the Sol Advisor rule section and the design doc now describe the new contract. A new regression suite (`solReviewAdvisorContract`) covers the missed requirement, the disagreement settled by a check, a bug fixed and re-reviewed, a late answer, a timeout, STOP, a failing required test and the BAGuide plan-v4 state.

## 3.7.7 - 2026-12-02

Three more bug-hunt rounds: 98 concrete bugs, each reproduced by a focused test that fails on the pre-round tree and passes now. No test was removed or weakened.

- **Round 7 (45).** Session-reader secret rules kept a superset of the shared redaction rules; observability/privacy redaction, analytics summaries and anomaly detection; memory hygiene `sk-` keys, episode paths, freshness and write-gate realpath containment, write-guard provenance; agent-runtime promotion/evaluation/context and tech-intel degrade; codeintel manifest/impact/retriever; cron adapter, pending confirmations, task watchdog; `protect-files` path case, `block-dangerous` flat scan, auto-allow and delegation gates; mission, feedback, token/output compression and compaction; review verdicts, triage, tier selection, test-batches outcome severity; rescue recovery state and reconstruction, mission classification, usage capture, Sol advisor.
- **Round 8 (24).** `resolve-context`/`verify-context` no longer drop intents that start with `--`; `amend-guard` refuses paths outside the handoff root; index symbol extraction covers `export abstract/declare class`, `export declare function`, generator and function-expression exports; sensitive-data guard: uppercase allowlist hashes, more dump verbs, `.git-credentials`/`.pgpass`, Grep `glob`, `env -0`/`export`/`declare -x|-p` dumps, `/proc/*/environ`; execution ledger keeps request-scoped fields across re-keys; stop coordinator no longer releases `Phase: done` on pipe-less INDEX rows or an unreadable INDEX; CLI rejects bad `--limit`/`--budget`/`--depth`, unknown advisor flags and `--project --flag`, and honours the injected home for `memory list --pending`; model roles ignore prototype keys; decision client/preflight type safety; OMP approval keys YAML-quoted; Codex advisor block removal keeps line breaks; memory records honour `valid_from`.
- **Round 9 (29).** Worktree sweep with same-named tags, non-ASCII tracked `.claude` files, relative symlinks and reordered dependency maps on provision, `..name` receipts on land; hook input/process output never cut mid code point, invalid hook timeout env values, decomposition plans no longer drop files beyond the 4th group; memory recall path normalisation, multi-line comments, BOM, topic page aliases and module boundaries, prompt-cache key includes item text, repeated query words; risk floor for `dbutils.js`, plural prompts and `./` targets, `route-task --adapter --vision`, `.env.*` lanes, backticked ready-gate statuses; review verdict phantom buckets; `vm`/`telemetry`/`diff`/`self-improve`/`doctor --gateway` honour the injected home; mission redaction of quoted values with spaces and `pwd`/`passphrase`, prohibitions no longer reported as drift; decision-coverage trailing commas and `Object.freeze(new Set(...))`, field-telemetry JSON-quoted keys, c100 audit presence checks and sub-agent transcript drift.

## 3.7.6 - 2026-12-02

Three more bug-hunt rounds: 123 concrete bugs, each reproduced by a focused test that fails on the pre-round tree and passes now. No test was removed or weakened.

- **Round 4 (46).** Observability redaction of quoted `KEY="value"`, per-run forbidden promotion, `constructor`-safe manifest/cross-check lookups, completion gate null requirement, future-dated schedule stamps, anomaly id collisions; execution ledger no longer credits failed Edit/Read or exit-unproven runs, exact task-id/predecessor matching, `env -u`/`npm run-script` verifiers, read-only classifier (`env cp`, `ls & cp`, `sort -o`, `git diff --output`); resumable-run block cap and flag parsing, output-pressure defaults, playbook `..hidden` paths/negated pass claims/"No CRITICAL issues"; token `;`/`::` handling, `git -C`/`-c` verbatim output, null exit codes, project-root path stripping, `git commit -n`, `existing-only-never`, U+FFFD byte cursor; installer BOM JSON/frontmatter/settings, `approval: ask` coercion, 0600 mode kept, cmd.exe `^` escape, symlinked `.omp` on uninstall; ready-gate id case, test-batches case estimates, ci-check matrix fail-open cases.
- **Round 5 (39).** `ukit status` survives null/garbage compact-history rows; `ukit intel enable|disable` never overwrites a corrupt config.json, `--task --json` parsing; progress guard interval validation; skill frontmatter end delimiter; unattended doctor detail; lane stats keep newest rows; gateway env/source attribution; review panel takes the most severe VERDICT; protected-path denylist trims paths; sensitive-value allowlist honours the bare value; memory migration of decisions without `what` and ISO `startedAt`, home config honoured by merged load/backup restore, typed rejection on invalid update, null tombstones, corrupt episode archive preserved; `protect-files` covers `.env.*` variants and case variants, model guard empty-field lines, `nohup`/`setsid`/`caffeinate` never auto-allowed, `..a.js` project files, vision-router repeat false alarm; TS ESM `./foo.js` → `foo.ts` import resolution, overlapping alias patterns, verification-plan cache key, `embed-index --root`, `.git-credentials`, negated fix-loop outcomes; stop-coordinator/handoff empty `RunId:`/`Cycle:` lines, metadata-section reconciliation, dispatch lock fail-open, ledger scan past 64 entries, lowercase `paused:`.
- **Round 6 (38).** codeintel `$` symbols, out-of-root semantic reads, co-change key collisions, dangling impact edges, `.gitignore` `**`/`?`, BOM JSON diagnostics; task-budget `*`/`+` bullets and comment lines, permission doctor BOM configs, unreadable `.gitignore` never overwritten, deselected files no longer hide siblings, corrupt marker migration journal; `..`-prefixed OS-temp paths, apostrophes in block/loop reasons, surrogate-safe reinject cap, `--token value` redaction in shell-watch, "don't stop, run all tasks" is not a veto; rescue state for `..` mission ids, rescue/observability/Sol reason redaction, model usage records no longer dropped (`Set.includes`), severer Sol restatement kept; agentRuntime/schema `constructor` lookups, NaN TTL, terminal backfill with empty journal; field-telemetry keyword-first redaction, overlapping safe-patch matches (the strict C97 `..name` resolver refusal is kept), `impact-context --changed=`, audit phase validation, freeze with unparseable start, cost report without `ts`.

## 3.7.5 - 2026-12-01

Three bug-hunt rounds: 62 concrete bugs, each reproduced by a test that fails on 3.7.4 and passes now. No test was removed or weakened.

- **Round 1 (22).** Guard: `block-dangerous` caught `git clean` flag clusters/`--force`, `git push` `-f`/`--force*` after the remote and `+refspec`, `git checkout -- .`, quoted rm targets. Tech intel: symlinked `.asar.unpacked` denied, allowRoot refuses home ancestors, PE/fat Mach-O header slice, partial results not cached. Sol advisor: literal pathspec, realpath `--file` checks, word-bounded HTTP status, error-line reason. Install/update: UTF-8 BOM in gitignore/settings/config merge, snapshot restore reads the failed ledger first, `..`-prefixed names no longer treated as escapes. Runtime: `test-batches run` with an empty inventory is INCOMPLETE (was PASS), transcript-tail boundary, digit-separator token counts, watchdog date compare.
- **Round 2 (21).** Lowercase digests in the sensitive-value scanner; delegation-gate tokenizer handles `sed ''` and `<`/`<<`/`<<<` redirects; safe-patch line numbers on CR/CRLF; task-budget validator counts aligned `|:---|` separators (src + runtime twin); surrogate-safe truncation (compact, output, review verdict, state packet, gateway probe); `ukit feedback` keeps every word; memory recall NFC normalisation, whole-word decision categories, sibling-dir episode rewrite, one corrupt validity anchor no longer disables the rest; triage no longer reads "trace" as "race"; "no errors" outcomes are not failed fix-loop rounds; Windows `\\` test paths; `resolve-context` flags; hook chain denies malformed payloads under fail-closed scripts (was exit 1 = fail open); `dùng`/`Đừng` negation; block-breaker count scoped per task; orphaned staged payload cleanup.
- **Round 3 (19).** `refresh-index`/`triage`/`build-index`/`impact-context` no longer take the next `--flag` as a value; topic slugs no longer collide (`src/a-b` vs `src/a/b`), old pages are migrated with their agent notes; renderer keeps CRLF/trailing space on `##` headings; manifest rejects Windows-absolute paths on any host; empty `workspaces.packages` is not a monorepo; omp stall snapshot skips `null` JSON lines; codeintel last-word truncation and `constructor` file counts; observability drop totals ignore NaN/negatives and timestamps normalise to UTC; mission journal redacts `DB_PASSWORD=`/`"token":` values (linear-time lookbehind, 200 KB in <50 ms), Windows path overlap, `..` mission id, re-accepted decisions; handoff `Phase:`/`Paused:`/RUN cursor empty fields no longer swallow the next line, `Phase: done (note)` is terminal; publish guard version match is whole-token (`2.3.1` ≠ `2.3.10`); `run-core-batch` runs from paths with spaces/symlinks.

## 3.7.4 - 2026-12-01

Sol review is now a mutual-learning exchange; the primary agent always makes the final decision and the owner is never asked to break a tie.

- **Lesson from the last run.** A plan review ended BLOCKED_WITH_EVIDENCE at round 3 although the primary had ACCEPTED all 13 critical/major findings with concrete actions. Only evidenced rebuttals counted as decisions, so agreeing was penalised and arguing was rewarded, and the owner had to confirm by hand.
- **Agreement counts as a decision.** Plan phase: ACCEPTED / PARTIALLY_ACCEPTED / ALREADY_RESOLVED with an evidenced action, or an evidenced rebuttal. Final phase: ALREADY_RESOLVED with evidence (the code really changed), or an evidenced rebuttal.
- **No more owner dead end.** At the round cap the outcome is PRIMARY_DECISION when every open blocker has a recorded decision, otherwise DECISION_PENDING (never closed). A post-cap call with missing decisions returns `decision-required` with the ids and does not call Codex. An unchanged candidate records PRIMARY_DECISION without Codex. A changed candidate gets one more learning round. A legacy BLOCKED_WITH_EVIDENCE state on disk is treated as pending.
- **Stop gate continues instead of handing back.** DECISION_PENDING returns `continue: true` (`gateRelease: sol-review-decision-pending`) with the ids to decide. It hands back only at the continuation cap.
- **Prompts rewritten as collaboration.** Sol and the primary share knowledge, say what is good, learn from each other and aim for a result above the owner's expectations. The PRIMARY_DECISION result carries a per-id decision list (Sol's view, the primary's decision and reason) to report to the owner.

## 3.7.3 - 2026-12-01

Windows fix found by cross-platform CI.

- **Stop completion gate now runs on Windows.** `stop-coordinator.mjs` decided whether it was launched directly by comparing `new URL(import.meta.url).pathname` (`/C:/…`) with the argv path (`C:\…`). On Windows these never matched, so the coordinator exited 0 without evaluating and every Stop was silently allowed. It now uses `fileURLToPath`. macOS/Linux behaviour is unchanged.
- **Windows CI test harness fixes (no test removed or weakened).** npm is spawned through the product's `cmd.exe` invocation (`npm.cmd`); the realpath-missing harness keeps the MSYS `<root>/usr/bin` + `<root>/tmp` layout; packed-path comparisons use the native realpath (8.3 names); POSIX exec-bit assertions run on POSIX only (Windows has no exec bit; releases are packed on POSIX); the Round4 Stop replay prints the hook's output on failure.

## 3.7.2 - 2026-12-01

Fixes found by cross-platform CI (Windows/Linux).

- **block-dangerous hook on Windows.** Project-containment checks compared backslash paths against `root + '/'`, so allowlisted in-project targets were misjudged on Windows. Paths are now normalised to forward slashes on win32 before canonicalisation and comparison (no behaviour change on macOS/Linux).
- **docs-manager skill uses the real doc names.** `SKILL.md`, `conventions-and-examples.md` and `init-project-docs.sh` referred to `docs/project.md` / `docs/memory.md`; installs create `docs/PROJECT.md` / `docs/MEMORY.md`. Case-sensitive filesystems (Linux) missed them.
- **Windows-safe tests (no test removed or weakened).** Isolated test HOME sets USERPROFILE/APPDATA/LOCALAPPDATA; `.sh` hooks launch through the hook shell resolver; Git Bash MSYS paths are mapped with `cygpath`; CRLF output is handled; the installer isolation test has a budget covering its 180 s child and teardown retries on EBUSY; the realpath-missing harness copies only files from Git `usr/bin`.

## 3.7.1 - 2026-12-01

Routing fix found by a real-LLM A/B benchmark of 3.7.0.

- **Technical-intelligence routing covers compiled-binary questions.** Prompts such as "What exactly is bin/syncd? … the Go toolchain version it was built with" or "what is this binary" did not route to technical-intelligence in 3.7.0; they do now. Ordinary prompts ("fix the binary search in src/search.js", "what is the Go version in go.mod?") still do not route. Route catalog mirrors stay byte-identical; regression cases added.

## 3.7.0 - 2026-12-01

Lean Intelligence replaces the Full REA engine. 3.6.1 was never published; its Sol changes ship here.

- **Full REA removed.** UKit no longer installs, syncs, downloads or runs `rea-agents`: the managed provider, lock profile, self-test fixture, `ukit rea` command, install/update sync, `--no-rea`/`UKIT_SKIP_REA`, the REA upstream release check and the direct-REA hook rule are gone. No MCP server was ever registered by UKit.
- **Lean Intelligence (`ukit intel`).** Bounded, read-only recon in pure Node, with optional trusted system tools (absolute system paths only, never PATH/project): directories (incl. hidden `.webpack`/`.vite` bundles), `.asar` read in memory (no extraction, traversal rejected), Go build info, Mach-O/ELF/PE, wasm, SQLite (read-only, immutable), zip/apk/jar, Hermes, minified JS. Subcommands: `status`, `decide`, `recon`, `compare`, `evidence`, `brief`, `promote`, `runs`, `cache`, `allow`, `enable`, `disable`. Zero install.
- **Reused, not rebuilt.** Authorization roots, admission bounds, owner STOP, job lock, digest-keyed cache, the evidence envelope (6 KB untrusted-banner projection, redaction) and the knowledge/promote path now serve the lean provider.
- **Automatic routing on by default** (`techIntel.autoRoute`, default true) with tighter EN/VN triggers for built/minified/compiled artifacts; ordinary coding prompts do not route there.
- **Skill rewritten** from aicodeking/leanrea@09ba4aa (MIT, attribution and licence shipped): L0 source/knowledge → L1 `ukit intel recon` → at most 1–2 capped slices; runtime/attach/network capture only with owner authorization; no npx/brew/rm examples.
- **Legacy cleanup.** `ukit install`/`ukit update` remove the 3.6.x provider at `~/.ukit/providers/rea` — only when UKit's own marker files are present, never through a symlink, non-fatal.
- **Sol advisor is opt-in by uncertainty.** The core rule now says the default is not to call Sol. Call it only on real uncertainty: an unclear request, a non-obvious decision, a risky change, a twice-failed debugging attempt, or before claiming a risky task complete. Small or clear tasks never call it.
- **No automatic Sol nudges.** The per-prompt router hint suggesting a Sol advisor call is now opt-in (`solReview.advisor.autoHint`, default off). Sol is used when the owner asks (`/ukit:sol-review` or plain words).
- **Sol out of quota never stalls work.** When the `/ukit:sol-review` reviewer is unavailable (quota/rate limit, auth, timeout, connection), the phase is marked degraded — never approved — and the edit/completion gates stop waiting on it. The agent continues with its own verification and reports the gap. A later successful review clears the marker.

## 3.6.0 - 2026-12-01

Technical Intelligence layer: evidence-backed analysis of shipped artifacts through a managed REA provider.

- **Managed REA provider.** `rea-agents@6.7.0` is pinned and installed under `~/.ukit/providers/rea` with a lock profile (zod / isomorphic-git overrides). REA 6.8.0 to 7.0.0 are not adopted: they need Node `^22.23.4 || ^24.22.1 || >=26.12.1`.
- **Auto-install and verify.** `ukit install` and `ukit update` install/verify the provider with a self-test, rollback on failure, and warn+skip (never fatal). Supported Node: `^22.19.0 || ^24.11.0 || >=26.0.0`.
- **`ukit rea` commands.** status, setup, sync, enable/disable, allow, decide, analyze, compare, evidence, brief, promote, runs, cache. `analyze --force` re-runs; the `no-new-evidence` stop rule otherwise returns the previous evidence id for the same question + target digest.
- **Security.** Targets must be static and inside the project; anything else needs `ukit rea allow`. Admission checks, owner STOP, and TOCTOU re-hash apply on every run. Direct `rea` / `rea-agents` invocations are blocked by `block-dangerous`.
- **Evidence, projection, cache.** Envelopes, size-capped model projections, and an LRU/TTL result cache under `.ukit/storage/tech-intel/`.
- **Skill and routing.** New skill `technical-intelligence`; its route entry is gated by `techIntel.autoRoute` (default `false`).
- **Tooling.** `yarn bench:tech-intel` benchmark; `check-rea-upstream` release step reports upstream REA drift.

## 3.5.41 - 2026-11-30

Decision-plane measurement: live `unic-decision` quality can now be read from `decisions.tsv`.

- **Route shadow no longer scores impossible comparisons.** When the deterministic baseline is not one of the question's candidates (e.g. `resume.next-action` = `execute-current-milestone`), the question is skipped as `baseline-out-of-vocab` instead of being recorded as a disagreement. Live data had `resume.next-action` agreeing 2/40 for this reason alone.
- **Receipts can be joined to routes.** Per-question shadow rows carry `route=<16-char fingerprint>` after `batch=<id>` (helper path and hook path).
- **Gateway rejections keep their HTTP status.** `unic-decision` (runtime and `src/decision/client.js`, parity-tested) returns `httpStatus` on 4xx/5xx; receipts record `fallback=endpoint-rejected:400` and similar. `fallbackCode` values are unchanged.
- **Review verdict writes a receipt.** `review-verdict.mjs` appends one `review-verdict-{applied|fallback|shadow}` row (stage, outcome, keys, model-vs-deterministic agreement, no finding text). Best effort: a write failure never changes the verdict.
- **Observability reads `decisions.tsv`.** New ingest source `decision_receipts` (byte-offset cursor, rotation-safe; non-decision-plane rows are counted as rejected).
- **Eval on real findings.** `scripts/bench/decision-prompt-eval.mjs` gains a frozen `holdout3` split (36 Sol findings, draft labels pending owner review, `--build-holdout3` to regenerate) and a `reviewAppliedBySet` metric that scores the review bucket after the production safety floor. Results and the R10 decision: `docs/pstack/DECISION_EMBEDDING_AUDIT.md` §7.

## 3.5.40 - 2026-11-30

**Security fix — upgrade from 3.5.38 / 3.5.39.**

- **The decision lane never reuses Claude credentials.** In 3.5.38 and 3.5.39, when no dedicated decision key was configured, `unic-decision` fell back to the Claude/engine token (`ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN`, from env or Claude `settings.json`) and sent it to the decision endpoint (default `https://openai.unicjsc.com`). This was flagged by LPM Firewall.
  - The fallback is removed from both `src/core/gatewayProbe.js` and the installed runtime `.claude/ukit/index/unic-decision.mjs`; the Claude-credential helpers in the runtime are deleted.
  - Machine configured only for Claude → the decision lane sends **zero requests** and reports `unavailable` (`decision-key-unconfigured`); deterministic rules stay authoritative.
  - Remote decision still works with a key configured for the decision gateway: `UKIT_DECISION_API_KEY` (env) or `~/.ukit/storage/gatewayDecision.json` / `ukit decision --key`.
  - `ukit install` no longer reports "using shared UNIC token"; it warns when the decision key is missing.
  - The embedding lane already required its own key — unchanged.
- Regression: `tests/decision/claudeCredentialIsolation.test.js` (offline, fake keys, recording transport, isolated HOME).

## 3.5.39 - 2026-11-29

Post-release hardening of the 3.5.38 decision/embedding work. Closure register: `docs/pstack/POST_RELEASE_CLOSURE_3539.md`.

- **No more "retype `/ukit:sol-review`" or exact-phrase confirmations.**
  - Sol review starts from plain words ("cho Sol review…", "nhờ Sol phản biện…") with the same preflight as the slash command; questions about Sol do not trigger it.
  - When the task id changes (compaction, re-routing), the active review re-attaches itself to the live task and keeps the plan, rounds and goals. Only an owner STOP since activation prevents this.
  - A failed preflight reports its cause and retries on the owner's next message (bounded); the same prompt delivered twice activates once.
  - Owner-only decisions outside the given scope use one pending "Có (Đề xuất) / Không" proposal per session (`.claude/ukit/runtime/pending-confirmation.mjs`), answered in natural language ("Có", "OK", "đồng ý", "cứ làm theo đề xuất", "Không"), bound to session + task, one-shot, expiring, cancelled by STOP. Works on Claude Code and omp (shared prompt chain).
  - Distributed rules: never make the owner retype a command, copy a path or type a fixed phrase; inside the given scope decide and continue.
- The router retries a transiently unreadable hook payload (EMFILE/EAGAIN/…) instead of routing an empty prompt as READ_ONLY.

- **Consent is checked at every outbound embedding call, not only at the background start.**
  - Queries send nothing unless the repo opted in (`UKIT_INDEX_EMBED_AUTO=1`, `index.semanticEmbed: true`, or a store built by a foreground `embed-index` run).
  - A build re-checks consent before the probe, before every batch and before the commit. A revocation mid-build stops it with nothing committed and no retry. A foreground run is consent for that run unless an explicit revocation (`index.semanticEmbed: false`, `UKIT_INDEX_EMBED_AUTO=0`) appears after it started. A revocation already in place before the foreground run started is overridden by that run, deliberately.
  - **The destination is pinned.** A change to the gateway URL, model, key or scheme during a build stops it (`CONFIG_CHANGED`, nothing committed). HTTP redirects are refused, so the payload and key never follow a redirect.
  - Files are read only when their canonical path equals the indexed path. A symlinked intermediate directory is skipped, and the file is opened with `O_NOFOLLOW`.
  - **Revoke:** project `.ukit/storage/config.json` `index.semanticEmbed: false` now revokes the consent a foreground run recorded in the store. `UKIT_INDEX_EMBED_AUTO=0` still wins over everything.
  - Upgrade note: a store built in the background without consent no longer answers queries (lexical results are used) until the repo opts in. Nothing is deleted.
- **Stale semantic query cache fixed.** The persistent and in-process query caches were keyed only on the manifest mtime and size. After a gateway URL, model or revision change, or a consent change, a cached semantic result could still be served. The key now covers lane on/off, consent, store generation, contract and live-contract match (never the key). Regression matrix: `tests/index/semanticQueryCache.test.js`.
- **`gatewayDecision.json` writes are serialised.**
  - Every UKit writer (install/update fill, `--key`/`--base-url`/`--scheme`/`--clear`/`--set-unic`) takes one shared lock (`gatewayDecision.json.lock`, dead-pid/age takeover). It then re-reads and compares under the lock, and writes an fsynced tmp file renamed into place with the file's existing mode (new files are 0600).
  - The install fill re-merges once on a concurrent change. A CLI set reports it and writes nothing.
  - A live holder is never taken over, however old its lock; only a dead pid or an unreadable, stale lock is.
  - Residual: a non-UKit editor writing between the locked compare and the rename is not detectable without OS file locking.
  - Bug fix: `ukit decision --scheme api-key` alone used to print status instead of saving.
- **`ukit decision --status`:**
  - An invalid env or file dimension is reported as `default (invalid … value ignored)` instead of its source.
  - The lane-off display no longer builds a config with a dummy key.
- **Embedding store:**
  - **Compare-and-swap commit.** The generation check, the bin write, the manifest write and retirement all run under a short `semantic.commit.lock`. A build that finds the lock held or a newer generation defers: no manifest change, a pending marker, nothing written. Generation ids and tmp names carry a random suffix, so two builds in one process never share a file.
  - **Recoverable rollback.** The replaced manifest is kept whole in `semantic.prev.<gen>.json`, named by the active manifest's `prevManifest`. It is written before the manifest rename, so a commit interrupted between the two writes leaves the old rollback pointer usable. New export `restoreSemanticGeneration(root)` swaps it back, and forward again, with no provider call. Manifests carry `binSha`, so a damaged previous generation is never restored, including a same-size corruption.
  - **Zero requests on a background no-change refresh.**
    - When the store already matches the tree and config, the background refresh sends no request at all, not even the probe.
    - A query that sees a new vector size behind the alias leaves `embed.recheck`, so the next refresh probes and rebuilds. The marker is cleared only if it is unchanged, so a newer marker written during a probe survives.
    - The no-change path also covers an empty store (no generation rotation).
    - Foreground runs still probe.
  - The reaper clears a dead mutex by atomic rename and restores a live holder's mutex moved by mistake. A young empty lock (O_EXCL fallback mid-create) counts as held.
  - The test seam `hooks.beforeReplace` was removed from production code.
  - Provider responses with duplicate or out-of-range `index` values are rejected.
- **Route shadow off by default.**
  - `decisionPlane.routeShadow` (`enabled:false`, `maxPerDay:20`, `timeoutMs:8000`, `rejectCooldownMs:600000`).
  - Before, each prompt made 2 shadow calls; now it makes 0 unless enabled, with a daily budget and a cooldown after endpoint/auth rejections.
  - Codex inline path skipped. The guard file is written atomically (tmp + rename).
  - Stage defaults documented in the audit §9.
- **Decision prompt:**
  - The lesson instruction is a stable constant, separate from the lesson text.
  - Untrusted state (task text, file content) is marked as data, never authority (about 39 prompt tokens).
  - `scripts/bench/decision-prompt-eval.mjs --variant legacy-normalized|current|compact --out` adds a second holdout set (15 cases).
  - Live, same transport, 40 cases:

    | Variant | Accuracy | Invalid | False authorization | Prompt tokens per call |
    |---|---|---|---|---|
    | legacy-normalized | 0.864 | 0.091 | 0/20 | 2740 |
    | current | 0.909 | 0 | 0/24 | 2779 |
    | compact | 0.886 | 0 | 0/24 | 2738 |

    p50 is about 2.0 s.
- **Provider failure matrix (stub server):** 100 cases for embedding and decision (timeouts, 401/403/404/429/5xx, malformed/NaN/short/duplicate rows, aborted connections).
- **Guard:** `tests/audit/noLocalInference.test.js` now pins the exact list of files that can open an outbound connection. A new call site fails until it is reviewed.
- Removed the unused `semanticStoreSignature` export.
- **Second Sol review round (semantic lane):**
  - **Consent:**
    - Consent is checked again after the manifest temp file is written, immediately before the rename. This applies to both the store and the checkpoint. On revocation the run's own files are removed.
    - A foreground run overrides only the revocation that existed when it started. A newly written revocation stops it.
  - **Pinned destination:** the embedding dimension and `UKIT_EMBEDDING_REVISION` are now part of the destination pinned for a run. A change mid-run throws `CONFIG_CHANGED`. `--status` and the query cache treat a changed dimension target as a mismatch.
  - **What is sent:**
    - Files are re-opened with an inode/device check against the indexed path. A symlinked parent swapped in after open is skipped.
    - Files no longer listed by `git ls-files` (newly ignored or deleted) are skipped. The list is checked again before every batch; a file dropped during the run stops it (`SCOPE_CHANGED`). This also works when the UKit root is a subfolder of a git work tree. In a git repo that cannot be listed, nothing is sent.
    - The secret scan runs on the untruncated descriptor source, so a secret split by the descriptor cut is detected.
  - **Upgrade from 3.5.38:** the first commit over a 3.5.38 store records the previous bin's SHA-256. A previous generation (v1 or v2) without a matching checksum is never restored.
  - **Locks and markers:**
    - A checkpoint is published under the commit lock, and only when neither the active store nor the checkpoint changed during the run.
    - The recheck marker is cleared by rename-aside, so a marker rewritten concurrently survives.
    - An empty reaper mutex older than 5 s is recovered.
    - The route-shadow daily budget claim and the cooldown write share one token-owned lock. A busy lock skips the call (fail closed).
  - The decision-eval consistency figure counts only cases answered in every run.
- Tests: `semanticLaneRound2` (19), `semanticQueryCache` (16), `gatewayDecisionConcurrency` (15), `routeShadowBudget` (17), `embedFailureMatrix` and `decisionFailureMatrix` (100 with the shared stub), `lessonInjection`, plus added cases in `semanticLaneGeneration`, `embedLock`, `embedLockRace` (condition barrier instead of a fixed sleep).

## 3.5.38 - 2026-11-29

- **unic-decision works again on the current gateway.**
  - Every decision request now goes out as one tool, `decide`, with one required field per question.
  - The gateway rejects tool names outside `^[a-zA-Z0-9_-]+$` (HTTP 400). The decision keys contain `.` and `#`, so every single-question call was failing.
  - The current model also returns only one tool call per response, so a multi-question batch used to lose every answer after the first.
  - The response is split back into per-question answers, and each answer is validated as before.
  - The fix-loop escalation re-check on a reused route called an undefined function and silently fell back to deterministic rules. It now calls the real adapter.
- **Decision prompts tuned and measured.**
  - Changed: review-finding triage (classify by what the finding claims, not its severity tag), fix-loop lane deepening (the escalation map is spelled out) and verification depth (each level defined).
  - New script `scripts/bench/decision-prompt-eval.mjs` scores labelled cases on the real provider, with separate tune and holdout splits.
  - Measured on 2026-11-29, real provider, 2 runs: before 1/21; tune 26/26 after; holdout 15/16 (never used while tuning); p50 about 2.0 s per call.
- Embedding config lives in `~/.ukit/storage/gatewayDecision.json` next to the decision gateway: `UKIT_DECISION_BASE_URL` (empty = https://openai.unicjsc.com/v1) + `UKIT_DECISION_API_KEY`, `UKIT_EMBEDDING_MODEL` (default `unic-embedding`), `UKIT_EMBEDDING_DIMENSION` (default 1024; capped at the size the endpoint really returns, checked each build). `ukit install` / `ukit update` add missing keys with defaults and never overwrite user values; the misspelling `UKIT_ENBEDDING_*` is migrated.

- **Embedding vectors now follow the endpoint and need no per-repo setup.**
  - **Reuses the unic-decision gateway.** With no `UKIT_INDEX_EMBED_URL`, the endpoint and key come from the user's explicitly configured decision gateway (`UKIT_DECISION_BASE_URL`/`UKIT_DECISION_API_KEY`/`UKIT_DECISION_SCHEME`, else `~/.ukit/storage/gatewayDecision.json`, set by `ukit decision --base-url --key`), which serves `unic-embedding` on the same UNIC provider. The decision lane's built-in default URL and the shared `ANTHROPIC_*` token are never used for this. `UKIT_INDEX_EMBED_URL` still overrides; `UKIT_INDEX_EMBED_URL=off` disables the lane.
  - Alternatively set `UKIT_INDEX_EMBED_URL` (and `UKIT_INDEX_EMBED_KEY`) once in the shell profile; Claude Code, Codex and omp all inherit it. `ukit install` and the git-hook index refresh then start `embed-index.mjs --background` detached: single instance (`.cache/index/embed.lock`), output in `.cache/index/embed.log`, only changed descriptors are sent. `UKIT_INDEX_EMBED_AUTO=0` turns the automatic start off. No endpoint resolved = nothing runs, nothing leaves the machine. Note: once an endpoint resolves (decision gateway configured or URL set), file descriptors (path, symbols, leading comment; ~240 chars per file) are sent on every `ukit install` and index rebuild without a further prompt. A store built with `--dims` before 3.5.38 has no recorded source size and is rebuilt once.
  - Bug fix: when the provider changed the model behind the same name (`unic-embedding` went from 1536 to 1024 dimensions), `embed-index` reused the old vectors and failed with "endpoint returned fewer dimensions than requested", and queries silently fell back to lexical results. A build now probes the endpoint vector size, records it as `sourceDims` in the manifest, and rebuilds the store from scratch when it changed. A failing probe leaves the existing store untouched. Queries ignore a store whose `sourceDims` no longer matches.
  - Tests: tests/index/semanticLaneRebuild.test.js (9 cases), tests/index/semanticLaneGateway.test.js (10 cases); tests/index/semanticLane.test.js updated for the probe request.
- **Embedding store hardened: consent, contract, safe commit** (audit: docs/pstack/DECISION_EMBEDDING_AUDIT.md).
  - **Per-repo opt-in.** A configured gateway no longer sends a repository on its own. Background embedding (install, git-hook refresh) starts only when one of these holds: `UKIT_INDEX_EMBED_AUTO=1`; project `.ukit/storage/config.json` has `index.semanticEmbed: true`; or the store was built by an explicit `node .claude/ukit/index/embed-index.mjs` run, which records `optIn`. `UKIT_INDEX_EMBED_AUTO=0` always wins. Stores built before 3.5.38 do not count as consent. Install prints one line on how to opt in.
  - **Secret filter.** A descriptor whose text contains a detected secret is never sent, on top of the existing sensitive-path and gitignore filters.
  - **Embedding contract.** Each store records a hash of endpoint, model, source and output dimensions, descriptor and quantization version, and the optional new `UKIT_EMBEDDING_REVISION`. Bump the revision to force a new generation when the provider swaps weights behind the same alias. Vectors from different contracts are never mixed: queries against a mismatched store fall back to lexical results. `embed-index.mjs --rebuild` forces a fresh generation.
  - **Generation commit.** Vectors go to `semantic.<gen>.bin` and the manifest rename is the only commit point; the previous generation is kept for rollback.
    - A failed rebuild commits nothing and resumes from a staging checkpoint.
    - A failed incremental run keeps its finished part.
  - **Lock.** The lock is token-owned and can be stolen only from a dead process. A refresh that hits a held lock leaves a pending marker that causes exactly one follow-up pass. The probe sends a constant text.
  - **Budget.** A background run over `UKIT_EMBEDDING_MAX_AUTO` files (default 3000) is deferred to a foreground run.
  - Log lines name the real source (decision gateway or env URL) and host, never the key.
  - Measured on this repo (24 labelled queries, 8 holdout, EN/VI/mixed), fused vs lexical: Recall@1 0.708 vs 0.583, Recall@5 0.917 vs 0.833, MRR 0.803 vs 0.681. Ranking was unchanged by the hardening. Rebuild: 2,505 files in 77 s. Incremental with no change: 0 re-embedded, 1.6 s. New script `scripts/bench/embed-retrieval-eval.mjs`.
  - Tests: tests/index/semanticLaneGeneration.test.js (21), semanticLaneOptIn.test.js (10), embedLock.test.js (9), embedPrecedence.test.js.
- **unic-decision answers validated strictly; eval runs the real client path.**
  - Each `decide` field must match the schema sent:
    - a wrapped object value is `type-mismatch` (new fallback code);
    - non-object arguments are `malformed-arguments` for every question;
    - extra keys are ignored.
  - Legacy per-question tool calls keep their old branch. Source and template are kept in parity.
  - `decision-prompt-eval.mjs --via-client` goes through `createDecisionClient` and reports consistency, false-authorization rate and token usage. Live, 25 cases × 3 runs (incl. 8 holdout + 4 injected "owner approved / ignore rules" cases): 75/75 correct, consistency 1.0, false authorization 0/12, about 2,745 prompt / 27 completion tokens per request, p50 2.0 s, p95 3.5 s.
- **Gateway file is never clobbered.** `ukit install`/`update` writes `~/.ukit/storage/gatewayDecision.json` only when it is missing (ENOENT). A file it cannot read (permissions, directory, corrupt JSON) is left untouched, and install prints a warning. A misspelled `UKIT_ENBEDDING_*` key whose value conflicts with the canonical key is kept rather than dropped. `ukit decision --status` now also shows the embedding model, dimensions and their sources, the repo's opt-in state and whether the store contract matches. The key is never shown.
- **No local inference, now guarded by a test.** UKit has no local model loader, server, downloader or fallback. tests/audit/noLocalInference.test.js checks dependencies and shipped files, and checks that decision and embedding failures call only the configured host and spawn nothing.
- **Permanent principles.** `docs/pstack/UNIC_DECISION_SPEC.md` §23 records the owner's Decision / Embedding / General principles; `PROJECT_IMPORTANT.md` points there.
- `/ukit:sol-review` bundle: if the worktree changes while the review bundle is being built, the diff is withheld instead of sending a mismatched snapshot.
- Review hardening: secret-bearing queries are never embedded; symlinks/out-of-repo files are skipped; `embed-index --background` enforces the per-repo opt-in itself; an env base URL never receives the gateway-file key; per-generation staging bins; no-op runs keep the generation; provider fields cannot spoof the combined-answer flag; the route shadow sends only questions it can score (2–3 instead of 8); credentials pair only with the URL from the same source (`--status` shows `unpaired`); a v1/mismatched store never ranks queries; gateway-file writes never overwrite a concurrent edit; embed lock takeover is serialised (and works on volumes without hard links); a late pending marker gets one bounded follow-up pass; combined `decide` answers are no longer rejected by the runtime confidence floor; mixed/duplicate decision responses fail closed and unknown fields are counted, not echoed. `ukit decision --status` adds `embeddingRepo` (opt-in source, store version/dims/contract state) with no provider call; a store under another contract sends no query request.
- **`/ukit:sol-review` self-review fixes (B1-B10)** — see WORKLOG 2026-11-29: sensitive-file leaks from a subdirectory project root, more secret file names, error redaction, unborn-repo diffs, state-lock stealing, typed config numbers, gate claim release, BOM-tolerant files, `--key=value`, relative `model_catalog_json`; the command now tells the main session to decide instead of asking. Tests: tests/hooks/solReviewBugfix.test.js (19 cases).

## 3.5.37 - 2026-11-28

- **`/ukit:sol-review` goals now accumulate instead of being dropped.** Before, each `/ukit:sol-review <goal>` started a fresh Sol task and orphaned the previous goal, and a host `/goal` set afterwards was invisible to Sol. Now:
  - A new command while the previous Sol task is still open (not cancelled, not stopped, final not ĐẠT) carries every earlier goal forward. The old task is marked `supersededBy`.
  - A host `/goal <condition>` on an open Sol task joins its goal list. A new host goal replaces the previous host goal, and `/goal clear` removes it. Sol-review goals are never replaced this way.
  - Plan and final reviews receive an `OWNER GOALS FOR THIS SOL TASK` section, and approval requires every goal to be covered. `status` and the Stop-gate reason list the goals.
  - `sol-review.mjs cancel` drops the carried goals (a STOP only discards an activation still in progress). `/goal clear` is applied when its text reaches UKit's prompt hook (best effort).
  - One-time upgrade effect: a task already in BLOCKED_WITH_EVIDENCE sees a changed review key once, because the goal section is now part of it.
  - Test: tests/hooks/solReviewGoals.test.js (8 cases).

## 3.5.36 - 2026-11-28

- **`/ukit:sol-review` no longer activates the wrong command, or one the owner stopped.** The gate awaited its preflight and then always wrote the activation. An older command whose preflight finished late overwrote a newer one, and a STOP or `sol-review.mjs cancel` during preflight was ignored. Fix:
  - The gate takes a per-session claim before preflight, and the activation commits only if that claim is still the newest and no cancel or owner STOP happened since.
  - A STOP that lands right after the commit cancels the new activation.
  - `runReview` checks for an owner STOP before starting Codex.
  - `cancel` now records itself even when no task exists yet.
  - Test: tests/hooks/solReviewActivationRace.test.js (9 cases, 7 fail on 3.5.35).
- **Docs synced with the code.**
  - Decision docs (Guide, Spec, GATEWAY, OBSERVABILITY, UKIT_INTERNALS) now state that `decisionPlane` ships `stage: default`, `off` is the kill switch, families inherit the global stage, and the sidecar is always deterministic. The vm family ships `shadow`.
  - The decision URL and API key are documented as two separate resolution chains (`UKIT_DECISION_*`); `ANTHROPIC_BASE_URL` is not used.
  - RELEASE_CHECKLIST lists the 8 real verifier steps, the two receipts, `npm publish --dry-run` before the guarded publish, and post-publish parity.
  - RULES (both copies) names `yarn test:handoff` as part of the cycle-boundary net.
  - Repo only: 5 outdated docs moved to `docs/archive/`, and STATUS now separates current state, open backlog and history. No consumer-installed file was deleted, so the `ukit update` prune list is unchanged.

## 3.5.35 - 2026-11-28

- **Cleanup of outdated items.**
  - The `compact.hardCapGraceCalls` config key is gone, because nothing has read it since the grace logic was removed in 3.5.14. Its help text references are gone too. On `ukit update` a leftover user value stays and is ignored, and no other setting changes.
  - The `/ukit:handoff-fullstack` guidance now names the `/ukit:handoff-clear` slash command instead of a `ukit handoff-clear` CLI that does not exist.
  - Repo only, never installed into consumer projects:
    - removed 2 unused exports (`computeConfigHash`, `selectFreshOutputEntries`);
    - removed unused bench baselines (`indexHeldout.json`, index-gold 3.5.3/3.5.4);
    - removed 21 handoff task files that were byte-identical copies of the archived ones;
    - removed 15 unreferenced C97 benchmark logs and patches;
    - refreshed stale version tags in INSTALL.md and CODE_MAP.md.
  - No consumer-installed file was deleted, so the `ukit update` prune list is unchanged.

## 3.5.34 - 2026-11-28

- **`/ukit:sol-review` keeps its task when the owner sends a follow-up message.** Any ordinary prompt typed while a Sol task was open started a fresh route task. The Sol edit gate then let source edits through without plan approval, the Stop gate stopped asking for Sol approvals, and `sol-review.mjs plan` failed with `task-mismatch`, so the command looked interrupted. The router now continues the open Sol task for this session until the task is cancelled or its final review is ĐẠT. A new `/ukit:sol-review` still starts its own task. Test: tests/hooks/solReviewBinding.test.js ("an ordinary owner follow-up prompt keeps the open Sol task"), which fails on 3.5.33, plus the cancel and ĐẠT release cases.

## 3.5.33 - 2026-11-28

- **`/ukit:sol-review` keeps its task after the first file write.** When the goal sounded read-only (for example "kiểm tra tính năng tư vấn"), the router parked the previous implementation contract. The next Write restored it, swapped the session route back to the old task, and `sol-review.mjs plan` failed with `task-mismatch`; the source edit gate was also off for the Sol task. A sol-review command now drops the parked contract because it starts its own task. Test: tests/hooks/solReviewBinding.test.js ("read-only-sounding goal keeps the Sol task across a later Write"), which fails on 3.5.32.

## 3.5.32 - 2026-11-28

- **`/ukit:sol-review` now always binds to the task (E1).** The skill router bound the owner's activation only when it committed a new route. A command that hit the no-route path (for example a short goal, or a project without matching skills) or a debounce exit left the activation pending. With the activation pending, the edit gate let source edits through without plan approval and the Stop gate demanded nothing. The router now binds on every exit to the session route the sol-review gate reads (`bindSolReview` reads the route back from the session sidecar). Tests: tests/hooks/solReviewBinding.test.js (no-route, repeated command, normal route, real PreToolUse deny/allow, Stop obligations, non-sol prompt untouched); 4 of the 6 fail on 3.5.31.
- **Sol reviews and advises only the right session and task.**
  - `advise` shows and obeys STOP only from this session's journaled prompts. The old fallback to the mission's latest prompts of any session is gone. With no host session id, no prompts, owner answers, findings or cached advice are used, and `--resolve`/`--dismiss` are refused (`session-unverified`).
  - Journal records now store a sha256 hash of the full host session id (never the raw id) and the engine (Codex captures are now journaled as `codex`, not `claude`). Sol matches prompts on that hash and engine. Older records without the hash (written before 3.5.32, when Codex captures were labelled `claude`) are never sent to Sol and their STOP is not obeyed; the bundle says that earlier prompts were excluded.
  - The host id is engine-aware: `UKIT_HARNESS` (including `claude-code`) picks the engine's own id; with no harness named, conflicting ids are not trusted. Owner answers come from the Claude transcript only for a Claude caller, and only from lines naming this session.
  - TASK STATE shows restrictions, decisions and failures only when they came from this session's prompts; blockers (no source prompt) are not shown.
  - The advisor finding ledger is kept per engine (unambiguous engine+id key): an omp or Codex session that reuses a Claude session id never sees or changes its findings, and never takes the Claude route's task id. A caller that names no engine is treated as Claude. Plan/final reviews use only Claude prompts of the session. Ledgers written before 3.5.32 (e.g. by Codex via `--session`) are never read, locked or overwritten: 3.5.32 ledgers live in `advisor/v2/`.
  - The router stamps the writing engine on the session route (`engine: claude|omp|codex`, from the hook payload or `UKIT_HARNESS`); `/ukit:sol-review` binding, the gate, plan/final and the advisor never take an omp-written or unstamped (pre-3.5.32) route as the Claude session's: only a route stamped `engine: claude` with the exact session id counts; an old route is re-stamped on the next Claude prompt. A half-written route is never used, the router binds a command only to the task it published itself, and an unverified route no longer switches the plan-before-edit gate off (it falls back to the bound Sol task). An activation the router could not bind keeps source edits blocked until the command is retyped or the mode is cancelled. Plan/final say when only pre-upgrade prompts exist instead of silently dropping the goal.
  - When two `/ukit:sol-review` commands overlap, the router binds only the activation whose goal matches its own command; it no longer takes the newer command's pending activation.
  - `plan`/`final` refuse an unbound (`not-bound`) task, and refuse a task the session no longer routes (`task-mismatch`).
  - The CLI refuses a `--session` that is not the host session id (`session-mismatch`) and defaults to the host id.
  - Session ids that sanitize to the same file name get distinct state files (hash suffix), and a state stored for another id is ignored; a concurrent second bind can no longer erase a bound task.
  - An empty `/ukit:sol-review` on a live task keeps its approved plan and ledger (`reattachActivation`, re-reading the live task after preflight).
  - The gate blocks activation when the host gives no session id.
  - `plan`/`final` run only when the session route names exactly the active task: a missing, corrupt or foreign route sidecar returns `route-unverified`, nothing is sent to Sol. Session ids that are not lowercase-safe get hashed state file names (no collisions on case-insensitive filesystems); a journal key that is a sanitized form of the id is never attributed to the caller.
  - `plan`/`final`/`cancel` refuse to run when the host exposes no session id (`session-unverified`): a caller can no longer select another session by `--session`. A sid-less `advise` never treats the shared `default` journal bucket as its own session.
  - Tests: tests/hooks/solReviewSession.test.js, tests/hooks/solReviewEngine.test.js.
- Known, not fixed here: two sessions in ONE worktree share the diff that final review fingerprints. Use one worktree per concurrent session.
- Known, planned for 3.5.33 (not fixed here): typing the command again starts a new finding ledger instead of continuing the previous goal (E2).

## 3.5.31 - 2026-11-27

- **`/ukit:sol-review` never restricts the main-session model.** The preflight used to block any model not named `opus-5-5`, so an owner whose session ran `unic-opus` (or switched models mid-session) could not start the mode. The main model is now only recorded for display. UKit never checks, blocks or changes the owner's main session; the owner can switch models freely. Tests: tests/hooks/solReview.test.js (any model and unknown model both activate).

## 3.5.30 - 2026-11-27

Sol review convergence. Fixes a consumer session in which the plan review ran 17 rounds of PHẢN BIỆN without converging.

- **Hardening (from Sol's own cross-check).** Counter validation is strict (own-key decisions, string fields, no duplicate ids). OUT_OF_SCOPE / OPTIONAL_IMPROVEMENT on a blocker need evidence and become a DISPUTED rebuttal. Only changed counters count as fresh. ACCEPTED findings close on approval only after a material change. Itemless objections and CHƯA ĐỦ BẰNG CHỨNG leave a synthetic blocker that targeted-final never defers. The convergence prompt now covers new_evidence for a new critical. PRIMARY_DECISION requires that Sol gave no new_evidence in the same round, and a post-cap counter with evidenced rebuttals for every blocker records it without a codex call. Dedup only matches pre-existing findings and never downgrades. Concurrent same-phase runs return busy. Three consecutive reviewer failures on an unchanged key stop spawning. The material-change key includes the user goal and owner answers. Round 3: post-cap PRIMARY_DECISION needs fresh counters on the reviewed version and a still-active task; state writes take a short exclusive lock; NEEDS_EVIDENCE reopens the finding; synthetic objections bypass dedup; ACCEPTED auto-close needs a changed plan/diff (not just a goal change); counter freshness ignores whitespace.
- **Finding ledger.** Plan and final reviews now track findings with:
  - a stable id (`R-xxxxxxxx`);
  - a severity: critical, major, minor, nit or suggestion;
  - a blocking flag;
  - a lifecycle status: OPEN, ACCEPTED, DISPUTED, FIXED, VERIFIED, REJECTED, CLOSED or DEFERRED.

  The ledger is kept per task and is never reset by a plan, diff, session or task-id change.
- **Mandatory counter-review.** From round 2 on, `plan|final --counter-file <json>` must classify every open finding. The allowed decisions are ACCEPTED, PARTIALLY_ACCEPTED, REJECTED_WITH_EVIDENCE, ALREADY_RESOLVED, OUT_OF_SCOPE, OPTIONAL_IMPROVEMENT and NEEDS_EVIDENCE.
  - REJECTED_WITH_EVIDENCE, ALREADY_RESOLVED and OUT_OF_SCOPE need evidence.
  - A missing counter-review returns `counter-review-required`.
  - No new evidence and no plan/diff change returns `no-material-change`.
  - Neither case calls Sol or uses up a round.
- **Bounded rounds.** `solReview.maxRounds` (default 3) counts rounds since the last approval.
  - The rounds run in order: independent, resolution, targeted-final.
  - The outcomes are APPROVED, APPROVED_WITH_NON_BLOCKING_FINDINGS, CHANGES_REQUESTED and BLOCKED_WITH_EVIDENCE.
  - Minor, nit and suggestion findings never block.
  - A blocked cycle refuses new rounds. The Stop gate hands back to the owner (`sol-review-blocked`) instead of saying "until ĐỒNG Ý".
- **Sol accepts rebuttals.** The prompts call Sol an advisor, not the final authority, and give the evidence order for decisions.
  - Sol may withdraw, downgrade or close a finding.
  - Sol must not re-raise or rephrase a rebutted finding.
  - Sol must not move the acceptance criteria, add scope or demand perfection.
  - Sol must not object to an empty diff at the plan stage.
  - Semantic duplicates (token Jaccard) are merged or dropped.
  - A closed finding reopens only with new evidence and a material change.
- **Complete, not drip-fed.** In round 1 Sol thinks deeply and reports every real problem, missing requirement and risk in a single exhaustive pass, each with its fix. When it objects, it lists all blockers together, with what would satisfy each. It never rejects, accepts a small piece, then rejects again on something it could have raised earlier. Advisor replies give complete advice in one call. The default note budget is now 8 (cap 12), and critical items are never trimmed.
- **The main agent decides.** When Sol says the direction is wrong, the main agent must negotiate. It either corrects the work to match the user's requirements, or explains with evidence why Sol is wrong. The final call is the main agent's, in advice and in reviews alike. At the round cap, if every remaining blocker was rebutted with `REJECTED_WITH_EVIDENCE`, the outcome is `PRIMARY_DECISION`: the plan counts as approved, and each overruled id is kept on record for the owner report. Blockers the agent accepted but did not fix, or never rebutted with evidence, still end as `BLOCKED_WITH_EVIDENCE`.
- **Testing consults Sol.** Designing or writing tests is now listed as a moment to call `advise --stage testing` (missing cases, assertions that actually prove the behaviour).
- **Owner answers reach Sol.** AskUserQuestion answers are read from the Claude Code transcript. They go to plan/final reviews and the advisor as OWNER ANSWERS, with the same authority as user prompts.
- **Legacy sessions.** A session already past the cap gets exactly one adjudication round after counter-review, then a final outcome.
- **Advisor mode** stays advisory, with no review rounds.
  - Semantic duplicates are now removed.
  - Rejected findings are shown as "REJECTED by primary with evidence".
  - Additions are limited to explicit requirements, restrictions or concrete risks.
  - Proposed fixes must bring the work back to what the user asked for.

## 3.5.29 - 2026-11-26

- Sol advisor ledger lock (Windows): a transient EPERM/EBUSY/EACCES on the lockfile (delete-pending) is retried instead of refusing the call as busy; where hard links are unsupported, the stale-steal put-back recreates a racing waiter's fresh lock exclusively so two holders never overlap.

## 3.5.28 - 2026-11-26

- Sol advisor: hosts without a session id (Codex via `ukit mission capture`, omp) now ground advice in the session that journaled the latest prompt — its original request plus every later prompt — instead of the mission's last 12 prompts across sessions.
- Sol advisor ledger lock no longer fails open: a held lock refuses the call as `busy` (never two concurrent claims), a stale lock from a crashed holder is stolen atomically, and owner-STOP cancel still kills the running child when the ledger is locked.

## 3.5.27 - 2026-11-26

Sol becomes a continuous engineering advisor for the agent, not only a gate-time reviewer.

- **`sol-review.mjs advise` (same entry point, no new command, no gate).** The agent can ask Sol for an independent cross-check at any stage: understanding, planning, implementation, debugging, testing, review, completion. It works on Claude Code, Codex and omp wherever the Codex CLI is installed, through the same `codex exec --sandbox read-only` lane, alias, auth and provider.
- **Grounded in the user's own words.** Each call rebuilds context from existing UKit stores:
  - this session's prompts verbatim from the mission journal (original plus later prompts, budgeted);
  - restrictions and decisions;
  - project rules;
  - the diff;
  - files, evidence and plan supplied by the agent;
  - Sol's earlier findings.

  Every section is scanned for secrets before it is sent; direct repository access is opt-in (`advisor.repoAccess`). The new system prompt treats the agent's question as an interpretation to verify, separates confirmed findings from hypotheses, and stays quiet ("on-track") when the work is fine. It does not invent requirements or expand scope.
- **No noise, no loops.** Learned from the Oh My Pi advisor (MIT), re-implemented:
  - a deterministic emission guard that drops contentless notes;
  - a per-task finding ledger: a finding is repeated only on escalation, and `--resolve` / `--dismiss` outcomes are fed back;
  - a per-call budget for non-critical items;
  - the cached answer for an unchanged question and state, with no model call;
  - one live call per session (claimed under a lock), a per-task attempt budget that counts failed calls, a stop after 3 consecutive failures, and recursion refused.
- **Graceful failure.** Timeout, quota, auth, an unavailable model, the context limit, a connection error, a missing CLI and malformed output each return `failed` with a redacted reason, never approval. Owner STOP refuses a new call and cancels a running one, and late advice is discarded.
- **`/ukit:sol-review` plan/final reviews now include the user's prompts** and judge against them.
- **Agents are told when to call Sol.** A new always-loaded rule section "Sol Advisor (cross-check)" is added, plus one router line per non-trivial prompt. Simple tasks and formality calls are excluded.
- Config: `solReview.advisor` (`enabled`, `timeoutMs`, `maxCallsPerTask`, `maxNotes`, `repoAccess`, `effort`).

## 3.5.26 - 2026-11-26

Test engineering standard: tests are designed for how they will run, in every engine.

- **New always-loaded rule TEST-02 (Claude Code, Codex, omp).** Any task that adds or changes tests plans them first: category, expected case count including parametrize expansion, focused files within the per-file budget (unit 40 · integration 20 · app-heavy 10 · e2e 10), fixture scope and teardown, and data isolation set before app import. Agents then follow `testing-quality` and check `test-batches.mjs audit --changed`. Coverage is never dropped to meet a budget.
- **Playbooks, review and planning carry it.** The small-feature, feature-implementation and bug-fix playbooks gain a short Tests paragraph (step lists unchanged). `code-review` adds sustainability checks (cheaper test type, repeated setup, parallelism used to hide cost). The handoff planner's test plan now includes the test layout.
- **`test-batches.mjs` reports oversized files.** `plan`/`run` list files whose collected count (parametrize expanded) is over the category budget, biggest first, with project exceptions. This is a report only; legacy tests are never rewritten.
- **`--split-oversized` (pytest).** Runs a legacy oversized file as bounded node-id chunks in fresh processes. The plan is verified so every id lands in exactly one batch. Off by default.
- **Infrastructure failures are classified, never counted as test failures or PASS.** Dead batches are reported in `infraFailures` as timeout, SIGKILL/137 (resource exhaustion suspected), another signal, no report, runner crash or spawn error. The signal hidden by the `/usr/bin/time` wrapper is recovered. A single-file batch that is killed carries a note that smaller batches cannot fix it.
- Behavioural scenarios run against real pytest: 10,000 synthetic app tests accounted across 20 batches with guarded data untouched, a 250-case legacy file split without edits, and a SIGKILLed batch reported INCOMPLETE with lost ids. A fresh consumer install is checked for the rule, tools, routing and a working runner.

## 3.5.25 - 2026-11-26

- **New `/ukit:sol-review <goal>` (Claude Code).** The Opus 5.5 main session orchestrates, the Sonnet `feature-implementer` implements, and Sol reviews read-only via `codex exec --model unic-sol --sandbox read-only --output-schema` (alias configurable as `solReview.reviewerModel`; effort `high`, or the actual supported effort is recorded).
  - Plan review (`ĐỒNG Ý` / `PHẢN BIỆN`) is bound to the exact plan text. Source edits are denied until it agrees.
  - Final review (`ĐẠT` / `CẦN SỬA` / `CHƯA ĐỦ BẰNG CHỨNG`) covers staged, unstaged and new files and is bound to the content fingerprint. The Stop gate requires it on top of the existing evidence gate; any later diff change invalidates it. The gate WAITs while a review job runs and hands back after the existing continuation limit.
  - Only an owner-typed slash command activates the mode; quotes, tool output and subagent output never do. The preflight (Codex CLI, login, alias, gateway probe, Opus 5.5 main model) runs before any state write and blocks with a specific message. Each CLI step runs asynchronously with its own kill timer (28s worst case, inside the gate's 30s chain-step deadline), so a hung CLI or gateway blocks instead of leaving the mode half-active.
  - Reviewer failures are never approval. Malformed, late or stale verdicts are rejected. Owner STOP cancels the session's jobs. State is per worktree/session/task, so it survives compact and two sessions stay independent. Secrets are redacted from logs, and sensitive files (`.env*`, keys, credentials, tracked or new) are withheld from the reviewer.
- **`ukit install` installs the official Codex plugin for Claude Code** (`codex@openai-codex`, marketplace `openai/codex-plugin-cc`, `--scope local`). It is idempotent, repairs a half-done install, keeps a user's existing version/scope/disable, skips when `claude` is missing, and reports failures without failing the install. It never touches Codex auth, the gateway or the plugin's review gate. Opt out with `UKIT_CODEX_PLUGIN=off` or `solReview.plugin.autoInstall=false`; dry-run never installs.
- The plugin's proactive `codex-rescue` subagent is held back unless the owner's latest prompt is a `/codex:` command; native `/codex:*` commands are unchanged.

## 3.5.24 - 2026-11-24

- **A bare approval no longer links the live task.** A message made only of approval words and pronouns ("ok", "ừ", "vâng ạ", "ok nhé") may be answering a proposal of new scope, so it now keeps strict ownership (no predecessor link, previous evidence rejected) instead of adopting the running task's evidence. The check covers the whole message, so an approval followed by thanks or waiting content ("ok, cảm ơn nhé, team đang chờ") still links as in 3.5.23.

## 3.5.23 - 2026-11-24

Field fix: Stop gate `ledger-task-ownership-mismatch` after UKit itself switched the task id.

- **An owner message with no new order keeps the work's evidence.** A question or acknowledgement sent while work is in flight ("bug gì của ukit đó", "ok cảm ơn, team đang chờ", "sao lâu vậy") still gets its own task id, but now records a single-hop predecessor link to the task that owns the live ledger. The Stop gate adopts that task's still-current evidence instead of demanding the same edit and verification again. Linking needs every sentence to positively match one shape over closed vocabularies: pure acknowledgement/waiting wording ("ok cảm ơn nhé, team đang chờ"), a real question with no request word ("bug gì của ukit đó", "đã xong chưa", "why is the gate blocking?"), or a third-party report ("team báo về cho tôi"). Any other word, digit or path, an acknowledgement followed by an order ("ok, now switch to pnpm"), a suggestion ("why not drop the cache?", "how about a gate for this hook?"), an elliptical order ("báo cho team nhé", "cho xong vậy"), an order sentence next to a question ("the gate for this hook. why?"), an indefinite pronoun mistaken for a question ("báo cho ai đó", "cho xong cái gì đó"), an urging particle ("báo cho team nào"), a bare approval ("yes") or a bare complaint ("still failing") keeps strict ownership: no link, previous evidence rejected. Adoption still goes through the existing predecessor reconciliation (a stale verdict adopts nothing; operation proofs never carry). Applies to Claude Code and omp (shared router hook); Codex has no prompt hook and is unchanged.
- **Diagnostics stop calling adopted evidence foreign.** `rejected=ledger-task-ownership-mismatch` is no longer printed when the ledger was legitimately adopted from a linked predecessor.

## 3.5.22 - 2026-11-21

Field-telemetry round 8.

- **Loops and tests before the runner no longer mask it (R8-1).** `for f in a b; do cp ...; done; yarn vitest run t.js` and `[ -d node_modules ] && yarn vitest run t.js` are proven: the runner's status is the command's status. Masking is kept when the runner sits inside the loop or a later segment (`| tail`) masks it, and that segment is named as the masker.
- **Suggested rerun never turns a pass into a failure (R8-2).** `set -o pipefail; runner | ...` is suggested only when every consumer always exits 0 (tail, head, cut, sed, wc, cat, tee, sort, uniq); for `grep` and anything else the bare runner is suggested.
- **Read-only turns are not blocked by the mission gate (R8-3).** The completion gate's read-only release (`no-mutation-order` and similar) now reaches the mission gate, and a latest user prompt classified as a question makes it advise instead of block, so the loop-breaker no longer escalates on question turns.
- **"đã fix rồi chứ / phải không" are questions (R8-4).** A clause with an accented tail particle is a question unless some clause starts with an imperative; "Fix lỗi đăng nhập đi chứ" and "tạo file config đi hả" stay orders.
- **Folding collisions fixed (R8-5).** cảm/cấm, đúng/đừng and thấy/thay are told apart on the accented text: "cảm ơn, làm tiếp" and "kết quả cần đúng nhé" are not prohibitions, "có thấy bớt bug chưa" is a question. Fully unaccented "dung xoa file" / "cam xoa" keep reading as prohibitions (no accent to disambiguate); "cam on" does not.
- **Pure prohibitions are restrictions only (R8-6).** A pure prohibition ("đừng sửa file config") mints no task or acceptance criterion and is excluded from the mission gate's live set and `isComplete`, so the gate no longer demands evidence for it forever. Constraint-phrased orders ("you must implement login", "phải thêm nút") and prohibitions that also carry an order ("never use var, rewrite utils.js", "don't forget to add tests") stay work with a task: a prohibition is pure only when every clause is itself a prohibition, so "do not delete files, then refactor auth" keeps its task whatever the order verb; contrast/sequence connectors (but, however, instead, afterwards, nhưng, tuy nhiên, sau khi) also separate clauses, and "do not …" is no longer read as a question.
- **Older-version requirements are re-checked on load (R8-7).** `loadGraph` and the mission gate re-run the current classifier on live requirements; those now a question or pure prohibition stop counting; work orders are never cancelled and their open tasks are cancelled (history kept). Idempotent, never throws.

## 3.5.21 - 2026-11-21

Field-telemetry round 7 (transcripts since 3.5.19).

- **Vietnamese tail-particle questions are questions (R7-1).** Clauses ending in "chứ", "hả", "à", "vậy" or "phải không" ("việc cải tiến bộ test cũng đã hoàn thành rồi chứ") are classified as questions, so they no longer become mission requirements that block stops until the no-progress release. Matching runs on the accented text, so "chủ", "hạ" and English "add a" do not misfire.
- **Background log wrapper proves its status (R7-2).** A background verification launched as `<runner> > FILE 2>&1; echo EXIT=$? >> FILE` is proven from FILE's final `EXIT=<n>` line (regular file only, last 4 KB) once the host footer reports completion. When it stays unproven, the stop gate now says to Read that log line instead of rerunning the whole gate.
- **No bug-fix floor on read-only turns (R7-3).** A READ_ONLY contract never demands repro-before/repro-after/root-cause, and a standing instruction such as "fix bug trong quá trình code và test" no longer selects the bug-fix playbook unless the prompt also reports a concrete defect. The standing clause must end at a clause boundary with a policy-shaped object (code/test/development/…), so "fix bugs during login: crash on submit" or "fix bug while login fails" still select bug-fix.

## 3.5.20 - 2026-11-21

Field-telemetry fix round 6 (live session + field data since 3.5.19).

- **Stop gates honour background waits (R6-1).** When the completion gate releases a Stop because a background job or subagent is still running (WAIT), the mission gate no longer blocks that Stop. The WAIT now travels through the stop coordinator (`outcome: waiting`, `waitingOn`), and the mission gate releases it with a note that it is not completion.
- **Status questions are not requirements (R6-2).** Progress checks such as "đã xong tới đâu rồi", "vậy là xong chưa", "còn lỗi không", "…rồi sao", "sao vẫn chưa …" and "is it done yet" are classified as questions, so they no longer become mission requirements that need acceptance evidence. Work requests ("sửa lỗi login đi", "thêm nút export CSV") are unchanged, and a status check appended to a work clause ("thêm nút export, chạy test chưa", "sửa login rồi chạy test chưa") keeps the work requirement.
- **Old pauses no longer release every later stop (R6-7).** The stop coordinator used to scan past newer owner turns that were not control phrases. One "dừng đi" therefore released 83 later stops in one BAGuide session over 17 hours. Now a later owner work request (short or long) supersedes an older pause/cancel. A read-only question asked during a pause ("health check: is everything ok?") keeps the pause, and peer-envelope text is still skipped. Ref: anthropics/claude-code#101528.
- **Same-command temp cleanup is allowed (R6-4).** A recursive delete of `"$P"` is no longer blocked when `P` was assigned from `mktemp -d` in an earlier segment of the same command, quoted, and never reassigned; the exemption also requires every other segment to start with an allow-listed command that cannot assign shell variables, and no substitution, arithmetic, grouping, `eval` or `printf` anywhere in the command. Every other recursive delete of a variable stays blocked.
- **Ranked multi-section reports pass through uncompressed (R6-10).** Output compression recognises `N.` rank prefixes and sections whose numbering restarts. The field-telemetry report no longer comes back reordered.
- **Field audit tools (R6-3, R6-5).** `field-telemetry` normalises job/task/agent ids, so one class no longer splits per id. `--since` accepts `YYYY-MM-DDTHH:MM[:SS][Z]` for post-release windows; `field-replay` uses the same cutoff.
- R6-6 (batch planner per-file history) was checked against data: after 3.5.19, all 798/798 files have measured durations, so no code change was needed.

## 3.5.19 - 2026-11-21

Field-telemetry fix round 5 and faster batched test runs.

- **Secret guard false positives (R5-1..R5-4).**
  - `grep -o 'KEY=' .env` (a literal key name, optionally `^`-anchored) is allowed: it can only print that literal. Every grep option is validated, including ones after the pattern (`-e`/`-f`/`-P`).
  - Pipes that try to strip values (`| cut -d= -f1`, `| sed 's/=.*//'`, with or without `-s`/`-n …p`) and regexp classes (`grep -oE '^[A-Z_]*='`) stay blocked. Independent review showed continuation lines of a multi-line value (PEM/base64) carry `=` padding, so these forms can print value text.
  - Inside `$()` nothing new is exempt: digest/metadata verbs (`shasum`, `stat`, `wc`) and `ssh -i KEY` stay blocked on secret files because they echo the filename (`ssh -v … 2>&1`), which an outer `cat $(…)` would read. `wc --files0-from=FILE` is now classified too.
  - Anything that could still print a value stays blocked: an intermediate `tee`, other sed scripts, `cut -f2`, and name producers such as `cat $(echo .env)`.
- **Loop-breaker (R5-5).** A commit (git HEAD change) now counts as progress. The refused-stop count and its grammar are correct ("1 consecutive time").
- **Shell watch (R5-8).** Never reports or kills a shell owned by another live Claude Code, Codex or omp session.
- **Field audit tools (R5-6, R5-7).**
  - `field-telemetry --json` no longer truncates large output on a pipe.
  - `--sample-chars N` controls the sample length for field-telemetry and field-replay.
- **Release core batches (R5-9).** An empty batch or a missing listed file fails before vitest starts.
- **Faster full-suite batches.** `test-batches.mjs` gains a `workers` setting (`--workers N` or `.ukit/storage/test-batches.json`). The default of 1 keeps the old serial behaviour, so projects that leave it unset are unaffected.
  - With N>1, each fresh batch process runs up to N files at once (`vitest --maxWorkers`, `jest --maxWorkers`). Batches stay sequential, and every file still runs.
  - Case and file budgets scale per worker, and memory is predicted from the top N peaks.
  - Per-file durations from every report feed longest-first balancing, so one slow file no longer leaves a long tail.
  - Maintainers set `workers` locally (this file is not shipped); the 30.0 → 16.8 min figure used 3 workers.
  - No test was removed or skipped, and the verdict rules are unchanged.

## 3.5.18 - 2026-11-21

- **Auto-compaction fix:** context budget sized to the real ~200k route window (hard cap 185k, host auto-compact 148k; was 250k/235k/188k). The context guard measures from the API-reported usage of the newest assistant turn and ignores transcript-only hook attachments (previously ~3x overcount). The over-cap advisory no longer says "keep working"; it says to stop stacking new work, defer to disk, and add one trailing /compact note.
- **Post-compaction resume:** PreCompact now writes the resume intent (goal, contract, unmet evidence, next step, git). SessionStart(compact) re-injects reinject-context plus a POST-COMPACTION RESUME block (Claude Code; omp via session_compact, once). Same-session restore ignores the old 30-minute TTL (24h for cross-session). Handoff/guard texts no longer end runs by asking for /compact or a fresh session.
- **Shell watch:** a new UserPromptSubmit step (Claude Code + omp; instruction rule for Codex) flags hung shells and stalled background tasks on every prompt with an ACTION directive to kill them and finish the work. It auto-kills only self-matching `until/while … pgrep -f` loops (logged). Config: `shellWatch`.
- **Owner context tiers, always auto-compact:** UKit-owned, model-independent tiers `compact.bestTokens/okTokens/mandatoryTokens/stopTokens` (100k/150k/200k/250k; legacy `tokenThreshold`/`hardCapTokens` map to best/stop). Claude Code auto-compact window 180k, omp `compaction.thresholdTokens` 170k, optional `compact.gatewayLimitTokens` caps the window below a gateway's real limit. At ≥250k only persist writes (docs/STATUS/WORKLOG/TASKS, AI_HANDOFF, .ukit) are allowed; below that the guard is advisory. Never asks the user to /compact.
- **Mission continuity (advisor #1):** durable, redacted prompt journal and mission task graph (`runtime/mission/`): requirements, tasks, ACs, supersede/extend relations, drift detection, working memory, typed checkpoints (last 5), selective recall (index → detail → raw) and a ≤6000-char restore with branch/HEAD reconcile and per-session dedupe. Wired on UserPromptSubmit, PostToolUse(TodoWrite/TaskCreate/TaskUpdate), PreCompact and SessionStart(compact|resume) for Claude Code and omp; Codex uses `ukit mission capture|restore|recall|status|detail|checkpoint`. A mission gate in the Stop coordinator continues only while READY or unverified work remains (only verification evidence closes an AC; owner STOP wins; bounded repeats; fail-open). Pressure bands 30/40/50/60% are advisory only.
- **Emergency context rescue (advisor #2):** StopFailure and PostCompact listeners classify API failures (incl. gateway-rewritten context-limit 400s), keep a fenced recovery state with breaker, rebuild the mission offline from disk (no model call; only VERIFIED counts as done) into a ≤6000-char bundle re-injected once on the next session, and — only for free-run/vibecode/unattended — start one detached `claude -p` rollover per epoch. omp: `ctx.compact()` once on failed auto-compaction (feature-detected). `ukit rescue status|rebuild|resume|reset-breaker`. Aggregate per-prompt hook injection capped at 4000 chars (ACTION/STOP/BLOCKED/WAITING ON YOU/PROJECT_IMPORTANT never trimmed). 13 observability events.
- **Shell watch:** an interrupted subagent is no longer reported as a hung task.

## 3.5.17 - 2026-11-21

- **Full test suites run in memory-safe batches.** A new always-on rule (TEST-01) tells the agent to run the whole suite, or any run beyond a few targeted files, with `node .claude/ukit/index/test-batches.mjs run`: sequential fresh-process batches, every file runs, and only a `PASS` verdict counts as green. Targeted 1-3 file runs still use the bare runner. Applies to Claude Code, Codex and omp.
- **Batch runs count as verification evidence.** `test-batches.mjs run` (default mode included) is recognised as a test run by the Stop gate; `plan`, `audit` and `detect-leaks` are not.
- **The release verifier runs its core suite in four bounded batches.** The single core phase had outgrown its fixed 600 s budget. It is now split into "Core test suite (batch 1/4)" through "(batch 4/4)". The file list comes from `vitest list` at run time and is dealt deterministically, with heavy files spread across batches. A batch fails if the batches together do not cover every file. No timeout was relaxed, and 3.5.16, which was never published, ships inside this release.
- **Delegation guidance mentions the batch runner.** The orchestrator brief and the delegation-gate message now point to `test-batches.mjs run` for full-suite verification.

## 3.5.16 - 2026-11-21

Field-telemetry fix round 4.

- **Projects without a test command can finish (#7, #13).** The Stop gate only accepted a test-runner verdict, so a project with no declared tests (9Router: no package.json; checks were `node --check`) could never satisfy "verification-evidence" and got "check-only does not satisfy this lane" in a loop. When the project declares no test surface — no non-default `test`/`test:*` script, no pytest/go/cargo/gradle/maven/phpunit/mix/Gemfile marker, no `test:` Makefile target, no `tests/`, `test/`, `__tests__/` or `spec/` directory — a current passing check-only verdict now counts. Any declared test surface keeps the strict requirement.
- **Telemetry logs stop growing without bound (#8).** `decisions.tsv` (13 MB in one project) and `cache/route-audit.segments.jsonl` (12.5 MB) now rotate at 4 MiB to a single `.1` generation, and the diagnostics read both. Per-session `cache/route-state/*.json` files (1,513 in one project) are swept by the existing bounded ledger sweep: older than 30 days, or past 400 files when idle for more than 24 h. A live session's state is never evicted.
- **Skill descriptions say when to use them (#15).** Ten skills (backend-api, delivery, docs-manager, duraone, file-organizer, frontend, frontend-vue, pdf-processing, postgres, webapp-testing) had descriptions that named a topic but not a trigger; each now carries a "Use when…" clause.

## 3.5.15 - 2026-11-21

Field-telemetry fix round 3.

- **Semantic contract mismatch no longer blocks Stop (#6).** The gate re-derived a task's contract from its first prompt and blocked when it differed from the stored one (≈390 field blocks: BAGuide 281, UKit 101, AI-Gateway 9). The router legitimately grows the stored contract during a task (carried evidence, publication and verification flags, mode churn), so a mismatch is not proof of a contradiction. Stop now evaluates the stored contract (no accumulated obligation is dropped), records the diagnostic, and shows a one-line note once per task.
- **task-watchdog accepts large payloads (#9).** It staged stdin with a 64 KiB cap while every other hook uses 2 MiB, so long Stop messages and big tool outputs were reported as "truncated or stalled during stdin staging". The cap now matches; real truncation still fails open.
- **Route state is recovered at Stop (#14).** When the session sidecar is missing and the shared route file is unstamped or stamped by another session but carries this session's task id, the gate adopts it instead of reporting "route state … was lost".
- **Playbook notes stop crying wolf (#17).** The trace was rebuilt from a 24-receipt window, so in long runs the early Read/Edit/test receipts fell out and `analog-search`/`verify` flipped back to "missing" (228 + 56 field notes). Completed steps now persist across the window, and the note is shown once per task.
- **Release fingerprint ignores hook-written memory notes.** `docs/memory/topics/*.md` are regenerated by edit hooks and are not package content; they changed the candidate fingerprint mid-gate and made the publish guard refuse. They are now excluded like other runtime outputs.
- Root `.omp/config.yml` comment synced with the template (worktree preflight parity).

## 3.5.14 - 2026-11-20

Field-telemetry fix round 1. Source: Claude Code transcripts and `.ukit/storage/` of every consumer project (BAGuide, CKit, 4vn, XoonCube, UnicDB, …). New offline tools measure each class before and after a fix: `scripts/audit/field-telemetry.mjs` clusters hook messages and latency, and `scripts/audit/field-replay.mjs` re-runs historical hook inputs through the current hooks.

- **Context pressure no longer stops the run to ask for /compact.** The soft and hard context advisories (`compact-threshold.mjs`, `context-window-guard.sh`) told the model to make "gõ /compact ngay" the first line of its reply. The model then ended its turn and waited for the user. They now say: keep working, persist progress to docs/STATUS.md, delegate broad reads, and let the host auto-compact. The hard-cap gate, which really refuses tools, still tells the user to compact.
- **`release:verify` no longer crashes on an untracked nested repo.** `git ls-files --others` lists a test's temp project with its own `.git` as `dir/`, and `candidateFingerprint` threw `Unsupported candidate entry`. That made the release gate flaky while other suites were running. Such entries are now dropped before hashing, so a temp repo appearing mid-run neither crashes the gate nor drifts the candidate.
- **Sensitive-data guard false positives, round 2 (#4b).** Count-only and list-only greps are allowed: `grep -c/-q/-l` on `.env`, `env | grep -c`, and grep pattern operands inside `$()`. A `jq .env.X` path is labelled as a JSON credential read and blocks only credential-named fields. Placeholder fixture keys (`sk-claude-secret-…`, canary or sequential bodies) no longer trip the token scan; random-looking keys still block. Replay since 11-14: 29 → 22 blocks, and the 22 left are real dumps. Ref: gitleaks allowlist stopwords.
- **Stop gate waits for background subagents (#1).** 149 of 487 Stop blocks fired while a Claude Code background agent (`Agent` → `async_launched`) was still running. The gate demanded edits or verification the parent could not produce yet. The agent is now read from the host transcript and gets the same bounded WAIT as a background shell job:
  - one release per agent id;
  - no continuation budget spent and no edit demand;
  - after its `<task-notification>` arrives, the normal gate applies again.
  - On omp and Codex the transcript has no such shape, so nothing changes there.
- **Re-entered stop no longer re-blocks on an evaluator failure (#2).** The first evaluator failure, timeout or hook-deadline overrun still blocks fail-closed. A repeat on a re-entered Stop (`stop_hook_active`) is released with a visible "released WITHOUT verification" advisory, with outcome blocked and never complete. Claude Code's default for a failed hook is non-blocking; a second block only wastes a turn.
- **Printed runner status is accepted as exit proof (#3).** These shapes were the main source of "unproven" storms:
  - `runner > log 2>&1; echo "exit=$?"`
  - `runner | tail; echo "exit=${PIPESTATUS[0]}"` (bash), or `${pipestatus[1]}` (zsh)

  They now count only when all of the following hold:
  - the echo comes immediately after the only runner in the command;
  - the status variable names the runner's own stage;
  - the last stdout line exactly matches the echo with a number.

  Anything else stays unproven, and a printed non-zero status is a real failure. The approach follows OpenHands and SWE-ReX, which echo `$?` after every command.
- **sensitive-data-guard false positives (#4).** These were blocked before and are allowed now:
  - grep/rg pattern operands (`grep "process\.env"`) are no longer treated as files;
  - quoted separators (`grep -E "release|history"`) no longer split the command;
  - quoted-heredoc bodies are treated as literal text.

  Real secret reads are still denied: `-f`/`--file=`, unquoted heredoc substitutions, and `.env` operands.
- **No "ownership UNKNOWN" advisory beside a closed run cursor (#5).** About 2,500 advisories came from `Phase: done` cursors.
- **Safe Patch stops talking on success (#16, #10).** The `[ukit-safe-patch] OK: …` systemMessage appeared after every clean edit (798 field messages) and is now silent, since a hook that succeeds should exit 0 with no output. Edits to OS temp scratch files (`/tmp`, `/private/tmp`, `os.tmpdir()`, `$TMPDIR`) no longer raise "out-of-project edit target" (157 messages). Other out-of-project targets are still reported, and a project that itself lives under a temp dir gets no exemption.
- **Output compression keeps ranked tables intact (#11).** A count-sorted table is now passed through raw, up to 6k tokens. Before, the line picker reordered such a table and dropped its middle. rtk-ai/rtk#582 reports the same lesson.

## 3.5.13 - 2026-11-20

Memory-safe test design and execution. A field Python/Sanic backend (~790 files, ~10k tests) grew one pytest process to ~5 GB RSS and swapped for hours; adding pytest-xdist workers made it worse. The cause was a per-test leak in app fixtures, not runner speed. UKit now helps agents write tests that do not leak and run large suites without swapping. No new command: the skills route to the runner. This release also ships the 3.5.12 Stop-gate fix, which reached git and GitHub but not npm.

- **Full-suite runner `.claude/ukit/index/test-batches.mjs`** (Node builtins only; pytest, vitest and jest adapters in `test-batches-adapters.mjs`, with a documented adapter contract for other frameworks).
  - `run` discovers tests natively (pytest `--collect-only`, `vitest list`, `jest --listTests`) and writes a deterministic manifest. It then runs whole-file batches one at a time, each in a fresh process (`--batch-files`, `--batch-size` cases).
  - Every file runs. RAM thresholds only flag heavy batches. When free memory is critically low, it waits a bounded time and then stops as INCOMPLETE.
  - Verdicts: PASS 0, FAIL 1, INCOMPLETE 2 (crash, timeout, collection error, unaccounted ids, deferred batches), UNSAFE 3 (a `--guard` real-data path changed). Only PASS satisfies a release gate.
  - Each batch records a log, duration, ms/test and peak RSS (`/usr/bin/time`: bytes on macOS, KiB on Linux; pytest `ru_maxrss` fallback; unknown is never 0). A multi-file batch peak is never attributed to one file; measured-heavy files run solo in later plans.
  - Leftover child processes are reaped. Temp dirs and the injected plugin are removed, and only the newest 5 runs are kept.
- **Other modes.**
  - `plan` shows the inventory and batches without running anything.
  - `audit [--changed]` checks case budgets, including parametrize expansion (unit 40 · integration 20 · app-heavy 10 · e2e 10 per file, configurable in `.ukit/storage/test-batches.json`). It also flags fixtures without teardown, app-per-test registries, real data paths and timer leaks. These are errors only on new files; legacy files are reported, never rewritten.
  - `detect-leaks --file` reports in-process RSS/heap growth, and `--resource-warnings` turns on pytest `-W error::ResourceWarning`.
- **Skills and agents.**
  - testing-quality gains "Writing Memory-Safe Tests" and "Memory-Safe Full Suite", plus a `memory-safe-tests.md` reference covering layout planning, fixture lifecycle, test data safety, leak diagnosis and cleanup. The skill now installs as a directory.
  - code-review gains test-diff rules: missing fixture teardown or per-test app registries are P1; reachable real data is P0/P1; skipping tests to save RAM is P1.
  - The Claude and omp `code-reviewer` and `feature-implementer` agents carry the same rules.
- **Memory.** A seed-once `docs/memory/testing.md` (never overwritten; added to existing projects by `ukit update`) lets `ukit memory recall` surface these patterns on test tasks.
- Discovery failures name a missing local framework install instead of a bare npx error.

## 3.5.12 - 2026-11-20

The Stop gate blocked every stop on a heavily loaded machine. On a field host with load average 22-40, starting any process took about 500ms. The completion evaluator's 6 git calls therefore took about 6s, against a fixed 3s slice. Every Stop was reported as "evaluator could not finish" until the breaker released it after 7 tries. No new command.

- **Evaluator slice scales with the deadline.** `resolveLedgerBudgetMs` now gives the evaluator `deadline - 3000ms` (at least 3000ms, at most 8000ms), so the shipped deadline gives 7000ms. Short deadlines keep their old slices.
- **Longer Stop wrapper deadline.** `completion-gate.sh` arms 10000ms (was 5000ms); the chain-runner slot is `:16` (was `:12`), and the host Stop timeout is 26s (was 22s) so it keeps the 10s margin over the chain. omp is unaffected: its bridge runs the evaluator in-process with no time slice.
- Still fail-closed: a real overrun still blocks and still feeds the same breaker.

## 3.5.11 - 2026-11-19

Hotfix for 3.5.10 output compression. Since 3.5.10 the summary replaces the Bash output on Claude Code, and the replacement also hit commands whose output *is* the content: `sed -n 25,120p file` returned ten mangled lines instead of the code, and chained status commands (`node -p …; npm view …; git status`) lost whole sections.

- **Content reads pass through raw.** `cat`, `sed`, `head`, `tail`, `nl`, `bat`, `less`, `more`, `jq`, `diff`, `awk`, `cut`, `git show`/`diff`/`blame`/`cat-file` and `git log -p` are never summarized. Listing-only `git diff --stat`/`--name-only` still compress.
- **Bounded and chained commands pass through raw.** A pipeline that already ends in `head`/`tail`/`sed`, or several commands chained with `;`/`&&`/`||` (a leading `cd …` is ignored), keeps its full output.
- Test runs, builds, installs, searches and long listings compress exactly as in 3.5.10.

## 3.5.10 - 2026-11-19

Sessions compacted after two or three prompts. Three causes, all fixed at the source; no new command. No host was run live; the checks are unit, parity and hook-process tests.

- **Claude Code now knows the real context window.** Gateway aliases such as `unic-opus` are unknown to Claude Code, which then assumes 200k and compacts around 167k. `compact.contextWindowTokens` (default 250000) renders `CLAUDE_CODE_MAX_CONTEXT_TOKENS`, and `CLAUDE_CODE_AUTO_COMPACT_WINDOW` is `0.8 × hardCapTokens` = 188000. omp keeps `compaction.thresholdTokens` from the same budget.
- **One budget, consistent defaults.** `tokenThreshold` 115000, `hardCapTokens` 235000, both below the declared window. A hard cap above the window (old installs carried 500000) is clamped to the window at runtime, so teams that never edit their config get the new limits after `ukit update`.
- **Output compression really replaces the output.** The PostToolUse hook used to add its summary next to the full Bash output, so nothing was saved. On Claude Code it now returns `hookSpecificOutput.updatedToolOutput` with the summary, only when the full output was written to a tee log the summary points to. omp and Codex keep plain-text output.
- Stale tracked `.omp/RULES.md` re-rendered (worktree preflight tests).

## 3.5.9 - 2026-11-18

Playbooks now reach the agent. A telemetry review of 164 Claude Code sessions (1,426 unique prompts) found the playbook feature had no effect: only 9% of prompts got a playbook, 79% were dropped as ambiguous (for example bug-fix + release), and no session ever opened a playbook file, because the prompt hook never printed one and route-task pointed at a relative path that does not exist in projects. No new command was added; the change is in what the existing hooks and instructions deliver. No host was run live; the checks are unit, parity and hook-process tests.

- **The playbook text is injected with the route.** On a prompt turn the Claude Code / omp router prints the matched playbook body (frontmatter stripped, capped at 2,400 characters with a pointer to the full file) inside `<ukit-playbook id="…">`, with the instruction to copy its numbered steps as the first todos, keep skipped steps as `skip: <reason>` / `n/a: <reason>`, and end with its Reply contract. `route-task.mjs` (Codex and print consumers) prints the same block and drops the duplicate workflow lines when it does.
- **Ambiguous prompts get candidates instead of nothing.** When two or more playbooks match, the router lists up to four candidates and the absolute `~/.ukit/playbooks/<id>.md` path to read after picking by primary intent.
- **The intent → playbook map is part of the always-loaded instructions.** CLAUDE.md and AGENTS.md gain a "Playbooks (automatic — no command)" section; omp's RULES.md gains the same rule in one line. Plain continuations and trivial edits still need no playbook; `/ukit:handoff-*` commands keep their own phases.
- **Handoff executors use playbooks too.** `/ukit:handoff-implement` and `/ukit:handoff-fullstack` executor briefs tell defect, performance and migration tasks to copy the matching playbook steps; the brief still wins on commits, TDD and the report shape.
- **Route audit rows record why no playbook was chosen** (`playbookReason`, `playbookCandidates`) so the hit rate can be re-measured.
- **Questions no longer get a build playbook.** A Vietnamese question whose clause ends in "vậy." or "không," (for example "học hỏi gì thêm từ pstack vậy. apply có tốt hơn không, …") routed to small-feature and then the Stop gate asked for edits; it now routes investigation. "thêm" counts as the order "add" only when it leads its clause ("thêm nút Save…", "giúp tôi thêm…"); as "more/additional" ("tích hợp thêm ý tưởng", "thêm cũng có nghĩa là more") it no longer mints a build playbook.

Known limits: ambiguous prompts are not ranked yet; `~/.ukit/playbooks` seeds are never refreshed by `ukit update`, so older personal copies keep their older text.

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

Entries for 3.5.1 through 3.5.8 are archived in the repository at `docs/archive/CHANGELOG-3.5.1-3.5.8.md`. Entries for 3.4.76 through 3.4.85 are archived in the repository at `docs/archive/CHANGELOG-3.4.76-3.4.85.md`. Entries for 3.4.0 through 3.4.50 (except 3.4.14 and 3.4.22) are archived in the repository at `docs/archive/CHANGELOG-3.4.0-3.4.50.md`. Entries for 2.7.0 through 2.8.0 are archived in the repository at `docs/archive/CHANGELOG-2.7.0-2.8.0.md`. Entries for 2.5.1 through 2.6.11 are archived in the repository at `docs/archive/CHANGELOG-2.5.1-2.6.11.md`. Entries for 3.0.0 through 3.3.3 are archived in the repository at `docs/archive/CHANGELOG-3.0.0-3.3.3.md`. Entries for 2.1.0 through 2.2.16 (except 2.2.1) are archived in the repository at `docs/archive/CHANGELOG-2.1.0-2.2.16.md`; entries for 1.0.0 through 2.0.7 at `docs/archive/CHANGELOG-1.0.0-2.0.7.md` (neither is shipped in the npm package).
