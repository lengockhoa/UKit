# TASK-206 — Diagnostics → next_actions + CLI wiring

- Status: `done`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §7, §8, §9, §10
- Supersedes: `(none)`
- Superseded by: `(none)`
- Wave: `2`

## Goal

`runDiagnostics()` (cheap `node --check` / `JSON.parse` checks over dirty paths), compiler emits object `next_actions` (`{kind:'diagnostic'|'stale'}`), `packetToText` renders object entries, `ukit code impact --depth N` + `code context --diagnostics`, and all `codeIntel.*` config defaults land in `runtimeConfig.js` + template.

## Target Files

- `src/core/codeintel/diagnostics.js` — NEW per SPEC §7.
- `src/core/codeintel/compiler.js` — MODIFIED: `depth` → `impactSet` when `mode:'impact'` and `depth>1`; `diagnostics` option → `readDirty` + `runDiagnostics` → object `next_actions` (SPEC §8).
- `src/core/codeintel/packet.js` — MODIFIED: `packetToText` renders object `next_actions` (`- [<kind>] <file(s)> — <message>`); `validatePacket` unchanged.
- `src/cli/commands/code.js` — MODIFIED: `--depth N` on `impact`, `--diagnostics` on `context`, help text (SPEC §9).
- `src/core/runtimeConfig.js` — MODIFIED: `codeIntel.retriever.{merge,rrfK,weights}`, `codeIntel.impact.*`, `codeIntel.diagnostics.*`, `codeIntel.freshness.incremental` defaults + validation (SPEC §10).
- `templates/ukit/storage/config.json` — MODIFIED: same `codeIntel` keys.
- `tests/core/diagnostics.test.js` — NEW.

Sole owner of all listed files — no other task may touch them.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `runDiagnostics` on a `.js` with syntax error → `[{severity:'error', source:'syntax', message}]` with file path | diagnostic emitted | tmp file with `function (` |
| 2 | unit | corrupt `.json` file → `{source:'json', severity:'error'}` diagnostic | json diagnostic | tmp malformed .json |
| 3 | unit | compiler: dirty set + broken file → `next_actions` contains `{kind:'stale'}` AND `{kind:'diagnostic'}` entries; existing string entries still present | mixed next_actions | dirty.json fixture + broken edited file |
| 4 | edge (timeout bound) | `runDiagnostics` respects `timeoutMs` (spawn killed, warning diagnostic or skip, total bounded) | never hangs | file that would block / short timeoutMs |
| 5 | edge (non-js/json skipped) | `.md`/`.png` in paths → silently skipped; missing file → skipped | empty diagnostics | mixed extension list |
| 6 | edge (clean run) | no dirty set / diagnostics disabled → `next_actions` unchanged (only legacy string entries) | no object entries | clean tmp project |
| 7 | unit | `packetToText` renders object next_actions legibly (`[diagnostic] file — msg`) and strings unchanged | readable render | packet fixture |
| 8 | unit | CLI: `ukit code impact --depth 3 <file>` forwards depth 3 → multi-hop relations via `impactSet`; `--depth` absent = current behavior | depth honored | repo index fixture |
| 9 | edge (config validation) | `codeIntel.retriever.merge:'bogus'` → `inspectRuntimeConfig` error line | validation error | config object literal |

## Test Files

- `tests/core/diagnostics.test.js` (cases 1–6)
- `tests/core/contextPacket.test.js` (case 7 — append, keep existing green)
- `tests/cli/codeCommand.test.js` (case 8 — append)
- `tests/core/runtimeConfig*.test.js` or nearest existing config-validation test file (case 9 — executor picks per tests-map; if none, `tests/manifest/` convention does not apply — use `tests/core/`)

## Verification Commands

```bash
yarn test tests/core/diagnostics.test.js tests/core/contextPacket.test.js tests/cli/codeCommand.test.js
yarn test tests/core/codeintel.test.js tests/core/freshness.test.js    # compiler/freshness regressions
node ./bin/ukit code impact --depth 2 src/cli/index.js                 # smoke
node ./bin/ukit code context "fix bug" --diagnostics                   # smoke
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `validatePacket` still passes on packets with mixed string/object `next_actions`.
- [ ] `package.json` `dependencies` unchanged.
- [ ] `--depth` absent = C26 behavior; diagnostics off by default only if config says so.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-202 (merged lanes — search path unchanged, but ship after it), TASK-203 (`impactSet` signature, SPEC §4), TASK-205 (`readDirty` signature + `dirty.json` contract, SPEC §6). Wave 0+1 must be `done` or at least `pending_review` before starting.

## Interfaces

- Consumes:
  ```js
  impactSet(rootDir, seeds, { depth, direction, maxDepth, maxNodes }) → { nodes, edges, truncated, omitted }   // TASK-203
  readDirty(rootDir) → Promise<string[]>                                                                       // TASK-205
  createSemanticProvider / retrieve(..., { merge, weights })                                                   // TASK-201/202
  ```
- Produces:
  ```js
  runDiagnostics(projectRoot, relPaths, { timeoutMs?, maxFiles? })
    → [{ file, severity:'error'|'warning', message, line?, source:'syntax'|'json' }]
  compileContext(projectRoot, task, { ..., depth?, diagnostics? })   // additive opts
  ```
  `next_actions` object forms: `{kind:'diagnostic', file, message, severity}` · `{kind:'stale', files:[≤10], why:'dirty-since-index'}`.

---

## Discussion

(chưa có comment)

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)

RED_OUTPUT (excerpt, before implementation):
```
FAIL tests/core/diagnostics.test.js [ module not found: ../../src/core/codeintel/diagnostics.js ]
FAIL tests/cli/codeCommand.test.js > impact --depth 3 ... multi-hop dependent edges
FAIL tests/cli/codeCommand.test.js > context --diagnostics ... object next_actions
FAIL tests/core/contextPacket.test.js > packetToText object next_actions
FAIL tests/core/runtimeConfig.test.js > codeIntel SPEC §10 (merge/rrfK/impact/diagnostics defaults + validation)
Test Files 4 failed | Tests 7 failed, 28 passed
```

GREEN / verification (fresh run, worktree root):
```
vitest run tests/core/diagnostics.test.js tests/core/contextPacket.test.js \
  tests/cli/codeCommand.test.js tests/core/runtimeConfig.test.js \
  tests/core/codeintel.test.js tests/core/freshness.test.js \
  tests/core/invalidation.test.js tests/core/impact.test.js tests/core/retrieverRrf.test.js
