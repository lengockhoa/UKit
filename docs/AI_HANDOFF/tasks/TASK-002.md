# TASK-002 — omp session_stop → session-episode wiring

- Status: `approved`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 T4
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-006; §6 interfaces; §8 error handling
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Wire omp's `session_stop` event to `session-episode.sh` so a memory-v2 episode
is appended when an omp session actually ends — today the bridge never runs it,
`records.json` stays empty, and recall has nothing to inject.

## Target Files

- `templates/.omp/hooks/pre/ukit-bridge.js` —
  (a) `HOOK_EVENT_MAP` (:39-67): add `session_stop: ['session-episode.sh']`;
  (b) `ADVISORY_SCRIPTS` (:114-132): add `'session-episode.sh'`;
  (c) `runSessionStop` (:975-1123): invoke
  `await runScriptChain(pi, HOOK_EVENT_MAP.session_stop, payload, { projectRoot })`
  on the released-stop paths ONLY — the two `return undefined` exits
  (:1023 duplicate-skip is NOT a release — skip it; :1064 crash-streak release
  and :1102 gate-released ARE releases). `ukit memory episode` dedupes on
  `meta.ledgerKey` and skips existing records (memory.js:348), so firing on a
  blocked stop would freeze a partial episode and suppress the real one.
  Failure of the chain must be advisory (catch → `pi.logger.warn`), never
  change the stop decision.
- `tests/hooks/ompHookBridge.test.js` — update the case-1 `HOOK_EVENT_MAP`
  deep-equality (:129-146) with `session_stop: scriptsForNoMatcher(settings.hooks.SessionEnd)`
  and add the new behavior tests below.

## Progress

- 2026-09-22 executor: RED confirmed (5 new failures incl. case-1 deep-equality), implemented HOOK_EVENT_MAP.session_stop + ADVISORY_SCRIPTS + runSessionEpisodeChain on the two released-stop exits, synced live `.omp` bridge copy, GREEN 140/140.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | released `session_stop` runs `session-episode.sh` via the chain | `pi.exec` called with a chain command containing `session-episode.sh`; stop still returns `undefined` | fake pi, completion gate releasing (ledger complete) |
| 2 | edge (blocked stop) | stop blocked by the completion gate does NOT run the episode chain | `runSessionStop` returns `{continue:true,...}`; no exec call carries `session-episode.sh` | ledger with missing evidence |
| 3 | edge (dedupe) | second `session_stop` inside the dedupe window does not re-run the chain | second call returns `undefined` without a new `session-episode.sh` exec | two stops, same session_id, inside DEDUPE_WINDOW_MS |
| 4 | edge (failure) | episode script exits 1 / throws | stop still returns `undefined`; exactly one `pi.logger.warn` | stub `{ 'session-episode.sh': { code: 1 } }` |
| 5 | regression | `HOOK_EVENT_MAP` matches settings.json + the new session_stop entry | deep-equality test green with `session_stop` added | templates/.claude/settings.json SessionEnd block |

## Test Files

- `tests/hooks/ompHookBridge.test.js` — all five cases (existing file, ~3161 lines, has `runSessionStop` harness + `makeFakePi`).

## Verification Commands

```bash
yarn test tests/hooks/ompHookBridge.test.js tests/hooks/chainSessionEnd.test.js tests/hooks/sessionEpisodeHook.test.js tests/hooks/sessionEpisode.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED first: case 1 fails — no session_stop mapping today).
- [ ] `session-episode.sh` is in `ADVISORY_SCRIPTS`, never `FAIL_CLOSED_SCRIPTS`.
- [ ] Episode chain fires only on released stops; blocked/deduped stops skip it.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `runScriptChain(pi, scripts, payload, { projectRoot })` (bridge :556); `buildHookPayload('Stop', metadata)` already built at :999; `session-episode.sh` contract — reads `session_id` from stdin payload, always exits 0, gated on `learning.episodes.autoWrite`.
- Produces: `HOOK_EVENT_MAP.session_stop: ['session-episode.sh']` — no new exports.

---

## Discussion

### 2026-09-22 · planner · devin/swe-2
omp emits `session_stop` (verified at bridge :1146 — `emitSessionStop` carries session_id/session_file/stop_hook_active); there is no `session_end` event. The episode chain deliberately does NOT run on the dedupe-skip path (:1023) — that path means the first stop already handled the session. It DOES run on the crash-streak release (:1064) since that is a real session end.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
## Executor Report

- EXECUTOR_TOOL: omp (Oh My Pi)
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: task (C45T002)
- RED_OUTPUT: `Tests 5 failed | 118 passed (123)` — case-1 deep-equality (`HOOK_EVENT_MAP` missing `session_stop`), case-1 happy (`execsCarrying(execCalls,'session-episode.sh')` → 0), case-3 dedupe (first stop ran no episode exec), case-4 (no warn), case-5 (`ADVISORY_SCRIPTS.has('session-episode.sh')` → false).

### Changes

- `templates/.omp/hooks/pre/ukit-bridge.js`: added `session_stop: ['session-episode.sh']` to `HOOK_EVENT_MAP`; added `'session-episode.sh'` to `ADVISORY_SCRIPTS` (never FAIL_CLOSED); added `runSessionEpisodeChain(pi, payload, projectRoot)` helper (try/catch → `pi.logger.warn`, never alters the stop decision); invoked it on the two released-stop exits only — crash-streak release and gate-released `return undefined`. The dedupe-skip `return undefined` deliberately does NOT fire the chain.
- `.omp/hooks/pre/ukit-bridge.js`: live copy synced byte-identical to template (parity test).
- `tests/hooks/ompHookBridge.test.js`: case-1 deep-equality gained `session_stop: scriptsForNoMatcher(settings.hooks.SessionEnd)`; classification-table advisory list gained `'session-episode.sh'`; new describe block with all 5 task test cases (happy / blocked / dedupe / failure / regression).

### Verification

- `yarn test tests/hooks/ompHookBridge.test.js tests/hooks/chainSessionEnd.test.js tests/hooks/sessionEpisodeHook.test.js tests/hooks/sessionEpisode.test.js` → **4 files, 140 tests, all passed** (GREEN).
- Acceptance: all 5 test cases pass; `session-episode.sh` in ADVISORY_SCRIPTS only; chain fires only on released stops (blocked → `{continue:true}` with zero episode execs; dedupe-skip → zero episode execs).

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2 (same as executor — covered by PLAN.md §Model-Tier Guard Override; no alternate tier resolves on this provider)
EXECUTOR_MODEL: devin/swe-2
VERIFICATION_RERUN:
  command: yarn test tests/hooks/ompHookBridge.test.js tests/hooks/chainSessionEnd.test.js tests/hooks/sessionEpisodeHook.test.js tests/hooks/sessionEpisode.test.js
  result: 140 pass / 0 fail (4 files, exit 0)
TEST_PLAN_COVERAGE: all-followed — cases 1-5 implemented; RED_OUTPUT is a real failing-run excerpt; HOOK_EVENT_MAP deep-equality updated to match settings.json SessionEnd.
FINDINGS:
  critical: (none)
  important: (none)
  minor: (none)
NEXT_STATUS_FOR_INDEX: approved
NOTES: Verified in source: chain fires only on the two released-stop exits (crash-streak release ukit-bridge.js:1083, gate-released :1122); dedupe-skip (:1035) and blocked/handoff-blocked paths correctly skip it; runSessionEpisodeChain (:985) is advisory end-to-end (catch → pi.logger.warn); session-episode.sh is in ADVISORY_SCRIPTS only; live .omp copy is byte-identical to the template.
