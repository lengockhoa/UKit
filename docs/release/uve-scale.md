# UVE scale benchmark (2026-12-07)

Raw data: `docs/release/uve-evidence/scale-2026-12-07.json`, `docs/release/uve-evidence/rank-eval-2026-12-07.json`.
Scripts: `scripts/bench/uve-scale.mjs`, `scripts/bench/uve-rank-eval.mjs`. All numbers below are **measured** unless marked "not measured".

Machine: Mac16,10, Apple M4, 10 cores, 24 GB, Darwin 24.2.0, Node 22.22.1, vitest 2.1.9 (forks pool, default workers).
Synthetic project: 20 cases/file, 5 module layers + 5 shared core utils, fixtures read via fs, each case does real compute. Selection = plain reverse-closure over an imports.json-shaped list. Single run per cell (no repetition), so expect noise, especially in the sub-second cells.

## Execution (wall s / CPU s / peak RSS MB), `/usr/bin/time -l`

| cases | files | full suite (cold) | small change | module change | shared-core change |
|---|---|---|---|---|---|
| 1k | 50 | 1.8 / 10.1 / 136 | 0.37 / 1.3 / 113 (2 files) | 0.92 / 4.5 / 118 (19) | 1.6 / 9.9 / 137 (50) |
| 5k | 250 | 7.9 / 48.9 / 163 | 0.49 / 1.4 / 111 (2) | 2.5 / 12.7 / 136 (57) | 8.6 / 49.2 / 162 (249) |
| 10k | 500 | 21.6 / 102 / 179 | 0.55 / 1.9 / 114 (4) | 2.0 / 9.5 / 139 (41) | 15.9 / 98.5 / 180 (497) |
| 25k | 1250 | 76.5 / 259 / 227 | 0.74 / 2.2 / 128 (4) | 1.3 / 4.2 / 126 (13) | 53.9 / 259 / 237 (1247) |
| 50k | 2500 | 238.8 / 539 / 295 | 2.6 / 3.3 / 126 (8) | 8.0 / 16.9 / 140 (66) | 222 / 534 / 304 (2499) |
| 100k | 5000 | 307 / 983 / 479 | 1.8 / 2.0 / 142 (2) | 1.6 / 2.1 / 148 (3) | 446 / 1044 / 448 (4996) |

All full runs completed (exit 0, none timed out), so no cell is "not measured". Warm-unchanged selects 0 files: zero test execution (selection cost only, see below).
Caveat: the changed module is a randomly graph-placed file, so selected-file counts differ per size (module change at 100k selects 3 files, at 50k 66). Compare selected counts, not scenario names, across rows. Full-suite times at 50k/100k are inflated by fork-per-file/memory pressure and are not a clean linear baseline.

Small-change cost: 0.37 s (1k) to 1.8 s (100k) for a 100x larger suite, i.e. sublinear (roughly flat in selected files; the growth that exists is vitest startup/transform overhead). Full-suite cost grows slightly superlinearly (1.8 s to 307 s for 100x). Shared-core change selects ~everything, so selection gives no saving there (at 100k it was slower than the cold full run, 446 s vs 307 s; single-run noise/thermal likely contributes, not investigated).

## Per-run cost split: discovery vs scan vs selection (ms)

| cases | `vitest list --filesOnly` (main run) | selection (reverse closure, median) | full read+sha1 scan | incremental stat-manifest scan |
|---|---|---|---|---|
| 1k | 154 | 0.02-0.04 | ~2.5 | ~0.5 |
| 5k | 173 | 0.03-0.14 | ~10 | ~2 |
| 10k | 197 | 0.04-0.17 | ~15 | ~3-4 |
| 25k | 288 | 0.15-0.49 | ~33-50 | ~6-12 |
| 50k | 607 | 0.27-1.7 | ~75-99 | ~12-16 |
| 100k | 816 | 0.6-5.3 | ~150-190 | ~25-31 |

Findings (R-fb7827b3):
- Selection is negligible (single-digit ms even at 100k files-of-tests; the whole synthetic graph is small, 8k files). Do not treat it as the cost driver.
- The per-run end-to-end overhead is dominated by discovery and change detection. A full enumerate+hash scan is **linear** in file count (2.5 ms to ~170 ms for 127 to 8152 files). `vitest list --filesOnly` also grows with size (154 to 816 ms in the main run).
- The incremental path is implemented (`incrementalScan` in `uve-scale.mjs`): stat every file, compare mtime+size to a stored manifest, rehash only differing files. It is ~6x cheaper than full hashing but **still linear** (it must stat every file); a true sub-linear path needs a watcher/VCS diff (e.g. `git diff --name-only`), not measured here. In every scenario only the 1 edited file was rehashed.
- The e2e numbers in the JSON (`results[].e2e`) include a separately measured `vitest list` run (~215-330 ms, noisy and not monotonic across sizes, unlike the main-run discovery column). I report both; the discovery timing is not a stable function of size at this resolution.
- Scenario coverage: cold (first full scan; the e2e "cold" row in the JSON is a no-change pass over an existing manifest, the true cold scan cost is `coldFullScanMs`), warm unchanged, small change, module change, shared-core change, config/lockfile change (modelled as a global trigger selecting all tests, conservative rule; selection cost only, config-change *execution* not measured, equals the full suite by construction).

