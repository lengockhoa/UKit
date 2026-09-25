# TASK-015 — decision-coverage.mjs: guard scan reads + main() catch

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-022
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Bare `main();` (:295) + unguarded `fs.readFileSync` in the scan loop (:263): `--extra-scan <dir>` passes existsSync then EISDIR-crashes; TOCTOU delete/EACCES same. Wrap reads → `decision-coverage: cannot read <file>: <code>` + exit 1; reject non-file `--extra-scan` paths.

## Target Files

- `scripts/audit/decision-coverage.mjs` — scan loop (:263) try/catch readFileSync → diagnostic exit 1; `--extra-scan` values validated `fs.statSync(...).isFile()`; ensure top-level `main()` failure path prints diagnostic + exit 1 (:295).

## Progress

- 2026-09-25T19:03:34+0700 · milestone: green · last-green: vitest run tests/scripts/decisionCoverage.test.js — 8/8 pass + smoke `--extra-scan src` exits 1 with `extra-scan path is not a file` · files: scripts/audit/decision-coverage.mjs, tests/scripts/decisionCoverage.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `node decision-coverage.mjs` | exits 0 (committed allowlist covers all points) | repo cwd |
| 2 | edge (dir as file) | `--extra-scan src` (directory) | exit 1, `decision-coverage:` message naming path — no EISDIR stack | spawnSync |
| 3 | edge (EACCES) | `--extra-scan` a chmod-000 file | exit 1, `cannot read` diagnostic | tmp file chmod 000 |
| 4 | regression | previously: raw uncaught exception | now structured diagnostic + exit 1 | fixture from #2 |

## Test Files

- `tests/scripts/decisionCoverage.test.js` — add cases above (file exists; spawnSync convention).

## Verification Commands

```bash
yarn vitest run tests/scripts/decisionCoverage.test.js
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
- Produces: script-level behavior only — `decision-coverage: cannot read <file>: <code>` diagnostic.

---

## Discussion

(chưa có comment)

---
