# TASK-012 — Unattended Completion Loop agent guidance

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 D6
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-008, §9
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship the unattended completion-loop state machine as agent guidance in
`templates/instructions/core.md` so it renders into CLAUDE.md/AGENTS.md (and
omp instruction surfaces): UNDERSTAND→PLAN→IMPLEMENT→VERIFY→FIX→REVERIFY→
COMPLETE, bounded retries, BLOCKED only on external blockers, deny→safer
alternative, never ask.

## Target Files

- `templates/instructions/core.md` — new `## Unattended Completion Loop`
  section after `## Adaptive Autonomy`, before `## 3-Tier Model Routing`,
  with `<!-- RULE: UNATTENDED-01 -->`..`04` markers (SPEC §9 text)
- `CLAUDE.md`, `AGENTS.md` — regenerate via `yarn docs:render`
- `tests/manifest/c35CompletionLoop.test.js` — NEW

## Progress

<!-- executor appends milestone entries here per the fixed format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (regression) | `templates/instructions/core.md` contains `## Unattended Completion Loop` + all four `UNATTENDED-0N` markers | RED now | template file |
| 2 | unit | rendered `CLAUDE.md` AND `AGENTS.md` contain the section header after `yarn docs:render` | RED now | rendered files |
| 3 | edge — content contract | section text includes `maxAttemptsPerFailure: 5`, `maxRecoveryStrategies: 3`, the state-machine chain, and the deny→alternative (never-ask) rule | RED now | template file |
| 4 | edge — placement | section sits between `## Adaptive Autonomy` and `## 3-Tier Model Routing` (index order) | GREEN after | template file |

## Test Files

- `tests/manifest/c35CompletionLoop.test.js` — all 4 cases.

## Verification Commands

```bash
yarn docs:render
yarn docs:render:check
yarn test tests/manifest/c35CompletionLoop.test.js
yarn test tests/render/ 2>/dev/null || true
```

## Acceptance Criteria

- [ ] Section text matches SPEC §9 verbatim (state machine, both caps,
  BLOCKED rule, deny rule, RULE markers).
- [ ] `yarn docs:render` regenerates CLAUDE.md/AGENTS.md with ONLY the new
  section as diff (plus deterministic regen noise, if any — report it).
- [ ] `yarn docs:render:check` clean.
- [ ] All 4 cases PASS fresh; render suites stay green.
- [ ] Reviewer verdict approved / approved_minor.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: detection string `## Unattended Completion Loop` consumed by
  TASK-011 doctor check 6 and the audit (TASK-014); RULE ids
  `UNATTENDED-01..04` for future doc-contract references.

---

## Discussion

### 2026-09-20 · planner · unic-smart

@executor — core.md uses `<!-- RULE: XXX-NN -->` comment markers; follow
that exact convention. If `yarn docs:render` produces unrelated diff noise
in CLAUDE.md/AGENTS.md (pre-existing drift), do NOT hand-edit it away —
report it in the Executor Report so the reviewer can distinguish regen
noise from your change.

---
