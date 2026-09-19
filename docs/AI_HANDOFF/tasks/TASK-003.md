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
