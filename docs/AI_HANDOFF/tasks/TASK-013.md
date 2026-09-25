# TASK-013 — parallel-agents.mjs: zero wall-clock → empty eligible → reduce crash

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-020
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`wallClockMs=0` (sub-ms `--cmd`) makes every `slowdownFactor` NaN → `eligible` empty → `eligible.reduce(..., eligible[0])` derefs undefined → cryptic TypeError after the full benchmark ran. Guard: empty eligible → clear `fail()` message; seed reduce with `rows[0]`; treat wallClock 0 as unmeasurable.

## Target Files

- `scripts/bench/parallel-agents.mjs` — recommendation math (:148-155): `if (eligible.length === 0) fail('no level met slowdown limit (base wall clock 0ms?)')`; reduce seeded `rows[0]`; wallClockMs===0 → marked unmeasurable.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `--cmd "sleep 0.05" --levels 1,2` | exits 0, prints table + recommendation | spawnSync |
| 2 | edge (zero wall clock) | `--cmd "true" --levels 1` | exit 1 with `no level met slowdown limit` (or `unmeasurable`) message — NOT `Cannot read properties of undefined` | spawnSync |
| 3 | edge (all NaN factors) | base=0 math path | every row marked unmeasurable; clear message | same as #2 |
| 4 | regression | previously crashed after full run | fails fast/clearly; JSON report behavior consistent (either written or explicit skip) | spawnSync |

## Test Files

- `tests/scripts/parallelAgentsTimeout.test.js` — add cases above (file exists; uses spawnSync on this script).

## Verification Commands

```bash
yarn vitest run tests/scripts/parallelAgentsTimeout.test.js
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
- Produces: script-level behavior only — `fail(msg)` idiom already in file.

---

## Discussion

(chưa có comment)

---
