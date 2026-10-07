# Owners inventory — C56 DR-00a (FR-001)

Baseline: `ce5d17948f49b046f3cd541b75074a866a0c2c22` (worktree HEAD at write time,
ancestor of `main`). Every `path:line` evidence ref was re-verified against the
working tree at write time — line numbers drift, so the consistency test
(`tests/consistency/ownersInventory.test.js`) re-checks existence and range.

| Owner area | Owner path | Evidence | Role (one line) |
|---|---|---|---|
| routing | `src/index/taskRouting.js` | `src/index/taskRouting.js:626` | `deriveTaskRoute` resolves the in-process route: contract, risk profile, mode order, model tier, advisory blocks. |
| execution contracts | `src/core/executionContracts.js` | `src/core/executionContracts.js:25` | `EXECUTION_CONTRACTS` is the single source of truth for per-mode budgets, verification policy, and completion evidence. |
| decision client | `src/decision/client.js` | `src/decision/client.js:121` | `createDecisionClient` is the typed client for the local `unic-decision` model (bounded classify/select/rank/score, circuit breaker, typed outcomes). |
| decision registry | `src/decision/registry.js` | `src/decision/registry.js:61` | `DECISION_REGISTRY` catalogs every consequential nondeterministic AI choice; metadata only — it is not a second router. |
| Stop ledger | `template_project/.claude/ukit/runtime/execution-ledger.mjs` | `template_project/.claude/ukit/runtime/execution-ledger.mjs:1789` | `evaluateCompletion` is the Stop-gate ledger: receipts, continuation budgets, verification-loop and vibecode liveness breakers. |
| resumable run | `template_project/.claude/ukit/runtime/resumable-run.mjs` | `template_project/.claude/ukit/runtime/resumable-run.mjs:35` | `RESUMABLE_RUN_SCHEMA_VERSION` / `validateResumableRun` own the compact per-task run record that survives compaction/interruption. |
| memory v2 | `src/core/memory/` | `src/core/memory/storeV2.js:63` | `loadRecords`/`saveRecords`/`mutateRecordStore` own the atomic v2 records document plus lazy v1→v2 migration under the shared file lock. |
| diagnostics | `scripts/bench/data-foundation.mjs` | `scripts/bench/data-foundation.mjs:524` | `main` is the observability bench harness: deterministic corpus fixture, recorder, analytics rebuild, golden-corpus policy evaluation. |

## Notes

- `memory v2` is a directory owner (`src/core/memory/`); the evidence ref pins
  `storeV2.js`, the record-document core. Sibling modules (`recordStore.js`,
  `migrate.js`, `retrieval.js`, `userMemory.js`, `deltaOverlays.js`,
  `learningCandidates.js`, `hygiene.js`) share the area.
- `diagnostics` covers the data-foundation observability bench surface; the
  C56 decision-runtime baseline runner is produced by TASK-004 this cycle and
  joins this area on completion.
- No owner area is claimed without a resolving `path:line` ref; anything not
  listed here is unowned for the purposes of the G0 verdict (FR-008).
