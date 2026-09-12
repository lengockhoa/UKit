# PLAN — Cycle C14: Claude Code completion gate releases unfinished recovery stops silently

Date: 2026-09-12 · Base: `main` (release 2.3.18) · Feeds: TASK-020, TASK-021
Origin: user bug report from a UKit-managed Claude Code session in another project
(EPortal/BE_EPORTAL, unic-sonnet, bypass-permissions ON): the session repeatedly "đứng im"
mid-task; typing "tiếp" manually resumes it.

## §1 Intent

The user's required behavior (verbatim, translated):

1. "vẫn do stop hook mà không biết lý do" — the stop hook causes it and the reason is never
   surfaced.
2. When the hook stops/blocks a turn it MUST report what the problem is; if completion evidence
   is missing the hook must make the AI produce that evidence and CONTINUE. Silent idling is the
   defect ("Không được đứng im kiểu này").
3. If typing "tiếp" would resume the work, the hook must NOT have allowed that stop. Every gate
   deny must state exactly what to do next, or instruct the AI to work out the handling.
4. "phải tìm cho ra bug. CHÍNH XÁC bug, chứ không phải là đoán bậy bạ" — exact bug with evidence;
   no guessing, no drive-by changes, no redesign.

Success looks like: when the Claude Code Stop gate finds required evidence still missing on a
recovery stop (the stop that follows one of its own blocks, flagged `stop_hook_active`), it
blocks the stop again with an actionable reason — the model gets the reason and must produce the
evidence or report a concrete blocker — instead of releasing the turn. The recovery loop stays
strictly bounded (continuation cap → final notice → visible capped release; visible verification-
loop blocker), so the C9 anti-loop guarantee survives. Recorded as release 2.3.19.

## §2 Scope

**In-scope — the proven silent-stop defect and its reason text only:**

- TASK-020 — `stop_hook_active` valve in the completion-gate chain silently releases an
  unfinished recovery turn. Files: `templates/.claude/ukit/runtime/execution-ledger.mjs` (the
  valve lives here), its installed runtime twin `.claude/ukit/runtime/execution-ledger.mjs`
  (byte-identical, one logical unit; root `.claude/` is gitignored — the tracked artifact is the
  template, the twin is a live mirror refreshed in the main tree), and
  `tests/hooks/executionLedgerCli.test.js` (one test currently codifies the defective behavior
  and must be rewritten as the regression test; one bounded-loop test added).
- TASK-021 — release record 2.3.19 (`package.json`, `tests/core/packageVersion.test.js`,
  `CHANGELOG.md`, `docs/WORKLOG.md`, `docs/STATUS.md`), same convention as C13's TASK-019.

**File ownership — no two tasks share a file:**

| task | owns |
|---|---|
| TASK-020 | `templates/.claude/ukit/runtime/execution-ledger.mjs`, `.claude/ukit/runtime/execution-ledger.mjs` (twin mirror), `tests/hooks/executionLedgerCli.test.js` |
| TASK-021 | `package.json`, `tests/core/packageVersion.test.js`, `CHANGELOG.md`, `docs/WORKLOG.md`, `docs/STATUS.md` |

**Out of scope (evaluated, NOT the reported bug, must not be touched):**

- Permission allowlists / settings `permissions` — the screenshot's "Permission to use Bash"
  prompt is the permission system working as designed; the model worked around it.
- `templates/.claude/settings.json` Stop wiring — verified correct: Stop runs
  `completion-gate.sh` (timeout 4) + `task-watchdog.sh`; template and installed hook blocks are
  identical (installed file differs only in rendered `env` values). Not mis-wired (candidate (f)
  refuted).
- `templates/.claude/hooks/completion-gate.sh` shim — verified correct pass-through: pipes stdin
  to `node execution-ledger.mjs --evaluate-stop`, propagates the exit code, emits whatever the
  runtime writes to stdout. Its missing-runtime `exit 0` fallback and the runtime's crash path
  (JSON.parse → stderr + exit 1) are latent degrade paths, not this session's defect (the gate
  demonstrably ran and blocked first — the model said "Let me check what the completion gate
  actually looks for so I can satisfy it properly"). Advisory, not fixed (no drive-by).
