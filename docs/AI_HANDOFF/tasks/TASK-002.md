# TASK-002 — DOC-002: cross-agent benchmark corpus spec + fixtures + structural test

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003, §7.3 (fixture schema), §10 benchmark edges; roadmap §4.4 (9 task kinds) + §5 Phase-0 exit gate
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Deliver the benchmark corpus as a spec/fixture deliverable: `tests/fixtures/doc-benchmark/` holding `corpus.yaml`, 4 host files, and ≥9 task files covering every roadmap §4.4 kind — plus `tests/benchmarks/docBenchmarkCorpus.test.js` validating structure and cross-referencing the documentation registry. Live host execution is deferred (every host records `status: untested`, which the roadmap's Phase-0 exit gate permits).

## Target Files

- `tests/fixtures/doc-benchmark/` (new dir) — `corpus.yaml` + `hosts/{claude-code,codex,opencode,omp}.yaml` + `tasks/BMK-01..BMK-09.yaml` (one per §4.4 kind; extras appended never renumbered)
- `tests/benchmarks/docBenchmarkCorpus.test.js` (new)

## Progress

## Test Cases (REQUIRED — TDD: write the test first, RED, then fixtures)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | corpus structure valid | `corpus.yaml` parses: `version`, `tasks[]` ≥9 files all present on disk, `hosts[]` = exactly the 4 hosts all present; each host file has `host, always_loaded[], skill_discovery, owner_delivery, hooks, status`; each task file has all §7.3 fields non-empty, `kind` ∈ `required_kinds` | real fixtures |
| 2 | happy (coverage) | all 9 required kinds covered | `trivial, impl-pattern, bug-index, security, docs-only, continuation, owner-conflict, handoff-slice, capability-degrade` each appear ≥1 in `tasks/BMK-*.yaml` | corpus index |
| 3 | edge (evidence rule) | host `status≠untested` requires `evidence` | a host file with `status: observed`/`tested` and empty/missing `evidence` → validation fails (synthetic case asserted against the validator fn; all real hosts stay `untested`) | validator fn + synthetic doc |
| 4 | edge (registry xref) | context-layer refs resolve | every `allowed_context_layers[]`/`required_rules[]` entry that names a doc path resolves to a `path` in `manifests/documentation.yaml` (consumes TASK-001 output); a dangling ref → fail | registry + fixtures |
| 5 | edge (malformed) | missing required task field rejected | synthetic task lacking `expected_first_files` or with empty `forbidden_behavior` where the kind requires one → validator reports field name | validator fn |
| 6 | edge (uniqueness) | BMK ids unique + stable | duplicate `id` across task files → fail; `required_kinds` in corpus.yaml is a superset of kinds actually present is fine, missing a used kind → fail | corpus index |

## Test Files

- `tests/benchmarks/docBenchmarkCorpus.test.js` (new)

## Verification Commands

```bash
yarn test tests/benchmarks/docBenchmarkCorpus.test.js
node -e "const y=require('yaml');const c=y.parse(require('fs').readFileSync('tests/fixtures/doc-benchmark/corpus.yaml','utf8'));console.log(c.tasks.length,'tasks',c.hosts.length,'hosts')"  # smoke
git status --porcelain     # only fixture + test files
```

(No lint/typecheck script exists in this repo — N/A.)

## Acceptance Criteria

- [ ] `tests/fixtures/doc-benchmark/` populated per SPEC §7.3: corpus index + 4 hosts + ≥9 task files covering ALL roadmap §4.4 kinds (trivial edit, one-file impl w/ pattern, BUG_INDEX bug, security change, docs-only, STATUS continuation, owner-rule conflict, handoff slice-read, missing-capability degrade).
- [ ] Host files carry the roadmap §4.1 capability facts (always-loaded entry, skill discovery mode, owner delivery) with `status: untested` — no `tested`/`observed` claim without evidence.
- [ ] Structural test green AND cross-references `manifests/documentation.yaml` for doc-path fields.
- [ ] Task content is generic/redacted — no private prompts, no secrets (roadmap §5 step 5).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (consumes `manifests/documentation.yaml` for the xref check)

## Interfaces

- Consumes: `manifests/documentation.yaml` (`entries[].path`), roadmap §4.1 host table + §4.4 corpus list.
- Produces: `tests/fixtures/doc-benchmark/**` (consumed by future DOC-101/202/301 cycles) + `tests/benchmarks/docBenchmarkCorpus.test.js`.

---

## Discussion

(chưa có comment)
