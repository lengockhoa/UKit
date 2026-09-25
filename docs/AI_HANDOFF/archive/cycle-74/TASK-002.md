# TASK-002 — One-folder zip UX + hostile-zip coverage

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G4-FR09, G4-FR10, G4-FR11; §4
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close GAP-d/e: make a real OS "Compress folder → .zip" bundle (entries
prefixed `FolderName/…`) importable, and add real hostile-vector coverage
— zip symlink entries, nested-archive members, trailing garbage — all
rejecting with typed reasons and zero filesystem escape.

## Target Files

- `src/core/observability/support/import.js` —
  (a) **one-folder unwrap**: after central-directory parse, if every
  member name shares exactly one top-level directory prefix
  (`prefix/…`), strip the prefix before all name-safety/manifest checks;
  members of mixed root (no shared single prefix, or any member already
  at root while others are prefixed) → keep flat-namespace behavior
  (they fail `unsafe_entry_name` / `unlisted_entries` as today — pin the
  observed reason in test); traversal under the prefix (`x/../evil`)
  still rejected after unwrap; prefix-only dir entries (name ends `/`)
  ignored;
  (b) reject `symlink_entry` when central-directory external file
  attributes carry unix mode `(mode & 0o170000) === 0o120000` — parse
  external attrs at CD offset +38;
  (c) pin nested-archive: a member whose name maps to `.zip` (after
  unwrap) reaches the existing extension allowlist check → typed
  `unsupported_entry_type` (name the reason literally; if current code
  emits a different reason for disallowed extensions, use the real one);
  (d) pin trailing-garbage/EOCD-offset edge: `findEocd` already scans —
  assert a valid archive + leading junk still parses or rejects with a
  typed reason, whichever is real (document the actual behavior in test).
- `tests/core/observability/import.test.js` — extend only. Zip fixtures
  MUST be real buffers built in-test (reuse existing zip-builder helper
  pattern in this file; STORED + DEFLATE).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | real one-folder zip `UKit Support/{README.md,manifest.json,records.jsonl}` → accepted | `ok:true`, checksums verified, bundle parsed — the nontechnical-zip gate evidence | full bundle zip-built with `UKit Support/` prefix on every member |
| 2 | edge | mixed-root archive (`a/x.md` + `b/y.md` or `a/x.md` + `root.md`) | rejected with the real typed reason (`unsafe_entry_name`/`unlisted_entries` — pin actual); zero writes | crafted zip |
| 3 | edge | `UKit Support/../evil.md` traversal under the prefix | rejected `unsafe_entry_name` after unwrap; zero filesystem escape | crafted zip |
| 4 | edge | member with external-attr unix mode `0o120000` (symlink) | rejected `symlink_entry` before extraction | crafted zip with correct CD external attrs |
| 5 | edge | member `nested.zip` inside otherwise-valid bundle | rejected with the extension/type reason (pin literal); bundle never partially accepted | crafted zip |
| 6 | edge | oversized entry + truncated archive + wrong CRC | existing cases stay green under unwrap path | existing fixtures |
| 7 | unit | DEFLATE + STORED mixed members inside one-folder zip | accepted, CRC + declared-size verified per member | crafted zip |
| 8 | edge | archive with only `prefix/` dir entries and no files | rejected (no manifest) with typed reason — never a crash | crafted zip |
| 9 | regression | flat unprefixed zip still accepted (current behavior) | existing STORED/DEFLATE/path tests green | existing fixtures |

## Test Files

- `tests/core/observability/import.test.js` — chứa các test ở trên.

## Verification Commands

```bash
yarn vitest run tests/core/observability/import.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan (support/chain green).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `verifyManifest`, `isSafeEntryName`, `MANIFEST_NAME`,
  `IMPORT_LIMITS` — existing exports, unchanged signatures.
- Produces: `validateSupportBundle` rejects `symlink_entry` and accepts
  single-prefixed zips — TASK-003 documents both rules and the reason
  codes; no signature changes.

## Discussion

(chưa có comment)

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- STATUS: DONE (uncommitted, per contract)
- RED (before fix, `vitest run tests/core/observability/import.test.js`):
  - `one-folder unwrap > accepts a real OS "Compress folder" zip` — expected true, got false (unsafe_entry_name on `UKit Support/…`)
  - `one-folder unwrap > accepts mixed DEFLATE + STORED members` — expected true, got false
  - `one-folder unwrap > only prefix dir entries` — expected `missing_manifest`, got `unsafe_entry_name`
  - `hostile vectors > unix symlink member` — expected `symlink_entry`, got `missing_files`
  - `hostile vectors > oversized/truncated/wrong-CRC under unwrap` — expected `entry_too_large`, got `unsafe_entry_name`
- Changes: `src/core/observability/support/import.js` — parse CD external attrs (offset +38); single-shared-`Prefix/` unwrap before name-safety/manifest checks (prefix-only `Prefix/` dir entries dropped; mixed-root archives keep raw names); `symlink_entry` rejection on unix S_IFLNK mode before extraction; header doc updated. `tests/core/observability/import.test.js` — `zipStore` gained `externalAttrs` field; 9 new tests in 2 describes.
- Pinned real behaviors: mixed-root → `unsafe_entry_name`; nested `.zip` member listed in manifest → `unsupported_file_type` (literal used; code emits `unsupported_file_type`, not `unsupported_entry_type`); leading junk → `corrupt_central_directory` (cd_offset is absolute, prepended junk shifts CD into garbage); prefix-only archive → `missing_manifest`.
- GREEN: `vitest run tests/core/observability/import.test.js` → 34/34 pass. Regression: import + support + chain + privacy suites → 294/294 pass.

## Reviewer Verdict

- REVIEWER_MODEL: devin/swe-2
- Verdict: APPROVED-WITH-MINOR
- Executor model same as reviewer — recorded as same-model override per contract; review proceeded.
- Verification: `yarn vitest run tests/core/observability/import.test.js` → 34/34 PASS (re-run by reviewer).
- Unwrap safety: single-shared-`Prefix/` detection correct — any root-level/leading-slash member (`indexOf('/') <= 0`) disables unwrap, so mixed-root archives keep raw names and fail `unsafe_entry_name`/`unlisted_entries` as before; `P/../evil` unwraps to `../evil` → rejected by `isSafeEntryName`; prefix-only dir entries dropped; `entries` map populated with unwrapped names so dup-check and manifest lookup stay consistent. No symlink following (in-memory buffer only).
- Symlink check: external attrs read at CD offset +38 (correct per APPNOTE §4.4.15), unix mode `(attrs >>> 16) & 0o170000 === 0o120000` → `symlink_entry` before payload touch; non-unix zips (attrs=0) unaffected.
- Pinned real reasons verified against code: `unsupported_file_type` (not `unsupported_entry_type`), `corrupt_central_directory` for leading junk (cd_offset is absolute), `missing_manifest` for prefix-only archive. Minor: leading-junk `findEocd` comment could note absolute-offset semantics, but behavior is correctly pinned in test.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C74 precedent). Reviewer independently re-ran Verification Commands.
