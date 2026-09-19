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
