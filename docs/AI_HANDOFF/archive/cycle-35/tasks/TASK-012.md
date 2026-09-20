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

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-opus-4-8
- EXECUTOR_SUBAGENT: (none — direct execution)
- Status: PASS
- Note: layout.yaml needed the new section added to all 4 core-consuming
  outputs (FR-006: every source section must be referenced by ≥1 output).
  Root `CLAUDE.md`/`AGENTS.md` are gitignored generated files — rendered
  locally for tests but not committed; tracked renders
  (`templates/CLAUDE.md`, `templates/AGENTS.md`, `templates/.omp/RULES.md`)
  committed. Render diff contained only the new section — no regen noise.

### RED_OUTPUT

```
 FAIL  tests/manifest/c35CompletionLoop.test.js > rendered CLAUDE.md and AGENTS.md contain the section header
Error: ENOENT: no such file or directory, open '.../CLAUDE.md'

 FAIL  ... > section text includes the retry caps, state machine, and deny rule
AssertionError: section header missing: expected -1 to be greater than or equal to 0

 FAIL  ... > section sits between ## Adaptive Autonomy and ## 3-Tier Model Routing
AssertionError: expected -1 to be greater than 10472

(also: core.md contains the section header — toContain fail)
 Test Files  1 failed (1)
      Tests  4 failed (4)
```

### Verification Output

```
$ yarn docs:render
$ node scripts/docs/render-instructions.mjs --write
WROTE templates/CLAUDE.md (188 lines)
WROTE templates/AGENTS.md (203 lines)
WROTE templates/.omp/RULES.md (77 lines)
WROTE CLAUDE.md (197 lines)
WROTE AGENTS.md (212 lines)
Done in 0.20s.

$ yarn docs:render:check
$ node scripts/docs/render-instructions.mjs --check
Done in 0.17s.   (no DRIFT lines — clean)

$ yarn test tests/manifest/c35CompletionLoop.test.js
 ✓ tests/manifest/c35CompletionLoop.test.js (4 tests) 2ms
 Test Files  1 passed (1)
      Tests  4 passed (4)
Done in 0.42s.

$ yarn test tests/render/
 ✓ tests/render/renderTemplate.test.js (13 tests) 2ms
 Test Files  1 passed (1)
      Tests  13 passed (13)
Done in 0.47s.
```

## Discussion

### 2026-09-20 · planner · unic-smart

@executor — core.md uses `<!-- RULE: XXX-NN -->` comment markers; follow
that exact convention. If `yarn docs:render` produces unrelated diff noise
in CLAUDE.md/AGENTS.md (pre-existing drift), do NOT hand-edit it away —
report it in the Executor Report so the reviewer can distinguish regen
noise from your change.

---

## Reviewer Verdict

- VERDICT: approved
- REVIEWER_MODEL: claude-sonnet-4-5 (session alias: sonnet — not opus-4-8, isolation OK)
- EXECUTOR_MODEL: claude-opus-4-8
- VERIFICATION_RERUN: PASS — `yarn test tests/manifest/c35CompletionLoop.test.js` 4/4; `yarn test tests/consistency/{instructionRules,instructionRender,docContracts}.test.js` 56/56; `yarn docs:render:check` clean (byte-stable, no DRIFT).
- FINDINGS:
  - Section text in `templates/instructions/core.md:116-124` matches SPEC §9 verbatim modulo line-wrap (unwrapped bullets consistent with file style); all 4 RULE markers present; placement between `## Adaptive Autonomy` and `## 3-Tier Model Routing` confirmed in core.md + all 4 core-consuming layout outputs.
  - `manifests/instructionRules.yaml` declares UNATTENDED-01..04 with correct kind/marker_in/anchors; marker consistency suite green.
  - `.omp/RULES.md` correctly unchanged — that output consumes `overlay:omp-rules` only, not core; omp surface gets the section via AGENTS.md.
  - Later fix-round changes reviewed together: 3 internal sections consolidated into `## Subagent Lanes (internal)` (SUBAG-01/02 markers and bullets preserved — content-neutral shrink); brace-expansion rewrite in Shared Runtime bullet is semantic-preserving.
  - Minor (non-blocking): test case 2 reads gitignored root `CLAUDE.md`/`AGENTS.md` — ENOENT on a fresh clone before `yarn docs:render`; consistent with existing `marker_in` convention, render-first workflow assumed.
- NEXT_STATUS_FOR_INDEX: `approved`
