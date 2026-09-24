# TASK-005 — Audit: core codeintel + output + token

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (a,b,f), FR-003; §6 row TASK-005
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the code-intelligence layer — `src/core/codeintel/*.js` (16 files: analogy,
cochange, compiler, diagnostics, freshness, graph, impact, invalidation, manifest,
packet, providers, retriever, router, semanticProvider, summaries, vectorProvider),
`src/core/output/index.js`, `src/core/token/index.js` — for retrieval/ranking logic
errors, stale-cache mishandling, unbounded scans, token-count drift, and dead provider
paths; fix real defects with regression tests.

## Target Files

- `src/core/codeintel/*.js`, `src/core/output/index.js`, `src/core/token/index.js` — audit scope; edit only files with confirmed defects

## Progress

- 2026-09-24T09:45:00+07:00 · milestone: audit-fixes-green · last-green: 154/154 verification suite pass · files: src/core/codeintel/{analogy,diagnostics,graph,impact,invalidation,packet,router,semanticProvider,summaries}.js, src/core/output/index.js, tests/core/invalidation.test.js, tests/audit/codeintel.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `retriever` RRF fusion ranks a document present in both provider lists above a document in only one | fused ranking orders dual-source doc first | two provider result lists with known overlap |
| 2 | edge (malformed input) | `graph`/`freshness` on a corrupt `.cache/index/*.json` (truncated JSON) → rebuild/degrade path, no unhandled throw | graceful error or rebuild; no crash | truncated `files.json` fixture |
| 3 | edge (boundary) | `token` counting on empty string and on a very large input stays bounded (no O(n²), no negative count) | 0 for empty; completes <1s for 1MB text | `''` and 1MB buffer |
| 4 | edge (dead code) | every exported provider in `providers.js` is reachable via `router`/`retriever` wiring — no orphan export | static reachability check passes | import graph walk |
| 5 | regression | one test per defect fixed during audit | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/codeintel.test.js` — new file for cases 1–5.
- Existing coverage: `tests/core/{taskRouter,retrieverRrf,graphStore,impact,freshness,freshnessIncremental,invalidation,contextPacket,semanticProvider,summaries,vectorProvider,analogy,cochange,codeintel}.test.js`, `tests/index/{impactCatalog,impactContext,retrieverTelemetry}.test.js`, `tests/context/detectProviders.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/codeintel.test.js tests/core/taskRouter.test.js tests/core/retrieverRrf.test.js tests/core/graphStore.test.js tests/core/impact.test.js tests/core/freshness.test.js tests/core/freshnessIncremental.test.js tests/core/invalidation.test.js tests/core/contextPacket.test.js tests/core/semanticProvider.test.js tests/core/summaries.test.js tests/core/vectorProvider.test.js tests/core/analogy.test.js tests/core/cochange.test.js tests/core/codeintel.test.js tests/index/impactCatalog.test.js tests/index/impactContext.test.js tests/index/retrieverTelemetry.test.js tests/context/detectProviders.test.js
```

Lint/typecheck: none exists in `package.json` scripts (see PLAN §5).

## Acceptance Criteria

- [ ] Every file in scope read; Executor Report lists per-file findings.
- [ ] Mọi test ở §Test Cases PASS (fresh run output pasted).
- [ ] Không regression ở suite liên quan.
- [ ] Each fixed defect has a RED→GREEN regression test.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: retriever/router/packet APIs consumed by `src/index/resolveContext.js`, `src/index/taskRouting.js`, and `.claude/ukit/index/*.mjs` mirrors — signatures must remain stable; mirror twins must be re-synced if a shared file changes (drift = defect).

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Largest single audit area (~5.5k lines). `output/index.js` (1.4k) is the
output-compression path — check compression never drops required context
(PROJECT_IMPORTANT §2.1 quality > tokens). `semanticProvider`/`vectorProvider` are
optional-provider paths — verify graceful absence, not crash, when provider
unavailable.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:feature-implementer (Exec005)
- Status: PASS

### Per-file findings (all 18 scope files read)

| File | Finding |
|------|---------|
| retriever.js | clean — RRF/concat merge, lane omission, telemetry all correct; dead `provider.symbols()` enrichment loop noted (result discarded, harmless cache warm — left in place) |
| graph.js | **2 defects**: call-edge dedupe key included callee name not stored on edge → duplicate identical edges; callee file node never added → edges pointing at non-existent nodes. **+1**: `JsonGraphStore._load` threw on corrupt codegraph.json despite never-throws contract |
| freshness.js | clean — git/manifest overlay, branch-keyed snapshots, repair levels all correct (2000-entry non-git cap is documented) |
| providers.js | clean — registry, dispatch, fallback ordering correct; all exports reachable |
| semanticProvider.js | **1 defect**: `#boundedFiles` read `raw.files` but files.json shape is `{items}` → index-wide resolve always returned `[]` |
| vectorProvider.js | clean — hashed embeddings, cosine rank, degrade paths correct |
| router.js | **1 defect**: `PATH_RE` matched english slash-words ("and/or", "n/a") → misrouted explore prompts to targeted |
| packet.js | **1 defect**: `packetToText` never rendered `packet.memory` — analogy-lane output invisible in text mode |
| impact.js | clean logic; removed dead `depthClamped` var |
| invalidation.js | **1 defect**: `drainDirty` dropped `saturated` flag — callers could not detect full-invalidation state (contract violation) |
| diagnostics.js | **1 defect**: `parseCheckLine` returned first stderr line (`<file>:<line>`) as message instead of the SyntaxError line |
| compiler.js | clean — budget fitting, lanes, diagnostics wiring correct |
| analogy.js | **1 defect**: `no-match` omitted whenever memory lane reported a `why` (incl. empty records) even though lanes searched |
| cochange.js | clean — bounded git log, pair mining, threshold edges correct |
| manifest.js | clean — gitignore subset documented, cache validation correct |
| summaries.js | **1 defect**: registry `index-file` provider bound to `process.cwd()` → wrong/absent index when projectRoot ≠ cwd |
| output/index.js | **2 defects**: `sweepTeeCache` overflow computed from scan-capped `entries.length` → maxFiles cap unenforcable (mirror twin already fixed as BUG-C22-10 — ported verbatim); `appendOutputHistory` silently dropped entries with empty command |
| token/index.js | clean — O(n) counting, dedupe, cache normalization correct |

### RED_OUTPUT (pre-fix, 11 failures)

```
 FAIL  tests/audit/codeintel.test.js > corrupt index artifacts (case 2) > truncated codegraph.json → JsonGraphStore yields empty results, no throw
   AssertionError: promise rejected "SyntaxError: Expected ',' or '}' after pr…" instead of resolving
 FAIL  tests/audit/codeintel.test.js > defect regressions (case 5) > D1: TypeScriptSemanticProvider reads files.json items
   AssertionError: expected 0 to be greater than 0
 FAIL  tests/audit/codeintel.test.js > defect regressions (case 5) > D2: buildGraphArtifact dedupes same-file call edges and adds callee file nodes
 FAIL  tests/audit/codeintel.test.js > defect regressions (case 5) > D3: runDiagnostics surfaces the SyntaxError message, not the file-path line
 FAIL  tests/audit/codeintel.test.js > defect regressions (case 5) > D4: router ignores english slash-words — "and/or" does not force targeted mode
 FAIL  tests/audit/codeintel.test.js > defect regressions (case 5) > D5: summarizeFile uses the project index, not process.cwd(), for symbol names
 FAIL  tests/audit/codeintel.test.js > defect regressions (case 5) > D6: findAnalogies reports no-match when lanes searched but nothing matched
 FAIL  tests/audit/codeintel.test.js > defect regressions (case 5) > D7: drainDirty returns { paths, saturated } so callers see full-invalidation state
 FAIL  tests/audit/codeintel.test.js > defect regressions (case 5) > D8: packetToText renders packet.memory entries (analogy lane output)
 FAIL  tests/audit/codeintel.test.js > defect regressions (case 5) > D9: sweepTeeCache enforces maxFiles even when the dir exceeds the scan bound
   AssertionError: expected 28 to be 50
 FAIL  tests/audit/codeintel.test.js > defect regressions (case 5) > D10: appendOutputHistory keeps entries with an empty command string
 Test Files  1 failed (1)   Tests  11 failed | 4 passed (15)
```

### Verification Output (post-fix, fresh run)

```
$ ./node_modules/.bin/vitest run tests/audit/codeintel.test.js tests/core/taskRouter.test.js tests/core/retrieverRrf.test.js tests/core/graphStore.test.js tests/core/impact.test.js tests/core/freshness.test.js tests/core/freshnessIncremental.test.js tests/core/invalidation.test.js tests/core/contextPacket.test.js tests/core/semanticProvider.test.js tests/core/summaries.test.js tests/core/vectorProvider.test.js tests/core/analogy.test.js tests/core/cochange.test.js tests/core/codeintel.test.js tests/index/impactCatalog.test.js tests/index/impactContext.test.js tests/index/retrieverTelemetry.test.js tests/context/detectProviders.test.js
 Test Files  19 passed (19)
      Tests  154 passed (154)
   Duration  3.07s
```

### Files changed

- `src/core/codeintel/semanticProvider.js` — read `raw.items` (files.json shape)
- `src/core/codeintel/graph.js` — call-edge dedupe on (from,to,kind); addFileNode(callee); `_load` catches corrupt JSON
- `src/core/codeintel/diagnostics.js` — parseCheckLine prefers the `*Error` stderr line
- `src/core/codeintel/router.js` — `hasPathMention` with english slash-word stoplist
- `src/core/codeintel/summaries.js` — rebind index-file provider to call rootDir
- `src/core/codeintel/analogy.js` — emit `no-match` when any lane searched
- `src/core/codeintel/invalidation.js` — `drainDirty` returns `{paths, saturated}`
- `src/core/codeintel/packet.js` — `packetToText` renders `## Memory`
- `src/core/codeintel/impact.js` — removed dead `depthClamped`
- `src/core/output/index.js` — ported mirror `sweepTeeCache` (eligible-file overflow); `appendOutputHistory` keeps empty-command entries
- `tests/core/invalidation.test.js` — updated for drainDirty shape
- `tests/audit/codeintel.test.js` — new, 15 tests (cases 1–5 + 11 regressions)

### Note

`drainDirty` return shape changed `string[]` → `{paths, saturated}`; only in-repo callers were tests (updated). Mirror-twin check: `sweepTeeCache` now matches `template_project/.claude/ukit/runtime/output-compression.mjs` verbatim semantics. No other mirror twins exist for codeintel files.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: ./node_modules/.bin/vitest run tests/audit/codeintel.test.js tests/core/taskRouter.test.js tests/core/retrieverRrf.test.js tests/core/graphStore.test.js tests/core/impact.test.js tests/core/freshness.test.js tests/core/freshnessIncremental.test.js tests/core/invalidation.test.js tests/core/contextPacket.test.js tests/core/semanticProvider.test.js tests/core/summaries.test.js tests/core/vectorProvider.test.js tests/core/analogy.test.js tests/core/cochange.test.js tests/core/codeintel.test.js tests/index/impactCatalog.test.js tests/index/impactContext.test.js tests/index/retrieverTelemetry.test.js tests/context/detectProviders.test.js
  result: 19 files / 154 tests pass, 0 fail (fresh re-run by reviewer)
TEST_PLAN_COVERAGE: all-followed — cases 1-5 implemented with real assertions; 10 defect regressions (D1-D10) cover all 11 fixes (impact.js dead-var removal needs no test); RED_OUTPUT contains real assertion failures
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - file: src/core/codeintel/invalidation.js:147 — drainDirty return shape changed string[] → {paths,saturated}; verified zero non-test callers in src/, template_project/, .claude/ (grep confirms) so in-repo safe, but it is a breaking change for any external consumer of the public API — acceptable, noted for release notes
    - file: src/core/codeintel/diagnostics.js:22 — errorLine heuristic /\b\w*Error\b/ picks the first matching stderr line; a source line containing the word "Error" (e.g. `throw new Error(`) printed before the SyntaxError line would be surfaced instead — strictly better than the old file-path line; acceptable
    - file: src/core/codeintel/packet.js:132 — memory entries lacking id/ref render as a bare "- " bullet; cosmetic only
    - executor model unverified — host limitation: only devin/swe-2 available, reviewer == executor model; human please confirm before merge
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: All 11 defects verified against source: files.json {items} shape confirmed at producer (buildIndex.js:421), drainDirty has no non-test callers, sweepTeeCache now verbatim-matches runtime twin output-compression.mjs:442-509 (BUG-C22-10), JsonGraphStore._load honors never-throws contract, addFileNode is idempotent so callee-node fix is safe. No codeintel mirror twins exist; drift check clean.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Host offers only devin/swe-2 — no second model exists for reviewer!=executor or smart-tier review. User approved proceeding under the unverified path after all 15 tasks passed substantive review + verification rerun.
