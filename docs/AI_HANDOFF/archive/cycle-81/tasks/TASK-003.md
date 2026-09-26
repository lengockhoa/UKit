# TASK-003 — Sealed-segment `.zst` compression with capability fallback

- Status: `pending_review`
- Size: `M`
- Wave: `2`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR03, §10, §13
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Compress segments at seal time via `zlib.zstdCompressSync` (presence-checked;
Node ≥22.15): sealed `seg-*.jsonl` becomes `seg-*.jsonl.zst`, meta sidecar
gains `compression:'zst'|'none'`. `readSegments` decodes transparently by
extension; recovery/quarantine handle both formats; `active.jsonl` never
compressed (hot path stays plain append).

## Target Files

- `src/core/observability/segments/internal.js` — `SEALED_ZST_RE`, `zstdAvailable()` presence check (cached), compression field constants.
- `src/core/observability/segments/retention.js` — seal path: compress → write `.zst` → delete `.jsonl` only after meta write succeeds (meta first = commit point unchanged); meta gains `compression`.
- `src/core/observability/segments/readSegments.js` — enumerate `.jsonl`+`.jsonl.zst`; decode via `zlib.zstdDecompress` when needed.
- `src/core/observability/segments/recovery.js` — quarantine/validate both extensions; corrupt zst → quarantine like corrupt jsonl.

## Progress

- 2026-09-26T11:27:00 · milestone: green — zst seal/read/quarantine lands, all 6 test rows + suite pass · last-green: vitest segments+faults+rebuild 24/24, full observability 470/472 (2 rollout env failures = baseline) · files: src/core/observability/segments/internal.js, src/core/observability/segments/retention.js, src/core/observability/segments/readSegments.js, src/core/observability/segments/recovery.js, tests/core/observability/segments.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | seal on zstd-capable Node → `.zst` + meta `compression:'zst'`; readSegments returns identical records | byte-identical record stream | 50-record active.jsonl |

| 2 | edge-capability | `zstdCompressSync` absent → meta `compression:'none'`, plain `.jsonl` | records still readable | stub zlib via injected dep |
| 3 | edge-corrupt | truncated `.zst` sealed file | quarantined; coverage counts corrupt; no throw | forged truncated file |
| 4 | edge-mixed | dir containing `.jsonl` (old) + `.jsonl.zst` (new) | both enumerated in sealed-seq order | two sealed segments |
| 5 | unit | `.zst` round-trip preserves record ordering by (boot,writer,seq) | sorted stream | multi-writer fixture |
| 6 | edge-empty | zero-byte `.zst` payload (sealed empty segment) | treated corrupt→quarantine, not a record | forged file |

## Test Files

- `tests/core/observability/segments.test.js` — extend (rows 1-6).
- `tests/core/observability/faults.test.js` — corrupt-zst fault case (row 3 may live here; executor picks the file matching fault-injection conventions).

## Verification Commands

