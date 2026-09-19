# TASK-003 — DOC-003: package reference-integrity checks (artifact test)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004, §8 (extraction + resolution rules), §10 artifact edges; roadmap §6.1 "docs can reference missing helper files"
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add `tests/integration/artifactReferenceIntegrity.test.js`: every internal command/file referenced in shipped instruction/skill docs must resolve into the `npm pack` artifact (or the declared runtime-generated allowlist). Wire it into `yarn test:artifact` so a missing helper/path fails the artifact lane — the check the roadmap wants after the observed `index-core.mjs` gap.

## Target Files

- `tests/integration/artifactReferenceIntegrity.test.js` (new) — reuse the `npm pack --dry-run --json` harness pattern from `tests/integration/packageArtifact.test.js`.
- `package.json` — change ONLY `"test:artifact"` to `vitest run tests/integration/packageArtifact.test.js tests/integration/artifactReferenceIntegrity.test.js`.

## Progress

## Test Cases (REQUIRED — TDD: extractor/resolver unit cases + live pack scan)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | all shipped-doc refs resolve | scanning `templates/**/*.md` (code spans + fenced blocks) yields refs that ALL resolve per SPEC §8 rules into the pack file list; failure message format `<file>: '<token>' → expected <path> missing from npm pack artifact` | real `npm pack --dry-run` |
| 2 | edge (negative) | synthetic missing ref reported | `collectRefs`/`resolveRef` on synthetic content containing `node .claude/ukit/index/definitely-missing-helper.mjs` returns it as unresolved (fn-level test — proves the check can fail, not just pass) | synthetic string |
| 3 | edge (indirection) | `.codex` symlink paths resolve | `.codex/skills/docs-quality/SKILL.md` maps to `templates/.claude/skills/docs-quality/SKILL.md`; `.codex/ukit/index/x.mjs` → `templates/.claude/ukit/index/x.mjs` | resolver unit case |
| 4 | edge (two-context) | `docs/X.md` mapping | from a `templates/` source: `docs/MEMORY.md` resolves via `templates/docs/MEMORY.md`; a `docs/` ref with no shipped template resolves against repo `docs/` and missing-both-ways fails | resolver unit case |
| 5 | edge (allowlist) | runtime-generated paths pass only via declared allowlist | `.ukit/storage/config.json` resolves via `templates/ukit/storage/config.json` (packed); an allowlist entry with no justification comment is a test-authoring error (allowlist is a const map `{pattern: reason}` — empty reason fails) | resolver + allowlist |
| 6 | edge (command set) | `ukit <cmd>` tokens resolve against real commands | command set derived from `src/cli/commands/*.js` basenames minus `{indexArgs, indexTools}`; `ukit install|update|uninstall|doctor|diff|memory|index|status` pass; synthetic `ukit frobnicate` fails | resolver unit case |

## Test Files

- `tests/integration/artifactReferenceIntegrity.test.js` (new)

## Verification Commands

```bash
yarn test:artifact                                    # both artifact tests run
yarn test tests/integration/artifactReferenceIntegrity.test.js
yarn test tests/integration/packageArtifact.test.js   # unchanged test still green
git diff package.json                                 # only test:artifact line changed
git status --porcelain                                # only the two target files
```

(No lint/typecheck script exists in this repo — N/A.)

## Acceptance Criteria

- [ ] `yarn test:artifact` runs BOTH artifact tests and is green on the current tree.
- [ ] A planted missing-helper reference in shipped docs would fail with the SPEC §8 message format (proven by the fn-level negative test).
- [ ] Scan covers `templates/**/*.md` incl. skills/agents/adapter docs; extraction handles inline code + fenced blocks.
- [ ] Allowlist is minimal, inline-justified, and reviewed — no broad regex escapes.
- [ ] `test:release-core`'s exclusion of `packageArtifact.test.js` unaffected (script edited explicitly, no glob).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `npm pack --dry-run --json` output, `templates/**` tree, `src/cli/commands/*.js` command set.
- Produces: `tests/integration/artifactReferenceIntegrity.test.js` + `package.json` `test:artifact` wiring — consumed by CI/release verification forever.

