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

## Executor Report (fix round release-core)

- EXECUTOR_TOOL: Claude Code
- EXECUTOR_MODEL: claude-opus-4-1
- RED_OUTPUT: 14 failures in 7 files on main-tree run; worktree showed 61
  failures/33 files initially because gitignored installed artifacts
  (`.claude/ukit/runtime/*`, `.omp/config.yml`, root CLAUDE.md/AGENTS.md,
  `docs/WORKLOG_ARCHIVE.md`) were absent — resolved by `ukit install` +
  `yarn docs:render` + copying WORKLOG_ARCHIVE.md. Real source failures:
  installPipeline hook-ordering (3), docContracts budget/dead-docs (4),
  docRegistry coverage (2), instructionRender drift (3), instructionRules
  undeclared UNATTENDED markers (2), contextDocsParity (1), packageVersion
  2.6.11 vs CHANGELOG (1).
- Fixes: declared UNATTENDED-01..04 in manifests/instructionRules.yaml
  (critical 01/03/04 with anchors, 02 supporting); shrank
  templates/instructions/core.md 185→169 lines (unwrapped UNATTENDED
  bullets, merged 3 internal subagent sections into "Subagent Lanes",
  joined Handoff-gate paragraphs; layout.yaml updated 4 blocks); added
  docs/UKIT_INTERNALS.md registry entry; brace cache path → explicit
  output-history.json (OpenCode guidance test); package.json + CHANGELOG
  → 2.7.0; pipeline test ordering asserts made consolidation-aware
  (TASK-234 runs all scripts inside one hook-chain-runner command —
  per-group runner×1 + no-bare-.sh contract makes per-command findIndex
  ordering mathematically impossible; now asserts script order inside the
  joined chain, same invariant). No assertion loosened; no test deleted.
- Verification Output: `yarn test:release-core` — Test Files 191 passed
  (191), Tests 2886 passed (2886), 0 failed.
- Status: PASS
- Note: root CLAUDE.md/AGENTS.md + docs/WORKLOG_ARCHIVE.md are
  gitignored installed artifacts — regenerated via install + docs:render,
  not committed.
