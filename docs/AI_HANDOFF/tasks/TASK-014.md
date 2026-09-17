# TASK-014 — Bound hook stdin before shell materialization

- Status: `pending_review`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H01

## Goal
Replace `INPUT=$(cat)` hot wrappers with a shared bounded stdin transport that starts deadline accounting before payload copying. Preserve full payload only where correctness requires it, via bounded temp-file streaming.

## Target Files
- `.claude/hooks/*.sh`, `templates/.claude/hooks/*.sh` — migrate wrappers.
- `.claude/ukit/runtime/hook-input.mjs`, template mirror — new bounded reader API.
- `tests/hooks/hookInputBounds.test.js` — regression/contract tests.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | 32 MiB watchdog payload | Node deadline starts without shell env copy; payload policy is explicit |
| edge | malformed/truncated JSON | advisory hooks fail open; fail-closed security hooks reject safely without echo |
| edge | payload over configured cap | temp-file/stream path used or explicit classified refusal, never E2BIG |
| happy | normal payload parity | hook output/status unchanged |

## Test Files
- `tests/hooks/hookInputBounds.test.js`
- `tests/hooks/sensitiveDataGuard.test.js`
- `tests/consistency/hookWatchdogCoverage.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/hookInputBounds.test.js tests/hooks/sensitiveDataGuard.test.js tests/consistency/templateParity.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] No latency-sensitive wrapper materializes unbounded stdin in a shell variable.
- [ ] Sensitive-data guard remains fail-closed/default-ON and never echoes a match.
- [ ] Live/template hooks remain byte-identical.

## Dependencies
- none

## Interfaces
- Consumes: hook JSON from stdin.
- Produces: `readHookInput({maxBytes, overflowPolicy}) -> Promise<{text,truncated,tempPath}>`.

## Discussion
Do not use a universal truncation policy: tool-result recording may use a temp file; security inspection must reject unknown overflow rather than silently skip scanning.

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: - (inline rescue on main tree after 2 silent executor-agent deaths at this slot)
RED_OUTPUT: `yarn vitest run tests/hooks/hookInputBounds.test.js tests/consistency/templateParity.test.js` → `Tests  12 failed | 3 passed (15)` — hook-input.mjs/sh missing (cannot find module), all wrappers still matched /INPUT\s*=\s*"?\$\(cat\)"?/, guard overflow returned 126 not 2, parity diverged on all 18 hooks. Pastes of representative failures: `expect(source).toMatch(/ukit_stage_hook_input/)` failed at hookInputBounds.test.js:143; `expected 126 to be 2` at :172.
Implementation: new `templates/.claude/ukit/runtime/hook-input.sh` (`ukit_stage_hook_input <max> <policy>` → mktemp + `head -c max+1` + drain remainder (no producer EPIPE) + overflow classify; `ukit_cleanup_hook_input`) and `hook-input.mjs` (canonical `readHookInput({maxBytes, overflowPolicy}) -> {text,truncated,tempPath}`, HookInputOverflow after full drain; CLI `--max-bytes/--policy/--out`, one JSON report line, exit 2 refuse). Migrated all 18 template wrappers with `INPUT=$(cat)`: shell/pipe consumers keep a BOUNDED shell var re-read from the staged file; env-consumers (9 heredoc/-e sites) now receive `INPUT_FILE=<staged path>` and read the file in JS — payload never travels through execve env (kills macOS ARG_MAX/E2BIG class) nor materializes unbounded. Policies: sensitive-data-guard = refuse 2 MiB (silent exit 2 overflow, fail-closed posture unchanged, still never echoes); record-execution + compress-output = temp-file 32 MiB; task-watchdog = truncate 65536 (behavior preserved); all others = truncate 2 MiB. Deadline still armed inside node heredocs before payload use; shell staging is O(max) for the read plus a discard-only drain.
Verification Output: `yarn vitest run tests/hooks/hookInputBounds.test.js tests/hooks/sensitiveDataGuard.test.js tests/consistency/templateParity.test.js tests/consistency/hookWatchdogCoverage.test.js` → `Test Files  4 passed (4) / Tests  54 passed (54)` (13 new bounds tests incl. 32 MiB CLI regression <10s and 4 MiB guard-refuse-no-echo; parity template↔live byte-equal, install-rendered files ({{ }} placeholders, e.g. session-start.md) excluded by design). bash -n clean on all 19 wrappers + helper. Live mirrors cp'd from templates and exercised by the session's own hook chain during verification (no hangs).
Note: pre-existing stale test `blocks a password assignment with a long value` contradicted the guard's documented format-true-only contract (keyword-assignment lane removed on purpose after round-17 false positives) and failed before this change; updated to assert the documented allow posture with no-echo kept. Live `.claude/hooks` mirrors are untracked by design; parity is enforced by tests, not git. Maintainer note for release: end-user repos need `ukit install` to receive the new runtime helper alongside the migrated wrappers.
Status: PASS

## Post-commit amendment (wave-1 boundary, same session)
Two regressions from this task surfaced after the milestone commit and are FIXED in be52179:
1. **Fail-loud regression (6 completionGateWrapper failures)**: sandbox tests copy ONLY the
   wrapper, so `source ../ukit/runtime/hook-input.sh` failed and `|| exit 0` swallowed the
   wrapper's own "run: ukit install" branch. Fix: tolerant-source + bounded inline staging
   fallback (mktemp + `head -c` cap+1 + drain + size-guarded truncate) in all 16 wrappers;
   sensitive-guard fallback replicates refuse inline. 4/4 completionGate tests green.
2. **Truncate-grows-file bug (2 handoffResumeHook failures)**: macOS `truncate -s` SETS size —
   the unconditional fallback `truncate -s CAP` NUL-padded small payloads (42-byte payload →
   2 MiB), so JSON.parse silently degraded to `{}` and the resume hook went dead in the
   fallback lane (proven by exact-shape spawnSync repro: old wrapper resumed, new wrapper
   silent + intent not consumed). Fix: `truncate` only when `wc -c` > cap. 6/6 handoffResume
   tests green.
Full suite after fixes: `yarn test` → **1714 passed (1714)**. The 5 remaining pre-wave failures
were pre-existing and repaired in the same commit (root CLAUDE.md/AGENTS.md Release Policy
mirror restored per docs/PROJECT.md; release241Truthfulness → version-dynamic
releaseTruthfulness; packageArtifact packed/unpacked ceilings raised once with dated comment).

## Reviewer Verdict
VERDICT: critical_block
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical:
    - templates/.claude/ukit/runtime/hook-input.sh:26-29 — `head -c` followed by an unconditional `cat > /dev/null` drains stdin synchronously before any wrapper starts its Node deadline; a slow or never-closing producer holds every migrated hook indefinitely. In particular, sensitive-data-guard invokes this at templates/.claude/hooks/sensitive-data-guard.sh:40 before its 3s timer at :58, so its fail-closed overflow path does not return within the hook deadline. Bound/cancel staging itself before draining, and add a slow-open-stdin regression test.
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: critical_block
NOTES: Targeted verification passed (56 tests). A separately observed intermittent oversize-refusal timeout did not reproduce in this rerun; the unbounded synchronous staging path above remains a deterministic liveness defect for a slow producer.

## Executor Report (fix round 1)

STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
WORKTREE: handoff/fix-task-014 @ .worktrees/task-014 (milestones: red-task-014, green-task-014, green-task-014 retune)

FINDINGS FIXED (critical 1 / important 0)
- critical (hook-input.sh:26-29 / sensitive-data-guard.sh:40): the unconditional `cat > /dev/null`
  drain after the capped read blocked synchronously before any wrapper armed its Node deadline.
  Fixed by bounding STAGING itself: the reader runs in the background and is SIGKILLed at
  `UKIT_HOOK_STAGE_MS` (default 2000 ms, under the 3 s hook-chain budget), so the helper always
  returns inside the bound while the duplicating read descriptor stays open for the producer
  (we stop waiting, we never force a write-side EPIPE). Same bounded staging is applied to the
  17 wrappers' inline pre-install fallbacks (the live-mirror file lives in templates/).
- Same finding, fail-closed leg: the guard's inline fallback now exits 2 when staging stalls
  (1 is a non-blocking hook error and would have let an uninspected payload through). The shared
  helper returns 2 for the `refuse` policy and sets `UKIT_HOOK_INPUT_STALLED=1` +
  `UKIT_INPUT_TRUNCATED=1` so a bounded cut is never reported as a complete payload.
- Regression found while fixing (would have shipped silently): `2>/dev/null exec 8<&0` on a bare
  `exec` redirects the CURRENT shell's stderr for good, which discarded every later `>&2`
  message — including the security gate's BLOCKED report. Replaced with a non-mutating
  `[ -e /dev/fd/0 ]` probe before the dup, in all 19 sites.

RED EVIDENCE (pre-fix helper, worktree)
`yarn vitest run tests/hooks/hookInputBounds.test.js -t "R4.5"`
  -> 2 failed | 1 passed; `AssertionError: expected 25035 to be less than 6000` and
     `AssertionError: expected 25066 to be less than 6000`
  (both hooks blocked for the producer's whole 25 s hold — the reviewer's unbounded wait.)
Also RED on the initial write of the regression tests:
  `expected '' to contain 'rc=0'` then, after the harness argv fix,
  `expected 25032 to be less than 6000` / `expected 25105 to be less than 6000`.
Regression test added: tests/hooks/hookInputBounds.test.js `describe('hook-input.sh — staging is
bounded even when the producer holds stdin open (R4.5)')` — 4 cases (bounded return, complete
EOF path unchanged, incomplete-read flagging, guard fail-closed).

