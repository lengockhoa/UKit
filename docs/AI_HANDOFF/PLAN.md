# PLAN — C60 ukit-memory W4 (JSON branch): RMW hardening, bounded index, backup/restore, migration separation

Cycle C60 · 2026-09-25 · Base: `main` @ `0f172245` · UKit 3.0.8
Source spec: `docs/AI_HANDOFF/SPEC.md` · Blueprint: `docs/AI_HANDOFF/queued/ukit-memory/PLAN.md` §W4 (M04-J1 + M04-01) · G3 verdict: `json` (`inventory/g3-verdict.{md,json}`) · W1–W3 delivered: C57–C59 (archived)

## §1 Intent

Execute wave W4 of the queued ukit-memory blueprint on the **JSON branch**
chosen by gate G3: (a) finish guarded read-modify-write hardening across
`recordStore`/`storeV2`/`userMemory` with generation monotonicity and
multi-process proof; (b) add the bounded in-memory inverted index the C59
ablation measured (p95 0.53ms vs 2.74ms lexical, identical correctness);
(c) ship safe backup/restore + corruption diagnostic; (d) separate v1→v2
record mapping from the store-migration runner — deterministic ids,
dry-run plan, idempotency, tombstone precedence, alias-collision and
candidate isolation, `legacy-unverified` backfill; (e) fix the
G3-recorded policy/corpus correctness breaches (scopeLeak 0.3125,
falseAuthority 0.0625, p@5 0.2 vs floor 0.9). M04-S1/S2 (SQLite EXP) are
skipped per the G3 verdict. Success = the signed G3 thresholds met on the
medium tier with hardened writes and a reversible backup path.

## §2 Scope

In scope: M04-J1 (guarded RMW completion, generation, bounded
cache/inverted index, safe backup/restore, corruption diagnostic) and
M04-01 (migration v1→v2 separation: deterministic mapping, dry-run,
idempotency, conflict reconciliation, alias collision, tombstone
precedence, candidate isolation, legacy-unverified backfill), plus the
W4 policy-fix item recorded in the G3 ADR.

Out of scope: M04-S1/S2 (SQLite — verdict `json`), W5 recall API
(`MemoryHit`/citations/freshness), W6 flags/canary/release, vector/graph
EXP, decision-plane write classification. No v2 doc shape change; no new
runtime dependency.

CONSTRAINT: same-wave tasks must not share files — waves below are
disjoint by file ownership; ≤2 tasks parallel per wave.

Phase 0 sweep: INDEX clean (C59 archived 6/6 done); `tasks/` holds only
`_TEMPLATE.md`; queued remainder W5–W6 stays queued.

## §3 Approach

- TASK-001 (wave 1): extract pure `migrateMapping.js`
  (`mapLegacySources(sources,{projectId,now}) → {records,plan,skipped}`)
  from `migrate.js`; deterministic ids `v1-<sha1(kind:type:text)>`;
  explicit plan actions `add|skip|conflict|tombstoned`; `runMigration`
  gains `plan` + full dry-run diff. Idempotency via deterministic ids +
  existing fingerprint dedupe in `mutateMemory` restore.
- TASK-002 (wave 1, parallel — disjoint files): RMW completion — audit
  all write paths funnel through `mutateMemory` (static guard test),
  assert generation `prior+1` per persisted write, multi-process burst
  stress (0 lost updates), crash-injection all-or-nothing.
- TASK-003 (wave 2): `recordIndex.js` bounded inverted index
  (`createIndex({maxRecords,maxPostings})` → build/query/invalidate/
  stats) wired into `retrieval.js` `search()` with generation-keyed
  validity and scan fallback; parity test index-vs-scan.
- TASK-004 (wave 2, parallel): `storeBackup.js` —
  `createBackup`/`restoreBackup`/`diagnoseStore`; restore merges via
  `mutateMemory` op `restore` (tombstone precedence), corrupt target
  quarantined first, 0600 copies, dry-run zero-write.
- TASK-005 (wave 3): root-cause + fix the G3 correctness breaches in
  `policy.js`/`memory-corpus.mjs` labeling; sync `memory-policy.mjs`
  mirror iff `eligible()` semantics change; re-run medium-tier bench to
  prove floor met.
- TASK-006 (wave 3, parallel): CLI wiring — `ukit memory backup|restore|
  doctor` and `v2 migrate --dry-run` plan output; counts/ids only.

