# PLAN — C58 ukit-memory W2: safe writes, schema, governance

Cycle C58 · 2026-09-25 · Base: `main` @ `905ec328` · UKit 3.0.8
Source spec: `docs/AI_HANDOFF/SPEC.md` · Blueprint: `docs/AI_HANDOFF/queued/ukit-memory/PLAN.md` §W2 (M02-01..M02-06) · W0 evidence: `docs/AI_HANDOFF/inventory/` · W1 delivered: C57 (archived)

## §1 Intent

Execute wave W2 of the queued ukit-memory blueprint: a single guarded
mutation entry (`mutateMemory`) for project+user stores, corrupt-store
quarantine (copy, never overwrite), versioned schema extension (evidence
refs, lineage, trust tier, fail-safe unknowns), redact/reject on every write
entry point including export egress, lifecycle `archive`/`forget`/`purge`
with body-less tombstones, and deterministic ADD/ENRICH/SUPERSEDE/NOOP/REVIEW
classification. Success = 0 lost updates under burst, 0 corrupt overwrites,
0 synthetic-secret persistence/egress, purged records never resurrect, and
all normal writes provably routed through the guard.

## §2 Scope

In scope: M02-01 (mutateMemory envelope), M02-02 (corrupt/quarantine/
durability), M02-03 (versioned schema), M02-04 (redact/reject all write
entry points), M02-05 (lifecycle + tombstones), M02-06 (deterministic
classification).

Out of scope (queued remainder): W3 storage benchmark/ADR, W4 migration
branch, W5 evidence-aware recall + decision advice, W6 rollout/flags.
Explicit non-goals per SPEC §3: no mirror/read-path changes, no storage
engine work, no new feature flags, no legacy-v1 lane changes, no promise to
purge data outside UKit-managed files.

CONSTRAINT: same-wave tasks must not share files — waves below are disjoint
by file ownership; ≤2 tasks parallel per wave.

Phase 0 sweep: INDEX clean (C57 archived 5/5 done); no stale task files;
`git status` WIP = RUN.md cursor only; `docs/TASKS.md` — no Ready-for-AI
items found for memory; queued remainder W3–W6 stays queued.

## §3 Approach

- Schema (TASK-001): extend `records.js` additively — `evidence[]` (≤8,
  bounded opaque locators), `valid_from`, `revision`, `supersedes[]`,
  `superseded_by`, `trust_tier`, `reason`. Fail-safe: unknown status or
  record `schema_version` → `archived` + `meta.unknown_status`, never
  `active` (fixes the records.js:132 fail-open). `createRecord`/`normalizeRecord`
  signatures stay backward compatible.
- Guard (TASK-002): extend `sensitiveValueScanner.js` with private-key-block
  (multiline) + generic-credential patterns; new `writeGuard.js` —
  `guardWritePayload` (reject) / `redactWritePayload` (redact) deep-scanning
  text/meta/evidence locators; label-only results; honors gate + sha256
  allowlist. Mirror twin `sensitive-value-scanner.mjs` gets the same
  patterns (parity tests exist).
- Durability (TASK-003): records doc → `{schemaVersion:2, generation,
  tombstones[], records[]}`; `readRecordStore` returns `generation` +
  `tombstones` + new `state:'unsupported-schema'` (never written, never
  active); `mutateRecordStore` quarantine-copies corrupt/unsupported docs to
  `v2/quarantine/` (exclusive create, mode 0600) and fails typed —
  `onCorrupt:'quarantine-empty'` is the explicit restore escape only;
  `fileOps.writeFileAtomic` gains `{fsync}` (best-effort, transient
  unsupported ignored). Tombstones live inside the doc — one atomic write
  with the purge, no second store.
- Mutation entry (TASK-004): new `mutateMemory.js` — envelope `{op,
  payload, idempotencyKey, expectedRevision, expectedGeneration, actor,
  confirmScope}`; ops `add|update|archive|forget|purge|restore`; pipeline
  inside the existing lock: tombstone check → optimistic checks →
  classification hook → guard → persist → journal
  (`v2/mutation-journal.json` ≤256 + `meta.idem`). `storeV2`/`userMemory`
  public writes delegate; `saveRecords`/`saveUserRecords` map to explicit
  `op:'restore'` — no unguarded bypass remains.