## Rank eval (Part A), chronological, 36 evaluated fix commits (of 74 fix-subject commits in last 300)

| strategy | mean first-relevant percentile | APFD | rank ms |
|---|---|---|---|
| existing (alphabetical) | 0.660 | 0.341 | ~0 |
| random (seed, avg 20) | 0.405 | 0.595 | 0.06 |
| shortest-first (size proxy) | 0.383 | 0.618 | 1.8 |
| dependency-distance | 0.014 | 0.986 | 1.4 |
| failure-history only | 0.237 | 0.763 | 1.4 |
| combined (dep + 0.5*hist) | 0.016 | 0.985 | 1.6 |

Combined is **not** better than dependency-distance alone; keep the deterministic simplest (dependency distance, size/duration tie-break). Honest caveat: the "failing test" proxy is tests changed in the fix commit that transitively import the changed source, so the label is derived from the same import relation dependency-distance ranks by; 0.986 APFD is near-circular and shows the ranker implements the relation, not real failure-prediction power. Durations are a file-size proxy (no timing history in git). The ranker only reorders; set equality is asserted at runtime and in tests.

## Shared-core change slower than full run: investigation (2026-12-08)

Raw data: `docs/release/uve-evidence/scale-shared-core-2026-12-08.json`; script `scripts/bench/uve-shared-core.mjs`. Same machine/vitest as above. Variants alternate per repetition: full (`vitest run`), selected (4996/2499/1247 test files passed as argv, as the original bench did), chunked (4 sequential argv chunks), pattern (single `tests/` filter, 50k only).

| cases | reps | full wall s (median) | selected wall s | chunked wall s | CPU s full / selected |
|---|---|---|---|---|---|
| 25k | 3 | 37.5 | 39.9 (+6%) | 38.6 | 253 / 256 |
| 50k | 3 | 65.5-69.4 (66.6) | 72.1-75.5 (72.9, +9%) | 78.5-81.7 | 494 / 501 |
| 100k | 2 | 132.5-139.5 | 156.3-158.7 (+14-18%) | not run | 983-1009 / 1008-1017 |
| 50k pattern | 3 | 66.3-67.1 | pattern 65.8-67.7 (equal to full) | - | 491 / 491 |

Findings:
- The 446 s vs 307 s gap (+45%) was **not reproduced**. In this session the same 100k full run took 133-140 s (vs 307 s on 2026-12-07), so the earlier pair was dominated by machine state (thermal/memory pressure/background load); absolute numbers from 2026-12-07 at 50k-100k should not be reused.
- A smaller, repeatable penalty **was** reproduced: passing the selected files as argv costs +6% (25k), +9% (50k), +14-18% (100k) wall versus full, with only ~1-3% more CPU. It grows with list length, consistent with vitest matching each discovered file against every filter argument (O(files x filters)). One tests/ pattern selecting the same files removes it entirely (50k: 65.8-67.7 s vs 66.3-67.1 s full). Chunking the list does not help (slower, extra startup per chunk).
- Root cause location: the bench harness (and any caller) that hands vitest a huge filter list. UVE's shipped code (`template_project/.claude/ukit/index/uve*.mjs`) never invokes vitest with a file list, so no product code was changed. Caller guidance: when the selection covers most files (shared-core), run the full suite with accounting or a single directory/pattern filter instead of an enumerated list.
- Limitations: single machine; 100k only 2 reps and no pattern/chunked variants at 100k; 25k/50k pattern variant only at 50k; the cause of the 2026-12-07 slow state is not identified.

## Where a small change is cheap today, and where it is not (2026-12-23)

Raw data: `docs/release/evidence/v5-b48-l2-scale.json` (shipped commands, generated projects) and `docs/release/evidence/uve-analysis-cost.json` (this repository).

- Generated projects whose tests only import what they test: the same narrow change runs 5 test files at 1,121 and at 110,516 cases (2 to 12 s). At one size, 5,541 cases, a narrow change takes 7 s, one inside a module 59 s, one in the shared core 162 s.
- UKit repository itself: a change to one source file still selects nearly every test file. 513 of them start processes and 427 list folders, so what they read cannot be named beforehand, and a full run took 12.8 to 14.3 minutes when this was written. For 5.2.87 it is 136.5 minutes with 4 test workers for 2858 files (`v5-b48-l7-corpus-warm.json`; machine also in other use), and 12.6 minutes when nothing changed. A project whose tests do the same gets the same answer: correct, but not faster.

