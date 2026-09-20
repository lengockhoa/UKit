# TASK-002 — modelTiers.ompRole schema in all 3 config sources + mirror test

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003; §7; §11 row 8
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Record the UKit-tier → omp-native-role binding in `orchestration.modelTiers` as an `ompRole` field, kept in sync across the runtime defaults, the shipped template config, and this repo's live config; extend the existing mirror test to pin the new field.

## Target Files

- `src/core/runtimeConfig.js` — `orchestration.modelTiers` defaults: add `ompRole` to each entry → `lite: {…, ompRole: 'smol'}`, `code: {…, ompRole: 'default'}`, `smart: {…, ompRole: 'slow'}`, `vision: {…, ompRole: 'vision'}`. Extend vision `note`? No — keep note text; add a short comment that `ompRole` is the `.omp/config.yml` modelRoles key this tier binds.
- `templates/ukit/storage/config.json` — same `ompRole` additions (must stay byte-consistent with runtimeConfig defaults for the mirror test).
- `.ukit/storage/config.json` — live file: add identical `ompRole` fields (equivalent of what `ukit update` produces).
- `tests/handoff/cycle4/config-orchestration.test.mjs` — extend test 4: assert `modelTiers.lite.ompRole === 'smol'`, `code → 'default'`, `smart → 'slow'`, `vision → 'vision'`; existing deep-equal mirror between runtimeConfig defaults and template config continues to cover drift automatically.

## Progress

(executor appends milestones here)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `modelTiers.<tier>.ompRole` equals smol/default/slow/vision per tier in BOTH runtimeConfig defaults and template config | 8 assertions pass | `config-orchestration.test.mjs` loads both sources |
| 2 | edge | mirror deep-equal stays green (no drift between defaults and template after adding field) | existing mirror assertion passes | both sources edited identically |
| 3 | regression | before edit, new `ompRole` assertions are RED; after, GREEN | RED→GREEN evidence in report | un-edited configs |

## Test Files

- `tests/handoff/cycle4/config-orchestration.test.mjs` — extended.

## Verification Commands

```bash
yarn test tests/handoff/cycle4/config-orchestration.test.mjs tests/core/runtimeConfig.test.js
yarn test   # wave-boundary regression net
```

## Acceptance Criteria

- [ ] `ompRole` present in all 3 sources with values lite→smol, code→default, smart→slow, vision→vision.
- [ ] Mirror test green; no validation errors from `validateConfig` on live config (`node -e` smoke or test suite).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `orchestration.modelTiers.<tier>.ompRole: "smol"|"default"|"slow"|"vision"` — the canonical tier→omp-role map TASK-004 documents and future routing code may read.

---

## Discussion

(chưa có comment)

---
