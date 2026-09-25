# TASK-001 — Path semantics + per-project layout + disable/invalidation

- Status: `pending_review`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G4-FR02, G4-FR05, G4-FR07; §4
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close GAP-a/b/c: make the Documents resolver and every path join
platform-correct for injected `platform`, isolate multi-project
projection into per-project subdirectories, and make disabling the
projector invalidate previously-owned support material so an unsafe
snapshot can never survive the switch.

## Target Files

- `src/core/observability/support/paths.js` — resolve/join with
  `path.win32` when `platform === 'win32'`, else `path.posix`; identical
  candidates and typed reasons (`no_home`, `documents_not_found`,
  `documents_not_directory`, `documents_not_writable`, `io_*`).
- `src/core/observability/support/projector.js` —
  (a) `resolveStage` handling: when stage resolves `'off'`, best-effort
  call `invalidateSupportView` on the resolved project's prior dir
  (only if Documents resolves; skip silently otherwise) BEFORE returning
  `{status:'skipped', reason:'stage_off', bytes:0}` — never blocks,
  never touches foreign files;
  (b) projection target becomes
  `<resolved>/proj-<sha256(projectKey).slice(0,12)>` where projectKey
  precedence = `options.projectKey` > `snapshot.project_key` >
  `options.projectRoot` > `'unknown'` (literal `unknown` key, never a
  repo basename); manifest gains additive field
  `project_id_source: 'project_key'|'project_root'|'unknown'`;
  (c) export `invalidateSupportView(dir) → Promise<{ok:true, removed:string[]}|{ok:false, reason:string}>`
  — removes only names that are owned (previous manifest list when it
  carries our `format`, plus `retention.js` `isOwnedName` allowlist +
  `digest-*` convention), never follows symlinks, typed failure.
