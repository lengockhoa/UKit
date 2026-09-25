# SPEC — C60 ukit-memory W4 (JSON branch): RMW hardening, bounded index, backup/restore, migration separation

Cycle C60 · 2026-09-25 · Baseline: UKit `3.0.8` @ `0f172245` (main).
Blueprint: `docs/AI_HANDOFF/queued/ukit-memory/PLAN.md` §W4 (M04-J1 + M04-01).
Gate G3 verdict: `json` — `docs/AI_HANDOFF/inventory/g3-verdict.{md,json}`
(C59). M04-S1/S2 (SQLite EXP) are **out of scope** per that verdict.
W1 delivered (C57): `projectIdentity.js`, `policy.js`, typed loader.
W2 delivered (C58): `mutateMemory.js`, `writeGuard.js`,
`writeClassification.js`, durability/tombstones/fsync, lifecycle purge, CLI
write ops. W3 delivered (C59): bench harness under `scripts/bench/`.

## 1. Problem and context

G3 chose guarded JSON as the long-term store. W4 must now finish the JSON
branch: harden the guarded read-modify-write path end to end, add the
bounded in-memory inverted index the G3 evidence supports, provide safe
backup/restore and a corruption diagnostic, and separate the v1→v2 record
mapping from the store-migration runner so the mapping is deterministic,
dry-runnable, idempotent, and tombstone-safe.

Current state (verified on main @ `0f172245`):

- `mutateRecordStore` (recordStore.js) already serializes RMW under
  `withFileLock`, quarantines corrupt docs, and bumps `generation` — but
  there is no multi-process stress proof at the store level, no generation
  monotonicity assertion, and no diagnostic surface for operators.
- Retrieval (`retrieval.js`) does a full lexical scan per query — correct
  but O(N) per call; the C59 ablation measured the `inverted` variant at
  p95 0.53ms vs lexical 2.74ms on the medium tier with identical
  correctness profile.
- There is no backup/restore path for the v2 store and no `doctor`-style
  corruption diagnostic; quarantine copies exist but are undiscoverable.
- `migrate.js` mixes legacy-source collection, record mapping, and the
  guarded store merge in one file; mapping is not separately testable,
  dry-run reports counts only (no per-record diff), and `project_id=null`
  legacy records / alias collisions / candidate isolation are handled
  implicitly rather than by an explicit deterministic mapping contract.
- G3 recorded a **policy-fix item for W4**: identical correctness breaches
  across all variants (`scopeLeakRate=0.3125`, `falseAuthorityRate=0.0625`,
  `precisionAt5=0.2` vs floor 0.9) originate in shared `eligible()`
  policy/corpus labeling, not storage. W4 must fix the policy/corpus so the
  signed correctness floor is actually met.

## 2. Goals

- G1: every write to project and user v2 stores provably funnels through
  `mutateMemory` → `mutateRecordStore` under the shared lock; generation is
  monotonic; multi-process bursts lose zero updates; crash mid-write never
  leaves a torn doc.
- G2: a bounded in-memory inverted index (`recordIndex.js`) accelerates
  retrieval with generation-based invalidation and hard caps; identical
  `eligible()` policy; CLI-search p95 ≤ 150ms on the medium tier (signed
  G3 budget) with no correctness regression.
- G3: safe backup/restore — snapshot the v2 doc, restore through the
  guarded write path with tombstone precedence (a restore never resurrects
  a purged record); a corruption diagnostic reports store state,
  quarantine contents, and recovery hints without mutating anything.
- G4: v1→v2 mapping extracted into a pure deterministic module
  (`migrateMapping.js`) — stable record ids, dry-run with per-record diff,
  idempotent re-runs, explicit handling of alias collisions, tombstone
  precedence, candidate isolation, and `legacy-unverified` backfill;
  unreadable legacy sources are never treated as empty.
- G5: fix the G3-recorded policy/corpus breaches so the signed correctness
  floor (`scopeLeakRate==0`, `falseAuthorityRate==0`, `staleHitRate==0`,
  `precisionAt5 ≥ 0.9`) is met on the medium tier.

