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
