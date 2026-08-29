# TASK-001 — Completion gate: cover `map-impact`, and never cap out silently

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1 RC1/RC2, §3 D1/D2

> Inherits `PLAN.md` §7 Global Constraints. Not repeated here.

## Goal

Make `evaluateCompletion()` gate the mode that wide implementation work actually routes to
(`map-impact`), report real `missingEvidence` on every non-continue path, and spend exactly one
final continuation announcing a capped stop instead of ending the turn with nothing said.

## Target Files

- `templates/.claude/ukit/runtime/execution-ledger.mjs` — add `'map-impact'` to `IMPLEMENT_MODES`;
  populate `missingEvidence` on the early-out branches; add the one-shot `finalNotice` outcome and
  a `notified` ledger flag with a `markNotified()` writer; surface `notify` from the
  `--evaluate-stop` CLI path.

## Context — what is wrong today

`templates/.claude/ukit/runtime/execution-ledger.mjs:12`:

```js
const IMPLEMENT_MODES = new Set(['tiny-fix','local-fix','local-build','shared-edit','find-cause']);
```

`map-impact` is missing. `src/index/taskRouting.js:414` routes wide, shared-risk work to
`map-impact`, and `src/index/taskRouting.js:610` gives it
`completionEvidence: ['impact-evidence','write-evidence','verification-evidence']`. So the longest
tasks declare the strictest evidence and get no gate at all — `evaluateCompletion` returns
`{ continue: false, missingEvidence: [] }` at line 255 before comparing anything.

Second defect, line 267-274: at `continuationCount >= MAX_CONTINUATIONS` (6) the gate returns
`capped: true` and the caller's only reaction is a log line. Nothing reaches the user.

## Required behaviour

`evaluateCompletion({ state, ledger })` returns:

| situation | return |
|---|---|
| gated mode, evidence missing, under cap | `{ continue: true, missingEvidence, reason }` (unchanged) |
| gated mode, evidence satisfied | `{ continue: false, missingEvidence: [], notify: false }` |
| cap reached, `ledger.notified` falsy | `{ continue: true, finalNotice: true, notify: true, capped: true, missingEvidence, reason }` |
| cap reached, `ledger.notified === true` | `{ continue: false, capped: true, notify: true, missingEvidence, reason }` |
| ungated mode (`review-release`, or no contract), evidence missing | `{ continue: false, notify: true, missingEvidence, reason }` — never `continue: true` |
| `ledger.blocker` present | `{ continue: false, notify: false, missingEvidence }` (unchanged intent — the model already reported the blocker) |

The `finalNotice` `reason` must instruct the model to **state what is unfinished and stop**, not to
resume work. Exact wording is the executor's; these substrings are asserted:
`UKit stopping with unfinished work`, `Tell the user`, plus the joined `missingEvidence`.

`markNotified(projectRoot, payload, ledger)` persists `notified: true` using the existing
`writeJsonAtomic` + `ledgerPath` helpers, so the notice can fire at most once per `requestKey`.
Its merge semantics mirror `incrementContinuation` (`execution-ledger.mjs:289-299`) exactly:

```js
const next = { ...current, notified: true, updatedAt: Date.now() };
```

where `current` is `ledger || await readExecutionLedger(...) || freshLedger(...)`. It must **not**
write a bare `{ notified: true }` — dropping `requestKey`, `continuationCount`, `writeSucceeded` and
the rest would reset the whole gate. `freshLedger()` gains `notified: false`. **`markNotified` must
be a named `export`** — TASK-004 imports it across the module boundary, so a module-private helper
would break that task.

In `main()`'s `--evaluate-stop` branch, a `finalNotice` result must still print
`{"decision":"block","reason":…}` (it is a continuation) **and** persist the flag before printing,
so a crash between the two cannot produce a second notice. The two writers are **mutually
exclusive** — exactly one runs, never both:

```js
if (result.continue) {
  if (result.finalNotice) await markNotified(projectRoot, payload, ledger);
  else await incrementContinuation(projectRoot, payload, ledger);
  process.stdout.write(`${JSON.stringify({ decision: 'block', reason: result.reason })}\n`);
} else if (result.capped) { /* unchanged */ }
```

