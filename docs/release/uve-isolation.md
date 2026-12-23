# UVE worker protocol, isolation and persistent-vs-fresh decision

Scope: owner requirements 591-650, 779-780, 784-785, 787. Code: `template_project/.claude/ukit/index/`
`test-batches-adapters.mjs` (`adapterManifest`), `uve-worker-protocol.mjs`, `uve-worker-hygiene.mjs`,
`test-batches.mjs` (`isolationPolicy`). Evidence: `docs/release/evidence/uve-isolation-bench.json`
(regenerate: `node scripts/uve/bench-isolation.mjs`).

## Protocol v1 (summary)
- Request: `protocol, requestId, attemptId, actionId, projectId, snapshotId, candidateId, adapter, tests[], inputs, env, timeoutMs`.
  The batch process inherits the caller's environment; secret values are removed from its saved output (`redactSaved`).
- The runner writes the control frames itself, to `<batch>/control.jsonl`, from the framework's report after the process has
  ended; test stdout/stderr go to a log and are never read for frames. `runBatch` is the only place that starts a batch.
- Receipt binding: a frame counts only when requestId, attemptId, actionId, snapshotId and candidateId all match AND the
  final frame's `executed` equals the requested test ids exactly. Late frames from a previous attempt, other action or
  snapshot, and partial scopes are rejected (`infra-failure`, `incomplete: true`).
- Statuses: `ok | test-failure | infra-failure | cancelled | timeout`. Crash, signal, broken/half-written frame, missing
  final frame, oversize frame, contradictory final status -> `infra-failure`, never PASS.
- Max frame 256 KiB; large results are chunked (`chunkResults`) with gapless `seq` checked against `final.chunks`.
- No silent retry: a failed attempt is reported as it is; running the batch again is a new `attemptId` of the same `actionId`.
- Cancel/timeout have two acks: `cancel-received` (kill issued) and `tree-cleaned` (process tree confirmed gone).
  Only `resourcesReleasable === true` (second ack) lets a scheduler release the slot.

## The kernel's end of the protocol
The Rust kernel decides which tests a change can reach and keeps the last verified state; it starts no test process, on purpose
(`docs/design/UVE-KERNEL-DECISIONS.md`). What it exchanges with the adapters therefore crosses two versioned links, and the
runner relays between them:

| Step | Sender -> receiver | Message | Bound by |
|---|---|---|---|
| 1 | runner -> kernel | `{v:2, requestId, projectId, snapshotId, candidateId, op:"impact", payload}`, one JSON line on stdin | `v` negotiated from the handshake's `protocols` |
| 2 | kernel -> runner | `{v:2, requestId, candidateId, status, payload:{plan, provenUnaffected, state}}` on stdout, progress lines before it | both ids echoed, otherwise `id-mismatch` |
| 3 | runner -> adapter | batch request, protocol 1 (above): the tests the plan leaves to run, never one the kernel proved unaffected while the gate is open | same `projectId`, the plan's `candidateId` |
| 4 | adapter -> runner | frames and receipt, protocol 1 (above) | all five ids and the executed scope |
| 5 | runner -> kernel | `impact` with `persist:true` under the plan's `candidateId`, only when every receipt is `ok` and the tree did not move | step 1 and 2 again |

Without step 5 the kernel keeps the older state, so the next plan names the same tests again: a failed, partial, cancelled or
forged batch cannot advance it. The kernel's own error codes and statuses are in `native/crates/ukit-core/src/protocol.rs`
(`STATUSES`, `ERROR_CODES`) and mirrored in `lib/native.mjs`. Held by `tests/trace/b48/l2-kernel-protocol.test.js`.

## Hygiene contract
An action leaves its worker as found: no new globals, active handles/resources (timers), process listeners or env
changes (`checkAction` / `detectLeaks`, uses `process.getActiveResourcesInfo` / `_getActiveHandles` when present and
reports what it could not observe). A dirty worker is retired. Recycling (`shouldRecycle`) is by action count (50) or RSS
(1024 MB) and never while an action is in flight. Tree kill: POSIX process group; Windows `taskkill /pid N /T /F`
(unit-tested by injection only; not executed on Windows).
The batch processes of `test-batches.mjs run` are started and stopped by the native `execute` op when the program is present:
a process group on Unix, a job object that closes with the program on Windows (`native/crates/ukit-core/src/process.rs`).

## Benchmark (real tests: the 20 smallest of `tests/index`, 267 cases, vitest 2.1.9, node 22, 10 CPUs, darwin)
| mode | wall ms | notes |
|---|---|---|
| fresh process per file (20 procs) | 21379 | after a discarded warm-up pass (an earlier run without warm-up measured 57020) |
| one process per batch (current) | 10139-11101 | 1 process |
| persistent reuse (`--pool=forks singleFork isolate=false`) | 8472 forward, 7302 reversed | 1 process |

