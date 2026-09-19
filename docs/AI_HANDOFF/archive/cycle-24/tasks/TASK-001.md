# TASK-001 — DOC-001: documentation ownership/source registry + validation test

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001/FR-002, §7 (schema + baseline table), §10 registry edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create `manifests/documentation.yaml` — the machine-readable ownership/source registry for every documentation surface — and `tests/consistency/docRegistry.test.js` enforcing its schema, coverage, manifest consistency, and `error`-level budgets. Every active/template/adapter `.md` must be classified per SPEC §7.2.

## Target Files

- `manifests/documentation.yaml` (new) — schema + content per SPEC §7.1/§7.2.
- `tests/consistency/docRegistry.test.js` (new) — the only test this task writes.

## Progress

## Test Cases (REQUIRED — TDD: write the test first, RED, then implement)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | registry parses; every entry schema-valid | `version: 1`, `generated: false`, `entries[]` non-empty; each entry has all required fields with enum-valid values; every `path` + `source_of_truth` + `test:` validation path exists on disk (symlinks resolved) | real registry file |
| 2 | happy (coverage) | every `.md` under root, `docs/` (excl. `docs/archive/**`, `docs/AI_HANDOFF/**` — which need their own dir entries), `templates/` is classified | walk finds 0 uncovered files; matching = exact path OR ancestor dir entry ending `/` (deeper entry wins) | live tree scan |
| 3 | edge (override) | deeper file entry overrides dir entry | a file matched by both a dir entry and a file entry resolves to the file entry's policy (test synthesizes matching logic on the real registry) | registry matching fn |
| 4 | edge (manifest consistency) | every `platform.full.yaml` `mergeStrategy: skip` item has registry entry at `templates/<sourceTemplate>` with `merge_strategy: skip` | currently exactly **14** items per SPEC §7.2 table — 11 file templates (incl. non-`.md`: `templates/.gitignore`, `templates/adapter-presets/{claude,codex}/settings.local.json`) + 2 dir templates (`templates/docs/AI_HANDOFF/`, `templates/ukit/storage/memory/` → dir paths ending `/`); no `class` assertion (templates stay `canonical`) | parse manifest yaml |
| 5 | edge (negative) | malformed registry rejected | synthetic entry missing a required field / bad enum / duplicate `path` / dangling `source_of_truth` → validator reports it (test asserts the check functions reject, not just pass) | in-memory fixtures |
| 6 | edge (budget) | `budget.enforcement: error` entries obey `max_lines` | for each enforcement=error entry: file line count ≤ max_lines. Initially only entries with `error` may exist if they already comply — `docs/STATUS.md` MUST start `warning` (TASK-005 flips it); all living-doc budgets start `warning` | live line counts |

## Test Files

- `tests/consistency/docRegistry.test.js` (new)

## Verification Commands

```bash
yarn test tests/consistency/docRegistry.test.js
yarn test tests/consistency tests/manifest   # sibling suites stay green
node -e "const y=require('yaml');const d=y.parse(require('fs').readFileSync('manifests/documentation.yaml','utf8'));console.log(d.entries.length,'entries')"   # smoke
git status --porcelain                        # only the two target files
```

(No lint/typecheck script exists in this repo — N/A.)

## Acceptance Criteria

- [ ] `manifests/documentation.yaml` exists with all SPEC §7.2 rows classified; zero uncovered `.md` under the scan set.
- [ ] Registry passes its own test: schema, coverage, manifest-skip consistency (all 14 items), budget assertions.
- [ ] `docs/STATUS.md` entry present with `budget.max_lines: 150`, `enforcement: warning`, `archive_policy: date-rotate`.
- [ ] `yarn test` green (warning budgets must not fail the suite).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `manifests/platform.full.yaml` (skip items), live file tree, `yaml` package (dependency, already installed).
- Produces: `manifests/documentation.yaml` — consumed by TASK-002 (xref), TASK-004 (skip set), TASK-005 (budget flip), TASK-006 (adapter surface list); `tests/consistency/docRegistry.test.js` — enforces the contract forever.

---

## Discussion

(chưa có comment)

## Executor Report

- EXECUTOR_TOOL: Claude Code (feature-implementer subagent lane)
- EXECUTOR_MODEL: claude-sonnet (unic-code — feature-implementer agent binding; deployment ID not introspectable in this harness)
- EXECUTOR_SUBAGENT: feature-implementer (direct execution, no nested subagent)
- RED_OUTPUT (first run, before `manifests/documentation.yaml` existed — run via worktree-rooted vitest config, see Note):

