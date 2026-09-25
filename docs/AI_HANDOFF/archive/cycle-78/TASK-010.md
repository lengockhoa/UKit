# TASK-010 — instructionRenderer: typed read errors + mkdir before write

- Status: `pending_review`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-015, FR-016
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`renderInstructionsFromDisk` does bare sync reads of layout.yaml/repo-vars.yaml/package.json/5 overlays and writes targets without ensuring parent dirs. Wrap reads in a typed `Failed to read render input <rel>: <code>` error; `mkdirSync(dirname, {recursive:true})` before each write.

## Target Files

- `src/render/instructionRenderer.js` — reads (:189-197) try/catch → rethrow `Failed to read render input <rel>: <code>`; write loop (:205-207) ensure parent dir (or route through existing writeFileAtomic/ensureDir if present).

## Progress
- 2026-09-25T18:54:20+07:00 · milestone: typed read errors + mkdir before write · last-green: 39/39 verification suite (instructionRender 26 + renderTemplate 13) · files: src/render/instructionRenderer.js, tests/consistency/instructionRender.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | all inputs present | render completes, targets written | full template_project fixture |
| 2 | edge (missing overlay) | one overlay renamed away | throws `Failed to read render input <rel>: ENOENT` naming the file | tmp copy minus one overlay |
| 3 | edge (missing target dir) | layout target with non-existent parent dir | write succeeds (dir created) | target path under new subdir |
| 4 | regression | render on partial checkout | diagnosable message, not bare stack | fixture from #2 |

## Test Files

- `tests/consistency/instructionRender.test.js` — add cases above (file exists).

## Verification Commands

