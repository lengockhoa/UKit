# TASK-001 — G7: explainable trace/replay viewer (diagnostics.js)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 W1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G7-FR01/02, §4, §5, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

New module `src/core/agentRuntime/diagnostics.js` with two pure readers:
`renderOperationTimeline(dir, operationId, opts?)` → deterministic frozen
`SanitizedTimeline` (ordered `Step[]` where `summary` is assembled from
eventType + enumerated code fields — never copied from `safePayload`
text), and `replayOperation(dir, operationId, opts?)` → read-only frozen
`ReplayResult` folding the journal through `validateTransition`
(contract.js:78). Replay MUST NOT spawn, signal, write, or enqueue —
journal + contract are the only inputs.

## Target Files

- `src/core/agentRuntime/diagnostics.js` — new module.
- `tests/core/agentRuntime/diagnostics.test.js` — new test file.

## Progress

### 2026-09-25 — Executor (ForeignViper)

- RED: new test file failed at import (`diagnostics.js` absent, 0 tests collected).
- GREEN: `vitest run tests/core/agentRuntime/diagnostics.test.js` → 7/7 pass.
- Regression: `vitest run tests/core/agentRuntime/` → 23 files / 222 tests pass.
- Implementation: `renderOperationTimeline` + `replayOperation` in new
  `src/core/agentRuntime/diagnostics.js`; summaries assembled from eventType +
  whitelisted code fields (state-validated from/to, `^[a-z0-9_.:-]{1,64}$` codes,
  finite numerics) — raw safePayload text never copied; `journal_missing` /
  `malformed_event` / `unsupported_contract_version` DiagnosticsError codes;
  truncated-tail detection via unterminated final line; replay folds through
  `validateTransition`, stops at `recovery_boundary`/`replay_boundary`, records
  `external_input` for model.*/tool.* events; all outputs frozen.
- Read-only proven by test: `vi.mock('node:child_process')` spawn/execFile
  never called; fs write/append/rename spies never called; dir sha256 hash
  unchanged across two replays; results byte-identical.

## Executor Report

EXECUTOR_MODEL: devin/swe-2
STATUS: DONE — all 6 §Test Cases implemented and passing; §Verification Commands clean.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | completed op journal → full timeline + `replayable:'full'` | `steps[]` ordered by seq, `terminalState` = derived terminal, `replayable:'full'`, `gaps:[]` | tmpdir journal: spawn→progress→completed events |
| 2 | unit | `recovery_required` op → `partial` + typed gap | `derivedState:'recovery_required'`, `replayable:'partial'`, gap code `recovery_boundary`/`external_input`; state never inferred past the boundary | journal ending in `recovery_required` + post-boundary event |
| 3 | edge | missing journal | throws/rejects typed `DiagnosticsError` code `'journal_missing'` | empty tmpdir |
| 4 | edge | truncated/corrupt journal tail | `journalTruncated:true`; steps end at last good seq; tail discarded (same as readJournal) | journal with truncated final line |
| 5 | edge | read-only guarantee + determinism | replay twice → byte-identical result; dir mtime/hash unchanged; no spawn/write calls (spy on fs write fns / child_process) | any valid journal, fs spy |
| 6 | edge | `safePayload` with secret-shaped/oversize strings | `summary` contains only codes/eventType — raw payload string never copied into output | payload `{"cmd":"export AWS_SECRET=AKIA..."}` fixture |

## Test Files

- `tests/core/agentRuntime/diagnostics.test.js` — all tests above.

## Verification Commands

```bash
yarn vitest run tests/core/agentRuntime/diagnostics.test.js
yarn vitest run tests/core/agentRuntime/   # regression
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED→GREEN with real RED_OUTPUT).
- [ ] `replayOperation` performs zero writes/spawns — proven by fs/child_process spy, not just by convention.
- [ ] Summaries contain codes/eventType only; `safePayload` raw text never echoed.
- [ ] Typed `DiagnosticsError` codes per SPEC §4; `gaps[]` per SPEC §7 codes.
- [ ] Pure module: no config reads, no decision/model imports, no writes.
- [ ] No imports of runtimeSupport; no runtimeConfig edits in this task.

## Dependencies

- (none)

## Interfaces

- Consumes: `readJournal(dir, operationId)` (eventStore.js:179), `deriveOperationState(dir, operationId)` (eventStore.js:217), `validateTransition(prev, next, ctx)` + `isTerminal(state)` (contract.js), `CONTRACT_VERSION`.
- Produces: `renderOperationTimeline(dir, operationId, opts?) → Promise<SanitizedTimeline>`; `replayOperation(dir, operationId, opts?) → Promise<ReplayResult>`; `DiagnosticsError` (`.code`). Shapes frozen in SPEC §4 — TASK-003 doc + TASK-004 evidence rely on these names.

---

## Discussion

(chưa có comment)

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 — reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52–C68 precedent). Reviewer independently re-ran Verification Commands.

## Reviewer Verdict

REVIEWER_MODEL: devin/swe-2 (Model-Tier Guard Override applies per PLAN.md — standing human-approved override recorded above)
VERDICT: APPROVED
VERIFICATION_RERUN: PASS — `yarn vitest run tests/core/agentRuntime/diagnostics.test.js` 7/7; `yarn vitest run tests/core/agentRuntime/` 25 files / 234 tests pass.
NOTES: Pure module — fs access/readFile + readJournal only, zero writes/spawns; summaries assembled from eventType + whitelisted code fields under `^[a-z0-9_.:-]{1,64}$`, safePayload raw text never echoed; replay folds through `validateTransition`, stops at `recovery_required`/invalid-transition boundary and never infers state past it; `journal_missing`/`malformed_event`/`unsupported_contract_version` typed errors; truncated-tail detection matches readJournal discard policy; all outputs frozen. Read-only + determinism proven by fs/child_process spies and byte-identical double replay. Minor (non-blocking): `classifyReplayable` 'none' vs 'partial' for empty journal is unreachable (missing journal throws earlier) — dead branch acceptable.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C69 precedent). Reviewer independently re-ran Verification Commands.
