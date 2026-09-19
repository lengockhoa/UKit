# TASK-003 — Context Packet v1 contract (packet.js)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Implement the Context Packet v1 contract — `createPacket`, `validatePacket`, `addEvidence`, `packetToText` — the shared envelope every `ukit code` result travels in (SPEC §5).

## Target Files

- `src/core/codeintel/packet.js` — NEW: full contract per SPEC §5.
- `tests/core/contextPacket.test.js` — NEW: tests below.

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `createPacket` produces schema-complete packet (all §5 keys, `version:1`) | `validatePacket().ok === true` | `{repo:'/r',snapshot:'abc',taskType:'targeted',budget:{requested:2000}}` |
| 2 | edge | `validatePacket` flags missing `snapshot`/`version`/non-array `evidence` | `ok:false` + error per bad field | `{}`, packet missing `snapshot` |
| 3 | edge | `addEvidence` rejects evidence without `level|source|why` | throws / returns packet unchanged + validation error | evidence `{level:'L1'}` only |
| 4 | unit | `packetToText` renders `## Anchors`/`## Evidence`/`## Omitted` sections incl. freshness stale flag | string contains headers + `stale: true` when set | packet with 2 evidence + `freshness.stale=true` |

## Test Files

- `tests/core/contextPacket.test.js`

## Verification Commands

```bash
yarn test tests/core/contextPacket.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `packetToText` output is deterministic (no clock/random in static fields — CTX-04).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `createPacket`, `validatePacket`, `addEvidence`, `packetToText` — signatures in SPEC §5. Used by TASK-008 (retriever fills evidence), TASK-010 (compiler), TASK-011 (CLI `--json`).

---

## Discussion

(chưa có comment)

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-6 (unic-code)
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT:
```
FAIL tests/core/contextPacket.test.js
Error: Failed to load url ../../src/core/codeintel/packet.js (resolved id: ../../src/core/codeintel/packet.js) in tests/core/contextPacket.test.js. Does the file exist?
 Test Files  1 failed (1)
      Tests  no tests
error Command failed with exit code 1.
```
Verification Output:
```
$ yarn test tests/core/contextPacket.test.js
 RUN  v2.1.9
 ✓ tests/core/contextPacket.test.js (4 tests) 3ms
 Test Files  1 passed (1)
      Tests  4 passed (4)
Done in 0.51s.
```
Status: PASS
Note: node_modules absent in fresh worktree — ran `yarn install --frozen-lockfile` first; all 4 test cases pass; packetToText deterministic.
