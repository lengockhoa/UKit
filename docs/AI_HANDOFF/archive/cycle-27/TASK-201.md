# TASK-201 — Semantic provider real impl (semanticProvider.js)

- Status: `done`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2, §10, §15
- Supersedes: `(none)`
- Superseded by: `(none)`
- Wave: `0`

## Goal

Implement `TypeScriptSemanticProvider` against the existing SemanticProvider contract — dynamic `import('typescript')` via injectable loader, graceful degrade to `resolve()→null` when the package is absent. Zero new runtime deps.

## Target Files

- `src/core/codeintel/semanticProvider.js` — NEW: `TypeScriptSemanticProvider` + `createSemanticProvider` factory per SPEC §2.
- `tests/core/semanticProvider.test.js` — NEW: tests below.

**Do NOT modify `providers.js`** — the contract already exists; `NullSemanticProvider` is reused, not duplicated. Do NOT touch `runtimeConfig.js` — read `config.codeIntel.providers.semantic` defensively (`?? 'null'`).

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | happy path: `loader` stub returns fake ts module → `available()` true, `capabilities()` reports defs+refs, `resolve('sym',{file})` returns `createEdge`-shaped edges (`provider:'typescript-semantic'`, `kind:'def'|'ref'`, `confidence:1`) | edge[] non-empty, contract-conformant | injected loader stub returning minimal ts facade |
| 2 | edge (unavailable) | `loader` rejects (`import('typescript')` absent) → `available()` false, `resolve()` → `null`, `capabilities()` all-false; **no throw** | null/false degrade | loader stub = `() => Promise.reject(new Error('Cannot find module'))` |
| 3 | edge (config gating) | `createSemanticProvider({config:{codeIntel:{providers:{semantic:'null'}}}})` returns `NullSemanticProvider` instance (name `'null'`), not the TS provider | provider.name === 'null' | config object literal |
| 4 | edge (malformed ctx) | `resolve(null, undefined)` and `resolve('x', {})` with unavailable provider → `null`, never throws | null | no fixture needed |
| 5 | unit | probe caching: loader called at most once across `available()` + `resolve()` calls (probe memoized) | loader call count === 1 | counting loader stub |

## Test Files

- `tests/core/semanticProvider.test.js`

## Verification Commands

```bash
yarn test tests/core/semanticProvider.test.js
yarn test tests/context/detectProviders.test.js    # regression: providers.js contract untouched
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `package.json` `dependencies` unchanged (zero new deps).
- [ ] `providers.js` unmodified; edges emitted via existing `createEdge`.
- [ ] Never throws on absent typescript / bad loader / malformed ctx.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — self-contained; consumes existing `providers.js` exports only.

## Interfaces

- Consumes: `createEdge`, `NullSemanticProvider` (`src/core/codeintel/providers.js`); `INDEX_ARTIFACTS`, `getArtifactPath` (`src/index/paths.js`) for the bounded file set.
- Produces:
  ```js
  class TypeScriptSemanticProvider { name='typescript-semantic'; constructor({projectRoot, loader}); available(); capabilities(); resolve(symbol, ctx) }
  createSemanticProvider({ projectRoot?, config?, loader? }) → TypeScriptSemanticProvider | NullSemanticProvider
  ```
  Consumed by TASK-202 (semantic lane, `resolve` for `kind:'ref'` enrichment) and future LSP adapters.

---

## Discussion

(chưa có comment)

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)

### TDD evidence

RED_OUTPUT (before implementation):

```
FAIL  tests/core/semanticProvider.test.js [ tests/core/semanticProvider.test.js ]
Error: Failed to load url ../../src/core/codeintel/semanticProvider.js ... Does the file exist?
 Test Files  1 failed (1)
      Tests  no tests
```

GREEN_OUTPUT (after implementation, fresh run of Verification Commands):

```
✓ tests/context/detectProviders.test.js (1 test) 1ms
✓ tests/core/semanticProvider.test.js (6 tests) 8ms
 Test Files  2 passed (2)
      Tests  7 passed (7)
```

Note: `yarn test` resolves to vitest; executed via the main-repo vitest binary
(`/Volumes/.../UKit/node_modules/.bin/vitest run`) with cwd = worktree, since
node_modules is not installed in the worktree.

### Files changed

- `src/core/codeintel/semanticProvider.js` (NEW) — `TypeScriptSemanticProvider` (probe-memoized injectable `loader`, graceful degrade to `resolve()→null` / all-false capabilities, edges via existing `createEdge` with `provider:'typescript-semantic'`, `kind:'def'|'ref'`, `confidence:1`, `evidence:'typescript-ls'`) + `createSemanticProvider` factory returning `NullSemanticProvider` for `semantic` other than `'typescript'`/`'auto'`.
- `tests/core/semanticProvider.test.js` (NEW) — 6 tests covering all 5 required cases (happy path, degrade, config gating both ways, malformed ctx, probe memoization).
- `docs/AI_HANDOFF/INDEX.md` — TASK-201 row → `pending_review`.
- `providers.js`, `runtimeConfig.js`, `package.json` dependencies: untouched.

## Reviewer Verdict

- REVIEWER_MODEL: claude (API reviewer agent — distinct model from EXECUTOR_MODEL claude-sonnet-4-6)
- Verdict: `approved`

### Findings

- (none blocking) Implementation conforms to SPEC §2: probe memoized via single `_probe` promise (loader called at most once — test 5 verified), `resolve→edge[]|null`, `capabilities()` reflects last probe, all degrade paths never throw.
- `createSemanticProvider` returns `TypeScriptSemanticProvider` for `'typescript'`/`'auto'` without pre-probing — `'auto'` probe is deferred to `available()`/`resolve()`; consistent with "probe once, cache" contract. Acceptable interpretation.
- `resolve` returns `[]` (not `null`) when the bounded file set is empty — contract allows `edge[]`; the retriever lane maps both correctly.
- Notes: `package.json` dependencies untouched; `providers.js` unmodified; edges emitted via existing `createEdge` with `provider:'typescript-semantic'`, `kind:'def'|'ref'`, `confidence:1`, `evidence:'typescript-ls'`; `occurrencesOf` caps candidate positions at 50 (bounded).

### Verification output (re-run fresh by reviewer, cwd=main repo @ffeeac3)

```
$ yarn test tests/core/semanticProvider.test.js tests/context/detectProviders.test.js
✓ tests/context/detectProviders.test.js (1 test)
✓ tests/core/semanticProvider.test.js (6 tests)
Test Files 2 passed (2) | Tests 7 passed (7)
```