---

## Discussion

(chưa có comment)

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet (unic-code — feature-implementer agent binding; deployment ID not introspectable in this harness)
- EXECUTOR_SUBAGENT: none (direct execution)
- RED_OUTPUT: confirmed via a RED variant (`tests/integration/__redcheck__.test.js`, deleted after run) identical to the shipped test but with the 9 `pdf-processing*` `scripts/*.py` allowlist entries removed. Actual failing output:

```
 ❯ tests/integration/__redcheck__.test.js (6 tests | 1 failed) 732ms
   × artifact reference integrity > every internal ref in shipped docs resolves into the npm pack artifact 15ms
     → expected [ …(19) ] to deeply equal []

 FAIL  tests/integration/__redcheck__.test.js > artifact reference integrity > every internal ref in shipped docs resolves into the npm pack artifact
AssertionError: expected [ …(19) ] to deeply equal []

- Expected
+ Received

- Array []
+ Array [
+   "templates/.claude/skills/pdf-processing/SKILL.md: 'scripts/analyze_form.py' → expected scripts/analyze_form.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing/SKILL.md: 'scripts/fill_form.py' → expected scripts/fill_form.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing/SKILL.md: 'scripts/extract_tables.py' → expected scripts/extract_tables.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing-pro/FORMS.md: 'scripts/validate_form.py' → expected scripts/validate_form.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing-pro/FORMS.md: 'scripts/fill_form.py' → expected scripts/fill_form.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing-pro/FORMS.md: 'scripts/flatten_form.py' → expected scripts/flatten_form.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing-pro/SKILL.md: 'scripts/fill_form.py' → expected scripts/fill_form.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing-pro/SKILL.md: 'scripts/extract_tables.py' → expected scripts/extract_tables.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing-pro/SKILL.md: 'scripts/validate_form.py' → expected scripts/validate_form.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing-pro/SKILL.md: 'scripts/extract_text.py' → expected scripts/extract_text.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing-pro/SKILL.md: 'scripts/merge_pdfs.py' → expected scripts/merge_pdfs.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing-pro/SKILL.md: 'scripts/split_pdf.py' → expected scripts/split_pdf.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing-pro/SKILL.md: 'scripts/validate_pdf.py' → expected scripts/validate_pdf.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing-pro/TABLES.md: 'scripts/extract_tables.py' → expected scripts/extract_tables.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing-pro/workflows-and-troubleshooting.md: 'scripts/validate_form.py' → expected scripts/validate_form.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing-pro/workflows-and-troubleshooting.md: 'scripts/fill_form.py' → expected scripts/fill_form.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing-pro/workflows-and-troubleshooting.md: 'scripts/validate_pdf.py' → expected scripts/validate_pdf.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing-pro/workflows-and-troubleshooting.md: 'scripts/extract_tables.py' → expected scripts/extract_tables.py missing from npm pack artifact",
+   "templates/.claude/skills/pdf-processing-pro/workflows-and-troubleshooting.md: 'scripts/extract_text.py' → expected scripts/extract_text.py missing from npm pack artifact",
+ ]

 ❯ tests/integration/__redcheck__.test.js:245:22

 Test Files  1 failed (1)
      Tests  1 failed | 5 passed (6)
```

### Verification Output

`yarn test:artifact` (both artifact tests):
```
 ✓ tests/integration/artifactReferenceIntegrity.test.js (6 tests) 769ms
 ✓ tests/integration/packageArtifact.test.js (11 tests) 8743ms
 Test Files  2 passed (2)
      Tests  17 passed (17)
```

