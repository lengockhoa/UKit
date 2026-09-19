# SPEC — C26: Memory v2 + Code Intelligence Plane (P0 foundation)

Goal: modernize `ukit` memory and lay the Code Intelligence Plane foundation to reduce token spend and raise result quality. Cycle C26 implements the **P0 slice only**; later slices are queued in `INDEX.md` (CI-2xx, CI-3xx).

## 0. Locked decisions

1. Full roadmap built as tasks; future cycles queued in `INDEX.md`.
2. Old memory upgraded **in place + migration**: internals of `src/core/memory/` move to the 4-type model; `.ukit/storage/memory/` location and all `ukit memory *` subcommands stay working; a migration converts old-format records.
3. LSP/semantic layer is **contract-only** this cycle — provider interfaces, no new runtime deps, no tree-sitter/LSP binaries.
4. License rule: no GitNexus (PolyForm Noncommercial) or Serena (GPL) code copying — adapter/interface design only.

## 1. Module layout (all paths relative to repo root)

New code goes under `src/core/codeintel/` for the plane, and alongside existing files under `src/core/memory/` for memory v2. Exact file list:

| File | Purpose | Status |
|---|---|---|
| `src/core/memory/records.js` | Memory v2 record schema: validate/normalize/create, status transitions | NEW |
| `src/core/memory/storeV2.js` | Records persistence: `.ukit/storage/memory/v2/records.json`, atomic write, CRUD | NEW |
| `src/core/memory/migrate.js` | Old-format → v2 migration (§4), backup, marker | NEW |
| `src/core/memory/store.js` | Legacy facade — delegates to storeV2, preserves all exported signatures | MODIFIED |
| `src/core/memory/retrieval.js` | Retrieval over v2 records + `getContextInjection` | MODIFIED |
| `src/core/memory/hygiene.js` | Kept; re-used by migration for archive caps | unchanged |
| `src/core/codeintel/packet.js` | Context Packet v1 contract: build/validate (§5) | NEW |
| `src/core/codeintel/router.js` | Task Router v1, rule-based, modes `none|peek|targeted|explore|impact|deep_flow|analogy` (§6) | NEW |
| `src/core/codeintel/freshness.js` | Snapshot identity `HEAD+overlay+config` hash, L0 guard, L1–L4 levels (§7) | NEW |
| `src/core/codeintel/providers.js` | `SyntaxProvider`/`SemanticProvider` contracts + built-in `IndexFileSyntaxProvider` (§8) | NEW |
| `src/core/codeintel/retriever.js` | Hybrid Retriever v1: exact + symbol + BM25-lite over index artifacts | NEW |
| `src/core/codeintel/compiler.js` | Context Compiler: `peek→expand→read`, L0–L5, token budget, emits Context Packet | NEW |
| `src/core/codeintel/manifest.js` | Scanner: file manifest + ignore + per-file content hash (sha1) | NEW |
| `src/cli/commands/code.js` | `ukit code peek|search|context|impact` | NEW |
| `src/cli/commands/indexTools.js` | Add `status`, `doctor` subcommands (owned by TASK-011) | MODIFIED |
| `src/cli/commands/memory.js` | Add `v2` ops (`v2 list|show|promote|stale|migrate`); old subcommands unchanged (owned by TASK-009) | MODIFIED |
| `src/cli/index.js` | Route `code` command (owned by TASK-011) | MODIFIED |
| `src/core/runtimePaths.js` | Add `memoryV2Dir`, `memoryV2RecordsPath` (owned by TASK-002 only). Freshness/manifest paths derive from existing `getIndexDir()` in `src/index/paths.js` — no runtimePaths change needed there | MODIFIED |
| `src/core/runtimeConfig.js` | Add `codeIntel.*`, `memoryV2.*` defaults + validation (§9) | MODIFIED |
| `scripts/bench/goldTasks.json` | Gold-task benchmark corpus skeleton (§10) | NEW |
| `scripts/bench/runGold.mjs` | Benchmark harness runner skeleton | NEW |
| `templates/ukit/storage/config.json` | Ship `codeIntel`/`memoryV2` default blocks | MODIFIED |

Naming rule for the whole cycle: module `codeintel` (one word, lowercase) on disk; CLI surface `ukit code …` and `ukit index …`.

## 2. Memory v2 record schema (`src/core/memory/records.js`)

```jsonc
{
  "id": "mem_<12 hex>",                    // crypto.randomBytes(6).toString('hex')
  "type": "project_rule | derived_fact | episode | procedure",
  "scope": "repo | branch | task | session | user",
  "text": "string, non-empty",
  "provenance": "string — where it came from (see §4/§8)",
  "source_fingerprint": "string | null — hash of the source evidence it was derived from",
  "confidence": 0.0,                       // number 0..1
  "created_by": "string — 'user' | 'migration' | 'agent:<id>' | 'system'",
  "created_at": 0,                          // epoch ms
  "valid_until": null,                      // epoch ms | null = no expiry
  "status": "active | stale | contradicted | archived",
  "project_id": "string | null",            // repo linkage for scope!=user
  "meta": {}                                // free-form bag (e.g. legacy id, branch, task id)
}
```

