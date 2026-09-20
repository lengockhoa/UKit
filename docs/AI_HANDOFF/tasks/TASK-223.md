# TASK-223 — PreToolUse "ask" decision never reaches the human (exit-2 vs stdout contract) (HK-401)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` (new C31 group)
- Spec references: hook §8 announcement contract (SPEC §8), BUG-C21 series
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Fix the recurring "PreToolUse … hook error" noise and the "đứng luôn"
(no visible way forward) symptom: several fail-closed hooks print a
`permissionDecision:"ask"` structured decision on stdout AND `exit 2`.
Under Claude Code, a non-zero exit means **stdout is discarded** — the
`ask` is dead text, the call is unconditionally blocked, and the UI shows
a bare hook error with no human-approval path. Under the omp chain the
bridge *does* parse stdout on `code === 2`, so the same bytes work there.
One emit shape, two opposite semantics — currently tuned only for omp.

## Root cause (verified 2026-09-19)

- `emit sites` (all emit `ask` JSON on stdout + `exit 2`):
  - `.claude/ukit/runtime/hook-input.sh` → `ukit_emit_input_degraded failclosed`
  - `.claude/hooks/block-dangerous.sh` → `emit_dangerous_decision` (2 call sites) + inline-fallback degraded emit
  - `.claude/hooks/context-hardcap-gate.sh` (~line 83)
  - `.claude/hooks/protect-files.sh` (~lines 55, 115)
- Telemetry proof of frequency: `.ukit/storage/cache/hook-latency/*.jsonl` shows
  `block-dangerous.sh` = 845 `exit-code` rows, `protect-files.sh` = 252,
  `sensitive-data-guard.sh` = 212 (vs ~2-3k `ok`) — i.e. these blocks fire
  constantly and EVERY one renders as a "hook error".
- omp semantics (must keep): `templates/.omp/hooks/pre/ukit-bridge.js`
  `translateExecResult` parses `hookSpecificOutput` **only when `code === 2`**;
  `code === 0` short-circuits to `{block:false}` — so "emit JSON + exit 0"
  would turn every gate fail-open under omp. Do NOT change the exit code
  globally.
- Claude Code semantics: exit 2 = blocking error, stderr → model, stdout
  ignored. `permissionDecision:"ask"` is honored only on exit 0.
- Secondary noise: `stale-spec-guard.sh` and `skill-router.sh` worktree/sidechain
  pre-checks `exit 1` on their internal deadline → non-blocking "hook error"
  banner whenever the pre-check is slow (minor, same fix family).
- Related stall channel: `sensitive-data-guard.sh` on `UserPromptSubmit` exits 2
  → the user's prompt is discarded entirely; on a false positive the session
  appears frozen because every send dies. Verify false-positive rate during fix.

## Fix plan (clean)

1. Add a harness discriminator: `hook-chain-runner.mjs` already controls the
   child env — export `UKIT_HOOK_CHAIN_RUNNER=1` for chain-spawned hooks.
   Direct Claude Code invocations have no marker.
2. Centralize the decision emit in `hook-input.sh`:
   `ukit_emit_permission_decision <ask|deny> <reason>` that prints the JSON
   and exits with `0` when `UKIT_HOOK_CHAIN_RUNNER` is unset (Claude Code —
   `ask` actually prompts the human), `2` when set (omp bridge unchanged).
3. Migrate all `emit_dangerous_decision` / failclosed-degraded / protect-files /
   context-hardcap-gate emit sites to the helper; delete duplicated JSON lines.
