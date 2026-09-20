# Handoff Plan

Status: `ready`

## 1. Intent / Goal

User discovered omp has native model layers like Claude Code: `smol ↔ haiku`, `default ↔ sonnet`, `slow ↔ opus` (plus aux roles `plan`/`task`/`advisor`; unset → `default`). Goal: re-seat UKit's omp steering onto those native roles — pin `smol/default/slow` (+ `vision` + back-compat aliases) in `modelRoles`, rebind all `.omp/agents/*` frontmatter to `@smol`/`@default`/`@slow`, record the mapping in `modelTiers.ompRole`, and make `mergeOmpConfig` deliver new role keys to existing installs without clobbering user-owned entries — so the fullstack subagent set works on omp's 3 native layers exactly like Claude's 3 tiers. No clarifying questions needed — user answered all ambiguity in-prompt ("fallback chắc chắn là default", "không setting thì coi như default", "3 layer y chang claude code").

## 2. Scope

- In scope: `templates/.omp/config.yml`, `templates/.omp/agents/*.md` (6 files), `src/core/ompConfigMerge.js`, `src/core/runtimeConfig.js`, `templates/ukit/storage/config.json`, `.ukit/storage/config.json` (live), tests pinning these surfaces (new `tests/handoff/cycle36/`, `tests/core/ompConfigMerge.test.js`, `tests/consistency/ompAgentParity.test.js`, `tests/fixtures/mappingFingerprint.js`, `tests/consistency/mappingFingerprint.test.js`, `tests/consistency/ompContextLayer.test.js`, `tests/consistency/ompCommandParity.test.js`, `tests/consistency/solutionDisciplineImplementer.test.js`, `tests/consistency/solutionDisciplineReviewerRubric.test.js`, `tests/handoff/cycle4/config-orchestration.test.mjs`), docs/commands/instructions naming the roles, `manifests/hostCapabilities.yaml`, `package.json` + `CHANGELOG.md` + `docs/WORKLOG.md` (release 2.7.1, dry-run only).
- Out of scope: pinning `plan`/`task`/`advisor`/`modelRoleStorage`; Claude-side agent frontmatter; renaming internal tier names (`lite/code/smart`/`tierOrder`/`handoff-model-guard.sh`/`smallTaskModel`); real `npm publish` (deferred to release step R5 per policy precedent).
- Risk surface: `src/core/ompConfigMerge.js` (shared install/update path — splice semantics change); live `.omp/` + `.ukit/storage/config.json` (gitignored, orchestrator resync); `tests/handoff/cycle4/config-orchestration.test.mjs` mirror assertion (3 sources must stay byte-consistent for `ompRole`).

## 3. Approach

T1 pins native roles in the omp template + rebinds agent frontmatter + updates all consistency surfaces that assert them (parity, fingerprint, context-layer key-set/alias checks, solutionDiscipline frontmatter pins) + adds the c36 manifest test + `.omp/README` + owns live `.omp/` resync. T2 adds `ompRole` to `modelTiers` in runtimeConfig defaults, template config, live config, and extends the mirror test. T3 upgrades `mergeOmpConfig` modelRoles handling to per-key union with `report.addedModelRoleKeys`, documents the in-block user-comment drop (header comments survive), and extends its test file. T4 sweeps all prose/command/docs surfaces (RULES.md, instructions, handoff commands, UKIT_INTERNALS, CODE_MAP, CLAUDE/AGENTS, unic-gateway comment, manifest note) + updates the `ompCommandParity` role-mention check in the same wave — depends on T1 role names being final. T5 bumps to 2.7.1 + changelog/worklog + `npm publish --dry-run`. Reuse: merge keeps existing splice infrastructure (`extractScalarMapSpan`); no new deps.

## 4. Test Plan (REQUIRED — TDD-style)

