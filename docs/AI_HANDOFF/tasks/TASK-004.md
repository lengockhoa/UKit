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

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-5
- EXECUTOR_SUBAGENT: feature-implementer
- Commit: `4088ff36 milestone: docs/commands sweep to native omp roles (@smol/@default/@slow)` (branch `handoff/task-004`)

### RED_OUTPUT (test-first, before sweep)

```
× omp command parity — additive delegation sites (TASK-005) > case 3: the model-tier contract (modelRoles) is stated in each of the 4 delegation-bearing files 3ms
   → handoff-create.md must mention at least two of @smol/@default/@slow, found: none: expected 0 to be greater than or equal to 2
FAIL tests/consistency/ompCommandParity.test.js — AssertionError at tests/consistency/ompCommandParity.test.js:121:9
Test Files  1 failed (1) | Tests  1 failed | 6 passed (7)
```

### Verification Output

`yarn test tests/consistency/` — post-sweep, after `yarn docs:render` regenerated templates/.omp/RULES.md, templates/CLAUDE.md, templates/AGENTS.md, root CLAUDE.md/AGENTS.md:

```
Test Files  10 failed | 21 passed (31)
Tests  10 failed | 313 passed | 4 skipped (327)
```
All 10 remaining failures are environmental worktree gaps (missing gitignored live mirrors: `.ukit/storage/config.json`, `.claude/agents/*.md`, `.claude/hooks`, `.claude/ukit/runtime`, `WORKLOG_ARCHIVE.md`, `docs/registry.json`); identical failures reproduce on a clean stash baseline (14 failed pre-change, incl. render drift that my re-render fixes). Targeted gate suites — ompCommandParity, ompAgentParity, instructionRender, contextDocsParity, ompDocsSync — all GREEN.

`grep -rn '@lite\|@code\|@smart' templates/ docs/ CLAUDE.md AGENTS.md | grep -v 'archive/' | grep -v 'compat\|alias'` — zero hits under `templates/` and root; remaining hits are historical/planning docs only (`docs/research/2026-08-22_omp-agent-parity.md`, `docs/AI_HANDOFF/{SPEC,PLAN,TASK-*}`, none under templates).

`yarn test` (full wave-boundary): `Test Files 26 failed | 166 passed (192); Tests 45 failed | 2754 passed | 5 skipped (2804)` — failures are the same environmental gitignored-file class flagged in the task brief; targeted suites are the real gate and are green.

### Skips recorded

- `docs/research/2026-08-22_omp-agent-parity.md`, `docs/AI_HANDOFF/{SPEC,PLAN,TASK-001,TASK-004}.md` — historical/planning records of the old binding; rewriting history would falsify the record.
- `tests/consistency/ompAgentParity.test.js` L140 — intentionally lists old roles to assert vision-analyst body references none of them (compat-alias guard context).
- `manifests/hostCapabilities.yaml`, `templates/.claude/ukit/index/unic-gateway.mjs`, `docs/CODE_MAP.md` — no `@lite`/`@code`/`@smart` role references found on inspection (notes are generic `modelRoles` wording).
- Root `CLAUDE.md`/`AGENTS.md` are gitignored generated artifacts — regenerated via `yarn docs:render` (native roles confirmed at CLAUDE.md L139); `templates/CLAUDE.md`/`templates/AGENTS.md` tracked copies updated.

### Status: PASS

### Note
RULES.md per-turn budget (<80 lines) forced the maintainer note to 3 lines; contract-map rows and compat-alias mention preserved. Rendered artifacts regenerated, not hand-edited.

---

## Reviewer Verdict

- VERDICT: approved
- REVIEWER_MODEL: claude-opus-5 (unic-smart — matches `handoff.reviewer.model`)
- EXECUTOR_MODEL: claude-sonnet-4-5 (differs — model-isolation contract satisfied)
- VERIFICATION_RERUN: PASS — `yarn test tests/consistency/` → 31 files / 455 tests, all green in main checkout (executor's 10 worktree env failures do not reproduce here); `yarn test` full suite → 192 files / 2937 tests, 0 failures; role grep → zero stale hits outside allowed contexts.

### FINDINGS

- critical: none.
- important: none.
- minor:
  1. `.claude/ukit/.ukit/backups/*.bak` snapshots still carry `@lite`/`@code`/`@smart` — machine-generated pre-update backups, correctly outside sweep scope; recorded here only so the next broad grep does not re-flag them.
  2. `templates/.omp/RULES.md` maintainer note now instructs editing compat aliases alongside tiers (smol↔lite, default↔code, slow↔smart) — accurate per TASK-001/002 compat-alias design.

### Notes

- Diff verified hunk-for-hunk: `templates/.omp/RULES.md` ≡ `templates/instructions/overlays/omp-rules.md`; `templates/CLAUDE.md` ≡ `templates/AGENTS.md` ≡ `templates/instructions/core.md` (same clause); `docs/UKIT_INTERNALS.md` ≡ `templates/docs/UKIT_INTERNALS.md` — render consistency holds, regenerated artifacts not hand-edited.
- Contract-map rows correct: `tiny-fix → @smol` · code-tier rows → `@default` · `review-release → @slow`. English tier names (lite/code/smart) correctly retained in CLAUDE/AGENTS contract-map prose — those are UKit tier names, not omp roles.
- `ompCommandParity.test.js` case-3 role list updated in the same commit as the 4 command files — ≥2-mentions invariant never broken mid-sweep; each delegation file now mentions all 3 native roles.
- Live mirrors confirm render propagated: `.omp/agents/*` bind `@smol`/`@default`/`@slow`/`@vision`; `.omp/RULES.md` and `.claude/commands/ukit/handoff-*.md` carry native roles. Root CLAUDE.md/AGENTS.md (gitignored) regenerated — zero stale hits.
- Skip reasons verified legitimate: `ompAgentParity.test.js` L140 is an intentional old-role negative guard; `docs/research/` + `docs/AI_HANDOFF/` hits are historical records.

NEXT_STATUS_FOR_INDEX: approved
