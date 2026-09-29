# W4 Support Contract — data-foundation G4 (C74)

This artifact is the W4 support-surface contract. It records only what the
implementation and test suite actually prove: the OS-native Documents
resolver semantics, the per-project `proj-<12-hex>` layout, ownership and
invalidation rules, the projection pipeline and caps, the import
single-prefix unwrap plus full reject-reason map, the zero-network
no-upload guarantee, and the unknowns carried unchanged from SPEC §6.

Every claim below cites either an implemented symbol, a reject/skip reason
literal present verbatim in source, or an exact `it()`/`describe()` name in
the suite (`test: <file> :: <name>`). Nothing here resolves an unknown the
suite did not resolve.

Suite size at contract time (audited by grep, machine-checked by the
consistency test — cited as observed, not promised):
(support.test.js: 38 `it(` cases; import.test.js: 34 `it(` cases — SPEC §6
count correction; counts recomputed by `tests/consistency/w4Support.test.js`.)

## 1. Implemented artifacts

| Symbol | File | Role |
|---|---|---|
| `resolveSupportDir({ homeDir?, env?, platform? }) → { ok, dir \| reason }` | `src/core/observability/support/paths.js` | OS-native Documents/`UKit Support` resolver |
| `projectSupport(snapshot, options?) → { status, reason?, bytes }` | `src/core/observability/support/projector.js` | sanitized atomic per-project projection |
| `invalidateSupportView(dir) → { ok, removed } \| { ok: false, reason }` | `src/core/observability/support/projector.js` | owned-only, non-traversing invalidation |
| `validateSupportBundle({ path } \| { buffer }) → { ok, bundle \| reason }` | `src/core/observability/support/import.js` | untrusted bundle validation (pure — writes nothing) |
| `pruneSupportView(dir, policy?) → { ok, removed, bytes }` | `src/core/observability/support/retention.js` | support-view cap/age retention (separate from canonical) |
| `isOwnedName(name) → boolean` | `src/core/observability/support/retention.js` | ownership allowlist (`STATIC_OWNED_NAMES` + `digest-<16 hex>.md`) |
| `buildManifest` / `verifyManifest` / `isSafeEntryName` | `src/core/observability/support/manifest.js` | checksum manifest build/verify, flat-name rule |

Evidence:
- test: tests/core/observability/support.test.js :: resolves ~/Documents/UKit Support on linux without XDG
- test: tests/core/observability/support.test.js :: writes README/SUMMARY/manifest/digest/records atomically under cap with failure promoted
- test: tests/core/observability/support.test.js :: invalidateSupportView on a missing dir succeeds without throwing
- test: tests/core/observability/import.test.js :: buildManifest stamps format, checksums and sizes for every file
- test: tests/core/observability/support.test.js :: removes owned files past age cap and enforces byte cap, keeping core files

## 2. Per-platform resolver semantics

`resolveSupportDir` resolves `Documents/UKit Support` under the OS-native
Documents folder. Path operations follow the **injected** `platform`
(`pathFor(platform)`), never the host FS convention — a record replayed on
a different OS still produces the target platform's separators and join
semantics. The host filesystem is only ever *probed* (stat/access); the
target path grammar is platform-selected.

| platform | candidate order | join semantics |
|---|---|---|
| `darwin` | `homeDir/Documents` (no XDG consulted) | posix |
| `linux` / other | `XDG_DOCUMENTS_DIR` → `homeDir/Documents` | posix |
| `win32` | `USERPROFILE` → `homeDir`, + `\Documents` | win32 (`path.win32`) |

Host-FS vs target-path distinction (TASK-001 proof): `USERPROFILE` /
`homeDir` may hold a posix-shaped string while `platform: 'win32'` — the
value is still joined with win32 separators; `linux`/`darwin` keep posix
semantics.

