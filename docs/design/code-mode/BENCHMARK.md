# Code Mode Benchmark (requirement 760)

Maintainer-only. Numbers come from local runs on one machine (Node 22, native QuickJS engine, 2027-01-02).
They are a single-machine measurement, not a guarantee.

## Method and what is NOT measured

- Two arms run the same logic per workload. **Traditional**: one simulated model round trip per tool call. **Code Mode**: one program, one round trip.
- **Model and provider latency is simulated, not measured.** Only local runtime wall time is measured.
- **Token figures are an estimate**: `ceil(bytes / 4)`. Not a tokenizer count, not measured on a live model.
- "Bytes to context" is the JSON size of what the model would read back.
- Commands: `node scripts/codemode/bench.mjs --files 60 --runs 30`, `node scripts/codemode/bench-real.mjs --runs 10`, `node scripts/codemode/history-baseline.mjs`.
- The real-tree run is read-only: policy, scheduler, telemetry and journal are off, and `git status` is identical before and after (`treeUnchanged: true`).
- Workload 754 (interrupted-run recovery) is a state-reconcile workload: it compares a step journal with files on disk.

## Fixture workloads (60 files, 30 runs, 3 warmups; all answers identical in both arms)

| Workload | Trad. round trips / bytes | Code Mode bytes | Wall p50 trad / code (ms) |
|---|---|---|---|
| multi-file-summary | 62 / 144403 | 120 | 32.8 / 42.1 |
| grep-aggregation | 3 / 48942 | 128 | 19.5 / 26.8 |
| dependency-scan | 32 / 19557 | 52 | 15.8 / 25.1 |
| single-lookup | 2 / 396 | 171 | 0.4 / 8.9 |
| large-batch | 92 / 9827 | 27 | 41.3 / 53.8 |
| hybrid | 5 / 36372 | 385 | 11.2 / 21.3 |
| repo-inventory | 92 / 19007 | 188 | 44.6 / 56.0 |
| config-inspection | 8 / 1828 | 98 | 4.0 / 12.3 |
| structured-filter | 10 / 47908 | 117 | 5.4 / 16.0 |
| log-aggregation | 8 / 32918 | 180 | 4.3 / 14.1 |
| test-output-aggregation | 10 / 16984 | 4744 | 5.1 / 15.8 |
| deterministic-compare | 22 / 9546 | 83 | 10.1 / 19.8 |
| metadata-extraction | 14 / 2654 | 115 | 6.7 / 14.7 |
| sol-evidence | 20 / 3268 | 859 | 7.0 / 16.0 |
| interrupted-recovery | 10 / 1430 | 104 | 3.2 / 11.8 |

## Real UKit tree (read-only, 10 runs)

| Workload | Trad. round trips / bytes | Code Mode bytes | Wall p50 trad / code (ms) |
|---|---|---|---|
| runtime inventory | 16 / 205120 | 116 | 68.4 / 73.3 |
| test-case count | 51 / 509477 | 116 | 85.9 / 90.8 |
| import graph | 24 / 275060 | 111 | 130.1 / 134.4 |
| export grep | 2 / 11257 | 178 | 67.5 / 71.5 |

## Advantages

- Round trips fall from 2-92 to 1; context bytes fall by 1-3 orders of magnitude on multi-file work (for example 144403 -> 120).
- test-output-aggregation keeps every failure with its `path:line` evidence pointer (4744 bytes), so the answer stays verifiable.

## Regressions and unsuitable workloads

- **Local wall time is worse on every workload** (about 8-15 ms more; engine start plus sandbox). It is only offset when each avoided model round trip costs more than that, which is not measured here.
- **single-lookup**: Code Mode is 8.9 ms against 0.4 ms and saves 225 bytes. The selector correctly picks traditional.
- Small result sets (config-inspection, interrupted-recovery) save bytes but little else; the win is the round-trip count.
- When raw output is itself the answer, Code Mode adds nothing.

## Overhead when enabled (estimate)

- `tools/list` schema: 1322 B, about 331 tokens. Zero when Code Mode is disabled.
- Conditional skill pointers: 969 B. Total when enabled: 2291 B, about 573 tokens. The on-demand reference (4720 B) loads only when a program is written.
- Root CLAUDE.md/AGENTS.md mentions: 0.
- Break-even on the real-tree workloads: the schema is repaid within 1 task (saved tokens estimate 2591 to 127120 per task).
- Not activated: `executeProgram` 0.08 ms p50, no engine spawned.

## Baseline retry and tool failure (requirements 32, 33)

From existing history stores of the main UKit checkout: 384 ledger receipts, 156 failures (0.4063), 11 retries (0.0286); hook-latency 6293 rows, 34 not ok (0.0054).
Caveat: the ledger holds receipts (verification, workspace, review calls), not every tool call, so the failure rate overstates all tool use. Counts change as history grows.
