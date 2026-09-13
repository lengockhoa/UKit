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

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: Claude:executor
SUMMARY: Removed the omp bridge's early non-blocking reentrant-stop release; reentrant stops now fall through to the normal continuation bookkeeping (bounded by the ledger's MAX_CONTINUATIONS cap) and release loud only via the existing :615-634 capped/visible-blocker/clean-audit path. Updated the omp twin expectation for TASK-022's notify:true invisible-blocker contract.
TEST_PLAN_FOLLOWED: task §4 (4 cases appended as a new describe; plus TASK-004 case 6 expectation updated per the locked plan)
FILES_CHANGED:
  - templates/.omp/hooks/pre/ukit-bridge.js: deleted :642-653 early reentrant release block and the now-unused noteStopProgress import
  - tests/hooks/ompHookBridge.test.js: new TASK-024 describe (cases 1-4), updated TASK-004 case 6 and the legacy reentrant-valve test to the new contract
  - .omp/hooks/pre/ukit-bridge.js: gitignored live twin in the worktree, byte-identical copy (not tracked)
TESTS_ADDED:
  - tests/hooks/ompHookBridge.test.js: TASK-024: omp reentrant stop blocks bounded, cap releases loud > case 1 (regression), case 2 (edge-boundary), case 3 (edge-state), case 4 (happy)
VERIFICATION:
  command: /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/node_modules/.bin/vitest run tests/hooks/ompHookBridge.test.js
  result: 67 pass / 0 fail (yarn vitest is unavailable in the worktree — no node_modules; used the main-tree binary per task note 5)
  output_excerpt: |
    ✓ tests/hooks/ompHookBridge.test.js (67 tests) 208ms
    Test Files  1 passed (1)
    Tests  67 passed (67)
  command: diff templates/.omp/hooks/pre/ukit-bridge.js .omp/hooks/pre/ukit-bridge.js
  result: exit 0, empty output (byte-identical)
ISSUES: none. Cross-check: tests/consistency/ompDocsSync.test.js + tests/hooks/executionLedgerCli.test.js also pass (84/84) against the modified bridge.
HANDOFF_TO_REVIEWER: yes — Handoff mode, reviewer gate enabled
NEXT: ready for review
```

### RED_OUTPUT (pasted before the fix — TASK-024 cases only)

```
 ❯ tests/hooks/ompHookBridge.test.js (67 tests | 2 failed | 63 skipped) 29ms
   × TASK-024: omp reentrant stop blocks bounded, cap releases loud > case 1 (regression): omp reentrant stop blocks instead of releasing 16ms
     → expected undefined to match object { continue: true }
   × TASK-024: omp reentrant stop blocks bounded, cap releases loud > case 2 (edge-boundary): omp reentrant loop is bounded: blocks through the cap, then releases loud 6ms
     → expected [ { continue: true, …(1) } ] to have a length of 7 but got 1

AssertionError: expected undefined to match object { continue: true }
- Expected: Object { "continue": true }
+ Received: undefined
 ❯ tests/hooks/ompHookBridge.test.js:1279:20

AssertionError: expected [ { continue: true, …(1) } ] to have a length of 7 but got 1
 ❯ tests/hooks/ompHookBridge.test.js:1304:20

 Test Files  1 failed (1)
      Tests  2 failed | 2 passed | 63 skipped (67)
```

---


## Reviewer Verdict

REVIEWER_MODEL: bao-opus
VERDICT: APPROVED
ISOLATION: executor bao-sonnet vs reviewer bao-opus — ok
VERIFY: 2 commands, all pass (`yarn vitest run tests/hooks/ompHookBridge.test.js` → 67 pass / 0 fail; `diff templates/.omp/hooks/pre/ukit-bridge.js .omp/hooks/pre/ukit-bridge.js` → exit 0, byte-identical)
FINDINGS:
  - none blocking. Checked the same bug class elsewhere: `runSessionStop` has exactly one release exit (templates/.omp/hooks/pre/ukit-bridge.js:632), guarded by the missingEvidence/notify `display:true` notice (:619-631) plus the capped `logger.warn` (:615); the only silent release is a clean completion (continue:false, no missing evidence, no notify) which is the by-design three-outcome CLI contract. `noteStopProgress` import fully removed, no stale refs; test's local `MAX_CONTINUATIONS = 6` mirrors execution-ledger.mjs:15 (deliberately non-exported) and drift would self-detect (loop end without release fails the `releaseMessages` assertion).
  - RED_OUTPUT genuine: real assertion failures ("expected undefined to match object { continue: true }" at :1279, "expected length 7 but got 1" at :1304) exactly matching old-valve behavior; ~8-line offset from current file is explained by the case-6/legacy-valve edits landing in the same commit after RED was captured.
