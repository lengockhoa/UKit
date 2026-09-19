# TASK-006 — DOC-103: migrate parity tests to semantic/generated checks

- Status: `approved_minor`
- Size: `M`
- Owner: `-`
- Reviewer: `unic-smart (reviewer)`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (wave 3)
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-008, FR-009, §11 (semantic parity + mutations rows)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Replace `tests/consistency/contextDocsParity.test.js` byte-identity section comparison with semantic checks driven by the renderer + rule IDs: generated-file equality, per-artifact rule coverage, overlay allowlists, forbidden repo-only content — plus mutation tests proving missing/duplicate critical rules fail for the intended reason.

## Target Files

- `tests/consistency/contextDocsParity.test.js` — REWRITE per SPEC FR-008: (a) `checkRenderedInstructions({repoRoot})` returns `[]` (rendered == disk); (b) for every rendered artifact, every rule ID whose `marker_in` includes that artifact occurs exactly once inside `<!-- RULE… -->` markers (in-memory render from `renderInstructionsFromDisk({write:false})` — not just disk bytes); (c) AGENTS-only sections = exactly the heading set of `templates/instructions/overlays/agents.md` and CLAUDE-only = heading set of `overlays/claude.md` (assert the overlay sets match today's `{Session Start — OpenCode, Project Owner Instructions — Codex and OpenCode}` / `{}` and that rendered AGENTS contains them while rendered CLAUDE does not); (d) forbidden repo-only content: `Release Policy` absent from both rendered template outputs; (e) KEEP the still-valid describes: version interpolation (`## UKit v{{ukit.version}} Shared Runtime`, no literal version), manifest `variables` parity between `root-claude-md`/`root-agents-md`, AGENTS owner-instructions verbatim `SPEC_SECTION` block. REMOVE: per-section byte-identity loop + `CLAUDE_ONLY`/`AGENTS_ONLY` allowlist objects (superseded by overlay-source checks).
- `tests/consistency/instructionRender.test.js` — APPEND mutation describe per SPEC FR-009: (i) delete one critical marker from in-memory rendered `templates/AGENTS.md` → coverage report names that ID missing; (ii) duplicate a marker → report names it duplicate; (iii) drop a section reference from layout → `renderAll` unreferenced-section error; (iv) insert `## Release Policy` text into a template output spec → forbidden-content check fails. (Helpers for (i)/(ii) may live in the test file — e.g. a `ruleCoverage(content)` local function counting marker occurrences per ID.)

Explicitly NOT touched: `templates/**`, `src/**`, `manifests/**`, `docs/**` — this task is tests-only.

## Progress

(append milestone entries per RULES.md)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `rendered artifacts byte-equal disk and every applicable rule ID occurs exactly once per artifact` | coverage map has zero missing/duplicate across all five rendered targets | committed generated state |
| 2 | happy | `overlay allowlists exactly define host-only sections` | rendered AGENTS has the two overlay sections; rendered CLAUDE lacks them; overlay heading sets match constants | committed sources |
| 3 | edge — missing rule | `coverage checker flags a deleted critical marker` | removing `<!-- RULE: EXEC-01 -->` from in-memory AGENTS → report lists `EXEC-01` missing | synthetic mutation of rendered string |
| 4 | edge — duplicate rule | `coverage checker flags a duplicated marker` | appending a second `<!-- RULE: IDX-02 -->` → report lists `IDX-02` duplicate | synthetic mutation |
| 5 | edge — dropped section | `layout missing a core heading → renderAll throws` | error names the dropped heading | synthetic layout object |
| 6 | edge — repo leak | `Release Policy inside a template output → forbidden-content check fails` | synthetic template output containing the heading is rejected | synthetic mutation |

## Test Files

- `tests/consistency/contextDocsParity.test.js` — rewritten.
- `tests/consistency/instructionRender.test.js` — mutation describe appended.

## Verification Commands

```bash
yarn test tests/consistency/contextDocsParity.test.js tests/consistency/instructionRender.test.js
yarn test tests/consistency/instructionRules.test.js tests/consistency/ompContextLayer.test.js tests/consistency/staleVersionProse.test.js
node scripts/docs/render-instructions.mjs --check
grep -c "byte-identical\|CLAUDE_ONLY\|AGENTS_ONLY" tests/consistency/contextDocsParity.test.js || true
```

## Acceptance Criteria

- [ ] All §Test Cases PASS; old byte-identity machinery gone (`grep` returns 0 hits for `CLAUDE_ONLY`/`AGENTS_ONLY` — note: a comment explaining the overlay-source replacement is fine).
- [ ] Kept describes (version interpolation, variables parity, owner-instructions verbatim) still present and green.
- [ ] Each mutation test demonstrably fails for the INTENDED reason (assert on the report/error content, not just "throws").
- [ ] `--check` still exits 0.
- [ ] No regression; full `yarn test` at wave boundary.

## Dependencies

- TASK-005 (renderer + generated outputs + `instructionRender.test.js` must exist — this task rewrites parity on top of them).

## Interfaces

- Consumes: `renderInstructionsFromDisk({repoRoot, write:false})`, `checkRenderedInstructions({repoRoot})`, `parseSections` from `src/render/instructionRenderer.js`; `manifests/instructionRules.yaml` `rules[].id`/`marker_in`/`kind`; overlay files under `templates/instructions/overlays/`.
- Produces: semantic parity contract — the safety net TASK-007 relies on (critical-rule coverage + drift detection must be green BEFORE `core.md` is shrunk).

---

## Discussion

(chưa có comment)

---

## Executor Report

EXECUTOR_MODEL: `claude-sonnet (unic-code — feature-implementer agent binding; deployment ID not introspectable in this harness)`

### Environment notes

- Worktree had NO `node_modules` → symlinked `node_modules -> ../../node_modules`.
- Gitignored files absent in worktree were copied/generated from the main checkout, as TASK-005 did:
  - `templates/instructions/overlays/agents.md` + `claude.md` — **these are ignored by `templates/.gitignore` rules `AGENTS.md`/`CLAUDE.md` (lines 57-58) which match at any depth**, so TASK-005's committed overlay sources never reached this branch. Copied from main. Out-of-scope gap (templates/** excluded from TASK-006) — flagged for the reviewer: the gitignore patterns need `templates/AGENTS.md`-style root-anchoring or a `!overlays/` negation in a follow-up task.
  - `.ukit/`, `.claude/`, `.codex/` copied from main (needed by `ompContextLayer.test.js` reading `.ukit/storage/config.json`).
  - Root `CLAUDE.md`/`AGENTS.md` generated via `node scripts/docs/render-instructions.mjs --write`.

### TDD — RED (step 1, actual failing output)

New `contextDocsParity.test.js` run before the generated outputs existed (worktree pre-state: root `CLAUDE.md`/`AGENTS.md` absent, overlay sources absent). First run — 9 failed, 8 passed:

```
 FAIL  tests/consistency/contextDocsParity.test.js > rendered instruction artifacts match the committed files (FR-008a) > checkRenderedInstructions reports zero drift against disk
Error: ENOENT: no such file or directory, open '.../task-006/templates/instructions/overlays/claude.md'
  ❯ Module.renderInstructionsFromDisk src/render/instructionRenderer.js:198:28
 FAIL  ... > repo-only content never leaks into template outputs (FR-008d) > Release Policy is absent ...
Error: ENOENT ... overlays/claude.md
 FAIL  ... > marker placement stays inside <!-- RULE… --> comments
Error: ENOENT ... overlays/claude.md
 Test Files  1 failed (1)
      Tests  9 failed | 8 passed (17)
```

After restoring sources, two further RED iterations on my own new assertions (then fixed):
- `no rule ID appears outside a marker comment` → `AssertionError: expected 0 to be greater than 0` (sanity check ran against marker-free `templates/.omp/RULES.md`; scoped to marker-bearing targets).
- `dropping a section reference → renderAll throws` → threw `'output CLAUDE.md: unresolved template variable {{ukit.version}}'` instead (heading still referenced by 4 other outputs; mutation now removes it from EVERY output spec, giving the intended `## section 'Compact Instructions' referenced by zero outputs` error).

### GREEN (step 2)

```
 ✓ tests/consistency/contextDocsParity.test.js (17 tests) 62ms
 ✓ tests/consistency/instructionRender.test.js (12 tests) 66ms
 Test Files  2 passed (2)
      Tests  29 passed (29)
```

### §Verification Commands — full output

1. `yarn test tests/consistency/contextDocsParity.test.js tests/consistency/instructionRender.test.js`
   → 2 files passed, 29 tests passed (output above).
2. `yarn test tests/consistency/instructionRules.test.js tests/consistency/ompContextLayer.test.js tests/consistency/staleVersionProse.test.js`
   ```
   ✓ tests/consistency/ompContextLayer.test.js (16 tests)
   ✓ tests/consistency/instructionRules.test.js (8 tests)
   ✓ tests/consistency/staleVersionProse.test.js (9 tests)
   Test Files  3 passed (3) — Tests 33 passed (33)
   ```
   (First attempt failed 2 tests with `ENOENT .ukit/storage/config.json` until `.ukit/` was copied — env-only, not a code failure.)
3. `node scripts/docs/render-instructions.mjs --check` → no output, `CHECK_EXIT=0`.
4. `grep -c "byte-identical\|CLAUDE_ONLY\|AGENTS_ONLY" tests/consistency/contextDocsParity.test.js || true` → `0` (exit 1).

### Files changed

- `tests/consistency/contextDocsParity.test.js` — rewritten per FR-008: drift check, per-artifact rule-marker coverage, overlay heading-set allowlists (`{Session Start — OpenCode, Project Owner Instructions — Codex and OpenCode}` / `{}`), forbidden `Release Policy` check on template outputs, marker-comment placement check; kept version-interpolation, manifest `variables` parity, and owner-instructions verbatim describes.
- `tests/consistency/instructionRender.test.js` — appended FR-009 mutation describe (4 tests, each asserting report/error content).
- `tests/consistency/helpers/semanticParity.js` — NEW shared helpers (`markerCounts`, `ruleCoverageReport`, `loadInstructionRules`, `overlayHeadingSet`, `forbiddenContentViolations`) so the parity suite and the mutation suite share one report shape. Added under `tests/` (allowed — task is tests-only).

### Deviations / notes

- Shared helper file added (one extra file vs the listed targets) to avoid duplicating coverage logic between the two test files; both are test-side files, scope preserved.
- `templates/.omp/RULES.md` carries one `<!-- RULES: CORE-01 CORE-02 -->` marker despite the manifest comment calling it marker-free; coverage checks only `marker_in` artifacts, so this is tolerated (noted for reviewer).
- Milestone commit `b59e8d4` on `handoff/task-006` — not pushed.

---

## Reviewer Verdict

VERDICT: `approved_minor`

REVIEWER_MODEL: `claude-opus (unic-smart — reviewer-role binding per handoff.reviewer.model / code-reviewer tier; deployment ID not introspectable in this harness)`. Model-check: DIFFERS from EXECUTOR_MODEL (claude-sonnet / unic-code) → proceed.

### Findings

- **LOW — `ruleCoverageReport` silently skips absent targets** (`helpers/semanticParity.js:40-41`): if a `marker_in` target is missing from the rendered map, `get(target)` is non-string → `continue` → no `missing` entries, so dropping an output from `layout.yaml` would pass coverage silently. Mitigated today by FR-008a's exact-five-targets assertion and the drift check, so the net holds — but the helper alone is not self-sufficient. Suggest a follow-up emitting `{target, id}` missing rows (or a `missingTarget` field) when content is absent.
- **LOW — marker-placement check narrower than its name** (`contextDocsParity.test.js:126-147`): it detects `RULE(S): <id>` text surviving outside comments (broken/unclosed markers) but not a bare rule ID typed into prose. Acceptable — a bare ID is not a false marker — but the describe name overstates coverage.
- **INFO — TASK-007 additions in `instructionRender.test.js` (`DOC-104` describe)** are post-TASK-006 merged state, reviewed as such, not counted against this task. All green.
- **INFO — scope preserved**: commit 261b36a touches only `tests/**` + the task file; no `templates/**`, `src/**`, `manifests/**`, `docs/**` changes. Shared helper under `tests/consistency/helpers/` is within tests-only scope.
- **INFO — executor's worktree note** (`templates/.gitignore` patterns `AGENTS.md`/`CLAUDE.md` matching `templates/instructions/overlays/` at any depth) is a real repo hygiene gap worth a follow-up task; does not affect main-tree correctness since the overlay sources are committed on main.

### Acceptance criteria re-checked

- Old byte-identity machinery gone: `grep -c "byte-identical\|CLAUDE_ONLY\|AGENTS_ONLY"` → `0`. PASS
- Kept describes present and green (version interpolation, variables parity, owner-instructions verbatim §SPEC_SECTION). PASS
- Mutation tests assert report/error content, not just throws: missing `{target,id}`, duplicate `{target,id,count}`, `referenced by zero outputs` naming the dropped heading, `{target, needle}` violation. PASS
- `render-instructions.mjs --check` exit 0. PASS

### Fresh verification output (reviewer re-run, main tree @ 7f526a0)

```
1. yarn test tests/consistency/contextDocsParity.test.js tests/consistency/instructionRender.test.js
   ✓ contextDocsParity.test.js (17 tests)  ✓ instructionRender.test.js (18 tests)
   Test Files 2 passed — Tests 35 passed (35)   [18 = 12 + TASK-007's 6 DOC-104 tests]
2. yarn test tests/consistency/instructionRules.test.js tests/consistency/ompContextLayer.test.js tests/consistency/staleVersionProse.test.js
   Test Files 3 passed — Tests 33 passed (33)
3. node scripts/docs/render-instructions.mjs --check → CHECK_EXIT=0
4. grep -c "byte-identical\|CLAUDE_ONLY\|AGENTS_ONLY" tests/consistency/contextDocsParity.test.js → 0 (exit 1)
```

