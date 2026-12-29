# v4 native prebuilds (rc track, not stable v4)

Status: packaging, install and CI workflow are in place. All eight targets ship in `prebuilds/` (see Qualification for what each was tested with). All of them come from the manual `native-prebuilds` workflow (run 52172756015, 2026-12-28). A host whose binary is missing or fails the handshake uses the JavaScript backend.

## Constraints
End users never install Rust or compile. No daemon. The algorithm lives only in `native/crates/ukit-core`; the CLI binary is a thin stdin/stdout transport. `native/target` and project data are never shipped. Install never deletes `.claude/.omp/.codex/.ukit` trees.

## Targets (8)
| key | triple | notes |
|---|---|---|
| darwin-arm64 | aarch64-apple-darwin | CI |
| darwin-x64 | x86_64-apple-darwin | CI, cross-built on macos-15 |
| linux-x64-gnu | x86_64-unknown-linux-gnu | CI (cargo-zigbuild), glibc 2.17 floor; qualified |
| linux-arm64-gnu | aarch64-unknown-linux-gnu | CI (cargo-zigbuild), glibc 2.17 floor; qualified |
| linux-x64-musl | x86_64-unknown-linux-musl | CI (cargo-zigbuild, static musl); qualified |
| linux-arm64-musl | aarch64-unknown-linux-musl | CI (cargo-zigbuild, static musl); qualified |
| win32-x64 | x86_64-pc-windows-msvc | CI |
| win32-arm64 | aarch64-pc-windows-msvc | CI, cross-compiled on windows-latest |

Platform key: `${process.platform}-${process.arch}`, plus `-gnu`/`-musl` on linux. libc comes from `process.report.getReport().header.glibcVersionRuntime` (present = gnu, absent = musl). The libc suffix is a packaging key only: the installed `manifest.json` records the loader's `platform` (`linux-x64`), and the runtime loader is unchanged. Source: `src/native/prebuilds.js`.

## Layout
```
prebuilds/manifest.json        {protocol, version, targets:{<key>:{sha256,size,triple}}}
prebuilds/SHA256SUMS           <sha256>  <key>/ukit-native[.exe]
prebuilds/<key>/ukit-native[.exe]
```
`package.json` `files` lists `prebuilds/`. Installed per project: `.claude/ukit/native/ukit-native[.exe]` + generated `manifest.json` (protocol, platform, target, sha256, size, version) for the host only; both are tracked in `install.json` so update overwrites and uninstall removes them like other managed files.

## Size
The release binary (opt-level 3, fat LTO, strip, panic=abort) is about 1.2 MB on darwin-arm64; the eight targets take 1.1-1.6 MB each, about 11 MB unpacked (5.2.92). Each project receives one binary.

