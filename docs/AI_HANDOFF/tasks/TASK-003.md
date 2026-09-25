# TASK-003 — Store durability: doc generation/tombstones, quarantine-on-corrupt, fsync (M02-02 + M02-03b)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007, FR-008, FR-009, FR-010; §7; §10; §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Harden the records-document core: `generation` counter + doc-level
`tombstones[]`, `unsupported-schema` state, quarantine-copy on corrupt
writes (never overwrite), and best-effort fsync before rename.

## Target Files

- `src/core/memory/recordStore.js` — doc shape becomes `{schemaVersion:2,
  generation:int, tombstones:[{id, fingerprint, purged_at}]≤512,
  records:[]}`. `readRecordStore` returns `{records, invalidSkipped, state,
  generation, tombstones}`; absent `generation`/`tombstones` → `0`/`[]`;
  doc `schemaVersion` non-numeric or `>2` → `state:'unsupported-schema'`,
  `records:[]`. `writeRecordStore(recordsPath, records, {generation,
  tombstones} = {})` writes `generation+1` (from arg or re-read default 0)
  and preserves tombstones. New export `isTombstoned(doc, {id, fingerprint})
  → boolean` (doc = readRecordStore result or `{tombstones}`). Tombstone
  array trimmed FIFO at 512 on write. `mutateRecordStore(recordsPath,
  mutate, opts = {})`: when read state is `corrupt` → quarantine-copy the
  file to `<dirname>/quarantine/<basename>-<epochMs>.json` via
  `copyFileRawExclusive` + `fs.chmod(0o600)` (best-effort), then throw
  `StoreCorruptError` (`error.code === 'store-corrupt'`, message carries
  quarantine path, never file content); `opts.onCorrupt ===
  'quarantine-empty'` quarantines then proceeds on an empty doc (explicit
  restore path). `unsupported-schema` → quarantine + throw
  `StoreCorruptError` with `code:'unsupported-schema'` — NO empty-proceed
  option. `missing`/`empty`/`ok` proceed as today.
- `src/core/fileOps.js` — `writeFileAtomic(filePath, content, {fsync} = {})`:
  when `fsync:true`, open the tmp file and `filehandle.sync()` before
  rename; ignore `ENOTSUP`/`EINVAL`/`EBADF` (filesystems without fsync),
  propagate other errors. `writeJson(filePath, data, opts)` forwards opts.
- `tests/core/recordStoreDurability.test.js` (new) — cases below.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | writeRecordStore ×2 then read | `generation` 1→2; tombstones preserved; records roundtrip | tmp records path |
| 2 | edge (corrupt write) | mutateRecordStore on malformed JSON | quarantine file exists in `quarantine/` (mode 0600), original bytes unchanged, throws `code:'store-corrupt'` | tmp dir, garbage records.json |
| 3 | edge (unsupported schema) | doc `{schemaVersion:3, records:[…]}` | read → `state:'unsupported-schema'`; mutate → quarantine + `code:'unsupported-schema'`; no empty-proceed even with `onCorrupt:'quarantine-empty'` | tmp doc |
| 4 | edge (missing vs corrupt) | ENOENT path vs parse-fail path | `missing` proceeds (mutate writes fresh doc); `corrupt` quarantines — distinct handling | tmp dir |
| 5 | edge (quarantine-empty) | `onCorrupt:'quarantine-empty'` on corrupt file | quarantine copy created AND mutation proceeds on empty doc | tmp corrupt file |
| 6 | unit | `isTombstoned` id + fingerprint match | true for matching id OR fingerprint; false otherwise | doc with tombstones |
| 7 | edge (tombstone bound) | write doc with 513 tombstones | persisted array ≤512, oldest dropped (FIFO) | constructed doc |

## Test Files

- `tests/core/recordStoreDurability.test.js` (new) — cases 1–7.

## Verification Commands

