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
