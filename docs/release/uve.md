# UVE - Universal Intelligent Verification Engine

Single engine: `template_project/.claude/ukit/index/uve.mjs` (dependency-free ESM; single source, no src/ twin), wired into
`test-batches.mjs` as `plan|run --changed [--since <ref>] [--explain [file]] [--json]`. Discovery, batching and execution reuse the existing runner.

## Invariant
Every test file the runner lists gets exactly one status: `executed`, `cached`, `unaffected` or `required`. `assertInvariant` throws if the sum differs from
the universe or a file is dropped/unknown. A ranker can only add `required`; removals are ignored and recorded.

## Where verification data is stored

Everything stays on this machine. UVE keeps data in the project and in one folder of the user:

| Data | Place | Why there |
|---|---|---|
| Stored passes, run history, coverage, reports | `.ukit/storage/` of the project | They describe this checkout. They go away with it and git ignores them. |
| Source index | `.cache/` of the project | Can be built again at any time. |
| Signing key of stored passes, machine profile, worker slots | `.ukit` in the user's home folder | They belong to the user and the machine, not to one project. |
| Copy of the tree while a run checks a snapshot | The system's temporary folder | Needed during the run only. |

The home folder is `$HOME` on macOS and Linux and `%USERPROFILE%` on Windows. A dot-folder there is the application-data place that the
tools UKit works with use on all three systems (`.claude`, `.codex`, `.omp`, `.npm`, `.cargo`). Reasons for not using
`~/Library/Application Support`, `$XDG_DATA_HOME` and `%LOCALAPPDATA%`:

- Existing installations already hold their key and profile in `~/.ukit`; a second place would leave two sources of truth.
- One path per user works the same in all three supported agents and in containers that only set `HOME`.
- What those folders give is kept: per user, local, no roaming copy (`%USERPROFILE%\.ukit` is outside `AppData\Roaming`), the key readable by the user only.

`ukit uninstall` leaves `~/.ukit`, because other projects of the user may use it.

## Impact model
Changed files = git (staged + unstaged + untracked) vs `--since`/HEAD, minus UKit-generated paths (`docs/memory/topics/**`, `.cache/**`,
`.ukit/storage/**` except `config.json`). Reverse import closure over `.cache/index/imports.json` selects affected tests.

All tests become `required` when: index missing/inconsistent/older than a changed file or content hash mismatch; changed file not in the import graph or
deleted; package.json, lockfiles, vitest/jest config, test setup, `tests/helpers|fixtures`, `.env*`, `native/`, `prebuilds/`, claude settings, node-version
pins; non-literal `import()`/`require()` in a changed file; node/platform change since the last UVE run. Files with a non-literal dynamic load, an unresolved
import, or a textual reference to a changed file's basename are treated as extra seeds. A test the runner lists but the index lacks is `required`.
Sessions of one worktree that ask the same impact or select question at the same moment share one run of the native program; a session takes the
shared answer only if it is signed and nothing the program reads changed since it was asked, otherwise it asks for itself (`uve-inflight.mjs`).

### The kept graph
Between plans the import graph is kept in 256 parts under `.ukit/storage/uve/graph` (`uve-graph-store.mjs`). The next plan rewrites only the parts that
name a changed file, and the native program follows the importers of a change through those parts: it reads the parts it reaches, names only the affected
tests, and only their records are looked up one by one. A torn, missing, older or foreign part is built again; until then the whole list is sent. The plan is
the same either way. Projects with fewer than 1,500 imports keep nothing and send the whole list, because there it is as fast.

Planning time in ms after one edit (median of 7, a new process for every plan, index update not included, busy 10-core Mac, `scripts/bench/uve-kept-graph.mjs`):
version 328b03709 without a kept graph → this version, with every other change made in between (`evidence/v5-b48-l2-kept-graph.json`).

| test cases | one small region changed | shared core changed |
|---|---|---|
| 1,000 | 193 → 181 | 201 → 188 |
| 10,000 | 1471 → 419 | 717 → 787 |
| 50,000 | 3995 → 698 | 2596 → 2763 |

The same version with the graph never kept → always kept (median of 9, `evidence/v5-b48-l2-kept-rule.json`), which is where the limit of 1,500 comes from:

| test cases | imports | one small region changed | shared core changed |
|---|---|---|---|
| 1,000 | 401 | 205 → 191 | 214 → 228 |
| 2,500 | 865 | 258 → 259 | 266 → 274 |
| 5,000 | 1,727 | 362 → 212 | 342 → 369 |
| 10,000 | 3,424 | 582 → 274 | 856 → 681 |
| 50,000 | 17,076 | 2689 → 634 | 2897 → 3225 |

What it does not do: a change to a shared core reaches most of the graph, so its plan takes as long as before. Reading the index and searching the text of files for hidden
links still grow with the project. The generated projects have shallow imports; no other shape was measured.

