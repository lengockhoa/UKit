# TASK-004 — docs/commands/instructions sweep to native omp roles

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Update every prose/command/manifest surface that names the omp frontmatter roles, replacing `@lite`/`@code`/`@smart` with `@smol`/`@default`/`@slow` (internal tier names lite/code/smart stay). No behavior change — text + comments only.

## Target Files

- `templates/.omp/RULES.md` — ~L43-48: frontmatter field list + contract-map rows (`tiny-fix → @smol`; code-tier rows → `@default`; `review-release → @slow`); ~L75 maintainer note (roles ship UNIC names; mention compat aliases).
- `templates/instructions/core.md` — L136: `model:` clause → `@smol`/`@default`/`@slow`/`@vision`.
- `templates/instructions/overlays/omp-rules.md` — L40-45, L72: same substitutions as RULES.md.
- `templates/.claude/commands/ukit/handoff-create.md` — L9 "omp model tiers" note.
- `templates/.claude/commands/ukit/handoff-implement.md` — L7 same note.
- `templates/.claude/commands/ukit/handoff-review.md` — L7 same note.
- `templates/.claude/commands/ukit/handoff-fullstack.md` — L16, L18 binding text + tiers note.
- `templates/.claude/ukit/index/unic-gateway.mjs` — L38-39 comment (`@vision` line stays accurate; update role names if referenced).
- `manifests/hostCapabilities.yaml` — L48 note wording.
- `docs/UKIT_INTERNALS.md` + `templates/docs/UKIT_INTERNALS.md` — role references (keep both in sync if the clause exists in both).
- `docs/CODE_MAP.md` — role references.
- `CLAUDE.md`, `AGENTS.md` (root) — the `model:` `@lite`/`@code`/`@smart`/`@vision` clause → native roles.
- `tests/consistency/ompCommandParity.test.js` — L117-120 case-3 role list: `['@lite','@code','@smart']` → `['@smol','@default','@slow']` (and the failure message text); update in the SAME commit as the 4 handoff command files so the ≥2-mentions assertion never fails mid-sweep.
- Any other file a fresh `grep -rn '@lite\|@code\|@smart'` finds under `templates/`, `docs/` (non-archive), root — update or record skip reason in Discussion.

## Progress

(executor appends milestones here)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `grep -rn '"@lite"\|"@code"\|"@smart"\|@lite\` /' templates/ docs/ CLAUDE.md AGENTS.md` (excluding archive/, compat-alias mentions in modelRoles context) returns no stale binding instruction | zero hits outside allowed contexts | post-T1 templates |
| 2 | edge | consistency render tests (`instructionRender`, `ompDocsSync`, `ompContextLayer`, `solutionDiscipline*`) stay green after text edits | suite passes | edited instruction/docs files |
| 3 | regression | contract-map rows now read `@smol`/`@default`/`@slow` in both RULES.md and overlay | literal text assertions via grep | edited files |
| 4 | regression | `ompCommandParity` case-3: each of the 4 delegation files mentions ≥2 of `@smol`/`@default`/`@slow` post-sweep | updated role list passes | `ompCommandParity.test.js` + 4 command files |

## Test Files

- `tests/consistency/ompCommandParity.test.js` — case-3 role list update (assertion stays: ≥2 role mentions per delegation file).
- No NEW test file — otherwise docs-only sweep verified via grep assertions + existing consistency suite. Justification: text-only change; `tests/consistency/*` assert template↔doc sync.

## Verification Commands

```bash
yarn test tests/consistency/
grep -rn '@lite\|@code\|@smart' templates/ docs/ CLAUDE.md AGENTS.md | grep -v 'archive/' | grep -v 'compat\|alias'
yarn test   # wave-boundary regression net
```

## Acceptance Criteria

- [ ] No doc/commands file instructs agents to bind `@lite`/`@code`/`@smart` (only compat-alias context allowed).
- [ ] `ompCommandParity` case-3 updated to `@smol`/`@default`/`@slow` in the same commit as the command-file sweep; ≥2-mentions assertion green.
- [ ] `tests/consistency/` suite green; wave-boundary `yarn test` green.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (role names + frontmatter must be final before prose references them).

## Interfaces

- Consumes: role vocabulary produced by TASK-001 (`@smol`/`@default`/`@slow`/`@vision`); `ompRole` field name from TASK-002.
- Produces: `(none)` — docs only.

---

## Discussion

(chưa có comment)

---
