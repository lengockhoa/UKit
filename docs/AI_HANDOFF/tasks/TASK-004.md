# TASK-004 — Give the omp bridge a visible channel, and use it on every unfinished stop

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1 RC2/RC3, §3 D4

> Inherits `PLAN.md` §7 Global Constraints. Not repeated here.

## Goal

Stop `runSessionStop` from ending an omp turn with only a log line. Parameterise the bridge's
message builder so UKit has one user-visible channel, and emit exactly one visible notice whenever
the completion gate stops while evidence is still missing.

## Target Files

- `templates/.omp/hooks/pre/ukit-bridge.js` — `hookContextMessage()` (line 340), `sendContext()`
  (line 348), `runSessionStop()` (line 476).

## Context — what is wrong today

Every message the bridge builds goes through:

```js
function hookContextMessage(content) {
  return { customType: 'ukit-hook-context', content, display: false };
}
```

`display: false` is hardcoded, so **UKit has no user-visible output in omp at all**. And
`runSessionStop` handles the capped stop as:

```js
if (!evaluation.continue) {
  if (evaluation.capped) pi.logger?.warn?.(`[UKit] ${evaluation.reason}`);
  return undefined;
}
```

`pi.logger.warn` is a log sink, not the transcript. UKit deliberately ends the autonomous loop and
tells the human nothing — the reported silent stall.

## Required behaviour

**1. Parameterise, do not flip.**

```js
function hookContextMessage(content, { display = false } = {}) { … }
function sendContext(pi, context, deliverAs, { display = false } = {}) { … }
```

Every existing call site keeps the default. Context injection must stay invisible; a chatty hook is
a regression, and case 5 below guards that.

**2. Notify on any unfinished stop.** In `runSessionStop`, replace the `!evaluation.continue`
branch with:

- if `evaluation.missingEvidence` is non-empty (covers `capped`, `notify`, and the newly-populated
  `review-release` / ungated case from TASK-001) → send exactly **one** message with
  `display: true`, `deliverAs: 'nextTurn'`, whose content names the missing evidence and carries
  `evaluation.reason` when present. Prefix it `[UKit]` to match the existing `pi.logger` convention.
- keep the existing `pi.logger?.warn?.()` when `evaluation.capped` — the log line is diagnostic and
  is not the user-facing channel.
- if `missingEvidence` is empty → send nothing, warn nothing, return `undefined`. A clean finish
  must stay quiet.

**3. A `finalNotice` continuation is not a stop — but it must be recorded, or it loops.** When
`evaluation.continue === true` (including `finalNotice`), `runSessionStop` returns
`{ continue: true, additionalContext: evaluation.reason }` exactly as today and sends **no** visible
message — the model itself will speak, and a second channel would double up.

When `evaluation.finalNotice === true`, `runSessionStop` must **also** call
`markNotified(projectRoot, payload, ledger)` before returning, under the same
`suppliedLedger === undefined` guard the existing continuation bookkeeping already uses:

```js
if (suppliedLedger === undefined) {
  try {
    if (evaluation.finalNotice) await markNotified(projectRoot, payload, ledger);
    else await incrementContinuation(projectRoot, payload, ledger);
  } catch (error) {
    pi.logger?.warn?.(`[UKit] continuation bookkeeping failed open: ${error?.message || error}`);
  }
}
```

Add `markNotified` to the existing import block at `ukit-bridge.js:12-18`.

**Why this is not optional.** `evaluateCompletion` has two independent callers: the
`--evaluate-stop` CLI branch (Claude Code, covered by TASK-001) and `runSessionStop` (omp, this
task). `incrementContinuation` does **not** write `notified` (`execution-ledger.mjs:289-299`). If
only the CLI branch persists the flag, then under omp the cap is hit → `finalNotice` returns
`continue: true` → the count reaches 7 → `notified` is still unset → the next stop re-fires
`finalNotice`, unbounded — in exactly the harness this cycle exists to fix. See `PLAN.md` §3 D2.

Note the interaction the guard creates: because the write is skipped when `ledger` is injected,
every test that asserts the persistence must go through the **real** ledger file. Case 8 below does;
case 4 deliberately does not, and therefore cannot catch this.

Whether to *also* increment the continuation count on the final-notice turn is the executor's call —
`markNotified` is what bounds the loop, and double-counting is harmless. Say which you chose.