| # | Loại | Tên test | File | Expect | Pre-state |
|---|------|----------|------|--------|-----------|
| 1 | unit | rendered modelRoles contain smol/default/slow→unic-lite/code/smart | `tests/handoff/cycle36/omp-native-tiers.test.mjs` | regex per role | template file |
| 2 | unit | compat aliases lite/code/smart still resolve to UNIC names | same | 3 assertions | template file |
| 3 | edge | no plan/task/advisor/modelRoleStorage keys in template modelRoles | same | keys absent | template file |
| 4 | unit | each of 6 agents binds its expected @role | same | `@smol`/`@default`/`@slow`/`@vision` per map | template agents |
| 5 | regression | merge adds smol/default/slow to C35-shape config, preserves all existing incl. custom, reports `addedModelRoleKeys` | `tests/core/ompConfigMerge.test.js` | parsed map + report | C35 fixture |
| 6 | edge | user override `default: my-model` preserved; other new keys still added | same | `default===my-model`, `smol` added | override fixture |
| 7 | edge | merge idempotent with added keys (second pass adds none) | same | `merge(merge(x))===merge(x)`, `addedModelRoleKeys===[]` | case-5 output |
| 8 | unit | `modelTiers.<tier>.ompRole` = smol/default/slow/vision in runtimeConfig AND template mirror | `tests/handoff/cycle4/config-orchestration.test.mjs` | per-tier assert + existing mirror test green | 3 config sources |
| 9 | regression | context-layer modelRoles key-set === sorted 7 keys; cross-file alias regex sees native roles in agent files | `tests/consistency/ompContextLayer.test.js` | L48 7-key list, L129 regex extended | T1 template + agents |
| 10 | regression | solutionDiscipline frontmatter pins match renamed bindings (`@default`, `@slow`) | `tests/consistency/solutionDisciplineImplementer.test.js` + `solutionDisciplineReviewerRubric.test.js` | L91/L102 updated | T1 agents |
| 11 | regression | each of 4 handoff command files mentions ≥2 of `@smol`/`@default`/`@slow` post-sweep | `tests/consistency/ompCommandParity.test.js` | L117 role list updated | T4 command files |

## 5. Verification Commands

```bash
yarn test tests/handoff/cycle36 tests/core/ompConfigMerge.test.js \
  tests/consistency/ompAgentParity.test.js tests/consistency/mappingFingerprint.test.js \
  tests/consistency/ompContextLayer.test.js tests/consistency/ompCommandParity.test.js \
  tests/consistency/solutionDisciplineImplementer.test.js \
  tests/consistency/solutionDisciplineReviewerRubric.test.js \
  tests/handoff/cycle4/config-orchestration.test.mjs
yarn test          # wave-boundary regression net
npm publish --dry-run   # T5 only
```

## 6. Acceptance Criteria

- [ ] All 7 modelRoles keys correct in `templates/.omp/config.yml`; no plan/task/advisor/modelRoleStorage.
- [ ] 6 agents bind native roles; docs no longer instruct `@lite`/`@code`/`@smart` bindings.
- [ ] `ompRole` present in all 3 modelTiers sources; mirror test green.
- [ ] Per-key merge: adds new keys, preserves user entries, `addedModelRoleKeys` reported, idempotent; in-block user-comment drop documented as known limitation.
- [ ] All consistency surfaces updated in-wave: context-layer (key-set + alias regex), command-parity role list, solutionDiscipline frontmatter pins — none left failing/vacuous.
- [ ] Live `.omp/config.yml` + `.omp/agents/*` resynced from templates by TASK-001 owner (gitignored — not a commit artifact).
- [ ] `yarn test` fully green at each wave boundary.
- [ ] `package.json` = 2.7.1, CHANGELOG + WORKLOG updated, dry-run clean; npm version untouched.

## 7. Task Split (Phase 2 — TDD-embedded, MANDATORY)

| Task | Wave | Title |
|------|------|-------|
| TASK-001 | 1 | omp config surface: native modelRoles + agent frontmatter + parity/fingerprint/c36 tests |
| TASK-002 | 1 | modelTiers.ompRole schema: runtimeConfig + template config + live config + mirror test |
| TASK-003 | 1 | mergeOmpConfig per-key modelRoles union + merge tests |
| TASK-004 | 2 | docs/commands/instructions/manifest text sweep to native roles |
| TASK-005 | 3 | release 2.7.1: version bump, CHANGELOG, WORKLOG, npm publish --dry-run |

