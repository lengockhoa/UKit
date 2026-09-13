# TASK-003 — Delivery skill: solution-selection ladder + index-first scan fix (roadmap PT-03, part 1)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (PT-03a), §3

## Goal

Patch the delivery skill — loaded in coding sessions — with the canonical solution-selection ladder (smallest option that fully meets requirements; reuse → stdlib/native/installed dep → custom) and the explicit carve-outs, and fix the observed instruction conflict where "Tier 2 — Structure Scan" mandates Glob/Grep even when the project index exists. Before editing, read `.claude/skills/skill-quality/SKILL.md` (repo rule for template skill changes).

## Target Files

- `templates/.claude/skills/delivery/SKILL.md` — add ladder section; demote Glob/Grep to index fallback
- `.claude/skills/delivery/SKILL.md` — active mirror; apply the same wording (template carries `{{…}}` placeholders, so mirror by hand, not `cp`)
- `tests/consistency/solutionDisciplineDelivery.test.js` — (new) the consistency test below

## Progress

<!-- Append milestone entries per the fixed format; see template comment. -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | ladder present in template copy | all anchors matched: `smallest solution that fully meets`, `same semantics`, `standard library, native platform API, or an already-installed dependency`, `custom code or a new dependency`, `Never drop validation, security, accessibility`, `root cause`, `No speculative abstraction` | current SKILL.md lacks them (RED) |
| 2 | happy | ladder present in active mirror | same anchors in `.claude/skills/delivery/SKILL.md` | mirror stale (RED) |
| 3 | edge (instruction conflict) | unconditional scan mandate removed, index-first fallback added | `Glob file tree → know what exists where` and `Grep function/class/export signatures` ABSENT; wording present matching `index/resolver` … `Glob/Grep` … `only when` (stale/missing/no-match fallback) | current Tier 2 text |
| 4 | edge (no weakening) | existing protections retained | docs-first principle, `Source is always truth`, `No drive-by refactors` still present verbatim | current SKILL.md |
| 5 | regression | Execution Rules intact | `Smallest correct change set` rule line still present | current SKILL.md |

## Test Files

- `tests/consistency/solutionDisciplineDelivery.test.js` — contains tests 1–5, reading both copies.

## Verification Commands

```bash
yarn vitest run tests/consistency/solutionDisciplineDelivery.test.js tests/consistency/configDocsSync.test.js
```

No lint/typecheck script exists in this repo (see PLAN §5) — N/A.

## Acceptance Criteria

- [ ] RED captured (anchors absent on current wording), GREEN after patch.
- [ ] Ladder text is the canonical PLAN §3 wording — do not paraphrase the anchors.
- [ ] Tier 2 becomes: prefer index/resolver first; raw Glob/Grep only when index is stale, missing, or returns no match; never skip reading actual source before editing.
- [ ] No new mode/command/config/hook/dependency; docs-noise sections untouched; `{{project.name}}`/`{{project.stack}}` placeholders preserved.
- [ ] `configDocsSync` suite still green (active mirror kept in sync).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: canonical ladder wording from `docs/AI_HANDOFF/PLAN.md` §3 (text pinned there).
- Produces: ladder + index-first wording in both delivery copies; anchor phrases consumed by TASK-004's test (same policy family). No code symbols.

---

## Discussion

### 2026-09-13 · planner · bao-opus
omp has no delivery-skill mirror (omp reads `.claude/skills/` directly) — only the two copies above. Keep the ladder as ONE section in Execution Rules area, not sprayed through every heading: the skill is loaded whole, repetition is token cost (the thing this cycle measures). Do not touch WORKLOG budgets or other docs drift (roadmap PT-03 scope line).
