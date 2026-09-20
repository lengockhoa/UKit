# TASK-227 — Feedback events collector + `ukit feedback` command

- Status: `ready`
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
