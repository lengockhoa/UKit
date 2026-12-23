# UVE machine resource coordinator

One file-based mechanism, no daemon: `template_project/.claude/ukit/index/uve-slots.mjs`, used by `test-batches.mjs runSuite`.
Disable with `UKIT_UVE_SLOTS=0`; override location with `UKIT_UVE_SLOTS_DIR`; cap with `UKIT_UVE_MAX_SLOTS`.

## Behaviour
- Lease record (JSON, a later Rust kernel can adopt the same format): pid, procStart, host, project/projectId, priority (normal|release|urgent), memEstimateMb, kind (cpu|mem|io|external-wait), exclusiveResources[], queuedAt, startedAt, token.
- Stale reclaim only when the owner is provably gone on the same host: pid dead, or pid alive with a different process start time (pid reuse). If start time is unobservable (e.g. Windows) only dead-pid reclaim applies. Nothing is ever killed.
- Fairness: per-priority FIFO queue tickets; release/urgent jump ahead, at most `maxBoosts` (3) consecutive jumps, then the oldest waiter is admitted.
- Memory budget: macOS `vm_stat` + `kern.memorystatus_level`; Linux cgroup v2 `memory.max/current`, then v1, then `os.freemem`; Windows `os.freemem`. Under pressure admission waits/refuses (busy result); no process is killed, no service restarted.
- Telemetry: per-batch peak RSS recorded in `rss-history.json` (inside the slots dir, separate from caches); next run predicts `max * 1.2`; unknown key uses a 2048 MB default.
- Exclusive resources (`port:5432`, `browser`) are leased atomically with the slot and released with it; abort (`signal`) removes only the caller's queue ticket.
- Metrics appended to `metrics.jsonl`: queuedMs, execMs, contention events (queue/memory/slots/resource).

## Bench
`node scripts/uve/bench-coordinator.mjs` (about 5 s) -> `docs/release/evidence/uve-coordinator-bench.json`. 1/2/4 synthetic projects, 400 ms CPU + 150 MB alloc each, cap 2.

Measured (darwin/arm64, 10 cpus, one run): uncontrolled wall 497/474/506 ms; coordinated 676/601/1011 ms for 1/2/4 projects. Uncontended lock overhead about 39 ms per acquire+release (dominated by the `ps` start-time lookup). Max lock wait at 4 projects 534 ms.

## Honest limits
- Coordination trades wall time for bounded concurrency; on this idle 10-core machine the synthetic jobs fit without contention, so the bench shows cost, not a benefit. The benefit (no memory exhaustion) is not demonstrated by it.
- `peakFreeMemDrop` uses `os.freemem` sampling on macOS, which is noisy and reported 0 for several uncontrolled runs; do not read it as evidence. Single runs, no statistics, machine was shared.
- Linux cgroup and Windows paths are unit-tested with injected readers/fixtures only: execution UNVERIFIED on those OSes.
- Cooperative: only processes that call the coordinator are limited.

## Contention experiment (real vitest workloads)
`node scripts/uve/bench-coordinator.mjs --contention --reps 3 --cases 6000` -> `docs/release/evidence/uve-coordinator-contention.json` (raw per-run numbers + machine info). N = 2/3/4 independent projects, each a 6000-case synthetic project (generator from `scripts/bench/uve-scale.mjs`), `vitest run` with default workers, all started at once. Uncontrolled = all run immediately; coordinated = each project admitted through `acquireSlot` (cap 2 = `maxSlots()` on this 10-core / 24 GB Apple M4, darwin 24.2, node 22.22.1). 3 repetitions per cell (order alternated per rep, one warm-up run discarded), median [min-max]. Samples every 250 ms. "free min" = minimum `readMemory().availableMb`; "RSS sum" = peak summed RSS of all descendants of the project runners.