Typed unresolved reasons (never a fallback to a leakier location):
- `no_home` — no candidates derivable
- `documents_not_found` — candidates absent
- `documents_not_directory` — candidate exists, not a directory (`ENOTDIR`/`ELOOP` or non-dir stat)
- `documents_not_writable` — `EACCES` on `W_OK` probe
- `io_*` — other I/O failures via `ioReason(err)`

Notes: `stat` (not `lstat`) is used on Documents itself — a redirected or
symlinked Documents is a legitimate OS configuration; only the final
support-path components are held to the no-symlink rule by the projector.
`dir` is not created by the resolver — creation and symlink/foreign-file
safety are the projector's job.

Evidence:
- test: tests/core/observability/support.test.js :: prefers XDG_DOCUMENTS_DIR when set
- test: tests/core/observability/support.test.js :: resolves under USERPROFILE on win32 with win32 join semantics
- test: tests/core/observability/support.test.js :: returns explicit unresolved state when Documents is absent — never assumes ~/Documents
- test: tests/core/observability/support.test.js :: returns unresolved when no home and no env candidates exist
- test: tests/core/observability/support.test.js :: returns typed reason when Documents exists but is not a directory
- test: tests/core/observability/support.test.js :: win32 injected on a POSIX host joins with win32 separators (cwd trick)
- test: tests/core/observability/support.test.js :: win32 injected falls back to homeDir with win32 semantics — posix-shaped home is not joined posix-style
- test: tests/core/observability/support.test.js :: linux/darwin keep posix semantics and typed reasons unchanged

## 3. Per-project layout + `project_id_source` precedence

Each project materializes into its own subdirectory under the support dir:
`proj-<sha256(key).slice(0,12)>` — 12 lowercase hex chars. Alternating
projections from sibling projects never share or clobber a manifest.

Key precedence (`projectKeyFor`, identity is the key — never the
pathname):
1. `options.projectKey` → `project_id_source: project_key`
2. `snapshot.project_key` → `project_id_source: project_key`
3. `options.projectRoot` → `project_id_source: project_root`
4. literal `'unknown'` → `project_id_source: unknown`

The `'unknown'` key is never basename-derived: same key + different roots
land in the same `proj-*` dir; same basename + different keys land in
different dirs. `project_id_source` is declared verbatim in the manifest
(`buildManifest` `project_id_source` field); the manifest's
`project_ref_pseudonym` (`proj-<16 hex>`, salted per projection) is a
different artifact from the directory name `proj-<12 hex>` — do not
conflate them.

Evidence:
- test: tests/core/observability/support.test.js :: two projectKeys project into two separate proj-* dirs, both written
- test: tests/core/observability/support.test.js :: identity is the key, never the pathname: same key + different roots → same dir; same basename + different keys → different dirs
- test: tests/core/observability/support.test.js :: no projectKey/project_key/projectRoot → proj-<sha256("unknown")> and project_id_source:unknown
- test: tests/core/observability/support.test.js :: manifest project_id_source is additive: project_key vs project_root

## 4. Ownership + invalidation rules

Ownership (who may write/delete what): a file inside a `proj-*` dir is
projector-owned only when it is a regular file AND
- listed in the previous `manifest.json` `files` map **with**
  `format: ukit-support/1` (a foreign manifest confers no ownership), or
- matches `isOwnedName` (`README.md`, `SUMMARY.md`, `manifest.json`,
  `records.jsonl`) or the `digest-*` convention.

Symlinks, directories, and foreign-named files are never overwritten,
deleted, or traversed. A blocked *required* file (`README.md`/`SUMMARY.md`/
`manifest.json`) degrades the projection with `required_file_blocked`
instead of forcing a write; blocked non-required files land in
`coverage.skipped_files`.

Support-dir/path guards (typed skips, `status: 'skipped'`):
- `support_path_symlink` — support dir or `proj-*` dir is a symlink
- `support_path_not_directory` — exists but is not a directory
- `stage_off` — `config.observability.stage === 'off'` kill switch

