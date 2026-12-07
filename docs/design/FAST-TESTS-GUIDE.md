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
6. Split giant files (>40 unit, >20 integration cases) so batches balance.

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
- `file-over-time-budget`: median of newest 3 runs > budget. Budgets: unit 2 s, integration 10 s, app-heavy 30 s, e2e 30 s. Enforced for new and changed files; legacy files advisory. Override: `.ukit/storage/test-batches.json` `{ "timeBudgetsMs": { "unit": 3000 } }`.
- `file-time-regression`: newest-3 median > history median (earlier runs) x1.5 + 500 ms, needs >=2 earlier runs. Enforced for ANY file (the ratchet). Exceptions map still applies.

## Measured gains
See the pilot report in the commit message / task report. Honest note: measurements were taken on a machine under a concurrent release verify (load 25-75), so wall times are noisy; interjectionTaskContinuity showed no reliable gain from the setup hoist (36 s vs 36-57 s) because spawn cost dominates; the real saving there needs pattern 4/5 (in-process routing for the allowlist prompts).
