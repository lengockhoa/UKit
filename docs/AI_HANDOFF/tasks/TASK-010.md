# TASK-010 — gatewayProbe: surface HTTP error-body message in probe failures

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2/§3 (TASK-010 row, "Error-body surfacing")

## Goal

When a probe request gets a non-OK HTTP response, capture the response body's error message (live 2026-09-16 evidence: HTTP 404 + `{"error":{"message":"No active credentials for provider: anthropic",...}}` from the UNIC gateway) and surface it through `probeGateway`'s hint lines. Today doctor prints only `error=HTTP 404`, hiding the operator-actionable cause.

## Target Files

- `src/core/gatewayProbe.js` — in `runStreamingProbe` and `runNonStreamingProbe`: on `!response?.ok`, read the body text (bounded), extract `JSON.parse(...).error.message`, add additive `errorDetail` field to the failure result; in `probeGateway`, fold `errorDetail` into the matching streaming/non-streaming hint lines.
- `tests/core/gatewayProbe.test.js` — extend with the cases below (reuse `makeStreamFromChunks`/`makeSingleChunkStream`/`makeHeaders`; failure-response fakes need a `body` stream since the fix reads it).

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone. Format:

  - <ISO-8601 local timestamp> · milestone: <name> · last-green: <what passed> · files: <paths> · drift: none|<reason>
-->

- 2026-09-16T23:08:44+07:00 · milestone: red — errorDetail tests written and failing · last-green: none (RED confirmed: 3 new tests fail on missing errorDetail) · files: tests/core/gatewayProbe.test.js · drift: none
- 2026-09-16T23:11:36+07:00 · milestone: green — errorDetail surfaced + hints folded · last-green: yarn vitest run tests/core/gatewayProbe.test.js → 18/18 pass · files: tests/core/gatewayProbe.test.js, src/core/gatewayProbe.js · drift: none
- 2026-09-16T23:15:23+07:00 · milestone: verify — full suite regression-checked (failing set identical to baseline, all pre-existing worktree artifacts) · last-green: targeted verification command pass · files: tests/core/gatewayProbe.test.js, src/core/gatewayProbe.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `nonStreaming HTTP 404 + credential-flap body → errorDetail surfaces in hints` | RED before fix. GREEN: `result.nonStreaming.errorDetail === 'No active credentials for provider: anthropic'`; a non-streaming hint contains that string; `verdict === 'fail'`; `nonStreaming.error` stays `'HTTP 404'` | fake fetch: `{ ok:false, status:404, headers, body: makeSingleChunkStream(JSON.stringify({error:{message:'No active credentials for provider: anthropic',type:'invalid_request_error',code:'model_not_found'}})) }` |
| 2 | happy | `streaming 404 + JSON error body → streaming hint carries the message` | `result.streaming.errorDetail` set from the body; the streaming hint contains it; `streaming.error === 'HTTP 404'` | fake fetch: streaming request answered `{ ok:false, status:404 }` with the JSON error body |
| 3 | edge (malformed input) | `502 + non-JSON HTML body → no crash, errorDetail unset` | `errorDetail == null`, hint falls back to today's wording (`HTTP 502`), no exception escapes | fake fetch: `{ ok:false, status:502, body: makeSingleChunkStream('<html>bad gateway</html>') }` |
| 4 | edge (boundary) | `error message longer than 300 chars → errorDetail truncated to 300` | `errorDetail.length === 300` | JSON body whose `error.message` is 500 chars |
| 5 | happy (unchanged) | extend existing `healthy gateway → verdict pass` with `errorDetail` assertions | both probes `errorDetail == null`; existing `hints == []` assertion still passes | existing `makeFetchOk` helper |

## Test Files

- `tests/core/gatewayProbe.test.js` — all cases above.

## Verification Commands

```bash
yarn vitest run tests/core/gatewayProbe.test.js
```

No lint/typecheck script exists in package.json — N/A (see PLAN §5).

## Acceptance Criteria

- [ ] All §Test Cases PASS (case 1 shown RED first, paste output in Executor Report).
- [ ] `error` string format stays exactly `HTTP <status>` — no existing assertion breaks.
- [ ] `errorDetail` present only on failures with a parsable error message; success results unchanged.
- [ ] Hints mention `docs/GATEWAY.md` as before; no doctor.js edit in this task.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `probeGateway` result sub-objects gain optional `errorDetail: string|null` (streaming + nonStreaming); hint lines may contain the gateway error message. TASK-012 documents this output; nothing consumes it programmatically.