→ Test Files 9 passed (9) | Tests 93 passed (93)
node ./bin/ukit code impact --depth 2 src/cli/index.js   → valid packet text, no crash
node ./bin/ukit code context "fix bug" --diagnostics    → valid packet; dirty.json absent → no object entries (correct degrade)
```

Files changed:
- `src/core/codeintel/diagnostics.js` (NEW — `runDiagnostics`, `_spawn` test seam)
- `src/core/codeintel/compiler.js` (depth→impactSet in impact mode; diagnostics lane → object `next_actions`)
- `src/core/codeintel/packet.js` (`packetToText` renders object next_actions `- [kind] file(s) — msg`)
- `src/cli/commands/code.js` (`--depth N` on impact, `--diagnostics` on context, help text)
- `src/core/runtimeConfig.js` (`codeIntel.retriever.{merge,rrfK,weights}`, `impact.*`, `diagnostics.*`, `freshness.incremental` defaults + validation)
- `templates/ukit/storage/config.json` (same codeIntel keys)
- `tests/core/diagnostics.test.js` (NEW — cases 1–6)
- `tests/core/contextPacket.test.js` (case 7 appended)
- `tests/cli/codeCommand.test.js` (case 8 appended)
- `tests/core/runtimeConfig.test.js` (case 9 appended + freshness default updated for `incremental`)

Deviations:
- `depth` default comes from `codeIntel.impact.defaultDepth` (2); `--depth` absent ⇒ routed default (per SPEC §8) rather than C26 1-hop. Multi-hop lane uses retriever in `search` mode to avoid duplicate 1-hop edges.
- `runDiagnostics` accepts `_spawn` injection seam so timeout test is deterministic (real `node --check` on a trivial file finishes in <1ms).
- Case 9 landed in `tests/core/runtimeConfig.test.js` (nearest existing config-validation file).

## Reviewer Verdict

- REVIEWER_MODEL: claude (API reviewer agent — distinct model from EXECUTOR_MODEL claude-sonnet-4-6)
- Verdict: `approved_minor`

### Findings

- Minor (spec-ambiguity, flagged): with `--depth` absent, impact mode now defaults to `codeIntel.impact.defaultDepth`=2 → multi-hop `impactSet` lane replaces the C26 1-hop lane. SPEC §8 mandates `depth` default = `defaultDepth`, but the task AC says "`--depth` absent = C26 behavior" — internally contradictory; executor followed SPEC §8/§9 ("behaves as today (routed depth)"). Output is a superset of the C26 1-hop result so the practical impact is benign, but the AC line is not literally satisfied.
- Minor: multi-hop edges mapped with hardcoded `evidence:'imports.json'` even for `kind:'call'` edges sourced from `calls.json` — provenance label imprecise (cosmetic; `provider:'index-file'` still correct).
- Minor: `runDiagnostics` `parseCheckLine` takes stderr's first non-empty line as `message` — per SPEC §7 literal contract, though `node --check` stderr's first line is typically the file path, so messages may read as paths rather than the error text.
- Confirmed correct: mixed string/object `next_actions` stays `validatePacket`-clean (array-only requirement verified); `packetToText` renders `- [kind] file(s) — msg` with `why` fallback for `{kind:'stale'}`; `readDirty` non-destructive; `{kind:'stale', files≤10, why:'dirty-since-index'}` + `{kind:'diagnostic'}` ≤10 entries; `--diagnostics`/`--depth` flags extracted order-independently and filtered from task text; help text updated; `compileContext` seeds `impactSet` from `result.anchors` paths per SPEC §8 literal (`anchorPaths`); config defaults + validation landed in `runtimeConfig.js` AND `templates/ukit/storage/config.json` identical to SPEC §10; validation operates on merged defaults so legacy configs lacking new keys produce no false errors (verified `inspectRuntimeConfig` → `buildDefaultRuntimeConfig` merge); `package.json` deps unchanged.

### Verification output (re-run fresh by reviewer)

```
$ yarn test tests/core/diagnostics.test.js tests/core/contextPacket.test.js tests/cli/codeCommand.test.js tests/core/runtimeConfig.test.js
✓ diagnostics (8) ✓ contextPacket (5) ✓ codeCommand (10) ✓ runtimeConfig (20)
Tests 43 passed (43)
$ yarn test tests/core/codeintel.test.js tests/core/freshness.test.js   (regressions)
✓ 26 passed
$ node ./bin/ukit code impact --depth 2 src/cli/index.js   → valid packet text, multi-hop relations, no crash
$ node ./bin/ukit code context "fix bug" --diagnostics     → valid packet; dirty.json absent → no object entries (correct degrade)
```
