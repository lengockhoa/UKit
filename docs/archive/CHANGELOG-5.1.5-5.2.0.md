# CHANGELOG 5.1.5 – 5.2.0 (archived)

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
