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

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:Exec002-3 (feature-implementer)
- STATUS: PASS

### RED_OUTPUT (before implementation — vitest run tests/core/agentRuntime/vmEngine.test.js tests/core/agentRuntime/eventStore.test.js)

```
 FAIL  eventStore > journal append locking > rejects a concurrent same-seq append as out_of_order; journal stays readable
   AssertionError: expected [] to have a length of 1 but got +0   (both racers committed -> 0 rejections)
 FAIL  eventStore > journal append locking > fails journal_lock_timeout when the journal lock stays held past maxWaitMs
   AssertionError: promise resolved "{ seq: 1 }" instead of rejecting   (lock dir ignored, append ran unlocked)
 FAIL  vmEngine > classifyFn routes to a node WITHOUT continuation: escalates pre-journal, no divergence
   EventStoreError: unknown_continuation   (event journaled at appendEvent, then consumeContinuation threw — divergence)
 FAIL  vmEngine > unreadable continuations.jsonl (EACCES) rethrows instead of dropping every registration
   AssertionError: promise resolved { replayedEvents: 2, ... } instead of rejecting   (bare catch swallowed EACCES)
 FAIL  vmEngine > missing continuations.jsonl (ENOENT) hydrates with no continuations and deliver escalates pre-journal
   EventStoreError: unknown_continuation   (same divergence path)
 Test Files 2 failed (2) | Tests 5 failed | 25 passed (30)
```

### Implementation notes

- `vmEngine.js:511-515` — after classify routing, `inst.continuations[nodeId] == null` → `return escalateUnclassified(inst, event)` BEFORE `appendEvent`; the event is never journaled (FR-002).
- `vmEngine.js:474-480` — continuations replay catch rethrows everything except `err?.code === 'ENOENT'` (FR-008).
- `eventStore.js:178-208` — `loadCursor`→validate→`appendLine` wrapped in `withFileLock(journalPath)`; `undefined` result (wait expiry) → `EventStoreError('journal_lock_timeout', operationId)` (FR-003). New `opts.lockStaleMs/lockMaxWaitMs` thread the lock knobs for tests.
- `eventStore.js:187-196` — `order.duplicate` is split inside the lock: seen eventId → `{duplicate:true}` (idempotent, contract pinned); UNSEEN eventId at a committed seq → `out_of_order`. Without this distinction the loser of a same-seq race resolved `{duplicate:true}` while never having committed.
- `vmEngine.js` `journalSeq` — latent divergence surfaced by the new guard: `appendTransition` allocated seq from the deliver-check cursor, which `ensureInst` deliberately leaves at 0; post-crash transitions re-committed seq 1 and were silently dropped as "duplicate". `ensureInst` now replays each node's journal into `inst.journalSeq[id]` (journal is truth); `appendTransition` numbers from it; `deliver` advances it after `appendEvent`. The deliver-check cursor stays un-replayed so journaled-but-unconsumed redelivery still re-drives `consumeContinuation`.

### Verification Output

```
$ ../../node_modules/.bin/vitest run tests/core/agentRuntime/vmEngine.test.js tests/core/agentRuntime/eventStore.test.js
 ✓ tests/core/agentRuntime/eventStore.test.js (15 tests) 302ms
 ✓ tests/core/agentRuntime/vmEngine.test.js (15 tests) 1156ms
 Test Files  2 passed (2) | Tests 30 passed (30)

$ ../../node_modules/.bin/vitest run tests/core/agentRuntime tests/core/fileOps.test.js   (regression sweep)
 Test Files 25 passed (25) | Tests 253 passed (253)   — incl. contract (33), vmFaultInjection, recovery, diagnostics, planCompiler
```

### FILES_CHANGED

- src/core/agentRuntime/vmEngine.js — pre-journal continuation check; ENOENT-scoped replay catch; journalSeq hydration + transition seq allocation
- src/core/agentRuntime/eventStore.js — per-journal `withFileLock` around loadCursor→appendLine; `journal_lock_timeout`; unseen-eventId seq collision → `out_of_order`
- tests/core/agentRuntime/vmEngine.test.js — cases 1/2/4/5 + `readJournal` import, `pathExists2` helper
- tests/core/agentRuntime/eventStore.test.js — cases 3/6

### TEST_PLAN_FOLLOWED

Task §Test Cases — all 6 cases implemented as specified (case 2/5 stub classifyFn returns `{action:'route', outcome:'x'}`; case 4 uses `vi.spyOn(fs,'readFile')` EACCES injection; case 6 uses held `.lock` dir + `lockMaxWaitMs:50`).

### ISSUES

- RED→GREEN detour: the new out_of_order guard exposed the stale post-crash transition-seq bug (previously masked by contract's `seq<=lastSeq → duplicate`); fixed via journalSeq hydration described above. Required for correctness of the escalation journal write itself.
- Milestone commit: `a51eb7fd` on branch `handoff/task-002` (inside worktree `.worktrees/task-002`).
- Case 6's `.lock` dir also leaves a `.lock-drops.jsonl` journal entry — expected fail-closed bookkeeping from `withFileLock`.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
