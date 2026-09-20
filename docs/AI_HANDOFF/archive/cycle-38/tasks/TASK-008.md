# TASK-008 — Docs sync + release 2.7.3 + npm publish

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-009, §12, §13
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship the cycle: user-facing docs for `permissionMode`/`allowUnsafeEval`/
`ukit doctor --permissions`, CHANGELOG + WORKLOG + CODE_MAP entries for new
modules, version bump to 2.7.3, `npm publish` in the same cycle per the
Release Policy, and npm/git parity verification.

## Target Files

- `package.json` — version `2.7.3`
- `CHANGELOG.md` — C38 entry
- `docs/WORKLOG.md` — cycle entry
- `docs/CODE_MAP.md` — `permissionPolicy.js`, extended `unattendedDoctor.js`
- `docs/` — permission-modes / unsafe-eval opt-in doc (new or existing
  security/config doc — executor picks the smallest correct home)
- `templates/CLAUDE.md`/`templates/AGENTS.md`/`templates/instructions/core.md`
  — ONLY if guidance text changed; do not touch the Release Policy section

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | `new config key documented` | `allowUnsafeEval` appears in template description + docs | repo |
| 2 | regression | `npm parity` | `npm view` version === package.json version | post-publish |
| 3 | edge | `dry-run clean` | `npm publish --dry-run` succeeds, package contents sane | repo |

## Test Files

- Existing doc-contract tests (`src/core/docContracts.js` consumers) — extend
  only if a contract requires it; otherwise verification is command-based.

## Verification Commands

```bash
yarn test
npm publish --dry-run
npm publish
npm view @ngockhoale/ukit version   # must equal 2.7.3
git status --porcelain               # clean tree
```

## Acceptance Criteria

- [ ] Version 2.7.3 on npm; `npm view` === `package.json`.
- [ ] CHANGELOG/WORKLOG/CODE_MAP updated; modes/opt-in doc shipped.
- [ ] Full `yarn test` green; clean working tree at end.
- [ ] Release Policy satisfied — publish happened in-cycle, no permission ask.

## Dependencies

- TASK-001..007 all done (release is last).

## Interfaces

- Consumes: doctor JSON shape (TASK-006), knob semantics (TASK-003) for docs.
- Produces: published `@ngockhoale/ukit@2.7.3`.

---

## Discussion

### 2026-09-20 · planner · claude-sonnet-4-6
Release Policy is mandatory: publish in the same cycle, never ask for npm
permission (permanently granted). If `npm publish` fails on auth/network,
that IS a real external blocker — record verbatim and mark blocked, but only
after every other task is done.

---

