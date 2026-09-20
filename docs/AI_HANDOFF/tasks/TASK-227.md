# TASK-227 — Feedback events collector + `ukit feedback` command

- Status: `approved_minor`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §3 (FR-201), §9
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship labeled wrong-route feedback: a shared ledger-scan helper, a
`collectFeedbackEvents` collector deriving rescue/re-route/repeat-stall/
user-correction events, and `ukit feedback` for manual labels.

## Target Files

- `src/diagnostics/ledgerFiles.js` — NEW: extract `isLedgerFilename`,
  `listLedgerFiles`, `LEDGER_DIR_REL` from failurePatterns.js.
- `src/diagnostics/failurePatterns.js` — switch to shared helper, no behavior change.
- `src/diagnostics/feedbackEvents.js` — NEW: `collectFeedbackEvents` + artifact write.
- `src/cli/commands/feedback.js` — NEW: `runFeedback({projectRoot, argv})`.
- `src/cli/index.js` — `feedback` dispatch + help line.

## Progress

(planner: executor appends milestone entries per `handoff.milestoneIntervalMin`)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | rescue event derived | audit row `rescueMode:'verify-fail'` → event kind `rescue`, detail carries mode | audit json fixture |
| 2 | unit | re-route pair | same `promptFingerprint`+`targetFile`, consecutive entries, different `executionMode` → `re-route` event `detail='a→b'` | 2-entry audit fixture |
| 3 | edge | missing telemetry | no audit file, no ledger dir, no manual jsonl → zeroed result, no throw, `ledgersScanned:0` | empty tmp project |
| 4 | edge | malformed manual jsonl | jsonl with bad line → valid lines still parsed, bad skipped | jsonl fixture |
| 5 | unit | `ukit feedback "<text>"` | appends `{ts,text,targetFile?,sessionId?}` line (`sessionId` from `UKIT_SESSION_ID` env only); prints `feedback recorded` | tmp project |
| 6 | edge | empty text / unknown flag | exit code 1 + usage on stderr | argv fixtures |
| 7 | unit | `ukit feedback --list` | prints byKind roll-up; no write | fixture artifact |

## Test Files

- `tests/core/feedbackEvents.test.js` — cases 1-4 (incl. ledgerFiles extraction sanity).
- `tests/cli/feedbackCommand.test.js` — cases 5-7.
- `tests/core/failurePatterns.test.js` — existing; must stay green (regression).

## Verification Commands

