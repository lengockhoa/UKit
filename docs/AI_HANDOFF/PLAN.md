# PLAN — C26: Memory v2 + Code Intelligence Plane (P0 foundation)

## §1 Intent

Modernize `ukit`'s memory and add a Code Intelligence Plane per the advisor research doc — reduce token spend, raise result quality. This cycle lands the **P0 foundation slice** only; CI-2xx/CI-3xx are queued in `INDEX.md` for future cycles.

Locked user decisions (from P1):

1. Build the FULL roadmap as tasks — no task/cycle cap; future cycles queue in `INDEX.md`.
2. Old memory: **upgrade in-place + migration** — replace internals of `src/core/memory/` with the 4-type model (`project_rule | derived_fact | episode | procedure`), keep `.ukit/storage/memory/` + all `ukit memory *` subcommands compatible, ship a migration for old-format records.
3. LSP/semantic layer: **contract-only** this cycle — provider interfaces, zero new runtime deps.
4. License rule: no GitNexus (PolyForm Noncommercial) or Serena (GPL) code copying — adapter/interface design only.

## §2 Scope

In scope (11 tasks, 3 waves):

- Memory v2: record schema, JSON store, old→new migration, legacy facade (CLI compat), retrieval/`getContextInjection` upgrade, `ukit memory v2` ops.
- Code Intelligence Plane foundation: Context Packet v1 contract, Task Router v1 (rule-based, incl. `none`), freshness identity (`HEAD+overlay+config`, L0 guard), provider contracts + index-backed SyntaxProvider, manifest scanner, hybrid retriever v1, Context Compiler (`peek→expand→read`, L0–L5, budgets).
- CLI surface: `ukit code peek|search|context|impact`, `ukit index status|doctor`.
- Benchmark/gold-task harness skeleton (`scripts/bench/`).
- Config: namespaced `codeIntel.*` + `memoryV2.*` in runtime config defaults + shipped template.

Out of scope this cycle: real LSP/tree-sitter, embeddings, RRF rerank, graph lanes, co-change mining, SCIP/PDG, MCP adapter, procedural fingerprints (→ CI-2xx/CI-3xx).

## §3 Approach

- **Where code lives**: plane code under `src/core/codeintel/` (new dir), memory v2 alongside `src/core/memory/`, CLI under `src/cli/commands/`. All runtime-only — nothing new ships via `templates/` except config defaults.
- **Store choice: JSON, not SQLite.** Package ships one dep (`yaml`); `better-sqlite3` adds a native build to every `ukit install`, `node:sqlite` needs Node ≥22.5 vs our `>=20` engines. Single atomic `records.json` (tmp+rename via `fileOps.writeJson`) preserves the dep-free contract; full-text search is approximated by the existing tokenizer. Revisit at CI-3xx.
- **In-place upgrade**: `store.js` keeps every exported signature and becomes a facade over `storeV2.js` once migration lands; `retrieval.js` ranks v2 records but keeps `getContextInjection`'s `## Previous Context` output shape + prompt-cache keys (`memory-recall-v1` family stays valid).
- **Migration**: lazy via `ensureMigrated` inside `storeV2`'s read path (every consumer — retrieval, facade, CLI — triggers it on first read) + explicit (`ukit memory v2 migrate [--dry-run]`), idempotent via marker file, backup to `v1-backup-<ts>/` first, legacy files left untouched for read-compat. Mapping per SPEC §4.
- **Extending, not forking, the index**: freshness layer wraps existing `buildIndex.js`/`isIndexStale` artifacts in `.cache/index/`; `IndexFileSyntaxProvider` reads `symbols.json` via `queryIndex.getFileOutline` — zero new parsers.
- **Atomic snapshot publish**: reuse `buildCodeIndex`'s already-atomic artifact writes; freshness.json written after artifacts.
- **ukit-update safety**: `runtimeConfig.mergeObjects` deep-merge means new `codeIntel`/`memoryV2` keys are purely additive; installed projects without them get defaults from `buildDefaultRuntimeConfig`.

Dependency waves (no two same-wave tasks share a Target File):

- **Wave 0** (independent foundations): TASK-001 records.js, TASK-003 packet.js, TASK-005 providers.js, TASK-007 router.js.
- **Wave 1** (depend on W0): TASK-002 storeV2+migrate (dep 001), TASK-004 freshness.js, TASK-006 retrieval upgrade (dep 001, 002 — lands after 002 within the wave), TASK-008 manifest+retriever (dep 003,005).
- **Wave 2** (integration/CLI): TASK-009 store facade+migration CLI (dep 002), TASK-010 compiler (dep 003,004,007,008), TASK-011 CLI+bench skeleton (dep 009,010).

## §4 Test Plan

