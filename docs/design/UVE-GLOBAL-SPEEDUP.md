# UVE global test speed-up (WP-14)

Goal: faster verification for every project and machine that runs UKit (macOS / Linux / Windows, laptops to
workstations, CI), not only the 2026-12 Mac mini case. That case is the reference failure: `release:verify` on an Apple
M4 (4 P + 6 E cores, 24 GB) ran about 2x slower and timed out while verify, benchmarks and 6 agent worktrees each
spawned their own vitest worker pool. Load average reached 73 with 72 % of RAM free: the machine was CPU-oversubscribed,
not memory-bound. Nothing coordinated the worker counts of independent processes.

GPU work is the GPU lane (WP-13) and is not covered here beyond the ranking.

## 1. Where the time goes (measured)

Machine: Apple M4, 10 logical = 10 physical cores (`hw.perflevel0.physicalcpu` 4, `hw.perflevel1.physicalcpu` 6), node
v22.22.1, vitest 2.1.9. The host was shared with other agent lanes (load 10-30 at sampling time), so absolute numbers are
noisy; ratios are the signal.

### 1a. Repo-wide per-file durations (`.ukit/storage/test-batches/history.json`, 1063 files, last full runs)

| Slice | Files | Serial sum | Share |
|---|---|---|---|
| All files | 1063 | 1885 s | 100 % |
| Files > 10 s | 35 | 964 s | 51 % |
| Top 10 files | 10 | 551 s | 29 % |
| Median file / p90 file | - | 145 ms / 3.8 s | - |
| Files that spawn child processes (`spawnSync`/`execFileSync`/`spawn(`) | 351 | 1350 s | 72 % (avg 3.8 s/file) |
| ...of which spawn `git` | 90 | 507 s | 27 % (avg 5.6 s/file) |
| Files with a literal wait >= 100 ms (`setTimeout(.., N)` / `sleep(N)`) | 42 | 325 s | 17 % (avg 7.7 s/file) |
| Files with no child process at all | 655 | 321 s | 17 % (avg 0.49 s/file) |

Static scan of `tests/` (1137 files): 850 spawn call sites, 149 `git` spawns, 31 `npm`/`yarn`/`npx` spawns, 141 files
that execute hook scripts, 74 literal waits >= 200 ms, 7 files using `Atomics.wait`, 793 files using `mkdtemp`.
Categories overlap (a file can spawn and wait).

### 1b. 20-file stratified sample (one file per duration-vigintile, files < 20 s), vitest JSON report

`npx vitest run <20 files>` with the repo config (`maxWorkers: 3`), `/usr/bin/time -l`:

| Component | Value |
|---|---|
| Wall | 11.08 s (vitest "Duration" 10.72 s) |
| CPU user / sys | 20.81 s / 4.95 s |
| Test time (sum over files) | 27.53 s |
| transform / collect / prepare / setup | 0.54 s / 1.60 s / 0.48 s / 0.10 s (sums across workers) |
| Peak RSS (main process) | 278 MB |
| Involuntary / voluntary context switches | 161 184 / 2 110 |
| Slowest 2 files (`polyglotSymbols` 10.2 s CPU-bound linearity probe, `hookTelemetryWiring` 6.4 s hook spawns) | 16.6 s = 60 % of test time |
| 14 of 20 files | < 1 s each |

Startup overhead (transform + collect + prepare + setup = 2.7 s across workers) is about 10 % of test time in a warm
3-worker pool; the tail is dominated by a few long files. 161 k involuntary context switches against 2 k voluntary on a
3-worker run is the oversubscription signature (other lanes were running).

### 1c. Fixed costs (microbench on the same host, mean of 10-20)

| Operation | Cost |
|---|---|
| `node -e 0` spawn | 27 ms |
| `git --version` | 13 ms |
| `git init` into a fresh temp dir | 19 ms |
| `bash -c true` | 3.4 ms |
| `mkdtemp` + write + recursive remove (internal SSD tmp) | 0.21 ms |
| 200 small writes + remove on the external project volume | 17 ms total |

Disk I/O is not a bottleneck on this class of machine; process spawns and the long tail are. A test that spawns 50 hook
processes pays about 1.4 s in node start-up alone, and that cost multiplies with contention.

### 1d. Release timing data

`.cache/release-core/` does not exist in this checkout and the `ukit-core-batch-*` temp dirs left on this host are empty
(the runner removes the report after folding timings), so the release core-batch breakdown above uses `history.json`
from `test-batches` instead. The last four `run-*` summaries on the main checkout are INCOMPLETE with 0 batches, so they
carry no timing.

## 2. Levers

