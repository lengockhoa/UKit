# TASK-018 — Release 3.1.0: version bump → push → tag → GitHub Release → npm → verify

- Status: `ready`
- Size: `M`
- Wave: `10`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §6
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR18; PROJECT_IMPORTANT §4 shipping rules
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship 3.1.0 through the mandatory chain: package.json bump → commit+push →
`git tag v3.1.0` + push tags → `gh release create` → `npm publish` (dry-run
first) → `node scripts/release/verify-release.mjs --post-publish` confirms
package.json = tag = release = npm registry.

## Target Files

- `package.json` — `"version": "3.1.0"`.
- `CHANGELOG.md` — finalize `[3.1.0] - 2026-09-26` section (rename TASK-017's Unreleased heading).
- `docs/AI_HANDOFF/HISTORY.md` — cycle row appended per convention (executor: mirror the C54 row format).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `npm publish --dry-run` clean | no missing files / no unexpected files in tarball | — |
| 2 | unit | verify-release --post-publish | all 4 versions equal (package/tag/release/npm) | post-publish state |
| 3 | regression | `yarn test:release-core` green before tagging | gate passes | — |
| 4 | edge-ordering | tag created AFTER commit pushed (not before) | `git log`/`git tag` ordering verifiable | — |

## Test Files

- N/A — release task; gates are commands. (Documented per plan §5 N/A rule.)

## Verification Commands

```bash
yarn test:release-core
npm publish --dry-run
git push origin main && git push --tags
gh release create v3.1.0
npm publish
node scripts/release/verify-release.mjs --post-publish
```

## Acceptance Criteria

- [ ] `npm view @ngockhoale/ukit version` = `3.1.0`.
- [ ] `gh release list` latest = v3.1.0; `git tag` contains v3.1.0; package.json = 3.1.0.
- [ ] verify-release --post-publish PASS recorded in Executor Report output excerpt.
- [ ] No release reported "done" without post-publish parity evidence.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001, TASK-002, TASK-003, TASK-004, TASK-005, TASK-006, TASK-007, TASK-008, TASK-009, TASK-010, TASK-011, TASK-012, TASK-013, TASK-014, TASK-015, TASK-016, TASK-017 (release is last — anything blocked stays `blocked` and release still runs per RULES autonomy table, noting the gap)

## Interfaces

- Consumes: existing release tooling (`scripts/release/verify-release.mjs`, `gh` CLI, npm auth on host), `test:release-core` script.
- Produces: shipped 3.1.0; HISTORY.md cycle row closes C81.

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
If npm auth or gh auth fails mid-chain: push whatever completed, mark the missing steps explicitly ("not shipped — still missing npm publish"), keep task in_progress — do NOT claim done (PROJECT_IMPORTANT §4.1).

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