## Planner Report

PLANNER_MODEL: unic-smart — reported under the UNIC gateway alias per
`.omp/config.yml` modelRoles (stable provider-neutral name; hidden backend ID
not exposed to the agent). Authored by the main-session orchestrator lane
acting as handoff-planner.

PLAN_REVIEW: Approved by unic-code

## Plan Review Log

### Round 1

Verdict: **Issues Found**

Blocking findings:

1. **`tests/consistency/ompContextLayer.test.js` uncovered** — L48 asserts `Object.keys(modelRoles).sort()` === `['code','lite','smart','vision']` (hard-fails once TASK-001 ships 7 keys); L129-141 cross-file alias regex `@(lite|code|smart|vision)` matches nothing after frontmatter rename → check silently vacuous. Not in TASK-001 Target/Test Files, not in SPEC §11/FR-005.
2. **`tests/consistency/ompCommandParity.test.js` uncovered** — L113-120 requires each of the 4 `handoff-*.md` command files to mention ≥2 of `@lite`/`@code`/`@smart`; TASK-004's sweep makes this fail. File absent from TASK-004 Target Files and SPEC §11.
3. **`tests/consistency/solutionDisciplineImplementer.test.js` (L91 `model === '@code'`) + `tests/consistency/solutionDisciplineReviewerRubric.test.js` (L102 `'@smart'`) uncovered** — both assert the old frontmatter bindings and break under TASK-001. Absent from all task file lists and SPEC §11.

Non-blocking observations:

- Live `.omp/config.yml` + `.omp/agents/*` resync has no task owner — only SPEC §13 orchestrator step (`.ukit/storage/config.json` is covered by TASK-002). Acceptable since gitignored, but assign it explicitly (TASK-001 or a §13 checkpoint).
- FR-004 merge regenerates `modelRoles` via `YAML.stringify` — user comments *inside* the existing block are dropped (only header comments above survive). Worth one line in SPEC §10 edge cases.
- Non-UNIC maintainer note (config.yml header): with 7 keys, editing only the "three cost tiers" leaves `lite`/`code`/`smart` aliases pointing at `unic-*`; header comment update should state whether aliases must be edited too.

Checked OK: W1 file sets disjoint (no same-wave Target File conflicts); deps explicit (T4←T1, T5←all); merge preserves user-owned keys (per-key union, user-wins, `advisor`/custom covered by test cases); alias keys are outcome-equivalent to native roles (no ambiguity); INDEX clean, no legacy carry-in; FRs testable with concrete assertions; release 2.7.1 correctly scoped to dry-run only.

### Round 2

Verdict: **Approved**

- Finding 1 (ompContextLayer): resolved — TASK-001 Target Files + case 6 cover L48 7-key set and L129-141 alias-regex update (non-vacuity asserted); PLAN §4 row 9 + §2 scope list it.
- Finding 2 (ompCommandParity): resolved — TASK-004 updates the L117-120 role list in the same commit as the command sweep; PLAN §4 row 11.
- Finding 3 (solutionDiscipline×2): resolved — TASK-001 covers L91 `'@code'`→`'@default'` and L102 `'@smart'`→`'@slow'`; PLAN §4 row 10.
- Non-blocking items: live `.omp/` resync explicitly owned by TASK-001; in-block comment drop documented via TASK-003 (code comment + SPEC §10) and PLAN §6; header/alias maintainer note specified in TASK-001.
- Re-check: W1 file sets disjoint (T1 templates/.omp+consistency tests · T2 runtimeConfig+config.json+cycle4 test · T3 ompConfigMerge+its test); deps T4←T1, T5←all; consistency/scope/completeness hold. Minor (non-blocking): SPEC §11 table not extended with the three new test surfaces — PLAN §4/task files carry them.