| N | mode | makespan s | p50 completion s | p95 completion s | free-mem min MB | peak RSS sum MB | fail/timeout |
|---|------|-----------|------------------|------------------|-----------------|-----------------|--------------|
| 2 | uncontrolled | 18.6 [17.7-18.8] | 18.6 | 18.6 [17.7-18.8] | 10187 [min 9112] | 1931 (max 1944) | 0/0 |
| 2 | coordinated | 20.2 [17.3-22.2] | 11.5 | 20.2 [17.3-22.2] | 9530 [min 8103] | 1024 (max 1974) | 0/0 |
| 3 | uncontrolled | 26.7 [26.1-29.4] | 26.6 | 26.7 [26.1-29.4] | 9892 [min 8427] | 2869 (max 2894) | 0/0 |
| 3 | coordinated | 26.7 [26.4-30.4] | 18.0 | 26.7 [26.4-30.4] | 10118 [min 9598] | 1986 (max 2005) | 0/0 |
| 4 | uncontrolled | 35.8 [35.3-36.9] | 35.6 | 35.8 [35.3-36.9] | 9422 [min 8189] | 3825 (max 3835) | 0/0 |
| 4 | coordinated | 35.8 [35.7-48.9] | 18.3 | 35.8 [35.7-48.9] | 9912 [min 8102] | 2031 (max 2034) | 0/0 |

### Conclusion (honest)
- **Makespan: preserved at N=3/4 (medians within 0.2%), about 8% worse at N=2 (median), with a wider spread (max 22 s vs 18.8 s; one N=4 run 48.9 s, likely shared-machine noise, not reproduced in the other 2 reps).** Workloads are CPU bound, so serialising to 2 slots cannot raise total throughput on a 10-core machine; the polling admission (100 ms) adds a small cost.
- **Per-project completion: improved.** Median p50 drops 38% (N=2), 32% (N=3), 49% (N=4) because half the projects finish early instead of all finishing last.
- **Peak RSS sum: reduced** about 30% at N=3 and 47% at N=4 (bounded by the slot cap).
- **Stability: no failures or timeouts in either mode, and memory pressure stayed `normal` throughout (min free about 8 GB of 24).** The contention here never approached exhaustion, so the claim "coordinator prevents OOM/thrash" is still NOT demonstrated; only the bounded-RSS mechanism is. The free-memory minima are not clearly different between modes (noise from other processes).
- No tuning applied in that run. A possible tuning (not implemented, not measured): smaller poll interval / event-based wakeup to trim the N=2 overhead.

### 5.2.x follow-up: N=2 cause (fix measured in 5.2.2)
- Raw `runs[].queuedMs` in `evidence/uve-coordinator-contention.json`: at N=2 coordinated, the second project queued 9859 ms (rep 0) and 11458 ms (rep 1), 127 ms in rep 2. With an effective cap of 2 it should not queue at all, so poll latency (100 ms) cannot explain the gap.
- Cause (hypothesis): the bench passes no `--cap`, so each runner computes `maxSlots()` itself, and the memory term used `os.freemem()`. On macOS that excludes inactive/purgeable pages and read about 950 MB on this idle 24 GB machine (`vm_stat` about 9200 MB at the same time), which gives cap 1. These two readings are one informal observation, not a saved artifact, and are part of the hypothesis. The parent process recorded `effectiveSlotCap: 2`, so the doc's "cap 2" did not match what the runners used in 2 of 3 reps.
- Change: `maxSlots()` now takes its memory term from the same reader as admission (`readMemory()`: vm_stat / cgroup), falling back to `os.freemem()`, and the env override never probes. Unit test: `tests/index/uveSlots.test.js`.
- Measured (5.2.2, clean rerun, `--ns 2 --reps 5 --cases 6000`, `evidence/uve-coordinator-contention-n2-2026-12-08.json`): coordinated runners queued 23–193 ms (was 9.9–11.5 s in 2 of 3 reps), median makespan coordinated 19.36 s vs uncontrolled 19.79 s with overlapping ranges, peak RSS sum ~1.86 GB both, 0 failures. The N=2 penalty is gone (within noise); the 5.1.10 "8% worse" line above is superseded.
- Limits: macOS only, one machine, 3 reps, shared dev machine; Linux cgroup and Windows paths remain unverified; an exhaustion scenario (workload larger than RAM) was not run.

