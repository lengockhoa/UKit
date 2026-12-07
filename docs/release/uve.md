# UVE - Universal Intelligent Verification Engine

Single engine: `template_project/.claude/ukit/index/uve.mjs` (dependency-free ESM; single source, no src/ twin), wired into
`test-batches.mjs` as `plan|run --changed [--since <ref>] [--explain [file]] [--json]`. Discovery, batching and execution reuse the existing runner.

## Invariant
Every test file the runner lists gets exactly one status: `executed`, `cached`, `unaffected` or `required`. `assertInvariant` throws if the sum differs from
the universe or a file is dropped/unknown. A ranker can only add `required`; removals are ignored and recorded.

## Impact model
Changed files = git (staged + unstaged + untracked) vs `--since`/HEAD, minus UKit-generated paths (`docs/memory/topics/**`, `.cache/**`,
`.ukit/storage/**` except `config.json`). Reverse import closure over `.cache/index/imports.json` selects affected tests.

All tests become `required` when: index missing/inconsistent/older than a changed file or content hash mismatch; changed file not in the import graph or
deleted; package.json, lockfiles, vitest/jest config, test setup, `tests/helpers|fixtures`, `.env*`, `native/`, `prebuilds/`, claude settings, node-version
pins; non-literal `import()`/`require()` in a changed file; node/platform change since the last UVE run. Files with a non-literal dynamic load, an unresolved
import, or a textual reference to a changed file's basename are treated as extra seeds. A test the runner lists but the index lacks is `required`.

## Evidence and gate
`.ukit/storage/uve/evidence/<sha256>.json`, key = test content + transitive closure hashes + runner/version + config + lockfile + fixtures + node/platform + schema.
A record is reusable only with a UVE-written receipt (run id, exit 0, result count >= 1, project id, not partial) and a valid integrity hash; otherwise it is ignored.
Writes are atomic; LRU-pruned. `run --changed` skips unaffected tests only when `docs/release/uve-evidence/gate.json` (integrity + rules-hash checked) records
>= 1 seeded fault and 0 missed. No gate file exists yet, so the default is: run the full set and report what would have been skipped. A closed receipt
(missing results, collection error, incomplete batch) can never yield PASS.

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

## Recovery bench (`scripts/bench/uve-recovery.mjs`, raw: `uve-evidence/recovery-2026-12-07.json`)
Darwin arm64, 10 cores, Node 22.22.1, 5000 files (~2 KB each), 6 writers, one run per scenario, so indicative only. Wall = recovery process
spawn to exit. RSS: JS = recovery process; native = peak of the `ukit-native` child (via `/usr/bin/time`).

| scenario | JS twin | native |
|---|---|---|
| (a) SIGKILL 6 writer process groups mid-update, then recover | 202 ms, 81.5 MB, consistent, warm (not cold) | 141 ms, 20 MB, consistent, warm |
| (e) dead-owner lock left behind | 204 ms (reclaimed at once) | 10.01 s (native not yet ported, timeout) |
| (b) delete whole `cache/` then rebuild | 199 ms (warm read 190 ms), generation back to 1 | 133 ms (warm 129 ms), generation 1 |
| (c) corrupt checkpoint: truncated / garbage pointer, segment bit flip, segment deleted | all 4 detected (`checkpoint-corrupt`, `segment-digest-mismatch`, `segment-missing`), full rebuild 189-234 ms | all 4 detected, 120-152 ms, 18-19 MB |
| (d) 6 recoverers + 6 mutating writers racing from a corrupt pointer | 1426 ms wall, 6 superseded / 0 committed, generation 3, consistent | 1217 ms, 5 superseded / 1 committed, generation 4, consistent |

"Consistent" = `checkState`: pointer parses, generation >= 1, segment digest matches, every entry hash equals the file on disk (in (d): one of the values a
writer could have written), no pass/fail fields in the segment, no stray lock/tmp. Cold rebuild is not slower than a warm read (see kernel decision doc).
Recovery never produced a `provenUnaffected` entry or test results (`evidence = {testResults:null, source:'graph-state-only'}`) in any run.

Stale owner lock (req 667). Before the fix, a SIGKILLed owner's `checkpoint-<id>.lock` made recovery wait for the 10 s age timeout
(measured 10.35 s, 7 attempts, native, 300 files: `recovery-stale-lock-native-2026-12-07.json`, kept as the "before" artifact). The lock now records
`{pid, host, token, at}` (token = linux boot id + `/proc` starttime, darwin `ps -o lstart`; none on win32). The JS twin reclaims at once when the owner is
provably dead: same host and `process.kill(pid,0)` gives ESRCH, or the pid is alive but its start token differs (pid reuse). Unknown / alive / other host /
legacy lock without host => the 10 s age timeout stays as fallback. Scenario (e) (`dead-owner-lock-reclaim`, dead pid, 5000 files, same raw artifact):
**JS twin 204 ms (1 attempt), native 10.01 s (6 attempts)**. The native Rust kernel (`native/crates/ukit-core/src/impact.rs`, `OwnerLock::acquire`) owns its own
lock path and has NOT been changed: no Rust toolchain (`cargo`/`rustc`) is available on this host, and the shipped prebuilds cannot be rebuilt. Until it is ported
(same record fields + `kill(pid,0)` ESRCH + token check), native recovery after a kill that leaves a lock still costs up to ~10 s. Locks written by the native
kernel (no host/token) are still read correctly by the JS twin and fall back to the timeout. The leftover lock is timing-dependent: in the 5000-file kill run none was
left. An orphan `.tmp` is not cleaned by recovery (harmless, unreferenced). `recovery-small-2026-12-07.json` is the 300-file run.

**What "full system restart" is here: simulated.** SIGKILL of every writer process group (no flush/atexit) followed by a brand-new recovery process.
The OS file cache was NOT dropped on this host (`sudo -n purge` needs a password; recorded as `fsCache.dropped=false`), so recovery numbers are warm-page-cache.
Not simulated: reboot, power loss / lost un-fsynced writes, disk errors, other OSes (Windows/Linux unverified). Single machine, single run.
Lock-owner tests: `tests/native/impactLockOwner.test.js` (5 cases: dead pid < 1 s, live owner not stolen, no token / other host / legacy fall back, pid-reuse token mismatch).
Regression tests: `tests/native/impactRecovery.test.js` (14 cases: corruption kinds, cache deletion, dead-owner lock, no pass/fail evidence, racing/killed writers; both engines).

## Open gaps
No gate written; larger seeded set needed. Index must be refreshed after each edit or everything is `required` (by design). Python/cargo adapters use the
file universe but the import graph is JS/TS only, so non-JS projects fall to all-required. Plain `run` records receipts only, not a UVE plan.