Alternatives rejected: persisting the index (second source of truth →
resurrection risk; rebuild is O(N) once per generation); putting
backup/restore in `mutateMemory` itself (it is an operator lane over
whole docs, not a record mutation — kept as a separate module that still
commits through `mutateMemory`); fixing policy inside the bench task
(G3 explicitly assigns the breach to shared policy/corpus — it deserves
its own task with the parity gate); folding CLI into TASK-004 (file
ownership: `memory.js` vs `storeBackup.js` stay disjoint).

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | mapLegacySources on legacy fixture | deterministic records + plan; stable ids across runs |
| edge (determinism) | map same sources twice | identical records/plan bytes |
| edge (tombstone) | source matching existing tombstone | action `tombstoned`, never re-added |
| edge (collision) | legacy project id resolves to different identity | action `conflict`, no silent rebind |
| edge (candidate) | legacy pending candidate | `trust_tier:'candidate'`, never active |
| edge (unreadable) | corrupt legacy file | counted skipped; needsMigration stays true |
| happy | runMigration dry-run | full plan, zero writes (file-hash snapshot) |
| edge (idempotent) | runMigration ×3 same input | identical records.json, no duplicates |
| happy | write-path audit | no module outside recordStore/mutateMemory writes records.json |
| edge (generation) | persisted write | generation = prior+1 strictly |
| edge (concurrent) | 2 processes × N ops | 0 lost updates |
| edge (crash) | kill between tmp write/rename | readable doc, all-or-nothing |
| happy | index query vs scan | identical eligible-id sets on same corpus |
| edge (stale gen) | index built at G, store at G+1 | invalidate/rebuild or scan fallback — never stale hits |
| edge (bounds) | corpus > maxRecords | eviction bounded; stats().evicted > 0; no unbounded growth |
| edge (index error) | sabotaged index | falls back to scan, same results |
| happy | backup→restore roundtrip | records restored; manifest hashes match |
| edge (tombstone restore) | backup contains since-purged record | stays purged after restore |
| edge (corrupt target) | restore onto corrupt store | quarantine first, then merge |
| edge (dry-run restore) | --dry-run | zero writes |
| happy | doctor on ok store | typed state + counts, no mutation |
| edge (doctor corrupt) | corrupt store | state `corrupt` + quarantine paths + hint |
| regression | medium-tier bench re-run | scopeLeak=0, falseAuth=0, stale=0, p@5≥0.9, p95≤150ms |
| happy | CLI backup/restore/doctor/migrate --dry-run | correct output shape, counts/ids only |

## §5 Verification

```bash
yarn vitest run tests/core/migrationMapping.test.js tests/core/migrateLegacy.test.js
yarn vitest run tests/core/recordStoreDurability.test.js tests/core/mutateMemory.test.js tests/core/memoryRmwStress.test.js
yarn vitest run tests/core/recordIndex.test.js tests/core/memoryRetrieval.test.js
yarn vitest run tests/core/memoryBackup.test.js
yarn vitest run tests/core/memoryPolicy.test.js tests/bench/memoryCorpus.test.js tests/consistency/memoryPolicyParity.test.js
yarn vitest run tests/cli/memoryCommand.test.js
node scripts/bench/memory-corpus.mjs --tier medium --out /tmp/c60-corpus
node scripts/bench/memory-bench.mjs --fixture-root /tmp/c60-corpus --variants lexical,inverted --runs 9 --out /tmp/c60-bench.json
yarn test            # wave boundary regression net (RULES.md)
npm pack --dry-run --json
git diff --check
```

Lint/typecheck: **N/A** — `package.json` defines no lint/typecheck script
(verified C58/C59: scripts are test*/release:verify/docs:render*/index:*).

## §6 Acceptance

- [ ] All task test cases PASS (RED→GREEN per task).
- [ ] No write bypasses `mutateMemory` (static guard test); generation
      strictly monotonic; 0 lost updates in multi-process burst; crash
      injection all-or-nothing (SPEC §12).
- [ ] Index path ≡ scan path on identical corpus+policy; generation
      invalidation + bounds enforced; p95 ≤ 150ms medium tier.
- [ ] Backup/restore roundtrip; tombstone precedence; corrupt target
      quarantined; idempotent; dry-run zero-write; 0600 copies.
- [ ] Migration: deterministic ids, full dry-run plan, N× idempotent,
      unreadable≠empty, conflict/candidate/legacy-unverified actions.
- [ ] Medium-tier bench: scopeLeak=0, falseAuthority=0, stale=0,
      p@5 ≥ 0.9 — G3 floor actually met.
