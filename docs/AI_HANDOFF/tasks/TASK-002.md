# TASK-002 — Post-compact resume must reach the running turn, not only the next user turn

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1 RC3, §3 D3

> Inherits `PLAN.md` §7 Global Constraints. Not repeated here.

## Goal

After an omp auto-compaction, deliver the `handoff-resume.sh` cursor to the **running** agent turn
via `deliverAs: 'steer'` in addition to the existing `'nextTurn'` copy, so a mid-task compaction
stops parking the session until the human types something.

## Target Files

- `templates/.omp/hooks/pre/ukit-bridge.js` — `runSessionCompact()` only (line 468).
  `runSessionStart()`, `sendContext()` and `hookContextMessage()` are **not** this task's to change
  (TASK-004 owns `sendContext`/`hookContextMessage`).

## Context — what is wrong today

`.omp/config.yml` sets `compaction.thresholdTokens: 350000`. When omp compacts,
`runSessionCompact` runs the `session_start` chain — `auto-prune-bash.sh`,
`reset-compact-pressure.sh`, `handoff-resume.sh` — and ships the result with:

```js
sendContext(pi, result.context, 'nextTurn');
```

`nextTurn` means the next turn. If omp's compaction ends the agent loop, the resume cursor waits for
the human. That is the reported "goes idle, then `continue` fixes it" behaviour.

`runToolCall` already proves the bridge has a channel into a *running* turn: it uses
`deliverAs: 'steer'` (line 381).

## Required behaviour

When `result.context` is non-empty, `runSessionCompact` sends the same content twice, **`steer`
first, then `nextTurn`**:

```js
sendContext(pi, result.context, 'steer');
sendContext(pi, result.context, 'nextTurn');
```

When `result.context` is empty, it sends nothing at all (both calls are already no-ops inside
`sendContext`, but the test asserts the observable result). The return value stays `undefined`.

**Additive by design.** Whether omp still accepts a `steer` message after a compaction is
**unverified** — omp is not installed here, and `archive/cycle-8/TASK-004.md:70-77` carries the
open `TODO(verify)` on post-compact event semantics. If `steer` is dropped, the `nextTurn` copy
preserves today's behaviour exactly, so being wrong costs nothing. Per §7 the executor must leave a
`TODO(verify)` comment at the new `steer` call naming `PLAN.md §3 D3`.

Duplicate delivery when both land is accepted and not a defect: `handoff-resume.sh` reads and prints
the `RUN.md` cursor without advancing state (idempotent — `archive/cycle-8/TASK-004.md:66-69`).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `post-compact resume reaches the running turn` | `messages` has length 2; both `message.content` contain `Resume immediately from cursor P2`; `runSessionCompact` still returns `undefined` | `makeFakePi({ 'handoff-resume.sh': { stdout: 'Resume immediately from cursor P2' } })`; event `{ type: 'session_compact', compactionEntry: {}, fromExtension: false }` |
| 2 | unit (happy) | `the compact payload still carries source=compact` | the last `execCalls` payload parses with `source === 'compact'` and `hook_event_name === 'SessionStart'` | as case 1 |
| 3 | edge — ordering | `steer precedes nextTurn` | `messages.map(m => m.options.deliverAs)` deep-equals `['steer','nextTurn']` | as case 1 |
| 4 | edge — empty | `an empty resume produces no messages` | `messages` deep-equals `[]`; return value `undefined` | all three `session_start` scripts stubbed with `stdout: ''` |
| 5 | edge — fail-open | `a failing resume script never blocks the compaction` | return value `undefined`; no `block` property; exactly one `pi.logger.warn` call; `messages` deep-equals `[]` | `makeFakePi({ 'handoff-resume.sh': { code: 1, stderr: 'boom' } })` with the other two scripts silent |
| 6 | regression | `cold session_start delivery is unchanged` | `runSessionStart` sends exactly one message, `options.deliverAs === 'nextTurn'` | `makeFakePi({ 'handoff-resume.sh': { stdout: 'Cursor: P2' } })`, event `{ type: 'session_start', sessionId: 'sess-1' }` |

## Test Files

- `tests/hooks/ompHookBridge.test.js` — the existing case
  `preserves source=compact and sends post-compact resume output to the next model turn` asserts
  `messages` deep-equals a **one**-element array and will fail after this change. It must be
  rewritten into cases 1-3 above, not deleted, and the rename must be called out in the executor's
  report. Cases 4-6 are new. The file's `makeFakePi` helper already records `messages`,
  `execCalls` and `warnings` — reuse it, do not add a second fake.

## Verification Commands

```bash
yarn test tests/hooks/ompHookBridge.test.js
yarn test:release-core
```

No lint or typecheck script exists in this project — see `PLAN.md` §5.

## Acceptance Criteria

- [ ] All 6 cases in §Test Cases PASS.
- [ ] `runSessionCompact` is the only function changed in the bridge; `git diff` on
      `templates/.omp/hooks/pre/ukit-bridge.js` touches no other function body.
- [ ] The `nextTurn` delivery is still present and still second — it is the fallback, not a leftover.
- [ ] A `TODO(verify)` comment sits at the new `steer` call naming `PLAN.md §3 D3`.
- [ ] `yarn test:release-core` green with no new failures.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `sendContext(pi, context, deliverAs)` — existing bridge-internal helper, current
  three-argument signature. TASK-004 later adds an optional fourth `{ display }` argument; this task
  must not anticipate it.
- Produces: (none — no exported surface changes)

---

## Discussion

### 2026-08-29 · planner · claude-opus-5

This is the one task in the cycle whose *premise* cannot be verified in this repo, so it is
deliberately shaped so that being wrong is free rather than shaped to be clever.

A reviewer might reasonably ask "why not just switch `nextTurn` to `steer`?" — because if omp drops
steer messages after a compaction, that swap converts a recoverable stall (human types `continue`,
cursor arrives, work resumes) into a lost cursor. Never trade a durable path for an unproven one.
Keeping both is the only change with a strictly non-negative worst case.

The second-order cost is the model occasionally seeing the resume cursor twice in one context. That
is noise, not corruption, and `handoff-resume.sh` is idempotent by construction.

→ @reviewer: if you disagree with the duplicate delivery, the alternative to argue for is "steer
only, and accept the lost-cursor risk" — please make that trade-off explicit rather than asking for
a detection heuristic. There is no reliable signal in the omp event payload for "is a turn still
running", and inventing one would be guesswork with no test that could falsify it.

---
