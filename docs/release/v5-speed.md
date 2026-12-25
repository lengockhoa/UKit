# UKit v5 - measured speed vs 4.0.1 (V5-12)

Machine: Apple M4 arm64, 10 CPUs, Darwin 24.2.0, node v22.22.1. The host was shared and busy (load average 6-13 during
runs), so absolute numbers are noisy; the 4.0.1 and v5 arms were run back to back in the same conditions. 4.0.1 =
commit `7643fb23` in a detached worktree (since removed). Each long command ran once.

## Results

| Metric | 4.0.1 | v5 | Verdict |
|---|---|---|---|
| Parallel agents, n=1 wall (`vitest` mission subset, see note 1) | 5157 ms | 2967 ms | v5 faster |
| Parallel n=2 wall / slowdown | 7142 ms / 1.38x | 4908 ms / 1.65x | v5 faster absolute, scales slightly worse |
| Parallel n=4 wall / slowdown | 11277 ms / 2.19x | 9264 ms / 3.12x | same |
| Parallel per-run cost n=4 | 2819 ms | 2316 ms | v5 -18% |
| E2E lifecycle total p50 / p95 (own stages only, note 2) | 1357 / 1660 ms (4 stages) | 1525 / 1886 ms (7 stages) | v5 does 3 more stages for +168 ms |
| E2E capture hook p50 / p95 | 154.5 / 192.9 ms | 98.3 / 115.4 ms | v5 -36% |
| E2E route-task p50 / p95 | 819.6 / 1110.2 ms | 441.1 / 537.3 ms | v5 -46% |
| E2E dispatch + goal activation p50 / p95 | n/a | 482.4 / 606.7 ms | new in v5 |
| E2E background job start p50 / p95 | n/a | 72.6 / 97.4 ms | new in v5 |
| E2E background job end p50 / p95 | n/a | 115.3 / 146.9 ms | new in v5 |
| E2E Edit hook chain (9 hooks) p50 / p95 | 306.9 / 375.7 ms | 199.3 / 288.1 ms | v5 faster here, but see regression note 3 |
| E2E mission restore p50 / p95 | 114.2 / 147.4 ms | 90.1 / 112.4 ms | v5 -21% |
| Hook latency, 1 hook p50 / p95 (20 runs) | 46 / 61 ms (baseline doc: 30 / 32) | 48 / 58 ms | equal |
| Hook latency, PreToolUse Edit chain p50 / p95 | 127-178 / 140-221 ms (3 runs of 20) | 139-224 / 152-288 ms | within noise to slightly slower, note 3 |
| `vitest run tests/mission/` wall | 24.1 s (10 files, 152 tests) | 22.4 s (20 files, 281 tests) | v5 runs 85% more tests in less time |
| Recorder overhead (emit p50/p95) | 0.090 / 0.232 ms | 0.074 / 0.112 ms | v5 equal or better |
| Recorder flush p50/p95 | 0.740 / 1.936 ms | 0.396 / 0.947 ms | v5 better |
| Plain append p50 | 0.020 ms | 0.017 ms | equal |

## Commands