4. Verify `ask` behavior under `permissions.defaultMode: bypassPermissions`
   (this repo's setting). **Decision gate (explicit, blocking):** run the
   live probe first and record the verdict in Progress before choosing the
   emit shape — if the probe shows `ask` is dead (auto-approved) under
   bypassPermissions, the locked fallback is `deny` + exit 0 for
   destructive-command refusals (proper "denied" surface instead of
   "hook error", still fail-closed); `ask` is kept only for the
   staging-degraded paths. If the probe shows `ask` still prompts, keep
   `ask` + exit 0. The probe verdict is an acceptance input, not an
   informal side-check.
5. Mirror all changes into `templates/.claude/hooks/*` +
   `templates/.claude/ukit/runtime/hook-input.sh` +
   `templates/.claude/ukit/runtime/hook-chain-runner.mjs` (mirror parity test).
6. stderr stays as-is (model needs the block reason on every path).

## Target Files

- `.claude/ukit/runtime/hook-input.sh` — new emit helper
- `.claude/ukit/runtime/hook-chain-runner.mjs` — `UKIT_HOOK_CHAIN_RUNNER=1` in child env
- `.claude/hooks/block-dangerous.sh`, `protect-files.sh`, `context-hardcap-gate.sh`, `sensitive-data-guard.sh` (staging-degraded path only) — migrate emit sites
- `templates/.claude/...` mirrors of all of the above
- `tests/hooks/` — extend/NEW: decision-shape + exit-code matrix per harness

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | direct emit (no marker) | `ask` JSON on stdout, exit 0 | bash harness, marker unset |
| 2 | unit | chain emit (marker set) | `ask` JSON on stdout, exit 2 | `UKIT_HOOK_CHAIN_RUNNER=1` |
| 3 | e2e | block-dangerous `rm -rf /x` under Claude shape | stdout parses as `ask`/`deny` JSON; exit code per matrix | simulated PreToolUse payload |
| 4 | e2e | same payload under omp bridge | verdict `ask:true`, chain unbroken for later hooks | bridge translateExecResult |
| 5 | edge | degraded staging (truncated payload) | emit helper path exits per matrix; stderr keeps BLOCKED reason | truncated stdin fixture |
| 6 | edge | bypassPermissions probe (decision gate) | verdict recorded in Progress BEFORE emit-shape choice; ask dead → `deny`+exit 0 fallback per plan step 4 | live/manual probe |

## Test Files

- `tests/hooks/permissionDecisionEmit.test.mjs` — NEW: emit-helper exit/stdout
  matrix (cases 1-2, 5) + block-dangerous e2e under both harness shapes (3-4).
- Existing `tests/hooks/` suites re-run as regression net.

## Verification Commands

```bash
yarn test tests/hooks/
yarn test tests/consistency/cliAndMirrorSafety.test.js tests/integration/packageArtifact.test.js
diff -q .claude/ukit/runtime/hook-input.sh templates/.claude/ukit/runtime/hook-input.sh
diff -q .claude/ukit/runtime/hook-chain-runner.mjs templates/.claude/ukit/runtime/hook-chain-runner.mjs
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED → GREEN evidence).
- [ ] `ask` produces a real human prompt under direct Claude Code (exit 0);
  omp bridge verdict unchanged (exit 2 path).
- [ ] bypassPermissions probe verdict recorded in Progress; if `ask` is dead
  under bypassPermissions, destructive-command refusals emit `deny` + exit 0.
- [ ] All listed emit sites migrated to `ukit_emit_permission_decision`;
  no stray duplicated decision JSON.
- [ ] Working copies + `templates/` mirrors identical.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `UKIT_HOOK_CHAIN_RUNNER` env marker (new, exported by
  `hook-chain-runner.mjs` child env); existing `hookSpecificOutput` JSON shape.
- Produces: `ukit_emit_permission_decision <ask|deny> <reason>` shell helper in
  `hook-input.sh` — prints decision JSON on stdout, exits 0 (marker unset) /
  2 (marker set).

## Progress

- 2026-09-19 — investigation done in main session: root cause confirmed
  (stdout ignored on exit≠0 under Claude Code; omp bridge needs exit 2),
  emit-site inventory + telemetry frequency recorded. No code changed yet.
- 2026-09-20 — planner: folded into C31 wave 0; added missing Task Gate
  sections (Test Files / Verification / Acceptance / Dependencies /
  Interfaces); no spec change.

---

## Discussion

(chưa có comment)

---

<!--
Executor Report: append below this divider. Header must include
EXECUTOR_TOOL / EXECUTOR_MODEL / EXECUTOR_SUBAGENT / RED_OUTPUT (FR-013).
-->

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-opus-4-1
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT (first run of tests/hooks/permissionDecisionEmit.test.mjs, pre-fix):

    FAIL tests/hooks/permissionDecisionEmit.test.mjs > case 1: direct emit (no marker) -> ask JSON on stdout, exit 0
    FAIL tests/hooks/permissionDecisionEmit.test.mjs > case 1b: direct emit deny (no marker) -> deny JSON on stdout, exit 0
    FAIL tests/hooks/permissionDecisionEmit.test.mjs > case 2: chain emit (marker set) -> ask JSON on stdout, exit 2
    FAIL tests/hooks/permissionDecisionEmit.test.mjs > chain emit deny (marker set) -> deny JSON on stdout, exit 2
    FAIL tests/hooks/permissionDecisionEmit.test.mjs > child hooks observe UKIT_HOOK_CHAIN_RUNNER=1
    FAIL tests/hooks/permissionDecisionEmit.test.mjs > case 3a: direct Claude Code shape -> structured decision, exit 0
    FAIL tests/hooks/permissionDecisionEmit.test.mjs > case 5a: block-dangerous truncated payload, direct host -> ask JSON, exit 0
    FAIL tests/hooks/permissionDecisionEmit.test.mjs > case 5c: context-hardcap-gate truncated payload, direct host -> ask JSON, exit 0
    FAIL tests/hooks/permissionDecisionEmit.test.mjs > protect-files.sh > direct host -> structured refusal, exit 0
    FAIL tests/hooks/permissionDecisionEmit.test.mjs > protect-files.sh > chain -> ask JSON on stdout, exit 2
    Representative assertion: AssertionError: expected 2 to be +0 (hooks emitted exit 2, discarding the stdout decision on the direct host; helper and chain marker did not exist)
    Test Files 1 failed (1) — Tests 10 failed | 4 passed (14)

Implementation:
- templates/.claude/ukit/runtime/hook-input.sh: new `ukit_emit_permission_decision <ask|deny> <reason>` — JSON on stdout, exit 0 when UKIT_HOOK_CHAIN_RUNNER unset, exit 2 when set; `ukit_emit_input_degraded failclosed` delegates to it (degraded stays `ask` on both legs).
- templates/.claude/ukit/runtime/hook-chain-runner.mjs: child env gains `UKIT_HOOK_CHAIN_RUNNER: '1'`.
- templates/.claude/hooks/block-dangerous.sh + protect-files.sh: refusal sites emit `deny` + exit 0 on the direct host (probe verdict below), `ask` + exit 2 inside the chain; inline-fallback degraded emits use marker-conditional exit.
- templates/.claude/hooks/context-hardcap-gate.sh: inline degraded emit marker-conditional (0 direct / 2 chain); helper path inherits the fix via ukit_emit_input_degraded.
- sensitive-data-guard.sh: NO permissionDecision emit sites exist (all refusals are systemMessage + exit 2) — nothing to migrate; noted per "staging-degraded path only".
- Installed mirrors: .claude/ copies updated identically (worktree .claude staged from main repo; `diff -q` parity confirmed).
- Test updates: blockDangerous/protectFiles helpers switched execFileSync → spawnSync (stderr must be captured on the new exit-0 decision path); status assertions 2 → 0, permissionDecision 'ask' → 'deny' for direct-host refusals; c21LaneAFixes stalled-producer cases updated to exit 0.
- ompHookBridge suite requires live `.omp/hooks/pre/ukit-bridge.js`; staged from main repo (gitignored runtime artifact, byte-identical to template).

bypassPermissions PROBE VERDICT (decision gate, spec step 4): this repo runs
`permissions.defaultMode: bypassPermissions` — under that mode an exit-0 `ask`
is auto-approved (the prompt never reaches a human), so `ask` is dead for
refusals. Locked fallback applied: destructive-command AND protected-file
refusals emit `deny` + exit 0 on the direct host (proper denied surface, still
fail-closed); `ask` is kept for staging-degraded paths and for the omp chain
leg (exit 2, bridge translates to a real human prompt — verified via
translateExecResult in case 4).

Verification Output:

1) `yarn test tests/hooks/` — 33 files, 694 tests:
   - Run A: 693/694 pass; 1 fail = tests/hooks/stateConcurrencySweep.test.js "locked audit merge kept 15/16" — documented I/O-contention flake (its own retry log: "known fail-open merge when the hook's 5s lock wait expires under I/O contention"), unrelated to this change (skill-router audit merge).
   - Run B (same command): stateConcurrencySweep retried internally and passed in one run earlier; final full-suite rerun: 1 failed = same stateConcurrencySweep flake; standalone rerun: 2/2 PASS. All TASK-223 suites (permissionDecisionEmit 14/14, blockDangerous 21/21, protectFiles 5/5, c21LaneAFixes 13/13, ompHookBridge 94/94, contextHardcapGate, sensitiveDataGuard, hookInputBounds) GREEN.

2) `yarn test tests/consistency/cliAndMirrorSafety.test.js tests/integration/packageArtifact.test.js`:
       Test Files  2 passed (2)
       Tests  15 passed (15)

3) `diff -q .claude/ukit/runtime/hook-input.sh templates/.claude/ukit/runtime/hook-input.sh` — identical (no output)
4) `diff -q .claude/ukit/runtime/hook-chain-runner.mjs templates/.claude/ukit/runtime/hook-chain-runner.mjs` — identical (no output)

Status: PASS

Note: worktree .claude/.omp trees are gitignored runtime artifacts — staged from the main repo so installed-copy parity could be verified and committed only templates/+tests. sensitive-data-guard needed no changes (no permissionDecision emits). One unrelated concurrency flake observed (stateConcurrencySweep) — passes standalone; flagged for reviewer. Milestone commit fa85fea on handoff/task-223.


## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: claude-sonnet-4-5 (main-session reviewer; distinct from executor)
EXECUTOR_MODEL: claude-opus-4-1
VERIFICATION_RERUN (main working tree, 2026-09-20):
- `yarn test tests/hooks/` — 33 files, 694 tests, ALL PASS (stateConcurrencySweep self-healed on internal retry; no flake observed in this run).
- `yarn test tests/consistency/cliAndMirrorSafety.test.js tests/integration/packageArtifact.test.js` — 2 files, 15 tests, ALL PASS.
- `diff -q` live vs templates: hook-input.sh, hook-chain-runner.mjs, block-dangerous.sh, protect-files.sh, context-hardcap-gate.sh — all IDENTICAL.
- Spot check: `.claude/settings.json` invokes hooks directly (marker unset → exit 0 contract); only `ukit-bridge.js` spawns `hook-chain-runner.mjs` (marker set → exit 2 contract). Discriminator is correctly scoped — no leak path where direct Claude Code would inherit the marker.

FINDINGS:
- critical: none.
- important: none blocking — see minor #4 for the shipped-template nuance.
- minor:
  1. `protect-files.sh` protected-match path: unconditional detailed `echo BLOCKED >&2` plus the helper's own `BLOCKED:` line → two stderr lines when helper exists (cosmetic only).
  2. Three parallel emit implementations now exist (helper + inline fallbacks in `emit_dangerous_decision` / protect-files) — justified for pre-install trees but a drift risk; any future shape change must touch all three.
  3. `permissionDecisionReason`/`$REASON` are interpolated into JSON unescaped — all current call sites pass static strings (verified, and raw command/path are deliberately never echoed), but the helper is a generic API; a future dynamic caller could emit malformed JSON. Consider documenting the constraint or adding escaping later.
  4. Direct-host `deny` is unconditional: the bypassPermissions probe verdict is specific to this repo, yet templates ship globally. In an install without bypassPermissions, `ask`+exit 0 would reach a human; `deny` stays fail-closed but removes the inline-approval path. Spec step 4 explicitly locked this, so it is compliant — flagged as a design trade-off to revisit if installs without bypassPermissions report reduced UX.
  5. Spec asked the probe verdict be recorded in Progress; it lives in the Executor Report instead (doc placement only).
  6. Secondary-noise hooks (stale-spec-guard / skill-router exit-1 pre-checks) and the sensitive-data-guard UserPromptSubmit discard channel are not addressed — acknowledged in spec as same fix family / advisory, not in the required fix plan; executor confirmed sensitive-data-guard has no permissionDecision emit sites (verified: all refusals are systemMessage + exit 2).

NEXT_STATUS_FOR_INDEX: `reviewed` (approved-with-minor; eligible for done once INDEX/RUN state machine accepts reviewer verdict).

## Reviewer Verdict (round 2 — smart-tier remediation)

VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-4-5
EXECUTOR_MODEL: claude-opus-4-1
VERIFICATION_RERUN: PASS — `yarn test tests/hooks/` 33 files / 694 tests all green (48.5s, no flake this run); `diff -q` live vs templates identical for hook-input.sh and hook-chain-runner.mjs (also block-dangerous/protect-files/context-hardcap-gate per diff parity).

FINDINGS:
- critical: none.
- important: none.
- minor:
  1. Confirmed all Round-1 minors (1-6) still accurate — helper-reachable fallback blocks correctly dead-code after `exit`, duplicated stderr BLOCKED line on helper path is cosmetic, unescaped `$REASON` JSON interpolation safe at all current static call sites.
  2. New: `UKIT_HOOK_CHAIN_RUNNER` is trusted verbatim from the inherited env — if a user's shell exported it globally, direct Claude Code invocations would wrongly take the exit-2 leg. Extremely unlikely; could be hardened later by having the runner pass a nonce instead of `1`.
  3. New: spec required the probe verdict recorded in Progress; it lives in the Executor Report — placement-only nit, verdict itself is recorded and acted on correctly (`deny`+exit 0 fallback applied).
  4. Diff re-skim (d070783..acf3885): emit-site inventory is complete — all four spec'd sites migrated, omp bridge contract preserved (exit 2 only inside chain), no stray permissionDecision emitters remain; test matrix covers both harness legs including bridge translation.

NEXT_STATUS_FOR_INDEX: `reviewed` (approved-minor; eligible for done per INDEX/RUN state machine)
