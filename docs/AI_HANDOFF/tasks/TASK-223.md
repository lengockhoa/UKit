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

