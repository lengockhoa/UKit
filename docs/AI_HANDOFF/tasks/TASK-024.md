# TASK-024 — omp bridge: reentrant stop gets the never-silent treatment (block bounded, cap releases loud)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2/§3 (omp bridge), §4 (T24 rows)

## Goal

`templates/.omp/hooks/pre/ukit-bridge.js:648-653` still releases a reentrant stop with a
non-blocking `sendContext` notice + `return undefined` — C14 removed the equivalent valve in the
Claude Code CLI but never touched omp. Give the omp reentrant stop the identical treatment:
block it through the normal continuation bookkeeping (bounded by the ledger's
`MAX_CONTINUATIONS` cap) and let the existing `:615-634` path produce the bounded loud release.

## Target Files

- `templates/.omp/hooks/pre/ukit-bridge.js` — delete the early reentrant release block
  (`:642-653`: `noteStopProgress` → `reentrantStop` → notice + `return undefined`); the
  reentrant case then falls through to the existing bookkeeping (`:654-660`,
  `markNotified`/`incrementContinuation`) and returns `{continue:true, additionalContext:
  evaluation.reason}` (omp's block shape, `:661-664`). The `:615-634` loud-release path
  (capped / visible blocker / clean audit: `sendContext` display:true + `logger.warn`) is the
  exit and must stay unchanged. Vibecode keeps pushing (parity with CLI).
- `.omp/hooks/pre/ukit-bridge.js` — gitignored live twin, byte-identical after the edit.
- `tests/hooks/ompHookBridge.test.js` — extend with cases below. Import `runSessionStop`
  (already exported); use the real temp-root end-to-end pattern from the existing
  `describe('TASK-004 cases 8-9: real temp-root end-to-end runSessionStop')` block — the
  reentrant detection (`noteStopProgress`) needs a writable ledger, so `makeFakePi`-only tests
  with `projectRoot:'/proj'` cannot exercise it; capture `sendContext` output via
  `makeFakePi().messages`.

No other file may change (wave-1 exclusivity: TASK-022 owns the ledger runtime, TASK-023 owns
the `.sh` wrappers).

## Progress

<!--
Append: <ISO-8601 local> · milestone: <name> · last-green: <suite N/N> · files: <paths> · drift: none|<reason>
-->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `omp reentrant stop blocks instead of releasing` | real temp root, route state seeded, two consecutive `runSessionStop` calls with no receipts between: second returns `{continue:true}` with `additionalContext` naming the missing evidence. RED today (returns `undefined` + notice) | temp project root with `.claude/ukit/skill-router-state.json` (local-fix, evidence list) |
| 2 | edge-boundary | `omp reentrant loop is bounded: blocks through the cap, then releases loud` | repeat the reentrant stop ≥ `MAX_CONTINUATIONS+2` times → `{continue:true}` until the cap, then `undefined` with a `messages` entry containing the cap reason (sendContext display:true path) | same fixture, loop in-test |
| 3 | edge-state | `omp vibecode reentrant keeps pushing instead of releasing` | route state `routeSummary.autonomyLevel:'vibecode'` + reentrant fingerprint → `{continue:true}`, no early release, no cap release | vibecode variant of the fixture |
| 4 | happy | `non-reentrant first stop is unchanged` | single `runSessionStop` with missing evidence → `{continue:true, additionalContext}` (existing behavior pinned so the fix cannot over-release or over-block) | same fixture, single call |

## Test Files

- `tests/hooks/ompHookBridge.test.js` — cases 1-4 appended as a new describe block.

## Verification Commands

```bash
yarn vitest run tests/hooks/ompHookBridge.test.js
diff templates/.omp/hooks/pre/ukit-bridge.js .omp/hooks/pre/ukit-bridge.js
```

No lint/typecheck script exists in this repo (checked package.json `scripts`) — N/A. Wave
boundary net (`yarn test`) runs at wave end, not per task.

## Acceptance Criteria

- [ ] All 4 cases PASS fresh; case 1 was pasted RED before the fix.
- [ ] Every pre-existing case in `ompHookBridge.test.js` stays green (no behavior change for non-reentrant stops, tool hooks, or the event table).
- [ ] Live twin `.omp/hooks/pre/ukit-bridge.js` byte-identical to the template (`diff` empty).
- [ ] No new config knob, no new npm dependency; termination stays bounded by the ledger's existing `MAX_CONTINUATIONS` cap.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: omp `runSessionStop(pi, event, {projectRoot, context, state?, ledger?})` — unchanged
  signature; return contract `{continue:true, additionalContext}` = block/continue, `undefined`
  = release (now reachable only via cap/visible-blocker/clean-audit paths); ledger runtime
  `noteStopProgress` fingerprint semantics (stop with no new receipts since the last stop =
  reentrant) and `MAX_CONTINUATIONS` cap from `execution-ledger.mjs` (TASK-022's file —
  contract only, no build dependency: both spec the same fixed ledger format).
- Produces: omp stop contract parity with the CLI — a routed reentrant stop blocks with the
  missing-evidence reason; only the cap or a visible blocker releases, and always loudly.
  TASK-025's CHANGELOG wording references this contract; no code consumer.

---

## Discussion

### 2026-09-13 · planner · bao-opus
Split out of the original combined TASK-023 by the task-budget validator (`maxTargetFiles=3`);
different harness, disjoint files and tests from TASK-023. Kept deliberately: the
`!evaluation.continue` release path (`:615-634`) — it is the bounded loud release (cap
exhausted / visible blocker / clean audit) and its `sendContext display:true` is omp's
equivalent of the CLI's capped `systemMessage`. Removed: only the early, unbounded reentrant
release (`:642-653`). Termination math is inherited from the ledger, so omp and Claude Code
now release at the same cap with the same message family.

(chưa có comment khác)

---

<!-- Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này. Phase 4 reviewer append `## Reviewer Verdict` bên dưới. -->