- Lifecycle (TASK-005): `store.js forgetMemoryItemV2` → `op:'forget'`
  (archive + legacy mirror unlink preserved); `migrate.js` merge →
  `op:'restore'` (tombstone precedence + redact-mode guard +
  `trust_tier:'legacy-unverified'`); `token/index.js` gains
  `deletePromptCacheEntries` — purge sweeps cache entries referencing the
  purged ids.
- Classification (TASK-006): new `writeClassification.js` — deterministic
  NOOP/ENRICH/SUPERSEDE/REVIEW/ADD rules (normalized text + scope +
  project_id key; contradiction + user-edit → REVIEW); REVIEW persists
  `status:'archived'` + `meta.review_status:'pending'` (bounded queue 64);
  wired into `mutateMemory` `op:'add'`.
- CLI + export (TASK-007): `memory.js` — `v2 promote`/`stale` via
  `mutateMemory` with `expectedRevision`, `episode` idempotencyKey =
  ledgerKey, new `purge` subcommand (`--user purge` requires `--confirm`),
  `export` redacted; `store.js exportMemory` redacts both lanes.
- Module writers (TASK-008): `learningCandidates.js` + `deltaOverlays.js`
  route through `mutateMemory` with idempotency keys and trust tiers
  (`observation`/`candidate` → `verified` on approval).

Alternatives rejected: tombstone sidecar file (two writes = non-atomic
purge); new `lifecycle.js` module (tombstones in doc make it unnecessary —
`mutateMemory` owns all ops); separate `memory import` command (none exists —
import = migrate/restore/export-ingest lanes, all guarded); REVIEW as a new
record status (enum is fixed — `archived` + meta marker achieves the same
invisibility without schema churn); redact-on-write for CLI (reject is
safer for single records; redact reserved for bulk lanes).

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | createRecord with evidence/lineage fields roundtrips | fields preserved, `revision:1`, `trust_tier:'verified'` |
| edge (unknown status) | normalize `{status:'pending-review'}` | `archived` + `meta.unknown_status`, never `active` |
| edge (invalid evidence) | evidence entry missing `locator` / >8 entries | validateRecord error / normalize null |
| edge (self-supersede) | `supersedes` contains own id | validateRecord error |
| happy | guard clean payload | `{ok:true}` |
| edge (secret in meta) | `meta.note` contains `sk-…` | `{ok:false, reason:'secret-detected', labels}` — value never returned |
| edge (private key block) | multiline BEGIN/END block in text | detected (new pattern) |
| edge (allowlist) | sha256-allowlisted value | `{ok:true}` / redact skips it |
| happy | writeRecordStore bumps generation | doc `generation` 0→1→2 across writes |
| edge (corrupt write) | malformed records.json + mutate | quarantine copy (0600) + `StoreCorruptError`; original bytes unchanged |
| edge (unsupported schema) | `schemaVersion:3` doc | `state:'unsupported-schema'`; write fails, no empty-proceed |
| edge (missing vs corrupt) | ENOENT vs parse fail | `missing` proceeds on empty; `corrupt` quarantines |
| happy | mutateMemory add → get | `{status:'ok', record}` retrievable |
| edge (conflict) | stale `expectedRevision`/`expectedGeneration` | `{status:'conflict'}`, no write |
| edge (idempotent) | same `idempotencyKey` twice | `{status:'duplicate'}`, one record |
| edge (tombstoned add) | add with purged fingerprint | `{status:'rejected', reason:'tombstoned'}` |
| edge (user purge) | user target without `confirmScope:'user'` | `{status:'rejected', reason:'scope-confirm-required'}` |
| concurrency | 2 processes add/update same store | 0 lost updates (W0 writeBurst invariant) |
| happy | forget → archive + legacy unlink | record `archived`, legacy file gone |
| edge (purge no-resurrect) | purge → v1 re-migrate → restore old export | record absent everywhere; tombstone blocks fingerprint |
| edge (cache sweep) | prompt-cache entry with purged id in selectedIds | entry removed by `deletePromptCacheEntries` |
| happy | classify duplicate text+scope | NOOP → `duplicate` |
| edge (ENRICH) | same key + new evidence | evidence merged ≤8, `revision` bumped |
| edge (SUPERSEDE) | explicit `supersedes` target | target `archived` + `superseded_by`; new record active |
| edge (REVIEW contradiction) | same signature, different value | `archived` + `review_status:'pending'`; not recall-eligible |
| edge (queue bound) | 65th pending REVIEW | `{status:'review-queue-full'}` |
| happy | `memory purge <id>` CLI | tombstone + removal; output line per SPEC §9 |
| edge (export redaction) | pre-guard record with secret-shaped text | export shows `[REDACTED:<label>]` |
| edge (episode idempotent) | `memory episode` twice same ledger | second run `duplicate`, one record |
| happy | lc/do writes via mutateMemory | observation/candidate trust tiers; secret signal rejected |

