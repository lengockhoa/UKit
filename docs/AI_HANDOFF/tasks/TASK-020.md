# TASK-020 — Completion gate: block the recovery stop with the reason instead of releasing it silently

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1/§2/§3 (Cycle C14)

## Goal

Remove the `stop_hook_active` valve in the completion-gate runtime (`execution-ledger.mjs`,
`--evaluate-stop`). Today, when Claude Code re-fires Stop after the gate already blocked once,
the valve emits only `{"systemMessage": …}` (no `decision`) and lets the turn end while evidence
is still missing — the session idles until the human types "tiếp". After the fix, a reentrant
stop is evaluated like any other stop: it blocks again with the actionable reason (the model must
produce the evidence or report a blocker), and releases visibly at the continuation cap or on a
genuine blocker. Loop safety already exists (cap → final notice → capped release; verification-
loop blocker) and must survive unchanged.

## Target Files

- `templates/.claude/ukit/runtime/execution-ledger.mjs` — delete the valve block and its
  comment (current lines 941-957, from the `// Claude Code invokes Stop again after a Stop hook
  blocks the first stop.` comment through the closing `}` of
  `if (payload.stop_hook_active === true && state?.routeSummary?.autonomyLevel !== 'vibecode') { … }`).
  Replace with a comment stating the new contract: a reentrant Stop is gated like any other
  Stop; termination is guaranteed by the continuation cap (non-vibecode: `MAX_CONTINUATIONS` →
  final-notice block → capped visible release) and the visible verification-loop blocker
  (vibecode). Change NOTHING else in the file — the subsequent `if (result.continue) { … } else
  if (result.capped || result.notify) { … }` already implements the required behavior.
- `.claude/ukit/runtime/execution-ledger.mjs` — installed runtime twin: after editing the
  template, copy it here byte-identical (`cp`). Root `.claude/` is gitignored, so this mirror is
  not committed — it is refreshed so the live repo's gate picks up the fix. Template↔twin are
  ONE logical unit; the `diff` verification below must be clean.
- `tests/hooks/executionLedgerCli.test.js` — (1) REWRITE the test at lines 190-206
  (`does not re-block a stop that is already continuing from this hook`) — it codifies the
  defect — into the regression test in §Test Cases row 1; (2) ADD the bounded-loop test in row 2.
  Do not modify any other test in the file: rows 3-5 name existing tests that must stay green
  unchanged.

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone. Format is fixed so
`src/core/taskProgressGuard.js` can audit it:

  - <ISO-8601 local timestamp> · milestone: <name> · last-green: <what passed> · files: <comma-separated paths> · drift: none|<one line why>
-->