- `tests/core/observability/support.test.js` — extend only.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | win32 injected → `dir` uses `path.win32` semantics (drive-relative join, `\` separators on the returned string) | `resolveSupportDir({platform:'win32', env:{USERPROFILE:'C:\\Users\\A'}})` returns `dir` equal to `path.win32.join('C:\\Users\\A','Documents','UKit Support')`; FS-existence checks skipped/failed-per-host — assert path-string level via platform where stat fails → verify string before stat or mock-less: resolve returns reason, so assert via a real temp dir ONLY for posix; for win32 assert joined string on the not-found path by checking `dir` is absent and reason typed — implement as: build resolvable candidate under a fake drive shape is host-dependent, so test asserts `(candidates via returned dir)` on platforms where the injected homeDir is a real tmpdir and platform 'win32' still produces win32-joined `dir` when stat succeeds with a real posix tmpdir | real tmpdir + injected platform/env |
| 2 | edge | `platform:'linux'`/`darwin` unchanged — posix separators, same reasons | existing 6 resolver cases stay green | existing tests |
| 3 | unit | two `projectKey`s → two `proj-*` dirs, alternating projections both `status:'written'`, neither dir's manifest blocked | two populated dirs; foreign-content count zero | fake home + enabledOpts + two keys |
| 4 | edge | same key after "rename" (different basename, same key) → same `proj-*` dir; same basename + different keys → different dirs | identity is the key, never pathname | two projectRoots sharing basename |
| 5 | unit | `stage:'off'` after a written projection → `status:'skipped'`, `reason:'stage_off'`, owned files gone from disk, foreign `keep.txt` survives | remove-before-return; result unchanged | pre-seeded dir with manifest + foreign file |
| 6 | edge | `invalidateSupportView` on: dir with only foreign files → `removed:[]`, all survive; dir missing → `{ok:true, removed:[]}` or typed reason, never throws; symlinked dir → typed refuse, link survives | ownership discipline | crafted dirs |
| 7 | edge | no `projectKey`/`projectRoot`/`project_key` → dir `proj-<sha256('unknown').slice(0,12)>`, manifest `project_id_source:'unknown'` | unknown stays unknown, never invented | snapshot without refs |
| 8 | unit | manifest `project_id_source` additive — `ukit-support/1` format unchanged, existing manifest tests green | additive field only | — |

## Test Files

- `tests/core/observability/support.test.js` — chứa các test ở trên.

## Verification Commands

```bash
yarn vitest run tests/core/observability/support.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan (import/chain/rollout green).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing (TASK-003 owns contract doc).

## Dependencies

- (none)

## Interfaces

- Consumes: `resolveSupportDir(opts)`, `resolveStage(config)`,
  `sanitizeForSupport`, `isOwnedName`, `writeFileAtomic`,
  `pruneSupportView`, `REDATION_VERSION` — all existing exports.
- Produces: `invalidateSupportView(dir)` (new export, consumed by
  projector stage-off path and future CLI); manifest field
  `project_id_source` (read by TASK-003 doc + w4Support.test.js);
  per-project dir convention `proj-<12-hex>` (TASK-003 names it).

## Discussion

(chưa có comment)

## Executor Report

- `EXECUTOR_MODEL: devin/swe-2`
- RED (before implementation): `yarn vitest run tests/core/observability/support.test.js` → `Tests 22 failed | 11 passed (33)` — new TASK-001 describes fail on missing `proj-*` layout, absent `project_id_source`, missing `invalidateSupportView` export, posix join under injected win32; existing tests fail on flat-layout assumptions.
- GREEN (after): same command → `Tests 33 passed (33)`.
- Changes:
  - `src/core/observability/support/paths.js` — `pathFor(platform)` picks `path.win32`/`path.posix`; all candidate joins + final `dir` join use it; candidates and typed reasons unchanged.
  - `src/core/observability/support/projector.js` — `projectKeyFor` (precedence options.projectKey > snapshot.project_key > options.projectRoot > 'unknown'), `projectDirName` = `proj-<sha256(key).slice(0,12)>`; stage-off resolves Documents and best-effort calls `invalidateSupportView` on the project's prior dir before returning `{status:'skipped',reason:'stage_off',bytes:0}`; resolved-dir and proj-dir both lstat-checked (symlink/not_directory typed skips); manifest gains additive `project_id_source`; new export `invalidateSupportView(dir)` — manifest-with-our-format list ∪ `isOwnedName` ∪ `digest-*`, regular files only, symlinked/missing dir → `{ok:true,removed:[]}`/`{ok:false,reason:'unsupported_file_type'}`, never follows symlinks.
  - `tests/core/observability/support.test.js` — +12 tests in 3 new describes; `projDirOf` helper; existing reads repointed to proj dir (behavior change, not re-pinning).
  - `tests/core/observability/rollout.test.js` — `projDirOf` helper; e2e bundle validation pointed at proj dir.
- Regression: `yarn vitest run tests/core/observability` → `399 passed | 1 failed` — sole failure is `docs:render:check` CLAUDE.md/AGENTS.md DRIFT, pre-existing on main (verified by running the command in main checkout).
- Notes: symlinked support dir is refused with `unsupported_file_type` inside `invalidateSupportView` (dir-level), while projector path checks keep their `support_path_symlink`/`support_path_not_directory` vocabulary.

## Reviewer Verdict

- `REVIEWER_MODEL: devin/swe-2`
- Override: EXECUTOR_MODEL identical to reviewer model (`devin/swe-2`); override recorded per review protocol, review proceeded.
- Verification: `yarn vitest run tests/core/observability/support.test.js` → 33/33 passed.
- Verdict: **APPROVED-WITH-MINOR**
- Findings:
  - paths.js: `pathFor(platform)` correctly applies `path.win32`/`path.posix` to all candidate joins and the final `dir` join; injected-platform semantics correct.
  - invalidateSupportView: lstat-only (never follows symlinks), refuses symlinked/non-directory dir with typed `unsupported_file_type`, removes only manifest-our-format ∪ `isOwnedName` ∪ `digest-*` regular files, foreign files survive. Stage-off path resolves Documents first, best-effort invalidates only this project's `proj-*` dir — correct.
  - proj-<sha256(key).slice(0,12)> layout + key precedence + additive `project_id_source` match spec; write path keeps lstat ownership discipline.
  - MINOR 1: `path.join` (host-mode) joins `resolved.dir` → `proj-*` rather than `pathFor(options.platform)`; harmless in practice (win32-resolved dirs only exist on win32 hosts) but technically inconsistent with the injected-platform contract.
  - MINOR 2: stage-off invalidation does not remove legacy flat-layout owned files at `<resolved>` root — pre-dates per-proj dirs; no migration sweep was specified, noted for contract doc (TASK-003).

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C74 precedent). Reviewer independently re-ran Verification Commands.
