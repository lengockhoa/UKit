# TASK-013 — parallel-agents.mjs: zero wall-clock → empty eligible → reduce crash

- Status: `done`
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
- 2026-09-25T19:02:00+07:00 · milestone: green-guard-empty-eligible · last-green: 7/7 pass `vitest run tests/scripts/parallelAgentsTimeout.test.js` · files: scripts/bench/parallel-agents.mjs, tests/scripts/parallelAgentsTimeout.test.js · drift: none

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
2026-09-25 · Exec013 — chose small pure-function extraction (`computeRecommendation`, exported + `isMain` guard per runGold.mjs:214 convention) so the base=0 math path is unit-testable — `spawn` floors at ~3-5ms so `wallClockMs=0` cannot be reproduced via spawnSync. Spec's `fail()` message used verbatim when `recommended === null`; JSON `--out` explicitly skipped on that path (allowed by test case 4). Also marked `wallClockMs===0` rows `unmeasurable` in table+JSON per spec "treat wallClock 0 as unmeasurable". Task-file `Status:` flipped to `done`; INDEX.md untouched per contract.

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:feature-implementer (Exec013)
- RED_OUTPUT: `../../node_modules/.bin/vitest run tests/scripts/parallelAgentsTimeout.test.js` → 4 new tests failed `TypeError: computeRecommendation is not a function` (3 pre-existing passed).
- VERIFICATION OUTPUT: `../../node_modules/.bin/vitest run tests/scripts/parallelAgentsTimeout.test.js` → Test Files 1 passed (1), Tests 7 passed (7). `yarn vitest ...` fails `Command "vitest" not found` — worktree has no node_modules (documented); equivalent binary used. Smoke: `node scripts/bench/parallel-agents.mjs --levels 1,2 --cmd "sleep 0.05"` exits 0, prints table + `recommended: 2`, writes JSON. No eslint binary in node_modules — lint not runnable in worktree.
- Status: DONE
- Note: script-level behavior only; `unmeasurable` added to JSON levels rows; fail() exits 1 before --out write on empty eligible (explicit skip, per test case 4).


## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (single-model host; PLAN.md Model-Tier Guard Override applies)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/scripts/parallelAgentsTimeout.test.js
  result: 7 pass / 0 fail (fresh run on main); smoke `node scripts/bench/parallel-agents.mjs --levels 1,2 --cmd "sleep 0.05"` exits 0 with table + recommended: 2 + JSON
TEST_PLAN_COVERAGE: all-followed — 5 new tests cover happy spawn, base=0 NaN path, mid-run zero level, reduce TypeError regression, best-perRunCost pick; real assertions throughout; RED_OUTPUT shows genuine failing run (TypeError before export existed)
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - file: tests/scripts/parallelAgentsTimeout.test.js:76 — `UKIT_BENCH_LEVEL_TIMEOUT_MS: '10_000'` parses via `Number()` → NaN → falls back to 30-min default; the intended 10s bound is silently inert (harmless here, cmd is fast). Use `'10000'`.
    - file: scripts/bench/parallel-agents.mjs:143 — stray double blank line after `computeRecommendation`.
    - file: scripts/bench/parallel-agents.mjs:57 — pre-existing test `--cmd true` can now exit 1 if a level ever measures 0ms (spec-mandated); spawn floor ~3ms makes it latent-flake only, noted for awareness.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Extraction to exported `computeRecommendation` preserves exact prior semantics; reduce seed `rows[0]` is always a member of `eligible` when reduce runs (base===0 returns null first, otherwise rows[0] has factor 1.0 ≤ limit). `isMain` guard matches runGold.mjs convention; symlink invocation edge identical to existing convention.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C78).
