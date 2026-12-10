# CHANGELOG archive — 5.2.11 to 5.2.15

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
