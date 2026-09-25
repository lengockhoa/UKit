# TASK-002 — agentRuntime: pre-journal continuation check + append lock + ENOENT-scoped replay (C79-02/03/08)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-002, FR-003, FR-008
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close three linked journal-integrity bugs: (a) `deliver()` journals an event then throws `unknown_continuation` when the classifyFn-routed node has no registered continuation — disk/memory divergence; (b) `appendEvent`'s lock-free loadCursor→appendLine lets two writers append the same seq → permanent `journal_corrupt`; (c) `ensureInst`'s bare catch on continuations replay conflates ENOENT with EACCES/EMFILE, silently dropping every registration.

## Target Files

- `src/core/agentRuntime/vmEngine.js:505-519` — check `inst.continuations[nodeId]` exists BEFORE `appendEvent`; missing → `escalateUnclassified(inst, event)` (never journaled). Also `:452-463` — scope replay catch to `err?.code === 'ENOENT'`; rethrow everything else.
- `src/core/agentRuntime/eventStore.js:168-180` — wrap `loadCursor`→`appendLine` in `withFileLock` (journal file path); lock-wait expiry → `EventStoreError('journal_lock_timeout', operationId)` (new sanctioned code, SPEC §14).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | deliver event to running node WITH continuation | `{consumed:true}` + journaled + transition | plan with registered continuation |
| 2 | regression | classifyFn routes to node WITHOUT continuation | `{consumed:false, code:'escalated'}`; journal contains NO entry for that eventId | running node, empty continuations, stub classifyFn returning `{action:'route', outcome:'x'}` |
| 3 | regression | two appendEvent calls racing same seq | second rejects `out_of_order` typed; journal readable, no `journal_corrupt` | concurrent appendEvent promises, same operationId+seq, distinct eventIds |
| 4 | edge (error kind) | continuations.jsonl unreadable (EACCES) | `ensureInst` rethrows EACCES — NOT silent empty registration | mock readFile rejecting EACCES |
| 5 | edge (boundary) | continuations.jsonl ENOENT | ensureInst proceeds with no continuations (unchanged) | no file on disk |
| 6 | regression | journal append lock-wait expiry | `EventStoreError` code `journal_lock_timeout` | held `.lock` fixture + short maxWaitMs |

## Test Files

- `tests/core/agentRuntime/vmEngine.test.js` — cases 1, 2, 4, 5 (file exists).
- `tests/core/agentRuntime/eventStore.test.js` — cases 3, 6 (file exists).

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/vmEngine.test.js tests/core/agentRuntime/eventStore.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Selector-less running node escalates WITHOUT journaling (no divergence).
- [ ] Concurrent same-seq appends cannot produce a corrupt journal.
- [ ] EACCES on continuations replay surfaces; ENOENT still tolerated.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `withFileLock(filePath, fn, opts)` from `src/core/fileOps.js:229` (returns `undefined` on wait expiry — map to `journal_lock_timeout`).
- Produces: `deliver` may return `{consumed:false, code:'escalated'}` on the new pre-journal path; `EventStoreError` gains code `journal_lock_timeout` (SPEC §14).

---

## Discussion

(chưa có comment)
