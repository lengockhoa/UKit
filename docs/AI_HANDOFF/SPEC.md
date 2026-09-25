# SPEC — C58 ukit-memory W2: safe writes, schema, governance

Cycle C58 · 2026-09-25 · Baseline: UKit `3.0.8` @ `905ec328` (main).
Blueprint: `docs/AI_HANDOFF/queued/ukit-memory/PLAN.md` §W2 (M02-01..M02-06).
W0 evidence: `docs/AI_HANDOFF/inventory/` (memory-io-inventory, baseline-report,
policy-definitions). W1 delivered: `projectIdentity.js`, `policy.js`
(`resolveEffectiveScope`/`eligible`, `POLICY_VERSION`), typed loader states
(`ok|empty|missing|corrupt|disabled|migrating`), `memory-policy.mjs` mirror,
callsite fixes. This cycle is the **write path**.

## 1. Problem and context

Every v2 write today funnels through `mutateRecordStore` (recordStore.js:94)
under `withFileLock`, but there is no mutation envelope: no idempotency key,
no optimistic version, no secret scan, no tombstone check, no classification.
Concretely:

- `storeV2.saveRecords`/`addRecord`/`updateRecord` and `userMemory.*` are
  public bypasses — any caller can persist unguarded records.
- `mutateRecordStore` on a **corrupt** store reads `{records:[]}` and a writer
  can overwrite the corrupt file, destroying recoverable data (W0
  `corruptStore` proved reads are safe; writes are not).
- `records.js` has no evidence refs, lineage (`supersedes`/`superseded_by`),
  `valid_from`, `revision`, or trust tier; `normalizeRecord` coerces an
  **unknown status to `'active'`** (records.js:132) — a fail-open.
- No redact/reject gate exists on any write entry point (CLI add/update,
  episode hook, learning candidates, delta overlays, migration, export).
- `forget` only sets `status:'archived'`; `removeUserRecord` hard-deletes with
  no tombstone — a purged record can resurrect via v1 re-migration, backup
  restore, or a stale prompt-cache entry (`prompt-cache.json` entries carry
  `metadata.selectedIds` and rendered record text).
- No deterministic ADD/ENRICH/SUPERSEDE/NOOP/REVIEW classification exists;
  duplicates and conflicts are silent.

## 2. Goals

- G1: one guarded mutation entry — `mutateMemory(target, envelope)` — for
  project and user stores; all normal writes route through it; migrate/restore
  is an explicit op, not a bypass.
- G2: durability — corrupt store is quarantine-**copied** (never overwritten),
  doc carries `schemaVersion` + `generation`, writes are atomic + fsync'd.
- G3: schema v2-extension — bounded evidence refs, lineage, `valid_from`,
  `revision`, `trust_tier`, reason codes; unknown status/schema fails safe
  (never auto-`active`).
- G4: redact/reject on **all** write entry points incl. meta, evidence
  locators, import/migrate, and export egress; matched values never reach
  logs/errors/telemetry.
- G5: lifecycle — `archive`/`forget`/`purge` are distinct ops; purge writes a
  body-less tombstone that blocks resurrection via migration/restore/import;
  prompt-cache entries referencing purged ids are swept.
- G6: deterministic write classification `ADD|ENRICH|SUPERSEDE|NOOP|REVIEW`;
  conflicts and user-edited records → REVIEW (bounded queue, never
  auto-authoritative).

## 3. Non-goals

- Storage engine changes (SQLite/FTS/vector/graph): W3+ (G3 ADR gate).
- Retrieval-side changes: `MemoryHit` citations, freshness resolver, ranking —
  W5. `eligible()`/`resolveEffectiveScope` semantics unchanged this cycle.
- Shipped mirrors (`route-task.mjs`, `reinject-context.mjs`,
  `memory-policy.mjs`, `token-utils.mjs`) are **read-only** — no W2 changes;
  purge/tombstone safety is enforced store-side (purged records leave
  `records.json`; non-active records are already denied by W1 policy).
