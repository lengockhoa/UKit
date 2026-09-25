# TASK-010 — instructionRenderer: typed read errors + mkdir before write

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-015, FR-016
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`renderInstructionsFromDisk` does bare sync reads of layout.yaml/repo-vars.yaml/package.json/5 overlays and writes targets without ensuring parent dirs. Wrap reads in a typed `Failed to read render input <rel>: <code>` error; `mkdirSync(dirname, {recursive:true})` before each write.

## Target Files

- `src/render/instructionRenderer.js` — reads (:189-197) try/catch → rethrow `Failed to read render input <rel>: <code>`; write loop (:205-207) ensure parent dir (or route through existing writeFileAtomic/ensureDir if present).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | all inputs present | render completes, targets written | full template_project fixture |
| 2 | edge (missing overlay) | one overlay renamed away | throws `Failed to read render input <rel>: ENOENT` naming the file | tmp copy minus one overlay |
| 3 | edge (missing target dir) | layout target with non-existent parent dir | write succeeds (dir created) | target path under new subdir |
| 4 | regression | render on partial checkout | diagnosable message, not bare stack | fixture from #2 |

## Test Files

- `tests/consistency/instructionRender.test.js` — add cases above (file exists).

## Verification Commands

```bash
yarn vitest run tests/consistency/instructionRender.test.js tests/render/renderTemplate.test.js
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
- Produces: `renderInstructionsFromDisk()` — error messages now name the failing input path; no signature change.

---

## Discussion

(chưa có comment)

---