Exported API (exact signatures — other tasks consume these):

```js
createRecord({ type, scope, text, provenance, sourceFingerprint?, confidence?, createdBy, projectId?, validUntil?, meta? }) → record   // validates + defaults
validateRecord(record) → { ok: boolean, errors: string[] }
normalizeRecord(raw) → record | null        // best-effort coerce, null when unrecoverable
isRecordUsable(record, now = Date.now()) → boolean  // status==='active' && (valid_until==null || valid_until>now)
RECORD_TYPES, RECORD_SCOPES, RECORD_STATUSES    // frozen enums
```

## 3. Memory v2 store (`src/core/memory/storeV2.js`)

- Storage: single JSON document `.ukit/storage/memory/v2/records.json` → `{ schemaVersion: 2, records: [...] }`. **Justification for JSON over SQLite/FTS5**: package ships exactly one runtime dep (`yaml`); adding `better-sqlite3` forces a native build on every `ukit install`, and `node:sqlite` requires Node ≥22.5 (engines say ≥20). A single atomic JSON file keeps the dep-free contract; FTS is approximated by the existing tokenizer in retrieval. Revisit at CI-3xx if corpora outgrow it.
- Writes go through `writeJson` (`src/core/fileOps.js` atomic tmp+rename). Read-modify-write per op; no interprocess lock needed at this scale (fileOps already handles tmp-write races).
- Exported API:

```js
loadRecords(projectRoot) → record[]                 // tolerant: skips invalid, counts them
saveRecords(projectRoot, records) → void
addRecord(projectRoot, recordInput) → record
updateRecord(projectRoot, id, patch) → record | null   // patch may change status/confidence/text/meta
getRecord(projectRoot, id) → record | null
queryRecords(projectRoot, { type?, scope?, status?, projectId? }) → record[]
stats(projectRoot) → { total, byType, byStatus, invalidSkipped }
```

- **Lazy-migration hook lives here, not in the facade.** Read ops (`loadRecords`, `queryRecords`, `stats`) first call an internal `ensureMigrated(projectRoot)`: when `memoryV2.autoMigrate` is on, `v2/records.json` is absent, and `needsMigration(projectRoot)` (§4) is true, it runs `runMigration` before reading. Because the hook sits inside the store every consumer — `retrieval.js`/`getContextInjection`, the `store.js` facade, CLI — triggers migration on first read; no consumer can bypass it. `migrate.js` is **lazy-required inside `ensureMigrated`** to avoid the storeV2↔migrate import cycle (`runMigration` writes via `saveRecords`). Result is cached per-process per projectRoot so the check is one-shot.

## 4. Migration (`src/core/memory/migrate.js`)

Trigger: lazily on the first storeV2 read — `ensureMigrated` in `storeV2.js` (§3) fires `needsMigration→runMigration` when `v2/records.json` is absent **and** legacy files exist, so first `getContextInjection`/`listMemoryItems`/any `ukit memory` call all converge on the same path; explicit via `ukit memory v2 migrate`. Idempotent: writes `.ukit/storage/memory/v2/migrated-from-v1.json` marker `{migratedAt, counts, backupDir}`; re-run is a no-op. Before writing, copies legacy memory dir to `.ukit/storage/memory/v1-backup-<ts>/`. Legacy files are **left in place** (read-compat preserved; store.js facade reads v2 when present, falls back to legacy reads otherwise).

Mapping table (old → new):

| Old location | Old shape | New `type` | `scope` | `confidence` | `provenance` | Notes |
|---|---|---|---|---|---|---|
| `user.json` `rules[]` | string | `project_rule` | `user` | 1.0 | `legacy:user-rules` | one record per rule |
| `user.json` `preferences{}` | key→value | `derived_fact` | `user` | 1.0 | `legacy:user-preferences` | text = `"k = v"` |
| `projects/*.json` `conventions[]` | string | `project_rule` | `repo` | 0.9 | `legacy:conventions` | project_id = file id |
| `projects/*.json` `activeRules[]` | string | `project_rule` | `repo` | 1.0 | `legacy:activeRules` | |
| `projects/*.json` `decisions[]` | `{what,why}` | `derived_fact` | `repo` | 0.9 | `legacy:decisions` | text = `what — why` |
| `projects/*.json` `architecture`/`techStack[]` | string/array | `derived_fact` | `repo` | 0.8 | `legacy:project-profile` | |
| `projects/*.json` `patternCandidates[]` status=pending | object | `derived_fact` | `task` | 0.4 | `legacy:pattern-candidate` | meta.legacyStatus preserved |
| `projects/*.json` `patternCandidates[]` status=approved | object | `project_rule` | `repo` | 0.9 | `legacy:pattern-candidate` | |
| `projects/*.json` `patternCandidates[]` status=rejected | object | `derived_fact` | `task` | 0.4, status `archived` | `legacy:pattern-candidate` | kept for provenance |
| `sessions/*.json` (+ `*.archive.json`) | session object | `episode` | `session` | 0.7 | `legacy:session` | text = taskDescription+outcome+keyActions digest; `valid_until = created_at + memoryV2.episodeTtlDays` |