## Evidence and gate
`.ukit/storage/uve/evidence/<sha256>.json`, key = test content + transitive closure hashes + runner/version + config + lockfile + fixtures + node/platform + schema.
A record is reusable only with a UVE-written receipt (run id, exit 0, result count >= 1, project id, not partial) and a valid integrity hash; otherwise it is ignored.
Writes are atomic; LRU-pruned. `run --changed` skips unaffected tests only when `docs/release/uve-evidence/gate.json` (integrity + rules-hash checked) records
>= 1 seeded fault and 0 missed. Without an open gate file the default is: run the full set and report what would have been skipped (the gate is open on all 5 platforms since commit 9ea9fa16; 5.2.32 is the first release that ships it open — the v5.2.30/v5.2.31 tags still carry `open:false`). A closed receipt
(missing results, collection error, incomplete batch, no passing result, missing or nonzero exit) can never yield PASS. Mixed passing and skipped outcomes are allowed. This checks file-level evidence, not individual test completeness.

## Shadow results (`scripts/bench/uve-shadow.mjs`, raw: `uve-evidence/shadow-2026-12-07.json`)
6 seeded mutations on real functions; suite = tests/core + tests/index + tests/cli (377 files, 5 pre-existing failures excluded).

| # | mutation | selected / 377 | failing files | false negatives |
|---|---|---|---|---|
| 1 | inverted condition, npmCommand.js | 106 | 4 | 0 |
| 2 | missing null check, runtimeConfig.js | 231 | 0 | 0 |
| 3 | changed default, sensitivePath.js | 150 | 1 | 0 |
| 4 | wrong arithmetic, importResolution.js | 84 | 0 | 0 |
| 5 | shared helper, index/paths.js | 190 | 1 | 0 |
| 6 | test config, vitest.config.js | 377 | 0 | 0 |

Mean selection 50.3%. Accounting equal to the universe in all 6. Failing files = 6 in total, all inside the selection (recall 1.0 on those 6).
Caveats: only 3 of 6 mutations were caught by any test, so recall rests on 6 failing files; the suite covered 377 of 1037 files; the gate file was not written
(seeded count is below a meaningful bar). The run predates the last `loadIndex` fix (imports.json older than meta after an incremental refresh is now accepted).

## Timings (`uve-evidence/core-2026-12-07.json`)
`plan --changed` for a 1-line `src/index/sensitivePath.js` edit: 0.55-0.66 s, 435 required / 602 unaffected of 1037. `test-batches plan` (collection only): 57 s.
A full-suite run time was not measured.
**2026-12-09 benchmark v1** (`uve-benchmark-report.md`, evidence `uve-evidence/benchmark/`): 29/29 faulty changes detected, 0 false greens, cost ratio 0.963 vs select-all; end-to-end `run --changed` 8 runs (darwin-arm64, gate closed → 1159/1159 files): p50 14.3 min, p95 = max 18.2 min, index + plan 1.4–2.0 s. The 10-minute target is not met.

## Recovery bench (`scripts/bench/uve-recovery.mjs`, raw: `uve-evidence/recovery-2026-12-07.json`)
Darwin arm64, 10 cores, Node 22.22.1, 5000 files (~2 KB each), 6 writers, one run per scenario, so indicative only. Wall = recovery process
spawn to exit. RSS: JS = recovery process; native = peak of the `ukit-native` child (via `/usr/bin/time`).

| scenario | JS twin | native |
|---|---|---|
| (a) SIGKILL 6 writer process groups mid-update, then recover | 206 ms, 83 MB, consistent, warm (not cold) | 131 ms, 21.5 MB, consistent, warm |
| (e) dead-owner lock left behind | 181 ms (reclaimed at once) | 145 ms (reclaimed at once) |
| (b) delete whole `cache/` then rebuild | 202 ms, generation back to 1 | 134 ms, generation 1 |
| (c) corrupt checkpoint: truncated / garbage pointer, segment bit flip, segment deleted | all 4 detected (`checkpoint-corrupt`, `segment-digest-mismatch`, `segment-missing`), full rebuild 180-194 ms | all 4 detected, 103-132 ms |
| (d) 6 recoverers + 6 mutating writers racing from a corrupt pointer | 1701 ms wall, 5 superseded / 1 committed, consistent | 1410 ms, 5 superseded / 1 committed, consistent |

"Consistent" = `checkState`: pointer parses, generation >= 1, segment digest matches, every entry hash equals the file on disk (in (d): one of the values a
writer could have written), no pass/fail fields in the segment, no stray lock/tmp. Cold rebuild is not slower than a warm read (see kernel decision doc).
Recovery never produced a `provenUnaffected` entry or test results (`evidence = {testResults:null, source:'graph-state-only'}`) in any run.