### 5.2.7: memory-limited Linux container (cgroup v2)
Setup: `docker run --platform linux/arm64 --memory 2500m --memory-swap 2500m --cpus 6 node:22-bookworm`, source = this tree, `bench-coordinator.mjs --contention --reps 3 --ns 4 --cases 6000` (raw: `evidence/uve-coordinator-contention-cgroup-2026-12-08.json`). Admission read `cgroup-v2`, `maxSlots()` = 1; per-run `startAvailMb` in the post-fix artifact is 1110-2410 MB (the pre-fix run read 1816 MB at start).
- **Defect found (5.2.6 code):** every coordinated run waited the full 600 s acquire timeout and failed (3 reps x 4 projects: `failures` 12, makespan median 600061 ms, range 600035-600073; raw tail: `evidence/uve-coordinator-contention-cgroup-prefix-2026-12-08.txt`). Cause: an unknown project is estimated at 2048 MB + 512 MB reserve = 2560 MB, more than the container can ever have free, so `memoryAdmits` refused forever although no UKit lease was running.
- **Fix:** the memory term only throttles while another UKit lease is held; with no lease held the queue head is admitted (waiting cannot free memory UKit owns). OS `critical` pressure still blocks. Regression test: `tests/index/uveSlots.test.js` ("memory term never starves the only job").
- **Measured after the fix (N=4, 3 reps, median [min-max]):** coordinated makespan 31.5 s [30.5-34.1] vs uncontrolled 39.9 s [34.9-42.3]; per-project p50 16.1 s vs 39.7 s; peak RSS sum 782 MB vs 2341 MB; minimum free memory 2085 MB vs 1344 MB (uncontrolled worst rep 147 MB of a 2.5 GB limit); 0 failures, 0 timeouts in both modes; no OOM kill. Under a real memory limit, coordination kept about 2 GB headroom and finished sooner; uncontrolled runs came within 147 MB of the limit but were not killed, so OOM prevention itself is still not observed (only headroom).
- Limits: one host (OrbStack, linux/arm64 VM), synthetic 6000-case projects, 3 reps; Windows not measured.

### Hosted Linux runner, seven ways, three rounds (2026-12-23)

4 cores, nothing else running, 65 test files, one regression and one test that passes at its second attempt
(`docs/release/evidence/v5-b48-l2-scheduling-rounds.json`, commit `1cb66ec4e`, CI run 51343498030). Medians:

| way | wall s | CPU s | peak memory MB (all processes) | first regression s | written to disk MB |
|---|---|---|---|---|---|
| one worker | 17.4 | 24.7 | 287 | 1.7 | 7.5 |
| runner's own parallelism | 7.6 | 21.7 | 366 | 7.6 | 1.5 |
| four workers | 8.9 | 22.7 | 448 | 2.9 | 4.1 |
| sharing rule (two workers asked) | 17.1 | 24.5 | 288 | 1.7 | 7.4 |
| two sessions at once, four workers each | 14.6 | - | 1055 | - | - |
| two sessions at once, sharing rule | 23.0 | - | 586 | - | - |

- Two sessions under the sharing rule ended after 23 s, against about 35 s one after the other, with 55% of the memory of four workers each.
- The sharing rule is not the fastest way. It looks at the load average of the last minute, which still contains the previous run, so
  a session that starts right after another one gets one worker for a while even when the machine is free again. That happened in two of three rounds.
- Nothing was read from the disk (the files were still in memory). Writing grows with the number of processes started, not with parallelism.
- The unstable test got exactly two attempts in every way of running and never changed the verdict.

### Three different repositories at once, on a large and a small machine (2026-12-23)

ufo and defu (Vitest) and commander.js (Jest) at fixed commits, 1,873 cases together, three rounds per way; every run passed with the
same case counts (`docs/release/evidence/v5-b48-l7-projects.json`; Linux: CI run 51349601157). Medians:

| machine | way | wall s | CPU s | peak memory MB (all processes) | processes at once |
|---|---|---|---|---|---|
| 10 cores, 24 GB (Mac, other work running) | one after the other, one worker | 21.3 | 24.8 | 627 | 13 |
| 10 cores, 24 GB (Mac, other work running) | at once, eight workers each | 5.6 | 24.2 | 1920 | 25 |
| 10 cores, 24 GB (Mac, other work running) | at once, sharing rule | 16.5 | 27.5 | 835 | 17 |
| 4 cores, 16 GB (hosted Linux) | one after the other, one worker | 19.8 | 28.3 | 433 | 7 |
| 4 cores, 16 GB (hosted Linux) | at once, eight workers each | 9.0 | 30.8 | 1734 | 24 |
| 4 cores, 16 GB (hosted Linux) | at once, sharing rule | 15.3 | 26.1 | 765 | 10 |

- With these small suites eight workers each is the fastest way on both machines, also on the one with four cores. The sharing rule ends
  sooner than one after the other and needs about half the memory of eight workers each; it does not win on time.
- Memory was never short (at least 11 GB free on the Mac, 13 GB on the runner), so these runs say nothing about a machine without free memory;
  the memory-limited container above does.