---

## Discussion

### 2026-09-16 · planner · bao-opus
Design note: `errorDetail` is additive on purpose — rewriting `error` to embed the body message would mutate a string that existing hints/tests reason about. Bounded read + 300-char cap keeps a giant HTML error page from flooding the doctor output. Do NOT touch `src/cli/commands/doctor.js` (owned by TASK-011) — the existing `error=${...}` labels plus hints already print everything once `errorDetail` exists.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này (gồm EXECUTOR_TOOL/EXECUTOR_MODEL/RED_OUTPUT + verification output).
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: -
- Status: PASS

### RED_OUTPUT (before fix — `yarn vitest run tests/core/gatewayProbe.test.js`)

```
 FAIL  tests/core/gatewayProbe.test.js > gatewayProbe > probeGateway > nonStreaming HTTP 404 + credential-flap body → errorDetail surfaces in hints
AssertionError: expected undefined to be 'No active credentials for provider: a…' // Object.is equality

- Expected:
"No active credentials for provider: anthropic"

+ Received:
undefined

 ❯ tests/core/gatewayProbe.test.js:460:47
    458|         fetchImpl,
    459|       });
    460|       expect(result.nonStreaming.errorDetail).toBe(
    |                                               ^
    461|         'No active credentials for provider: anthropic',
    462|       );

 FAIL  tests/core/gatewayProbe.test.js > gatewayProbe > probeGateway > streaming 404 + JSON error body → streaming hint carries the message
AssertionError: expected undefined to be 'streaming route blocked by upstream p…' // Object.is equality

- Expected:
"streaming route blocked by upstream policy"

+ Received:
undefined

 ❯ tests/core/gatewayProbe.test.js:502:44
    500|         fetchImpl,
    501|       });
    502|       expect(result.streaming.errorDetail).toBe('streaming route block…

 FAIL  tests/core/gatewayProbe.test.js > gatewayProbe > probeGateway > error message longer than 300 chars → errorDetail truncated to 300
TypeError: Cannot read properties of undefined (reading 'length')
 ❯ tests/core/gatewayProbe.test.js:541:46
    539|         fetchImpl,
    540|       });
    541|       expect(result.nonStreaming.errorDetail.length).toBe(300);

 Test Files  1 failed (1)
      Tests  3 failed | 15 passed (18)
```

Note: the 3 RED failures are exactly §Test Cases 1, 2, 4 (the errorDetail-producing cases). Cases 3 and 5 assert `errorDetail == null` (with `==`, deliberately loose), which `undefined` satisfies before the fix — they are post-fix guards against the fix accidentally setting errorDetail on non-JSON/success results, and behave as designed.

### Verification Output (after fix — exact §Verification Command, run inside the worktree)

```
$ yarn vitest run tests/core/gatewayProbe.test.js

 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-010

 ✓ tests/core/gatewayProbe.test.js (18 tests) 17ms

 Test Files  1 passed (1)
      Tests  18 passed (18)
   Start at  23:11:36
   Duration  231ms (transform 24ms, setup 0ms, collect 26ms, tests 17ms, environment 0ms, prepare 25ms)

Done in 0.96s.
```

Full-suite regression check (`yarn vitest run`, worktree): 1572 passed / 25 failed / 1 skipped. The 25 failures are pre-existing worktree artifacts — a stash-baseline run without this change produced the IDENTICAL failing file set (17 files, e.g. `tests/manifest/settingsHookCoverage.test.js` ENOENT on gitignored `.claude/settings.json`) and identical 25 failed count. Diff of failing sets before vs after: empty. Not caused by this task; not in scope.

### Implementation summary