- 2026-09-12T13:28:31+07:00 · milestone: RED · last-green: none · files: tests/hooks/executionLedgerCli.test.js · drift: none
- 2026-09-12T13:30:32+07:00 · milestone: GREEN + twin + verify · last-green: 69/69 tests pass, TWIN OK · files: templates/.claude/ukit/runtime/execution-ledger.mjs, tests/hooks/executionLedgerCli.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression (THE C14 bug — RED against current code) | `keeps blocking the recovery stop while evidence is missing` | First `--evaluate-stop` (session `sess-stop-hook-active`, no receipts) → JSON has `decision:"block"`. Second call with `stop_hook_active:true` → JSON has `decision:"block"`, `reason` contains `"write-evidence"`, `systemMessage` undefined. RED today: second call returns `{"systemMessage":"UKit stopped automatic recovery after one continuation: …"}` with `decision` undefined | default `ROUTE_STATE` fixture from `beforeEach`; reuse the existing `runLedger` helper |
| 2 | edge (boundary/count) | `bounds the reentrant recovery loop: blocks through the cap, then releases with a visible cap reason` | 9 consecutive `--evaluate-stop` calls with `stop_hook_active:true` (fresh session `sess-reentrant-cap`) → exactly the first 7 parse to `decision:"block"`; every output after that parses to `decision` undefined + `systemMessage` containing `"continuation cap reached"`. RED today: 1 block then 8 identical `"stopped automatic recovery"` messages | same fixture; loop calling `runLedger` |
| 3 | edge (completion kind — different from #2) | `does not show an unfinished-work message after recovery produced all evidence` (EXISTING test, lines 142-165 — keep, do not modify) | With `stop_hook_active:true` after Edit + on-plan passing `yarn test` receipts → stdout empty (stop allowed; finished work is never trapped) | receipts recorded via `runLedger --record` |
| 4 | happy (no-regression) | `blocks a premature stop when invoked through a symlinked path` (EXISTING, lines 109-116) | Non-reentrant stop with missing evidence → `{"decision":"block"}` | default fixture |
| 5 | regression (sibling behaviors unchanged) | vibecode + capped tests (EXISTING, lines 167-188, 208-261, 745-788) | All green unchanged: vibecode still blocks reentrant stops; capped release keeps its visible `"continuation cap reached"` message | existing fixtures |

## Test Files

- `tests/hooks/executionLedgerCli.test.js` — the only test file touched (one rewritten test + one
  new test; all others untouched and expected green).

## Verification Commands

```bash
yarn vitest run tests/hooks/executionLedgerCli.test.js
diff templates/.claude/ukit/runtime/execution-ledger.mjs .claude/ukit/runtime/execution-ledger.mjs && echo "TWIN OK"
```

Lint/typecheck: N/A — `package.json` defines no lint or typecheck script (verified). The
wave-boundary full `yarn test` (RULES.md regression net) runs at the wave boundary after this
task's green.

## Acceptance Criteria

- [ ] Test row 1 written FIRST and its RED output (fails against current code) pasted into the
      Executor Report; GREEN after the valve deletion.
- [ ] Test row 2 passes: reentrant loop bounded — exactly 7 blocks, then visible capped
      `systemMessage`, never an infinite block loop.
- [ ] Rows 3-5 (all pre-existing tests in the file) stay green UNMODIFIED.
- [ ] `templates/.claude/ukit/runtime/execution-ledger.mjs` and
      `.claude/ukit/runtime/execution-ledger.mjs` byte-identical (`diff` clean / "TWIN OK").
- [ ] No other change in the touched files: no threshold edits, no reason-string rewording
      beyond the deleted valve branch, no shim or settings changes, no omp bridge changes.
- [ ] `yarn vitest run tests/hooks/executionLedgerCli.test.js` fully green; full `yarn test` green
      at the wave boundary.

## Dependencies

- (none)

## Interfaces

- Consumes: existing `--evaluate-stop` CLI path of `execution-ledger.mjs` and the `Stop` payload
  fields `stop_hook_active`, `session_id` (stdin JSON from
  `.claude/hooks/completion-gate.sh` → `node execution-ledger.mjs --evaluate-stop`). No signature
  changes: the fix deletes an early-return branch in `main()`; the emitted contract per branch
  stays `{"decision":"block","reason"}` (stdout, exit 0) / `{"systemMessage"}` + stderr
  `[ukit-completion] …` / empty stdout.
- Produces: gate behavior relied on by `tests/hooks/executionLedgerCli.test.js` and by every
  Claude Code session: a reentrant recovery stop with missing evidence is blocked with an
  actionable reason; capped and blocker releases keep their visible `systemMessage` text
  (`"UKit continuation cap reached with missing evidence: …"`, blocker detail) — TASK-021's
  CHANGELOG entry names this behavior.

---

## Discussion

### 2026-09-12 · planner · bao-opus
Defect proof (file:line, current code): the valve is
`templates/.claude/ukit/runtime/execution-ledger.mjs:948-957`; the shipped test
`tests/hooks/executionLedgerCli.test.js:190-206` asserts its silent release, so RED is
demonstrable without any guesswork. The Bash permission prompt in the user's screenshots is the
permission system working (explicitly OUT of scope). Refuted candidates are listed in PLAN §2/§3
(settings wiring correct; block JSON on the right stream with both fields; shim pass-through
correct; the missing-runtime `exit 0` and JSON.parse-crash `exit 1` degrade paths are latent, not
this session's defect — advisory only, do NOT "fix" them here). The omp bridge twin valve
(`templates/.omp/hooks/pre/ukit-bridge.js` ~lines 638-653, guarded by receipt-fingerprint
reentrancy, with its own visible `sendContext` channel and its own test at
`tests/hooks/ompHookBridge.test.js:1121`) is a different harness — out of scope, queued as
advisory.

→ @executor: the ONLY code change is deleting that one `if` block (plus its comment) in the
template and copying to the twin. If you find yourself editing anything else in the file, stop
and re-read §3 of PLAN.md.

---
<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT:
```
 FAIL  tests/hooks/executionLedgerCli.test.js > execution-ledger CLI runs under a symlinked project root > keeps blocking the recovery stop while evidence is missing
AssertionError: expected undefined to be 'block' // Object.is equality

- Expected:
"block"

+ Received:
undefined

 ❯ tests/hooks/executionLedgerCli.test.js:204:29
 FAIL  tests/hooks/executionLedgerCli.test.js > execution-ledger CLI runs under a symlinked project root > bounds the reentrant recovery loop: blocks through the cap, then releases with a visible cap reason
AssertionError: expected false to be true // Object.is equality
 ❯ tests/hooks/executionLedgerCli.test.js:219:86

 Test Files  1 failed (1)
      Tests  2 failed | 67 passed (69)
```
Verification Output:
```
$ yarn vitest run tests/hooks/executionLedgerCli.test.js
 ✓ tests/hooks/executionLedgerCli.test.js (69 tests) 4855ms
 Test Files  1 passed (1)
      Tests  69 passed (69)

$ diff templates/.claude/ukit/runtime/execution-ledger.mjs .claude/ukit/runtime/execution-ledger.mjs && echo "TWIN OK"
TWIN OK
```
Status: PASS
Note: The shared path in `docs/AI_HANDOFF/ACTIVE.md`/`RUN.md` is empty; I opted to change direct files. `--evaluate-stop` now gates a reentrant Stop identically to a normal one. Full-suite regression net (`yarn test`) shows 11 pre-existing environmental failures, all ENOENT on gitignored live-install mirrors absent from this fresh worktree (`.claude/settings.json`, `.claude/hooks/*.sh`, `.omp/hooks/pre/ukit-bridge.js`, `.ukit/storage/config.json`); none touch the two changed files. The omp bridge valve (`templates/.omp/hooks/pre/ukit-bridge.js` ~636-653) is a separate harness and remains out of scope per the task Discussion.

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: bao-opus (config handoff.reviewer.model = unic-smart → claude-opus tier)
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN:
  command: yarn vitest run tests/hooks/executionLedgerCli.test.js; cmp -s .claude/ukit/runtime/execution-ledger.mjs templates/.claude/ukit/runtime/execution-ledger.mjs
  result: 69 pass / 0 fail; TWIN_OK (byte-identical)
TEST_PLAN_COVERAGE: all-followed — row 1 rewritten regression test + row 2 bounded-loop test present with real assertions; rows 3-5 untouched (diff hunks confirm only lines 190-227 changed); RED_OUTPUT contains genuine vitest assertion failures (2 failed / 67 passed)
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - none
NEXT_STATUS_FOR_INDEX: approved
NOTES: Cap math re-verified by hand — MAX_CONTINUATIONS=6: calls 1-6 block (counts 0-5), call 7 finalNotice block + markNotified, calls 8+ release visibly ("continuation cap reached"); loop termination is reachable because carriedEvidenceLedger (execution-ledger.mjs:464) preserves continuationCount across re-keys. No path exits 0/empty while evidence is missing: the only remaining silent release is the evidence-complete or invisible-permission-blocker branch (deliberate, pre-existing). Vibecode blocker, first-stop behavior, and the omp bridge (separate fingerprint reentrancy) are untouched. Remaining "stopped automatic recovery" match in the file is the unrelated vibecode blocker reason at execution-ledger.mjs:727. Zero drive-by changes; Lint/typecheck N/A confirmed (package.json has no lint/typecheck script).
