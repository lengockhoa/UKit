# V5-16 native boundary decision record

Decision: keep the prebuilt standalone CLI (`ukit-native`, one JSON request per batch, protocol 1/2) and do not add a
Node-API binding. Rust is not asserted to be faster in general; it is used only for the batch ops discover, hash, grep,
strip and impact, where one spawn replaces many per-file reads. Cargo workflows themselves stay JS-planned (the hot path
there is I/O and subprocess cost, not compute).

## Criteria and trade-offs (CLI versus Node-API)

| Criterion | Prebuilt CLI (chosen) | Node-API addon (rejected) |
|---|---|---|
| Process startup | One spawn per batch (handshake measured about 1-2 ms on darwin-arm64, no per-file spawn) | No spawn, but a dynamic-library load into the host process |
| Marshaling and copying | JSON over stdin/stdout, bounded request (`MAX_V2_REQUEST_BYTES`) and response caps | Zero-copy possible, but ties to the engine's Node ABI |
| ABI and runtime compatibility | Independent of the Node version and of the host (Claude Code, Codex, omp each run Node differently) | One addon per Node ABI x platform x libc; breaks on Node upgrades |
| Package size | One 0.6-0.9 MB executable per target (8 targets, sizes pinned in `prebuilds/manifest.json`) | Per-ABI matrix multiplies the artifacts |
| Isolated failure | A crash, hang or bad answer kills only the child; the loader falls back to JS and disables the backend for the process | A native crash takes the host process down |
| Observability | Distinct reason codes (`protocol-mismatch`, `checksum-mismatch`, ...) in `getLastNativeStatus` | Opaque load errors |
| Maintenance | No napi toolchain; `cargo test` plus handshake per target | napi-rs build chain and ABI testing |

Not measured here (kept honest): a head-to-head Node-API benchmark. The decision rests on the failure-isolation and
compatibility criteria above, not on a speed claim.

## What native support was checked on, and what it was not

From `docs/release/evidence/v5-b48-l5-platform-cells.json` (package 5.2.84 built from commit 44ca2953, installed by npm from a
local tarball) and GitHub Actions run 49291246555 for Windows (commit 81cdce9c, same binaries).

| Platform | Node versions run | How |
|---|---|---|
| darwin-arm64 | 20.18.3, 22.22.1, 24.24.0 | live |
| darwin-x64 | 22.22.1 | live, emulated by Rosetta |
| linux-arm64-gnu | 22.23.5 | live, container |
| linux-x64-gnu | 22.22.1 | live, emulated container |
| linux-arm64-musl | 22.23.5 | live, container, with and without bash |
| linux-x64-musl | 22.23.5 | live, emulated container |
| win32-x64 | 22 | CI job |
| win32-arm64 | 22 | CI job |

- Mode: the native path and the JavaScript path (`UKIT_NATIVE=0`) gave the same index on every macOS and Linux row. The case of a
  binary for another platform was injected by editing the installed manifest; it takes the JavaScript path.
- Configuration: Node 20 and 24 were run on darwin-arm64 only. `engines` allows any later Node; those are not checked.
- Policy: installs ran with npm `--ignore-scripts`. Hosts that forbid running unsigned executables were not tried.
- Without bash (stock Alpine) the Claude Code shell hooks do not run; `ukit doctor` says so.
- Not covered: a download from the npm registry, real x64 hardware for darwin-x64 and linux-x64, a model session on these platforms,
  whole-index parity on Windows (its CI job skips the cases that need `/bin/sh`), and speed.