## Maintainer flow
1. Run the `native-prebuilds` workflow manually (workflow_dispatch only; read-only token, no secrets). It runs three jobs (macos-14, ubuntu-22.04, windows-latest; plain `key` matrices because the repo's workflow parser rejects `matrix.include`) and builds each target with `cargo --locked`, or `cargo-zigbuild` on linux, and uploads `native-prebuilds-<key>` artifacts with a `SHA256SUMS`.
2. Download the artifacts into a fresh empty directory, then `node scripts/native/collect-prebuilds.mjs --from <dir>`. It places binaries, refuses any that fail the artifact `SHA256SUMS`, and regenerates `prebuilds/manifest.json` and `SHA256SUMS`. `--local` copies the host build from `native/target/release`.
3. Check `npm pack --dry-run --json` (prebuilds present, no `native/`) before a release. Do not publish a release that claims native support for a target whose binary is missing.

## Install / update behavior
`runInstallPipeline` calls `installNativePrebuild` after the apply step. It verifies the package binary against `prebuilds/manifest.json`, copies via temp file + rename (chmod 755), writes `manifest.json`, and is idempotent (`unchanged`). It never throws. A skip (`unsupported-platform`, `prebuild-missing`, `checksum-mismatch`, `protocol-mismatch`, `symlinked-parent`, `disabled` for `UKIT_NATIVE=0`) prints one diagnostic line and the JS fallback continues. Note: a stale binary left from an older host (for example a project copied between platforms) is rejected at run time by the loader's `platform-mismatch` check.

## Verification
- `tests/native/*` (install mapping, checksum, fallback reasons, collect script, pack contents, workflow trigger, pipeline, native/JS discovery parity when the local binary exists).
- Benchmark: `node scripts/native/bench-discover.mjs` (this repo, 6931 files, darwin-arm64, 2026-12-27, median after warm-up: JS 231.9 ms, native 145.1 ms, 1.6x).
- Benchmark: `node scripts/native/bench-grep.mjs` (this repo, 4237 source files, 3 needles, darwin-arm64, 2026-12-27, median after warm-up: JS 151 ms, native 79.6 ms, 1.9x, 0 probe mismatches; probe only, not end-to-end query latency).
- Benchmark: `node scripts/native/bench-hash.mjs` (this repo, 7204 files, darwin-arm64, 2026-12-27, median after warm-up: JS 160.6 ms, native 124 ms, 1.3x, 0 digest mismatches). Gains are modest because the JS reference is already I/O bound; the value is one process instead of per-file streams.

## Capabilities

The handshake lists `capabilities`; protocol stays v1 and a capability is only used when the binary reports it (an older binary without it silently takes the JS path).

- `discover` - enumerate, stat, contain and hash a project root in one request.
- `hash` - `{op:'hash', root, files:[relpath], maxBytes}` returns per file `{path, size, mtimeMs, sha256|null, reason?}` in request order. Reasons: `too-large`, `missing`, `not-file`, `symlink-escape`, `unreadable`, `invalid-path` (absolute, `..`, empty, NUL or backslash paths are rejected, never read). Limits: 50,000 files per request, `maxBytes` capped at 64 MiB. Digests are streamed SHA-256 hex, identical to JS `hashFileContent`.
  Index builds (`index-core.mjs` and its twin `src/index/buildIndex.js`) send one `hash` batch for full discovery fallback, incremental hint upserts and style files. Only digests and `too-large` are trusted from native; every other reason (and any failure, timeout, malformed answer) is re-decided by the JS `hashFileContent`, which stays the single reference for edge cases.
- `grep` - `{op:'grep', root, files:[relpath], needles:[lowercase literal], maxBytes, maxMatchesPerFile}` returns per file `{path, size, line, lines, reason?}` in request order. A hit is a `\n`-split line of the lossy-UTF-8, lower-cased text holding every needle (the file must also hold every needle, as in JS); `size` is the decoded byte length the JS byte budget counts. Reasons: `too-large`, `missing`, `not-file`, `symlink-escape`, `unreadable`, `invalid-path`. Limits: 50,000 files, 64 needles of up to 4 KiB (single-line), `maxBytes` capped at 16 MiB, 100 lines per file.
  Used by the `queryCodeIndex` content lane (`scanContentLane` in `index-core.mjs` and `src/index/queryIndex.js`), chosen because it reads the most files per request (up to 1,500) with a deterministic literal algorithm. Native answers only files it read and searched; every other slot, and any failure, is re-decided by the JS scan, which stays the reference. Byte/file caps, order and `contentLaneTruncated` are evaluated in JS exactly as before.

## Qualification
SHA-256 (since 5.2.92): every target hashes with the processor's own instructions; `tests/native/prebuildShaInstructions.test.js` looks for them in the shipped files. Up to 5.2.91 the four ARM binaries had none (`sha2` 0.10 needs its `asm` feature there) and hashing was slower than Node: `UKIT_NATIVE_BIN=<binary> node scripts/native/bench-hash.mjs` on an M-series Mac, 7204 files, two alternating rounds, median: 5.2.91 binary 197.5 and 198.6 ms (0.79-0.86x of Node), 5.2.92 binary 123.8 and 125.2 ms (1.25x), 0 digest mismatches. macOS, Linux and x64 ask the processor while running. `sha2` cannot ask Windows on ARM, so that build always uses the instructions and answers the handshake with an error on a processor without them; the JavaScript path is used there.

The builds described next are the first ones (2026-12-06); the shipped files are rebuilt by the workflow named under Status.

Linux binaries (2026-12-06) were built with `cargo build --release --locked` in `rust:1-bullseye` (gnu, highest symbol GLIBC_2.30) and `rust:1-alpine` (musl). Each was run through `tests/native` (hash/grep/strip/adoption parity against the JS reference, 59 passed, 1 skipped) inside `node:22-bookworm-slim` (glibc 2.36) or `node:22-alpine`, on arm64 natively and x64 under emulation (OrbStack). Hosts with glibc older than 2.30 cannot load the gnu binary; the loader then falls back to the JS backend.

`darwin-x64` (CI, cross-built on macos-15 arm64) was run through `tests/native` locally under Rosetta 2: 60 passed. `win32-x64` passed the protocol handshake and the `tests/native` hash/grep/strip parity suites on a real `windows-latest` runner (cross-platform-ci run 47598875928; the fake-binary negotiation cases and the POSIX adoption wrapper are skipped there). `win32-arm64` passed the same hash/grep/strip parity suites using the shipped prebuild on a real `windows-11-arm` runner (arm64 Node, cross-platform-ci run 47624021432; `assert-native-ran.mjs` requires those suites to pass). All three artifacts were verified against their workflow `SHA256SUMS` before collection.

The 5.2.99 files passed cross-platform-ci run 52543537118 on Windows, macOS and Linux.

The 5.2.98 files passed cross-platform-ci run 52497032343 on Windows, macOS and Linux.

The 5.2.97 files passed cross-platform-ci run 52189521107 on Windows, macOS and Linux.

The 5.2.96 files passed cross-platform-ci run 52124066906 on Windows, macOS and Linux.

The 5.2.95 files passed cross-platform-ci run 52115028286 on Windows, macOS and Linux.

The 5.2.94 files passed cross-platform-ci run 52102722311 on Windows, macOS and Linux.

The 5.2.93 files passed cross-platform-ci run 52085017350 on Windows, macOS and Linux.

The 5.2.92 files passed cross-platform-ci run 52026544925 on `windows-latest`, `windows-11-arm`, `ubuntu-latest`, `ubuntu-24.04-arm` and `macos-latest`. The refusal of an ARM Windows processor without SHA-256 instructions is tested with a stand-in program only; no such machine was available.

## Not verified
On Windows the adoption-parity suite (POSIX wrapper) and fake-binary negotiation cases do not run. Windows behavior in general and real (non-container) Linux hosts are untested. Windows `chmod` is a no-op. Untested targets fall back to the JavaScript backend on any handshake failure; they are not claimed as qualified.

## Measured end-to-end

`node scripts/native/bench-e2e.mjs --runs 3` (median of 3), host prebuild `prebuilds/darwin-arm64`, after index-core became the single implementation (native strip now used by the installed path).

- Host: Apple M4, 10 cores, 24 GB, macOS (Darwin 24.2.0, arm64), Node v22. Another test suite was running concurrently, so absolute numbers are noisy.
- Workload: this repository (worktree checkout); `build-index.mjs` plus three `query-index.mjs` calls (error string, symbol name, path), query cache removed before each run.

| phase | JS ms | native ms |
|---|---|---|
| build-index | 260 | 185 |
| query:error-string | 310 | 228 |
| query:symbol-name | 267 | 208 |
| query:path | 273 | 210 |

Output parity: 0 mismatches (index hashes and query output). RSS: not recorded; `bench-e2e.mjs` does not measure it.

## Output compaction (`compressHookPayload`) - measured exception, not wired

Owner requirement: native output processing only where it wins on the full consumer path. Investigation (2026-12-06, `node scripts/native/bench-output.mjs --runs 3 --sizes 0.03,0.15,1,5,20`, Apple M4 / macOS arm64 / Node v22, a full test suite ran concurrently so absolute numbers are noisy). Each case is a fresh child process and temp project root, timing `compressHookPayload` end to end; peak RSS is the child's `maxRSS`.

**Finding 1 - the hot spot was a JS inefficiency, not the algorithm.** A CPU profile of a 20 MB vitest log showed ~45% of time in `shortenProjectRootSegments`, which rebuilt root variants and two RegExps for every line, plus per-line array spreads in the classifier predicates and a full reverse copy of the lines for the tail scan. Fixed in JS (`output-compression.mjs`: per-root compiled regex cache, per-profile concatenated pattern cache, reverse index loop with the cheap tail test first). Output is unchanged: a before/after run of the original and new module over 30 generated cases (3 log kinds x 2 sizes x 5 commands, incl. stderr and project-root paths) gave 30/30 identical; existing compression suites pass (103 tests).

| case | MB | JS before ms | JS after ms | peak RSS MB |
|---|---|---|---|---|
| vitest | 1 | 112 | 67 | 105 |
| vitest | 5 | 484 | 199 | 200 |
| vitest | 20 | 1961 | 766 | 598 |
| diff | 20 | 1843 | 629 | 446 |
| build | 20 | 1611 | 542 | 343 |
| any kind | 0.03-0.15 | - | 12-37 | 51-60 |

(Before-numbers are the first run of the same bench on the unmodified module; the native column was the same code path then, since no native op exists.)

**Finding 2 - native is not justified on the realistic path.** Hook inputs are the host's Bash tool output, which the host already caps at roughly 30-150 KB; at that size the whole call is 12-37 ms, mostly Node start-up and module import, so the compaction core is a few ms. Native would add request JSON stringify (~58 ms at 20 MB, ~15 ms at 5 MB), a pipe copy and a process spawn (~2 ms), and cannot remove the cost of the surrounding JS (prompt-cache key hashing, history, tee, GC of the input strings that exist in the hook process anyway, so RSS does not drop). Upper bound at 20 MB: the classify/dedupe core is ~420 of ~770 ms, so a best-case native op could save under ~0.35 s on an input size the host never delivers. Matching the JS byte-for-byte would also require re-implementing JS regex `\b`/case-insensitive Unicode semantics, `toLowerCase`, `compressLine` and `estimateTokenCount` in Rust (no `regex` crate is vendored offline), a long-term duplicated algorithm, against the owner rule.

**Not measured:** a native `compact` op was not built, so there is no native-vs-JS timing; the exclusion rests on the bound above, not on a measured native loss. Revisit only if a consumer feeds multi-MB outputs through this path (the bench script is ready to compare). No Rust, prebuild, manifest or capability change was made; the other targets need no re-run for this item.

## Distribution decision (M7, 2026-12-06): keep the embedded single package

Decision: (a) keep all eight binaries in `@ngockhoale/ukit` `prebuilds/`; do not split into `@ngockhoale/ukit-<target>` optionalDependencies.

Evidence:
- Size: `npm pack --dry-run --json` reports a 5.6 MB tarball (15.9 MB unpacked); the `prebuilds/` tree is 4.4 MB on disk and 2.3 MB gzipped. Splitting would save at most ~2 MB per install of a package that is already 3+ MB without natives. Not a deciding cost.
- Atomicity (owner-flagged): one tarball is published or not. A split needs 8 platform packages + the root, published non-atomically; a crash after the root but before a platform package leaves `latest` pointing at a root whose native dependency 404s for some hosts. Mitigations (platform packages first, root last, resume ledger) reduce but cannot remove the window, and every failure mode exists only in the split design.
- Updater compatibility: the v3 updater runs `npm install -g @ngockhoale/ukit` with no flags. With optionalDependencies, a host where `--omit=optional`/`optional=false` is set, an npm bug with lockfiles created on another platform, or a registry mirror that lacks one platform package yields an install with no binary and no error. Embedded packages cannot have this failure; the loader's checksum + handshake check plus JS fallback already covers the "binary unusable" case.
- Platform selection: optionalDependencies need correct `os`/`cpu`/`libc` fields, and `libc` filtering is only honored by newer npm (>= 10.4 / recent pnpm/yarn); older npm would install both gnu and musl packages. Embedded selection is our own `platformKey()` (glibc detection via `process.report`), already tested and decided at install time, not by the package manager.
- Cost accepted: every host downloads the other seven binaries (~2 MB gzipped), and adding a target requires a root release. Revisit (b) only if total prebuilds exceed roughly 20 MB packed.

Release order for (a) - `yarn release:staged` (`scripts/release/staged-release.mjs`, logic in `staged-release-core.mjs`, tests `tests/release/stagedRelease.test.js`):
1. `npm publish --tag next` (the prepublishOnly publish guard still requires verify PASS + APPROVED review).
2. Isolated verification from `next`: temp HOME/prefix/cache, `npm install -g @ngockhoale/ukit@next`, installed version must equal `package.json` and `prebuilds/manifest.json` must exist.
3. `npm dist-tag add @ngockhoale/ukit@<v> latest` (idempotent; skipped when `latest` already equals the version).
4. Post-promotion: isolated install from `latest`, then `verify-release.mjs --post-publish`.
Each step writes an intent to `.ukit/storage/release-guard/staged-<v>.json` before and a receipt after. A resumed run adopts a version already on the registry (never republishes), refuses to publish over a version with no ledger intent, and never moves `latest` before `next` verified. Real-v3 -> candidate updater coverage stays `scripts/e2e/real-v3-upgrade.mjs`, which packs the local tree; run it before step 1 (it is not re-run against the registry by this script).

Not verified: the staged script has been exercised only against a stubbed npm (unit tests) - no real publish, no real dist-tag move, no isolated install from the registry. The matrix row stays PARTIAL until a real run.