`source_fingerprint` for all migrated records = `sha1("v1:"+type+":"+normalizedText)`.

Exported API:

```js
needsMigration(projectRoot) → boolean
runMigration(projectRoot, { dryRun? } = {}) → { migrated: number, skipped: number, markerPath, backupDir } // no-op when marker exists; dryRun reports would-be counts without writing records/marker/backup
```

## 5. Context Packet v1 (`src/core/codeintel/packet.js`)

JSON-serializable contract (YAML render optional later):

```jsonc
{
  "version": 1,
  "repo": "<absolute root>",
  "snapshot": "<freshness identity hash §7>",
  "task_type": "<router mode §6>",
  "freshness": { "level": "L0..L4", "headSha": "…", "overlayHash": "…", "configHash": "…", "stale": false },
  "budget": { "requested": 4000, "used": 0 },
  "anchors": [{ "path": "src/…", "line": 0, "symbol": "…" }],
  "evidence": [{ "level": "L0|L1|L2|L3|L4", "source": "index|file|git|memory", "path": "…", "why": "…", "excerpt": "…" }],
  "relations": [{ "from": "…", "to": "…", "kind": "imports|calls|tests|cochange", "confidence": 0.0, "provider": "…" }],
  "tests": ["tests/…"],
  "memory": ["mem_…"],
  "omitted": [{ "what": "…", "why": "budget|low-confidence|stale" }],
  "next_actions": ["…"]
}
```

API:

```js
createPacket({ repo, snapshot, taskType, budget }) → packet
validatePacket(packet) → { ok, errors }
addEvidence(packet, evidence) → packet      // enforces shape + appends
packetToText(packet) → string               // human/LLM-facing render (## Anchors / ## Evidence / …)
```

`packetToText` is what `ukit code context` prints; injection format stays compatible with `## Previous Context` conventions.

## 6. Task Router v1 (`src/core/codeintel/router.js`)

Rule-based gate, no model calls. Input: `{ prompt, hasError?, filesHinted?, flags }`. Output: `{ mode, reasons[], budget, depth }`.

Rules table (first match wins, top→bottom):

| # | Signal | Mode | Default budget |
|---|---|---|---|
| 1 | `flags.mode` forced | that mode | per-mode |
| 2 | trivial signals (typo/label/rename/toggle, ≤1 file hinted, no error) | `none` | 0 |
| 3 | explicit path/symbol mention, clear scope | `targeted` | 2000 |
| 4 | error signature / stack / "bug|crash|failing|regression" | `impact` | 3000 |
| 5 | "where|how does|find|explore|understand" open-ended | `explore` | 4000 |
| 6 | "refactor|migrate|flow|end-to-end|trace" cross-cutting | `deep_flow` | 6000 |
| 7 | "similar to|analogy|like X" pattern search | `analogy` | 4000 |
| 8 | fallback: single-file verb | `peek` | 500 |
| 9 | fallback otherwise | `explore` | 4000 |

`none` means the compiler returns a packet with empty evidence — **selective retrieval may return NONE**; never fabricate context.

API:

```js
routeTask({ prompt, hasError?, filesHinted?, flags? }) → { mode, reasons, budget, depth }
ROUTER_MODES // frozen
```

`deep_flow` and `analogy` are routed but degrade gracefully: retriever v1 has no graph/embedding lanes, so the packet records `omitted: [{what:'graph evidence', why:'provider unavailable'}]` — contract now, capability later (CI-2xx).

## 7. Freshness identity (`src/core/codeintel/freshness.js`)

- `headSha` = `git rev-parse HEAD` (fallback `'nogit'` when not a repo — spawn with 3s timeout, never throw).
- `overlayHash` = sha1 over sorted `path:mtime:size` of files **dirty vs HEAD** (`git status --porcelain`); non-git → hash of manifest mtimes for index-covered files, capped at 2000 entries.
- `configHash` = sha1 of canonical JSON of `{codeIntel, memoryV2, compact.enabled}` from runtime config + `INDEX_SCHEMA_VERSION`.
- `identity = sha1(headSha + '|' + overlayHash + '|' + configHash)` hex.
- Levels: `L0` query-time guard (recompute identity, compare to snapshot stored in `.cache/index/freshness.json`); `L1` file refresh (dirty overlay only); `L2` batch incremental (existing `tryIncrementalIndexUpdate`); `L3` semantic refresh (contract only — providers return `unsupported`); `L4` full rebuild (`buildCodeIndex`).
- API:

