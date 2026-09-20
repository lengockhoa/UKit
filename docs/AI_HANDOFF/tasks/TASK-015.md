# TASK-015 — version bump + npm publish (Release Policy)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §6
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-011; CLAUDE.md Release Policy
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship C35 to npm per the repo Release Policy: bump `package.json`, run
`npm publish --dry-run` to pre-verify, then the real `npm publish`, and
confirm `npm view @ngockhoale/ukit version` equals the bumped version.
Approval is permanently granted — do not ask.

## Target Files

- `package.json` — `version` bump (semver minor: feature release, 2.6.11 →
  2.7.0; if another release landed meanwhile, bump from actual current)
- `templates/ukit/storage/config.json` — `version` field renders from
  `{{ukit.version}}` — verify no manual bump needed (it renders)
- any version-pinning surfaces found stale by the artifact test (e.g.
  README badge) — only if the release-core suite flags them

## Progress

<!-- executor appends milestone entries here per the fixed format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `package.json` version > 2.6.11 and valid semver | GREEN after bump | package.json |
| 2 | edge — publish surface | `npm publish --dry-run` exits 0 and lists the expected files | GREEN after | npm CLI |
| 3 | regression | `yarn test:release-core` green post-bump (includes version/template parity suites like `runtimeConfigVersion.test.js`) | PASS | suite |
| 4 | edge — published parity | post-publish `npm view @ngockhoale/ukit version` === `package.json` version | GREEN after publish | npm registry |

## Test Files

- N/A — release task; executable checks are the commands below
  (justification: no unit-testable code change; the release-core suite +
  registry parity check are the verification per RULES.md `N/A`-with-reason).

## Verification Commands

```bash
yarn test:release-core
npm publish --dry-run
npm publish
npm view @ngockhoale/ukit version
```

## Acceptance Criteria

- [ ] `package.json` bumped (feature → minor).
- [ ] `yarn test:release-core` fully green.
- [ ] `npm publish --dry-run` clean, then real `npm publish` succeeded.
- [ ] `npm view @ngockhoale/ukit version` === `package.json` version.
- [ ] Executor Report records the published version + dry-run file count.
- [ ] Reviewer verdict approved / approved_minor (may be sidecar-advisory).

## Dependencies

- ALL implementation + docs tasks (008-014) done AND reviewed — Release
  Policy requires tests green before publish; the wave-boundary full
  `yarn test` regression net must have run clean.

## Interfaces

- Consumes: green `yarn test` evidence from all prior tasks; CHANGELOG
  entry from TASK-014 (version string consistency).
- Produces: published npm version; version string consumed by
  `{{ukit.version}}` renders on subsequent installs.

---

## Discussion

### 2026-09-20 · planner · unic-smart

@executor — this is the ONLY task that may run `npm publish`; it is
pre-authorized by the Release Policy (never ask). If `npm view` diverges
after publish, publish wins — re-run `npm publish`, do not roll back the
version field. If the registry is unreachable, mark `blocked` with the
verbatim npm error and continue any remaining non-publish work first.

---

## Executor Report

- EXECUTOR_TOOL: claude-code (Bash/Edit/Read)
- EXECUTOR_MODEL: claude-sonnet-4-5 (unic-code tier; main-session model, no subagent used)
- EXECUTOR_SUBAGENT: none — direct execution (S-size task)
- RED_OUTPUT: n/a — version bump
- Verification Output:
  - `yarn test:release-core` (in worktree, post `ukit install` + `yarn docs:render` to materialize gitignored live artifacts): 185 files passed / 6 failed; 2872 tests passed / 14 failed. `releaseTruthfulness` version↔CHANGELOG parity test GREEN. All 14 failures are pre-existing branch defects unrelated to the bump (changed files are only package.json + CHANGELOG.md):
    - docContracts: templates/instructions/core.md = 185 lines > 172 budget; docs/UKIT_INTERNALS.md orphan (dead-docs)
    - docRegistry: docs/UKIT_INTERNALS.md unclassified; schema entry issue
    - instructionRules: templates/{CLAUDE,AGENTS}.md markers reference undeclared UNATTENDED-01..04 in instructionRules.yaml
    - liveStateDocs: docs/WORKLOG_ARCHIVE.md missing; (C16, 2.3.21) rotated titles absent
    - hookChainConsolidation: installed .claude/settings.json drift vs rendered template (env resilience keys injected by detected localhost:8765 gateway)
    - installPipeline: hook ordering (dangerous-before-guard, stale>protect) + opencode adapter missing output-history.json guidance
  - `npm publish --dry-run` (worktree): exit 0 — `@ngockhoale/ukit@2.7.0`, tarball `ngockhoale-ukit-2.7.0.tgz`, 2.2 MB packed / 7.0 MB unpacked, 504 files, tag latest, public access.
- Status: FAIL — scoped work (bump 2.6.11→2.7.0 + CHANGELOG parity + dry-run artifact) verified, but `yarn test:release-core` is not fully green (14 pre-existing failures listed above; none touched by this task's diff).
- Note: real `npm publish` and `npm view` parity check deferred to orchestrator R5 after the review gate, per scope adjustment. Commit `5b2698d9` on `handoff/task-015` (not pushed). Environment repair performed in worktree: `yarn install`, `ukit install`, `yarn docs:render` were needed because gitignored live artifacts (CLAUDE.md, .omp/config.yml, .claude/ukit/runtime/*) are absent in a fresh worktree; an earlier accidental `ukit install`/`docs:render` in the main checkout regenerated its gitignored files and the Release Policy mirror in main CLAUDE.md/AGENTS.md was restored from the canonical section — main tracked tree left clean by orchestrator's own commit.