```bash
yarn test tests/core/feedbackEvents.test.js tests/core/failurePatterns.test.js tests/cli/feedbackCommand.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS; failurePatterns suite unchanged-green.
- [ ] Artifact written to `.ukit/storage/learning/feedback-events.json` (tmp+rename).
- [ ] Never throws on missing/malformed telemetry; `error` field on failure.
- [ ] `ukit feedback` help line added to `src/cli/index.js` usage block.
- [ ] Manual line schema is `{ts,text,targetFile?,sessionId?}` (`sessionId` = `UKIT_SESSION_ID` env, omitted when unset); collector reader tolerates extra keys.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — reads route-audit.json, exec-ledger/, feedback-manual.jsonl.
- Produces: `collectFeedbackEvents(projectRoot, {limitLedgers?, minRepeat?})` → result shape per SPEC §3b; artifact `.ukit/storage/learning/feedback-events.json`; `ledgerFiles.js` exports `isLedgerFilename(name)`, `listLedgerFiles(dir, limit)`, `LEDGER_DIR_REL`; manual event line schema `{ts,text,targetFile?,sessionId?}` — consumed by TASK-229 metrics section and TASK-232 tuning.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: Claude Code (claude-api)
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)
- RED_OUTPUT:
  ```
  FAIL tests/core/feedbackEvents.test.js — Failed to load url ../../src/diagnostics/feedbackEvents.js ... Does the file exist?
  FAIL tests/cli/feedbackCommand.test.js > appends a {ts,text} line and prints "feedback recorded"
    Error: Command failed: node bin/ukit feedback wrong route
    [UKit] Unknown command: feedback. Run ukit help for usage.
  FAIL ... records --target and UKIT_SESSION_ID env sessionId — Unknown command: feedback
  FAIL ... --list prints byKind roll-up and writes nothing — Unknown command: feedback
  FAIL ... --help prints usage — Unknown command: feedback
  Test Files 2 failed | 1 passed (3); Tests 4 failed | 10 passed (14)
  ```
- Verification Output (`yarn test tests/core/feedbackEvents.test.js tests/core/failurePatterns.test.js tests/cli/feedbackCommand.test.js`):
  ```
  ✓ tests/core/feedbackEvents.test.js (7 tests) 20ms
  ✓ tests/core/failurePatterns.test.js (8 tests) 25ms
  ✓ tests/cli/feedbackCommand.test.js (6 tests) 351ms
  Test Files 3 passed (3)
       Tests 21 passed (21)
  ```
- Status: PASS
- Note: `isLedgerFilename`/`listLedgerFiles`/`LEDGER_DIR_REL` extracted to `src/diagnostics/ledgerFiles.js`; failurePatterns.js now imports them (observable behavior unchanged — existing suite green). Artifact at `.ukit/storage/learning/feedback-events.json` via tmp+rename; collector never throws, `error` field on failure; `learning?.feedback?.enabled !== false` gate read defensively. `ukit feedback` appends `{ts,text,targetFile?,sessionId?}` (sessionId from `UKIT_SESSION_ID` env only), `--list` delegates to collector, missing text/unknown flag → usage on stderr + exit 1; help line added to `src/cli/index.js`.

---

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: claude-opus-4-5
- EXECUTOR_MODEL: claude-sonnet-4-6
- VERIFICATION_RERUN: PASS — `yarn test tests/core/feedbackEvents.test.js tests/core/failurePatterns.test.js tests/cli/feedbackCommand.test.js` → 21/21 green, fresh run 2026-09-20.

### Findings

- (minor) `src/diagnostics/ledgerFiles.js:46` — extraction is not strictly byte-identical: `slice(0, Math.max(0, limit))` makes `listLedgerFiles(dir, undefined)` return `[]` where the original returned all entries (`slice(0, undefined)`). Both call sites always pass a numeric `limitLedgers` default (500), so no observable regression; latent API-semantics change only.
- (minor) `src/cli/commands/feedback.js:39` — `--list` delegates to `collectFeedbackEvents`, which writes `.ukit/storage/learning/feedback-events.json` as a side effect; SPEC §3c "Never writes when `--list`" reads as referring to the manual jsonl (and the test asserts only that), but the artifact write is a documented-side-effect ambiguity worth noting, not blocking.
- (minor) `src/diagnostics/feedbackEvents.js:117-119` — when `learning.feedback.enabled === false` the collector returns early without writing the artifact; consistent with the gate's intent but leaves a stale artifact on disk if previously written.
- Confirmed correct: audit-entry field names match `buildRouteAuditEntry` (route-task.mjs:3778) — `ts`, `requestKey`, `promptFingerprint`, `targetFile`, `taskType`, `executionMode`, `repeatCount`, `rescueMode`, `wideningBlocked`; audit is newest-first (`[entry, ...filtered]`) so the consecutive-pair re-route logic (`later=i`, `prev=i+1`, `wideningBlocked` check on `later`) matches SPEC §3b; `writeSucceeded===true` join matches existing `routeOutcomes.js:84` semantics; unmatched audit → stall stands; never-throws contract + `error` field + tmp+rename + cap-200 + byKind-before-cap all held; manual line schema `{ts,text,targetFile?,sessionId?}` with `sessionId` from `UKIT_SESSION_ID` only; help line + dispatch in `src/cli/index.js`; failurePatterns suite unchanged-green.

### Next

- NEXT_STATUS_FOR_INDEX: `approved_minor` (allows `done` per RULES Phase 4)