## 3. Non-goals

- **No SQLite** — M04-S1/S2 are EXP tasks gated on a G3 `sqlite` verdict;
  the verdict is `json`. No `node:sqlite`, no new dependency.
- No W5 recall API (`MemoryHit` with citations/freshness) — retrieval
  keeps its current result shape; the index is an internal accelerator.
- No feature flags/rollout machinery (W6), no decision-plane write
  classification changes (M05-04 EXP).
- No changes to shipped mirrors (`route-task.mjs`, `reinject-context.mjs`,
  `memory-policy.mjs`) beyond what policy parity tests already cover —
  the policy fix must keep the mirror in sync if `eligible()` semantics
  change (parity test is the gate).
- No storage format change: the v2 doc shape
  `{schemaVersion:2, generation, tombstones, records}` is unchanged;
  rollback = revert code, old readers still read the store.
- No purge of backups/exports outside UKit-managed paths; backup/restore
  reports its boundary honestly.

## 4. User journeys

- Maintainer runs `ukit memory backup --out <dir>` → timestamped snapshot
  of project (and `--user`) v2 docs + manifest; `ukit memory restore
  <backup>` → records merged through `mutateMemory` op `restore` with
  tombstone precedence; `ukit memory doctor` → typed store state
  (`ok|empty|missing|corrupt|disabled|migrating`), quarantine listing,
  generation, record/tombstone counts, recovery hint. All output
  code/counts only — never record bodies.
- Maintainer runs `ukit memory v2 migrate --dry-run` → deterministic
  per-record plan (id, source file, action `add|skip|conflict|tombstoned`)
  without writing; re-running real migrate N times yields identical store
  contents (no duplicates).
- Hook/CLI retrieval path transparently uses the bounded index; on any
  index inconsistency it falls back to the lexical scan — never to wrong
  results.
- Bench re-run (`memory-bench.mjs --variants lexical,inverted`) on the
  medium tier shows the correctness floor met and p95 within budget.

## 5. Functional requirements

- FR-001 (TASK-001): new pure module `src/core/memory/migrateMapping.js`
  exports `mapLegacySources(sources, { projectId, now }) →
  { records, plan[], skipped }` where `plan[]` entries are
  `{id, source, action:'add'|'skip'|'conflict'|'tombstoned', reason}`.
  Record ids are deterministic: `v1-<sha1(sourceKind:type:normalizedText)>`
  (stable across runs and renames of the legacy file). Mapping is pure —
  no I/O, no Date.now() except the injected `now`.
- FR-002 (TASK-001): `runMigration(projectRoot, {dryRun})` consumes
  `mapLegacySources`; dry-run returns `{migrated, skipped, plan,
  markerPath, backupDir:null}` with the full per-record plan. Real run is
  idempotent: N runs on the same input produce identical `records.json`
  (fingerprint dedupe inside `mutateMemory` restore + deterministic ids).
  Unreadable/corrupt legacy files count toward `skipped` and keep
  `needsMigration` true — never treated as empty.
- FR-003 (TASK-001): mapping rules explicit — (a) tombstone precedence:
  records whose id/fingerprint matches an existing tombstone are planned
  `tombstoned`, never re-added; (b) alias collision: a legacy project file
  whose id resolves to a different host-verified project identity is
  planned `conflict`, not silently rebound; (c) candidate isolation:
  legacy pending candidates map to `trust_tier:'candidate'` /
  `meta.legacyStatus:'pending'` — never `active`; (d) records lacking
  provenance get `trust_tier:'legacy-unverified'` backfill.
- FR-004 (TASK-002): audit + close every write path — `storeV2.js`,
  `userMemory.js`, `store.js` facade, `deltaOverlays.js`,
  `learningCandidates.js`, `migrate.js` — all persist via `mutateMemory`;
  no direct `writeRecordStore`/`writeJson` on `records.json` outside
  `recordStore.js` internals and the explicit restore lane. Add a static
  guard test asserting no other module writes the records path.
