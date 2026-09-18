# TASK-048 — Docs + atomic 2.5.0 release (Phase 11)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 TASK-048 · spec `docs/PROJECT_IMPORTANT_SPEC.md` §17 Phase 11, §19

## Goal

Update durable docs to match landed source truth, then ship the atomic release: bump `package.json` `2.4.3` → `2.5.0` and `npm publish` in the SAME cycle with post-publish registry parity verification. Per repo release policy: no version bump without same-cycle publish; never re-ask publish permission; a git-only commit is not a release.

## Target Files

- `README.md` — short user-facing explanation of `PROJECT_IMPORTANT.md`.
- `docs/PROJECT.md` — durable architecture + ownership contract.
- `docs/MEMORY.md` — durable skip-file/uninstall/cache lessons.
- `docs/PROMPT_CACHING.md` — once-per-epoch deterministic mandate rule.
- `docs/CODE_MAP.md` — update only if module map changed (new core modules).
- `CHANGELOG.md` — 2.5.0 entry.
- `package.json` — version bump to `2.5.0`.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | docs reflect landed behavior | each doc's new/changed statements match implemented contract (seed-once, 6,000 code points, hosts matrix, uninstall backup, epoch rule) | landed diff |
| 2 | happy | release sequence green | `yarn test` + `yarn test:liveness` + `yarn release:verify` pass before publish; publish succeeds | release run |
| 3 | edge (atomicity) | no bump without publish | version only bumped when the same cycle ships it (spec bug #45) | release ordering |
| 4 | edge (parity) | registry == package.json | `npm view @ngockhoale/ukit version` === `2.5.0` after `release:verify --post-publish` (spec bug #46) | post-publish check |
| 5 | edge (claims) | no overclaim in docs | docs state only "renders stable deterministic bytes intended to preserve cacheable prefixes"; no system-role claim, no provider-cache-hit claim, no Codex/OpenCode runtime-equivalence claim | doc text review |

## Test Files

- `tests/core/packageVersion.test.js` (existing version-pin suite must pass after bump — no edits expected unless it pins the version).
- `tests/integration/packageArtifact.test.js` (run as part of `yarn test`).

## Verification Commands

```bash
yarn test
yarn test:liveness
yarn release:verify
npm publish
yarn release:verify --post-publish
npm view @ngockhoale/ukit version
```

Lint/typecheck: N/A — no lint/typecheck script exists in this repo.

## Acceptance Criteria

- [ ] `package.json` = `2.5.0`; npm registry = `2.5.0`; packed tarball smoke evidence already on record (TASK-046).
- [ ] Docs updated: README, PROJECT, MEMORY, PROMPT_CACHING, CHANGELOG (CODE_MAP if module map changed).
- [ ] Manual host smokes (Claude lifecycle, omp exact-once) documented — recorded here or in TASK-041/042 reports.
- [ ] Full release sequence executed in order; publish not re-asked.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-047 (review gate signed off)

## Interfaces

- Consumes: all landed C20 behavior + review sign-off.
- Produces: published `@ngockhoale/ukit@2.5.0`.

---

## Discussion

(chưa có comment)

---
