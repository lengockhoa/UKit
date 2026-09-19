# TASK-002 — DOC-107: refactor root README for user-first navigation (+ wave-1 registry batch)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (wave 1)
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-016, FR-017, FR-019, §9.3, §9.4, §11 (rootReadme row)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Rewrite `README.md` as a user-first onboarding doc per SPEC §9.3 outline: install path prominent, stale `v1.3.1` runtime prose removed, maintainer internals linked not duplicated, context-budget detail moved to `docs/CONTEXT_BUDGET.md`. Also performs ALL wave-1 `manifests/documentation.yaml` edits (batched to prevent same-wave file conflicts).

## Target Files

- `README.md` — full rewrite per SPEC §9.3 outline (~150 lines). Keep: intro paragraph, `ukit install` workflow, PROJECT_IMPORTANT.md section (tightened), supported-tools table, maintainer/dev links. Remove: `## UKit v1.3.1 Runtime` + its `UKit v1.3.1 keeps…` subsections (~40 lines stale prose), `## Retuning The Context Budget` (moved), duplicated maintainer-command detail (keep the list, drop restated behavior).
- `docs/CONTEXT_BUDGET.md` — NEW repo doc: one-line provenance header + the `## Retuning The Context Budget` body moved VERBATIM from current README.md (heading + 3-key table + derived-keys list + model-window table).
- `manifests/documentation.yaml` — ALL wave-1 registry edits: (a) `root-readme` entry `notes` → `user-first refactor shipped DOC-107 (2026-09-19)` and `validation` → `[manual, test:tests/consistency/rootReadme.test.js]`; (b) new entry `docs-context-budget` — `path: docs/CONTEXT_BUDGET.md`, `class: canonical`, `audience: [maintainer]`, `owner: product`, `source_of_truth: docs/CONTEXT_BUDGET.md`, `merge_strategy: none`, `load_policy: on-demand`, `validation: [manual]`, `archive_policy: never`, `notes: moved from README.md DOC-107`; (c) `docs-project-important-spec` entry — `archive_policy` → `replace-with-snapshot`, `notes` → `archived DOC-106 → docs/archive/specs/; live file is compact decision record`.
- `tests/consistency/rootReadme.test.js` — NEW; cases below.

## Progress

(append milestone entries per RULES.md)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `README.md carries zero vX.Y.Z literals` | `/v\d+\.\d+\.\d+/` finds no match | rewritten README on disk |
| 2 | happy | `install path is prominent` | first `ukit install` occurrence at line ≤60 AND `npm install -g @ngockhoale/ukit` present before it | rewritten README |
| 3 | edge — links | `every relative .md link in README.md resolves` | all `](xxx.md)` / `](docs/…)` targets exist on disk | rewritten README |
| 4 | edge — moved content | `docs/CONTEXT_BUDGET.md exists with the moved section and README links it` | file contains `Retuning The Context Budget` + `hardCapTokens` + `autoCompactWindowRatio`; README contains a `docs/CONTEXT_BUDGET.md` link | both files on disk |
| 5 | edge — no duplication | `maintainer internals are linked, not duplicated` | README does NOT contain the strings `tokenThreshold`, `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, or `UKit v` anywhere | rewritten README |

## Test Files

- `tests/consistency/rootReadme.test.js` — all cases above.
- `tests/consistency/docRegistry.test.js` — must stay green after registry edits (run, not modified).

## Verification Commands

```bash
yarn test tests/consistency/rootReadme.test.js
yarn test tests/consistency/docRegistry.test.js tests/consistency/staleVersionProse.test.js
wc -l README.md docs/CONTEXT_BUDGET.md
grep -n "ukit install" README.md | head -3
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] `manifests/documentation.yaml` validates (`docRegistry.test.js` green); all three planned edits applied and no other wave-1 task needed registry edits.
- [ ] `README.md` ≤ ~180 lines, user-first outline per SPEC §9.3.
- [ ] No stale version literals; internals linked not duplicated.
- [ ] No regression in related suites; `docs/WORKLOG.md`, `docs/MEMORY.md`, `docs/PROJECT_IMPORTANT_SPEC.md`, `docs/archive/**` untouched (other wave-1 tasks own them).

## Dependencies

- (none) — DOC-001 done in C24.

## Interfaces

- Consumes: `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` §5 Phase-5 step 5 (README refactor intent); SPEC §9.3/§9.4 outlines — read-only.
- Produces: `docs/CONTEXT_BUDGET.md` (repo doc, referenced by rewritten `README.md` link); registry entries `root-readme`, `docs-context-budget`, `docs-project-important-spec` (updated fields, consumed by `docRegistry.test.js` and future DOC-203 validator).

---

## Discussion

(chưa có comment)

