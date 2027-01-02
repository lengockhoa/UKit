# V5-16 native boundary decision record

Decision: keep the prebuilt standalone CLI (`ukit-native`, one JSON request per batch, protocol 1/2) and do not add a
Node-API binding. Rust is not asserted to be faster in general; it is used for the batch ops discover, hash, grep,
strip and mentions, where one spawn replaces many per-file reads, and for the five decisions of a verification run (impact, select, schedule, judge, closure),
and the op `execute` runs the test processes of such a run. The op `codemode` runs the QuickJS engine of Code Mode (Capability 23), which is why the binary grew to 2.1-2.73 MB per target. The five decisions are native at every size because one program has to own the decision, not because they are faster; what they cost is in
`docs/design/UVE-KERNEL-DECISIONS.md`. `execute` is native so that one program starts, limits, stops and repeats the test processes and ends
them when its caller dies; no speed is claimed for it. Cargo workflows themselves stay JS-planned (the hot path
there is I/O and subprocess cost, not compute).

## Criteria and trade-offs (CLI versus Node-API)

| Criterion | Prebuilt CLI (chosen) | Node-API addon (rejected) |
|---|---|---|
| Process startup | One spawn per batch (handshake measured about 1-2 ms on darwin-arm64, no per-file spawn) | No spawn, but a dynamic-library load into the host process |
| Marshaling and copying | JSON over stdin/stdout, bounded request (`MAX_V2_REQUEST_BYTES`) and response caps | Zero-copy possible, but ties to the engine's Node ABI |
| ABI and runtime compatibility | Independent of the Node version and of the host (Claude Code, Codex, omp each run Node differently) | One addon per Node ABI x platform x libc; breaks on Node upgrades |
| Package size | One executable of at most 2.8 MB per target (8 targets, sizes pinned in `prebuilds/manifest.json`) | Per-ABI matrix multiplies the artifacts |
| Isolated failure | A crash, hang or bad answer kills only the child; the loader falls back to JS and disables the backend for the process | A native crash takes the host process down |
| Observability | Distinct reason codes (`protocol-mismatch`, `checksum-mismatch`, ...) in `getLastNativeStatus` | Opaque load errors |
| Maintenance | No napi toolchain; `cargo test` plus handshake per target | napi-rs build chain and ABI testing |

The two boundaries were measured on the same files, with JavaScript as the third arm: median of the first request of 9 fresh processes, in
ms, on darwin-arm64 under other load. The addon is a test build around the same Rust entry point; it is not shipped. All three gave the
same answer in every class. Raw samples and the second request of each process: `docs/release/evidence/v5-b48-l1-native-measures.json`.

| Input class | Operation | JavaScript | Prebuilt CLI | Node-API addon |
|---|---|---|---|---|
| short | strip | 1.47 | 5.55 | 1.28 |
| short | hash | 3.28 | 5.51 | 1.21 |
| many | strip | 75.08 | 22.88 | 18.85 |
| many | hash | 49.74 | 22.27 | 14.17 |
| large | strip | 199.25 | 30.17 | 16.74 |
| large | hash | 5.46 | 9.96 | 4.68 |
| unicode | strip | 22.99 | 8.81 | 3.6 |
| unicode | hash | 3.58 | 5.81 | 1.5 |
| crlf | strip | 21.03 | 7.96 | 2.93 |
| crlf | hash | 3.98 | 6.87 | 1.98 |
| binary | strip | 49.96 | 21.41 | 11.65 |
| binary | hash | 4.09 | 7.49 | 1.75 |
| oversize | strip | 0.2 | 6.24 | 0.89 |
| oversize | hash | 0.19 | 5.66 | 1.04 |

The addon was faster than the CLI in every class, by about 4 to 14 ms per request, mostly the process start and the pipe. One index build
sends about three requests, and below the sizes of the next section no process is started at all. That saving does not outweigh a crash in
the host process and one more artifact chain, so the CLI stays; the decision rests on failure isolation and compatibility, not on speed.

## What native support was checked on, and what it was not

From `docs/release/evidence/v5-b48-l5-platform-cells.json` (package 5.3.6 built from commit e8068936, installed by npm from a
local tarball on GitHub machines). The programs for Windows were not run when this was recorded;
the Windows jobs before it had older ones.

| Platform | Node versions run | How |
|---|---|---|
| darwin-arm64 | 20.18.3, 22.22.1, 24.24.0 | live |
| darwin-x64 | 22.22.1 | live |
| linux-arm64-gnu | 22.24.0 | live, container |
| linux-x64-gnu | 22.24.0 | live, container |
| linux-arm64-musl | 22.24.0 | live, container, with and without bash |
| linux-x64-musl | 22.24.0 | live, container |
| win32-x64 | none | not installed from a package yet |
| win32-arm64 | none | not installed from a package yet |