Per-task cases live in each task file; suite-level coverage:

- **Happy paths**: create/validate/persist v2 record; migrate a populated legacy memory dir (user+project+session+patternCandidates); `getContextInjection` returns `## Previous Context` over migrated records; router maps "fix typo in README" → `none`, "TypeError in store.js" → `impact`; compiler emits valid Context Packet within budget; `ukit code peek` prints outline.
- **Edge cases (≥2 per task, different classes)**: corrupt `records.json` line → skipped + counted; migration re-run → no-op; empty memory → injection `''`; non-git dir → `headSha:'nogit'`; budget 0 → packet `omitted` records reason; router `none` mode → empty evidence (never fabricated); missing index artifacts → retriever returns `[]`, packet notes `omitted`.
- **Regression**: `tests/core/memoryRetrieval.test.js`, `tests/core/patternCandidates.test.js`, `tests/core/sessionArchiveBound.test.js`, `tests/cli/memoryCommand.test.js`, `tests/cli/indexTools.test.js` must stay green — CLI-compat is the contract.

## §5 Verification Commands

```bash
yarn test                                          # full suite (vitest)
yarn test tests/core tests/cli tests/index         # touched-area sweep
yarn test tests/core/memoryV2.test.js tests/core/memoryMigration.test.js tests/core/contextPacket.test.js tests/core/taskRouter.test.js tests/core/freshness.test.js tests/core/codeintel.test.js tests/cli/codeCommand.test.js tests/scripts/benchSkeleton.test.js
node ./bin/ukit memory list                        # manual CLI smoke
node ./bin/ukit index status && node ./bin/ukit code peek src/cli/index.js
node scripts/bench/runGold.mjs                     # gold-task harness
```

## §6 Acceptance

- [ ] All 11 task files reach `done` (tests pass + reviewer verdict per task).
- [ ] Every `ukit memory` legacy subcommand produces compatible output post-migration.
- [ ] `ukit code` + `ukit index status|doctor` work on this repo and on a no-git, no-index fixture dir (degrade, never crash).
- [ ] Context Packet v1 validates against SPEC §5 schema in tests.
- [ ] Zero new runtime dependencies (`package.json` `dependencies` unchanged).
- [ ] `yarn test` green; no unrelated files touched.
- [ ] `INDEX.md` carries CI-2xx/CI-3xx queued groups; `ACTIVE.md` updated per phase.

---

## Planner Report

- PLANNER_MODEL: claude-opus-4-6
- Date: 2026-09-19 · Cycle: C26 · Base: main
- Tasks created: TASK-001..TASK-011 (waves W0/W1/W2 above)
- Spec: `docs/AI_HANDOFF/SPEC.md` · Queued future groups: CI-201..206, CI-301..305 in `INDEX.md`
- Notes: store = JSON (dep-free, SPEC §3); semantic/LSP = contract-only per locked decision 3.
- PLAN_REVIEW: Approved by claude-opus-4-6

## Plan Review Log

### Round 1 — 2026-09-19
REVIEWER_MODEL: claude-opus-4-6
VERDICT: Issues Found
FINDINGS:
  critical: none
  important: Lazy-migration trigger gap — SPEC §4 requires migration to fire on first `getContextInjection`, but TASK-006 switches `retrieval.js` to read `storeV2.queryRecords` directly while the `needsMigration→runMigration` hook only lands in TASK-009's `store.js` facade. If `getContextInjection` bypasses `store.js`, the injection path never triggers migration. Fix: route injection reads through the facade, or add the `needsMigration` call to TASK-006 scope.
  minor: TASK-006 declares a dependency on same-wave TASK-002 (task file calls it "soft"; PLAN §3 wave list shows only dep 001) — harmless but wave semantics inconsistent. Also `ukit memory v2 migrate --dry-run` (SPEC §11) has no test case in TASK-009.
FIXES APPLIED (2026-09-19):
  important → lazy `needsMigration→runMigration` hook moved into `storeV2.ensureMigrated` (read path) per SPEC §3/§4; TASK-002/006/009 updated to match.
  minor → TASK-006 Dependencies now formally lists TASK-002 (same-wave, lands after 002); PLAN §3 + INDEX.md wave lists updated.
  minor → `runMigration({dryRun?})` added to SPEC §4/TASK-002; `v2 migrate --dry-run` test case added to TASK-009 (#5).

### Round 2 — 2026-09-19
REVIEWER_MODEL: claude-opus-4-6
VERDICT: Approved
FINDINGS:
  critical: none
  important: none
  minor: TASK-006 Interfaces line attributes `listMemoryItems` compat behavior to retrieval.js — it is actually a store.js facade export (TASK-009); doc nit only, no plan impact.
