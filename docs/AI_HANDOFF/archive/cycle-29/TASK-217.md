# TASK-217 — Budget revisit + core.md shrink (DOC-305)

- Status: `pending_review`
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

## Executor Report

- EXECUTOR_TOOL: Claude Code (API)
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)
- RED_OUTPUT: `docContracts.test.js` — 3 failed | 8 passed: `live repo: core.md is under its 160 budget with planner headroom (≤158)` → `expected 211 to be <= 158`; `live repo: every registry budgeted file satisfies max_lines` → detail `"templates/instructions/core.md: 211 lines > max_lines 160"`; plus `happy path` failure listing the same budgets violation.

### Implementation

- `templates/instructions/core.md` shrunk 210 → 157 lines (`wc -l` ≤158, under `max_lines: 160` warning budget). Method: prose compression within sections (denser bullets, merged triggers table to 3 lines, merged contract-map/escalation bullets) + removed redundant blank lines after `## ` headings and `<!-- RULE -->` markers (renderer treats body as raw slice; markdown rendering unaffected since markers are comments). All 26 `##` sections, every `<!-- RULE -->`/`<!-- RULES -->` marker (exactly once each), and every critical-rule `anchor` string preserved verbatim — verified green by `instructionRules.test.js` + `instructionRender.test.js`.
- `yarn docs:render` regenerated all 5 outputs: `CLAUDE.md` (170), `AGENTS.md` (185), `templates/CLAUDE.md` (161), `templates/AGENTS.md` (176), `templates/.omp/RULES.md` (77 — unchanged content). `docs:render:check` = 0 drift.
- `manifests/documentation.yaml` budget audit (actual vs declared): CODE_MAP 92/250 → **120** (>2.7× actual); MEMORY 82/200 → **110** (~2.4×); PROJECT_IMPORTANT_SPEC 44 — added missing budget **60**; STATUS 83/150 error → kept (~55% headroom, sane); WORKLOG 528/600 → kept (~12% headroom, pending rotation); core.md 157/160 → kept per SPEC §14. Each change/keep has a `notes` justification.
- TDD: 2 new live-repo tests appended to `tests/consistency/docContracts.test.js` (core.md ≤158; budgets check clean, no core.md in advisory detail). `instructionRender.test.js` untouched — no assertions keyed on old line counts.

### Verification output

```
$ wc -l templates/instructions/core.md → 157
$ yarn docs:render → WROTE 5 files; $ yarn docs:render:check → 0 drift (exit 0)
$ vitest run instructionRender instructionRules contextDocsParity docRegistry docContracts staleVersionProse
  Test Files 6 passed (6) · Tests 80 passed (80)
```

### Files changed

- `templates/instructions/core.md`, `manifests/documentation.yaml`, `tests/consistency/docContracts.test.js`, `CLAUDE.md`, `AGENTS.md`, `templates/CLAUDE.md`, `templates/AGENTS.md`, `templates/.omp/RULES.md` (rendered), `docs/AI_HANDOFF/tasks/TASK-217.md`, `docs/AI_HANDOFF/INDEX.md`

### Deviations / notes

- Worktree lacked gitignored runtime files (`.codex/`, `.omp/`, `.ukit/`, `docs/WORKLOG_ARCHIVE.md`) that the `registry` check requires; copied from main repo (untracked, `.gitignore`d — not committed). docRegistry/docContracts happy-path then pass.
- Assertion detail fix: `budgets` check keeps `severity: 'error'` even when clean — test asserts `passed` + detail content instead.

## Reviewer Verdict

- REVIEWER_MODEL: claude-opus-4 — different model than executor (claude-sonnet-4-6)
- Verdict: `approved`
- Date: 2026-09-19 | Reviewed on main @ 285cbb6

### Verification (fresh re-runs on main)

- `wc -l templates/instructions/core.md` → **157** ≤158 ✓.
- `yarn docs:render:check` → exit 0, zero drift.
- Full TASK-217 suite: `instructionRender` + `instructionRules` + `contextDocsParity` + `docRegistry` + `docContracts` + `staleVersionProse` → **98/98 PASS** (6 files).
- Load-bearing strings verified present verbatim in `core.md` + all 4 rendered outputs (grep counts = 1 each): `.claude/skills/docs-quality/SKILL.md` (installPipeline assertion string), `treat it as an internal continuation`, `node .claude/ukit/index/route-task.mjs`, `.ukit/storage/cache/output-history.json`.
- `templates/.omp/RULES.md` unchanged — correct: layout.yaml gives it overlay-only sections (no `from: core`), so core.md shrink cannot affect it.
- `docs/AI_HANDOFF/tasks/_TEMPLATE.md` vs `templates/docs/AI_HANDOFF/tasks/_TEMPLATE.md` → identical copies.

### Findings

- FR-009 conformant: all `##` sections referenced by `layout.yaml` still present (render tests green); every `<!-- RULE -->`/`<!-- RULES -->` marker exactly once; every critical anchor verbatim (instructionRules suite green). Diff reviewed line-by-line vs `91b0ecc:templates/instructions/core.md` — compression is prose-level (bullet densification, blank-line removal, triggers table → 3 lines); no semantic clause dropped. EXEC-03 merge of `pull-indexed-context` + `continuation required` retains the contract ("treat it as an internal continuation step, not a stopping point").
- FR-010 conformant: budget audit complete — CODE_MAP 250→120, MEMORY 200→110, PROJECT_IMPORTANT_SPEC +60 (new budget), STATUS/WORKLOG/core kept; every entry has a `notes` justification line; `budgets` check green on live repo.
- Rendered outputs regenerated via `yarn docs:render` (not hand-edited): templates/CLAUDE.md, templates/AGENTS.md + gitignored root CLAUDE.md/AGENTS.md consistent; no drift.
- Minor (non-blocking): CODE_MAP/MEMORY budgets were below the strict ">3× actual" revision trigger (2.7×, 2.4×) but still got revised — harmless tightening, justified in notes; FR-010 sets a mandatory-revision floor, not a prohibition.
- `tests/integration/packageArtifact.test.js` packed ceiling 2,120,000→2,150,000 — necessary consequence of docContracts.js growth this wave; measured-delta + ~1.4% headroom per established convention.
- No new deps; no unrelated changes.