- `src/core/gatewayProbe.js`: new bounded `readBodyTextBounded` (caps collected text at 4096 chars, releases reader, never throws) + `extractErrorDetail` (`JSON.parse(...).error.message`, truncated to exactly 300 chars per PLAN §3/§4 contract; returns `null` for missing/non-JSON/no-message bodies). Both `runStreamingProbe` and `runNonStreamingProbe` now set `errorDetail: await extractErrorDetail(response)` on the `!response?.ok` failure return only — success returns and all other failure paths (`no readable body`, fetch rejection) are untouched, so `error` stays exactly `HTTP <status>`. `probeGateway` folds `errorDetail` into the two `... probe failed: <error>` hint lines as ` — <errorDetail>` (omitted when null); all other hints unchanged; `docs/GATEWAY.md` references preserved; `doctor.js` untouched (TASK-011).
- `tests/core/gatewayProbe.test.js`: new `makeFetchHttpError` fake (failure responses carry a `body` stream since the fix reads it) + the 4 new §Test Cases, plus `errorDetail == null` assertions added to the existing healthy-gateway test. Reuses existing `makeSingleChunkStream`/`makeHeaders`/`buildHealthyNonStreamingBody` helpers.
- Worktree note: worktree had no `node_modules`; ran `yarn install --frozen-lockfile` inside the worktree (gitignored, untracked) so the literal `yarn vitest run` command works there. Main working tree untouched; nothing pushed.
- Milestone commits on `handoff/task-010`: `edfe2ea` (red), `606664e` (green).
- NOTE: none

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: bao-opus (config handoff.reviewer.model=unic-smart; host bound bao-opus)
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN:
  command: yarn vitest run tests/core/gatewayProbe.test.js
  result: 18 pass / 0 fail (fresh re-run in main tree). Side checks: tests/consistency/hookWatchdogCoverage.test.js 2/2; tests/cli/doctorCommand.test.js + tests/core/gatewayResilienceEnv.test.js 41/41; bash -n clean on all 21 hook templates; live .claude/ hooks + runtime .mjs byte-identical to templates.
TEST_PLAN_COVERAGE: all-followed — §Test Cases 1-5 implemented; RED_OUTPUT contains real assertion failures for cases 1/2/4; cases 3/5 (`== null` guards) honestly documented as post-fix guards, not fake RED.
FINDINGS:
  critical:
    - none
  important:
    - templates/.claude/hooks/vision-router.sh:26 — deadline default 3000 is SHORTER than the extractor child's own bounded work (execFileSync timeout 6000 at vision-router.sh:175). A legal 3-6s extraction runs to completion, then the overdue timer exits(0) at the first event-loop turn (H02: timer cannot fire during the sync exec, so it always fires right after it) and discards the analysis the cost was already paid for; slow UniC-detection awaits lose the hint mid-flight. Same violated relation the side-lane itself fixed in the lock hooks (8000 > 5000); tracked as C19 PLAN H05. Fix: default 3000 → 8000 here AND in live mirror .claude/hooks/vision-router.sh:26.
    - templates/.claude/hooks/compress-output.sh:13 — wrapper passes UKIT_HOOK_DEADLINE_MS default 3000 to output-compression.mjs, whose hook-path write runs withFileLock with the 5000ms default max wait (templates/.claude/ukit/runtime/token-utils.mjs:75, used at output-compression.mjs:1131 `appendOutputHistory`, called from hook flow at 1242/1282/1336). The watchdog can fire while the script is legally waiting for the lock or just after it acquires it — the exact hazard auto-allow-bash.sh:83-85 documents and avoids with 8000. Fix: default 3000 → 8000 here AND in live mirror .claude/hooks/compress-output.sh:13.
    - tests/consistency/hookWatchdogCoverage.test.js:59-65 — arming is asserted once per FILE, not per spawn block, so the test's stated contract ("EVERY hook that spawns node must arm… inline (heredoc / node -e)") is not enforced. Live counterexample: skill-router.sh has 3 unarmed inline blocks (lines 12, 46, 81) while the heredoc arming at 113-114 satisfies the file-level check. Fix: enforce per-block (require an INLINE_ARM+EXIT_ARM pair before each inline spawn site) or arm the 3 skill-router.sh blocks.
  minor:
    - src/core/gatewayProbe.js:109-113 — readBodyTextBounded's 4096 cap bounds loop iterations, not a single read: one oversized chunk is accumulated in full before the length re-check. Harmless on this one-shot diagnostic path; `text = text.slice(0, ERROR_BODY_MAX_CHARS)` after append if the bound is meant to be hard.
    - src/core/gatewayProbe.js / tests/core/gatewayProbe.test.js — no trailing newline at EOF.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: TASK-010's own diff is clean and approvable on its own — scoped exactly to §Target Files, error string format untouched, errorDetail additive on failure paths only, doctor.js untouched. All three blocking findings are in the unassigned watchdog side-lane (checkpoint commit faf5bda), each a surgical fix; re-review after fix is trivial.