Stale owner lock (req 667). Before the fix, a SIGKILLed owner's `checkpoint-<id>.lock` made recovery wait for the 10 s age timeout
(measured 10.35 s, 7 attempts, native, 300 files: `recovery-stale-lock-native-2026-12-07.json`, kept as the "before" artifact). The lock now records `{pid, host, token, at}` in both engines, readable by each other (token = linux boot id + `/proc`
starttime, unix other `ps -o lstart`; no token / no probe on win32). A lock is reclaimed at once only when its owner is provably gone: same host and
`kill(pid,0)` gives ESRCH, or the pid is alive but its start token differs (pid reuse). Unknown / alive / other host / legacy lock without host / win32 => the
10 s age timeout stays as fallback. Native (`OwnerLock::acquire` in `native/crates/ukit-core/src/impact.rs`) probes via `extern "C" kill/gethostname`
(libc was not a direct dependency; no new crate added) and has 5 Rust unit tests (`impact::tests::lock_owner`); full `cargo test --locked` passes (33 tests).
Scenario (e) (`dead-owner-lock-reclaim`, dead pid, 5000 files, same raw artifact): **JS twin 181 ms, native 145 ms, 1 attempt each** (against 10.35 s in the "before" artifact, measured with 300 files).
All 8 prebuilds were rebuilt with `build-all-local.mjs` (no `--only`; zig from Homebrew, cargo-zigbuild for linux, cargo-xwin for win32, native x86_64 build for darwin-x64, all rustup targets already installed) and placed with `collect-prebuilds.mjs --from`
(manifest digests and SHA256SUMS rewritten by that script, `--verify` clean, 0 failures). Only darwin-arm64 was executed here (bench, native `--handshake` of darwin-x64 also run); the linux and win32 binaries are cross-built and
never executed on this host, so their lock-reclaim behaviour is covered by the shared Rust unit tests on macOS only, and win32 has no pid probe (timeout fallback) by design. The leftover lock is timing-dependent:
in the 5000-file kill run none was left. An orphan `.tmp` is not cleaned by recovery (harmless, unreferenced). `recovery-small-2026-12-07.json` is the 300-file run.

**What "full system restart" is here: simulated.** SIGKILL of every writer process group (no flush/atexit) followed by a brand-new recovery process.
The OS file cache was NOT dropped on this host (`sudo -n purge` needs a password; recorded as `fsCache.dropped=false`), so recovery numbers are warm-page-cache.
Not simulated: reboot, power loss / lost un-fsynced writes, disk errors, other OSes (Windows/Linux unverified). Single machine, single run.
A real restart and a power cut were measured later on a virtual Linux machine: [uve-scale.md](uve-scale.md#after-killed-processes-and-after-a-restart-of-the-machine).
Lock-owner tests: `tests/native/impactLockOwner.test.js` (5 cases: dead pid < 1 s, live owner not stolen, no token / other host / legacy fall back, pid-reuse token mismatch).
Regression tests: `tests/native/impactRecovery.test.js` (14 cases: corruption kinds, cache deletion, dead-owner lock, no pass/fail evidence, racing/killed writers; both engines).

## What a project gets, and from when
Every project with a supported UKit installation has the engine after `ukit install` or `ukit update`; there is nothing to switch on.
- **At once:** the test index, the impact plan of a change, `run --changed` with its reasons, the advice after an edit, and the machine-wide slots.
- **After its own calibration:** reuse of stored passes. It starts when the project's gate record is open: `uve shadow` followed by
  `uve gate --evaluate`, or `autoCalibrate` below. Until then every selected test runs. UKit's own gate record is not passed on: it says
  nothing about the tests of another project.
- **Without the native program** (a platform without a prebuilt one, or `UKIT_NATIVE=0`): the index and the advice work, no test is skipped.

The limits that remain are in `uve-scale.md`.

## Calibration without a request: `autoCalibrate`
The gate opens only after `uve shadow` (planted faults in a private clone, selection against the full suite). `"autoCalibrate": true` in
`.ukit/storage/test-batches.json` lets a green `run --changed` with a closed gate start it by itself; `{ "minutes": 90 }` changes the time
limit (60). It is off by default because it runs the whole suite about 25 times. Bounds: a detached process at the lowest priority that takes
no run slot, so no run waits for it; once per commit and rule set and never two at a time; nothing on CI or for a release; nothing when
25 times the measured run is longer than the limit; it stops itself when the time is over and removes its clone. A recorded result of the
same rules stands, open or closed. State and output: `.ukit/storage/uve/auto-calibrate.json` and `.log`. The criteria of the gate are the same.

## Project policy: mandatory tests and required environment
`.ukit/storage/test-batches.json` may hold `"mandatory": ["tests/smoke/**"]` (always selected by `--changed`, add-only) and
`"requires": {"env": ["DATABASE_URL", "TZ=UTC"], "services": ["127.0.0.1:5432"]}`. `test-batches.mjs run` checks `requires` before discovery;
if one does not hold, or a declared check cannot be performed, the run is INCOMPLETE (exit 2), names the cause and starts no test. Values are never printed.
`"fileAccess": "restricted"` closes files outside the project to the tests (macOS, Linux with bubblewrap); see `uve-isolation.md`, "Files outside the project".
`plan --changed --explain` lists the changed symbols, dependency edges and export contracts. Tests: `tests/trace/b48/l2-preflight.test.js`, `l2-change.test.js`.

## Runtime coverage lane (5.2.15, requirements 141-160)
Opt-in learning run: `test-batches.mjs run --learn-coverage` (or `learnCoverage: true` in `.ukit/storage/test-batches.json`). It runs one test file per
fresh process (vitest, jest and pytest) with an inspector precise-coverage preload passed through `NODE_OPTIONS --import`, so it also covers workers and spawned
Node children. Only complete, passing, single-file runs that observed the test file are recorded; the map `.ukit/storage/uve/coverage.json` stores content
hashes and the instrument identity (`inspector-precise-v2`, Node major). A map from another instrument is ignored until relearned.
`plan --changed` and verification-plan merge it **add-only**: an unaffected/cached test that executed or read a changed file becomes `required`
(reason `runtime coverage: <test> executed <file> (was <status>)`); nothing is ever demoted. Edges seen only at runtime are listed in `plan.coverage.missingEdges`.
Not covered: file/config reads, DB/queue/service dependencies, non-Node runtimes (pytest/cargo), sampled profiling. Tests: `tests/index/uve/uveCoverageLane.test.js`.

## 5.1.1 release:verify scheduling (measured 2026-12-07, worktree v5/sched, macOS, `node scripts/release/run-core-batch.mjs N 4`, run sequentially)

Raw wall seconds per core batch. Every batch exited rc=1 in this worktree because of failures present at the base too
(mirror byte-identity, doc contracts, render checks; the worktree is not a clean release candidate), and
`--bail 5` ends a failing batch early, so these are NOT full-suite times and the test counts differ per run.

| run | batch 1 | batch 2 | batch 3 | batch 4 | max |
|---|---|---|---|---|---|
| before (file-count round-robin) | 85 s | 14 s | 71 s | 41 s | 85 s |
| after, cold history (size heuristic) | 56 s | 99 s | 71 s | 108 s | 108 s |
| after, with recorded history | 20 s | 73 s | 99 s | 83 s | 99 s |

No raw record of these runs was kept, so the table is history and not a claim about speed.
Not demonstrated: a before/after comparison on a green full suite. The bail truncation hides the balance
improvement, so no speedup is claimed. Re-measure on a clean candidate with `yarn release:verify`.
Failing files seen before: 14 distinct; after: 13 distinct (the verify-release step-order test, fixed here, was one of them).

Mechanics: `scripts/release/core-plan.mjs` (LPT balance by recorded per-file ms in `.cache/release-core/timing.json`;
failed-last-run, then changed-since-last-tag or content-hash-drifted files first; hashing via the Rust `hash` op with JS
fallback). The phases of the release check are planned in JS; the kernel's `schedule` op plans the batches of a test run. Cheap gates (test
design audit, dead-code, render, doc preflight, skill audit, doc contracts, consistency) start first. `--collect-all`
(or `UKIT_VERIFY_COLLECT_ALL=1`) runs every phase and lists all failures; result.json stays `failed`.