## §5 Verification

```bash
yarn vitest run tests/core/memoryRecordsSchema.test.js tests/core/memoryV2.test.js
yarn vitest run tests/core/writeGuard.test.js tests/core/sensitiveValueScanner.test.js
yarn vitest run tests/core/recordStoreDurability.test.js tests/core/fileOpsTransientRetry.test.js tests/core/fileOpsLockSpin.test.js
yarn vitest run tests/core/mutateMemory.test.js tests/core/memoryV2.test.js tests/core/userMemory.test.js tests/core/memoryLoaderStates.test.js
yarn vitest run tests/core/memoryLifecycle.test.js tests/core/migrateLegacy.test.js tests/core/memoryMigration.test.js tests/core/graphStore.test.js
yarn vitest run tests/core/writeClassification.test.js tests/core/mutateMemory.test.js
yarn vitest run tests/cli/memoryCommand.test.js tests/cli/memoryWriteGuard.test.js tests/audit/memory.test.js
yarn vitest run tests/core/learningCandidates.test.js tests/core/deltaOverlays.test.js tests/core/patternProposals.test.js tests/core/memoryWritersGuard.test.js
yarn test            # wave boundary regression net (RULES.md)
npm pack --dry-run --json
git diff --check
```

Lint/typecheck: **N/A** — `package.json` defines no lint/typecheck script
(verified 2026-09-25: scripts are test*/release:verify/docs:render*/index:*).

## §6 Acceptance

- [ ] All task test cases PASS (RED→GREEN per task).
- [ ] Two-process write burst: 0 lost updates; stale expectedVersion →
      `conflict`; idempotent retry → `duplicate` (SPEC §12).
- [ ] Corrupt store + write → quarantine copy (0600), bytes unchanged,
      typed `corrupt`; `unsupported-schema` never written/active.
- [ ] 0 synthetic-secret persistence across CLI/episode/candidate/overlay/
      migrate/restore; export redacts; no matched value in errors/logs.
- [ ] Purged record absent after re-migration, restore, export-import,
      prompt-cache read, legacy mirror read.
- [ ] Classification deterministic; REVIEW never recall-eligible; queue ≤64.
- [ ] Grep: no `mutateRecordStore`/`writeRecordStore` caller outside
      `mutateMemory.js`/`recordStore.js` internals + explicit restore.
- [ ] `npm pack --dry-run` passes; `git diff --check` clean; INDEX all
      `done` at cycle end.

## §7 Global Constraints

- Node >=20; ESM only; vitest. No new runtime dependencies.
- Write-path only: no retrieval/ranking/policy-semantics changes; mirrors
  stay read-only and untouched except `sensitive-value-scanner.mjs` pattern
  parity (TASK-002).
- Legacy v1 lane unchanged (compat path); `memoryV2.enabled`/`learning.*`
  gates keep current defaults — no new flags.
- Synthetic fixtures only (`tests/fixtures/memory-baseline/` reusable); no
  real secrets/prompts/user data; matched secret values never in
  tests/logs/errors — labels only.
- Multi-engine: claude-code/codex/omp reach writes via `ukit memory` CLI +
  hooks — no engine-specific code paths.
- Bounded everything: evidence ≤8, tombstones ≤512, journal ≤256, review
  queue ≤64, locator ≤512 chars.
- All new files marked `(new)` in task Target Files; ≤5 target files per
  task; same-wave file sets disjoint.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C57 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report
