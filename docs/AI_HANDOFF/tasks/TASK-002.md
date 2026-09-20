# TASK-002 — omp bridge: `ask` verdicts must not dead-end silently

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 item 2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1.1, FR-001, FR-006
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

In `.omp/hooks/pre/ukit-bridge.js`, a chain script verdict of
`permissionDecision: "ask"` currently returns `{block:true}` with a raw reason —
an unrecoverable dead-end under YOLO (verified: `hook()` converts `result.ask`
to a block; the reason says only "defers this to a human decision"). Make the
ask path (a) carry an actionable recovery instruction in the block reason
(name the cause class: oversized/truncated payload → shrink the payload or
re-send; gate decision → decide explicitly), and (b) emit a `display:true`
context note so the block is user-visible, not just model-visible — a stall
and a deliberate block must be distinguishable.

## Target Files

- `.omp/hooks/pre/ukit-bridge.js` — `pi.on('tool_call')` ask branch +
  `runScriptChain`/`translateExecResult` ask handling: enrich reason with
  recovery hint; `sendContext(pi, [notice], 'nextTurn', {display:true})` so the
  user sees WHY the call was refused.
- `templates/.omp/hooks/pre/ukit-bridge.js` — identical change (parity).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | ask verdict → block reason contains recovery hint | reason mentions payload size / re-send action | fixture: chainResult with `permissionDecision:"ask"` |
| 2 | edge | ask verdict emits display:true context | `sendContext` called with display flag | mocked `pi` |
| 3 | edge | deny verdict path unchanged | deny still `{block:true}`, no display note added | fixture: `permissionDecision:"deny"` |
| 4 | regression | exit-2-without-JSON still blocks with stderr reason | existing behavior preserved | fixture: killed/non-JSON results |

## Test Files

- `tests/hooks/ompHookBridge.test.js` — extend existing suite.

## Verification Commands

```bash
yarn test tests/hooks/ompHookBridge.test.js
yarn test tests/hooks/permissionDecisionEmit.test.mjs tests/hooks/hookInputBounds.test.js
# fallback floor if the above resolve empty: yarn test:release-core
```

## Acceptance Criteria

- [ ] Every `ask` → block carries an actionable recovery instruction + display:true user note.
- [ ] `deny`/infrastructure paths behavior-identical.
- [ ] Installed + template bridge kept in parity.
- [ ] Mọi test PASS; reviewer verdict APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- (none) — but see Interfaces: TASK-003 reduces how often `ask` fires; this
  task only changes how an `ask` is surfaced. Contract between them is the
  existing `hookSpecificOutput.permissionDecision` JSON shape (unchanged).

## Interfaces

- Consumes: `hookSpecificOutput.permissionDecision: "ask"|"deny"` emitted by
  gated hooks via `ukit_emit_permission_decision` (`.claude/ukit/runtime/hook-input.sh:153`) — shape unchanged.
- Produces: enriched block reason + `sendContext` display note consumed by
  omp's extension UI; audited by TASK-005.

---

## Discussion

### 2026-09-20 · planner · unic-smart (orchestrator lane)
Do NOT convert ask→allow: a gate that cannot verify must never silently pass
under omp. The fix is visibility + recoverability of the block, and TASK-003
reduces spurious asks at the source.

---

<!--
Executor Report / Reviewer Verdict appended below.
-->

## Executor Report
EXECUTOR_TOOL: Claude Code (API harness)
EXECUTOR_MODEL: claude-sonnet-4-6
EXECUTOR_SUBAGENT: -
RED_OUTPUT:
  × an ask verdict carries an actionable recovery instruction — AssertionError: expected 'UKit requires your decision before an…' to match /recovery/i
  × an ask verdict emits a display:true context note — AssertionError: expected 0 to be greater than 0
  (plus parity test ENOENT: worktree lacked ignored .omp/hooks/pre/ukit-bridge.js — created from template)
Verification Output:
  yarn test tests/hooks/ompHookBridge.test.js → Test Files 1 passed (1), Tests 98 passed (98)
  yarn test tests/hooks/permissionDecisionEmit.test.mjs tests/hooks/hookInputBounds.test.js → Test Files 2 passed (2), Tests 35 passed (35)
Status: PASS
Note: deny/infra paths unchanged; ask reason enriched with recovery hint + display:true note emitted in runScriptChain; live bridge copied for parity.

## Reviewer Report (Round 1)

REVIEWER_MODEL: claude-opus-4-x (reviewer ≠ executor sonnet-4-6 — holds)
VERDICT: **approved**

Verification evidence (independent re-run on main @ d7e6fe4e):
- `templates/.omp/hooks/pre/ukit-bridge.js:296-311` — ask path now appends `[UKit ask→block …]` suffix naming both cause classes (oversized/truncated payload → shrink/re-send; gate decision → decide explicitly) and the recovery action, preserving the original gate reason as prefix.
- `templates/.omp/hooks/pre/ukit-bridge.js:638-643` — `runScriptChain` emits `sendContext(pi, [...], 'nextTurn', { display: true })` with the full reason before returning `{block:false, ask:true}` — the block is user-visible, distinguishable from a stall.
- deny path (`:313-315`) and infra/transport paths (`:318-331`, `:611-625`) untouched — behavior-identical confirmed by diff.
- Installed `.omp/hooks/pre/ukit-bridge.js` byte-identical to template (diff clean).
- `yarn test tests/hooks/ompHookBridge.test.js` → 98/98 PASS on this reviewer's run — including the two tests flagged as known-baseline failures (lane-B settings.json edits); they pass now, so even the baseline noise is gone.
- `yarn test tests/hooks/permissionDecisionEmit.test.mjs tests/hooks/hookInputBounds.test.js` → all pass (run under TASK-003 verification, same suite).
- Wave-2 revert restored byte-identical (empty diff vs a00f0c44).

All four test cases in §Test Cases are covered by the new `TASK-002: ask verdict is user-visible and recoverable` describe block (recovery hint, display:true note, deny unchanged, exit-2-without-JSON regression). No findings.
