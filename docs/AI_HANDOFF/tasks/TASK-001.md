# TASK-001 — omp config surface: native modelRoles + agent frontmatter + surface tests

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002; §11 rows 1-4
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Re-seat UKit's omp steering on omp's native tier roles: pin `smol`/`default`/`slow` (+ `vision` + back-compat aliases `lite`/`code`/`smart`) in `templates/.omp/config.yml` `modelRoles`, rebind all six `.omp/agents/*` frontmatter to `@smol`/`@default`/`@slow`/`@vision`, and update every test surface that pins these files (parity, fingerprint, context-layer key-set + alias contract, solutionDiscipline frontmatter pins, new c36 manifest test). Also owns resync of the live gitignored `.omp/config.yml` + `.omp/agents/*` from the updated templates.

## Target Files

- `templates/.omp/config.yml` — modelRoles block → `{smol: unic-lite, default: unic-code, slow: unic-smart, vision: unic-vision, lite: unic-lite, code: unic-code, smart: unic-smart}` (native first, aliases last under a comment); header comment updated to name `smol`/`default`/`slow` as "the three cost tiers" AND state explicitly that the `lite`/`code`/`smart` alias keys are independent entries — a maintainer overriding a cost tier must edit the matching alias too (or accept it still resolving to `unic-*`).
- `templates/.omp/agents/ukit-small-task-maintainer.md` — `model: "@smol"`; line-14 prose "Default intended model" → mention `@smol` resolves to `unic-lite`.
- `templates/.omp/agents/feature-implementer.md` — `model: "@default"`.
- `templates/.omp/agents/bug-debugger.md` — `model: "@default"`.
- `templates/.omp/agents/handoff-planner.md` — `model: "@slow"`.
- `templates/.omp/agents/code-reviewer.md` — `model: "@slow"`.
- `templates/.omp/agents/ukit-vision-analyst.md` — unchanged (`@vision`); verify only.
- `templates/.omp/README.md` — L29-41: "four roles" → native roles + aliases; retarget note names `smol`/`default`/`slow`.
- `tests/consistency/ompAgentParity.test.js` — EXPECTED_MODELS map → `@smol`/`@default`/`@default`/`@slow`/`@slow`/`@vision`; aliasKey map → `{@smol:'smol', @default:'default', @slow:'slow', @vision:'vision'}`; vision-analyst body ban-list extended to also reject `@smol`/`@default`/`@slow`.
- `tests/fixtures/mappingFingerprint.js` — add `OMP_TIER_ROLES = {lite:'smol', code:'default', smart:'slow', vision:'vision'}`; extend `OMP_MODEL_ROLES` to all 7 keys.
- `tests/consistency/mappingFingerprint.test.js` — omp-binding describe asserts `@${OMP_TIER_ROLES[tier]}`; modelRoles describe iterates the 7-key map.
- `tests/consistency/ompContextLayer.test.js` — L48 sorted key-set → `['code','default','lite','slow','smart','smol','vision']` (add native-value assertions for `smol`/`default`/`slow` alongside the existing 4); L129-141 cross-file alias regex `/@(lite|code|smart|vision)/g` → `/@(smol|default|slow|vision)/g` (or the union of both sets) so the "config roles cover every role referenced by agents" check cannot go vacuous after the frontmatter rename.
- `tests/consistency/solutionDisciplineImplementer.test.js` — L91 frontmatter pin `'@code'` → `'@default'`.
- `tests/consistency/solutionDisciplineReviewerRubric.test.js` — L102 frontmatter pin `'@smart'` → `'@slow'`.
- `tests/handoff/cycle36/omp-native-tiers.test.mjs` — NEW manifest test (see Test Cases).
- Live `.omp/config.yml` + `.omp/agents/*.md` (gitignored) — resync from the updated templates after template edits land; owner = this task (SPEC §13 orchestrator step made explicit).

## Progress

(executor appends milestones here)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | template modelRoles maps smol→unic-lite, default→unic-code, slow→unic-smart, vision→unic-vision | 4 regex/parse assertions pass | `templates/.omp/config.yml` |
| 2 | unit | compat aliases lite/code/smart resolve to unic-lite/unic-code/unic-smart | 3 assertions | same file |
| 3 | edge | template modelRoles contains NO `plan`/`task`/`advisor` keys and no `modelRoleStorage` top-level key | keys absent from parsed map | same file |
| 4 | unit | each of 6 agents binds expected @role frontmatter | small-task→@smol, implementer+debugger→@default, planner+reviewer→@slow, vision→@vision | `templates/.omp/agents/` |
| 5 | regression | old EXPECTED_MODELS (`@lite`/`@code`/`@smart`) fail before change, pass after map update | RED→GREEN | parity test |
| 6 | regression | context-layer key-set test passes with 7 sorted keys; alias-contract regex collects `smol`/`default`/`slow`/`vision` from renamed agent frontmatter (non-vacuous: `referencedRoles.size > 0`) | suite green; check still enforced | `ompContextLayer.test.js` |
| 7 | regression | solutionDiscipline frontmatter pins pass with `@default` / `@slow` | both files green | `solutionDiscipline*.test.js` |

## Test Files

- `tests/handoff/cycle36/omp-native-tiers.test.mjs` — NEW: cases 1-4.
- `tests/consistency/ompAgentParity.test.js` — updated maps/ban-list.
- `tests/fixtures/mappingFingerprint.js` + `tests/consistency/mappingFingerprint.test.js` — updated fixture + assertions.
- `tests/consistency/ompContextLayer.test.js` — key-set + alias-regex updates (case 6).
- `tests/consistency/solutionDisciplineImplementer.test.js` + `tests/consistency/solutionDisciplineReviewerRubric.test.js` — frontmatter pins (case 7).