- FR-005 (TASK-002): `mutateRecordStore` guarantees `generation` is
  strictly monotonic (`prior.generation + 1` on every persisted write —
  verify current behavior, add explicit assertion + test); multi-process
  stress test (≥2 processes × N ops on one store) loses 0 updates;
  crash-injection (kill between tmp write and rename, and between rename
  and journal append) leaves a readable doc with all-or-nothing
  semantics.
- FR-006 (TASK-003): new `src/core/memory/recordIndex.js` — bounded
  inverted index: `createIndex({maxRecords=10000, maxPostings=50000}) →
  {build(records), query(tokens,{limit}), invalidate(generation),
  stats()}`. Tokenization identical to `retrieval.js` (shared helper or
  exact copy kept in sync by test). Bounds enforced by eviction
  (lowest-score postings dropped) — index never grows unbounded.
- FR-007 (TASK-003): `retrieval.js` `search()` uses the index when the
  store generation matches the indexed generation; on mismatch, missing
  index, or index error → full lexical scan (identical results). Cache
  key includes project identity + generation + policy version. Index is
  per-process, never persisted. Correctness parity test: index path and
  scan path return identical eligible-id sets on the same corpus.
- FR-008 (TASK-004): new `src/core/memory/storeBackup.js` —
  `createBackup({projectRoot, homeDir, outDir, includeUser}) →
  {backupDir, manifest}` writes `records.json` copies + `manifest.json`
  `{version:1, createdAt, stores:[{kind, generation, recordCount,
  tombstoneCount, sha256}]}`; `restoreBackup(backupDir, {projectRoot,
  homeDir, dryRun}) → {restored, skipped, plan[]}` merges each store via
  `mutateMemory` op `restore` (tombstone precedence enforced there);
  `diagnoseStore({projectRoot, homeDir}) → {stores:[{kind, state,
  generation, recordCount, tombstoneCount, quarantine:[paths],
  hint}]}` — read-only, never mutates.
- FR-009 (TASK-004): restore never resurrects purged records (tombstone
  check before add), never overwrites a corrupt target silently (corrupt
  target → quarantine first, then merge), and is idempotent (restore same
  backup twice → identical store). Backup copies are mode 0600 (may
  contain secrets — same boundary as canonical store).
- FR-010 (TASK-005): fix the G3-recorded correctness breaches —
  `eligible()` in `policy.js` and/or corpus labeling in
  `scripts/bench/memory-corpus.mjs` so that on the medium tier:
  `scopeLeakRate==0`, `falseAuthorityRate==0`, `staleHitRate==0`,
  `precisionAt5 ≥ 0.9`. Root-cause first: the breaches are identical
  across variants, so the defect is in shared policy/labeling (e.g.
  scope-boundary queries leaking other-project records, or
  injection/candidate-labeled records ranked as current). If `eligible()`
  semantics change, `template_project/.claude/ukit/runtime/
  memory-policy.mjs` mirror MUST be updated in the same task and the
  parity test must pass.
- FR-011 (TASK-006): CLI wiring in `src/cli/commands/memory.js` —
  `ukit memory backup [--user] [--out <dir>]`, `ukit memory restore
  <backupDir> [--dry-run]`, `ukit memory doctor` (project + `--user`),
  `ukit memory v2 migrate [--dry-run]` printing the FR-002 plan summary
  (counts + action breakdown, no record bodies). Output is
  counts/ids/paths only.

## 6. Fullstack scope

### Backend
- `src/core/memory/`: `migrateMapping.js` (new), `recordIndex.js` (new),
  `storeBackup.js` (new); edits to `migrate.js`, `recordStore.js`,
  `mutateMemory.js`, `retrieval.js`, `policy.js`, `storeV2.js`,
  `userMemory.js` (audit only — edits only if a bypass is found).
- `src/cli/commands/memory.js` — new subcommands.
- `template_project/.claude/ukit/runtime/memory-policy.mjs` — only if
  FR-010 changes `eligible()` semantics (parity-gated).