**Why exclusivity is load-bearing.** Both writers spread the same `current` object they were handed.
`main()` reads `ledger` once at the top of the branch and would pass that same stale snapshot to
both, so whichever writes second overwrites the first: `incrementContinuation` running after
`markNotified` writes `{...current(notified unset), continuationCount: 7}` and wipes `notified`, and
the notice then re-fires on every subsequent stop — the round-1 omp loop, reproduced on Claude Code's
CLI path. Do not "be safe" by calling both.

**This branch is only half the obligation.** `evaluateCompletion` has a second, independent caller:
`runSessionStop` in `templates/.omp/hooks/pre/ukit-bridge.js`, which calls `incrementContinuation` —
a function that does **not** write `notified`. TASK-004 owns making that caller persist the flag
too. Do not assume the flag is written just because this task writes it; do not "helpfully" write it
from inside `evaluateCompletion` either, which is a pure function today and must stay one so it
remains testable without a filesystem. See `PLAN.md` §3 D2.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression (RED today) | `map-impact with no receipts asks for a continuation` | `result.continue === true`; `result.reason` contains all of `impact-evidence`, `write-evidence`, `verification-evidence` | `state = { requestKey:'r1', routeSummary: { executionMode:'map-impact', executionContract:{ completionEvidence:['impact-evidence','write-evidence','verification-evidence'] } } }`, `ledger = {}` |
| 2 | unit (happy) | `map-impact with all three receipts stops cleanly` | `result.continue === false`; `result.missingEvidence` deep-equals `[]`; `result.finalNotice` falsy | same state; `ledger = { requestKey:'r1', sourceSucceeded:true, writeSucceeded:true, verificationSucceeded:true }` |
| 3 | edge — boundary | `continuationCount exactly at MAX_CONTINUATIONS emits one final notice` | `result.continue === true`; `result.finalNotice === true`; `result.notify === true`; `result.reason` contains `write-evidence` and `Tell the user` | `executionMode:'local-fix'`, evidence `['write-evidence']`, `ledger = { requestKey:'r1', continuationCount: 6 }` (`notified` unset) |
| 4 | edge — duplicate / idempotence | `the final notice fires exactly once` | `result.continue === false`; `result.capped === true`; `result.notify === true`; `result.missingEvidence` deep-equals `['write-evidence']`; `result.finalNotice` falsy | identical to case 3 plus `notified: true`. **Covers the pure function's read of the flag only** — it injects the ledger and so proves nothing about anyone persisting it. Case 9 is what proves the CLI writes it |
| 5 | edge — mode exclusion | `review-release is never force-continued but is no longer silent` | `result.continue === false`; `result.finalNotice` falsy; `result.notify === true`; `result.missingEvidence` deep-equals `['verification-evidence']` | `executionMode:'review-release'`, evidence `['verification-evidence']`, `ledger = {}` |
| 6 | edge — stale request | `a ledger from a different request does not carry its cap over` | `result.continue === true`; `result.finalNotice` falsy | `state.requestKey === 'r2'`, `ledger = { requestKey:'r1', continuationCount: 6, notified: true }` |
| 7 | regression — CLI (RED today) | `--evaluate-stop blocks on a map-impact route state` | stdout parses to `{ decision: 'block' }` with a non-empty `reason`; the written ledger file has `continuationCount === 1` | temp project root as in the existing `beforeEach`, with `ROUTE_STATE.routeSummary.executionMode` set to `'map-impact'` and `completionEvidence` the three-item list |
| 8 | regression | `existing local-fix continuation behaviour is unchanged` | `result.continue === true`; `result.reason` contains `write-evidence` | the file's existing `ROUTE_STATE` shape, `ledger = {}` |
| 9 | edge — duplicate, CLI path (RED today) | `--evaluate-stop persists notified, so the notice does not refire` | **first** run: `JSON.parse(stdout)` matches `{ decision:'block' }` and its `reason` contains `Tell the user`; the on-disk ledger then has `notified === true` **and** `continuationCount === 6` (unchanged — `markNotified` ran *instead of* `incrementContinuation`, and `requestKey === 'req-1'` survives the merge). **second** run against that same ledger: `stdout.trim() === ''` (no second notice) and `notified` still `true` | real temp root via the existing `runLedger(linkedRoot, '--evaluate-stop', { hook_event_name:'Stop', session_id:'sess-9' })`, with `.ukit/storage/cache/exec-ledger/sess-9.json` pre-seeded to `{ requestKey:'req-1', continuationCount: 6, writeSucceeded: false }` in the test body. No injected ledger — the CLI must read and write the file itself |