## Executor Report (fix round 1)

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: -
- Status: PASS

### RED_OUTPUT (strengthened test before any fix — `yarn vitest run tests/consistency/hookWatchdogCoverage.test.js`, worktree)

```
 FAIL  tests/consistency/hookWatchdogCoverage.test.js > hook watchdog coverage (orphan-leak class, 2.4.1 follow-up) > arms the self-deadline watchdog in every shipped node-spawning hook
AssertionError: every inline node block must arm the wall-clock watchdog INSIDE its own block (const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || <ms>; setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref()) — unarmed blocks:
templates/skill-router.sh:12 (node -e)
templates/skill-router.sh:46 (node -e)
templates/skill-router.sh:81 (node -e): expected [ …(3) ] to deeply equal []

- Expected
+ Received

- Array []
+ Array [
+   "templates/skill-router.sh:12 (node -e)",
+   "templates/skill-router.sh:46 (node -e)",
+   "templates/skill-router.sh:81 (node -e)",
+ ]

 ❯ scanHooksDir tests/consistency/hookWatchdogCoverage.test.js:116:7

 Test Files  1 failed (1)
      Tests  1 failed | 1 passed (2)
```

RED is exactly the 3 predicted skill-router.sh `node -e` blocks — no other unarmed inline block and no unarmed `node "$SCRIPT"`/`"$SCRIPT_PATH"` wrapper spawn exists anywhere in the covered set (inventoried all 21 hooks before writing the check).

### Verification Output (after fixes, worktree)

```
$ yarn vitest run tests/consistency/hookWatchdogCoverage.test.js
 ✓ tests/consistency/hookWatchdogCoverage.test.js (2 tests) 6ms
 Test Files  1 passed (1)
      Tests  2 passed (2)

$ yarn vitest run tests/core/gatewayProbe.test.js        (TASK-010 §Verification Command)
 ✓ tests/core/gatewayProbe.test.js (18 tests)
 Test Files  1 passed (1)
      Tests  18 passed (18)

$ bash -n skill-router.sh && bash -n vision-router.sh && bash -n compress-output.sh
bash -n: all 3 clean

$ node /tmp/check-sr-blocks.mjs templates/.claude/hooks/skill-router.sh
PASS b1 plain prompt: exit=0 stdout="0"        PASS b1 task-notification: exit=0 stdout="1"
PASS b2 worktree path: exit=0                  PASS b2 normal path: exit=1
PASS b3 agent payload: exit=0                  PASS b3 plain payload: exit=1
PASS b1/b2/b3 watchdog arm present in body
ALL BLOCK CHECKS PASS   (9/9 — each modified `node -e` block executed with real payloads, verdicts unchanged)
```

### Implementation summary

- `templates/.claude/hooks/vision-router.sh:26` — inline watchdog default `3000` → `8000`, now exceeding the extractor child's bounded `execFileSync` timeout (6000 ms at vision-router.sh:175). Header's "8s budget" comment stays accurate.
- `templates/.claude/hooks/compress-output.sh:13` — wrapper env default `${UKIT_HOOK_DEADLINE_MS:-3000}` → `:-8000`, now exceeding output-compression.mjs's 5000 ms `withFileLock` wait. No other deadline touched.
- `tests/consistency/hookWatchdogCoverage.test.js` — strengthened from per-FILE to per-BLOCK: new `extractInlineBlocks` parses every `node -e '<js>'` body (exact `[^']*`, which itself relies on/encodes the no-apostrophe bash rule) and every `node <<'TAG'` heredoc body, requiring an INLINE_ARM + EXIT_ARM pair inside EACH block; new `wrapperSpawnSites` requires `UKIT_HOOK_DEADLINE_MS=` on EACH `node "$SCRIPT"`/`node "${SCRIPT}"`/`$SCRIPT_PATH` spawn line; aggregated failure lists name every offending `file:line`. Covered set unchanged in mechanism — `scanHooksDir` already scans every `.sh` in `templates/.claude/hooks` including skill-router.sh; per-block strength is what catches it.
- `templates/.claude/hooks/skill-router.sh` — watchdog arm added inside all 3 previously bare `node -e` blocks (openers at lines 12/49/87 post-edit): `const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || 3000; setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();` — double quotes inside the single-quoted shell strings, zero apostrophes (critical quoting rule); default 3000 matches the file's existing heredoc arm. Functional execution of all 3 blocks with real payloads confirms verdicts unchanged.
- Live gitignored mirrors untouched (orchestrator mirrors after copy-back); worktree has no `.claude/hooks`, so the live-identical test skips here. Main tree untouched; nothing pushed.
- Milestone commits on `handoff/task-010`: `c114a03` (red), `0e682fc` (green).
- NOTE: residual gap flagged, deliberately out of scope — skill-router.sh:3021 spawns `node "$THRESHOLD_SCRIPT"` (compact-threshold.mjs) with no UKIT_HOOK_DEADLINE_MS and no self-arm in that script; variable name is outside the named `$SCRIPT`/`$SCRIPT_PATH` per-block scope, and fixing it would touch a runtime module beyond this round's findings. Needs a planner/reviewer decision.

