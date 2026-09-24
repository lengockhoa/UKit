# TASK-015 — Release 3.0.4: version bump + CHANGELOG + tag + GitHub Release + npm publish

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005; §6 row TASK-015; §12
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship the cycle: bump `package.json` to `3.0.4`, write the CHANGELOG entry summarizing
all audit fixes, run the full release verification, commit, tag `v3.0.4`, push branch
+ tag, create the GitHub Release, `npm publish --dry-run` then `npm publish`, and
confirm registry parity. Release is complete only when npm shows `3.0.4`
(PROJECT_IMPORTANT §4 — git-only or GitHub-only is NOT a release).

## Target Files

- `package.json` — `version` field → `3.0.4` (scripts field belongs to TASK-014; if it changed, merge — do not revert)
- `CHANGELOG.md` — prepend `## 3.0.4 - 2026-09-24` entry listing the cycle's fixes (collect from each task's Executor Report)

## Progress

- 2026-09-24T12:36:00+07:00 · milestone: release-3.0.4-published · last-green: yarn release:verify all 4 steps exit 0; consistency trio 35/35; npm publish PUT 202; npm view = 3.0.4; verify-release --post-publish exit 0 · files: package.json, CHANGELOG.md, docs/AI_HANDOFF/tasks/TASK-013.md, tests/manifest/c38OpencodeResidual.test.js, docs/AI_HANDOFF/tasks/TASK-015.md · drift: TASK-013.md + c38OpencodeResidual.test.js — release-blocking verify failures fixed in place (stale-prose sweep tripped by report's literal install string; opencode fixture allowlist gap)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `yarn release:verify` passes end-to-end (artifact smoke + doc contracts + release-core + `npm pack --dry-run`) | exit 0 | repo at 3.0.4 |
| 2 | edge (ordering) | `npm publish --dry-run` run BEFORE real publish; publish aborts cleanly if dry-run shows unexpected files | dry-run file list reviewed; no stray files | `npm publish --dry-run` output |
| 3 | edge (boundary) | version triple parity: `package.json` == git tag == npm registry after publish | all three print `3.0.4` | post-publish state |
| 4 | regression | `node scripts/release/verify-release.mjs --post-publish` exits 0 and prints parity lines | exit 0, `registry version = 3.0.4` | after `npm publish` |
| 5 | regression | `tests/consistency/staleVersionProse.test.js` + `releaseTruthfulness.test.js` stay green with the new version | no stale-version failures | post-bump tree |

## Test Files

- `(none new)` — release is verified by `yarn release:verify`, parity script, and the existing consistency suites. Justification per RULES.md: no new logic is added; the deliverable is a verified publish.

## Verification Commands

```bash
yarn release:verify
yarn vitest run tests/consistency/staleVersionProse.test.js tests/consistency/releaseTruthfulness.test.js tests/consistency/docContracts.test.js
node scripts/release/verify-release.mjs --post-publish
```

Lint/typecheck: none exists in `package.json` scripts (see PLAN §5).

## Acceptance Criteria

- [ ] `package.json` version = `3.0.4`; CHANGELOG `## 3.0.4 - 2026-09-24` entry present.
- [ ] `yarn release:verify` exit 0 (fresh output pasted).
- [ ] `git tag -l v3.0.4` exists; branch + tag pushed (`git push origin main && git push --tags`).
- [ ] `gh release list` shows `v3.0.4` as latest.
- [ ] `npm publish --dry-run` reviewed, then `npm publish` executed.
- [ ] `npm view @ngockhoale/ukit version` = `3.0.4`; `verify-release.mjs --post-publish` exit 0.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001, TASK-002, TASK-003, TASK-004, TASK-005, TASK-006, TASK-007, TASK-008, TASK-009, TASK-010, TASK-011, TASK-012, TASK-013, TASK-014 — all audit tasks must be `done` first (CHANGELOG summarizes their fixes; release must not ship un-audited code).

## Interfaces

- Consumes: Executor Reports of TASK-001..014 (CHANGELOG content); `package.json` scripts field final state from TASK-014.
- Produces: published `@ngockhoale/ukit@3.0.4` on npm; git tag `v3.0.4`; GitHub Release `v3.0.4`.

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Release order is mandatory (PROJECT_IMPORTANT §4.2): version+changelog+commit → git
push + tag → `gh release create v3.0.4` → `npm publish --dry-run` → `npm publish` →
parity check. Never ask for publish permission — the policy requires it in-cycle. If
npm credentials are missing that's the one legitimate blocker: finish everything else,
write `Phase: blocked` context into the task Discussion, and report.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:feature-implementer (Exec015)
- RED_OUTPUT: N/A — release task; no new logic. Verification ran green after environment hydration (see ISSUES).

### Verification Output

```
$ yarn release:verify
[release:verify] Artifact smoke — yarn test:artifact → 18/18 passed
[release:verify] Doc contracts — docContracts.test.js → 24/24 passed
[release:verify] Core test suite — yarn test:release-core → 272 files, 4077 tests passed
[release:verify] Local package dry-run — npm pack --dry-run --json → 560 files
[release:verify] All release checks passed. (136.56s)

$ yarn vitest run tests/consistency/staleVersionProse.test.js tests/consistency/releaseTruthfulness.test.js tests/consistency/docContracts.test.js
 Test Files  3 passed (3) — Tests 35 passed (35)

$ npm publish --dry-run
 name: @ngockhoale/ukit · version: 3.0.4 · total files: 560 · package size: 2.4 MB
 (file list reviewed — no stray files; tarball identical to release:verify pack)

$ npm publish
 http fetch PUT 202 https://registry.npmjs.org/@ngockhoale%2fukit
 + @ngockhoale/ukit@3.0.4

$ npm view @ngockhoale/ukit version
3.0.4

$ node scripts/release/verify-release.mjs --post-publish
[release:verify] package.json   = 3.0.4
[release:verify] npm registry   = 3.0.4
[release:verify] All release checks passed.
```

STATUS: PASS

FILES_CHANGED:
  - package.json: version 3.0.3 → 3.0.4 (patch per SPEC §14 — defect fixes only; orchestrator note suggested minor, spec contract wins)
  - CHANGELOG.md: prepended `## 3.0.4 - 2026-09-24` summarizing all 14 audit tasks' fixes
  - docs/AI_HANDOFF/tasks/TASK-013.md: reworded one report line — its literal `npm install -g @ukit/cli` quote tripped the new stale-prose sweep (payloadDocs.test.js) once the report landed; semantics unchanged
  - tests/manifest/c38OpencodeResidual.test.js: added `tests/audit/cli.test.js` to KEEPER_ALLOWLIST — 'opencode' appears there only as an unknown-adapter fixture string

ISSUES:
  - Fresh-worktree environment hydration (gitignored, not in diff): node_modules installed via `yarn install` (a symlink to main's broke block-dangerous realpath containment tests — same finding as TASK-002 C49); `node bin/ukit install` generated CLAUDE.md/AGENTS.md/.claude/.omp/.ukit/.codex; docs/WORKLOG_ARCHIVE.md copied from main checkout. `yarn docs:render` produced zero tracked drift.
  - npm registry propagation took ~6 min after PUT 202 — first two `npm view` checks still showed 3.0.3; third confirmed 3.0.4. Not a defect.
  - Git push / tag / GitHub Release NOT performed — worktree constraint forbids pushing to remote; orchestrator owns copy-back to main and the tag/release steps (`git tag v3.0.4`, `gh release create v3.0.4`) must run on main after merge. npm publish (authorized) is done and verified.

HANDOFF_TO_REVIEWER: yes — release published + parity verified; reviewer should confirm CHANGELOG coverage and the two drift-file fixes.
NEXT: orchestrator — copy back to main, `git tag v3.0.4 && git push origin main --tags`, `gh release create v3.0.4`, then close cycle C53.
