# Plan — Signature Outline Layer (v2.2.8)

Date: 2026-08-28
Author: planning pass (Opus) → implementation (Sonnet)
Status: Ready for implementation

---

## 1. Problem

`ukit index query` / `resolve-context` rank files well, then stop at the **file path**.
The agent's only next move is `Read` on the whole file.

```
$ node .claude/ukit/index/resolve-context.mjs "sua loi resolveContext"
primaryTargets: templates/.claude/ukit/index/lib/index-core.mjs, src/index/resolveContext.js
```

`src/index/resolveContext.js` is 346 lines; `index-core.mjs` is 3200. The agent reads all of it
to find out where the relevant symbol lives.

Root cause is in `extractSymbols` ([src/index/buildIndex.js:629](../../src/index/buildIndex.js#L629)):

```js
symbols.push({ name, type, filePath });   // no line, no signature
```

`content.matchAll()` already holds `match.index`. The position is computed and discarded.
`Read` supports `offset`/`limit`, but UKit never gives the agent the numbers to use them.

## 2. Goal

Give the agent a **map** of each suspect file (symbol → line → signature) so its subsequent
`Read` is targeted instead of whole-file.

### Non-goal, and the main risk to defend against

This is **not** a way to skip reading code. An outline that tempts the model into editing
from signatures alone trades tokens for correctness — the exact opposite of what we want.

**Quality guard rails, all three mandatory:**

1. The outline is rendered **in addition to** the existing ranking output, never instead of it.
   No existing line of output is removed.
2. Every outline row carries a line number, so the natural next action is
   `Read(file, offset=<line>, limit=N)` — a *narrower read*, not *no read*.
3. `templates/CLAUDE.md` + `templates/AGENTS.md` state explicitly that the outline is a map
   for locating code, and that code being **changed** must still be read.

Savings therefore come from *narrower reads*, not from *skipped reads*. Do not "optimise"
past that line.

## 3. Scope

Five source changes, one schema bump, docs, tests, release. Nothing else.

---

### S1 — `extractSymbols` records `line` and `signature`

File: `src/index/buildIndex.js`

Add two fields to each symbol record:

- `line` — 1-based line number **in the original file on disk**
- `signature` — normalised single-line declaration, whitespace collapsed, **max 200 chars**
  (truncate with a trailing `…`; never emit a newline)

Implementation notes:

- Compute `line` from `match.index` against the *same string the regex ran on*. Precompute a
  sorted array of newline offsets once per file and binary-search it — do **not** call
  `content.slice(0, i).split('\n').length` inside the loop (O(n²) on 3200-line files).
- `signature`: from the start of the matched line, scan forward to the first `)` that closes
  the parameter list, or to end-of-line if there is none (covers `export const X = {`,
  `named-export`, `component-name`). Bounded scan — cap the forward scan at 400 chars so a
  malformed file cannot make it walk the whole buffer. This is a *display* string, not a
  parse; it does not need to be syntactically complete.
- `default-export` (the synthetic `addSymbol('default', 'default-export')` at line 662) has no
  match position. Give it `line: null`, `signature: null`. Renderers must tolerate null.

#### S1a — the `.vue` line-offset trap (do not skip this)

`extractScriptContent` ([buildIndex.js:610](../../src/index/buildIndex.js#L610)) currently does:

```js
scripts.push(content.slice(bodyStart, bodyEnd));
return scripts.join('\n');
```

For `.vue`, the returned string has **no positional relationship to the file on disk**. Line
numbers computed against it would be silently wrong — the worst class of bug here, because the
output still looks plausible.

**Fix: mask instead of extract.** Return a string of the *same length* as the original, where
every character outside a `<script>` body is replaced by a space, except `\n` which is kept.
Offsets then map 1:1 to the original file and `line` is correct for free.

This also removes a latent bug: today two `<script>` blocks are joined with a single `\n`, so
a regex can match across the seam. Masking keeps them separated by their real gap.

Constraints on this change:
- Length and every `\n` position must be preserved exactly.
- `extractImports` and `extractFunctionCalls` also consume `scriptContent`. Masking is
  behaviour-preserving for them (same script text, same relative order, no seam). Confirm with
  the existing `.vue` tests — they must still pass unchanged.
- `extractSupplementalImports` runs on the raw `content` (line 157) and is unaffected.
- Non-`.vue` files: early-return `content` as today. No masking cost.

### S2 — bump `INDEX_SCHEMA_VERSION` 6 → 7

Files: `src/index/paths.js:15` **and** `templates/.claude/ukit/index/lib/index-core.mjs:31`

`buildCodeIndex` already refuses to reuse artifacts whose `schemaVersion` differs
([buildIndex.js:124-126](../../src/index/buildIndex.js#L124)). Bumping the constant makes every
existing `.cache/index/` rebuild itself on next run. **No migration code is needed** — do not
write any.

Both copies must move together. If only one moves, installed workspaces thrash (one side keeps
invalidating the other's cache).

### S3 — `getFileOutline` in `queryIndex.js`

File: `src/index/queryIndex.js`

```js
export async function getFileOutline({ rootDir, filePath, limit = 12 })
```

- Reads `symbols.json` through the existing `readArtifact` cache. No new file reads.
- Filters to `filePath`, drops entries with `line === null`, sorts by `line` ascending.
- Dedupes by `name` (regexes can match the same symbol twice, e.g. `export const f = () =>`).
- Returns at most `limit` rows: `[{ line, name, type, signature }]`.
- Returns `[]` — never throws — when the file is absent, the artifact is missing, or the
  artifact is still schema 6.
- Follow the file's existing conventions: `Object.freeze` the result like `freezeQueryResults`,
  and reuse `setBoundedCacheEntry` if you add a cache.

### S4 — render the outline (default on, capped)

**Decision: outline renders by default, with `--no-outline` to suppress it.**

Rationale: a flag the model has to remember is a flag that never gets used, and the whole point
is to change the default behaviour of the read loop. The caps below keep the cost bounded.

Caps — these are the budget, do not raise them:
- outline shown for the **top 3** ranked files only
- **max 12** symbols per file
- if truncated, print `   +N more symbols` so the agent knows to widen

Render format (indent under the existing entry, do not disturb existing lines):

```
1. src/index/resolveContext.js (score=21)
   tests: tests/index/resolveContext.test.js
   reasons: path_compact:resolvecontext, symbol_exact:resolveContext
   outline:
     42: export function resolveContext(intent, options)
    118: function scoreCandidate(entry, descriptor)
    203: function collectAnalogs(files, archetype)
     +4 more symbols
```

Wire into all four surfaces:

| Surface | File |
|---|---|
| `ukit index query` | `src/cli/commands/indexTools.js` (~line 71) |
| flag definition | `src/cli/commands/indexArgs.js` → add `--no-outline` to `QUERY_FLAG_DEFINITIONS` and `CONTEXT_FLAG_DEFINITIONS` (boolean, `requiresValue: false`) |
| installed query helper | `templates/.claude/ukit/index/query-index.mjs` |
| installed context helper | `templates/.claude/ukit/index/resolve-context.mjs` (outline for `primaryTargets` only) |

`templates/.claude/ukit/index/query-index.mjs` caches results keyed by
`buildQueryRequestKey`. Outline state changes the output, so **add the outline flag to that key**
(`query-v2` prefix) or a cached v1 entry will replay outline-less output.

### S5 — mirror sync

`templates/.claude/ukit/index/lib/index-core.mjs` is a **hand-maintained 3200-line copy** of
`src/index/{buildIndex,queryIndex,resolveContext,verificationPlan}.js`. It is flagged in
[`src/index/impactCatalog.js:44`](../../src/index/impactCatalog.js#L44) but **nothing enforces
behavioural parity today**. That is the largest regression risk in this change.

Port into the mirror, byte-for-byte equivalent logic:
- `extractSymbols` (S1)
- `extractScriptContent` masking (S1a)
- `INDEX_SCHEMA_VERSION` (S2)
- `getFileOutline` + its export (S3)

If a helper is added in `src/`, add the identically-named helper in the mirror. Do not
"improve" one side while porting.

### S6 — docs

`templates/CLAUDE.md` and `templates/AGENTS.md` are enforced **byte-identical per `## ` section**
by `tests/consistency/contextDocsParity.test.js`. Any wording added must be added to **both,
identically**. This is also what makes the feature work on omp — omp reads `AGENTS.md` and runs
the same `.claude/ukit/index/*.mjs` helpers via Bash, so there is no separate omp code path.

In the **Index-First Loop** section of both files, extend step 4:

> 4. Open only the **top 1-3 suspect files first**, then widen if needed.
>    `query-index` and `resolve-context` print an `outline:` block (`line: signature`) for the
>    top suspects. Use it to jump straight to the relevant region with
>    `Read(file, offset=<line>)` instead of reading the whole file.
>    The outline locates code; it does not describe behaviour. **Any code you are about to
>    change must still be read.**

Also mirror the same edit into the repo-root `CLAUDE.md` and `AGENTS.md` (this repo dogfoods its
own templates).

Update `docs/CODE_MAP.md` if it describes the index artifact shape.

### S7 — tests

New file `tests/index/symbolOutline.test.js`:

1. `.js` fixture — `line` matches the real 1-based line for `export function`, `export class`,
   arrow-const, and `export { a, b as c }`.
2. `.vue` fixture with **two** `<script>` blocks (`<script>` and `<script setup>`), with a
   `<template>` between them containing at least 20 lines — asserts `line` for a symbol in the
   *second* block equals its true line in the file. **This is the S1a regression test; it must
   fail against the current `join('\n')` implementation.**
3. `signature` is single-line, ≤200 chars, and truncated with `…` on a long declaration.
4. `getFileOutline` sorts by line, dedupes by name, respects `limit`, and returns `[]` for an
   unknown path and for a schema-6 artifact.

New file `tests/index/indexCoreParity.test.js` — model it on
`tests/core/compactRuntimeParity.test.js`. Import `extractSymbols`/`extractScriptContent`
(export them if they are module-private — an added named export is acceptable) from **both**
`src/index/buildIndex.js` and `templates/.claude/ukit/index/lib/index-core.mjs`, feed both the
same `.js` and multi-block `.vue` fixtures, and assert deep-equal output plus equal
`INDEX_SCHEMA_VERSION`. This closes the mirror-drift gap permanently.

Extend `tests/cli/indexTools.test.js`: `ukit index query` prints an `outline:` block by default
and omits it under `--no-outline`.

Existing suites that assert query/context output shape will need updating — update them, do not
delete assertions.

### S8 — measurement (the honest number)

Add to `tests/index/symbolOutline.test.js` a non-assertive `console.log` step, or a short
`scripts/bench/outline-savings.mjs`, that reports for this repo:

```
whole-file read of top-3 suspects : X bytes / Y lines
outline of top-3 suspects         : A bytes / B lines
```

We ship the measured number in the CHANGELOG. **Do not quote a percentage we have not measured**
— that is the mistake in the tool that inspired this change.

### S9 — release

1. `package.json` → `2.2.8`
2. `CHANGELOG.md` → new `## 2.2.8 - 2026-08-28` entry at the top, matching the existing style.
   State the measured saving from S8 and name the `.vue` line-offset fix.
3. `yarn release:verify` — must pass (artifact smoke + core suite + npm pack dry-run).
4. Commit on `main`, tag, push.
5. `npm publish`.

---

## 4. Files touched (complete list)

```
src/index/buildIndex.js                              S1, S1a
src/index/paths.js                                   S2
src/index/queryIndex.js                              S3
src/cli/commands/indexArgs.js                        S4
src/cli/commands/indexTools.js                       S4
templates/.claude/ukit/index/lib/index-core.mjs      S1, S1a, S2, S3, S5
templates/.claude/ukit/index/query-index.mjs         S4
templates/.claude/ukit/index/resolve-context.mjs     S4
templates/CLAUDE.md                                  S6
templates/AGENTS.md                                  S6  (byte-identical to CLAUDE.md)
CLAUDE.md                                            S6
AGENTS.md                                            S6
docs/CODE_MAP.md                                     S6  (only if it describes artifact shape)
tests/index/symbolOutline.test.js                    S7  (new)
tests/index/indexCoreParity.test.js                  S7  (new)
tests/cli/indexTools.test.js                         S7
package.json                                         S9
CHANGELOG.md                                         S9
```

## 5. Out of scope

- No MCP server. UKit runs in-process via `ukit install`; a second process breaks that.
- No tree-sitter / AST parser. Pure-Node regex is why `ukit` installs everywhere with `npm i`.
  18 languages is not worth a C toolchain dependency.
- No new end-user command. `ukit install` + natural language stays the whole surface.
- No new language support in this pass.

## 6. Verification gate

```
yarn test              # full suite green
yarn release:verify    # artifact + core + pack dry-run
node .claude/ukit/index/build-index.mjs      # rebuilds at schema 7
node .claude/ukit/index/query-index.mjs "resolveContext"   # outline block present
```

Both harnesses: Claude Code and omp execute the *same* `.claude/ukit/index/*.mjs` helpers, so a
green `query-index.mjs` run plus a green `contextDocsParity` + `ompContextLayer` covers both.