Order dependence: outcomes identical across fresh / batch / reuse forward / reuse reversed (0 differences). Reuse is
1.39x faster than the best per-batch observation (cold effects removed by a discarded warm-up pass).
Batch sizing: 5 small batches of 4 files total ~11.4 s (cold) / 11.6 s (warm) vs one 20-file batch 10.8 s / 11.1 s; on a re-run after a 1-file change: the containing small batch costs 3.4 s for the
containing small batch vs 10.1 s for the large batch (extra 6.7 s). Numbers vary +-10% run to run on a shared machine.

## Decision (one automatic policy)
Persistent reuse only if (a) the adapter manifest declares `isolation.reuseSafe === true`, and (b) bench evidence shows
it measurably faster (>=20%) AND no order dependence. Otherwise fresh-process batching, with the reasons listed in
`isolationPolicy().reasons`, recorded in `manifest.json`, `summary.isolationPolicy` and the `plan` output.

Result: the sample satisfies (b) for vitest, but every manifest keeps `reuseSafe: false`. Twenty small files of one repo
cannot prove that `isolate: false` is safe for other suites (module singletons, globals, ports), and the bench
only showed absence of observed dependence, not independence. So the default stays unchanged (fresh process per batch);
`isolationPolicy('vitest', { evidence })` would only switch once a manifest is flipped on broader evidence. Persistent
reuse is NOT wired into `runSuite` execution; only the decision and diagnostics are.

## Designs of other systems: what was taken over and what was not
Evaluated on 2026-12-23, after the code was written, against the public documentation: nexte.st (how it works, why process per test),
pantsbuild.org (Python test goal), bazel.build (persistent workers), buck2.build (modern DICE). No code and no component of them is
used. "Held by" names the test that fails when the statement stops being true.

| Design | Principle there | In UVE | Why | Held by |
|---|---|---|---|---|
| nextest | every test has its own process, so global state and environment never cross | partly: a new process per batch, and one of its own for a file that left state changed | start-up: see the measurement below and the batch benchmark above; only what was seen leaking pays for it | l1-events#UVE:631 the report names the file |
| nextest | a crash or a timeout ends one test, not its neighbours | partly: it ends the batch; files without a result are never passed | same cost; safety comes from accounting, not from the process | l1-adapter-contract#UVE:407 |
| nextest | list first, then run exactly what was listed | taken | a runner that skips something must be noticed | l1-adapter-contract#UVE:407 |
| nextest | sharing in-process locks between tests stops working, so limits belong to the runner | taken: exclusive resources are declared and held by the runner, across projects | a port or database is shared by processes, too | l1-cancel#UVE:272 only runs that need |
| Pants | one file is one process and one cache entry | partly: one file is one unit of selection and evidence, not of processes | a framework start per file is the largest cost of small files | l1-protocol#UVE:613 |
| Pants | files share a process only when both carry the same `batch_compatibility_tag` | not taken as a tag: the runner compares state before and after each file and repeats the later files in a new process when it changed | nobody has to know the tag; a changed plain variable in a module is not seen, a tag would cover it | l1-events#UVE:625 the files after one |
| Pants | unknown compatibility means not together | taken for reused processes: other fixtures, other configuration or an unknown runner get a new one | reuse is an optimisation, never needed | l1-reuse#UVE:636 |
| Pants | a batch is cached as a whole, so a small batch is worth more later | not taken: results are stored per file, also from a shared process | a change of one file costs one file; a file that passes only thanks to an earlier one is found by the state check or by the next full run, not by the key | l1-records#UVE:637 |
| Bazel | a worker answers framed requests on a channel of its own; anything else written there is an error | taken | test output must not look like a result | l1-worker#UVE:618 a worker of another protocol |
| Bazel | workers keep warm state and may carry it over; sandboxing is optional | not taken by default: no process is reused unless asked for and proven | measured gain too small and one lost report, see above | l1-reuse#UVE:626 |
| Buck2 DICE | typed keys; the dependencies read by a computation are recorded while it runs | partly: files, tests and actions have keys; dependencies come from the index and, in a learning run, from observation | a computation graph of our own is not justified by the measured share of graph time | l1-reads#UVE:144 vitest |
| Buck2 DICE | a recomputed value that is equal stops the invalidation | partly: in the index, yes (rows parsed equal leave what is derived from them alone); for the choice of tests, no, there equality is decided on the bytes of a file | an equal parse result does not prove equal behaviour | l1-graph-change#UVE:548 |
| Buck2 DICE | one owner process, one transaction per command, requests in flight shared | not taken: every command is a short process; writes are made safe by content names and compare-and-swap | a warm process saves nothing here, see UVE-KERNEL-DECISIONS.md | l1-evidence#UVE:254 |