- Mode: the native path and the JavaScript path (`UKIT_NATIVE=0`) gave the same index on every macOS and Linux row. The case of a
  binary for another platform was injected by editing the installed manifest; it takes the JavaScript path.
- Configuration: Node 20 and 24 were run on darwin-arm64 only. `engines` allows any later Node; those are not checked.
- Policy: installs ran with npm `--ignore-scripts`. Hosts that forbid running unsigned executables were not tried.
- Without bash (stock Alpine) the Claude Code shell hooks do not run; `ukit doctor` says so.
- Not covered: a download from the npm registry, a model session on these platforms,
  an installed package on Windows with these programs, and speed.

## Measured gain, and where there is none

Installed index commands on darwin-arm64, native (default) against JavaScript (`UKIT_NATIVE=0`), alternating, medians of whole-command
wall time. Same index content in every sample. Raw samples: `docs/release/evidence/v5-b48-l5-native-ab.json`.

| Indexed files | Index before the run | JavaScript | Native | Native faster in |
|---|---|---|---|---|
| 5799 | cold | 8644.5 ms | 6076 ms | 10 of 10 |
| 5799 | warm | 404.5 ms | 250 ms | 10 of 10 |
| 26 | cold | 243 ms | 372.5 ms | 1 of 10 |
| 81 | cold | 283 ms | 254.5 ms | 3 of 10 |
| 321 | cold | 435 ms | 435.5 ms | 5 of 10 |
| 1021 | cold | 1131.5 ms | 1493.5 ms | 2 of 10 |

Repeated with the program of 5.3.6 on 7570 indexed files on a GitHub machine with 3 processors (1-minute load 2.37 to 38.15): cold 14985.5 ms against 10175.5 ms,
warm 1053.5 ms against 714 ms (peak memory cold 1015.5 MB against 1294 MB, warm 181.5 MB against 147 MB), JavaScript first. Raw samples: `docs/release/evidence/v5-b48-l5-native-ab-current.json`.

The large project is this repository; the others are generated projects of short files. Native pays on the large one. On the small ones
there is no reliable gain, and the 26-file and 1021-file projects were slower. That version (5.2.84) used native at every size; the next
section is the decision taken again on that finding.

## Choice by size

The index build, the refresh and the content search ask `chooseNativeForSize` in `.claude/ukit/index/lib/native.mjs` before they start a
process. Each batch is decided on its own:

| Batch | Native from |
|---|---|
| file discovery | 250 files |
| content hashing | 250 files |
| comment stripping | 512 KB in total and 4 KB per file on average |
| content search | 600 files and 8 KB per file on average |
| counting source names in the test files | 512 KB in total |

- The project size for discovery comes from the last index, else the header of the git index, else a walk of at most 5000 entries. It
  only affects cost: both paths give the same index.
- `UKIT_NATIVE=0` turns native off, `UKIT_NATIVE=1` or `UKIT_NATIVE_BIN=<path>` uses it at every size.
- `build-index.mjs` and `refresh-index.mjs` print what each batch ran on and why, for example `strip=js (below-native-size 10 files 9 KB)`.

Medians of 9 cold builds per arm, alternating, on darwin-arm64 while other jobs ran (1-minute load 8 to 51). Raw samples, and each batch
on its own: `docs/release/evidence/v5-b48-l1-native-size.json`. `real` projects hold files of this repository, `short` ones generated
files of about 1 KB.

| Project | Files | Size | JavaScript | Native at every size | Shipped choice |
|---|---|---|---|---|---|
| real | 9 | 77 KB | 123 ms | 130 ms | 129 ms |
| real | 43 | 463 KB | 162 ms | 164 ms | 173 ms |
| real | 91 | 1087 KB | 278 ms | 278 ms | 275 ms |
| real | 273 | 3262 KB | 486 ms | 402 ms | 383 ms |
| real | 641 | 6868 KB | 933 ms | 675 ms | 660 ms |
| real | 1833 | 19525 KB | 2616 ms | 2105 ms | 2176 ms |
| short | 60 | 55 KB | 142 ms | 162 ms | 149 ms |
| short | 300 | 279 KB | 239 ms | 226 ms | 216 ms |
| short | 1000 | 934 KB | 584 ms | 538 ms | 545 ms |
| short | 2000 | 1882 KB | 1296 ms | 1165 ms | 1126 ms |
| short | 6000 | 5675 KB | 2256 ms | 2000 ms | 2082 ms |

The choice stays within 10 % or 15 ms of the better fixed arm on all of them. Many tiny files gain nothing from native stripping or search,
because the request and the answer are then most of the work; that is why these two batches also look at the average file size. The
thresholds were not measured on Windows, Linux or x64.