Stage-off invalidation: `stage_off` returns before any write AND
best-effort runs `invalidateSupportView(<support dir>/proj-<12-hex>)` for
the resolved project key — owned material does not survive the switch;
foreign files are preserved; unresolvable Documents skips invalidation
silently without changing the skip result.

`invalidateSupportView` reasons: `invalid_dir` (non-string/empty),
`unsupported_file_type` (path is a symlink or not a directory),
`io_*` via `ioReason`. A missing dir is `{ ok: true, removed: [] }`.
It never removes the directory itself, never recurses, never unlinks a
symlink or directory sitting at an owned name.

`REDACTION_VERSION` bump: a prior manifest carrying an older
`redaction_version` invalidates all prior owned material — stale owned
files are removed on the next projection.

Evidence:
- test: tests/core/observability/support.test.js :: never traverses a symlinked support dir; typed skip; link survives
- test: tests/core/observability/support.test.js :: never overwrites or deletes foreign files; user-owned contents survive
- test: tests/core/observability/support.test.js :: never writes through a symlinked file inside the support dir
- test: tests/core/observability/support.test.js :: stage off ⇒ no projection, nothing written
- test: tests/core/observability/support.test.js :: stage off after a written projection removes owned files, preserves foreign keep.txt
- test: tests/core/observability/support.test.js :: invalidateSupportView on a foreign-only dir removes nothing
- test: tests/core/observability/support.test.js :: invalidateSupportView refuses a symlinked dir with typed reason; link survives
- test: tests/core/observability/support.test.js :: invalidateSupportView removes owned names incl. manifest-listed, spares foreign + symlinks
- test: tests/core/observability/support.test.js :: support material is invalidated when REDACTION_VERSION bumps
- test: tests/core/observability/support.test.js :: user deletes the folder → next projection recreates it cleanly
- test: tests/core/observability/support.test.js :: never touches foreign files during pruning

## 5. Projection pipeline + caps

Pipeline: stage gate → Documents resolution → collect (`snapshot.records`
or `readSegments` over `snapshot.root`) → double gate
(`validateSemanticRecord` + `sanitizeForSupport`, default-deny) → age cap →
failure-promoted sort → record cap → bundle-local pseudonymization (salted
sha256, per projection — raw record/trace/session/project IDs never reach
written bytes) → per-trace summary + digest → byte cap → per-file
temp-rename writes with `manifest.json` last (commit point) → stale
owned-file cleanup → `pruneSupportView` (best-effort).

`DEFAULT_CAPS`: `maxBytes` 8 MiB; `maxAgeMs` 30 days; `maxDigests` 8;
`maxRecords` 2000 — heuristic, not benchmark-derived (SPEC §6 unknown).
Coverage honesty: `records_in`, `rejected_records`, `expired_records`,
`truncated_records`, `digests_dropped_by_cap`, `skipped_files`,
`lag_ms: unknown` when undeterminable — gaps are declared, never hidden.
Statuses: `written` | `skipped` | `degraded`.

Evidence:
- test: tests/core/observability/support.test.js :: writes zero forbidden strings, zero raw absolute paths, zero prompt/tee/feedback content
- test: tests/core/observability/support.test.js :: degrades with typed reason and writes nothing to a fallback location
- test: tests/core/observability/support.test.js :: degrades when Documents exists but is not a directory
- test: tests/core/observability/support.test.js :: opaque per-project refs produce distinct bundle-local pseudonyms
- test: tests/core/observability/support.test.js :: cap/age eviction keeps important errors ahead of noisy traces; lag declared
- test: tests/core/observability/support.test.js :: age cap expires old records and declares them in coverage

## 6. Import: single-prefix unwrap + reject-reason map

`validateSupportBundle` accepts a bundle directory, a `.zip` path, or a
Buffer. Zip parsing uses Node built-ins only (STORED + DEFLATE via zlib);
bounds are checked against declared central-directory sizes before any
byte is inflated.