### Database / schema / migrations
- v2 doc shape unchanged. Migration mapping gains deterministic ids +
  plan output; marker format unchanged (`migrated-from-v1.json`).

### API contract
- `mapLegacySources`, `createIndex`, `createBackup`/`restoreBackup`/
  `diagnoseStore` signatures per §8; `runMigration` result gains `plan`.

### Frontend UI and state
- N/A — CLI + library only.

### Integration
- Retrieval index is internal to `retrieval.js`; route/reinject mirrors
  continue through the same `search`/`getContextInjection` contract —
  no mirror changes unless FR-010 requires the policy mirror sync.

### Security and permissions
- Backup/quarantine copies may contain secrets → 0600, inside UKit-managed
  dirs or explicit `--out`; CLI/diagnostic output never prints record
  bodies; restore goes through `mutateMemory` so write-guard redaction
  still applies.

### Performance
- Index build ≤ O(N) once per generation; query path must keep
  CLI-search p95 ≤ 150ms medium tier (G3 signed budget); index caps
  prevent unbounded memory.

### Observability / logging
- `doctor` output is the diagnostic surface: typed states, counts,
  quarantine paths, hints — codes/counts only.

### Deployment and rollback
- Additive modules + internal index; rollback = revert. Old builds read
  the same v2 doc. Backup dirs are user-data — uninstall must not delete
  them silently (they live under memory root or explicit `--out`).

## 7. Data model

- v2 doc (unchanged): `{schemaVersion:2, generation:int, tombstones:[],
  records:[]}`.
- Migration plan entry: `{id, source, action, reason}`.
- Backup manifest: `{version:1, createdAt, stores:[{kind:'project'|'user',
  generation, recordCount, tombstoneCount, sha256, file}]}`.
- Diagnose result: `{stores:[{kind, state, generation, recordCount,
  tombstoneCount, invalidSkipped, quarantine:string[], hint}]}`.

## 8. API contract

```
// src/core/memory/migrateMapping.js (pure)
mapLegacySources(sources, { projectId, now }) ->
  { records: RawRecord[], plan: PlanEntry[], skipped: int }

// src/core/memory/recordIndex.js
createIndex({ maxRecords?, maxPostings? } = {}) ->
  { build(records) -> void,
    query(tokens, { limit }) -> [{ id, score }],
    invalidate(generation) -> void,
    stats() -> { generation, records, postings, evicted } }

// src/core/memory/storeBackup.js
createBackup({ projectRoot, homeDir?, outDir, includeUser? }) ->
  { backupDir, manifest }
restoreBackup(backupDir, { projectRoot, homeDir?, dryRun? }) ->
  { restored, skipped, plan: PlanEntry[] }
diagnoseStore({ projectRoot, homeDir? }) ->
  { stores: [StoreDiag] }

// migrate.js (existing, extended result)
runMigration(projectRoot, { dryRun? }) ->
  { migrated, skipped, plan?, markerPath, backupDir }
```

## 9. UI behavior

`ukit memory doctor` prints one line per store:
`project: ok generation=12 records=140 tombstones=3 quarantine=0` plus a
hint line when state ≠ ok. `backup`/`restore` print the backup dir and
counts. `v2 migrate --dry-run` prints action counts + per-action ids.
No record text in any output.

## 10. Edge cases

- Corrupt `records.json` at restore time → quarantine first, then merge;
  never overwrite silently; never treat as empty without quarantine.
- Restore of a backup containing a since-purged record → tombstone
  precedence: stays purged.
- Re-migration after partial crash (marker absent, records present) →
  fingerprint dedupe, no duplicates.
- Legacy project file name colliding with a different resolved project
  identity → `conflict` plan entry, not silent rebind.
- Index built on generation G, store now at G+1 → invalidate + rebuild or
  scan fallback; never serve stale hits.
- Index over capacity → bounded eviction; `stats().evicted` counts.
- `doctor` on missing store → `state:'missing'`, hint to init; on corrupt
  → quarantine paths + restore hint.
