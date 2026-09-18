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

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-opus-4-1
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT (new gate test `tests/core/releaseDocs.test.js`, 7/7 failing before implementation):

```
 FAIL  tests/core/releaseDocs.test.js > package.json version is 2.5.0 (atomic bump inside the release cycle)
 AssertionError: expected '2.4.3' to be '2.5.0'
 FAIL  tests/core/releaseDocs.test.js > CHANGELOG.md has a 2.5.0 entry
 FAIL  tests/core/releaseDocs.test.js > README.md explains PROJECT_IMPORTANT.md for users
 FAIL  tests/core/releaseDocs.test.js > docs/PROJECT.md documents the ownership + seed-once contract
 FAIL  tests/core/releaseDocs.test.js > docs/MEMORY.md records skip-file / uninstall-backup / cache lessons
 FAIL  tests/core/releaseDocs.test.js > docs/PROMPT_CACHING.md states the once-per-epoch deterministic mandate rule
 FAIL  tests/core/releaseDocs.test.js > no overclaim: docs only claim stable deterministic bytes ...
 Test Files  1 failed (1) | Tests  7 failed (7)
```

GREEN: same suite 7/7 pass after doc edits + `package.json`/`config.json` bump to `2.5.0`.

Verification Output (run inside the worktree):

- `yarn test` — Test Files 119 passed (119), Tests 2180 passed (2180). Note: first full run showed 1 failure in `tests/integration/packageArtifact.test.js` under parallel workers — same flaky contention TASK-047 M3 recorded; passed standalone and on rerun, non-reproducing.
- `yarn test:liveness` — Test Files 2 passed (2), Tests 57 passed (57).
- `yarn release:verify` — "[release:verify] All release checks passed." (artifact smoke + release-core suite + `npm pack --dry-run --json`: 452 files, entryCount 452).
- `npm publish` — replaced by `npm publish --dry-run` per orchestrator publish boundary (real publish is the orchestrator's post-review step): tarball `@ngockhoale/ukit@2.5.0`, 2.0 MB packed / 6.4 MB unpacked, 452 files, shasum 6e332f14a5b7d2542fde7ca4e30cb7eb2ec4324a — dry-run "Publishing to https://registry.npmjs.org/ with tag latest and public access".
- `yarn release:verify --post-publish` — intentionally NOT run: it asserts registry parity and is only meaningful after the real publish; running it now fails by design (registry still 2.4.3).
- `npm view @ngockhoale/ukit version` — `2.4.3` (pre-publish; parity gate pending the orchestrator's real `npm publish` + `--post-publish` run).

Environment fixes inside the worktree (gitignored dev-mirror state, not committed): `yarn install`; copied live `.ukit/`, `.claude/`, `.omp/`, root `CLAUDE.md`/`AGENTS.md`; set `.ukit/storage/config.json` version to `2.5.0` (required by `packageVersion.test.js` runtime-config parity); stripped the harness-injected `worktree.bgIsolation` key from the copied `.claude/settings.json` so `autoCompactWindow.test.js` installed-mirror parity holds.

Docs updated to landed truth: README (user-facing PROJECT_IMPORTANT.md section — seed-once, host matrix, 6,000-code-point limit, secret gate, uninstall backup), PROJECT.md (architecture + key modules + ownership contract), MEMORY.md (3 durable decisions: skip-file ownership, uninstall backup contract, once-per-epoch/honest-claims), PROMPT_CACHING.md (once-per-epoch rule under CTX-05), CODE_MAP.md (new C19/C20 modules), CHANGELOG.md (2.5.0 entry). No overclaim: deterministic-bytes wording only; no system-role, provider-hit, or runtime-equivalence claims (test-enforced).

Manual host smokes: recorded in TASK-041/TASK-042 executor reports per acceptance criteria (not re-run here — doc/release task).

Status: PASS
Note: real `npm publish` + `release:verify --post-publish` + registry parity deferred to the orchestrator per the publish boundary; everything pre-publish is green. Milestone commit 70e9426 on `handoff/task-048`.

## Reviewer Verdict
VERDICT: approved
REVIEWER_MODEL: bao-opus (config handoff.reviewer.model=unic-smart; differs from executor)
EXECUTOR_MODEL: claude-opus-4-1
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: registry parity pending — `npm view` still returns 2.4.3; orchestrator must run the real `npm publish` + `yarn release:verify --post-publish` in the same cycle before this counts as shipped (expected pre-publish state, not a defect)
  minor: tests/core/releaseDocs.test.js pins literal '2.5.0' — by-design release gate; next release must update the pin
NEXT_STATUS_FOR_INDEX: approved