```js
computeIdentity(projectRoot) → { identity, headSha, overlayHash, configHash }
readSnapshot(projectRoot) → snapshot | null
writeSnapshot(projectRoot, snapshot) → void
guardLevel(projectRoot, { maxLevel = 'L0' }) → { identity, snapshot, stale, recommendedLevel } // stale→recommendedLevel is lowest L that repairs it
```

`ukit index status` prints these fields; `ukit index doctor` runs guardLevel + artifact schema checks and exits non-zero on `recommendedLevel >= L2`.

## 8. Provider contracts (`src/core/codeintel/providers.js`)

```js
// Contract (JSDoc-typed, plain objects):
// SyntaxProvider.name, .supports(filePath)→bool, .symbols(filePath, src)→[{name,kind,line}], .outline(filePath, src)→[{kind,line}]
// SemanticProvider.name, .capabilities()→{defs:bool,refs:bool,types:bool}, .resolve(symbol, ctx)→edge[]|null
// Every returned edge: {from,to,kind,confidence,provider,evidence,snapshot}
registerProvider(provider) / listProviders() / getSyntaxProvider(filePath) / getSemanticProvider()
class UnsupportedOperation extends Error {}
```

Built-in `IndexFileSyntaxProvider` adapts existing `.cache/index/` artifacts (`symbols.json`, `files.json` via `src/index/queryIndex.js` `getFileOutline`) — zero new parsing. `NullSemanticProvider` returns `capabilities(){defs:false,…}` and `resolve()→null`. This is the LSP adapter seam: a future `LspSemanticProvider` implements the same contract (CI-2xx).

## 9. Config additions (`src/core/runtimeConfig.js` + `templates/ukit/storage/config.json`)

Namespaced blocks, deep-merged by existing `mergeObjects` (no mergeStrategy conflicts — additive keys only, never touch existing keys):

```jsonc
"codeIntel": {
  "enabled": true,
  "router": { "enabled": true, "defaultMode": "auto" },
  "budgets": { "peek": 500, "targeted": 2000, "impact": 3000, "explore": 4000, "deep_flow": 6000, "analogy": 4000 },
  "freshness": { "guardLevel": "L0", "autoRefresh": false },
  "retriever": { "limit": 20, "bm25": { "k1": 1.2, "b": 0.75 } },
  "providers": { "semantic": "null" }
},
"memoryV2": {
  "enabled": true,
  "autoMigrate": true,
  "episodeTtlDays": 90,
  "promotion": { "episodeToRuleRequiresApproval": true },
  "recall": { "maxRecords": 8 }
}
```

Validation: booleans boolean, budgets positive numbers, `guardLevel` ∈ L0–L4, `defaultMode` ∈ `auto|<mode>`; invalid → `inspectRuntimeConfig` error lines (same pattern as existing validators). `ukit update` safety: runtime-only code lives in `src/` (never ships to installed projects' `.claude/`); `templates/ukit/storage/config.json` gets the new keys with `{{ukit.version}}` unchanged; installed projects merge defaults via `buildDefaultRuntimeConfig`, so missing keys on old installs are safe.

## 10. Benchmark harness skeleton (`scripts/bench/`)

- `goldTasks.json`: array of `{id, prompt, expectedMode, expectedAnchors[], maxTokens}` — 5 seed cases covering `none|peek|targeted|impact|explore`.
- `runGold.mjs`: loads corpus, runs `routeTask` + compiler `peek`, asserts mode + anchor presence + budget, prints scorecard table; exits 0 on all-pass. CI-3xx adds score aggregation.

## 11. `ukit memory` CLI compat + v2 ops

Old subcommands (`list, propose, approve, reject, hygiene, search, recall, forget, export`) keep identical output shapes — they now read through the facade (v2 records when migrated). New:

```
ukit memory v2 list [--type t] [--scope s] [--status st]
ukit memory v2 show <id>
ukit memory v2 promote <id>        # derived_fact/episode → project_rule (explicit approval)
ukit memory v2 stale <id>          # mark status=stale
ukit memory v2 migrate [--dry-run]
```

`ukit code`:

```
ukit code peek <path> [--lines a-b]
ukit code search "<query>" [--limit n]
ukit code context "<task>" [--mode m] [--budget n] [--json]
ukit code impact <path|symbol>
ukit index status | doctor
```

`ukit code impact` v1 = reverse-import edges from existing `imports.json`/`relations.json` artifacts (1-hop default, confidence+provider+snapshot on every edge); deeper impact lands CI-2xx.
