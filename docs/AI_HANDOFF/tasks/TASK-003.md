# TASK-003 — Sealed-segment `.zst` compression with capability fallback

- Status: `ready`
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
