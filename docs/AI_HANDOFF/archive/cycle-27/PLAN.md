# PLAN — C27: Code Intelligence Plane — P1 depth (CI-201..206)

## §1 Intent

Execute queued group **CI-201..206** from `INDEX.md` (P1 — Code Intel depth). User instruction (2026-09-19): "tiếp tục chạy hết full toàn bộ các cycle" — run all remaining queued cycles autonomously. No new questions; C26 locked decisions apply verbatim (no new runtime deps, LSP/tree-sitter contract-only, license rule).

## §2 Scope

In scope (6 tasks, 3 waves):

- CI-201 semantic provider real impl (dep-light, optional `typescript` import, degrade-safe)
- CI-202 RRF hybrid rerank across retriever lanes
- CI-203 impact/trace depth (2-hop+, import+call edges) via new `impact.js`
- CI-204 incremental overlay + per-branch snapshot isolation in freshness
- CI-205 post-edit invalidation hooks (`invalidation.js`, dirty-set)
- CI-206 post-edit diagnostics feed into packet `next_actions` + CLI wiring (`code.js`)

Out of scope (stays queued): CI-301..305 (embeddings, analogy, co-change, summaries, SCIP/PDG), DOC-2xx/3xx.

## §3 Approach

- New code in `src/core/codeintel/` (semanticProvider, impact, invalidation, diagnostics); modifications to retriever/freshness/compiler/packet/code.js kept additive.
- **Zero new deps enforced**: semantic provider uses dynamic `import()` with injectable loader for tests; absence of `typescript` → `available()===false`, callers fall back to syntax lane. It implements the **existing** SemanticProvider contract (`capabilities()`/`resolve()`) — not new `references()`/`definition()` methods (planner correction vs first SPEC draft).
- RRF default-on but weight-configurable; `merge:'concat'` escape hatch preserved for determinism tests (bit-for-bit C26 anchor order).
- Freshness incremental path reuses `snapshot.overlayEntries` for proven-unchanged paths; dirty set (`dirty.json` contract, CI-205) ∪ git porcelain ∪ manifest diff decide what to re-stat. Non-git without an active dirty set still stats all manifest paths live — C26 R4.5 invariant (live `fs.stat`, never stored mtimes) preserved.
- File-conflict discipline: `code.js`/`compiler.js`/`packet.js`/`runtimeConfig.js`/template config owned solely by CI-206 (wave 2); `retriever.js` solely CI-202 (wave 1); `freshness.js` solely CI-204 (wave 0). All earlier-wave code reads new `codeIntel.*` keys defensively with in-code defaults — only CI-206 edits `runtimeConfig.js`.
- Same-wave coupling: CI-204↔CI-205 share only the `dirty.json` on-disk contract (no module imports); CI-203 duplicates the ~10-line specifier resolver instead of importing from same-wave `retriever.js`.

## §4 Test Plan (TDD)

Per-task test files:

| Task | Test file | Coverage |
|---|---|---|
| CI-201 | `tests/core/semanticProvider.test.js` | degrade path (no ts), injected-loader happy path, contract conformance vs `providers.js` |
| CI-202 | `tests/core/retrieverRrf.test.js` | RRF merge order, weight effect, missing-lane skip (edge), single-lane equivalence (edge) |
| CI-203 | `tests/core/impact.test.js` | 2-hop dependents, depth cap truncation, direction=dependencies, empty-seed (edge), cycle-safe BFS (edge) |
| CI-204 | `tests/core/freshnessIncremental.test.js` | incremental==full identity on clean tree, dirty-path restat, branch isolation (two branch keys), detached HEAD (edge) |
| CI-205 | `tests/core/invalidation.test.js` | notifyEdit persists dirty set, drainDirty clears, concurrent notify merges (edge), missing file (edge) |
| CI-206 | `tests/core/diagnostics.test.js` | syntax error → next_actions diagnostic, dirty → stale action, clean run → no diagnostic entries, timeout bound (edge), non-js/json file skipped (edge) |

Wave boundaries: full `yarn test` per wave (regression net). Targeted `yarn vitest run <file>` per task RED/GREEN.

## §5 Verification Commands

- Per task: `./node_modules/.bin/vitest run tests/core/<taskTest>.test.js`
- Wave boundary: `yarn test`
- Surface check: `node bin/ukit.js code impact --depth 3 src/cli/index.js` and `node bin/ukit.js code context "router" --diagnostics` smoke-run at cycle end.

## §6 Acceptance Criteria

- All 6 tasks `done` with Executor Report + Reviewer Verdict per task file.
- Full suite green at every wave boundary and at cycle close.
- `ukit code impact --depth N` and diagnostics-fed `next_actions` demonstrably work.
- No new entries in `package.json` dependencies.
- INDEX.md updated; C27 archived to `archive/cycle-27/`; WORKLOG entry.

## §7 Task split

- **Wave 0** (independent): CI-201 `semanticProvider.js`, CI-204 `freshness.js`, CI-205 `invalidation.js`
- **Wave 1**: CI-202 `retriever.js` (dep: none — RRF is internal), CI-203 `impact.js` (dep: index artifacts; reads retriever lane outputs only via index)
- **Wave 2**: CI-206 `diagnostics.js` + `compiler.js` + `packet.js` + `code.js` + `runtimeConfig.js` + template config (dep: CI-203 impact depth, CI-205 dirty set, CI-202 merged lanes)

## Plan Review Log

- 2026-09-19 planner self-audit: file-conflict check clean (no same-wave shared target files); CI-203 kept out of `retriever.js` to preserve wave-1 parallelism with CI-202.
- 2026-09-19 planner round 2 (vs code): draft SPEC used `references()/definition()` — does not match existing SemanticProvider contract (`capabilities()`/`resolve()`); corrected to SPEC §2. `packet.js` added to CI-206 targets (object `next_actions` render). `runtimeConfig.js` edits consolidated into CI-206. `notifyEdit` packet-cache claim dropped (no packet cache exists). Compiler uses non-destructive `readDirty`, not `drainDirty`.

---

## Planner Report

- PLANNER_MODEL: claude-opus-4-6
- Date: 2026-09-19 · Cycle: C27 · Base: main
- Tasks created: TASK-201..TASK-206 (waves W0/W1/W2 above)
- Spec: `docs/AI_HANDOFF/SPEC.md` (15 sections, verified against current `src/core/codeintel/*` sources)
- Queued future groups: CI-301..305, DOC-201..206, DOC-301..305 in `INDEX.md` (untouched)
- Notes: zero new runtime deps; semantic provider conforms to C26 contract; C26 non-git live-stat freshness invariant preserved via dirty-set-gated incremental path.
- PLAN_REVIEW: Approved by claude-opus-4-6
