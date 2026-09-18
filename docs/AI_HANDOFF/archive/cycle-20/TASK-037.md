# TASK-037 — Source-side inspector + renderer + fixtures (Phase 0–1 TDD)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 TASK-037 · spec `docs/PROJECT_IMPORTANT_SPEC.md` §3, §4, §5.2, §6, §12.1, §17 Phase 0–1

## Goal

Implement `src/core/projectImportant.js`: bounded inspector (open no-follow → `fstat` → `isFile` → fd-read; stop at code point 6,001; strict UTF-8; control-char policy; BOM handling) plus the deterministic envelope renderer and all frozen constants (filename, 6,000 limit, envelope header/footer, oversize warning, six invalid-state warnings, secret-blocked warning, state names, remediation classes). Includes the Phase-0 fixture corpus covering every normative state.

## Target Files

- `src/core/projectImportant.js` — new module (see Interfaces).
- `tests/core/projectImportant.test.js` — new test file (all cases below).
- `tests/fixtures/projectImportant/` — fixture corpus: UTF-8/BOM/CRLF/emoji/combining-marks/controls/secrets/oversize boundaries (5,999 / 6,000 / 6,001 code points).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | valid file renders full envelope | output byte-matches frozen envelope: header literal, preserved body, footer literal; state `ready`; `codePointCount` correct | small valid fixture |
| 2 | edge (boundary) | 6,000 vs 6,001 code points | 6,000 → full inject, no warning; 6,001 → exactly first 6,000 code points + exact frozen oversize warning (spec §3.3); source untouched | fixtures at 5,999/6,000/6,001 |
| 3 | edge (boundary) | emoji + combining marks at boundary | `😀` counts as 1 code point; no surrogate split at position 6,000; grapheme-with-combining-mark counts per code point | emoji/combining fixtures straddling limit |
| 4 | edge (encoding) | BOM / CRLF / whitespace / no-final-newline | leading UTF-8 BOM excluded from count and body, source bytes unchanged; CRLF + leading/trailing whitespace + missing trailing newline preserved verbatim in body | BOM+CRLF fixture |
| 5 | edge (malformed input) | invalid UTF-8 variants | invalid continuation, overlong, surrogate-range encoding, >U+10FFFF, truncated multibyte → state `invalid-utf8`, exact frozen warning, no `U+FFFD` injection | per-variant byte fixtures |
| 6 | edge (malformed input) | control characters | NUL, other C0, C1 `U+007F`–`U+009F` in injected region → `unsafe-control` + exact warning; tab/LF/CR allowed | control-char fixtures |
| 7 | edge (file type) | symlink / directory / FIFO / unreadable | each → `unsafe-type` (or `unreadable`) + exact frozen warning; symlink never followed (assert via fd-level stat on a link to a valid file) | tmpdir symlink/dir; FIFO on supported Unix only |
| 8 | edge (empty) | empty file | state `empty` + exact frozen warning | 0-byte fixture |
| 9 | happy (security) | secret-shaped body blocked | unallowlisted secret in body → `secret-blocked`, exact frozen warning (spec §5.2), no body/excerpt/hash in output or diagnostics; allowlisted hash + `sensitiveDataGate=false` both permit injection | secret + allowlist fixtures |
| 10 | edge (resource bound) | huge file bounded read | oversized sparse/streamed file → inspector stops after code point 6,001; retained state ≤6,001 code points; fd closed | generated multi-MB fixture |
| 11 | edge (determinism) | repeated render | same input+config → byte-identical output across calls; no timestamp/session/hash/path in output | any fixture, render twice |
| 12 | edge (missing) | missing file | state `missing` + exact frozen warning; a read ERROR (EACCES) is NOT reported as missing | absent path + chmod-0 file |

## Test Files

- `tests/core/projectImportant.test.js`

## Verification Commands

```bash
yarn vitest run tests/core/projectImportant.test.js
```

Lint/typecheck: N/A — no lint/typecheck script exists in this repo.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first — module does not exist).
- [ ] Every normative state (`ready/oversized/empty/missing/invalid-utf8/unsafe-control/secret-blocked/unsafe-type/unreadable`) has ≥1 fixture.
- [ ] No `.length` counting of user text; no `readFile()` of whole arbitrary-size file; peak retained body ≤6,001 code points.
- [ ] `body` exists only on the runtime-local return; never serialized into diagnostics.
- [ ] All warning/envelope strings byte-equal to spec §3.3/§5.2/§6/§6.1 literals.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-036 (consumes `scanText`/`isSensitiveDataGateEnabled`/`loadSensitiveAllowlist` from `src/core/sensitiveValueScanner.js`)

## Interfaces

- Consumes: `scanText`, `isSensitiveDataGateEnabled`, `loadSensitiveAllowlist` from `src/core/sensitiveValueScanner.js` (signatures per TASK-036).
- Produces (consumed by TASK-038 mirror, TASK-044 status/doctor):
  - `inspectProjectImportant(options: { projectRoot: string, config? }) => Promise<{ state, body, codePointCount, oversized, bom, rendered, remediationClass }>`
  - `renderProjectImportant(inspection) => string`
  - `renderProjectImportantForProject(projectRoot, options) => Promise<{ ...same shape, rendered populated }>`
  - Frozen constants: `PROJECT_IMPORTANT_FILENAME='PROJECT_IMPORTANT.md'`, `PROJECT_IMPORTANT_CODEPOINT_LIMIT=6000`, envelope header/footer, all warning literals, `PROJECT_IMPORTANT_STATES`, `PROJECT_IMPORTANT_REMEDIATION` classes (`install-repairable`/`owner-action`/`advisory-host-limit`).

---

## Discussion

(chưa có comment)

---

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-opus-4-8 (model id not directly exposed; session model per harness = opus-tier)
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT:
```
 FAIL  tests/core/projectImportant.test.js [ tests/core/projectImportant.test.js ]
Error: Failed to load url ../../src/core/projectImportant.js (resolved id: ../../src/core/projectImportant.js) in /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-037/tests/core/projectImportant.test.js. Does the file exist?
 loadAndTransform node_modules/vite/dist/node/chunks/dep-BK3b2jBa.js:51969:17
 Test Files  1 failed (1)
      Tests  no tests
```
Verification Output:
```
$ yarn vitest run tests/core/projectImportant.test.js
 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-037
 ✓ tests/core/projectImportant.test.js (30 tests) 42ms
 Test Files  1 passed (1)
      Tests  30 passed (30)
Done in 0.51s.
```
Status: PASS
Note: vitest.config.js excludes `**/.worktrees/**` — tests must run with cwd inside the worktree (verified). O_NONBLOCK used so FIFO open fails fast instead of blocking; framing newline added before END marker only when body lacks trailing newline (body bytes verbatim, spec §6 allows framing newline outside body). No `.length` on owner text; bounded fd-read stops at code point 6,001.

## Reviewer Verdict
VERDICT: approved_minor
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: claude-opus-4-8
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: src/core/projectImportant.js:20 — `stat` imported as `lstat` but follows symlinks; open-error fallback (line 140) can label a symlinked path 'unreadable' instead of 'unsafe-type' (rarely reached; fail-closed either way). src/core/projectImportant.js:171 — BOM stripped only when first read returns >=3 bytes; a short first read would leak BOM into body/count (implausible for regular files). src/core/projectImportant.js:309 — renderProjectImportant throws TypeError on fabricated `{state:'ready', body:undefined}` input instead of warning fallback.
NEXT_STATUS_FOR_INDEX: approved_minor
