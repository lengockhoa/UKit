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
