# TASK-005 — Rename aftermath: sweep `templates/` refs from live docs + stale-path guard

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-006; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

After the `templates/` → `template_project/` + `template_user/` split (commit
bb3c7f44), live docs still point at paths that no longer exist. Fix every live-doc
reference to the correct new root and add a consistency guard so the boundary
between live docs (must name current paths) and historical records (must NOT be
rewritten) stays enforced.

## Target Files

- Live docs — fix `templates/` refs to `template_project/` (shipped project assets: `.claude/`, `ukit/`, `instructions/`, `adapter-presets/`, `docs/`) or `template_user/` (user layer: `playbooks/`, `storage/`) per context. Known set (2026-09-23 sweep): `docs/PROJECT_DESCRIPTION.md` (11 hits), `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` (11), `docs/pstack/IMPLEMENTATION_MAP.md` (9), `docs/UKIT_INTERNALS.md` (3), `docs/pstack/SPEC-model-roles.md` (2), `docs/pstack/SPEC-principle-index.md` (4), `docs/pstack/SPEC-typed-verdicts.md` (3), `docs/pstack/SPEC-playbook-todo.md` (1), `docs/pstack/STATUS.md` (1), `docs/pstack/roadmaps/M01-unified-route-rigor-fast-path.md` (1), `docs/CONTEXT_BUDGET.md` (1), `docs/GATEWAY.md` (1), `docs/UKIT_USAGE_GUIDE.md` (1), `docs/UKIT_CODEV_PRINCIPLES.md` (1), `docs/AI_HANDOFF/RULES.md` (line 173: `templates/.claude/**` → `template_project/.claude/**`), `docs/pstack/SPEC-decision-log.md` (prose/spec sections only — dated TSV log rows are historical, do NOT touch).
- `tests/consistency/templatePathStaleness.test.js` (new) — guard test below.

## Progress

<!-- Executor appends milestone entries here per tasks/_TEMPLATE.md contract. -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | live-doc set contains no `templates/` token | scanning the explicit live-doc allowlist (`docs/*.md` top-level + `docs/pstack/**` + `docs/AI_HANDOFF/{RULES,INDEX,ACTIVE,RUN}.md` + `docs/AI_HANDOFF/tasks/_TEMPLATE.md`, minus exclusions) finds zero `templates/` path tokens | real docs after sweep |
| 2 | happy | exclusion list honored | guard does not scan `docs/WORKLOG*.md`, `docs/archive/**`, `docs/research/**`, `docs/plans/**`, `docs/AI_REPORT/**`, `docs/AI_HANDOFF/archive/**` — asserted by checking the scan set excludes those paths even though they contain `templates/` today | real docs (WORKLOG.md currently has 17 hits — proves exclusions work) |
| 3 | edge (detection) | a `templates/` token in a live doc fails | unit-test the matcher: `templates/.claude/x` in scanned text → flagged; `template_project/.claude/x` → clean; `mytemplates/x` or `templates` without `/` → clean | in-memory strings |
| 4 | edge (boundary) | dated log rows inside a live file | `docs/pstack/SPEC-decision-log.md` TSV rows (lines matching `/^\d{4}-\d{2}-\d{2}T/`) are exempt inside the file; prose lines in the same file are scanned | real file |

## Test Files

- `tests/consistency/templatePathStaleness.test.js` — chứa các test ở trên (new file; follow `tests/consistency/docArchiveLinks.test.js` / `staleVersionProse.test.js` structure for doc scanning).

## Verification Commands

```bash
yarn vitest run tests/consistency/templatePathStaleness.test.js
grep -rn "templates/" docs/PROJECT_DESCRIPTION.md docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md docs/UKIT_INTERNALS.md docs/CONTEXT_BUDGET.md docs/GATEWAY.md docs/UKIT_USAGE_GUIDE.md docs/UKIT_CODEV_PRINCIPLES.md docs/AI_HANDOFF/RULES.md docs/pstack/IMPLEMENTATION_MAP.md docs/pstack/STATUS.md docs/pstack/SPEC-model-roles.md docs/pstack/SPEC-principle-index.md docs/pstack/SPEC-playbook-todo.md docs/pstack/SPEC-typed-verdicts.md docs/pstack/roadmaps/ | grep -v "SPEC-decision-log" || echo "CLEAN"
yarn vitest run tests/consistency/   # consistency-suite regression net
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Zero `templates/` tokens in the live-doc set (verification grep returns CLEAN).
- [ ] Historical docs untouched: `git diff` shows no changes under `docs/archive/`, `docs/research/`, `docs/plans/`, `docs/AI_REPORT/`, `docs/AI_HANDOFF/archive/`, `docs/WORKLOG*.md`, or dated rows of `SPEC-decision-log.md`.
- [ ] Guard test encodes the same allowlist + exclusion list (comment in test names the rule: new live doc dirs must be added to the scan set).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `(none)` — docs + guard test only.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Path mapping rule: `templates/X` → `template_project/X` for everything that was
shipped project assets (`.claude/`, `ukit/`, `instructions/`, `adapter-presets/`,
`docs/`, root `CLAUDE.md`/`AGENTS.md`/`PROJECT_IMPORTANT.md`); `templates/user/X`
→ `template_user/X`. Where a sentence only means "the shipped templates"
generically, `template_project/` is the right name. The guard scans an explicit
allowlist rather than all of `docs/` so historical trees never false-positive —
a new live doc dir must be added to the test's scan set (comment in test).

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