Order of the work for DICE: these three rows were committed on 2026-12-23 at 11:38 (`20bc7e114`). The program that decides which stored
results stay valid, `select`, was written afterwards (`32fa886b9`, 19:30) and replaced the selection in JavaScript; there is no second
selector. It follows the rows: every test has a key made of what it reads, a doubt means "run", and equality is decided on bytes. The
older `impact` walk (2026-12-07) was written without this evaluation. It is one input of `select` and cannot spare a test by itself.

## Persistent reuse + fixture affinity in the batch runner (requirements 779-780, 787)
Code: `test-batches.mjs` (`fileAffinity`, `buildAffinity`, `planBatches({affinity, persistent})`, `runWithReuseGate`),
vitest adapter `reuseArgs`. Flags (CLI or `.ukit/storage/test-batches.json`): `--fixture-affinity` / `fixtureAffinity`,
`--persistent-workers` / `persistentWorkers`; both default **off**. Pytest/jest/cargo have no `reuseArgs`: always fresh.
- Affinity: files are grouped by nearest config scope + the set of shared helper/fixture/setup modules they import
  (static scan); sorted by (risky, key, file) so the plan is deterministic and the union equals the input
  (`verifyPlan` still enforced). Files touching global state (chdir, env writes, stubGlobal, resetModules, vi.mock,
  process.on, listen) are solo batches when persistent reuse is on.
- Persistent: only non-solo whole-file batches run with `--pool=forks singleFork isolate=false`. `runWithReuseGate`
  accepts the reused result only if clean; otherwise the batch re-runs in a fresh process (authoritative). If the fresh
  run is cleaner the worker is marked dirty and every later batch runs fresh (contamination recycle, 787);
  `shouldRecycle` also retires it at 50 actions / 1024 MB. Recorded in `summary.persistentWorkers`.
- Tests: `tests/index/testBatchesAffinity.test.js` (9 cases).

Measurement, this repo's full suite (1134 files), one run per mode, sequential, raw data in
`docs/release/evidence/uve-persistent-affinity-bench.json`:
| mode | wall s | batches | passed/failed | new failures vs fresh | verdict |
|---|---|---|---|---|---|
| fresh process per batch | 3422 | 116 | 16653 / 67 | - | FAIL (67 pre-existing) |
| fixture affinity | 3215 (-6%) | 136 | 16656 / 64 | 0 | FAIL (same pre-existing set, 3 fewer) |
| affinity + persistent | 2509 (-27%) | 242 | 16574 / 59 | 0 | INCOMPLETE (batch 14: no JSON report) |

Decision: both stay **off**. Persistent was faster but INCOMPLETE and only 5 batches were actually reused (recycle
limit 50 actions), so the gain is confounded with the smaller batches and cache warmth; affinity's 6% is within the
+-10% noise of an unreplicated run and the failure set moved by 3, so the baseline itself is nondeterministic.
Limitations: single run per mode, no warm-up pass; the 67 baseline failures were not investigated; batch 14's missing
report was not root-caused; affinity is a static import scan (dynamic imports and non-relative helpers are not seen);
the Windows/Codex/omp paths use the same Node runner (no engine-specific code) but were not run separately.

## Files that share one process: limits, state and leaks
- File limit: `--file-timeout-ms` (or `fileTimeoutMs` in `.ukit/storage/test-batches.json`; off by default). A file that runs
  longer ends its batch with `file-timeout` and its name. Vitest and pytest only; Jest and cargo keep the batch limit.
- State: the pytest plugin compares environment, working directory, `sys.path`, replaced modules, threads and open
  connections before and after each file. When a file left them changed, the files after it run again in a new process and
  that result counts (warning `state-left-changed`); from the next run on that file has a process of its own, until it is
  clean again. A changed ordinary variable inside a module is NOT seen.
- `detect-leaks` names open files, sockets, sqlite connections, servers, timers, threads and child processes per file.
- Timing is split into process start-up, and per file loading, fixtures and cases (`startupMs`, `fileSplit`).
- `load` says per batch whether it was bound by processor, memory, input/output or waiting. It is a figure of the whole
  process; a file gets it in the history only when it ran alone.
- `run --events` prints one JSON line per step (`run-start`, `batch-start`, `file-start`, `file-end`, `batch-end`, `result`).
- Problems of a run are listed in `problems` with an area and a stable code (`ERROR_TAXONOMY` in `test-batches.mjs`).

