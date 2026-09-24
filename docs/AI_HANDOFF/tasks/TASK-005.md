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

(planner note: append milestone entries per template contract)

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
