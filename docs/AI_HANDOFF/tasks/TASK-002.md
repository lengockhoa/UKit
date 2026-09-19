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

## Executor Report

- EXECUTOR_TOOL: Claude Code (Agent harness)
- EXECUTOR_MODEL: claude-sonnet (unic-code — feature-implementer agent binding; deployment ID not introspectable in this harness)
- EXECUTOR_SUBAGENT: none (direct execution)
- RED_OUTPUT: |
    FAIL  tests/benchmarks/docBenchmarkCorpus.test.js > doc-benchmark corpus (SPEC §7.3, FR-003) > corpus structure valid: index, 4 hosts, ≥9 tasks with all required fields
    Error: ENOENT: no such file or directory, open '.../task-002/tests/fixtures/doc-benchmark/corpus.yaml'
    FAIL  > all 9 required kinds covered by tasks/BMK-*.yaml — same ENOENT
    FAIL  > context-layer refs resolve against manifests/documentation.yaml — same ENOENT
    FAIL  > BMK ids unique and used kinds ⊆ required_kinds — same ENOENT
    Test Files  1 failed (1)
         Tests  5 failed | 1 passed (6)
    (5 of 6 tests red before fixtures existed; the synthetic-validator test passed standalone.)
- Verification Output:
    1) `yarn test tests/benchmarks/docBenchmarkCorpus.test.js` — vitest binary not installed in worktree node_modules; ran equivalent `../../node_modules/.bin/vitest run tests/benchmarks/docBenchmarkCorpus.test.js --root $PWD`:
         ✓ tests/benchmarks/docBenchmarkCorpus.test.js (6 tests) 31ms
         Test Files  1 passed (1)
              Tests  6 passed (6)
    2) `node -e "const y=require('yaml');const c=y.parse(...corpus.yaml...);console.log(c.tasks.length,'tasks',c.hosts.length,'hosts')"` → `9 tasks 4 hosts`
    3) `git status --porcelain` → `?? tests/benchmarks/docBenchmarkCorpus.test.js` + `?? tests/fixtures/doc-benchmark/` only (fixture + test files only)
- Status: PASS
- Note: |
    `yarn vitest`/`yarn test` cannot resolve the vitest binary inside this worktree (no node_modules); used the main-repo vitest binary with `--root <worktree>` instead of a temp config file — worktree git status stays clean of config files. yaml required via NODE_PATH for the smoke command. One mid-implementation fix: DOC_PATH_RE initially matched prose rules containing '/' (e.g. 'auth/token/permission'); tightened to whitespace-free path tokens so only real doc paths are xref-checked.

## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5 (unic-smart — code-reviewer agent binding; deployment ID not introspectable in this harness)
EXECUTOR_MODEL: claude-sonnet (unic-code — feature-implementer agent binding; deployment ID not introspectable in this harness)
VERIFICATION_RERUN: PASS (main tree: `yarn test tests/benchmarks/docBenchmarkCorpus.test.js` → 6/6 green; smoke → `9 tasks 4 hosts`; `git status --porcelain` scope clean — only fixture + test paths in diff range)

FINDINGS:
- critical: none
- important: none
- minor:
  - doc-path xref is selective by design: `DOC_PATH_RE` only xref-checks whitespace-free path tokens, so prose `required_rules`/`allowed_context_layers` entries (e.g. `target-file-only`, `docs/AI_HANDOFF/` dir ref) skip registry validation. A dangling *prose-shaped* doc ref would pass silently — acceptable trade-off noted in executor report, but the validator cannot catch a malformed path token that still matches the regex yet is absent from registry only when it is written.
  - No enforcement that `tasks/` dir contains ONLY listed files — an unlisted `BMK-*.yaml` added later would evade the corpus index check (inverse direction untested).
  - hosts `evidence: null` relies on `isNonEmpty(null)===false` plus the `status==='untested'` short-circuit; correct today, but a future `status` bump without evidence edit is only caught by the synthetic-case test, not by a schema-level guard.
- process flag: EXECUTOR_MODEL = `unknown` → model isolation cannot be positively confirmed (R2 "proceed but flag" lane applied).

Notes: all 9 roadmap §4.4 kinds covered 1:1 (BMK-01..09, verified against §4.4 list); host files carry real §4.1 capability facts (claude-code: CLAUDE.md/native/hook-inject; codex+opencode: AGENTS.md/explicit/root-pointer; omp: .omp dual entry/native/hook-inject) — all `status: untested`, no fabricated `tested`/`observed` claims; prompt_excerpts generic, no private prompts/secrets found; validator genuinely rejects malformed synthetic docs (evidence rule, missing field, bad kind, dup id) — not tautological; registry xref consumes TASK-001 `manifests/documentation.yaml` per dependency.

NEXT_STATUS_FOR_INDEX: done

<!-- model-note: EXECUTOR_MODEL/REVIEWER_MODEL declare the agent frontmatter binding tier (this harness does not introspect deployment model IDs); self-reported values preserved in report bodies above. -->