- Legacy v1 lane (`user.json`/`projects/`/`sessions/` files) keeps current
  behavior — compat path, no new regressions, no new features.
- Auto-episode default, decision-plane write advice, canary flags: W5/W6.
- Promise to purge data outside UKit-managed files (exports, backups, other
  machines): explicitly out of scope — reported as a limitation, never
  claimed.
- No real user data in fixtures; synthetic only.

## 4. User journeys

- `ukit memory --user add "text"` / `v2 promote` / `episode` / `propose` /
  `learn --apply` / `approve|reject`: writes flow through `mutateMemory`;
  secret-bearing payloads are rejected with label-only output; duplicate
  submissions are idempotent (same `idempotencyKey` → same record, no dup).
- `ukit memory forget <id>`: hides the record (archive semantics) + removes
  the legacy mirror file; `ukit memory purge <id>` (new): removes the record,
  writes a tombstone, sweeps prompt-cache entries referencing it.
- `ukit memory export`: output passes the write-guard redactor — pre-guard or
  legacy records with secret-shaped text are `[REDACTED:<label>]`.
- `ukit memory v2 migrate`: merge respects tombstones (a purged fingerprint
  never re-enters), applies the guard in redact-mode to legacy text.
- Corrupt `records.json` + any write: file is copied to
  `v2/quarantine/records-<ts>.json` (mode 0600), mutation fails with a typed
  `corrupt` result — bytes are never overwritten implicitly.
- Concurrent `ukit memory` writes from two processes: serialized under the
  existing lock; stale `expectedRevision`/`expectedGeneration` → `conflict`
  result, never a silent lost update.

## 5. Functional requirements

- FR-001 (TASK-001): `records.js` gains additive optional fields —
  `evidence` (array ≤8 of `{kind, locator, observed_at, fingerprint?,
  trust_tier}`; `kind ∈ 'file'|'command'|'ledger'|'manual'|'import'`;
  `locator` opaque string ≤512, never a body/secret; `observed_at` epoch ms;
  `trust_tier ∈ 'verified'|'legacy-unverified'|'candidate'|'observation'`),
  `valid_from` (epoch ms|null), `revision` (int ≥1, default 1), `supersedes`
  (array of `mem_*` ids, default []), `superseded_by` (`mem_*` id|null),
  `trust_tier` (default `'verified'`; migration-created records get
  `'legacy-unverified'`), `reason` (bounded enum: `'manual'|'migration'|
  'promotion'|'superseded'|'expired'|'purged'|'review'|'unknown-status'`).
- FR-002 (TASK-001): fail-safe normalization — unknown `status` →
  `status:'archived'` + `meta.unknown_status` (≤64 chars) + `reason:
  'unknown-status'`; never coerced to `'active'`. Record-level
  `schema_version` present and `> SCHEMA_VERSION_RECORD` → same fail-safe.
  Self-supersede (own id in `supersedes`) or invalid evidence entry →
  `validateRecord` error / `normalizeRecord` null. `createRecord` accepts the
  new fields as optional kwargs; signature stays backward compatible.
- FR-003 (TASK-001): roundtrip — a v2 record without new fields normalizes
  and re-persists unchanged (defaults applied); a record with new fields
  survives `writeRecordStore`→`readRecordStore`.
- FR-004 (TASK-002): `sensitiveValueScanner.js` adds two pattern classes:
  `private-key-block` (full `-----BEGIN … PRIVATE KEY-----` … `-----END …
  PRIVATE KEY-----` multiline block) and `generic-credential`
  (`(password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)
  \s*[:=]\s*['"]?[A-Za-z0-9/+=_.-]{16,}`). Returns stay label-only.