```bash
yarn vitest run tests/core/recordStoreDurability.test.js tests/core/memoryV2.test.js tests/core/memoryLoaderStates.test.js tests/core/userMemory.test.js tests/core/fileOpsTransientRetry.test.js tests/core/fileOpsLockSpin.test.js tests/core/migrateLegacy.test.js
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: `recordStore.js`/`fileOps.js` → tests-map
`tests/core/fileOpsLockSpin.test.js` + `tests/core/fileOpsTransientRetry.test.js`;
consumers pinned via memoryV2/memoryLoaderStates/userMemory/migrateLegacy;
new durability file added (≥1 file floor satisfied).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Corrupt bytes never overwritten; quarantine copy is mode 0600 and
      carries no content into logs/errors (SPEC §10).
- [ ] `unsupported-schema` doc never written and never yields records.
- [ ] fsync failures on unsupported FS do not break writes (EXDEV/overlay
      path intact).

## Dependencies

- TASK-001 (normalizeRecord must preserve new record fields through the
  doc roundtrip — landing TASK-003 first would silently drop them)

## Interfaces

- Consumes: `fileOps.{readJsonIfExists, writeJson, withFileLock,
  copyFileRawExclusive}`, `records.normalizeRecord` (TASK-001 shape).
- Produces: `readRecordStore → {records, invalidSkipped, state, generation,
  tombstones}` (state += `'unsupported-schema'`); `writeRecordStore(path,
  records, {generation, tombstones})`; `mutateRecordStore(path, mutate,
  {onCorrupt})`; `isTombstoned(doc, {id, fingerprint})`; `StoreCorruptError`
  — consumed by TASK-004 (mutateMemory), TASK-005 (migrate restore path).

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Tombstones live inside the records doc (not a sidecar) so purge is one
atomic write — SPEC §14. `unsupported-schema` gets quarantine+fail with no
empty-proceed: proceeding empty on a newer-schema doc would destroy data
written by a newer build. SMB lock/quarantine semantics unmeasured (W0
unknown) — fail-closed lock + exclusive-create quarantine is the
mitigation; do not claim SMB reliability in comments or report.
`storeV2Loader`/`retrieval` treat any non-`missing`/`empty` state as
authoritative — `unsupported-schema` automatically blocks legacy fallback
(FR-008 W1), no read-path change needed.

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

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (RegionalSwift) / RED_OUTPUT: `Test Files 1 failed (1) — Tests 7 failed (7)` (recordStoreDurability.test.js, all 7 cases failing pre-implementation)

### Changes
- `src/core/fileOps.js`: `writeFileAtomic(filePath, content, {fsync})` — when `fsync:true`, opens tmp file and `handle.sync()` before rename; ignores `ENOTSUP`/`EINVAL`/`EBADF`, propagates other errors. `writeJson(filePath, data, opts)` forwards opts.
- `src/core/memory/recordStore.js`: doc shape `{schemaVersion:2, generation, tombstones≤512, records}`; `readRecordStore` returns `{records, invalidSkipped, state, generation, tombstones}` with new `unsupported-schema` state (non-numeric or `>2` schemaVersion → `records:[]`); `writeRecordStore` writes `generation+1` (arg or re-read default 0), preserves + FIFO-trims tombstones at 512, passes `fsync:true`; new `isTombstoned(doc, {id, fingerprint})` (id OR fingerprint match); new `StoreCorruptError` export; `mutateRecordStore(path, mutate, {onCorrupt})` — `corrupt` → quarantine-copy to `<dir>/quarantine/<basename>-<epochMs>.json` via `copyFileRawExclusive` + best-effort `chmod 0600`, then throws `code:'store-corrupt'` (message carries quarantine path, never content); `onCorrupt:'quarantine-empty'` quarantines then proceeds on empty doc; `unsupported-schema` → quarantine + `code:'unsupported-schema'`, no empty-proceed; `missing`/`empty`/`ok` unchanged.

### Verification
- RED: 7/7 failed before implementation.
- `vitest run tests/core/recordStoreDurability.test.js tests/core/memoryV2.test.js tests/core/memoryLoaderStates.test.js tests/core/userMemory.test.js tests/core/fileOpsTransientRetry.test.js tests/core/fileOpsLockSpin.test.js tests/core/migrateLegacy.test.js` → **48/48 PASS**.
- `git diff --check` → clean.
- Changes left UNCOMMITTED. `node_modules` symlinked to main repo (worktree lacks install).

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: devin/swe-2 (standing Model-Tier Guard Override, PLAN.md §Model-Tier Guard Override — single-model host)
- EXECUTOR_MODEL: devin/swe-2
- VERIFICATION_RERUN: `vitest run` 7 files → 48/48 PASS (recordStoreDurability 7/7); `git diff --check` clean. Re-run independently by reviewer.
- FINDINGS: none blocking. Verified: (a) `unsupported-schema` quarantines then throws with no `onCorrupt` escape hatch — newer-build data protected; (b) quarantine uses `copyFileRawExclusive` (COPYFILE_EXCL + ensureDir) so corrupt bytes are never overwritten, chmod 0600 best-effort, error messages carry path not content; (c) fsync opens tmp `'r'` + `handle.sync()` before rename, ignores only ENOTSUP/EINVAL/EBADF, other errors propagate; (d) tombstone `.slice(-512)` drops oldest (FIFO) as spec'd; (e) `mutate` contract `{result}`-only skips write, `postWrite` runs inside lock — matches TASK-004/005 consumers. Minor note (P3, non-blocking): `writeRecordStore` re-reads the doc when generation/tombstones args are omitted — extra read per write, acceptable under lock.
- NEXT_STATUS_FOR_INDEX: done

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C58 precedent). Reviewer independently re-ran Verification Commands.
