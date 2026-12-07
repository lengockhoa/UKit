# UVE worker protocol, isolation and persistent-vs-fresh decision

Scope: owner requirements 591-650, 779-780, 784-785, 787. Code: `template_project/.claude/ukit/index/`
`test-batches-adapters.mjs` (`adapterManifest`), `uve-worker-protocol.mjs`, `uve-worker-hygiene.mjs`,
`test-batches.mjs` (`isolationPolicy`). Evidence: `docs/release/evidence/uve-isolation-bench.json`
(regenerate: `node scripts/uve/bench-isolation.mjs`).

## Protocol v1 (summary)
- Request: `protocol, requestId, attemptId, actionId, projectId, snapshotId, candidateId, adapter, tests[], inputs, env, timeoutMs`.
  `env` is an allow-list on top of a small baseline (PATH, HOME, TMPDIR...).
- Control frames travel on a dedicated JSONL file (`UKIT_UVE_CONTROL`), never parsed from test stdout/stderr.
- Receipt binding: a frame counts only when requestId, attemptId, actionId, snapshotId and candidateId all match AND the
  final frame's `executed` equals the requested test ids exactly. Late frames from a previous attempt, other action or
  snapshot, and partial scopes are rejected (`infra-failure`, `incomplete: true`).
- Statuses: `ok | test-failure | infra-failure | cancelled | timeout`. Crash, signal, broken/half-written frame, missing
  final frame, oversize frame, contradictory final status -> `infra-failure`, never PASS.
- Max frame 256 KiB; large results are chunked (`chunkResults`) with gapless `seq` checked against `final.chunks`.
- No silent retry: `executeWithPolicy` retries only with an explicit `retryOn` list and always mints a new `attemptId`;
  `test-failure` is never retried.
- Cancel/timeout have two acks: `cancel-received` (kill issued) and `tree-cleaned` (process tree confirmed gone).
  Only `resourcesReleasable === true` (second ack) lets a scheduler release the slot.

## Hygiene contract
An action leaves its worker as found: no new globals, active handles/resources (timers), process listeners or env
changes (`checkAction` / `detectLeaks`, uses `process.getActiveResourcesInfo` / `_getActiveHandles` when present and
reports what it could not observe). A dirty worker is retired. Recycling (`shouldRecycle`) is by action count (50) or RSS
(1024 MB) and never while an action is in flight. Tree kill: POSIX process group; Windows `taskkill /pid N /T /F`
(unit-tested by injection only; not executed on Windows).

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

## Principles borrowed
- Bazel persistent workers: reuse a process only for hermetic actions, with a protocol, cancellation and recycle limits.
- cargo-nextest: process-per-test gives the strongest isolation and clean timeouts; cost is startup.
- Pants `batch_compatibility_tag`: batch only actions that are declared compatible; unknown means not batched together.