Gain is relative to a full verification on a typical dev machine; breadth = projects x machine classes it helps;
risk = risk to correctness of the verdict.

| # | Lever | Expected gain | Projects | Machines | Correctness risk | Status in repo |
|---|---|---|---|---|---|---|
| 1 | Machine-aware worker sizing (P vs E cores, cgroup quota, Windows availableParallelism, RAM per worker from measured high-water) | 1.2-2x when oversubscribed (fewer context switches, E-core stragglers avoided); 0 when idle | all adapters (vitest/jest `--maxWorkers`, pytest-xdist `-n`, cargo `--test-threads`) | all; largest on hybrid CPUs and containers where `os.cpus()` lies | none (only parallelism changes) | **partial -> this WP**: `uve-resources.mjs` `machineProfile`/`budgetOf`; before it, `test-batches` used a static `workers` (default 1) and `uve-slots.maxSlots` used `cpus/4` |
| 2 | Cross-process / cross-project admission (one worker budget shared by concurrent UKit runs) | removes the 2x slowdown / timeouts of the reference case; bounded total workers | all | any machine running more than one agent/worktree; CI runners with parallel jobs | none (cooperative) | **partial -> this WP**: `uve-resources.mjs` leases; `uve-slots.mjs` already admits whole runs (`runSuite`), not workers |
| 3 | Evidence reuse / UVE gate (skip tests whose evidence is still valid) | 5-50x on small diffs; 0 on shared-core changes | JS/TS graph today; other adapters run all | all | medium (selection errors = false PASS), mitigated by closed-gate full runs | exists: `uve.mjs` `recordEvidence`/`selectExecution`, receipts gate; non-JS graph missing (row 401-420) |
| 4 | Persistent workers + fixture affinity | 1.39x measured on 20 small files (`docs/release/uve-isolation.md`) | vitest/jest; pytest via daemon only | all | medium (order dependence, leaked globals) | partial: decision only, `reuseSafe: false`; execution owned by v5/pworker lane |
| 5 | Duration-balanced batching + critical-path (longest-first) ordering | tail cut: 35 files hold 51 % of time; balanced packing avoids a single long last batch | all with per-file timing | all, biggest with many workers | none | exists: `test-batches.mjs planBatches` duration packing; `scripts/release/core-plan.mjs` LPT; `vitest.config.js` HeavyFirstSequencer |
| 6 | Fixed-wait elimination (sleeps/timeouts -> condition waits / fake timers) | up to 325 s serial in 42 files (17 %); wall gain only where the wait is on the critical path | per project (test code) | all; worst under load where generous timeouts are hit | low if each change keeps the asserted behaviour | missing as a tool: audit flags timer leaks, not long literal waits |
| 7 | Transform / module cache warmth (vitest deps optimizer, jest cache, `__pycache__`, cargo incremental) | 0.5-3 s per process start; matters with many fresh processes | all | all; CI cold caches most | none | partial: framework defaults only; fresh-process batching repays transform per batch |
| 8 | tmpfs / RAM disk for fixtures | small here (mkdtemp cycle 0.21 ms; 200 writes 17 ms) | projects with heavy fixture I/O (DB files, node_modules copies) | Linux CI (`/dev/shm`), slow external disks | low-medium (size limits, cross-device rename) | missing; not worth it on this repo per 1c |
| 9 | GPU kernels (data-parallel ops only) | only for hashing/similarity-style kernels, not test execution | n/a for test running | machines with a GPU | n/a | GPU lane (WP-13) |
| 10 | Spawn reduction (in-process hook harness instead of `node hook.mjs` per case) | 72 % of serial time is in spawning files; 27 ms per node start + contention | per project | all | medium (must still cover the real entry point once) | missing |

## 3. Ranking (gain x breadth / risk)

1. **(2) Cross-process admission** - fixes the reference failure class on every OS, zero verdict risk, no test changes.
2. **(1) Machine-aware sizing** - same module; prevents E-core stragglers and container over-subscription.
3. (3) Evidence reuse - biggest single gain, already exists; next step is non-JS adapters (row 401-420).
4. (5) Duration balancing - exists; extend critical-path order to `test-batches` multi-batch runs.
5. (6) Fixed-wait elimination - per-project, needs an audit rule for long literal waits first.
6. (10) Spawn reduction - large here but per-project and needs test rewrites.
7. (4) Persistent workers - owned by v5/pworker.
8. (7) cache warmth, (8) tmpfs, (9) GPU - low gain for test execution on measured data.

Implemented now: 1 + 2 together (one module), because they are global, adapter-agnostic, verdict-neutral and not owned
by another lane.

## 4. What was implemented

