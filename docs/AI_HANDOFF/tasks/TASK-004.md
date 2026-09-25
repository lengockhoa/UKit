# TASK-004 — output-compression mirror: port persistRawOutput EACCES guard (C79-05)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

The shipped `output-compression.mjs` twins never received C78 FR-006: `persistRawOutput` still throws on mkdir/writeFile failure → PostToolUse Bash compression exits 1 and the model loses the compressed output entirely. Port the `src/core/output/index.js` guard verbatim.

## Target Files

- `template_project/.claude/ukit/runtime/output-compression.mjs:515-544` + `.claude/ukit/runtime/output-compression.mjs` — BOTH twins, identical edit: wrap persistRawOutput mkdir+writeFile in try/catch → `{rawSaved:false, rawPath:'', rawBytes:0}` on failure (verbatim port of `src/core/output/index.js` C78 FR-006). Twins byte-identical today — keep them so.
## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | compress + persist raw to writable tee dir | `{rawSaved:true, rawPath, rawBytes>0}`, compression result present | tmp dir mirror import |
| 2 | regression | tee dir write fails (EACCES/ENOSPC) | returns `{rawSaved:false, rawPath:'', rawBytes:0}`; compression result still returned — function resolves, never throws | chmod/unwritable dir or mocked writeFile |
| 3 | edge (missing dir) | tee parent mkdir fails | same `{rawSaved:false}` degrade, no throw | ENOENT-rooted unwritable path |

## Test Files

- `tests/core/outputCompression.test.js` — add mirror-imported case (file exists).
- `tests/hooks/outputCompressionHook.test.js` — hook-level no-crash case (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/outputCompression.test.js tests/hooks/outputCompressionHook.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Mirror twins byte-identical to each other after edit.
- [ ] Compression result reaches the model even when raw persist fails.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — port is verbatim from `src/core/output/index.js` (already-fixed twin).
- Produces: `persistRawOutput` return shape `{rawSaved, rawPath, rawBytes}` — failure variant added to mirrors (already exists in src).

---

## Discussion

(chưa có comment)
