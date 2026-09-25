# TASK-017 — packageVersion: repin config-version assertion to install-stamp semantics (ST-002)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 ST-002
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`tests/core/packageVersion.test.js:31` asserts `runtimeConfig.version === pkg.version` literally — but `.ukit/storage/config.json` is stamped at install time and legitimately lags package.json between release bumps (currently 3.0.7 vs 3.0.10 → permanent red suite). Repin to the real invariant: semver + `<= pkg.version` (equal right after install).

## Target Files

- `tests/core/packageVersion.test.js:24-32` — replace literal `toBe` with: config version is valid semver AND `<= pkg.version` (semver-compare helper inline or via version parse); when equal, still passes.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | config version equal to pkg.version | passes | install-fresh state |
| 2 | regression | config version older than pkg.version (3.0.7 vs 3.0.10) | passes — lag is legitimate | current live config |
| 3 | edge (newer config) | config version NEWER than pkg.version | fails — config from a newer install on older checkout is a real anomaly | hypothetical fixture assertion documented in test |

## Test Files

- `tests/core/packageVersion.test.js` — repin (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/packageVersion.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Test encodes install-stamp semantics, not release-time coincidence.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `pkg.version` + `.ukit/storage/config.json` `version` field.
- Produces: semver-lag invariant (config ≤ pkg).

---

## Discussion

(chưa có comment)

## Progress

- 2026-09-25T23:32:40+07:00 · milestone: repin-config-version-invariant · last-green: vitest run tests/core/packageVersion.test.js (4/4 pass) · files: tests/core/packageVersion.test.js · drift: none

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec017
SUMMARY: Repinned the runtime-config version assertion from literal `toBe(pkg.version)` to the install-stamp invariant — config version is valid semver AND `<= pkg.version` — via an inline `compareSemver` helper; added an edge test proving a config newer than pkg is flagged as an anomaly.
TEST_PLAN_FOLLOWED: task §Test Cases (all 3 rows)
FILES_CHANGED:
  - tests/core/packageVersion.test.js: replaced literal equality with semver + `<= pkg.version` invariant; added `compareSemver` helper and "newer config flagged" edge test.
TESTS_ADDED:
  - tests/core/packageVersion.test.js: "flags a runtime config version newer than package.json"
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/core/packageVersion.test.js (in .worktrees/task-017)
  result: 4 pass / 0 fail
  output_excerpt: |
    RED (before): expected '3.0.7' to be '3.0.10' // Object.is equality — 1 failed | 2 passed
    GREEN (config 3.0.7 < pkg 3.0.10): 4 passed (4)
    Mutation (config 99.0.0 > pkg): invariant test correctly fails — 1 failed | 3 passed
    Happy (config 3.0.10 == pkg): 4 passed (4)
ISSUES: none — `.ukit/storage/config.json` is gitignored install state; staged `{version:"3.0.7"}` fixture in worktree to exercise the assertion (worktrees otherwise carry no `.ukit/` and the test would skip).
HANDOFF_TO_REVIEWER: yes — Handoff mode, STATUS DONE
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/core/packageVersion.test.js (main repo)
  result: 4 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — equal/lag rows covered live (config 3.0.7 < pkg 3.0.10 in main checkout); newer-config edge exercised per task §Test Cases pre-authorized fixture approach
FINDINGS:
  critical: none
  important: none
  minor:
    - tests/core/packageVersion.test.js:44 — edge test exercises compareSemver with literals rather than a staged config fixture; acceptable per task pre-authorization, noted only
NEXT_STATUS_FOR_INDEX: approved
NOTES: package.json has no lint/typecheck script, so verification set is complete. Executor==reviewer model is the human-approved single-model-host override (PLAN.md) — no refusal. Diff is a clean repin to the install-stamp invariant; compareSemver is guarded by the semver regex assertion.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
