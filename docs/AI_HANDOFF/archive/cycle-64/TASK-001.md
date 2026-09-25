# TASK-001 — Bounded output artifact writer (caps, hashes, ENOSPC)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 W1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 (G2-FR02, G2-FR09), §4
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Implement `src/core/agentRuntime/artifacts.js`: streams child stdout/stderr
into bounded artifact files under a given dir, enforces per-stream and total
byte caps, computes SHA-256 refs, marks truncation, and returns typed
`ArtifactError`s on write failure/ENOSPC. Pure I/O module, no policy.

## Target Files

- `src/core/agentRuntime/artifacts.js` — new module per SPEC §4.
- `tests/core/agentRuntime/artifacts.test.js` — new test file.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | small stdout+stderr → two artifact files with sha256 matching content, `truncated:false` | refs `{path,sha256,bytes,truncated,stream}` correct | tmp dir, 100 B streams |
| 2 | edge | output exceeding `maxOutputBytes` → file capped, `truncated:true`, hash covers written bytes only | capped size == limit; sha256 of file | 1 MiB source, 64 KiB cap |
| 3 | edge | injected write failure (ENOSPC) → typed `ArtifactError('artifact_write_failed'|'enospc')`, partial file fsync'd/closed, no throw-crash of caller | error code; supervisor-side caller can continue | failing write impl injected |
| 4 | edge | binary/empty stream handled; empty stream → valid ref bytes=0 | no hang; ref emitted | zero-byte stream |

## Test Files

- `tests/core/agentRuntime/artifacts.test.js`

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/artifacts.test.js
```

## Acceptance Criteria

- [ ] `createArtifactWriter(dir, limits)` + `open(operationId)` per SPEC §4.
- [ ] Caps enforced per-stream and total; truncation flag + accurate hash.
- [ ] Write failure → typed error, never unhandled rejection.
- [ ] No regression in related suite; reviewer APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — standalone fs/crypto module.
- Produces: `createArtifactWriter(dir, {maxOutputBytes, maxStderrBytes})` →
  `{ open(operationId): { stdout: Writable, stderr: Writable,
  close(): Promise<ArtifactRef[]> } }`; `ArtifactError` with `.code` —
  consumed by TASK-003 supervisor (`spec.artifactRefs` → event
  `artifactRefs[]`).

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- STATUS: DONE
- DATE: 2026-09-25

### Files
- `src/core/agentRuntime/artifacts.js` — `createArtifactWriter(dir, limits, deps?)` + `ArtifactError` (.code: `artifact_write_failed`|`enospc`). Synchronous `open(operationId)` → `{ stdout, stderr, close() }`; `close()` resolves `ArtifactRef[]` `{ path, sha256, bytes, truncated, stream, error? }`.
- `tests/core/agentRuntime/artifacts.test.js` — 6 tests (4 required matrix + total-cap + never-written close).

### Design notes
- Per-stream caps (`maxOutputBytes`/`maxStderrBytes`) + shared `maxTotalBytes` budget enforced in the Writable `write` hook; over-cap bytes dropped, `truncated:true`, SHA-256 covers written bytes only.
- `deps` injectable (`openImpl`/`writeImpl`/`fsyncImpl`/`closeImpl`/`mkdirImpl`) for fault injection — ENOSPC path verified via injected `writeImpl`.
- Write errors surface as typed `ArtifactError` on the stream and are recorded on `ref.error`; `close()` still fsyncs/closes the partial file and resolves — no unhandled rejection (`handleReady` pre-handled; awaiters still reject).

### Verification
- `yarn vitest run tests/core/agentRuntime/artifacts.test.js` → 6/6 pass.
- `vitest run tests/core/agentRuntime/` → 54/54 pass (no regression in contract/eventStore/flagOff/liveness).
- RED observed first: suite failed with module-missing before implementation.

## Reviewer Verdict

- REVIEWER_MODEL: devin/swe-2
- VERDICT: APPROVED-WITH-MINOR
- DATE: 2026-09-25
- Model-Tier Guard Override: EXECUTOR_MODEL == REVIEWER_MODEL — proceeding under standing PLAN.md override.

### Verification re-run
- `yarn vitest run tests/core/agentRuntime/artifacts.test.js` → 6/6 pass (re-run by reviewer).

### Findings
- Correct: per-stream + total caps enforced in `write` hook, over-cap dropped with `truncated:true`; SHA-256 covers written bytes only; typed `ArtifactError` (`enospc`/`artifact_write_failed`); `handleReady` pre-handled so failed open/write never produces an unhandled rejection; `close()` fsyncs/closes partial file and resolves `ArtifactRef[]` with `error` field — matches §Interfaces contract for TASK-003.
- Minor (non-blocking): `mkdirImpl(dir)` invoked once per stream (redundant but harmless, `recursive:true`); `close()` not idempotent — a second call would `hash.digest` again and throw, contract assumes single call.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C64 precedent). Reviewer independently re-ran Verification Commands.