## Test Files

- `tests/hooks/executionLedgerCli.test.js` — cases 1-9. Cases 1-6 are a new `describe` block that
  imports `evaluateCompletion` directly from `templates/.claude/ukit/runtime/execution-ledger.mjs`
  (the file currently only drives the CLI via `execFileSync`; a direct import matches the style
  already used in `tests/hooks/ompHookBridge.test.js`). Cases 7-9 extend the existing temp-root CLI
  `describe` and must keep its `beforeEach`/`afterEach` symlink fixture intact. Case 9 reuses the
  file's existing `runLedger()` and `ledgerFiles()` helpers and reads the ledger back with
  `JSON.parse(fs.readFileSync(path.join(realRoot, '.ukit/storage/cache/exec-ledger/sess-9.json'), 'utf8'))`
  — asserting on the file, not on a return value, is the whole point of the case.

## Verification Commands

```bash
yarn test tests/hooks/executionLedgerCli.test.js
yarn test:release-core
```

No lint or typecheck script exists in this project — see `PLAN.md` §5 for the full `scripts`
inventory that establishes this.

## Acceptance Criteria

- [ ] All 9 cases in §Test Cases PASS.
- [ ] Cases 1, 7 and 9 are demonstrated RED against the pre-change file (state the observed failure
      in the executor's report).
- [ ] `markNotified` is exported by name and `evaluateCompletion` performs no filesystem access.
- [ ] In `main()`'s `--evaluate-stop` branch, `markNotified` and `incrementContinuation` are mutually
      exclusive — exactly one runs per invocation, proven by case 9's `continuationCount === 6`
      assertion after the notice fires.
- [ ] `markNotified` spreads the current ledger (`{...current, notified: true, updatedAt}`); case 9's
      `requestKey === 'req-1'` assertion proves no field is dropped.
- [ ] `MAX_CONTINUATIONS` is still `6` — the cap is not raised.
- [ ] `review-release` still cannot be force-continued.
- [ ] `yarn test:release-core` green with no new failures.
- [ ] `templates/.claude/ukit/runtime/execution-ledger.mjs` is the only source file changed.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: (none)
- Produces — the shape TASK-004 reads inside `runSessionStop`:
  ```js
  evaluateCompletion({ state, ledger }) -> {
    continue: boolean,
    finalNotice?: true,      // one-shot; caller returns { continue: true } as usual
    notify?: boolean,        // caller must surface `reason` to the user
    capped?: true,
    missingEvidence: string[],   // ALWAYS the real list; never [] when evidence is missing
    reason?: string,
  }
  markNotified(projectRoot, payload, ledger) -> Promise<ledger>
  // writes { ...current, notified: true, updatedAt } — same merge shape as incrementContinuation
  ```
  `markNotified` is a **named export**, consumed by TASK-004's `runSessionStop`. `evaluateCompletion`
  stays pure (no filesystem access) — persistence is always the caller's job, and each caller picks
  exactly one of `markNotified` / `incrementContinuation` per invocation.
  Existing exports `readRouteState`, `readExecutionLedger`, `recordExecutionReceipt`,
  `incrementContinuation` keep their current signatures — `ukit-bridge.js:12-18` imports all of
  them and must not need editing for this task.

---

## Discussion

### 2026-08-29 · planner · claude-opus-5

Two things a reviewer should push back on if they are missing.

First, case 4 exists because `finalNotice` is the one piece of this design that can loop. If
`notified` is not persisted before the notice is returned, a model that stops again immediately gets
a second notice, then a third. The ordering requirement in §Required behaviour (`markNotified`
before printing) is load-bearing, not stylistic.

Second, `map-impact` requires `impact-evidence`, which `evidenceSatisfied()` maps to
`ledger.sourceSucceeded` — set by any successful `Read`/`Grep`/`Glob`. That is a low bar and it is
meant to be: the point of gating `map-impact` is `write-evidence` and `verification-evidence`, which
were being skipped entirely. Do not "strengthen" `impact-evidence` in this task; that is a separate
argument with its own blast radius.

→ @executor: if adding `map-impact` makes some other existing test fail, that is information worth
reporting rather than routing around — it would mean something else depends on the gate being
absent.

### 2026-08-29 · planner · claude-opus-5 (plan review round 2)

Round 1 caught the missing `markNotified` on the omp caller and it was fixed in TASK-004. Round 2
caught that the *same* hole was still open here, one level down: case 4 injects its ledger, so it
only ever proved that `evaluateCompletion` **reads** `notified` — nothing in this task proved
`main()` **writes** it. Case 9 exists solely to close that, and it asserts on the file on disk
because that is the only thing an injected-ledger case cannot fake.

The mutual-exclusivity requirement came out of the same review. It is not defensive style: `main()`
reads `ledger` once and passes that one snapshot to whichever writer runs, and both writers spread
it, so calling both means the second silently reverts the first. `incrementContinuation` after
`markNotified` writes back `notified`-unset with `continuationCount: 7`, and the notice re-fires on
every stop from then on. Case 9's `continuationCount === 6` assertion is what makes that regression
impossible to reintroduce quietly — if a future executor "helpfully" calls both, that number becomes
7 and the case goes red.

→ @reviewer: cases 4 and 9 are not duplicates. Reject any consolidation of the two.

---

## Executor Report

EXECUTOR_TOOL: Claude Code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT: (from `yarn test tests/hooks/executionLedgerCli.test.js` against the pre-change
source, after the new test cases were added but before `execution-ledger.mjs` was edited)

```
 ❯ tests/hooks/executionLedgerCli.test.js (13 tests | 6 failed) 642ms
   ✓ execution-ledger CLI runs under a symlinked project root > stops re-blocking once the continuation cap is reached 329ms
   × execution-ledger CLI runs under a symlinked project root > --evaluate-stop blocks on a map-impact route state 45ms
     → Unexpected end of JSON input
   × execution-ledger CLI runs under a symlinked project root > --evaluate-stop persists notified, so the notice does not refire 43ms
     → Unexpected end of JSON input
   × evaluateCompletion > map-impact with no receipts asks for a continuation 2ms
     → expected false to be true // Object.is equality
   × evaluateCompletion > continuationCount exactly at MAX_CONTINUATIONS emits one final notice 1ms
     → expected false to be true // Object.is equality
   × evaluateCompletion > the final notice fires exactly once 1ms
     → expected undefined to be true // Object.is equality
   × evaluateCompletion > review-release is never force-continued but is no longer silent 1ms
     → expected undefined to be true // Object.is equality

 Test Files  1 failed (1)
      Tests  6 failed | 7 passed (13)
```

RED confirmed for case 1 (`map-impact with no receipts asks for a continuation`), case 7
(`--evaluate-stop blocks on a map-impact route state`, failed with "Unexpected end of JSON
input" because `map-impact` wasn't gated so the CLI printed nothing to stdout), and case 9
(`--evaluate-stop persists notified, so the notice does not refire`, same empty-stdout failure
because `finalNotice`/`markNotified` did not exist yet). Cases 3, 4, 5 (final-notice/notify
plumbing) were also red as an expected side effect of the same missing feature. Cases 2, 6, 8
were green immediately — they exercise paths (`evaluateCompletion` happy-path satisfied
evidence, stale-request cap reset, and existing `local-fix` continuation) whose behaviour this
task does not change, so their being green from the start is expected, not a red flag.

Verification Output:

`yarn test tests/hooks/executionLedgerCli.test.js` (post-implementation):

```
 ✓ tests/hooks/executionLedgerCli.test.js (13 tests) 10418ms
   ✓ execution-ledger CLI runs under a symlinked project root > writes a receipt when invoked through a symlinked path 799ms
   ✓ execution-ledger CLI runs under a symlinked project root > blocks a premature stop when invoked through a symlinked path 796ms
   ✓ execution-ledger CLI runs under a symlinked project root > allows the stop once write and verification receipts both succeed 2198ms
   ✓ execution-ledger CLI runs under a symlinked project root > stops re-blocking once the continuation cap is reached 4791ms
   ✓ execution-ledger CLI runs under a symlinked project root > --evaluate-stop blocks on a map-impact route state 545ms
   ✓ execution-ledger CLI runs under a symlinked project root > --evaluate-stop persists notified, so the notice does not refire 1273ms

 Test Files  1 passed (1)
      Tests  13 passed (13)
```

`yarn test:release-core`:

```
 Test Files  71 passed (71)
      Tests  1098 passed (1098)
   Duration  49.10s
```

Note on `test:release-core`: this worktree is a fresh `git worktree` checkout, so several
gitignored, locally-generated "installed runtime" artifacts that the main repo's working tree
already has from `ukit install` (`.ukit/storage/config.json`, `.claude/settings.json`,
`.claude/hooks/*.sh`) were absent here. That produced 8 unrelated `ENOENT` failures in
consistency/manifest tests on first run — none of them touch `execution-ledger.mjs` or the
executor's diff. I copied those gitignored files from the main repo's working tree into the
worktree (confirmed `git status` unaffected, since they're gitignored) and reran; the suite
then passed 71/71 files, 1098/1098 tests, with no new failures.

The one existing (pre-task) test that needed updating was
`execution-ledger CLI runs under a symlinked project root > stops re-blocking once the
continuation cap is reached`, in the same file. It previously asserted "6 blocks, then silence"
for the raw cap-reached loop. That is exactly the old, unwanted behavior this task replaces
with "6 recovery attempts + 1 final notice, then silence" (7 blocks). I updated its expected
count from 6 to 7 accordingly; the fixture, symlink setup, and all other existing tests in that
`describe` block are untouched.

Status: PASS

Note: none.

---

## Reviewer Verdict
VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5
EXECUTOR_MODEL: claude-sonnet-5
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: `templates/.claude/ukit/runtime/execution-ledger.mjs:264-265` + `:315-325` — pre-existing, NOT introduced here: when `state.requestKey` changes mid-session, `effectiveLedger` resets to `{}` but `incrementContinuation` persists `{...current}` with the OLD `requestKey` (and a stale `notified: true`). `sameRequest` therefore stays false on every subsequent stop, so `continuationCount` never re-engages the cap for the new request until `recordExecutionReceipt` (`:177-179`) rewrites a fresh ledger. In practice a blocked stop almost always produces a tool receipt, so the loop self-heals; flagged as a latent unbounded-continuation path for a future cycle, not a blocker for this one.
  minor: the gitignored installed mirror `.claude/ukit/runtime/execution-ledger.mjs` still carries the pre-fix gate (verified: `diff` against the template differs). Harmless for the release artifact (tests and the omp bridge both import the `templates/` copy), but this repo's own local runtime keeps the old behaviour until `ukit install` is rerun.
NEXT_STATUS_FOR_INDEX: approved_minor

Reviewer notes: mutual exclusivity verified by reading both callers. CLI `main()` `:357-359` and `runSessionStop` (`templates/.omp/hooks/pre/ukit-bridge.js:512-515`) each use one `if (finalNotice) markNotified else incrementContinuation` branch — no path calls both for a single `evaluateCompletion` result. `markNotified`'s `{...current, notified: true, updatedAt}` merge drops nothing, and `finalNotice` is only reachable when `sameRequest` is true, so `current === effectiveLedger` there and the spread cannot resurrect a foreign ledger. Persistence proven on disk by case 9 (`continuationCount` stays 6, `requestKey` stays `req-1`).
Re-ran: `yarn test tests/hooks/executionLedgerCli.test.js ...` 90/90 pass; `yarn test:release-core` 71 files / 1179 tests pass.
