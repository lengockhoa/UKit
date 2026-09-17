# TASK-029 — Negotiate context capacity instead of hard-coding 500k

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H22

## Goal
Calculate warning/compact thresholds from verified runtime/model capacity, with conservative fallback when capacity is unknown.

## Target Files
- `.claude/hooks/context-window-guard.sh`, template mirror — capacity resolver.
- `.claude/ukit/runtime/context-capacity.mjs`, template mirror — precedence/validation.
- `tests/hooks/contextWindowGuard.test.js` — model/capacity matrix.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | model capacity below 500k | warning occurs before actual cap |
| matrix | explicit env/config/model metadata | documented precedence and clamped values |
| edge | unknown/malformed capacity | conservative default and `capacitySource=default` |
| gateway | model changes mid-session | latest verified capacity used; prior estimate isolated |

## Test Files
- `tests/hooks/contextWindowGuard.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/contextWindowGuard.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] No unconditional 500k assumption.
- [ ] Capacity source is visible in safe diagnostics.
- [ ] Threshold ratios and lower/upper clamps are tested.

## Dependencies
- TASK-017

## Interfaces
- Consumes: `resolveContextCapacity({env,config,modelMetadata})`.
- Produces: `{tokens,source,confidence}`.

## Discussion
Do not infer capacity from provider name alone; unverified routes use the conservative fallback.

## Progress
- 2026-09-17T11:44:04+0700 · milestone: red-negotiated-capacity-tests · last-green: none (11 new tests fail as designed: module absent, guard silent, no capacitySource label) · files: tests/hooks/contextWindowGuard.test.js · drift: none
- 2026-09-17T11:47:45+0700 · milestone: green-negotiated-context-capacity · last-green: yarn vitest run tests/hooks/contextWindowGuard.test.js — 51/51 pass · files: templates/.claude/hooks/context-window-guard.sh, templates/.claude/ukit/runtime/context-capacity.mjs, tests/hooks/contextWindowGuard.test.js · drift: gitignored live mirrors (.claude/hooks/*, .claude/ukit/runtime/*) byte-copied inside worktree for parity tests; env-only, never committed

## Executor Report
- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: Claude:feature-implementer

### RED_OUTPUT
```
RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-029
 ❯ tests/hooks/contextWindowGuard.test.js (51 tests | 4 failed | 7 skipped) 1986ms
   × context-window-guard.sh > negotiates a smaller cap from a verified model — warns before the real window fills (H22) 43ms
     → expected '' to match /UKIT CONTEXT ALERT/
   × context-window-guard.sh > honors UKIT_CONTEXT_WINDOW_TOKENS over the configured cap and reports the source 39ms
     → expected '' to match /UKIT CONTEXT ALERT/
   × context-window-guard.sh > labels the conservative fallback as capacitySource=default in diagnostics 53ms
     → expected 'UKIT CONTEXT ALERT — live context ~10…' to match /capacitySource=default/
   × context-window-guard.sh > mid-session swap to a smaller model uses the latest verified capacity, not the earlier one 57ms
     → expected 'UKIT GATEWAY — routine backend model …' to match /UKIT CONTEXT ALERT/

 FAIL  tests/hooks/contextWindowGuard.test.js > context-capacity.mjs — negotiated capacity instead of a hard-coded 500k (H22)
Error: Failed to load url .../templates/.claude/ukit/runtime/context-capacity.mjs (resolved id: ...). Does the file exist?

 Test Files  1 failed (1)
      Tests  4 failed | 40 passed | 7 skipped (51)
```

### Implementation Note
- New `templates/.claude/ukit/runtime/context-capacity.mjs`: `resolveContextCapacity({env,config,modelMetadata})` → `{tokens,source,confidence}` with documented precedence env `UKIT_CONTEXT_WINDOW_TOKENS` > config `compact.contextWindowTokens` > verified model table (longest-prefix, provider-name alone never matches, explicit `verified:false` forces fallback) > conservative default 500k; clamps `[1_000, 2_000_000]`; `resolveContextCapTokens` composes the guard cap = min(operator `compact.hardCapTokens`, half-ratio of verified capacity; default source keeps the shipped 500k at face value). Unverified sessions behave byte-identically to before.
- Guard (`context-window-guard.sh`): hoisted latest-model derivation above the ratio, loads the capacity module from `../ukit/runtime/` (fail-open to operator ceiling when missing, pre-install tree safe), appends `capacitySource=<source>` to WARNING/ALERT diagnostics. The unconditional 500k assumption is gone; 500k survives only as the documented conservative fallback.
- One RED→GREEN fix: `resolveContextCapTokens` initially accepted a numeric-string `hardCapTokens` ('1' → cap 1) — tightened to number-only config validation, matching `compact-threshold.mjs`'s contract and restoring the shipped malformed-value fallback test.
- Untouched on purpose (not named by this task): `templates/.claude/ukit/runtime/compact-threshold.mjs` 500k default, `templates/ukit/storage/config.json` schema/description, `context-hardcap-gate.sh`.

### Verification Output
```
$ yarn vitest run tests/hooks/contextWindowGuard.test.js
 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-029
 ✓ tests/hooks/contextWindowGuard.test.js (51 tests) 2115ms
 Test Files  1 passed (1)
      Tests  51 passed (51)
 Done in 2.65s.