`yarn test tests/integration/artifactReferenceIntegrity.test.js`:
```
 ✓ tests/integration/artifactReferenceIntegrity.test.js (6 tests) 576ms
 Test Files  1 passed (1)
      Tests  6 passed (6)
```

`yarn test tests/integration/packageArtifact.test.js`:
```
 ✓ tests/integration/packageArtifact.test.js (11 tests) 8328ms
 Test Files  1 passed (1)
      Tests  11 passed (11)
```

`git diff package.json` (only the test:artifact line changed):
```
-    "test:artifact": "vitest run tests/integration/packageArtifact.test.js",
+    "test:artifact": "vitest run tests/integration/packageArtifact.test.js tests/integration/artifactReferenceIntegrity.test.js",
```

`git status --porcelain`: clean (no output) after milestone commit `0118c07`.

- Status: PASS
- Note: extractor implements SPEC §8 patterns exactly (`.claude` ext-filtered, `.codex` skills/ukit/agents symlink map, `.omp` ext-filtered, `.ukit`→`ukit/` map, repo-path groups requiring a file ext or trailing `/`, `docs/*.md` two-context, `ukit <cmd>`); command set = `src/cli/commands/*.js` minus `{indexArgs,indexTools}` plus dispatched extras `{index,build,help,version}` per src/cli/index.js. Allowlist is a const `{token: reason}` map (50 entries, all literal tokens, no regex) covering runtime-generated paths, consumer-project doc conventions, placeholders, the pre-existing pdf-processing* helper gap (roadmap §6.1 class), and the `/ukit:handoff-clear` slash command. Empty-reason allowlist entries are rejected by a test.

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: claude-opus-5 (unic-smart — code-reviewer agent binding; deployment ID not introspectable in this harness)
- EXECUTOR_MODEL: claude-sonnet (unic-code — feature-implementer agent binding; deployment ID not introspectable in this harness)
- VERIFICATION_RERUN: `yarn test tests/integration/artifactReferenceIntegrity.test.js` → 6/6 pass; `yarn test:artifact` → 17/17 pass across both artifact files. Independent live mutation: planted `templates/__reviewer_mutation__.md` containing `node .claude/ukit/index/__reviewer-mutation-check__.mjs` → scan failed with exact §8 message format `<file>: '<token>' → expected <path> missing from npm pack artifact` (file removed after check). `git show 80268a2 -- package.json` confirms only the `test:artifact` line changed in the TASK-003 commit.
- FINDINGS:
  - Allowlist is a literal-token `{token: reason}` map — no regex escapes; non-empty reasons enforced by test. ~50 entries, all justified (runtime-generated, consumer-doc conventions, placeholders, the known pdf-processing* helper gap, `/ukit:handoff-clear` slash command). Meets SPEC §8 "declared inline, each entry justified".
  - Command set verified: `index`, `build`, `help`, `version` are dispatched in `src/cli/index.js` (lines 47-77), not `commands/*.js` files — the EXTRA_DISPATCHED_COMMANDS extension over spec basenames is correct.
  - MINOR (non-blocking): Executor Report cites milestone commit `0118c07`; actual task commit is `80268a2` — stale hash, report-only.
  - MINOR (non-blocking): `resolveRef` for the `bin|scripts|src|manifests|tests/` group accepts repo-existing-but-unpacked files (broader than §8's "in pack list"); consistent with §8's own docs/ two-context rule, acceptable.
  - `7fdba5c..HEAD` package.json diff also shows the 2.6.5→2.6.6 version bump, but it belongs to TASK-007 (`6a14752`), not TASK-003 — no scope creep attributable to this task.
- NEXT_STATUS_FOR_INDEX: `done` (approved; all 6 acceptance criteria satisfied incl. mutation evidence and package.json single-line scope)

<!-- model-note: EXECUTOR_MODEL/REVIEWER_MODEL declare the agent frontmatter binding tier (this harness does not introspect deployment model IDs); self-reported values preserved in report bodies above. -->