`template_project/.claude/ukit/index/uve-resources.mjs` (shipped via `manifests/platform.full.yaml`
`ukit-index-uve-resources`):

- `machineProfile()` - logical / physical / perf cores (macOS `hw.perflevel0.physicalcpu`; Linux hybrid
  `/sys/devices/cpu_core/cpus`), Linux cgroup v2 `cpu.max` / v1 `cfs_quota_us`, cgroup `memory.max`, Windows
  `os.availableParallelism()`; live available memory. Static part cached at `~/.ukit/machine-profile.json` keyed by
  `host|cpu model|version` (HOME honoured, never written into the project).
- Budget = perf cores (else physical, else logical), capped by cgroup quota and `availableParallelism`;
  `UKIT_UVE_RESOURCE_SLOTS` overrides.
- Global lease dir `~/.ukit/leases/` (`UKIT_UVE_LEASES_DIR`): `lease-<pid>-<id>.json` `{pid, host, startToken, slots,
  project, at}` created with `wx` under a short `wx` lock. Stale leases and locks are reclaimed with
  `lockOwnerProvablyDead` imported from `lib/impact.mjs` (dead pid on this host, or start-token mismatch).
- Grant: never waits; always >= 1 slot; alone up to the budget; with others at most `floor(budget/(holders+1))` and at
  most the free remainder; 1-min load > 1.5 x logical cores -> 1; memory caps slots at
  `available / per-worker MB`, where per-worker MB = max measured `isolatedPeakMb` x 1.2 (default 512).
- `test-batches.mjs run`: one wrapper (`runSuiteLeased`) sizes `ctx.workers` from the lease, only when
  `.ukit/storage/config.json` `uve.resourceCoordinator` is `true` / `{enabled:true}` (env
  `UKIT_UVE_RESOURCE_COORDINATOR=1|0` overrides). Default off. Release verify phases untouched.

## 5. Measurement

Evidence: `docs/release/evidence/uve-resource-coordinator-2026-12-07.json`. 3 concurrent `test-batches.mjs run
--workers 9` on a 40-file stratified subset (813 cases), `UKIT_UVE_SLOTS=0`, each arm started only when 1-min load < 12,
order off/on/off/on, host shared with other agent lanes.

| Arm | Total wall (3 runs) | Per-run wall | Max 1-min load | Leased workers |
|---|---|---|---|---|
| off #1 | 41.3 s | 41.2 / 41.3 / 41.1 s | 31.5 | 9 / 9 / 9 (27 total) |
| on #1 | 85.3 s | 85.1 / 85.3 / 51.9 s | 36.5 | 1 / 1 / 4 |
| off #2 | 37.5 s | 37.5 / 37.4 / 37.3 s | 24.9 | 9 / 9 / 9 |
| on #2 | 62.2 s | 62.2 / 62.1 / 33.1 s | 15.2 | 1 / 1 / 4 |

Verdicts identical in all 12 runs (812 passed, 1 pre-existing failure in `blockDangerousModule.test.js`, 1 skipped).

**Result: no gain - the coordinator as built is 1.7-2.1x slower on this workload.** Causes, in order:
1. Static first-come grant: the first run takes the whole budget (4) and keeps it; the other two get 1 worker for their
   whole run and do not grow when the first one finishes (it finished at 33-52 s, they ran to 62-85 s).
2. Budget = P-cores (4) is too conservative for a spawn/IO-bound suite: most test time is waiting on child processes,
   so 27 uncoordinated workers on 10 cores still finished sooner. Oversubscription hurt in the reference case at load 73,
   not at the load 25-36 produced here.
3. With 1 worker `test-batches` plans 9 fresh-process batches instead of 1-2, paying start-up per batch.

The flag stays default-off. Before it can be recommended: (a) re-lease per batch so freed slots are redistributed
(needs a hook in the batch loop, which the pworker lane also edits); (b) budget by measured CPU share of the suite
(user+sys / wall from batch reports) instead of fixed P-cores, e.g. logical cores x observed CPU utilisation; (c) only
throttle when the load signal shows real oversubscription. The profile, lease and reclaim mechanics are reusable for all three.

## 6. Limits

- Linux cgroup / hybrid-core and Windows paths are tested only with injected readers; execution unverified on those OSes.
- Cooperative: processes that do not call the coordinator (plain `npx vitest`, release verify's own pool, other tools)
  are not limited. The reference case needs release verify and benches to opt in to get the full benefit.
- Leases are per host; a shared HOME across hosts is ignored (other-host leases are skipped, never reclaimed).
- On Windows the start token is unobservable, so a live pid with a reused id keeps its lease until it exits.
- A run keeps its slot count for its whole duration; it does not grow when others finish (no re-lease per batch yet).
