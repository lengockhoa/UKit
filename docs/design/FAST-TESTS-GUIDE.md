# Fast tests guide

Goal: lower per-file wall time without losing coverage (never delete a test, never weaken an assertion).

## Baseline (full run, 1074 files, 16810 tests, 3023 file-seconds)
Top 20 files = 47% of time, top 100 = 76%. 11874 tests under 50 ms total 78 s; 670 tests over 1 s total 1816 s.
Cost is concentrated in few slow tests: spawned bash hooks, repeated install/template copy, real waits.

## Profile of the pilot files (this machine, heavily loaded: load average 25-75)
| file | cases | finding |
|---|---|---|
| tests/integration/installPipeline.test.js | 149 | sum 273 s here; median test 1.7 s. A fresh `runInstallPipeline` costs ~3.5 s, a clone of the installed tree ~1.2 s with node cp (471 files, 8.5 MB). Every test installs from scratch. |
| tests/index/interjectionTaskContinuity.test.js | 7 | ~85 hook spawns (bash -> node); the allowlist test spawns 2 hooks per prompt over ~75 prompts. |
| tests/cli/markerStoreMigration.test.js | 12 | 3.1 s here; two tests wait 300 ms / 600 ms by design (observation window); rest in-process. The 131 s baseline was load/contention, not logic. |
| tests/hooks/skillRouterHook.test.js | 158 | one corpus test loops a spawned hook over a route corpus, twice per prompt (A/B arms). |

## Patterns
1. Hoist identical setup to `beforeAll`, clone per test with `cloneTree` (`tests/helpers/fastFixture.js`: APFS `cp -c` / Linux `--reflink=auto`, plain copy fallback; clones cannot cross volumes, so the helper falls back).
   Applied to interjectionTaskContinuity (runtime+index template copy per test -> once).
2. Install-once snapshot: for installPipeline-style files whose tests only read an installed tree, run the install in `beforeAll`, clone per test. Tests that assert on the install call itself (return value, dry-run, upgrade paths) keep calling it.
3. Real waits -> fake timers or condition polling (poll a predicate with a short interval and a deadline). Keep a wait only when the wait IS the behaviour under test (marker migration observation window), and keep it short (`observeMs`).
4. Logic tests call the module in-process; keep a SMALL spawned set per hook as the boundary contract. Document which test keeps the boundary in a comment.
5. Corpus over a spawned hook: bulk in-process, sampled spawned subset; or `test.each` so each case reports and can be split into files.
6. Split giant files so batches balance; case-count limits per category live in the single budget table ("Sizes and budgets" in [testing-quality SKILL.md](../../template_project/.claude/skills/testing-quality/SKILL.md)).

## Anti-patterns
- `beforeEach` that installs or copies the template tree.
- spawn inside a loop (`for (...) { execFileSync(hook) }`).
- `setTimeout`/`Atomics.wait` over 200 ms as a synchronisation mechanism.
- Asserting only that a spawned process ran, instead of testing the function it calls.

## Equivalence proof checklist (per converted file)
- [ ] case count after >= before (`vitest run --reporter=json`, count assertionResults)
- [ ] each old assertion maps to a new one (same matcher, same expected value)
- [ ] 3 runs each, median wall time, on an idle machine
- [ ] optional mutation: flip one condition in the target module; converted test must fail
- [ ] one spawned end-to-end test per hook remains

## Audit and ratchet (test-batches audit)
Static rules (new files enforced; legacy advisory): `real-sleep` (>200 ms), `per-test-install` (install/template copy in beforeEach), `spawn-in-loop`.
Wall-time rules use `.ukit/storage/test-batches/history.json` (`ms`, `msRuns` = last 7 runs, written by `test-batches run`):
- `file-over-time-budget`: median of newest 3 runs > budget. Budgets: see the single table in [testing-quality SKILL.md](../../template_project/.claude/skills/testing-quality/SKILL.md) ("Sizes and budgets"). Enforced for new and changed files; legacy files advisory. Override: `.ukit/storage/test-batches.json` `{ "timeBudgetsMs": { "unit": 3000 } }`.
- `file-time-regression`: newest-3 median > history median (earlier runs) x1.5 + 500 ms, needs >=2 earlier runs. Enforced for ANY file (the ratchet). Exceptions map still applies.

## Measured gains
See the pilot report in the commit message / task report. Honest note: measurements were taken on a machine under a concurrent release verify (load 25-75), so wall times are noisy; interjectionTaskContinuity showed no reliable gain from the setup hoist (36 s vs 36-57 s) because spawn cost dominates; the real saving there needs pattern 4/5 (in-process routing for the allowlist prompts).

### Wave-1 measured results (same load window, single runs, load 5-13)
| file | cases before -> after | wall before -> after | sum of per-test durations |
|---|---|---|---|
| installPipeline.test.js -> 11 files `installPipeline.*.test.js` (all <=20 cases) | 149 -> 149 | 51.4 s -> 44.7 s (serial, no file parallelism); 24 s with default file parallelism | 58.2 s -> 66.3 s (clone cost is inside tests, install-once cost sits in the first test of each file) |
| interjectionTaskContinuity | 7 -> 7 | 41.3 s -> 34.0 s | allowlist test 35.7 s -> 24.8 s |
| skillRouterHook.test.js -> 6 files `skillRouterHook.p1..p6` | 158 -> 159 (+1 in-process 100-prompt corpus) | 103.4 s -> 33.1 s serial | corpus test 45.8 s -> ~7 s |
Notes: installPipeline gains are modest per file (88 of 149 tests use `installFromGolden`; the golden install is paid once per file, 7+ files). The main benefit is balance: the 149-case file became 11 files that parallelise. skillRouterHook is the real win (the corpus spawn loop, 200 hook spawns, was cut to 24 + one in-process 100-prompt pass). interjection: the classifier is inline in skill-router.sh (no importable function), so the spawned hook per prompt stays; only the per-prompt `doWork()` spawn was replaced by a snapshot restore.

### Wave-1 item 3 (median of 3 serial runs, same machine)
| file | cases before -> after | wall before -> after | result |
|---|---|---|---|
| handoffProvenance | 36 -> 36 | 61.7 s -> 16.3 s | converted: golden `.claude` clone (`cloneTree`) per test; four `setTimeout(10500)` replaced by back-dating leftover `.lock`/`.reclaim-*` mtimes |
| releaseCompletionEvidence | 63 -> 63 | 46.0 s -> 28.7 s | converted: repo + bare remote + routed prompt built once, cloned per test, origin URL repointed |
| nativePublicationRouting | 90 -> 90 | 32.8 s -> 32.6 s (1 run) | reverted: time is the ~90 spawned router hooks, setup is not the cost |
| telemetryAuditRouting | 42 -> 42 | 14.1 s -> 14.8 s (1 run) | reverted: time is the 42 spawned router hooks (one per prompt, two with `prior`) |
Mutation proof: releaseCompletionEvidence fails when the tag/candidate check in `releasePublicationMissing` is disabled (1 test fails). handoffProvenance fails 15 tests when `resolveCursorApplicability` returns NOT_OWNED instead of OWNED.
Honest caveat: handoffProvenance still passes with the 10.5 s wait removed entirely (also before the change was verified by mutating LOCK_STALE_MS, which did not fail it), so the waits were not load-bearing; the back-dating keeps the stated state. releaseCompletionEvidence stays above the unit case budget in the SKILL.md table (45 static estimate): legacy advisory, split deferred.