**Unverified premise, per §7:** whether omp honours `display: true` on a `sendMessage` payload is
not verifiable here (omp is not installed). This is why TASK-001's `finalNotice` continuation exists
as an independent path — if `display` is ignored, the model's own message still reaches the user.
Leave a `TODO(verify)` comment at the `display: true` call site naming `PLAN.md §3 D4`.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `a capped stop emits one visible notice` | `messages` has length 1; `message.display === true`; `message.content` contains `write-evidence`; `options.deliverAs === 'nextTurn'`; `pi.logger.warn` called once; return value `undefined` | `state = { requestKey:'r1', routeSummary:{ executionMode:'local-fix', executionContract:{ completionEvidence:['write-evidence'] } } }`, `ledger = { requestKey:'r1', continuationCount: 6, notified: true }` passed via the handler's `state` / `ledger` options |
| 2 | edge — no-op | `a clean finish emits no stop notice` | `messages` deep-equals `[]`; `pi.logger.warn` not called; return value `undefined` | same `state`; `ledger = { requestKey:'r1', writeSucceeded: true, verificationSucceeded: true }` |
| 3 | edge — previously-silent class | `an ungated mode with missing evidence is now signalled` | `messages` has length 1; `message.display === true`; content contains `verification-evidence`; return value `undefined` | `executionMode:'review-release'`, `completionEvidence:['verification-evidence']`, `ledger = {}` |
| 4 | edge — channel exclusivity | `a finalNotice continuation sends no visible message` | return value matches `{ continue: true }` and `additionalContext` contains `write-evidence`; `messages` deep-equals `[]`. **Does not assert persistence** — the injected `ledger` suppresses the write by design; case 8 covers that | `executionMode:'local-fix'`, evidence `['write-evidence']`, `ledger = { requestKey:'r1', continuationCount: 6 }` (`notified` unset) |
| 5 | regression — no new chattiness | `context injection is still invisible` | the message sent by `runToolCall` has `display === false`; the message sent by `runSessionStart` has `display === false` | `makeFakePi({ 'skill-router.sh': { stdout: 'route: local-fix' } })` for the tool call; `makeFakePi({ 'handoff-resume.sh': { stdout: 'Cursor: P2' } })` for the session start |
| 6 | edge — blocker | `a real blocker receipt does not produce a notice` | `messages` deep-equals `[]`; return value `undefined` | `executionMode:'local-fix'`, evidence `['write-evidence']`, `ledger = { requestKey:'r1', blocker: { kind:'permission-denied', detail:'write denied' } }` |
| 7 | regression | `the three existing session_stop cases still pass` | the file's existing `session_stop continuation` describe (continues while evidence missing / does not continue after receipts / does not loop on a blocker) is green unchanged | existing fixtures |
| 8 | edge — duplicate / unbounded loop (**blocking finding, Plan Review round 1**) | `runSessionStop persists notified so the final notice cannot refire` | call `runSessionStop` **twice** against a real temp `projectRoot` with **no** injected `state`/`ledger`. First call → return matches `{ continue: true }`; the on-disk ledger then has `notified === true` **and** `continuationCount === 6` (unchanged — `markNotified` ran *instead of* `incrementContinuation`; a `7` here means both writers ran and `notified` was about to be clobbered). Second call → return is `undefined` (no `continue` property) and `messages` has length 1 with `display === true`. Without `markNotified` the second call returns `{ continue: true }` again, so this case is RED against a TASK-004 that only adds the visible message | temp dir: `.claude/ukit/skill-router-state.json` = `{ requestKey:'r1', routeSummary:{ executionMode:'local-fix', executionContract:{ completionEvidence:['write-evidence'] } } }`; `.ukit/storage/cache/exec-ledger/sess-1.json` = `{ requestKey:'r1', continuationCount: 6 }`; event `{ type:'session_stop', session_id:'sess-1' }` |
| 9 | edge — fail-open | `a failed notified write never breaks the stop` | make the ledger directory unwritable (`fs.chmod(dir, 0o500)`) → `runSessionStop` still returns `{ continue: true }`, does not throw, and logs exactly one `pi.logger.warn`. Skip on Windows (`process.platform === 'win32'`) where the chmod is a no-op | same fixture as case 8 |