PLANNER_MODEL: devin/swe-2

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: tombstones moved from a planned sidecar file into the
records doc (one atomic write with purge — a sidecar made purge non-atomic);
`lifecycle.js` dropped (mutateMemory owns all ops; a second module would
violate the single-entry contract); TASK-005/TASK-006 ordered so
classification (mutateMemory.js edit) and lifecycle (no mutateMemory edit)
stay file-disjoint in wave 4; `removeUserRecord` mapped to `purge` (it is a
hard delete today — tombstoned purge is the honest semantic); migrate.js
assigned to TASK-005 not TASK-008 so no file is touched by two tasks.
Budget validator: TASK-001/003/006/007/008 `ok` (008 restructured to 3
target files); TASK-002/004/005 `needs_breakdown` dismissed with recorded
rationale in each task's Discussion (coherent units; splits would ship
unguarded-write windows or leave resurrection lanes).
Known gaps: SMB/network-FS lock+quarantine semantics unmeasured (W0
unknown — mitigation is fail-closed lock + exclusive create, recorded SPEC
§14); contradiction detection is heuristic (signature/subject + negation
delta) not semantic — deterministic per blueprint, decision-plane advice is
W5 EXP; `memory import` does not exist as a command — import coverage is
via migrate/restore/export-ingest lanes (SPEC §14).

## Plan Review Log

### Round 1 — 2026-09-25 · devin/swe-2 (plan reviewer, REVIEW_TARGET_TYPE=plan)
Status: Issues Found (non-blocking — approved to proceed)

COMPLETENESS:
  - All 6 blueprint items covered: M02-01→TASK-004(+007/008), M02-02→TASK-003,
    M02-03→TASK-001+003, M02-04→TASK-002(+007/008), M02-05→TASK-005(+007),
    M02-06→TASK-006. FR-001..FR-027 each trace to exactly one task.
  - MINOR: TASK-008 Test Cases table lists only cases 1–5, but Target Files
    prose and Test Files section describe 7 cases — missing table rows for
    "approval sets trust_tier:'verified'" and "conflict on stale
    expectedRevision → no write". Executor must add rows 6–7 or two named
    behaviors ship untested.
CONSISTENCY:
  - Wave/dependency graph consistent: W1{001,002} disjoint; W2{003}←001;
    W3{004}←001-003; W4{005,006}←004 file-disjoint (005: store.js/migrate.js/
    token/index.js; 006: writeClassification.js/mutateMemory.js); W5{007,008}
    sequential after 005/004 — 007's store.js edit ordered after 005's. OK.
  - MINOR: TASK-008 Interfaces "Produces" paragraph is split mid-sentence by
    the injected budget-validator Discussion block — cosmetic; move validator
    note under Discussion.
  - MINOR: SPEC FR-018 says "mutateMemory purge callers (store.js
    forget/purge path) invoke the sweep" but TASK-005 gives store.js no purge
    path — the only sweep caller is the CLI (TASK-007). Acceptable since
    removeUserRecord→purge targets the user store (no project prompt-cache),
    but SPEC wording should say the sweep is a caller-side duty at the CLI
    layer, not inside mutateMemory.
CLARITY:
  - Acceptance criteria testable throughout (typed results, bounded counts,
    file-mode 0600, label-only output). TASK-004 "never throws" vs propagated
    StoreCorruptError/lock-timeout is resolved by the parenthetical — clear.
SCOPE:
  - No W3+ leak: no storage-engine work, no retrieval/ranking changes, no new
    flags. Mirror exception (sensitive-value-scanner.mjs pattern parity) is
    explicitly scoped in PLAN §7 and TASK-002 — not a leak.
YAGNI:
  - Rejected alternatives recorded with reasons (sidecar tombstones,
    lifecycle.js, import cmd, REVIEW status enum). No speculative abstraction.

VERIFIED: all 16 referenced test files exist; package.json has no lint/
typecheck script (N/A claim correct); Model-Tier Guard Override present;
multi-engine compat addressed via shared CLI/hook path (SPEC §15, PLAN §7).
NOTES: 0 blocking, 3 minor. Minors are doc-level fixes executors can absorb
in-flight; no re-plan needed.