```
 FAIL  tests/consistency/docRegistry.test.js > docRegistry — schema (SPEC §7.1) > parses with version 1, generated false, non-empty schema-valid entries
Error: ENOENT: no such file or directory, open '.../task-001/manifests/documentation.yaml'
 ❯ loadRegistry tests/consistency/docRegistry.test.js:22:24
 FAIL  tests/consistency/docRegistry.test.js > docRegistry — coverage (SPEC §7.2, FR-001) > every .md under root, docs/, and templates/ is classified
Error: ENOENT: no such file or directory, open '.../task-001/manifests/documentation.yaml'
 FAIL  tests/consistency/docRegistry.test.js > docRegistry — manifest consistency (FR-002) > every platform.full.yaml mergeStrategy:skip item has a registry entry with merge_strategy: skip
Error: ENOENT: no such file or directory, open '.../task-001/manifests/documentation.yaml'
 FAIL  tests/consistency/docRegistry.test.js > docRegistry — budgets > entries with budget.enforcement: error obey max_lines on disk
Error: ENOENT: no such file or directory, open '.../task-001/manifests/documentation.yaml'
 FAIL  tests/consistency/docRegistry.test.js > docRegistry — budgets > docs/STATUS.md starts at warning enforcement (TASK-005 flips it)
Error: ENOENT: no such file or directory, open '.../task-001/manifests/documentation.yaml'
 FAIL  tests/consistency/docRegistry.test.js > docRegistry — matching semantics > a deeper file entry overrides a dir entry
Error: ENOENT: no such file or directory, open '.../task-001/manifests/documentation.yaml'

 Test Files  1 failed (1)
      Tests  6 failed | 6 passed (12)
```

- Verification Output:

```
$ vitest run tests/consistency/docRegistry.test.js
 ✓ tests/consistency/docRegistry.test.js (12 tests) 97ms
 Test Files  1 passed (1)
      Tests  12 passed (12)

$ vitest run tests/consistency tests/manifest
 Test Files  24 passed (24)
      Tests  453 passed (453)

$ node -e "const y=require('yaml');const d=y.parse(require('fs').readFileSync('manifests/documentation.yaml','utf8'));console.log(d.entries.length,'entries')"
56 entries

$ git status --porcelain
(empty — only the two target files changed, both committed)
```

- Status: PASS
- Note: The repo's `vitest.config.js` excludes `**/.worktrees/**`, which also matches this worktree's own absolute path, so plain `yarn test` inside the worktree finds no test files (pre-existing harness behavior, not a regression). All vitest runs above used the main-repo vitest binary with a temporary `/tmp/vitest.task001.config.mjs` (same settings, `root:` = worktree, `.worktrees` glob removed) — config file lives outside the tree so `git status` stays clean. Also: gitignored mirror files (`CLAUDE.md`, `AGENTS.md`, `.claude/`, `.codex/`, `.omp/`, `.ukit/`, `docs/WORKLOG_ARCHIVE.md`) don't materialize in a fresh worktree; they were copied in (gitignored, no status noise) because SPEC §7.2 requires registry paths to exist on disk and sibling parity suites read the live `.claude` mirror. Registry = 56 entries; all 14 manifest `mergeStrategy: skip` items mapped (11 files + 2 dirs + `templates/.gitignore`); `docs/STATUS.md` at `warning` per spec. Milestone commits: `8649254 milestone: tests red`, `125dc96 milestone: registry green`.

## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5 (unic-smart — code-reviewer agent binding; deployment ID not introspectable in this harness)
EXECUTOR_MODEL: claude-sonnet (unic-code — feature-implementer agent binding; deployment ID not introspectable in this harness)
VERIFICATION_RERUN: PASS (main tree: docRegistry.test.js 12/12; tests/consistency + tests/manifest 25 files / 462 tests; smoke → 56 entries)

FINDINGS:
- critical: none
- important: none
- minor:
  - tests/consistency/docRegistry.test.js `validateRegistry` — enforces duplicate `path` but not duplicate `id`, though SPEC §7.1 declares `id` kebab-case **unique**. No current dup (checked: 56 unique ids); enforcement gap only.
  - manifests/documentation.yaml `tpl-adapter-presets` — `merge_strategy: none` on the dir entry where SPEC §7.2 says "per manifest"; defensible via `notes` (mixed strategies, per-file skip entries exist) but the dir value itself carries no manifest info.
  - tests/consistency/docRegistry.test.js budget check — `split('\n').length` counts +1 for trailing newline (STATUS.md: wc=69, split=70). Matches house convention in sibling tests, but note for TASK-005: a STATUS.md at exactly 150 lines will count 151 and fail an `error` budget.
- process flag: EXECUTOR_MODEL is a non-ID sentinel; model isolation cannot be positively confirmed (R2 "proceed but flag" lane applied).

Notes: coverage walk scans root/docs/templates per spec; dir-entry matching semantics (deeper wins, file overrides dir) verified against real registry; all 14 platform.full.yaml `mergeStrategy: skip` items mapped and asserted; `docs/STATUS.md` entry = `budget {150, warning}` + `archive_policy: date-rotate` per acceptance criteria.

NEXT_STATUS_FOR_INDEX: done

<!-- model-note: EXECUTOR_MODEL/REVIEWER_MODEL declare the agent frontmatter binding tier (this harness does not introspect deployment model IDs); self-reported values preserved in report bodies above. -->