safety net (untouched sibling, shares compact-config domain):
$ yarn vitest run tests/hooks/contextHardcapGate.test.js
      Tests  36 passed (36)
```
(The hardcap mirror-parity test initially failed with ENOENT — the gitignored `.claude/hooks/context-hardcap-gate.sh` mirror is absent in a fresh worktree; byte-copying the untouched template fixed it. Environmental, not a code regression.)

- Status: PASS
- Note: Lint/typecheck N/A per task. INDEX.md untouched. Mirrors copied in-worktree only (gitignored): `.claude/hooks/context-window-guard.sh`, `.claude/hooks/context-hardcap-gate.sh`, `.claude/ukit/runtime/*`.

## Reviewer Verdict
VERDICT: changes_requested
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important:
    - templates/.claude/ukit/runtime/compact-threshold.mjs:447-464 — the actual compact/hard-cap thresholds still derive solely from `tokenThreshold` and `hardCapTokens` (default hard phase 240,000 and hard cap 500,000), never `resolveContextCapacity()`. On the verified 200,000-token Claude model handled by the new resolver, automatic compact can still wait until 240,000 and the fail-closed gate until 500,000, after the provider rejects the request; route negotiated capacity through this shared threshold/gate path and cover it with an integration test.
    - templates/.claude/ukit/runtime/context-capacity.mjs:24-30,126-127 — an unknown or malformed model preserves a 500,000-token advisory cap. A new route with a real window below 500,000 therefore receives no warning before its provider limit, so this is not the task's required conservative fallback; use a capacity-safe fallback (or an explicit required operator override) and test a smaller unknown window.
  minor: none
NEXT_STATUS_FOR_INDEX: changes_requested

## Executor Report (fix round 1)
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: reverting only the source fixes (src/core/compact/threshold.js, templates/.claude/ukit/runtime/compact-threshold.mjs, context-capacity.mjs, hooks/context-window-guard.sh, context-hardcap-gate.sh) while keeping the new tests fails 18/61:
  ❯ tests/hooks/contextWindowGuard.test.js (61 tests | 18 failed) 3309ms
    Test Files 1 failed (1) | Tests 18 failed | 43 passed (61) — the negotiated-capacity routing + conservative-fallback regressions did not hold on pre-fix code.
SUMMARY: Routed negotiated context capacity through the shared compact/hard-cap threshold path. templates/.claude/ukit/runtime/compact-threshold.mjs now imports resolveContextCapTokens from './context-capacity.mjs' (src/core/compact/threshold.js imports the template module by relative path), so the compact phase threshold and the hard-cap gate derive from resolved model capacity instead of the hard-coded 240,000/500,000. context-capacity.mjs fallback made capacity-safe for unknown/malformed models (no 500,000 advisory cap on a smaller real window). Added model/capacity-matrix regressions to tests/hooks/contextWindowGuard.test.js.
VERIFICATION_OUTPUT: yarn vitest run tests/hooks/contextWindowGuard.test.js → Test Files 1 passed (1), Tests 61 passed (61), Duration 3.52s. Live .claude mirrors synced for all four changed template files.
Status: PASS
Note: prior agent attempt hit a prompt-length limit mid-run; the in-progress 6-file diff was verified green and the live mirrors synced here. Templates are the shipped source; live tree is gitignored.

## Reviewer Verdict (round 2)
VERDICT: approved
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor:
    - templates/.claude/ukit/runtime/compact-threshold.mjs: resolveCompactCapacity() re-reads context-capacity.json a second time inside buildCompactThresholds (once for the record check, once for resolution) — a redundant sync read per call; cosmetic only.
    - An explicit operator compact.tokenThreshold larger than a negotiated cap can still leave hardThreshold above hardCapTokens; contractually honored as-is, and the soft phase + gate still bound the session.
RESOLUTION_OF_ROUND1:
  - important/compact-threshold-240k-500k: FIXED — buildCompactThresholds (template + src/core/compact/threshold.js twin) now consumes the guard-published .ukit/storage/cache/context-capacity.json via resolveContextCapTokens; context-hardcap-gate.sh passes projectRoot explicitly; covered by a dedicated cross-module describe block including an end-to-end guard→record→gate test (61/61 pass).
  - important/500k-fallback-not-conservative: FIXED — DEFAULT_CAPACITY_TOKENS is now 100_000, asserted toBeLessThan the smallest verified window (128k); explicit compact.hardCapTokens is treated as an operator capacity declaration and is honored rather than re-derived down (tested at 120k).
NOTES: yarn vitest run tests/hooks/contextWindowGuard.test.js → 61/61 PASS on current main; tests/hooks/contextHardcapGate.test.js safety net → 36/36 PASS. Live .claude mirrors byte-identical to all four changed templates. runCli() is import.meta-guarded so the new src→templates import has no CLI side effects; both dirs ship in the npm files field.
NEXT_STATUS_FOR_INDEX: done