- Parallel agents: `node scripts/bench/parallel-agents.mjs --levels 1,2,4 --cmd "npx vitest run tests/mission/store.test.js tests/mission/plan.test.js tests/mission/journal.test.js tests/mission/hooks.test.js tests/mission/graph.test.js"` (same files exist on both versions).
- End-to-end: `node scripts/bench/e2e-completion.mjs --runs 20 [--src <repo root>] [--json]` (new; a copy of the repo's `template_project/.claude` in a disposable git fixture; one discarded warm-up run).
- Hook latency: hook-chain-runner with `sensitive-data-guard.mjs` (1 hook) and the Edit|Write chain read from the shipped `settings.json` (9 hooks), 21 spawns, first discarded (ad-hoc script, not committed).
- `npx vitest run tests/mission/`; `node scripts/bench/recorder-overhead.mjs`.

## Notes and honest caveats

1. The default parallel-agents workload (`yarn test:release-core` x 1,3,5,10) exceeds the 10-min cap, and the full
   `tests/mission/` directory at n=4 on v5 failed 4/4 because three randomized `goalFold` tests hit the 15 s test timeout
   under 4x CPU contention (they pass alone: 281/281). The final comparison therefore used a 5-file subset present on both versions. This
   measures machine contention of the test workload, not LLM wall-clock; v5 is faster at n=1 partly because those files changed
   between versions, so read the slowdown factors (1.65x vs 1.38x at n=2, 3.12x vs 2.19x at n=4) as the scaling signal: v5 scales
   slightly worse than 4.0.1 under 4-way contention.
2. The e2e benchmark measures only UKit-owned process time (hook chain, route-task, mission hooks), no LLM time. "Total"
   compares unlike stage sets (4 vs 7); like-for-like on the 4 common stages: 4.0.1 1397 ms vs v5 829 ms p50 (sum of
   capture, route, edit-chain, restore: 154.5+819.6+306.9+114.2 vs 98.3+441.1+199.3+90.1).
3. Possible regression: the 9-hook Edit chain measured v5 slower than 4.0.1 in the dedicated hook-latency script (first
   pass 224 vs 178 ms; later passes 139-168 vs 127-138 ms) yet faster in the e2e run (199 vs 307 ms). Machine load swung
   by 2x between runs, so no reliable difference can be claimed; the v5 chain has extra work (V5-19 hook trace/span identity,
   mission step) and it is the most likely cause if a real +10-20 ms remains. Not re-investigated here.
4. Dispatch with goal activation is the most expensive new stage (p50 482 ms): it activates a goal, assigns a lane and writes
   mission events under the mission lock in a fresh process. It is paid once per delegated dispatch.
5. The previous baseline doc recorded 1-hook p50 30 ms; today's host was loaded so both versions read about 46-48 ms.

## Memory recall

`tests/memory/v5Scenarios.test.js` (40 filler records, one query, temp HOME): before = no persisted BM25 index (rebuild), after = warm persisted index. Latency in-process, M4, noisy host: rebuild/cold 3.4-5.7 ms, warm 1.5-2.0 ms, fresh node process including import 12-16 ms; rankings identical across all three (asserted).
Correctness scenarios covered: moved project keeps identity (fixed in projectIdentity.js), same-name nearby copy is denied and sees nothing, a superseding record replaces the old one in recall, a forgotten record is never recalled (forget by plain `mem_` id fixed).

## Source index — two worktrees

Test: `tests/index/worktreeSnapshot.test.js` (11 cases; temp git repo + `git worktree add`, 121 small JS files, same symbol `computeTotal` with different signature and line in each worktree). Two runs on a loaded host; set `UKIT_V518_LOG=1` to print the numbers.

| Measure | Run 1 | Run 2 |
|---|---|---|
| Symbol query p50, worktree A / B | 0.14 / 0.15 ms | 0.14 / 0.14 ms |
| Incremental refresh (1 changed file) modify / rename / delete | 47.5 / 47.1 / 48.9 ms | 36.2 / 35.0 / 35.7 ms |
| Incremental refresh p50 (5 runs) | 42.8 ms | 38.3 ms |
| Full rebuild, warm cache p50 | 57.9 ms | 50.9 ms |
| Full rebuild, cold (cache dir deleted) p50 | 45.7 ms | 74.9 ms |

Findings:
- Isolation holds: each worktree keeps its own `.cache/index`; A returns line 1, B line 3 / own signature, and modify/rename/delete in A never changed B's answers.
- Incremental refresh reflects modify (symbol line moves), rename (old path gone, new path found) and delete (`removedFiles`), parsing 1 file and reusing the rest.
- Honest limit: at this size (121 tiny files) incremental is not reliably faster than a full rebuild (a first assertion `incremental <= full` failed once at 98 vs 43 ms, so the test only logs the numbers). Run-to-run noise exceeds the difference; the advantage is expected only on larger repos and was not measured here.
- No AST-aware rewriting exists. Transformations are anchor-based (`safe-patch.mjs`): a unique anchor and exactly one old-text occurrence inside the anchor window are required. Ambiguous anchor/old text and old text that no longer exists are refused with the file untouched. New optional `expectSha` (CLI `--expect-sha`, sha256 of the file bytes as read) refuses a stale snapshot, so a concurrent user edit is preserved.

## V5-04 A24 + worker comparison (2026-12-09)

Bench: `scripts/bench/v5-a24-workers.mjs` drives the real `test-batches.mjs run --framework vitest --workers N` on a disposable fixture (24 vitest files, 4 allocating 150/300 MB, 1 `it.skip`, 1 toggleable real failing case; 54 cases). Raw data: `docs/release/uve-evidence/v5-a24-workers-2026-12-09.json`. 1 host, 3 passing repeats per worker count.

| Workers | Median wall (passing) | Reported peak RSS | Failing case | Passing |
|---|---|---|---|---|
| 1 | 15.4 s (3 sequential batches) | 385 MB | FAIL, exit 1 | PASS x3, 53 passed + 1 skipped |
| 4 | 4.7 s | 389 MB | FAIL, exit 1 | PASS x3 |
| 8 | 3.3 s | 388 MB | FAIL, exit 1 | PASS x3 |

- Interruption: SIGKILL of the runner left no `summary.json` (no verdict, exit null, 2 of 3 batch dirs) so nothing can read as PASS; SIGKILL of a vitest child gave `INCOMPLETE`, exit 2, 32 of 53 passed. The runner has no resume flag; recovery is a full rerun (PASS, 15.5 s).
- Limits: measures test-execution workers in the batch scheduler, not concurrent AI subagents; swap was 0 before/after (no pressure reached); peak RSS is the scheduler-reported per-batch peak; single host/fixture, no statistical claim.

## Re-measure 2026-12-09 (5.2.17, n=1/2/4/8)

Same 5-file mission workload and command as above, `--levels 1,2,4,8`, host load 2.1 at start, 5.5 at end. Artifact:
`docs/release/evidence/v5-parallel-scaling-2026-12-09.json`.

| n | wall | slowdown | per-run cost | failures |
|---:|---:|---:|---:|---:|
| 1 | 2714 ms | 1.00x | 2714 ms | 0 |
| 2 | 4151 ms | 1.53x | 2076 ms | 0 |
| 4 | 7227 ms | 2.66x | 1807 ms | 0 |
| 8 | 13916 ms | 5.13x | 1740 ms | 1 of 8 |

n=4 scaling improved from 3.12x (5.0.x) to 2.66x, still worse than 4.0.1's 2.19x. At n=8 one of eight runs failed under
8-way contention (the bench exits 1), so n=8 is not a clean result; the failing test was not isolated in this run.

## Named test files run once (measured again on 5.2.87, 2026-12-25)

`test-batches.mjs run -- <files>` in 5.2.83 handed the whole selection to every batch, so a selection split into four batches ran four times. The fix leaves the selected paths out of the per-batch command. Compared on 24 test files of UKit itself, 5 interleaved rounds plus one round with a case made to fail. Raw samples: `docs/release/evidence/v5-b48-l5-suite-ab.json`; expectations committed before the runs: `docs/release/evidence/v5-b48-l5-suite-ab-expected.json`.

| Runner | Cases executed | Median time | Median peak memory (process tree) | Node processes |
|---|---|---|---|---|
| published | 1296 | 76984 ms | 693 MB | 355 |
| candidate | 324 | 22582 ms | 712 MB | 114 |
| candidate4 | 324 | 10489 ms | 880 MB | 111 |

- `published` is 5.2.83 from npm, `candidate` is 5.2.87 with default settings, `candidate4` is the same install with `--workers 4`. Processes were counted in a separate run. All arms gave the same result for the same 324 cases, and all three failed on exactly the case made to fail.
- On this selection four workers took 54% less time than one and 24% more memory. The default stays at one worker because it is the setting with the lower memory use; `--workers` or the project setting raises it.
- Conditions and limits (one host, one selection):
  - Both projects are clones of one commit and hold the same tests, src and template_project; only the installed UKit differs.
  - The learned run history was reset to one shared file before every sample, so both runners plan the same batches.
  - One discarded warm-up run per project came first: every sample has a warm compile cache; a cold start was not compared.
  - Other work on the machine was running all the time; arms alternate within each round, and the load at the start of every sample is recorded.
  - Peak memory is the largest sum over the process tree seen once per second; a shorter spike can be missed.
  - The gain depends on the number of batches: a selection that fits one batch has none, and a run without named files never had the repetition.
- Not measured: the total time of the release verifier, which runs the whole suite without named files (V5-13:202); the whole suite and a cold compile cache (V5-16:405); the full suite, before and after (V5-13:341).

## A whole task, request to answer (5.2.87 against 5.2.63, 2026-12-25)

Record `docs/release/evidence/v5-b48-l4-delivery-live.json`, rule written first in `v5-b48-l4-delivery-live-expected.json`: one small task (fix a bug, add a function with tests) given to Claude Code, 30 rounds in turn, one Mac, load at most 6.7.

| arm | runs that passed the checks | median wait |
|---|---|---|
| 5.2.63 | 30 of 30 | 30.8 s |
| 5.2.87, the route UKit prefers | 30 of 30 | 27.4 s |
| 5.2.87, told to use a subagent | 30 of 30 | 45.2 s |

The rule asked for at most 1.25 times the wait of 5.2.63; the result is 0.89. The rule did not test whether 5.2.87 is faster, so that is not claimed. For a task of this size a subagent adds 16.0 s (95% interval 11.5 to 20.5 s). Limits: one task, one model, one machine.