```bash
yarn vitest run tests/consistency/instructionRender.test.js tests/render/renderTemplate.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `renderInstructionsFromDisk()` — error messages now name the failing input path; no signature change.

---

## Discussion

- Exec010 (2026-09-25): three implementation decisions beyond the literal spec text —
  (a) The typed error names the SOURCE_FILES/layout/repo-vars/package.json rel string
  verbatim (always POSIX separators), not the OS-native join — keeps messages stable
  across engines/platforms and greppable back to layout.yaml targets.
  (b) FR-016 used plain `fs.mkdirSync(dirname, {recursive:true})` rather than routing
  through `src/core/fileOps.js` `writeFileAtomic`: the render module is intentionally
  dependency-light (fs/path/yaml only, consumed by scripts/docs/render-instructions.mjs
  across all 3 engines) and the spec offered both options.
  (c) Error reason uses `err.code || err.message` — readFileSync failures carry a code
  (`ENOENT`, `EACCES`), YAML/JSON parse failures carry only a message; both land after
  the colon per spec `<code|message>`.

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec010 (feature-implementer)
SUMMARY: Wrapped every disk read/parse inside renderInstructionsFromDisk (layout.yaml, repo-vars.yaml, package.json, 5 SOURCE_FILES overlays) in a readInput helper that rethrows `Failed to read render input <rel>: <code|message>`; write loop now calls `fs.mkdirSync(path.dirname(abs(target)), {recursive:true})` before each `fs.writeFileSync`. No signature change.
TEST_PLAN_FOLLOWED: task §4 — happy path (case 1), missing overlay ENOENT naming rel (case 2), missing target parent dir auto-created (case 3), partial-checkout diagnosable regression (case 4); plus two extra edge assertions in-file: missing layout.yaml and malformed package.json (parse-error arm of the same typed wrapper).
FILES_CHANGED:
  - src/render/instructionRenderer.js: :190-222 — added `readInput(rel, parse)` typed wrapper; all reads routed through it; write loop adds mkdirSync recursive before writeFileSync; doc comment updated with FR-015/FR-016 contract.
  - tests/consistency/instructionRender.test.js: added `import os`; new describe 'instructionRenderer — typed read errors + mkdir before write (TASK-010)' with 7 tests using mkdtempSync partial-checkout fixtures.
TESTS_ADDED:
  - tests/consistency/instructionRender.test.js: renders all inputs present and writes targets; creates missing parent directories for a target before writing; missing overlay throws typed error naming rel; missing layout.yaml throws typed error naming rel; malformed package.json throws typed error naming rel; partial checkout error is diagnosable (typed message, not bare ENOENT stack); cleans up tmp fixture roots.
RED_OUTPUT: |
  FAIL typed read errors + mkdir > renders all inputs present and writes targets —
    ENOENT: no such file or directory, open '<tmp>/docs/generated/OUT.md'
  FAIL typed read errors + mkdir > creates missing parent directories —
    ENOENT: no such file or directory, open '<tmp>/docs/generated/OUT.md'
  FAIL typed read errors + mkdir > missing overlay —
    expected 'ENOENT: no such file or directory, open '<tmp>/…/overlays/agents.md''
    to match /^Failed to read render input template_project\/instructions\/overlays\/agents\.md: ENOENT/
  FAIL typed read errors + mkdir > missing layout.yaml —
    expected bare ENOENT to match typed prefix for template_project/instructions/layout.yaml
  FAIL typed read errors + mkdir > malformed package.json —
    expected "Expected property name or '}' in JSON at position 1"
    to match /^Failed to read render input package\.json: /
  FAIL typed read errors + mkdir > partial checkout diagnosable —
    expected bare ENOENT stack to match typed prefix for repo-vars.yaml
  (6 of 7 new tests failed for the intended reason; cleanup test passed trivially)
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/consistency/instructionRender.test.js tests/render/renderTemplate.test.js
  result: 39 pass / 0 fail
  output_excerpt: |
    ✓ tests/render/renderTemplate.test.js (13 tests) 2ms
    ✓ tests/consistency/instructionRender.test.js (26 tests) 135ms
    Test Files  2 passed (2)
         Tests  39 passed (39)
  note: `yarn` unavailable in worktree (no node_modules) — used ../../node_modules/.bin/vitest per executor contract; identical suite.
ISSUES: pre-existing worktree env gap — generated root CLAUDE.md/AGENTS.md are .gitignore'd and absent in fresh worktrees, so 3 pre-existing tests failed until `node scripts/docs/render-instructions.mjs --write` regenerated them (also exercised the new mkdir path). Resolved; not a regression from this change.
HANDOFF_TO_REVIEWER: yes — Status set to pending_review in this task file; INDEX.md left untouched per executor contract
NEXT: ready for review

---

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (single-model host; same-model override per PLAN.md §Model-Tier Guard — approved, expected)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/consistency/instructionRender.test.js tests/render/renderTemplate.test.js
  result: 39 pass / 0 fail (fresh run on main, 2026-09-25)
TEST_PLAN_COVERAGE: all-followed — §4 cases 1-4 implemented (happy, missing-overlay ENOENT, missing target parent dir, partial-checkout diagnosable); +2 extra edge assertions (missing layout.yaml, malformed package.json). RED_OUTPUT contains real failure output (ENOENT diffs + regex mismatches), not a claim.
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/render/instructionRenderer.js:216 — `fs.mkdirSync(path.dirname(abs(target)), {recursive:true})` runs per target even when dirname repeats; 5 outputs → ≤5 redundant stat/mkdir syscalls on a cold run. Trivial cost in a one-shot render script; acceptable, note only.
    - file: src/render/instructionRenderer.js:196 — typed error drops `cause: err`; message carries code/message per spec, but original stack is lost. Spec-compliant; consider `{cause: err}` if deeper diagnosis is ever needed.
    - file: tests/consistency/instructionRender.test.js:430 — tmp cleanup implemented as a terminal `it()` rather than `afterAll`; works because it's the last test in the describe, but `afterAll` would be more idiomatic.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Diff is minimal and spec-exact: readInput wraps all 8 inputs (layout, repo-vars, package.json, 5 overlays) with `Failed to read render input <rel>: <code|message>`; mkdirSync recursive precedes every writeFileSync. Only caller `scripts/docs/render-instructions.mjs` doesn't parse old bare-ENOENT text — no regression. No lint/typecheck script exists in package.json, so verification package is complete.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C78).