What is not run again: after a change, `run --changed` starts the tests whose inputs changed and keeps the other passes. A release check
that failed can go on with `--resume <result.json>`: on the same bytes only the phases that did not pass run again (the test design audit
and the security check always do). After any change to the files the release check runs all its phases again. Both release gates judge the
exact candidate, so a phase that passed on other bytes is not a valid result for this one, and the publish guard refuses such a phase by
name. A release check therefore does not get cheaper after a small change. Tests: `tests/trace/b48/l2-valid-actions.test.js`.

## Gate production (5.1.x)
`node template_project/.claude/ukit/index/test-batches.mjs uve gate --evaluate` reads `docs/release/uve-evidence/shadow-*.json` (schema 2: immutable snapshot head/tree + rules hash) and writes
`gate.json` with evidence ids, snapshot ids and producing version. Criteria (`GATE_CRITERIA` in `uve.mjs`): >= 20 comparisons, >= 5 with a real failing test, 0 confirmed misses, kinds shared-core /
contract / fixture / test-discovery-config all present, inventory trusted (accounting == universe), native impact authority in every non-forced comparison (a comparison that forced the full suite, `forcedAll` set and selected == universe, cannot miss a test and counts under any authority label) and native available now. Unmet -> a CLOSED record is written;
a later miss in the ledger closes an open gate without re-evaluation. Release (`release:verify`, env `UKIT_RELEASE_VERIFY=1`) always runs the full suite regardless of the gate.

### Shadow v2 (`uve-evidence/shadow-2026-12-07-v2.json`): 24 mutations, gate CLOSED
544 files (tests/core,index,cli,consistency,mission,contract), 22 pre-existing failures excluded. 24 mutations (6 function/module, 5 shared-core, 4 contract, 4 fixture, 5 test-discovery-config), 14 caught by tests,
394 failing files, 0 false negatives, accounting equal in all. BUT every plan was `conservative-fallback`: selection = 544/544 (100%), so the 0 misses is vacuous. Cause: on this repo the native impact op answers
`uncertain` + `fullRequired` (reasons `dynamic-edge:` / `unresolved-edge:` in 5-6 test files such as tests/core/memoryRmwStress.test.js, tests/index/indexing.test.js), so nothing can be proven unaffected.
The criterion "native impact authority" therefore fails and the gate stays closed. Opening it needs native to be certain on this repo (resolve those edges or teach the op), then a rerun. The harness warms a native
checkpoint before mutating and refuses a run where it cannot commit one.