## Test Files

- `tests/hooks/ompHookBridge.test.js` — cases 1-9. `runSessionStop` already accepts
  `{ state, ledger }` overrides in its options object (line 476-485), so cases 1-7 need no
  filesystem fixture. Reuse the existing `makeFakePi` helper's `messages` / `warnings` recorders.
  The existing `session_stop continuation` describe (case 7) must be left in place and passing.
  Cases 8-9 **must not** use those overrides — the `suppliedLedger === undefined` guard means an
  injected ledger skips the very write they exist to prove. They need a real temp project root:
  add a `beforeEach`/`afterEach` using `fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-omp-stop-'))`
  and `fs.rmSync(..., { recursive: true, force: true })`, modelled on the fixture already in
  `tests/hooks/executionLedgerCli.test.js`. `os` is not yet imported in this file; add it.

## Verification Commands

```bash
yarn test tests/hooks/ompHookBridge.test.js
yarn test tests/hooks/executionLedgerCli.test.js
yarn test:release-core
```

No lint or typecheck script exists in this project — see `PLAN.md` §5.

## Acceptance Criteria

- [ ] All 9 cases in §Test Cases PASS.
- [ ] `runSessionStop` calls `markNotified` whenever `evaluation.finalNotice === true`, under the
      `suppliedLedger === undefined` guard, and case 8 is demonstrated RED without it (state the
      observed failure in the executor's report).
- [ ] `markNotified` is added to the bridge's existing import block from `execution-ledger.mjs`.
- [ ] Exactly one `display: true` call site exists in the bridge; every other `hookContextMessage`
      caller still resolves to `display: false`.
- [ ] `hookContextMessage` and `sendContext` keep working when called with their old argument
      counts — the new options argument is optional at both.
- [ ] A `TODO(verify)` comment sits at the `display: true` call site naming `PLAN.md §3 D4`.
- [ ] TASK-002's `steer` + `nextTurn` post-compact delivery is still present and still passing.
- [ ] `yarn test:release-core` green with no new failures.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 — needs `evaluateCompletion` to populate `missingEvidence` and `notify` on non-continue
  paths, and to return `finalNotice`. `runSessionStop` calls the real `evaluateCompletion`, so cases
  1, 3, 4 and 6 cannot pass before TASK-001 lands.
- TASK-002 — same file (`templates/.omp/hooks/pre/ukit-bridge.js`). Different functions, but they
  must not be in the same wave.

## Interfaces

- Consumes (from TASK-001):
  ```js
  evaluateCompletion({ state, ledger }) -> {
    continue: boolean,
    finalNotice?: true,
    notify?: boolean,
    capped?: true,
    missingEvidence: string[],
    reason?: string,
  }
  markNotified(projectRoot, payload, ledger) -> Promise<ledger>   // persists notified: true
  ```
  `markNotified` must be a **named export** of `templates/.claude/ukit/runtime/execution-ledger.mjs`
  (TASK-001), because this task imports it across the module boundary — not a module-private helper.
- Consumes (from TASK-002): `runSessionCompact` sends `steer` then `nextTurn`. Do not collapse those
  two calls while editing `sendContext`.
- Produces:
  ```js
  hookContextMessage(content, { display = false } = {}) -> { customType, content, display }
  sendContext(pi, context, deliverAs, { display = false } = {}) -> void
  ```
  Both remain bridge-internal (not exported); the signatures are stated so a later task editing this
  file does not re-derive them.

---

## Discussion

### 2026-08-29 · planner · claude-opus-5

Case 4 is the one most likely to be got wrong, so it is worth stating plainly: when TASK-001 returns
`finalNotice`, the bridge must stay quiet. The whole point of the final-notice design is that the
*model* delivers the message in its own voice, which is the only channel guaranteed to render in
every harness. If the bridge also emits a `display: true` line, the user gets the same thing twice
and the harness-side message becomes the thing people tune, which defeats the redundancy.

Case 5 is the guard against this task's real failure mode. "Make UKit visible" is one small step
from "make UKit noisy", and a hook that prints routing chatter on every tool call is a worse product
than one that is silent. One visible call site, asserted.

→ @reviewer: please check the `missingEvidence` non-empty condition specifically. If it is written
as `evaluation.notify` alone, case 6 (blocker) may still notify depending on how TASK-001 sets
`notify` there — and notifying on a blocker the model already reported is duplicate noise.

### 2026-08-29 · planner · claude-opus-5 (revision after Plan Review round 1)

Round 1 caught a real defect in the original plan, and it is worth recording why the original was
wrong rather than just patching it. D2 asserted that the `notified` flag made the final notice
unloopable, but that property was only ever specified for **one** of `evaluateCompletion`'s two
callers. `runSessionStop` — the omp path, the entire point of this cycle — would have hit the cap,
fired `finalNotice`, incremented the count to 7 without ever writing `notified`, and re-fired on the
next stop, forever. The fix that was supposed to end silent stalls would have shipped an unbounded
loop into the one harness that reported them.

The reason it slipped past the original test plan is worth internalising: case 4 injects `ledger`
directly, and the `suppliedLedger === undefined` guard means an injected ledger **skips the write**.
The test that looked like it covered idempotence structurally could not observe the bug. That is why
case 8 is specified against a real temp project root and why case 4 now says out loud what it does
not prove. When a guard makes a code path conditional on how it was called, a test that takes the
other branch is not coverage.

→ @executor: run case 8 RED first. If it passes before you add `markNotified`, the fixture is wrong
(most likely an injected `state`/`ledger` sneaking back in), not the code.

---

## Executor Report

EXECUTOR_TOOL: Claude Code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: feature-implementer

### Decision recorded (per §Required behaviour, "the executor's call")

Chose **not** to double-count: `runSessionStop`'s bookkeeping branch is `if (evaluation.finalNotice)
await markNotified(...); else await incrementContinuation(...);` — an `if`/`else`, matching the
reference snippet given in the task text verbatim. `continuationCount` is left unchanged on the
final-notice turn; only `notified` flips to `true`. This is what case 8 asserts
(`continuationCount` stays `6`, not `7`, after the first call).

### RED_OUTPUT (before implementation — `yarn test tests/hooks/ompHookBridge.test.js`)

```
 ✓ tests/hooks/ompHookBridge.test.js (52 tests | 3 failed) 49ms
   × TASK-004 case 1: a capped stop emits one visible notice > sends exactly one display:true nextTurn message naming the missing evidence, warns once, and returns undefined 5ms
     → expected [] to have a length of 1 but got +0
   × TASK-004 case 3: an ungated mode with missing evidence is now signalled > sends a visible notice for review-release even though it never auto-continues 0ms
     → expected [] to have a length of 1 but got +0
   × TASK-004 cases 8-9: real temp-root end-to-end runSessionStop > case 8: runSessionStop persists notified so the final notice cannot refire 4ms
     → expected undefined to be true // Object.is equality
        (ledgerAfterFirst.notified was undefined, expected true)

 Test Files  1 failed (1)
      Tests  3 failed | 49 passed (52)
```

Cases 2, 4, 5, 6, 9 were already green pre-implementation because they assert pre-existing
quiet-path behaviour (no message on a clean finish / finalNotice continuation / blocker; fail-open
on the try/catch already present). That is expected, not a red flag — only the three assertions
that depend on the new `display:true` notice and on `markNotified` actually persisting were RED,
exactly the sub-slice the task's Discussion said would catch a missing fix.

### Implementation

- `templates/.omp/hooks/pre/ukit-bridge.js`:
  - Added `markNotified` to the existing `execution-ledger.mjs` import block.
  - `hookContextMessage(content, { display = false } = {})` and
    `sendContext(pi, context, deliverAs, { display = false } = {})` — both parameterised, both
    default to `display: false`, so every pre-existing call site (`runToolCall`'s `steer`,
    `runSessionStart`'s `nextTurn`, `runSessionCompact`'s `steer`+`nextTurn`,
    `runBeforeAgentStart`'s inline `hookContextMessage(content)`) is unchanged.
  - `runSessionStop`: on `!evaluation.continue`, kept the existing `pi.logger?.warn?.()` when
    `evaluation.capped`, and added: if `evaluation.missingEvidence` is non-empty, send exactly one
    `[UKit] Stopping with unfinished work: <list>. <reason>` message via
    `sendContext(pi, [notice], 'nextTurn', { display: true })`, with a `TODO(verify)` comment at
    that call site naming `PLAN.md §3 D4`. If `missingEvidence` is empty, nothing is sent (clean
    finish stays quiet — matches case 6's blocker path, whose `evaluateCompletion` short-circuit
    returns `missingEvidence: []`).
  - On the `evaluation.continue === true` branch, added the `finalNotice` ? `markNotified` :
    `incrementContinuation` split under the existing `suppliedLedger === undefined` guard, so the
    write only fires on the real (non-test-injected) ledger path — matches Interfaces §Consumes.

### Verification Output

`yarn test tests/hooks/ompHookBridge.test.js`
```
 ✓ tests/hooks/ompHookBridge.test.js (52 tests) 42ms

 Test Files  1 passed (1)
      Tests  52 passed (52)
```

`yarn test tests/hooks/executionLedgerCli.test.js`
```
 ✓ tests/hooks/executionLedgerCli.test.js (13 tests) 602ms

 Test Files  1 passed (1)
      Tests  13 passed (13)
```

`yarn test:release-core`
```
 Test Files  7 failed | 64 passed (71)
      Tests  8 failed | 1098 passed (1106)
```
All 8 failures are `ENOENT` on gitignored, `ukit install`-generated dev mirrors that do not exist
in this worktree at all (`.ukit/storage/config.json`, `.claude/settings.json`,
`.claude/hooks/context-hardcap-gate.sh`, `.claude/hooks/context-window-guard.sh`) —
`tests/consistency/configDocsSync.test.js`, `tests/consistency/ompContextLayer.test.js` (2 cases),
`tests/core/autoCompactWindow.test.js`, `tests/core/runtimeConfigCompactDefault.test.js` (2 cases),
`tests/hooks/contextHardcapGate.test.js`, `tests/hooks/contextWindowGuard.test.js`,
`tests/manifest/settingsHookCoverage.test.js`. None reference `ukit-bridge.js`,
`execution-ledger.mjs`, or `ompHookBridge.test.js`. Confirmed pre-existing by `git stash`-ing this
task's diff and re-running the same 3 affected suites — identical `ENOENT` failures reproduce on
the unmodified base commit. This worktree was checked out fresh from git and never had
`ukit install` run inside it, so the gitignored installed mirrors were never materialized; that is
an environment-setup gap, not a regression introduced by this task. No new failures.

Status: PASS

Note: `node_modules` did not exist in this worktree (fresh `git worktree add`, dependencies not
reinstalled); symlinked `node_modules` from the main checkout (`package.json`/`yarn.lock` verified
byte-identical) to run the test suites — no source or dependency files were modified by that step.
Otherwise none.

---

## Reviewer Verdict
VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5
EXECUTOR_MODEL: claude-sonnet-5
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor: `templates/.omp/hooks/pre/ukit-bridge.js:496-507` — the ungated-mode notice has no one-shot guard. The gated path is bounded by the `notified` flag (one final notice per request), but for an ungated mode (`review-release`, or a route state with no `executionMode` and a non-empty `completionEvidence`) `evaluateCompletion` returns `notify: true` with populated `missingEvidence` on *every* stop, so a long unfinished review session emits the same `display: true` line once per turn. That is the intended "never silent" trade-off and is strictly better than the previous total silence, but a `notified`-style guard on the ungated branch would keep it from becoming per-turn noise. Worth a follow-up, not a blocker.
NEXT_STATUS_FOR_INDEX: approved_minor

Reviewer notes: the finalNotice/markNotified split at `:512-515` is a true `if/else` — `incrementContinuation` and `markNotified` can never both fire for one `evaluateCompletion` result, and `continuationCount` correctly stays at 6 on the notice turn (case 8 proves it on a real temp root, not an injected ledger). The `suppliedLedger === undefined` guard keeps test-injected ledgers out of the write path, and the surrounding `try/catch` still fails open. Clean-finish and blocker paths stay quiet because both short-circuits return `missingEvidence: []` (cases 2 and 6). The `TODO(verify)` for PLAN.md §3 D4 correctly names the independent channel that survives if `display` is ignored.
Re-ran: `yarn test tests/hooks/ompHookBridge.test.js tests/hooks/executionLedgerCli.test.js ...` 90/90 pass; `yarn test:release-core` 71 files / 1179 tests pass.