## Starting the native program on a new machine

Six hosted machines were created for the measurement and started the program before anything else of this repository
(`v5-b48-l7-first-start.json`, `scripts/bench/uve-first-start.mjs`). Times in milliseconds: the first start ever on that machine,
the median of the fifty starts that follow, the first start of a fresh copy of the file, and the median start of a plain system
program for comparison.

| System | First start | Later starts | Fresh copy | System program |
|---|---|---|---|---|
| darwin-x64 | 4.1 | 4.73 | 4.33 | 6.08 |
| darwin-arm64 | 3.95 | 4.84 | 7.65 | 5.52 |
| linux-arm64-gnu | 1.05 | 0.94 | 1.01 | 1.02 |
| linux-x64-gnu | 1.6 | 1.49 | 1.57 | 1.72 |
| win32-arm64 | 21.61 | 8.53 | 28.33 | 18.27 |
| win32-x64 | 11 | 6.29 | 22.14 | 13.37 |

On macOS and Linux a first start costs about as much as any later one. On Windows it is slower than later starts (22 against
9 ms on arm64, 11 against 6 ms on x64); a fresh copy costs more there because the system checks a file it has not seen.

## What the native program changes in a working day

One project of 5,541 cases in 255 files went through the same shipped commands twice, once with the native program and once with
`UKIT_NATIVE=0` (`v5-b48-l7-kernel-workflow.json`). Wall time of the test run that follows each change, in seconds, with the number of
test files that ran:

| Situation | With the program | Without it |
|---|---|---|
| First run of everything | 106.0 (255) | 99.0 (255) |
| Nothing changed | 1.6 (0) | 82.7 (255) |
| Change of an isolated file | 5.5 (5) | 76.4 (255) |
| Change of one file of a module | 4.9 (5) | 94.7 (255) |
| Change of a file many modules use | 23.4 (57) | 94.2 (255) |
| Change of the shared core | 102.6 (249) | 106.4 (255) |

The gain does not come from faster arithmetic: a single impact query takes 94 ms in Rust and 91 ms in a warm JavaScript process on this
repository. It comes from what the engine allows: only the native program may decide that a test can be left out or an earlier pass be
used again. Without it every change runs every test. A first run and a change of the shared core gain nothing. The machine was busier
during the runs with the program (load 88) than during the runs without it (load 37), so the difference is not made by the load.

## Ranking on observed failures (offline, 2026-12-23)

The study above used a stand-in label. This one runs the tests. For each commit of commander.js that changed code and tests, all tests
ran on the code of the commit and again on the code before it; a test file that passed on the first and failed on the second is an
observed failure. Of 700 commits, 94 commits gave one. A model for a commit is fitted only on earlier commits.

| order | mean APFD |
|---|---|
| alphabetical | 0.62 |
| the order UKit ships | 0.66 |
| learned (two features) | 0.74 |

The gain is 0.08 (95 % interval 0.03 to 0.14); the learned order was better on 44 commits and worse on 39. Limits: one repository,
small test files, and failures that the commit itself repaired. The product does not use the learned order.
Raw data: `docs/release/evidence/v5-b48-l7-verified-outcomes.json`; script: `scripts/bench/uve-verified-outcomes.mjs`.

## Large projects on hosted runners

Raw data: `docs/release/evidence/v5-b48-l2-scale-hosted.json` (CI run 51343498030, `scripts/bench/uve-scale-shipped.mjs`). Hosted Linux
machines with 4 cores and 16 GB that did nothing else. Seconds from the edit to the verdict, index update included, one run per cell:

| Cases | First run of everything | Nothing changed | Change of an isolated file | Change inside a module | Change of the shared core |
|---|---|---|---|---|---|
| 27,641 | 6.8 min | 2.3 | 5.7 | 8.8 | 6.8 min |
| 55,266 | 14.5 min | 4.7 | 9.2 | 32.0 | 14.5 min |
| 110,516 | 22.7 min | 6.7 | 12.1 | 12.0 | planned only |

Larger stress case: 165,766 cases in 7,505 files, planned only. A full index takes 12.1 s, an update after one edit at most 1.9 s (10.4 s
when a test file is added), a plan 5.3 to 6.4 s with at most 594 MB. It had no earlier run, so every test stayed required.

## Index times and the limit on index work