### Shadow v3 (`uve-evidence/shadow-2026-12-08-v3.json`, darwin-arm64 only): 24 comparisons, gate CLOSED
Snapshot head 576e5236, universe 551, 22 baseline failures excluded. 24 mutations, 14 caught by tests, 394 failing files, **3 confirmed misses**, recall 0.9924, mean selection 0.7716 (all 24),
accounting equal in all. 19 plans under `native-impact`, 5 `conservative-fallback` (#6, #22-#24 `vitest.config.js`, #16 `manifests/hostCapabilities.yaml`); all 5 forced the full suite. Gate record
`uve-evidence/gate.json`: CLOSED, missed 3. Misses: #3 (`src/index/sensitivePath.js`) -> `tests/mission/graph.test.js`; #11 (`src/core/paths.js`) -> `tests/consistency/realRegistryUntouched.test.js`,
`tests/core/managedTemplateSidecar.test.js`. Only darwin-arm64 was executed; no other platform is claimed.

Follow-up on `wip/w530spawn` (verified by shadow v4 below):
- **Spawn-owner rule** (JS `lib/impact.mjs` + `uve.mjs`, Rust `impact.rs`, parity tested): a test file importing `child_process` / `worker_threads` (incl. `node:`) is required on any code change, because the code its child
  runs is not in the import graph. Native never proves such a file unaffected. Both #11 misses spawn the CLI. Plan-only replay of the 24 v3 mutations (`uve-evidence/replan-2026-12-08-spawn.json`, no tests run,
  selector reach only, local native build): #11 files now selected; #3 file still not selected; mean selection 0.7716 -> 0.8145 (non-forced 15: 0.6345 -> 0.7032, selected 322-469 of 551).
- **Gate rule**: native authority is required only for non-forced comparisons (see Gate production). Miss count must still be 0.
- **Harness miss rule `isolation-rerun-v1`** (`scripts/bench/uve-shadow-confirm.mjs`): an outside-selection failure counts as a miss only if it fails when rerun alone under the mutation (up to 3 tries; one failure is enough)
  and passes alone 3/3 on the unmutated baseline. Others are kept in the artifact as `unconfirmedOutside` with the rerun results. Whether #3 reproduces alone is decided by the next shadow run, not by hand.