- Backup of a corrupt store → copies the corrupt file but marks manifest
  `state:'corrupt'`; restore of a corrupt backup file → skipped + plan
  entry, never written.
- `--dry-run` anywhere → zero writes (asserted by file-hash snapshot).

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| mapping | determinism, stable ids, dry-run plan, tombstoned/conflict/candidate/legacy-unverified actions, unreadable≠empty | tests/core/migrationMapping.test.js (new), tests/core/migrateLegacy.test.js |
| RMW | no-bypass guard, generation monotonic, 2-process burst 0 lost, crash injection | tests/core/recordStoreDurability.test.js, tests/core/mutateMemory.test.js, tests/core/memoryRmwStress.test.js (new) |
| index | parity with scan, generation invalidation, bounds/eviction, fallback on error | tests/core/recordIndex.test.js (new), tests/core/memoryRetrieval.test.js |
| backup | roundtrip, tombstone precedence, corrupt target quarantine, idempotent restore, 0600, dry-run | tests/core/memoryBackup.test.js (new) |
| policy fix | scope-boundary no-leak, candidate/injection not current, p@5 floor on medium corpus | tests/core/memoryPolicy.test.js, tests/bench/memoryCorpus.test.js, tests/consistency/memoryPolicyParity.test.js |
| CLI | backup/restore/doctor/migrate --dry-run output shape, misuse errors | tests/cli/memoryCommand.test.js |

## 12. Acceptance criteria

- [ ] `yarn test` green at each wave boundary; all new test files green.
- [ ] Every records.json write path goes through `mutateMemory`
      (guard test proves no bypass).
- [ ] Multi-process burst: 0 lost updates; generation strictly +1 per
      persisted write; crash injection leaves readable doc.
- [ ] Index path returns identical eligible-id sets as scan; generation
      mismatch → safe fallback; caps enforced.
- [ ] Backup→restore roundtrip on fixture; purged record never
      resurrected; corrupt target quarantined; restore idempotent.
- [ ] `runMigration` N× on same input → identical store; dry-run emits
      full plan; unreadable source never counted as empty.
- [ ] Medium-tier bench re-run: scopeLeak=0, falseAuthority=0, stale=0,
      p@5 ≥ 0.9, CLI-search p95 ≤ 150ms.
- [ ] `doctor` reports typed state + quarantine + hint without mutating.
- [ ] No new runtime dependency; no SQLite; `npm pack --dry-run` passes.
- [ ] No record bodies/secrets in CLI output, manifests, or fixtures.

## 13. Migration / upgrade steps

None for users — v2 doc shape unchanged; v1→v2 migration becomes more
deterministic but the marker contract is identical. Backups created by
this cycle are forward-compatible restore sources.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Index persistence | in-process only, rebuilt per generation | persisted index is a second source of truth — resurrection risk |
| Index bounds | maxRecords 10000, maxPostings 50000 | covers large tier (20k) partially; eviction keeps memory bounded |
| Backup location | `<memoryRoot>/backups/<ts>/` or `--out` | inside managed dir by default; explicit out for user choice |
| Policy fix location | fix `eligible()`/corpus whichever is defective — root cause first | G3 proved breaches are policy/labeling, not storage |
| Legacy null project_id | `conflict` plan entry unless unambiguous alias | deny-by-default per W1 policy |
| Migration id scheme | `v1-<sha1(kind:type:text)>` | deterministic, rename-stable, dedupe-friendly |

## 15. Review checklist

- [ ] Every FR testable via command or unit test — see §11.
- [ ] No write bypasses `mutateMemory` (static guard test).
- [ ] Tombstone precedence verified through migrate AND restore paths.
- [ ] Index parity proven against scan on the same corpus+policy.
- [ ] Policy mirror (`memory-policy.mjs`) synced iff `eligible()` changed;
      parity test green.
- [ ] CLI/diagnostic output contains no record bodies or secrets.
- [ ] Multi-engine: all changes are in shared `src/` + CLI — engine-agnostic;
      shipped mirrors untouched or parity-tested.