- [ ] `doctor` read-only diagnostic with typed states + hints.
- [ ] No new dependency, no SQLite, no doc-shape change; `npm pack
      --dry-run` passes; `git diff --check` clean.
- [ ] No record bodies/secrets in CLI output, manifests, fixtures.

## §7 Global Constraints

- Node >=20; ESM only; vitest. No new runtime dependencies.
- v2 doc shape `{schemaVersion:2, generation, tombstones, records}`
  unchanged — old builds read stores written by this cycle.
- All writes persist through `mutateMemory` → `mutateRecordStore`;
  restore/backup lanes are explicit, never a guard bypass.
- Index is in-process only; cache key = project identity + generation +
  policy version; purge/forget invalidates before returning current.
- Tombstone precedence is absolute: migrate, restore, import, replay —
  a purged record never resurrects.
- Unreadable source is never treated as empty (fail-closed or counted
  skipped with `needsMigration` still true).
- Multi-engine: changes live in shared `src/` + CLI; shipped mirrors
  untouched except `memory-policy.mjs` iff `eligible()` changes
  (parity test gates it).
- ≤5 target files per task; same-wave file sets disjoint; new files
  marked `(new)`.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C59 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report
PLANNER_MODEL: devin/swe-2

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: migration mapping (TASK-001) scheduled in wave 1
parallel with RMW hardening (TASK-002) — disjoint files; index (TASK-003)
and backup (TASK-004) in wave 2 — disjoint; policy fix (TASK-005) and CLI
(TASK-006) in wave 3 — disjoint, both depending on earlier waves only
where real (TASK-006 consumes storeBackup + migrate plan; TASK-005 is
independent but wave-3 keeps ≤2 parallel and lets bench re-run happen
after index lands so the `inverted` variant is also measured).
Known gaps: the exact locus of the G3 correctness breach (policy vs
corpus labeling) is intentionally left to TASK-005 root-cause — the SPEC
fixes the floor, not the patch; SMB/network-FS lock semantics remain a
documented W0 unknown (local FS is the tested target).

## Plan Review Log

(pending — Phase 2.5)

## Plan Review

REVIEWER_MODEL: devin/swe-2 · REVIEW_TARGET_TYPE: plan · DATE: 2026-09-25
VERDICT: **APPROVED-WITH-MINOR**

Checks performed (docs + repo spot-verification, not just internal
consistency):

- Coverage: SPEC FR-001..FR-011 all map to exactly one task; G1–G5 goals
  covered; G3 `json` verdict respected — no SQLite/`node:sqlite` scope
  anywhere in tasks; W5/W6 correctly deferred.
- Wave/dependency consistency: INDEX wave map matches PLAN §3 and task
  Dependencies fields. W1 (001∥002), W2 (003∥004), W3 (005∥006) — ≤2
  parallel, file sets disjoint per wave. TASK-003/004 soft-deps on
  TASK-002 land in a later wave; TASK-006 deps (001+004) satisfied.
- Acceptance criteria testable: every task has numbered TDD cases with
  expected results + fixtures; plan-level §6 mirrors SPEC §12.
- Verification commands runnable: all referenced test files exist or are
  marked `(new)`; `memory-bench.mjs` `--variants lexical,inverted` and
  `--surfaces inproc` flags verified in source (inverted resolves via
  default `--variant-module` = memory-ablation.mjs); `bin/ukit` exists;
  `yarn test`/`npm pack --dry-run`/`git diff --check` valid.
- Model-Tier Guard Override present with OVERRIDE_APPROVED_BY: human,
  date, and reason — matches C52–C59 standing override.

Minor findings (non-blocking, executor may note in Executor Report):

1. SPEC FR-004 lists `migrate.js` in the write-path audit scope, but
   TASK-002 Target Files omits it (TASK-001 owns `migrate.js` in the same
   wave). If the audit finds a bypass in `migrate.js`, the fix belongs to
   TASK-001's file — coordinate rather than edit cross-task.
2. TASK-002 case 3 asserts `generation == 20` — implicitly assumes a
   fresh store at generation 0; executor should assert
   `generation == start + 20` to stay fixture-agnostic.
3. `tests/core/memoryWritersGuard.test.js` already exists — TASK-002's
   static guard test (case 1) should extend it rather than duplicate the
   lane in `recordStoreDurability.test.js`.
4. p95 ≤ 150ms is a plan-level gate (§6) but no task-level bench command
   asserts it; TASK-003/005 bench runs are smoke-only — final wave
   regression must check the number, not just exit code.

No blocking issues. Plan is internally consistent, scoped to the G3
verdict, and every acceptance line is falsifiable.