## Reviewer Verdict (fix round 1 re-review)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: bao-opus (config handoff.reviewer.model=unic-smart; host bound bao-opus)
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN:
  command: yarn vitest run tests/consistency/hookWatchdogCoverage.test.js tests/core/gatewayProbe.test.js
  result: 20 pass / 0 fail (fresh, main tree: 2/2 consistency incl. live-mirror parity assertion; 18/18 gatewayProbe). Side checks: cmp byte-identical for live .claude/hooks/{vision-router,compress-output,skill-router}.sh vs templates; bash -n clean on all 3.
TEST_PLAN_COVERAGE: all-followed — all 3 round-1 blocking findings fixed exactly as prescribed: (1) templates/.claude/hooks/vision-router.sh:26 inline deadline 3000→8000, clearing the extractor's execFileSync timeout 6000 (vision-router.sh:175); (2) templates/.claude/hooks/compress-output.sh:13 env deadline 3000→8000, clearing output-compression.mjs's LOCK_MAX_WAIT_MS 5000 (token-utils.mjs:75); (3) hookWatchdogCoverage.test.js now enforces per-inline-block (INLINE_ARM+EXIT_ARM inside each node -e/heredoc body via extractInlineBlocks) and per-wrapper-spawn-line UKIT_HOOK_DEADLINE_MS, and skill-router.sh's 3 formerly bare node -e blocks are armed (lines 14-15, 51-52, 89-90; heredoc 122-123). Executor RED_OUTPUT lists exactly the 3 predicted blocks with the new assertion's message format — authentic RED.
FINDINGS:
  critical: none
  important: none
  minor:
    - templates/.claude/hooks/skill-router.sh:3021 — companion to RESIDUAL: `node "$THRESHOLD_SCRIPT"` is invisible to the test's WRAPPER_SPAWN regex (matches only $SCRIPT/$SCRIPT_PATH), so a future bare regression at this exact site would pass the test. C19 owner should widen WRAPPER_SPAWN to arbitrary `node "$VAR"` targets or arm this line when picking up TASK-030.
    - carried from round 1, unchanged, non-blocking: src/core/gatewayProbe.js:109-113 accumulates one oversized chunk before the cap re-check; src/core/gatewayProbe.js and tests/core/gatewayProbe.test.js lack trailing EOF newline.
RESIDUAL: deferred-to-C19 — skill-router.sh:3021 spawns `node "$THRESHOLD_SCRIPT"` (compact-threshold.mjs) with no deadline env and no self-arm, but exposure is bounded: fires once per user prompt only (tool payloads skipped by the tool_name case guard at :3019), and that script's only blocking primitives are withFileLock waits bounded at 5000ms fail-open (token-utils.mjs:75/182) inside advisory-only try/catch — no network, no nested exec, no concrete hang mechanism identified. TASK-014/015 own hook-boundary deadlines and TASK-030 owns skill-router. Real risk does not justify re-opening this round; noted for C19 planning.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Commit ba90a5b fixes all three round-1 blocking findings surgically with no unrelated changes; TASK-010 handoff gate passes. The residual is real but low-frequency, bounded, and owned by planned C19 tasks — flagged above so TASK-030's planner sees the test-visibility gap, not just the unarmed spawn.