- FR-005 (TASK-002): new `src/core/memory/writeGuard.js` —
  `guardWritePayload(payload, {config}) → {ok:true} | {ok:false, reason:
  'secret-detected', labels[]}` deep-scans `text`, `meta.*` string leaves,
  `evidence[*].locator`; `redactWritePayload(payload, {config}) → {payload,
  redacted:boolean, labels[]}` replaces matched spans with
  `[REDACTED:<label>]` for bulk lanes (migration/export). Honors
  `isSensitiveDataGateEnabled(config)` + `loadSensitiveAllowlist(config)`.
  Never returns/logs matched values.
- FR-006 (TASK-002): mirror twin
  `template_project/.claude/ukit/runtime/sensitive-value-scanner.mjs` receives
  the same two pattern classes (parity enforced by existing consistency
  tests).
- FR-007 (TASK-003): records document becomes `{schemaVersion:2, generation:
  <int>, tombstones: [...], records: [...]}`; `readRecordStore` returns
  `{records, invalidSkipped, state, generation, tombstones}`; absent
  `generation`/`tombstones` → `0`/`[]`. `writeRecordStore` bumps
  `generation` by 1 per write.
- FR-008 (TASK-003): unsupported doc `schemaVersion` (>2 or non-numeric) →
  `state:'unsupported-schema'`, zero records, never written. Tombstones:
  `{id, fingerprint, purged_at}` bounded to 512 entries FIFO; helper
  `isTombstoned(doc, {id, fingerprint}) → boolean` exported from
  recordStore.js.
- FR-009 (TASK-003): corrupt-on-write — `mutateRecordStore` with
  `state:'corrupt'` copies the file to `<dir>/quarantine/<basename>-<ts>.json`
  via exclusive create + mode 0600, then throws `StoreCorruptError` (typed,
  `code:'store-corrupt'`); with `opts.onCorrupt === 'quarantine-empty'` it
  quarantines then proceeds on an empty doc (explicit restore path only).
  Corrupt bytes are never overwritten in place. Same treatment for
  `state:'unsupported-schema'` (quarantine + fail, no empty-proceed option).
- FR-010 (TASK-003): `fileOps.writeJson`/`writeFileAtomic` gain `{fsync}` —
  tmp file is `filehandle.sync()`'d before rename (best-effort: `ENOTSUP`/
  `EINVAL`/`EBADF` ignored, other errors propagate); recordStore passes
  `fsync:true`. SMB locking semantics stay unmeasured (W0 unknown) — the
  fail-closed lock + exclusive-create quarantine are the mitigation; recorded
  §14.
- FR-011 (TASK-004): new `src/core/memory/mutateMemory.js` —
  `mutateMemory(target, envelope) → Promise<result>`; `target =
  {kind:'project', projectRoot} | {kind:'user', homeDir}`; `envelope = {op,
  payload?, idempotencyKey?, expectedRevision?, expectedGeneration?, actor?,
  confirmScope?}`; `op ∈ 'add'|'update'|'archive'|'forget'|'purge'|'restore'`.
  Result `{status:'ok'|'conflict'|'rejected'|'duplicate'|'not-found'|
  'corrupt'|'disabled'|'review-queue-full', record?, reason?, labels?}` —
  domain failures are typed results, never throws (lock timeout still throws
  per mutateRecordStore contract).
- FR-012 (TASK-004): pipeline inside the store lock — tombstone check
  (add/restore of a tombstoned id/fingerprint → `rejected:
  'tombstoned'`) → optimistic checks (`expectedRevision` vs
  `record.revision`, `expectedGeneration` vs doc generation → `conflict`) →
  classification hook (`op:'add'` calls injected `classifyAdd`, default
  passthrough until TASK-006) → writeGuard reject → persist via
  `writeRecordStore` → journal append. `purge` removes the record + appends
  `{id, fingerprint: source_fingerprint ?? sha1(text), purged_at}` to doc
  tombstones; `archive`/`forget` set `status:'archived'` (forget additionally
  signals the caller to clean legacy mirrors — see FR-017); `restore` merges
  records with `source_fingerprint` dedupe + tombstone precedence + guard in
  redact-mode. User-target `purge` requires `confirmScope:'user'` else
  `rejected:'scope-confirm-required'`.
