# V5-16 native speed record: Rust entry points, one profiled bottleneck, measured claims

Requirements: V5-16 #500, #407 (clauses #002, #018, #327).
Raw record: `docs/release/evidence/v5-16-native-trace-2026-12-15.json`.
Reproduce: `node scripts/bench/native-rust-trace.mjs --out <file> [--runs N] [--keep] [--skip-bench]` (about 1 minute; needs `cargo`, `git` and the host prebuild).

## Scope and limits

- Measured on darwin-arm64 only (Node v22.22.1, cargo 1.100.1, UKit 5.2.59, the committed `prebuilds/darwin-arm64` binary). Every other target is UNKNOWN.
- Ratios are medians of 7 warm runs (the first run of each op is discarded). Cold-cache runs per op are UNKNOWN. The only cold numbers are full index builds with the generated `.cache/index` removed first (3 runs each, no profiler).
- Timings move a few percent between runs; the JSON holds the values of the run that produced this record.

## Rust entry points (real cargo fixtures; `cargo build` and `cargo test` exit 0 on all three)

| Fixture | Edit target | Test command UKit derives | Correct |
|---|---|---|---|
| standalone crate `solo` | `src/parser.rs` | `cargo test -p solo --locked parser` | yes |
| standalone crate `solo` | `tests/api.rs` | `cargo test -p solo --locked --test api` | yes |
| workspace (`core-lib`, `cli-app`) | `crates/core-lib/src/parser.rs` | `cargo test -p core-lib --locked parser`, then dependent `cargo test -p cli-app --locked` | yes |
| workspace | `crates/cli-app/src/args.rs` | `cargo test -p cli-app --locked args` | yes |
| mixed JS+Rust (root `package.json`, crate in `native/`, no root `Cargo.toml`) | `native/src/hash.rs` | `cargo test -p fastcore --manifest-path native/Cargo.toml --locked hash` (fallback `npm test`) | yes |

`--locked` appears because `cargo build` wrote `Cargo.lock`. Index builds exit 0 on all three fixtures, with the JS and the native backend.

Finding, fixed in this batch: `project-intel` listed no Rust entry point for the workspace fixture (its conventional-entry rule matches `main.rs`/`lib.rs` only up to three path segments, and `crates/cli-app/src/main.rs` has four). It now also reads each crate's `Cargo.toml` (explicit `[lib]`/`[[bin]]` paths, else the default `src/lib.rs`, `src/main.rs`, `src/bin/*.rs`) at any depth, and reports `crates/core-lib/src/lib.rs` and `crates/cli-app/src/main.rs`. The fixtures were re-traced after the fix (`--skip-bench`); the bench numbers below are unchanged because project-intel is not on the benched path. Verification planning was never affected.

## Profile first, then decision

CPU profile (`node --cpu-prof`) of a cold full index build of this repo (about 4,050 files), JS reference backend, about 3.7 s sampled:

- About 27% of the time is inside the JS reference of the existing `strip` op (`stripCommentsStringAware` and its regex, about 970 ms inclusive). Top self frame is that regex.
- File I/O frames are about 2%, GC/idle about 7%. The rest is userland JS CPU.
- With native enabled (about 2.7 s sampled) the `strip` cost is gone. The top remaining frame is `scoreTestMatch` in `index-core.mjs` (about 350 ms self, about 13%), plain JS CPU rather than I/O.
- Warm (cache present) builds are about 220-330 ms; there the profile shows no dominant frame.

Decision, taken after the profile: the measured hot spot is an op that is already native, so keep the four native ops and select **no new native replacement**. Whether a native port of `scoreTestMatch` would pay off is UNKNOWN (not tried); it stays JS.

## Measured results (this repo, native vs JS, same inputs, 0 mismatches)

| Op | JS median ms | Native median ms | Ratio |
|---|---|---|---|
| discover (4057 files) | 160.0 | 88.2 | 1.81x |
| hash (4311 files) | 89.0 | 65.6 | 1.36x |
| grep (2714 files) | 96.6 | 55.4 | 1.74x |
| strip (2627 files) | 1274.5 | 134.2 | 9.50x |
| end to end `build-index` (warm cache, 5 runs) | 328 | 225 | 1.46x |
| `build-index` cold, no profiler (3 runs) | 3660 | 2684 | 1.36x |

Ratio below 1 (native slower), measured and kept in the record: on the two tiny fixtures (3-9 files) every op is slower with native (0.07x to 0.43x; process start dominates), and the mixed fixture end-to-end phases are 0.80x to 0.87x. The break-even repo size is UNKNOWN (not measured).

## Master speed clauses versus measured results

| Clause | Text | Result |
|---|---|---|
| #002 | ship verified prebuilt native hot paths only where end-to-end behavior and performance justify the selected boundary | Matches at repo scale: output parity 0 mismatches and end-to-end `build-index` 1.46x warm, 1.36x cold. Does not hold for tiny repos, where native is slower (ratios above). Whether selection skips native on small repos: UNKNOWN (not checked). |
| #018 | prefer a measured fast path that meets the same correctness criteria | Matches: each native op was measured against the JS reference with parity checked (0 mismatches). |
| #327 | record decision criteria and tradeoffs rather than asserting Rust is always faster | Matches: this record states ratios below 1 and the profile that led to "no new native op". It does not claim Rust is always faster. |

The V5-16 master text contains no numeric speed claim, so there is no number to confirm or refute beyond the table above.
