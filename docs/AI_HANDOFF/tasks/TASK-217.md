# TASK-217 — Budget revisit + core.md shrink (DOC-305)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-009, §FR-010, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Resolve the deferred `templates/instructions/core.md` 210-vs-160 overage by **shrinking** the file to ≤158 lines (keep every `##` section listed in `layout.yaml`, every `<!-- RULE -->` marker exactly once, every critical-rule `anchor` verbatim), regenerate the 5 rendered outputs, and recalibrate the 6 budgeted registry entries in `manifests/documentation.yaml`.

## Target Files

- `templates/instructions/core.md` — compress prose to ≤158 lines (current 210). Preservation invariants per SPEC §FR-009. Do NOT merge/drop `##` sections (layout.yaml references each by heading); compress within sections.
- `manifests/documentation.yaml` — budget audit: `docs/CODE_MAP.md` (92/250), `docs/MEMORY.md` (82/200), `docs/PROJECT_IMPORTANT_SPEC.md` (44/150), `docs/STATUS.md` (83/150), `docs/WORKLOG.md` (528/600), `templates/instructions/core.md` (160 warning — keep value, now obeyed). Revise budgets with headroom <10% or >3× actual; record one-line `notes` justification per change.
- Rendered outputs (via `yarn docs:render`, not hand-edit): `CLAUDE.md`, `AGENTS.md`, `templates/CLAUDE.md`, `templates/AGENTS.md`, `templates/.omp/RULES.md`.
- `tests/consistency/instructionRender.test.js` — only if an assertion keys on old line counts/sections (verify; prefer no edit).

## Progress

(planner: executor appends milestone entries per RULES.md)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `core.md` line count ≤ `budget.max_lines` (160) after shrink | `wc -l` ≤158 (planner-mandated headroom) | post-edit file |
| 2 | unit | every rule marker + critical anchor survives: `instructionRules.test.js` green (marker exactly once per `marker_in` file, anchors present verbatim) | existing suite PASS | real manifest + rendered files |
| 3 | edge | every `layout.yaml` `from: core` heading still present in `core.md` (section-removal guard) | `instructionRender.test.js` + `contextDocsParity.test.js` PASS; `docs:render:check` 0 drift | post-render tree |
| 4 | edge | budget audit table: each budgeted entry's actual `wc -l` recorded; revised budgets satisfy `actual ≤ max_lines` and headroom sane (<3×) | `docContracts.test.js` `budgets` check PASS on real repo; `docRegistry.test.js` PASS | real `documentation.yaml` |

## Test Files

- `tests/consistency/instructionRules.test.js` — existing suite is the marker/anchor net (no new file).
- `tests/consistency/instructionRender.test.js` — existing render-parity net.
- `tests/consistency/docRegistry.test.js` + `tests/consistency/docContracts.test.js` — registry/budget schema + live-repo budget check.
- `tests/consistency/staleVersionProse.test.js` — ensures shrink introduces no stale version literals.

## Verification Commands

```bash
yarn test tests/consistency/instructionRender.test.js tests/consistency/instructionRules.test.js tests/consistency/contextDocsParity.test.js tests/consistency/docRegistry.test.js tests/consistency/docContracts.test.js tests/consistency/staleVersionProse.test.js
yarn docs:render && yarn docs:render:check
wc -l templates/instructions/core.md   # must be ≤158
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS; `wc -l core.md` ≤158.
- [ ] `yarn docs:render:check` reports zero drift; rendered outputs committed.
- [ ] No rule marker removed/duplicated; no critical anchor text lost; no `##` section dropped (layout coverage intact).
- [ ] Registry budgets: every change has a `notes` justification; `budgets` check green.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] WORKLOG updated at cycle end (orchestrator).

## Dependencies

- (none)

## Interfaces

- Consumes: `templates/instructions/layout.yaml` heading list (read-only contract); `manifests/instructionRules.yaml` anchors/markers (read-only contract).
- Produces: regenerated `CLAUDE.md`, `AGENTS.md`, `templates/CLAUDE.md`, `templates/AGENTS.md`, `templates/.omp/RULES.md` — consumed by `docs:render:check` parity tests; no task consumes them in-code.

---

## Discussion

(chưa có comment)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