- FR-013 (TASK-004): idempotency — journal at `<v2dir>/mutation-journal.json`
  (`{entries: {<key>: {op, recordId, at}}}`, cap 256 FIFO) written inside the
  same locked RMW; `add` also stamps `meta.idem` = key. Replay →
  `{status:'duplicate', record}` without a second write.
- FR-014 (TASK-004): `storeV2.addRecord`/`updateRecord`/`saveRecords` and
  `userMemory.addUserRecord`/`updateUserRecord`/`removeUserRecord`/
  `saveUserRecords` delegate to `mutateMemory` (signatures preserved).
  `saveRecords`/`saveUserRecords` map to `op:'restore'` — the explicit
  migrate/restore path; no unguarded public write remains.
- FR-015 (TASK-004): `memoryV2.enabled === false` → `{status:'disabled'}`;
  corrupt store → `{status:'corrupt'}` (quarantine already done by
  mutateRecordStore).
- FR-016 (TASK-005): `store.js forgetMemoryItemV2` routes through
  `mutateMemory` `op:'forget'` (archive + legacy mirror unlink preserved);
  user-scope forget archives user records via the same op.
- FR-017 (TASK-005): `migrate.js` merge runs through `mutateMemory`
  `op:'restore'` — tombstoned fingerprints are skipped, guard runs in
  redact-mode, migrated records get `trust_tier:'legacy-unverified'`.
- FR-018 (TASK-005): `token/index.js` gains `deletePromptCacheEntries(
  projectRoot, {selectedIds}) → {removed}` — drops prompt-cache entries whose
  `metadata.selectedIds` intersect the purged ids. The sweep is caller-side:
  `mutateMemory` `purge` callers (store.js forget/purge path, CLI) invoke it —
  store.js itself does not call the sweep internally. Purge also removes the
  record from any in-memory result set — no index exists to invalidate.
- FR-019 (TASK-005): purge non-resurrection — a purged record does not come
  back via v1 re-migration, `saveRecords` restore, import of an old export,
  prompt cache, or legacy mirror file.
- FR-020 (TASK-006): new `src/core/memory/writeClassification.js` —
  `classifyWrite(candidate, existing, {now}) → {action:'ADD'|'ENRICH'|
  'SUPERSEDE'|'NOOP'|'REVIEW', targetId?, reason}`. Deterministic rules in
  order: (a) normalized-text + scope + project_id identical and no new
  evidence → NOOP; (b) same key with new evidence/provenance/confidence →
  ENRICH (merge evidence ≤8, bump `revision`); (c) explicit
  `payload.supersedes` → SUPERSEDE (target must exist, not self, not already
  superseded → target gets `superseded_by` + `status:'archived'` +
  `reason:'superseded'`); (d) same normalized text, different
  scope/project_id → REVIEW (`'scope-ambiguous'`); (e) contradiction
  heuristic — same `meta.signature`/`meta.subject` with different value, or
  negation-only text delta → REVIEW (`'contradiction'`); (f) target record
  `created_by ∈ 'user'|'cli'` or `meta.userEdited` and writer differs →
  REVIEW (`'user-edit-conflict'`); else ADD.
- FR-021 (TASK-006): REVIEW records persist with `status:'archived'` +
  `meta.review_status:'pending'` + `meta.review_reason` — invisible to recall
  (non-active) but listable as the review queue; queue bounded at 64 pending
  per store → further REVIEW writes get `{status:'review-queue-full'}`.
  Approval stays manual (existing candidate/promote flows).
- FR-022 (TASK-006): `mutateMemory` `op:'add'` wires `classifyAdd =
  classifyWrite`; NOOP → `{status:'duplicate'}`; ENRICH/SUPERSEDE patch the
  target inside the same locked write; REVIEW → stored per FR-021.
