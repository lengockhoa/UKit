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