## Verification Commands

```bash
yarn test tests/handoff/cycle36 tests/consistency/ompAgentParity.test.js tests/consistency/mappingFingerprint.test.js tests/consistency/ompContextLayer.test.js tests/consistency/solutionDisciplineImplementer.test.js tests/consistency/solutionDisciplineReviewerRubric.test.js
yarn test   # wave-boundary regression net
```

## Acceptance Criteria

- [ ] `templates/.omp/config.yml` parsed `modelRoles` === the 7-key map in FR-001; no plan/task/advisor/modelRoleStorage.
- [ ] `grep '^model:' templates/.omp/agents/*.md` shows @smol/@default/@slow/@vision per FR-002.
- [ ] New c36 test + updated parity/fingerprint/context-layer/solutionDiscipline tests PASS (RED shown before edits); alias-contract check verified non-vacuous.
- [ ] Live `.omp/config.yml` + `.omp/agents/*` resynced from templates.
- [ ] `yarn test` wave-boundary green.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: role vocabulary `@smol`/`@default`/`@slow`/`@vision` consumed by TASK-004 docs sweep; rendered `modelRoles` map shape consumed by TASK-003 merge tests (rendered fixture must mirror FR-001 block).

---

## Discussion

(chưa có comment)

---

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-6
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT:

```
$ node --test tests/handoff/cycle36/omp-native-tiers.test.mjs
# tests 4 / pass 2 / fail 2
case 1 — template modelRoles maps native roles: modelRoles.smol undefined !== 'unic-lite'
case 4 — ukit-small-task-maintainer must bind @smol, got @lite ('@lite' !== '@smol')

$ yarn vitest run tests/consistency/ompAgentParity.test.js tests/consistency/mappingFingerprint.test.js tests/consistency/ompContextLayer.test.js tests/consistency/solutionDisciplineImplementer.test.js tests/consistency/solutionDisciplineReviewerRubric.test.js
 Test Files  5 failed (5) / Tests  16 failed | 91 passed (107)
 e.g. expected '@code' to be '@default'; expected '@smart' to be '@slow';
 modelRoles key-set expected ['code','default','lite','slow','smart','smol','vision'], got ['code','lite','smart','vision']
```

Verification Output:

```
$ yarn test tests/handoff/cycle36 tests/consistency/ompAgentParity.test.js tests/consistency/mappingFingerprint.test.js tests/consistency/ompContextLayer.test.js tests/consistency/solutionDisciplineImplementer.test.js tests/consistency/solutionDisciplineReviewerRubric.test.js
 ✓ solutionDisciplineReviewerRubric (24) ✓ ompAgentParity (31) ✓ ompContextLayer (16) ✓ mappingFingerprint (19) ✓ solutionDisciplineImplementer (17)
 Test Files  5 passed (5) / Tests  107 passed (107)

$ node --test tests/handoff/cycle36/omp-native-tiers.test.mjs
# tests 4 / pass 4 / fail 0

$ yarn test   # wave-boundary regression net
 Test Files  192 passed (192) / Tests  2897 passed (2897) — Duration 92.75s
```

Live resync: ran `node bin/ukit install` inside the worktree — `.omp/config.yml` renders the 7-key modelRoles map (thresholdTokens: 350000) and `.omp/agents/*` carry @smol/@default/@slow/@vision.

Status: PASS

Note: worktree initially lacked all gitignored live files; `ukit install` inside the worktree created them (238 files), `yarn docs:render` restored the repo-overlay Release Policy in root CLAUDE.md/AGENTS.md, and `docs/WORKLOG_ARCHIVE.md` was copied from the main repo. One liveness timing test flaked once (PID reap 402ms < 700ms bound) and passed on re-run. Prose role mentions in `.omp/RULES.md`, `templates/CLAUDE.md`/`AGENTS.md`, and `templates/.claude/commands/ukit/handoff-*.md` still use lite/code/smart wording — owned by TASK-004 docs sweep.

## Reviewer Verdict

- VERDICT: approved
- REVIEWER_MODEL: claude-sonnet-4-5 (≠ executor claude-sonnet-4-6 — isolation OK)
- EXECUTOR_MODEL: claude-sonnet-4-6
- VERIFICATION_RERUN: PASS — `yarn test <5 consistency files>` 107/107; `node --test tests/handoff/cycle36/omp-native-tiers.test.mjs` 4/4; `yarn test` wave-boundary 192 files / 2937 tests green. Live `.omp/config.yml` + `.omp/agents/*` resync confirmed on disk (7-key modelRoles, @smol/@default/@slow/@vision frontmatter).
- FINDINGS:
  - critical: none
  - important: none
  - minor: `yarn test tests/handoff/cycle36` matches zero files — vitest.config.js excludes `**/tests/handoff/**`, so the new manifest test only runs via `node --test`; equivalent assertions exist in the vitest consistency suite (ompContextLayer/parity/fingerprint), so coverage is not lost, but that §Verification Commands line is vacuous for c36. `tests/consistency/ompCommandParity.test.js` was also updated (roleHits → @smol/@default/@slow) though not listed in Target Files — consistent, non-blocking.
- NEXT_STATUS_FOR_INDEX: `approved`

## Reviewer Verdict (tier-qualified)
VERDICT: approved
REVIEWER_MODEL: unic-smart (code-reviewer agent tier; harness backend differs)
EXECUTOR_MODEL: <see Executor Report>
NOTE: verdict above stands; REVIEWER_MODEL recorded as the agent-tier binding (`@slow` → unic-smart) per handoff-model-guard convention.