### Shadow v4 (`uve-evidence/shadow-2026-12-08-v4.json`, darwin-arm64 only): 24 comparisons, gate OPEN
Snapshot head e72a42b0 (tree ba2bdd1a), rules hash 946aa912…, producing version 5.2.0, miss rule `isolation-rerun-v1`, native binary = local darwin-arm64 build of `native/` at that commit
(`UKIT_NATIVE_BIN`; the shipped prebuild was not used). Universe 551, 22 baseline failures excluded. 24 mutations, 14 caught by tests, 389 failing files, **0 confirmed misses, 0 unconfirmed
outside-selection failures** (no failing file fell outside the selection, so the isolation rerun never ran), recall 1, mean selection 0.8145 (15 non-forced: 0.7032, 322-469 of 551), accounting equal in all.
19 plans `native-impact`, 5 `conservative-fallback` (#6, #16, #22-#24), all 5 forced full (selected 551). #11 failures (10 files incl. the two v3 misses) all inside the selection. #3 failed only
`tests/core/agentRuntime/contextPackCandidates.test.js` this time (selected); `tests/mission/graph.test.js` did not fail, so v4 says nothing new about it. Gate record `uve-evidence/gate.json`: **OPEN**,
seeded 24, missed 0, reasons []. Only darwin-arm64 was executed. The 8-target prebuilds were rebuilt from this native source in 5.2.1 (darwin-arm64 ran the spawn parity tests, darwin-x64 handshake only,
linux/win32 built, not executed; 5.2.2: the four linux prebuilds pass `tests/native` 160/160 in local Docker containers, `uve-evidence/linux-containers-2026-12-08.json`; win32 still not executed). (Superseded in 5.2.8 by the per-platform gate below:) at 5.2.1 the gate record carried no platform field, so an open `gate.json` was also read when this repo ran on Linux or
Windows, where no shadow run existed. Release (`release:verify`) still runs the full suite regardless of the gate.

### Per-platform gate (5.2.8)
Every shadow artifact now records `platform` (`prebuildKey()`, e.g. `darwin-arm64`, `linux-arm64-gnu`). `checkCriteria` groups the ledger by platform and evaluates the criteria per group; an artifact
without a platform lands in `unknown`, which never opens. A confirmed miss on any platform closes the gate everywhere. `gate.json` stores `platforms: { <key>: { open, reasons, stats } }`; `readGate`
opens only when the entry for the platform it runs on is open (a record without `platforms` is treated as closed: re-evaluate). The live native probe applies only to the evaluating platform.
`uve-shadow.mjs` also excludes its own `node_modules` symlink from the changed set (`.gitignore`'s `node_modules/` does not match a symlink, so on Linux every plan fell back to the full suite).

### Shadow v5 (rules hash c9cd04ff…, snapshot db3cb49f / tree f0fc0001, producing version 5.2.7, universe 553)
- **linux-arm64-gnu** (`uve-evidence/shadow-2026-12-08-linux-arm64-gnu.json`): `node:22-bookworm` container on an OrbStack arm64 VM (10 GB, 6 CPU), shipped linux-arm64-gnu prebuild, run as the
  non-root `node` user. 22 baseline failures excluded (same consistency/index files as darwin). 24 comparisons, 14 detected, 396 failing files, **0 confirmed misses**, recall 1, mean selection 0.8182;
  19 `native-impact` (4 of them selected the full suite: #18-#21), 5 `conservative-fallback` (#6, #16, #22-#24); 9 comparisons selected all 553. Run as root first (archived, not in the ledger): root ignores chmod 000/500, so 7 permission tests failed in the baseline and were excluded,
  and `tests/mission/goal.test.js` failed under 15 mutations (19 detected, all inside the selection) but not in the non-root run; the goal.test cause was not isolated. Not GitHub-hosted.
- **darwin-arm64** (`uve-evidence/shadow-2026-12-08-darwin-arm64-v5.json`): local macOS, shipped darwin-arm64 prebuild. 23 baseline failures excluded (the Linux 22 + `tests/index/laneParity.test.js`).
  24 comparisons, 14 detected, 391 failing files, **0 confirmed misses**, recall 1, mean selection 0.8182; same authority split and per-mutation selection as Linux.
- Gate record (`gate.json`, evaluated on darwin-arm64 with a live native probe): **OPEN**; `platforms.darwin-arm64` open, `platforms.linux-arm64-gnu` open on its evidence (no live probe on Linux
  at evaluation time; `readGate` itself does not probe, but without a loadable native binary every plan falls back to the full suite). win32-x64 / win32-arm64 / linux-x64 / darwin-x64: no shadow evidence, so the gate stays closed there.
  `.github/workflows/uve-shadow.yml` (manual dispatch, 5 runners × 4 shards) produces that evidence.
- **linux-x64-gnu (5.2.10)** (`uve-evidence/shadow-ci-linux-x64-gnu-shard{1..4}.json`): GitHub-hosted `ubuntu-latest`, run 48042358987 on `ci/uve-shadow` @7c2f7211 (same rules hash
  c9cd04ff…), shipped prebuild. 25 baseline failures excluded. Shards 1-4 = mutations #1-6, #7-12, #13-18, #19-24: 14 detected, **0 confirmed misses**, 0 unconfirmed outside-selection
  failures; per-mutation selection identical to darwin/linux-arm64 (19 `native-impact`, 5 `conservative-fallback`). `gate.json`: `platforms.linux-x64-gnu` OPEN. The ubuntu-24.04-arm and macos-latest
  jobs of the same run completed successfully; their artifacts are not added to the ledger (those platforms are already open on local evidence); win32-x64 / win32-arm64 shards were still running at this release and stay closed. darwin-x64 has no runner in the matrix.
- **win32-x64 / win32-arm64 (5.2.11)** (`uve-evidence/shadow-ci-win32-{x64,arm64}-shard{1..4}.json`, same run and rules hash): win32-arm64 117 baseline failures excluded, 15 detected,
  0 confirmed misses. win32-x64 118-120 baseline failures excluded, 17 detected, **1 confirmed miss**: #9 (`src/core/skillProfile.js`, selected 328/553) -> `tests/core/cacheUtilsConcurrency.test.js`
  (reproduced alone under the mutation within 3 reruns, alone on baseline 3/3 pass, as implied by `isolation-rerun-v1`; per-run detail not recorded at 7c2f7211). `gate.json`: **CLOSED on every platform** (a miss anywhere closes all). Not reclassified by hand. Flake signs: the same file
  failed alone on baseline (fail, pass, pass) under #10 in that shard, is a baseline failure in win32-x64 shards 1, 3 and 4, and its static imports do not reach `skillProfile.js`. The harness now reruns both
  sides 5 times and confirms when mutated failures > baseline failures (`uve-shadow-confirm.mjs`); reopening needs a new shadow run.
- **Rerun on isolation-rerun-v2 (5.2.12)** (run 48058226449 @90839ebd, `uve-evidence/shadow-ci-<platform>-r48058226449-shard{1..4}.json`, 20 shards): 48 comparisons per platform on the
  current rules, 0 errored. darwin-arm64, linux-arm64-gnu, linux-x64-gnu, win32-arm64: 0 confirmed misses. win32-x64: **1 new confirmed miss**, #14 (`execution-contracts.mjs`) ->
  `tests/core/stateFileLocks.test.js` (alone mutated 3/5 fail, baseline 0/5). Same file failed alone on the baseline 1/5 (#15) and 5/5 (#17) in that shard and its static imports do not reach
  `execution-contracts.mjs`, so it looks like a Windows lock-timing flake; kept as recorded. `gate.json` stays **CLOSED everywhere** (2 confirmed misses on win32-x64). Known limit of the rule
  (Sol F-67031952): an order-dependent regression that does not reproduce alone on either side is reported `unconfirmedOutside` and does not close the gate.
- **Selection rules 4f32722f (CI run 51432550376 @d3f238179, `uve-evidence/shadow-ci-<platform>-r51432550376-shard{1..4}.json`):** 24 planted faults compared with the full
  suite of six test folders (969 files, of which 26 already failed on the untouched snapshot and are not counted). All five platforms: 0 errored, darwin-arm64 16, linux-arm64-gnu 13, linux-x64-gnu 13, win32-arm64 15, win32-x64 15 detected, **0 confirmed
  misses**. Edits of ordinary source selected 64 to 88 % of the files; fixture and configuration edits all of them. One failure lay outside the
  selection: `tests/mission/dispatchSlotRace.test.js` on win32-arm64 (#11); it passed alone under the fault 5 of 5 times and is recorded as unconfirmed, not as a miss.
  `gate.json` was evaluated again: **OPEN on all five platforms**. Checked by `tests/trace/b48/l2-shadow-corpus.test.js`.
- **Miss rule `isolation-rerun-v3`**: v2 ran every mutated rerun first and every baseline rerun after, as two separate blocks. A disturbance that is correlated in time, such as runner load that eases during the shard, therefore landed on one side only and was read as an effect of the mutation. The two win32-x64 misses above are both concurrency/lock-timing files whose imports do not reach the mutated module.
  v3 still probes under the mutation until the first isolated failure. After that, the remaining runs **alternate baseline and mutated** (B, M, B, M, …) until each side has 5 runs. The evidence records the run `order` and, per run, the names and first message line of the failing cases (`failureDetail`).
  A miss is still confirmed when mutated failures > baseline failures. Every shadow artifact now records `missRule`, and `checkCriteria` only counts evidence whose `missRule` equals `SHADOW_MISS_RULE`, so v1 and v2 artifacts neither open nor close the gate. Reopening the gate on any platform needs a new shadow run on v3.
- **First v3 run** (run 48440246895 @a3b2aa91, `uve-evidence/shadow-ci-<platform>-r48440246895-shard*.json`, 15 v3 shards; win32-arm64 shards 1/2/4 and win32-x64 shard 4 were cancelled
  before finishing and carry no v3 evidence). darwin-arm64, linux-arm64-gnu, linux-x64-gnu: 24 comparisons each, **0 confirmed misses**. win32-x64 shard 3: **2 confirmed misses again**,
  #14 and #17 (`execution-contracts.mjs`) -> `tests/core/stateFileLocks.test.js` (interleaved orders `MMBMBMBMBB` and `MMMMBMBBBB`: mutated 2/5 and 1/5 fail, baseline 0/5). `failureDetail` shows the cause: concurrent
  updates lost ("30 concurrent distinct entries lose none: expected false to be true"), and the same shard logged `EPERM: operation not permitted, mkdir '…recent-cache.json.lock'`. On Windows a
  `mkdir` of a lock directory that another process is still deleting fails with EPERM, not EEXIST, and `withAsyncLock` threw it, so the caller's write was dropped. This is a **real product bug on
  win32**, not a selection miss, but the rule counts it honestly. Fix: `isLockContention()` in `async-lock.mjs` treats EPERM/EACCES on win32 as contention (commit ac46bc7e,
  `tests/hooks/lockContentionWin32.test.js`). `gate.json` stays **CLOSED everywhere** until a v3 run on the fixed commit shows 0 misses on win32-x64 (run 48447047988 dispatched on ac46bc7e).
- **Second v3 run, on the fix** (run 48447047988 @ac46bc7e, `uve-evidence/shadow-ci-<platform>-r48447047988-shard*.json`, all 20 shards completed, rules 3453c8f3): **0 false
  negatives on every platform**, recall 1.0 in every shard, 6 mutations per shard. win32-x64 (the platform that missed before) and win32-arm64 included. Ledger totals after `gate --evaluate`:
  darwin-arm64 48 comparisons / 33 detected / 0 misses, linux-arm64-gnu 48 / 27 / 0, linux-x64-gnu 48 / 32 / 0, win32-arm64 30 / 19 / 0, win32-x64 42 / 28 / **2**. The 2 win32-x64 misses
  are the run-48440246895 records from before the lock fix. The gate rule is "a confirmed miss on any platform closes all", so `gate.json` is still **CLOSED everywhere**. It was not
  forced open: superseding pre-fix miss evidence needs an explicit, reviewed rule (for example retiring misses whose cause has a merged fix plus a clean rerun on the fix commit), not a
  ledger edit.
- **Supersede rule `fixed-and-cleared-v1`** (`SUPERSEDE_RULE` in `uve.mjs`). A confirmed miss is never deleted from the ledger. It stops closing the gate only when all three hold:
  1. A declaration `uve-evidence/supersede-*.json` (`kind: uve-supersede`) names the platform, the miss evidence file id (its sha256, so editing the file voids the match), the mutation id, every missed test, the fix commit and a cause.
  2. `git merge-base --is-ancestor` proves the miss snapshot is strictly older than the fix.
  3. A different counted evidence file on the same platform, at a snapshot that contains the fix, ran the **identical** mutation with no error and 0 false negatives. Identical means the same id, file, category and kind, plus the same `mutationDigest`: the harness records a sha256 of what each mutation changes.

  Anything unprovable keeps the miss counted: no git, an unknown commit, a missing digest, or a mutation id repeated inside one evidence file. `gate.json` lists each retired miss with its proof under `superseded`. Removing the declaration makes the miss count again in `readGate`.

  This edit changes `uve.mjs`, so it changes `rulesHash`. All earlier evidence, including runs 48440246895 and 48447047988, no longer counts. The gate state comes only from a new v3 shadow run at a commit that contains the fix.
- **Third v3 run, under the supersede rule** (run 48463443761 @0c85d193, which contains the lock fix ac46bc7e; `uve-evidence/shadow-ci-<platform>-r48463443761-shard*.json`, all 20 shards
  succeeded, rules 42767867). **0 false negatives and 0 errors on every platform.** After `gate --evaluate`: darwin-arm64 4 files / 24 comparisons / 18 detected / 0 misses,
  linux-arm64-gnu 24 / 13 / 0, linux-x64-gnu 24 / 15 / 0, win32-arm64 24 / 16 / 0, win32-x64 24 / 15 / 0. Every required kind (shared-core, contract, fixture,
  test-discovery-config) is covered on each platform. **`gate.json` is OPEN on all 5 platforms**, with `superseded: []`. No declaration was needed: the pre-fix misses are no longer
  counted because of the rulesHash change, not because a rule retired them. Detected counts vary by platform, because a mutation counts as detected only when a selected test fails on that platform.
  This proves selection recall on these 24 seeded mutations per platform. The measured time saving is in the next item.
  Note, 2026-12-23: the selection rules changed after this run, so these comparisons no longer count. The gate was closed until they were recorded again on 2026-12-24 (run 51432550376); it is open since then.
- **Measured run with the gate open** (2026-12-10, `uve-evidence/measured-run-2026-12-10.json`, darwin-arm64, 10 CPUs, one worktree, sequential). Command:
  `test-batches.mjs run --changed --since HEAD~1`. Run 1 makes a one-line comment edit in the leaf module `src/bug/triageBug.js`. It is the first run after the index
  build, so native impact is uncertain and all 1239 runnable files execute (3 cached): 18320 passed, PASS, 1829 s wall, and the native impact checkpoint is committed.
  Run 2 makes a second comment edit to the same file. Native impact proves **325 of 1242 files unaffected and skips them**; 917 execute: 13574 passed, 0 failed, PASS,
  **1464 s wall (-19.9%)**, checkpoint committed again. Cached reuse was 0 in run 2, because a test that reaches a non-import-closure seed (child process, non-literal
  dynamic load) is never cacheable, and most of this suite does. Limits: one sample per side on one machine; a leaf edit only; the 917 required files are dominated by
  that conservative rule, so a larger saving needs fewer spawn/dynamic-load seeds, not a weaker rule.

## Selection safety policy (341-360)

Security threats, trust boundaries and residual risks (requirements 421-440): [uve-threat-model.md](uve-threat-model.md).

Selection correctness is a safety property, so every exclusion carries a proof obligation:

- A test is excluded only with a reason in the plan (`unaffected` import-graph proof or `cached` hash-keyed evidence); missing coverage, a missing/invalid index or invalid selection metadata expands scope to `required`, never to "unaffected". Global fixtures, runner config and security/auth/storage-schema changes are broad invalidators. Past passes expire with their evidence key; the full universe always runs with `run` and no selection.
- Selection is deterministic and is never labelled "proven safe" when probabilistic (LLM/coverage hints only add scope). Production PASS is refused when mandatory evidence is missing, invalid or contradictory (gate).
- Flaky tests (351-354): the runner never retries on its own. If the project configures retries (e.g. vitest `retry`), a test that failed then passed is reported in `summary.flaky` (`file`, `test`, `attempts`, `initial: failed`) separately from `counts`, shown as FLAKY in the text summary, and its file is never recorded as UVE evidence or learned coverage (`evidenceOk`), so a retry can never become a cached pass.
- Critical tests are never auto-quarantined: there is no quarantine feature; a flaky test stays in the universe and keeps being reported.

## The whole corpus of the released version

Record `docs/release/evidence/v5-b48-l7-corpus-warm.json` (darwin-arm64, 10 processors, 4 test workers, 2858 test files, reuse gate open): 136.5 min with no stored pass; the same tree again 12.6 min (78 files executed, 0 reused, 2780 proven unaffected); not under 10 minutes.
An earlier full run on the release commit itself, with one worker, failed after 188.6 min and is kept in the record: `tests/runtime/tmpClean.test.js > what a live process uses > real process running inside the root: kept while it runs, removed afterwards`; `tests/runtime/tmpClean.test.js > the hook > the detached pass of a session end really deletes, and one sweep per ten minutes is enough`. The list of open files (`lsof`, limit 60 s) did not answer in time, and the cleanup then keeps every folder by design; the test expected one pass to be enough.
A second run was stopped by hand after three more failures: a one-millisecond limit that a fast file could beat, a folder removal that met a late write of a stopped child, and an update test that did not know a release may retire a file (visible only once 5.2.87 was published). The causes were in the tests; the measured tree is the released one with these test files changed: `tests/runtime/tmpClean.test.js`, `tests/trace/b38/helpers-lane6.js`, `tests/trace/b38/lane6-installed-v511.test.js`, `tests/trace/b47/helpers-lane5.js`, `tests/trace/b47/lane5-occupancy-measure-b.test.js`, `tests/trace/b48/l1-events.test.js`, `tests/trace/b48/l2-project.mjs`.
A third run, with four workers, went through every file in 139.8 min and failed in one: `tests/trace/b47/lane5-occupancy-measure-b.test.js` (9 cases that share one recorded set-up). The test compared the interval in the journal with the time of the child process alone and left out the writes of the journal itself, which a busy disk makes slow; it now compares with the time that includes them. A failed run is never counted: the figures above are those of the complete run that passed.
Why nothing is reused from a run that failed: a stored pass needs a closed list of inputs, and in this repository the shared test set-up reads files that cannot be named beforehand. Here reuse comes from the last fully passed state, so one failure anywhere means that the next run executes everything.
Memory: the largest process of the two corpus runs held 1758 and 411 MB. The release check of 5.2.87 is heavier: all its processes together held up to 6672 MB of the 24576 MB of this machine (5.2.86: 5611 MB; memory shared between processes is counted in each). It is not claimed to be small.
