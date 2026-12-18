# UKit v5 — performance baseline on the predecessor (T02)

Captured 2026-12-06 on the 4.0.1 release candidate (commit `7643fb23`, published as `@ngockhoale/ukit@4.0.1`), in a
detached worktree, before v5 changed any measured path. Machine: Apple M4 arm64, 10 CPUs, Darwin 24.2.0, node v22.22.1.
Each bench ran once (10-minute cap). Raw outputs were kept in `/tmp/bl-out/` (not committed).

| Bench | Command | Key metrics | Wall |
|---|---|---|---|
| Native vs JS index | `node scripts/native/bench-e2e.mjs` | median ms JS→native: build-index 299→202, error query 296→242, symbol query 255→203, path query 296→261; 0 mismatches | 9.5 s |
| Index gold | `node scripts/bench/index-gold.mjs` | 67 queries: top1 89.5%, top3 94.0%, MRR 0.915, lineHit 100%; p50 8.96 ms, p95 67.74 ms; coverage 99.7%; weakest natural-vi top1 60% / top3 80% | 2.1 s |
| Memory | `node scripts/bench/memory-bench.mjs` (corpus `memory-corpus.mjs --tier medium`, 2000 records) | lexical p@5 = r@5 = 1.0; in-process p50 2.85 ms / p95 4.65 ms; CLI cold p50 157 / p95 198 ms; CLI warm p50 164 / p95 230 ms; write burst 40/40 | 14.2 s |
| Recorder overhead | `node scripts/bench/recorder-overhead.mjs` | emit p50 0.114 ms / p95 0.258 ms; flush p50 4.42 / p95 12.3 ms; plain append p50 0.024 ms; 593 B/record; 0 drops | 6.6 s |
| Parallel agents | `node scripts/bench/parallel-agents.mjs` (defaults: levels 1,3,5,10 × `yarn test:release-core`) | **no result** — hit the 10-min cap; needs smaller levels for a usable baseline | 600 s |
| Test feedback | `npx vitest run tests/mission/` | 10 files, 152 tests pass | 18.8 s |
| Hook latency (1 hook) | `hook-chain-runner.mjs` + sensitive-data-guard, 20 runs | p50 30 ms, p95 32 ms | — |
| Hook latency (PreToolUse Edit chain, 9 hooks) | same runner, installed settings chain, 20 runs | p50 134 ms, p95 159 ms | — |

Gaps: the parallel-agents baseline is missing and must be rerun at smaller levels on 4.0.1 before V5-12 claims a
speedup. There is no end-to-end "delegation → verified outcome" benchmark yet (V5-12).