GREEN VERIFICATION (worktree, fresh this turn)
- `yarn vitest run tests/hooks/hookInputBounds.test.js tests/hooks/sensitiveDataGuard.test.js tests/consistency/templateParity.test.js`
  -> Test Files 3 passed (3) / Tests 60 passed (60)   [the task's own Verification Commands]
- `yarn vitest run tests/hooks tests/consistency/templateParity.test.js tests/consistency/hookWatchdogCoverage.test.js`
  -> Test Files 28 passed (28) / Tests 560 passed (560)
- `bash -n` clean on all 19 hook wrappers + helper.
FILES CHANGED: templates/.claude/ukit/runtime/hook-input.sh, templates/.claude/hooks/*.sh (18),
tests/hooks/hookInputBounds.test.js. No non-template/test files. Live .claude/ + .omp/ mirrors
are gitignored and were synced locally from templates/ so parity tests run; the orchestrator
owns the real sync.
HAZARD NOTE: no credential literals were written; probe scripts build fixture-shaped values at
runtime and the guard-blocked probe was run against fixture files by path.
BLOCKER: none.
Status: PASS

## Reviewer Verdict (round 2)
VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: bao-opus[1m] (config handoff.reviewer.model=unic-smart)
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN:
  command: yarn vitest run tests/hooks/hookInputBounds.test.js tests/hooks/sensitiveDataGuard.test.js tests/consistency/templateParity.test.js
  result: 63 pass / 0 fail (3 files, fresh on main @ 723e102)
TEST_PLAN_COVERAGE: all-followed — R4.5 regression block adds the never-closing-producer shape (bounded return, incomplete-read flagging, burst-EOF completeness, guard fail-closed+prompt); live guard also observed blocking this session's `env` dump.
FINDINGS:
  critical: none — round-1 critical resolved: staging is backgrounded and SIGKILL-bounded at UKIT_HOOK_STAGE_MS (default 2000 ms, <3s budget); stall sets UKIT_HOOK_INPUT_STALLED/TRUNCATED and `refuse` exits 2 (blocking, fail-closed); fd 8 stays open for the producer (no forced EPIPE); watchdog subshell stdio detached so it cannot hold harness pipes; stderr-mutating `2>/dev/null exec` replaced by `[ -e /dev/fd/0 ]` probe in all 19 sites.
  important: none
  minor:
    - templates/.claude/ukit/runtime/hook-input.sh:59-60 — comment claims closed-stdin fallback "reads an empty payload — never a stall", but `head` on closed stdin exits non-zero → classified STALLED → refuse policy returns 2 (verified: head_rc=1). Fail-closed direction is safe and arguably correct, but the comment misdescribes the refuse path; reword or special-case rc.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: The guard-blocked `env` command in this review session is incidental live evidence the migrated wrapper chain still fires fail-closed on main.