- FR-023 (TASK-007): `memory.js` — `v2 promote`/`v2 stale` route through
  `mutateMemory` (`expectedRevision` from the fetched record); `episode`
  passes `idempotencyKey: ledgerKey`; new `memory purge <id>` (project) and
  `memory --user purge <id>` (requires `--confirm`); `forget` keeps
  archive semantics; `export` output passes `redactWritePayload`.
- FR-024 (TASK-007): `store.js exportMemory` redacts via writeGuard in
  redact-mode for both v2 and legacy lanes.
- FR-025 (TASK-007): CLI output on guard rejection prints labels only —
  `[UKit] rejected: secret-detected (<labels>)` — never the value.
- FR-026 (TASK-008): `learningCandidates.js` — `observeLearningSignal` /
  `maybeCreateCandidate` route through `mutateMemory` with
  `idempotencyKey` (signal hash / candidate signature) and
  `trust_tier:'observation'`/`'candidate'`; stage gating unchanged.
- FR-027 (TASK-008): `deltaOverlays.js` — `registerOverlay` /
  `persistOverlayStatus` / `rollbackOverlay` route through `mutateMemory`
  (`expectedRevision` on status transitions); overlay records get
  `trust_tier:'candidate'` until approved → `'verified'` on approval.

## 6. Fullstack scope

### Backend
- `src/core/memory/records.js` (schema), `recordStore.js` (doc/durability),
  `fileOps.js` (fsync), `sensitiveValueScanner.js` (patterns),
  `writeGuard.js` (new), `mutateMemory.js` (new), `writeClassification.js`
  (new), `storeV2.js`, `userMemory.js`, `store.js`, `migrate.js`,
  `learningCandidates.js`, `deltaOverlays.js`, `src/core/token/index.js`
  (cache sweep), `src/cli/commands/memory.js`.

### Database / schema / migrations
- Records doc → `{schemaVersion:2, generation, tombstones[], records[]}`;
  record fields per FR-001. No file-format migration needed: absent fields
  default on read; old readers ignore unknown record fields (additive).
- New artifacts: `v2/quarantine/` dir, `v2/mutation-journal.json`, doc-level
  `tombstones` array. User store mirrors the same doc shape at
  `~/.ukit/storage/memory/v2/`.

### API contract
- `mutateMemory(target, envelope) → result` (FR-011/012);
  `guardWritePayload`/`redactWritePayload` (FR-005);
  `classifyWrite(candidate, existing, {now})` (FR-020);
  `isTombstoned(doc, {id, fingerprint})` (FR-008);
  `deletePromptCacheEntries(projectRoot, {selectedIds})` (FR-018).

### Frontend UI and state
- N/A — CLI text output only; new `purge` subcommand + label-only rejection
  line (FR-023/025).

### Integration
- `storeV2`/`userMemory`/`store`/`migrate`/`learningCandidates`/
  `deltaOverlays`/CLI all converge on `mutateMemory`; prompt-cache sweep on
  purge; legacy mirror unlink on forget preserved.

### Security and permissions
- Guard on every write entry point + export egress; quarantine files mode
  0600; user-scope purge requires explicit confirm; tombstones carry no body;
  journal carries ids/keys only — no text.

### Performance
- Whole-file JSON RMW unchanged (W3 decides storage); journal/tombstones
  bounded (256/512); guard scan is regex-class on bounded text fields.

### Observability / logging
- Typed result codes (`conflict`/`rejected`/`duplicate`/`corrupt`/
  `review-queue-full`) — labels and codes only, never matched secret values,
  record bodies, or prompt text in logs/errors.

### Deployment and rollback
- Additive: old records readable; rollback = revert code — doc stays valid
  (unknown fields ignored by old normalize; `generation`/`tombstones`
  ignored). Tombstones must NOT be dropped by a rollbacked writer —
  `writeRecordStore` preserves doc tombstones it read.

## 7. Data model