---

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet (unic-code — feature-implementer agent binding; deployment ID not introspectable in this harness)
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT:
```
 Test Files  1 failed (1)
      Tests  4 failed | 1 passed (5)
× README.md carries zero vX.Y.Z literals — matched v1.3.1 literals in pre-rewrite README
× install path is prominent — expected (npm install -g before first `ukit install` within line ≤60) failed on old layout
× docs/CONTEXT_BUDGET.md exists with the moved section and README links it — file did not exist
× maintainer internals are linked, not duplicated — README contained `tokenThreshold`/`CLAUDE_CODE_AUTO_COMPACT_WINDOW`/`UKit v`
(tests/consistency/rootReadme.test.js:57:25 — vitest v2.1.9, run via ../../node_modules/.bin/vitest --root $PWD)
```
Verification Output:
```
$ ../../node_modules/.bin/vitest run tests/consistency/rootReadme.test.js --root $PWD   # = yarn test tests/consistency/rootReadme.test.js (worktree has no node_modules)
✓ tests/consistency/rootReadme.test.js (5 tests) 2ms
 Test Files  1 passed (1) — Tests 5 passed (5)

$ ../../node_modules/.bin/vitest run tests/consistency/docRegistry.test.js tests/consistency/staleVersionProse.test.js --root $PWD
✓ tests/consistency/docRegistry.test.js (12 tests) 98ms
✓ tests/consistency/staleVersionProse.test.js (9 tests) 107ms
 Test Files  2 passed (2) — Tests 21 passed (21)

$ wc -l README.md docs/CONTEXT_BUDGET.md
     115 README.md
      33 docs/CONTEXT_BUDGET.md
     148 total

$ grep -n "ukit install" README.md | head -3
16:   ukit install
19:The same `ukit install` command handles both first-time setup and refreshes. ...
23:For normal team usage, `ukit install` is the only UKit command anyone should need to remember:
```
Status: PASS
Note: worktree has no node_modules/gitignored mirrors — vitest run via `../../node_modules/.bin/vitest --root $PWD`; docRegistry's on-disk checks for gitignored files (CLAUDE.md, AGENTS.md, .codex/README.md, .omp/, .ukit/README.md, docs/WORKLOG_ARCHIVE.md) were verified by copying those ignored files in from the main checkout (same commit content) — registry itself validated clean. README = 115 lines, zero vX.Y.Z literals, install at line 16, all .md links resolve.

---

## Reviewer Verdict

- REVIEWER_TOOL: claude-code
- REVIEWER_MODEL: claude-opus (unic-smart — `.claude/agents/code-reviewer.md` binding; differs from EXECUTOR_MODEL claude-sonnet → model check PASS)
- Verdict: `approved`

### Fresh verification output (re-run on main tree, commit 84157a0)

```
$ yarn test tests/consistency/rootReadme.test.js
✓ tests/consistency/rootReadme.test.js (5 tests) — 5 passed (5)

$ yarn test tests/consistency/docRegistry.test.js tests/consistency/staleVersionProse.test.js
✓ tests/consistency/docRegistry.test.js (12 tests)
✓ tests/consistency/staleVersionProse.test.js (9 tests)
Test Files 2 passed (2) — Tests 21 passed (21)

$ wc -l README.md docs/CONTEXT_BUDGET.md
     115 README.md
      33 docs/CONTEXT_BUDGET.md
     148 total

$ grep -n "ukit install" README.md | head -3
16:   ukit install
19:The same `ukit install` command handles both first-time setup and refreshes. ...
23:For normal team usage, `ukit install` is the only UKit command anyone should need to remember:

Extra checks (reviewer-added):
- liveStateDocs.test.js (added in same wave commit): 6 passed (6)
- grep -cE 'v[0-9]+\.[0-9]+\.[0-9]+' README.md → 0
- verbatim-move check: old README `## Retuning The Context Budget` body vs docs/CONTEXT_BUDGET.md → diff empty except one trailing blank line → VERBATIM MATCH
- README heading order matches SPEC §9.3 outline exactly: Install → After install → What ukit install creates → PROJECT_IMPORTANT.md → Shared runtime → Supported tools → Maintainer docs → Development
- registry: all 3 planned edits verified in place (root-readme validation+notes; docs-context-budget new entry with all spec'd fields; docs-project-important-spec archive_policy=replace-with-snapshot + DOC-106 note); docs/archive/specs/PROJECT_IMPORTANT_SPEC.md exists, so the note is factually correct
- out-of-scope files: docs/PROJECT_IMPORTANT_SPEC.md + docs/archive/** untouched in 84157a0; docs/WORKLOG.md + docs/MEMORY.md touched but owned by TASK-001 in the same declared wave commit — consistent
```

### Findings

None. No P0–P3 issues found. Notes (non-blocking, informational):

- Sections removed without relocation ("Installer Behavior", "Working Style After Install", "Upstream Skill Alignment") are not in the SPEC §9.3 outline — removal is per spec, and equivalent maintainer guidance lives in `CLAUDE.md` / linked docs. Not a defect.
- The `.md` link-resolution test only covers `.md` targets and skips `http(s)`/`mailto:`; currently the README has exactly 3 relative `.md` links and all resolve. Adequate for this doc's current shape.

Status: PASS — eligible for `done`.
