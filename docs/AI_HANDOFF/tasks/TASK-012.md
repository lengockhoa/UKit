# TASK-012 — audit-perf.mjs: arg missing-value + settings parse + top-level catch

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-019
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`audit-perf.mjs` crashes raw on three paths: flag-as-last-arg (`--root` → `path.resolve(undefined)` TypeError), corrupt settings.json (`JSON.parse` escapes), and bare `await main()` (:1177) with no catch.

## Target Files

- `scripts/perf/audit-perf.mjs` — parseArgs (:92-95): missing/`--`-prefixed value → usage error + exit 1 (mirror decision-coverage.mjs:172-177); loadSettings (:396-397): try/catch → `{file, settings:null}` + report parse failure; add `.catch` on main() → `[audit-perf] <msg>` + exit 1.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `node audit-perf.mjs` in repo root | exits 0, prints audit | repo cwd |
| 2 | edge (missing value) | `--root` as last argv | exit 1, usage message naming `--root`, no TypeError stack | spawnSync |
| 3 | edge (corrupt settings) | candidate settings.json with `<<<<<<<` markers | exits 0, settings section reports parse failure | tmp root with corrupt settings |
| 4 | regression | `node audit-perf.mjs --root` | no unhandled rejection; exit 1 | spawnSync |

## Test Files

- `tests/scripts/auditPerf.test.js` — (new) cases above (spawnSync convention per tests/scripts/decisionCoverage.test.js).

## Verification Commands

```bash
yarn vitest run tests/scripts/auditPerf.test.js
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
- Produces: script-level behavior only — no exported API.

---

## Discussion

(chưa có comment)

---
