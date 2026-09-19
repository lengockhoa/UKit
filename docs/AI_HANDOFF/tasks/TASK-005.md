# TASK-005 — Provider contracts + index-backed SyntaxProvider (providers.js)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §8
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Define the `SyntaxProvider`/`SemanticProvider` contracts (the future LSP adapter seam — contract only, no new deps) and ship `IndexFileSyntaxProvider` (reads `.cache/index/` artifacts via `getFileOutline`) + `NullSemanticProvider` (SPEC §8).

## Target Files

- `src/core/codeintel/providers.js` — NEW: registry (`registerProvider/listProviders/getSyntaxProvider/getSemanticProvider`), `IndexFileSyntaxProvider`, `NullSemanticProvider`, `UnsupportedOperation`, edge shape `{from,to,kind,confidence,provider,evidence,snapshot}`.
- `tests/core/codeintel.test.js` — NEW: provider section tests (TASK-008/010 extend the same file in later waves — no same-wave conflict).

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `IndexFileSyntaxProvider.symbols(path)` returns symbol list from `symbols.json` artifact | names match fixture symbols | fixture `.cache/index/symbols.json` with 2 symbols |
| 2 | edge | missing artifacts → `supports()` false / `symbols()` `[]`, never throws | `[]` / `false` | no `.cache/index/` dir |
| 3 | edge | `NullSemanticProvider.capabilities()` all false; `resolve()` `null` | `{defs:false,refs:false,types:false}`, `null` | — |
| 4 | unit | `registerProvider` + `getSyntaxProvider` dispatches by `supports()`; duplicate name rejected | correct provider returned; throw on dup name | two stub providers |

## Test Files

- `tests/core/codeintel.test.js`

## Verification Commands

```bash
yarn test tests/core/codeintel.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Zero new dependencies; every edge carries confidence+provider+evidence+snapshot fields.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `getFileOutline`, `queryCodeIndex` (`src/index/queryIndex.js`); `getIndexDir` (`src/index/paths.js`).
- Produces: provider contracts + registry + `IndexFileSyntaxProvider` + `NullSemanticProvider` (SPEC §8). Used by TASK-008, TASK-010; future `LspSemanticProvider` (CI-2xx) implements `SemanticProvider`.

---

## Discussion

(chưa có comment)

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-6
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT:
```
$ vitest run tests/core/codeintel.test.js
 ❯ tests/core/codeintel.test.js (0 test)
 FAIL  tests/core/codeintel.test.js [ tests/core/codeintel.test.js ]
Error: Failed to load url ../../src/core/codeintel/providers.js (resolved id: ../../src/core/codeintel/providers.js) in /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-005/tests/core/codeintel.test.js. Does the file exist?
 Test Files  1 failed (1)
      Tests  no tests
error Command failed with exit code 1.
```
Verification Output:
```
$ vitest run tests/core/codeintel.test.js
 RUN  v2.1.9  /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-005
 ✓ tests/core/codeintel.test.js (8 tests) 8ms
 Test Files  1 passed (1)
      Tests  8 passed (8)
Done in 0.59s.
```
Status: PASS
Note: none — registry dispatches custom providers ahead of built-in `index-file` fallback; duplicate names rejected via UnsupportedOperation; all edges carry confidence+provider+evidence+snapshot via createEdge.