One-folder unwrap (G4-FR09): when every member shares exactly one
top-level `Prefix/` directory — an OS "Compress folder" bundle — the
prefix is stripped before name-safety and manifest checks; prefix-only
dir entries (`Prefix/`) are ignored. Mixed-root archives keep raw names
and fail the flat-name checks (`unsafe_entry_name`) — the loader never
guesses which subtree is the bundle.

Observed reasons — every literal below exists verbatim in source
(`import.js`, `manifest.js`, `projector.js`, `paths.js`):

| Reason | Source | Meaning |
|---|---|---|
| `invalid_input` | import.js | not exactly one of `{ path, buffer }`, or non-file/dir path |
| `input_symlink` | import.js | input path itself is a symlink |
| `not_a_zip` | import.js | no EOCD signature / buffer too short |
| `too_many_entries` | import.js | CD count > `IMPORT_LIMITS.MAX_ENTRIES` |
| `corrupt_central_directory` | import.js | CD bounds/signature bad (incl. leading-junk archives — pinned behavior) |
| `symlink_entry` | import.js | member unix mode `S_IFLNK` — rejected on metadata alone |
| `unsafe_entry_name` | import.js / manifest.js | member or manifest-listed name fails `ENTRY_NAME_RE` (traversal, absolute, backslash, mixed-root leftovers, dotfile) |
| `duplicate_entry` | import.js | repeated member name |
| `unsupported_compression` | import.js | method other than STORED (0) / DEFLATE (8) |
| `entry_too_large` | import.js | declared size > `MAX_ENTRY_BYTES` |
| `bundle_too_large` | import.js | declared total > `MAX_TOTAL_BYTES` |
| `zip_bomb_suspected` | import.js | declared total > `RATIO_FLOOR_BYTES` and > archive × `MAX_RATIO` |
| `corrupt_local_header` | import.js | local header bounds/signature bad |
| `inflate_failed` | import.js | DEFLATE error under `maxOutputLength` |
| `entry_integrity` | import.js | CRC32 or size mismatch |
| `missing_manifest` | import.js | no `manifest.json` member |
| `invalid_manifest` | import.js / manifest.js | unparseable / non-object manifest or `files` map |
| `unsupported_format_version` | manifest.js | `format` ≠ `ukit-support/1` — explicit, never silent skip |
| `missing_files` | manifest.js | manifest-listed member absent |
| `unlisted_entries` | manifest.js | archive member not in manifest (strict mode; dirs are listed-only) |
| `checksum_mismatch` | manifest.js | sha256 mismatch — offender named |
| `unsupported_file_type` | import.js | member extension outside `.md`/`.json`/`.jsonl` (also `invalidateSupportView` on non-dir/symlink dir) |
| `invalid_records_jsonl` | import.js | `records.jsonl` lines fail object parse — line numbers returned |
| `io_*` | import.js / projector.js / paths.js | I/O failures via `ioReason(err)` |

Mixed-root observed reason: mixed-root archives surface as
`unsafe_entry_name` (or `unsupported_file_type`/extension failures on
raw names) — there is no dedicated "mixed root" literal; the raw names
simply fail the flat-name rule.

Success shape: `bundle.import_id` (`imp-<16 hex>` research-local),
`checksums_verified: true`, `untrusted_prose_present`,
`report.injection_signals` — injection-looking strings are imported
verbatim as inert data and flagged, never executed; nothing is written
anywhere (callers must persist into a separate research store, never the
canonical segment root).

