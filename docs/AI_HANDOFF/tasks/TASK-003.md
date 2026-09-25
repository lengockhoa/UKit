# TASK-003 — output: guard persistRawOutput tee write

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-006
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`persistRawOutput`'s mkdir+writeFile of the raw-output tee gets a guard so an unwritable `.ukit/storage/tee/` doesn't reject `captureCompressedToolOutput` — compression result still flows.

## Target Files

- `src/core/output/index.js` — `persistRawOutput` (:460-461) wrap mkdir+writeFile → on failure return `{rawSaved:false, rawPath:'', rawBytes:0}`.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | writable tee dir | rawSaved:true, rawPath set, rawBytes>0 | tmp project root |
| 2 | edge (EACCES) | tee dir unwritable | `{rawSaved:false, rawPath:'', rawBytes:0}`, no throw | chmod 0555 tee dir or mocked fs |
| 3 | edge (ENOSPC) | writeFile rejects ENOSPC | same zeroed result, no rejection | mock fs.writeFile reject |
| 4 | regression | captureCompressedToolOutput with unwritable tee | resolves with compression result, no unhandled rejection | call chain at :1323 |

## Test Files

- `tests/core/outputCompression.test.js` — add cases above (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/outputCompression.test.js tests/hooks/outputCompressionHook.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `persistRawOutput(projectRoot, {…})` → `Promise<{rawSaved:boolean, rawPath:string, rawBytes:number}>` — never rejects on fs failure.

---

## Discussion

(chưa có comment)

---