- `templates/.omp/hooks/pre/ukit-bridge.js` — the omp bridge carries a twin valve shape
  (receipt-fingerprint reentrancy, lines ~638-653) but on a different harness, with its own
  visible release channel (`sendContext … display: true`) and its own test
  (`tests/hooks/ompHookBridge.test.js:1121`). Not registered on Claude Code's Stop event → does
  not join this fix; queued as an advisory note for a future cycle.
- Watchdog, compact, hardcap, CLAUDE.md prose, install pipeline, all thresholds.

## §3 Approach

### The exact defect (class (e): `stop_hook_active` short-circuit → silent release)

`templates/.claude/ukit/runtime/execution-ledger.mjs:948-957` (installed twin identical):

```js
if (payload.stop_hook_active === true && state?.routeSummary?.autonomyLevel !== 'vibecode') {
  if (result.continue || result.capped || result.notify) {
    … process.stdout.write(JSON.stringify({ systemMessage: `UKit stopped automatic recovery
       after one continuation: ${recoveryReason}` })) …
  }
  return;
}
```

Claude Code Stop-hook contract: exit 0 + stdout JSON `{"decision":"block","reason":"…"}` blocks
the stop and shows `reason` to the model; `{"systemMessage": …}` or empty output with exit 0
lets the stop proceed (message shown user-side only, the model learns nothing);
`stop_hook_active=true` marks the stop that follows a hook-driven continue.

Trace of the reported session:

1. First stop: gate blocks with a reason (`{"decision":"block", …}`) — evidenced by the model's
   own next sentence ("Let me check what the completion gate actually looks for so I can satisfy
   it properly") and by it reading `completion-gate.sh`.
2. Recovery turn ends; Claude Code re-fires Stop with `stop_hook_active=true`; evidence is still
   missing → `result.continue === true`.
3. The valve branch emits ONLY `{"systemMessage": …}` and returns → exit 0, no `decision` → the
   stop is ALLOWED. The model never receives a reason; the session idles; typing "tiếp" resumes
   the work. Every element of the repro face is this one branch.
4. The shipped test `tests/hooks/executionLedgerCli.test.js:190-206` proves the behavior — it
   asserts exactly this silent release (`decision` undefined + `systemMessage`). The defect is
   codified, not accidental drift.

The user's requirement 2/3 is the opposite: on a recovery stop with evidence missing, the gate
must block again — hand the reason TO THE MODEL and make it produce the evidence — and only
release visibly when there is genuinely nothing more to automate.

### Why removing the valve cannot create the loop C9 feared

The C9 comment ("Re-blocking that recovery turn creates a self-sustaining loop") is already
answered by shipped machinery, all under test:

- Non-vibecode: every block path increments `continuationCount` under a file lock
  (`incrementContinuation`); at `MAX_CONTINUATIONS` the gate issues one final-notice block
  ("finish now or report a concrete blocker"), then releases with a user-visible
  `systemMessage` naming exactly what is unfinished (`capped` path). Bounded: blocks then a
  named release. The existing non-reentrant cap test (`executionLedgerCli.test.js:167-188`)
  pins this; TASK-020 pins the same math for reentrant stops.
- Vibecode (already bypasses the valve today): terminates on the visible verification-loop
  blocker (`recordExecutionReceipt` mints `blocker.visible=true` after
  `VERIFICATION_LOOP_STREAK` identical adjacent failures) — tests at
  `executionLedgerCli.test.js:234-261, 1207-1337`.
- A finished recovery turn (all receipts landed) still releases silently — correct, kept.

Deleting the valve makes a reentrant stop flow through the same `result.continue` /
`result.capped || result.notify` / silent-finished paths as any other stop. Vibecode behavior is
byte-for-byte unchanged (it already took that path). omp never sets `stop_hook_active`, so omp
behavior is unchanged.

### Rejected alternatives

- Keep the valve but re-key it on a receipt-fingerprint (like omp's `noteStopProgress`) —
  adds a second reentrancy detector with its own false-positive surface; the cap machinery
  already bounds re-blocking, so the valve's only remaining function is releasing unfinished
  turns early. Rejected.
- Raise `MAX_CONTINUATIONS` / add escalation — threshold change, out of scope.
- Also remove the omp-bridge valve — different harness, own test and channel; scope discipline
  says no (advisory queued, §2).

## §4 Test Plan (TDD — runner is vitest; all in `tests/hooks/executionLedgerCli.test.js`)

| Type | Test Name | Expected |
|------|-----------|----------|
| regression (THE defect, RED today) | recovery stop with `stop_hook_active:true` and evidence missing blocks again | first `--evaluate-stop` → `{"decision":"block"}`; second with `stop_hook_active:true` → `{"decision":"block", reason contains "write-evidence"}`, no `systemMessage`. RED against current code (emits `systemMessage`, no `decision`) |
| edge (boundary/count) | reentrant recovery loop is bounded at the continuation cap | 9 consecutive reentrant stops → exactly 7 `decision:"block"`, then `systemMessage` containing "continuation cap reached" with no `decision`. RED today (1 block then 8 identical "stopped automatic recovery" messages) |
| edge (completion kind — different from #2) | finished recovery turn still releases silently | `stop_hook_active:true` after Edit + on-plan passing verification receipts → empty stdout, stop allowed (guards the opposite face: no trap) |
| happy (no-regression) | first-stop block path unchanged | non-reentrant stop, missing evidence → `{"decision":"block", reason truthy}`; continuation bookkeeping persisted |
| regression (sibling behavior) | vibecode keeps blocking reentrant stops / capped release keeps its visible message | existing tests at lines 142-165, 167-188, 208-261, 745-788 stay green unchanged |

Unhappy paths covered: capped release (visible `systemMessage` naming missing evidence), finished
release (silent — legitimate), vibecode blocker release (visible). Permission-denied tool calls
are unchanged (out of scope, §2).

## §5 Verification

```bash
# TASK-020 (per-task narrowed selection: target under templates/.claude/** → hooks/runtime
# path convention → tests/hooks/)
yarn vitest run tests/hooks/executionLedgerCli.test.js
diff templates/.claude/ukit/runtime/execution-ledger.mjs .claude/ukit/runtime/execution-ledger.mjs && echo "TWIN OK"

# TASK-021
yarn vitest run tests/core/packageVersion.test.js
yarn release:verify

# Wave/cycle boundary regression net (RULES.md — mandatory, both waves)
yarn test
```

Lint/typecheck: **N/A — `package.json` defines no lint or typecheck script** (verified:
scripts are start, doctor, diff, index:*, bug:triage, skill:audit, test:artifact,
test:release-core, release:verify, test, test:watch). Stated explicitly per rules; the
wave-boundary full `yarn test` is the regression net.

## §6 Acceptance

- [ ] Recovery stop (`stop_hook_active:true`) with evidence missing returns `decision:"block"`
      with an actionable reason — TASK-020 (regression test, RED first).
- [ ] Reentrant recovery loop is bounded: blocks through the cap, then a visible capped
      `systemMessage`; never an infinite block loop — TASK-020 (boundary test).
- [ ] A finished recovery turn still releases silently; vibecode and capped paths unchanged —
      TASK-020 (existing tests stay green).
- [ ] Template and installed runtime twin byte-identical (`diff` clean) — TASK-020.
- [ ] Full `yarn test` green at wave boundary — both tasks.
- [ ] Release 2.3.19: version pin test green, CHANGELOG entry above 2.3.18 naming the fix,
      WORKLOG/STATUS updated, `yarn release:verify` exit 0 — TASK-021.

## §7 Global Constraints

- No new dependencies; Node ≥ 22 ESM (`.mjs`); yarn only (never `npm run`).
- `templates/.claude/ukit/runtime/execution-ledger.mjs` and
  `.claude/ukit/runtime/execution-ledger.mjs` are ONE logical unit — byte-identical after every
  edit (root `.claude/` is gitignored; the tracked artifact is the template, the twin is the
  live mirror and must be refreshed in the main tree).
- No threshold changes (`MAX_CONTINUATIONS`, streak limits), no settings.json changes, no
  completion-gate.sh shim changes, no omp bridge changes, no CLAUDE.md prose edits.
- User-facing gate copy stays in the existing tone/prefix ("UKit completion gate: …",
  "UKit continuation cap reached …").
- Preserve LF endings and the existing code style of the touched files; no reformatting.

## Planner Report
PLANNER_MODEL: bao-opus
PLAN_REVIEW: Approved by bao-opus

## Planner Self-Audit
Checklist: 12/12 pass
Fixed during audit: nothing — validator returned `VERDICT: ok` for both TASK-020 and TASK-021 on
first run; the defect test rows were already written RED-by-construction against the current code
(row 1: current valve emits `systemMessage` without `decision`, asserted at
`executionLedgerCli.test.js:190-206`; row 2: current reentrant loop yields 1 block, not 7).
Known gaps: (1) the omp-bridge twin valve
(`templates/.omp/hooks/pre/ukit-bridge.js` ~638-653) is intentionally NOT fixed — different
harness, its own visible release channel and test; queued as advisory. (2) Latent degrade paths
(completion-gate.sh missing-runtime `exit 0`; JSON.parse crash → exit 1) are real silent-allow
shapes but not this session's defect — left untouched per the no-drive-by constraint. (3) The
user's exact ledger state lives in the other project and cannot be inspected from here; the valve
is nonetheless proven defective in shipped code and reproduces the exact reported face (gate
involved → silent release → "tiếp" resumes).

## Plan Review Log

### Round 1 — 2026-09-12 · bao-opus
Status: Approved

COMPLETENESS:
  - none — §1 Intent through §7 Global Constraints all present; mandatory `## Planner Report` footer present (PLAN.md:203-204); every §4 test row states its RED-today expectation explicitly; lint/typecheck N/A is justified with the actual script list (PLAN.md:172-175).
CONSISTENCY:
  - minor — PLAN.md:168 says the full `yarn test` net is "mandatory, both waves" but the plan never states the wave split; TASK-021 (release record naming the fix) logically depends on TASK-020 and must be wave 2. Non-blocking if the task files carry the Dependencies edge — make it explicit there.
  - File-ownership table (PLAN.md:45-48) matches §2 in-scope bullets and §5 per-task commands; cited test line ranges in §3 (167-188, 234-261) overlap consistently with §4 row 5 (142-165, 167-188, 208-261, 745-788) — no contradictions found.
CLARITY:
  - minor — PLAN.md:147 (§4 row 2, boundary test): "9 consecutive reentrant stops → exactly 7 decision:block, then capped" is loose about whether the initial non-reentrant block counts toward MAX_CONTINUATIONS. Intent (bounded blocks, then one visible capped release) is unambiguous; the executor should pin the exact sequence against real counter behavior.
  - minor — PLAN.md:39 (§2) says the test file gets "one test rewritten + one bounded-loop test added" while §4 row 3 (finished-release guard, PLAN.md:148) may also be a new test; §4 table is authoritative — treat §2's count as approximate.
SCOPE:
  - none — exact-bug-only directive respected. Every drive-by candidate (completion-gate.sh shim degrade paths, omp twin valve, permission allowlists, settings.json wiring) is explicitly evaluated and quarantined as out-of-scope/advisory (PLAN.md:50-69); §7 (PLAN.md:197-198) hard-forbids threshold/settings/shim/prose edits.
YAGNI:
  - none — approach removes the defective valve instead of adding a second reentrancy detector; rejected alternatives documented with reasons (PLAN.md:133-140); no new dependencies.

NOTES: Approved. The planner self-audit's known gaps are honestly scoped and correctly left unfixed under the no-drive-by constraint. Transparency: planner and reviewer are both bao-opus — the executor-model isolation rule does not bind at plan stage (no executor report exists yet); it will bind at TASK-020/021 review time.