Record (additive): `evidence[]`, `valid_from`, `revision`, `supersedes[]`,
`superseded_by`, `trust_tier`, `reason` — per FR-001.
Doc: `{schemaVersion:2, generation:int, tombstones:[{id, fingerprint,
purged_at}]≤512, records[]}`.
Journal: `{entries:{<key>:{op, recordId, at}}}` ≤256.
Quarantine: `<v2dir>/quarantine/<basename>-<epochMs>.json`, mode 0600,
retention = manual review (never auto-deleted, never auto-restored).

## 8. API contract

```
mutateMemory(target, envelope) -> Promise<{
  status: 'ok'|'conflict'|'rejected'|'duplicate'|'not-found'|'corrupt'|'disabled'|'review-queue-full',
  record?, reason?, labels? }>
  target  = {kind:'project', projectRoot} | {kind:'user', homeDir}
  envelope= {op:'add'|'update'|'archive'|'forget'|'purge'|'restore',
             payload?, idempotencyKey?, expectedRevision?, expectedGeneration?,
             actor?, confirmScope?}
guardWritePayload(payload, {config}) -> {ok:true} | {ok:false, reason:'secret-detected', labels[]}
redactWritePayload(payload, {config}) -> {payload, redacted:boolean, labels[]}
classifyWrite(candidate, existing, {now}) -> {action, targetId?, reason}
isTombstoned(doc, {id, fingerprint}) -> boolean
deletePromptCacheEntries(projectRoot, {selectedIds}) -> Promise<{removed:int}>
readRecordStore(path) -> {records, invalidSkipped, state, generation, tombstones}
  state += 'unsupported-schema'
```

## 9. UI behavior

`memory purge <id>` → `[UKit] Purged <id> (tombstone recorded).`;
`--user purge` without `--confirm` → error `re-run with --confirm`.
Guard rejection → `[UKit] rejected: secret-detected (<label>, …)`.
Corrupt store write → `[UKit] memory store is corrupt; quarantined copy at
<path> — manual review required.` No other output-shape changes.

## 10. Edge cases

- Corrupt store + write → quarantine copy + typed fail; `quarantine-empty`
  only via explicit restore.
- `schemaVersion:3` doc → `unsupported-schema`, never written, never active.
- Unknown record status (`'pending-review'` from a newer build) → archived +
  `unknown-status`, never active.
- Same `idempotencyKey` retried after crash → `duplicate`, single record.
- Stale `expectedRevision`/`expectedGeneration` → `conflict`, no write.
- Purged fingerprint re-imported via migrate/restore/export → skipped
  (tombstone precedence).
- Review queue at 64 pending → `review-queue-full`, no auto-approve.
- Secret in `meta`/`evidence.locator`/episode text → rejected/redacted;
  allowlisted sha256 value passes.
- Lock wait expired → throw (existing fail-closed contract); hook callers
  degrade per their own deadline policy.
- Tombstone array >512 → FIFO trim; doc without tombstones → `[]`.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| schema | roundtrip, invalid evidence, unknown status/schema, self-supersede, valid_from boundary | tests/core/memoryRecordsSchema.test.js (new) |
| guard | secret in text/meta/evidence, private-key block, generic credential, allowlist, gate-off, label-only | tests/core/writeGuard.test.js (new), tests/core/sensitiveValueScanner.test.js |
| durability | corrupt→quarantine, unsupported-schema, generation bump, fsync, missing-vs-corrupt | tests/core/recordStoreDurability.test.js (new), tests/core/fileOpsTransientRetry.test.js |
| mutateMemory | add/update/archive/forget/purge/restore, conflict, idempotent replay, tombstoned add, disabled, user-scope confirm | tests/core/mutateMemory.test.js (new), tests/core/memoryV2.test.js, tests/core/userMemory.test.js |
| lifecycle | forget→archive+legacy unlink, purge→tombstone+cache sweep, migrate tombstone precedence, restore no-resurrect | tests/core/memoryLifecycle.test.js (new), tests/core/migrateLegacy.test.js |
| classification | NOOP/ENRICH/SUPERSEDE/REVIEW/ADD, user-edit conflict, queue bound | tests/core/writeClassification.test.js (new) |
| CLI | purge cmd, export redaction, promote/stale via mutateMemory, episode idempotency | tests/cli/memoryCommand.test.js, tests/cli/memoryWriteGuard.test.js (new) |
| writers | lc/do via mutateMemory, trust tiers, secret rejection | tests/core/learningCandidates.test.js, tests/core/deltaOverlays.test.js |