## Files outside the project (UVE:283, 284)
`.ukit/storage/test-batches.json`: `{ "fileAccess": "restricted", "fileAccessAllow": ["../shared-fixtures"] }`; for one run `UKIT_TEST_FILE_ACCESS=restricted` (or `open`).
A restricted batch cannot read or write the content of files in home folders and on other disks, except the project, its linked packages, temporary folders,
the tools on `PATH`, tool caches and the declared paths. A test that leans on another file fails, and the report names the closed folders and the setting.
- **Where it works:** macOS (`sandbox-exec`, 24.2) and Linux with `bubblewrap` 0.12 (Debian 12 container that allows user namespaces); both ran `tests/trace/b48/l7-file-access.test.js`.
  Elsewhere (Windows, no bubblewrap, a container without namespaces) the run goes on open and says `file access was NOT restricted: <reason>`.
- **Off by default.** A test may read a file in the home folder on purpose, and UKit cannot know that; turning this on for everyone would fail such suites. In an open run a
  visible outside access still makes the test ineligible for reuse. A pass made with open files is not reused for a restricted run, nor the other way round.
- **Not covered:** listing the tests (`vitest list`, `pytest --collect-only`) runs without it; file names and sizes stay visible on macOS; `/tmp`, `/etc` and `/usr` stay open; the network is not limited.

## Adapters: what ran, and where

Every adapter passes the same contract against the real framework: it finds the test files, runs them, counts passes, failures and
skips, names the failing test, never passes a file that cannot be loaded, stops a test that does not end, leaves no process behind,
and its requests and receipts are valid protocol v1. The contract is `tests/trace/b48/l1-adapter-contract.js`; Jest, Playwright
and JUnit are no dependency of this repository, so their runs are recorded with `scripts/bench/uve-adapter-lab.mjs` in `evidence/v5-b48-l1-adapter-lab.json`, and a
test asks for a new run when the code of an adapter changes. Every adapter also ran a project written by others (vitest: `ufo`,
Jest: `commander` 14, pytest: `itsdangerous`, cargo: `semver`, Go: `Masterminds/semver`,
JUnit under Maven: `jsemver`, Playwright: `mswjs/playwright`) with the result of the own command of that project. Two cases of
one file with the same name count once in UKit, with the worse outcome; Jest and vitest count them twice.

Go builds one program per package, so a file that does not build is reported for every test file of its package, and any change in
a Go project requires all its tests: files of a package use each other without an import, which the index does not know. A project
that has another supported runner as well runs its Go tests with `--framework go`; without the option the other runner is taken.

Framework versions with a recorded run; everything else is not recorded, not refused:

| adapter | darwin | linux | win32 |
|---|---|---|---|
| `vitest` | 2.1.9, 4.1.5 | not recorded | not recorded |
| `jest` | 30.5.2, 29.7.0 | not recorded | not recorded |
| `pytest` | 9.1.1, 9.2.0 | not recorded | not recorded |
| `cargo` | 1.100.1 | not recorded | not recorded |
| `go` | 1.27.1 | not recorded | not recorded |
| `junit` | Maven 3.9.9 | not recorded | not recorded |
| `playwright` | 1.63.0 | not recorded | not recorded |

`commander` showed a real fault: Jest runs tests in its own process when it runs them in order, so a test that parses `process.argv`
saw the flags of the adapter and ended the process. Jest now gets the flags as a parameter and the tests see a bare `jest`.

One test of `mswjs/playwright` fails when a single worker runs all tests, because a test before it replaces `console.warn` and never
puts it back. The command of the project with `--workers=1` and UKit, which starts one worker unless told otherwise, report the same
34 passes and the same failure; that agreement is what the record holds. A project whose tests need several workers has to be repaired
or to set `"workers"` in `.ukit/storage/test-batches.json`.

**pytest-testmon 2.4.2: not adopted.** Seven projects with one kind of dependency each, one edit that breaks exactly one test. testmon
chose the broken test for an imported function, a fixture in `conftest.py` and a module imported by a computed name. It missed a
module constant, a data file, a script started as a process and a new file in a listed folder. UVE requires all seven tests after each of these
edits: it misses none, because it does not narrow a pytest project at all. testmon could only ever be a hint for the order of tests.

**cargo-nextest 0.9.154: not adopted.** Five runs each in turns, everything built beforehand, on a busy machine (load 60 to 75, so
no quiet measurement). Many small tests cost nextest one process each; nothing here was faster with it.

| workspace | tests | `cargo test`, median | `nextest`, median |
|---|---|---|---|
| semver | 34 | 0.23 s | 0.46 s |
| this repository, native/ | 41 | 1.86 s | 2.14 s |