The records of the hosted runs, the local ones (`v5-b48-l2-scale.json`) and the ones of real projects (`v5-b48-l2-real-repo.json`) are older than the limit on
index work: since then an index build or update uses a quarter of the processors, 1 to 4, where it used all of them. The effect was
measured afterwards on generated projects (`docs/release/evidence/v5-b48-l2-index-threads.json`, 10 processors, busy machine, 9 rounds,
fastest round in seconds):

| Cases | Step | All processors | A quarter (2 threads, as shipped) | One thread (what 4 processors get) |
|---|---|---|---|---|
| 27,641 | full index | 0.72 | 0.75 | 0.81 |
| 27,641 | update after one edit | 0.23 | 0.25 | 0.29 |
| 110,516 | full index | 5.4 | 5.6 | 5.8 |
| 110,516 | update after one edit | 0.75 | 0.71 | 0.72 |

So the limit adds at most 0.4 s to a full index and less than 0.1 s to an update here, less than the rounds differ among themselves; no
target below depends on it. The hosted machines were not measured again.

## Speed targets

These are engineering targets, not guarantees. How long a change takes depends on how many tests it really affects, on what the tests do
and on the machine. No target is reached by leaving out a required test.

| Target | Measured | Met |
|---|---|---|
| Narrow change, warm project: 15 to 60 seconds | 2.5 to 19.9 s at six sizes from 1,121 to 110,516 cases | yes |
| Change inside a module: 1 to 3 minutes | 9.0 to 59.7 s up to 11,066 cases, 8.8 to 32.0 s from 27,641 to 110,516 | yes |
| Broader change: 3 to 10 minutes where the hardware allows it | shared core, nearly every test: 28.8 s to 4.3 min up to 11,066 cases, 6.8 min at 27,641 | yes, up to 27,641 cases |
| The same at 55,266 cases | 14.5 min on 4 cores; the tests alone need 40.4 minutes of processor time, so 4 cores cannot finish them in 10 | no |
| Release verification of UKit: under 10 minutes | 70.6 min for 5.2.87 (`v5287-final-check.json`, every phase executed); the test files alone, unchanged since a full pass, 12.6 min | no |

In UKit's own repository a change to one source file still selects nearly every test, so the first three rows do not describe it.

## Static and runtime impact as inputs of a trained order

`scripts/bench/uve-runtime-rank-study.mjs`, record `docs/release/evidence/v5-b48-l2-runtime-rank.json`. In 48 small tests of this repository
40 single-line faults were planted in 30 source files, in functions that at least one of the tests executes, and the tests were run each
time. 108 other faults were tried and not used: no test failed, or more than half did. Static impact is the import distance; runtime impact
is the share of a file's executed functions that a test executes. For each file the model is trained on faults in other files only.

| Order | Mean APFD |
|---|---|
| Shortest first | 0.507 |
| Static impact | 0.955 |
| Runtime impact | 0.974 |
| Trained, static only | 0.951 |
| Trained, runtime only | 0.974 |
| Trained, both | 0.973 |

The trained order is not kept: it is no better than runtime impact alone (difference -0.002, 95% interval -0.007 to 0.003). Runtime impact
orders slightly better than static distance here, but it needs a coverage run of every test first, and the faults were chosen in executed
code, which favours it. The shipped order stays the simple one.

## After killed processes and after a restart of the machine

Raw data: `docs/release/evidence/v5-b48-l2-restart.json` (CI run 51376687909, `scripts/bench/uve-restart-vm.sh`). A virtual Linux machine
with 4 cores, 100 test files with 2,000 cases, one run per step. Index refresh and verification are added up; memory is the peak of the
whole process tree. "Shared change" adds an export to a module that 96 of the 100 files depend on.

| Step | Files run | Time | CPU | Memory | Read from disk |
|---|---|---|---|---|---|
| First verification | 100 | 33.7 s | 90 s | 452 MB | 0 MB |
| Nothing changed | 0 | 0.9 s | 1.1 s | 138 MB | 0 MB |
| Shared change, run killed halfway, started again | 96 | 32.6 s | 88 s | 469 MB | 0 MB |
| Nothing changed | 0 | 0.9 s | 1.1 s | 136 MB | 0 MB |
| Orderly restart, nothing changed | 0 | 1.1 s | 1.2 s | 166 MB | 27 MB |
| Shared change | 96 | 32.2 s | 87 s | 454 MB | 9 MB |
| Shared change, power cut halfway, started again | 96 | 32.5 s | 88 s | 455 MB | 37 MB |
| Nothing changed | 0 | 0.9 s | 1.1 s | 134 MB | 0 MB |

Stored results survive the restart: the first verification after it runs nothing and takes 0.2 s longer. A killed run or a power cut costs the
interrupted run once more, because its unfinished results are not used; there is no repair step and nothing to clean up by hand.
