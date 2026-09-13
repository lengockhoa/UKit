# TASK-029 — Release record 2.3.21 (version bump, CHANGELOG, WORKLOG/STATUS, dry-run verification)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3.6, §4 (TASK-029 rows)

## Goal

Cut release 2.3.21 carrying C16 (prompt-caching research + hook determinism fixes + shipped
caching guidance): bump the version everywhere it is pinned, record the release in
CHANGELOG/WORKLOG/STATUS per repo conventions, and prove the artifact with the full test suite +
`yarn release:verify` + `npm publish --dry-run`. Real `npm publish` is executed by the
ORCHESTRATOR after R5 review approval (Release Policy: same-cycle publish, never ask —
repo-only rule); this task runs the dry run only.

## Target Files

- `package.json` — bump `"version": "2.3.20"` → `"2.3.21"` (line 3)
- `tests/core/packageVersion.test.js` — update the two pinned literals: `:14` test name `'version is 2.3.20'` → `'version is 2.3.21'` and `:15` `expect(pkg.version).toBe('2.3.20')` → `'2.3.21'`
- `.ukit/storage/config.json` — bump `"version": "2.3.20"` → `"2.3.21"` (line 2; local runtime twin — untracked, but `packageVersion.test.js` asserts it tracks package.json when the file exists, which it does in this checkout)
- `CHANGELOG.md` — new `## 2.3.21 - 2026-09-13` section at the top, bold-bullet format per the existing 2.3.20 entry: research doc, hook determinism fixes, shipped `docs/PROMPT_CACHING.md` guidance
- `docs/WORKLOG.md` — one C16 entry per WORKLOG budget rules
- `docs/STATUS.md` — refresh current state: C16 shipped as 2.3.21, publish pending orchestrator

## Progress

<!-- Append milestone entries per the fixed format (see template comment). -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `version assertions updated` | `tests/core/packageVersion.test.js` asserts `2.3.21` and passes; `grep -n '2\.3\.20' package.json tests/core/packageVersion.test.js` returns 0 hits | current pins verified at `tests/core/packageVersion.test.js:14-15` |
| 2 | edge (version parity) | `runtime config tracks package version` | `.ukit/storage/config.json` `version` == `package.json` `version` == `2.3.21`; the packageVersion.test.js parity test passes (not skipped) | current: all three carry 2.3.20 |
| 3 | edge (artifact completeness) | `pack contains shipped doc` | `npm publish --dry-run` (or `yarn release:verify`, which runs `npm pack --dry-run --json` internally) lists `templates/docs/PROMPT_CACHING.md` in the packed file set and reports no errors | new shipped doc must be inside the tarball via the `templates/` files entry |
| 4 | regression (nếu bug fix) | N/A — release record, no behavior change (justified: correctness is guarded by the TASK-027 regression tests already inside `yarn test`) | — | — |

## Test Files

- `tests/core/packageVersion.test.js` — (modify) the two pinned version literals (this IS the
  test surface for the bump; no new test files)

## Verification Commands

```bash
# full suite (includes tests/integration/packageArtifact.test.js + all new C16 tests)
yarn test

# release gate: npm pack --dry-run checks; add --post-publish ONLY after the orchestrator publishes
yarn release:verify

# pre-publish dry run (implementers NEVER run the real publish — orchestrator does at R5)
npm publish --dry-run

# version pin sweep: expect no output
grep -n '2\.3\.20' package.json tests/core/packageVersion.test.js .ukit/storage/config.json
```

Post-publish (ORCHESTRATOR, after R5 approval — not the implementer):
`npm publish && yarn release:verify --post-publish && npm view @ngockhoale/ukit version`
(registry version must equal package.json = 2.3.21).

Note: this repo has NO lint/typecheck script in package.json (verified 2026-09-13) — `yarn test`
is the gate.

## Acceptance Criteria

- [ ] `package.json`, `tests/core/packageVersion.test.js` (2 literals), `.ukit/storage/config.json` all at `2.3.21`; pin sweep grep returns nothing.
- [ ] `CHANGELOG.md` has `## 2.3.21 - 2026-09-13` in the established format; `docs/WORKLOG.md` + `docs/STATUS.md` updated.
- [ ] `yarn test` fully green (all suites, including C16 additions and packageArtifact).
- [ ] `yarn release:verify` passes; `npm publish --dry-run` clean and includes `templates/docs/PROMPT_CACHING.md`.
- [ ] No real publish attempted by the implementer — orchestrator publishes post-R5 and verifies `npm view @ngockhoale/ukit version` == package.json.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-027 — hook fixes must land before the version bumps (the release records them).
- TASK-028 — shipped guidance must exist before the pack dry-run can verify it is included.

## Interfaces

- Consumes: completed TASK-026/027/028 deliverables (`docs/PROMPT_CACHING.md`,
  fixed hooks + tests, `templates/docs/PROMPT_CACHING.md` in the manifest).
- Produces: release `2.3.21` — `package.json` version `2.3.21`, CHANGELOG section
  `## 2.3.21 - 2026-09-13`; after orchestrator publish, `npm view @ngockhoale/ukit version`
  returns `2.3.21`.

---

## Discussion

### 2026-09-13 · planner · bao-opus
Budget dismissal (target-file-count 6 > maxTargetFiles=3): a release record is atomic by
definition — version pin, its test literals, the runtime twin, and the three docs that record
the release must land and be reviewed together or the repo is internally inconsistent
(C15 TASK-025 precedent, same shape, Size S). Splitting adds review gates without any
independent test cycle.

### 2026-09-13 · planner · bao-opus
→ @executor: `src/core/runtimeConfig.js` derives its version from package.json
(`:9` require, `:66` assignment) — do NOT edit it. The three bump points above are the complete
set verified on 2026-09-13. C15 left `.ukit/storage/config.json` stale once (2.3.18 vs 2.3.19)
and the parity test caught it — that is exactly what test #2 guards.

---

<!-- Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này. -->
<!-- Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report. -->