## 12. Acceptance criteria

- [ ] `yarn test` green at each wave boundary; `npm pack --dry-run` passes.
- [ ] Two-process write burst: 0 lost updates (W0 `writeBurst` invariant).
- [ ] Corrupt store + write: quarantine copy created (0600), original bytes
      unchanged, typed `corrupt` result.
- [ ] 0 synthetic-secret persistence across CLI add/update, episode,
      candidate, overlay, migrate, restore; export redacts pre-guard data;
      no matched value in any error/log.
- [ ] Purged record absent after: v1 re-migration, restore, export-import,
      prompt-cache read, legacy mirror read.
- [ ] Unknown status/schema never becomes `active`; `unsupported-schema`
      doc never written.
- [ ] Classification deterministic: same inputs → same action; REVIEW never
      recall-eligible; queue bounded.
- [ ] All normal writes route through `mutateMemory` — grep shows no
      `mutateRecordStore`/`writeRecordStore` caller outside
      `mutateMemory.js`/`recordStore.js` internals + explicit restore.

## 13. Migration / upgrade steps

None required — additive doc/record fields default on read; first write
bumps `generation` 0→1 and adds `tombstones:[]`. Existing `records.json`
files are valid input. Rollback: revert code; doc remains readable
(unknown fields/keys ignored by old code paths — verified by roundtrip
test).

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Tombstone location | inside records doc (`tombstones[]`, ≤512) | one atomic write with the purge; no second store to keep consistent |
| `forget` vs `purge` | forget = archive + legacy unlink; purge = remove + tombstone + cache sweep | blueprint: three distinct ops; `removeUserRecord` maps to purge (explicit user delete) |
| Guard default on writes | reject (CLI/interactive), redact (migrate/export bulk) | reject is safest for single records; redact avoids silent loss in bulk lanes |
| REVIEW storage | `status:'archived'` + `meta.review_status:'pending'` | invisible to recall via existing policy; no new status enum needed |
| Superseded target | `status:'archived'` + `superseded_by` + `reason:'superseded'` | fixed status enum; eligible() already denies |
| Idempotency store | `mutation-journal.json` ≤256 + `meta.idem` on adds | bounded; journal miss falls back to record-meta scan |
| fsync | opt-in flag, recordStore passes `fsync:true`, transient-unsupported errors ignored | durability without breaking EXDEV/overlay FS |
| SMB/network FS | unmeasured (W0 unknown); fail-closed lock + exclusive-create quarantine is the mitigation | honest limitation, recorded not claimed |
| Import command | no dedicated `memory import` exists; "import" = migrate/restore/export-ingest paths | blueprint's import requirement maps onto existing lanes |
| Quarantine retention | manual review; never auto-delete/restore | copy may contain secrets — same boundary as canonical store |

## 15. Review checklist

- [ ] Every FR testable (Given/When/Then or command) — see §11.
- [ ] All write entry points enumerated in io-inventory route through
      `mutateMemory` or are explicit restore paths.
- [ ] No mirror/read-path changes; no storage-engine work; no flags added.
- [ ] Tombstone + quarantine carry no record bodies beyond the source file
      copy (quarantine) — tombstones are id+fingerprint+ts only.
- [ ] Multi-engine: hooks/CLI on claude-code/codex/omp reach the same
      `mutateMemory` via `ukit memory` — no engine-specific code.