```bash
npx vitest run tests/core/observability/segments.test.js tests/core/observability/faults.test.js tests/core/observability/rebuild.test.js
npx vitest run tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; observability suite green.
- [ ] Old `.jsonl` segments remain readable; never rewritten/migrated in place.
- [ ] Compression happens only inside seal; emit/append path untouched (bench check).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `appendRecord/rotateIfNeeded/enforceRetention/readSegments/recoverTail` — signatures unchanged; decode is internal to readSegments.
- Produces: meta sidecar field `compression:'zst'|'none'`; `SEALED_ZST_RE`; `zstdAvailable()` — consumed by rebuild/projection/doctor status (TASK-016) for reporting.

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Spec asks `.zst`; plan ships capability-fallback so Node <22.15 installs degrade to `none` rather than fail. If executor finds `zlib.zstdCompressSync` absent on dev Node, tests must still pass via injected-dep stubbing — never skip the fallback branch.

#### 2026-09-26 · planner · validator-dismissal
`needs_breakdown` (4 target files > 3) dismissed: write-side (seal) and read-side (readSegments/recovery) changes must land atomically — sealing `.zst` without a reader that decodes it ships unrecoverable segments.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

---

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: ExecTask003
SUMMARY: Sealed-segment `.zst` compression per DF2-FR03: seal now claims seq via permanent `seg-<seq>.claim` markers ('wx' atomic allocator — fixes a pre-existing duplicate-`sealed_seq` race the work exposed: link+unlink let two sealers commit the same inode under different names), moves active via atomic `rename`, then compresses via `zlib.zstdCompressSync` (presence-checked, cached `zstdAvailable()`, `policy.zlib` injectable) → tmp+rename to `seg-*.jsonl.zst`, meta sidecar gains `compression:'zst'|'none'`, `.jsonl` deleted only after meta commit. `readSegments` decodes `.zst` transparently (checksum over stored bytes; decode failure/empty payload → quarantine; missing decoder → `zstd_unavailable` degrade). `listSegments`/`quarantineSegment`/`metaPathFor` handle both extensions; `active.jsonl` and the emit path untouched.
TEST_PLAN_FOLLOWED: task §Test Cases rows 1-6 — all implemented in tests/core/observability/segments.test.js (row 3 placed there: forged-file case; faults.test.js is for real process faults)
FILES_CHANGED:
  - src/core/observability/segments/internal.js: SEALED_ZST_RE, COMPRESSION_ZST/NONE, zlibOf(), cached zstdAvailable(), metaPathFor per-format sidecar (.jsonl.zst→+'.meta.json'), listSegments enumerates .jsonl+.jsonl.zst with `compressed` flag
  - src/core/observability/segments/retention.js: sealActive rewritten — claim-marker seq allocator + atomic rename (replacing racy link+unlink), post-move read for authoritative stats, zst payload via tmp+rename, meta `compression`, .jsonl unlink post-commit; policy.zlib documented
  - src/core/observability/segments/readSegments.js: .zst decode after checksum via zlibOf(opts).zstdDecompressSync; decode_failed/zero-byte → quarantine; zstd_unavailable degrade
  - src/core/observability/segments/recovery.js: quarantineSegment accepts .jsonl.zst; doc updated
  - tests/core/observability/segments.test.js: rows 1-6 (zst round-trip byte-identical, injected-stub 'none', truncated .zst quarantine, mixed legacy+new enumeration, multi-writer ordering, zero-byte .zst corrupt); sealedNames extended to both extensions; hard-cap test pins 'none' via injected stub (byte-math intent); legacy meta-path derivation uses metaPathFor
TESTS_ADDED:
  - tests/core/observability/segments.test.js — describe 'sealed-segment .zst compression (TASK-003)': 6 tests covering rows 1-6
RED_OUTPUT (excerpt — 6 failures before implementation):
  FAIL segments.test.js > sealed-segment .zst compression > seals to .zst when zstd is available … TypeError: zstdAvailable is not a function
  FAIL … falls back to compression none when zstd is unavailable — AssertionError (no compression field / no stub support)
  FAIL … quarantines a truncated .zst sealed segment — expect(zst).toBeTruthy() failed (seals stayed .jsonl)
  FAIL … enumerates legacy .jsonl and new .jsonl.zst — TypeError: zstdAvailable is not a function
  FAIL … preserves (boot,writer,sequence) ordering — TypeError: zstdAvailable is not a function
  FAIL … zero-byte .zst payload as corrupt — TypeError: zstdAvailable is not a function
  Test Files 1 failed | Tests 6 failed | 7 passed
VERIFICATION:
  command: npx vitest run tests/core/observability/segments.test.js tests/core/observability/faults.test.js tests/core/observability/rebuild.test.js
  result: 24 pass / 0 fail (3 files)
  output_excerpt: |
    ✓ tests/core/observability/rebuild.test.js (6 tests) 119ms
    ✓ tests/core/observability/segments.test.js (13 tests) 234ms
    ✓ tests/core/observability/faults.test.js (5 tests) 396ms
    Test Files  3 passed (3) / Tests  24 passed (24)
  command: npx vitest run tests/core/observability
  result: 470 pass / 2 fail — both rollout.test.js, ENVIRONMENTAL to .worktrees/ (yarn can't resolve 'vitest' inside worktree; docs:render:check DRIFT on incomplete .claude mirror) — verified: `yarn vitest --version` errors in worktree but prints vitest/2.1.9 on main checkout; neither failure touches segments code.
  output_excerpt: |
    Test Files  1 failed | 22 passed (23) / Tests  2 failed | 470 passed (472)
  command: node /tmp/repro2.mjs (40-run concurrent-seal stress: 2 writers × 8 rounds, maxSegmentBytes=2 records)
  result: 40/40 runs OK — 16 records each, zero degraded, per-writer seq order [0..7] exact
ISSUES: Pre-existing duplicate-sealed_seq race found via stress repro (concurrent sealers committed same seq under different names / same inode under different seqs) — fixed as part of this change via claim markers + rename; documented in sealActive comments. `seg-<seq>.claim` 0-byte markers are permanent by design (seq never reusable → read order can never regress); ignored by listing/retention.
HANDOFF_TO_REVIEWER: yes — status set to pending_review per handoff protocol
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (same as executor — standing single-model-host override per PLAN.md Model-Tier Guard Override)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: npx vitest run tests/core/observability/segments.test.js tests/core/observability/faults.test.js tests/core/observability/rebuild.test.js
  result: 24 pass / 0 fail (3 files)
  command: npx vitest run tests/core/observability
  result: 558 pass / 1 fail — rollout.test.js dead-docs orphan `docs/OBSERVABILITY.md` (introduced by TASK-017, commit 5eb0da5f); unrelated to segments
TEST_PLAN_COVERAGE: all-followed — rows 1-6 implemented with real assertions; RED_OUTPUT contains genuine TypeError/AssertionError output
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/core/observability/segments/retention.js:240 + internal.js:236 — crash between `writeFile(tmpPath)` and `rename(tmp→.zst)` leaves `seg-*.jsonl.zst.tmp-<pid>-<seq>` orphans; listSegments silently drops them (not sealed, not skipped, excluded from totalSegmentBytes) so they linger unreported. Non-blocking: add a `.tmp-` sweep on seal/list or report them in `skipped`.
    - file: tests/core/observability/segments.test.js (truncated-.zst test) — truncation also breaks the stored-bytes checksum, so the quarantine lands via `checksum_mismatch` not `decode_failed`; decode_failed path is still covered by the zero-byte row, so coverage intent is met.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Scope-adjacent fix of the pre-existing duplicate-sealed_seq race (link+unlink → claim-marker + atomic rename) is a correct root-cause fix, stress-proven by executor; read-side checksum-over-stored-bytes then decode is the right order. Same-model review is the documented single-model-host override.
