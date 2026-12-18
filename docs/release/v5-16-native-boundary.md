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