Evidence:
- test: tests/core/observability/import.test.js :: accepts a real OS "Compress folder" zip: single shared prefix stripped, checksums verified
- test: tests/core/observability/import.test.js :: accepts mixed DEFLATE + STORED members inside a one-folder zip
- test: tests/core/observability/import.test.js :: rejects mixed-root archives (a/x.md + root.md, a/x.md + b/y.md) with the real typed reason
- test: tests/core/observability/import.test.js :: rejects traversal under the shared prefix (UKit Support/../evil.md)
- test: tests/core/observability/import.test.js :: rejects an archive containing only prefix dir entries (no files)
- test: tests/core/observability/import.test.js :: rejects a unix symlink member (external attrs mode 0120000)
- test: tests/core/observability/import.test.js :: rejects a nested-archive member nested.zip listed in the manifest
- test: tests/core/observability/import.test.js :: leading junk before a valid archive rejects with corrupt_central_directory (pinned behavior)
- test: tests/core/observability/import.test.js :: oversized entry, truncated archive and wrong CRC still reject under the unwrap path
- test: tests/core/observability/import.test.js :: rejects a ../ traversal entry with zero filesystem escape
- test: tests/core/observability/import.test.js :: rejects absolute-path and backslash entries
- test: tests/core/observability/import.test.js :: rejects a zip-bomb (ratio > 100x)
- test: tests/core/observability/import.test.js :: rejects a mismatched checksum with the offending name
- test: tests/core/observability/import.test.js :: rejects an unsupported format version explicitly
- test: tests/core/observability/import.test.js :: rejects an oversized entry
- test: tests/core/observability/import.test.js :: rejects a truncated/garbage archive
- test: tests/core/observability/import.test.js :: rejects unsupported compression methods
- test: tests/core/observability/import.test.js :: imports injection strings verbatim and flags untrusted prose
- test: tests/core/observability/import.test.js :: leak-corpus strings inside prose stay inert data
- test: tests/core/observability/import.test.js :: rejects when manifest lists a file absent from the archive
- test: tests/core/observability/import.test.js :: rejects unlisted entries smuggled into the archive
- test: tests/core/observability/import.test.js :: rejects a bundle without manifest.json
- test: tests/core/observability/import.test.js :: accepts declared telemetry gaps — coverage.gaps visible, no false completeness
- test: tests/core/observability/import.test.js :: v2 bundle against v1 reader → explicit unsupported rejection (not silent skip)
- test: tests/core/observability/import.test.js :: manifest without a format marker is rejected, not assumed
- test: tests/core/observability/import.test.js :: interchange format is independent of schema/digest/UKit versions
- test: tests/core/observability/import.test.js :: accepts a zip file path
- test: tests/core/observability/import.test.js :: accepts a STORED zip buffer of the same bundle
- test: tests/core/observability/import.test.js :: accepts a DEFLATE zip buffer
- test: tests/core/observability/import.test.js :: verifyManifest round-trips a built manifest

## 7. No-upload guarantee (structural, not a promise)

The support stack — `paths.js`, `projector.js`, `manifest.js`,
`import.js`, `retention.js`, `renderer.js` — contains no network
primitive: no `node:http`, `node:https`, `http:`, `https:`, `fetch(`,
`net.connect`, `net.createConnection`, `axios`, `XMLHttpRequest`,
`WebSocket`, `dgram`, or socket import. Upload is not disabled by a flag;
there is no code path that could perform one. This is pinned by a source
scan in `tests/consistency/w4Support.test.js`, not asserted as a policy
claim.

## 8. Explicit unknowns (carried, not resolved)

These unknowns are carried verbatim from SPEC §6 — this cycle did not
resolve them and nothing above may be read as doing so:

- memory-W1 `project_id` linkage: `unknown` — the per-project layout uses
  the unlinked key precedence in §3; memory-key adoption is a later seam,
  never required for G4.
- Win32 `EACCES`/long-path behavior on a real Windows host: `unknown` —
  asserted semantically via injected platform only; a real Windows run is
  future host evidence, not a G4 blocker.
- `maxBytes`/`maxAgeMs`/`maxDigests`/`maxRecords` cap values: `unknown` —
  heuristic defaults, not benchmark-derived; no throughput or size
  distribution claim is made.
- `lag_ms` accuracy under mixed clock sources: `unknown` — `lag_ms:
  unknown` is declared when undeterminable; no clock model is added.
