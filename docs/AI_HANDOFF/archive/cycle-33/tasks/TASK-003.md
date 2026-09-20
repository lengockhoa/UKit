# TASK-003 — Salvage verdicts from truncated hook payloads

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 item 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1.1, §1.4, FR-003, FR-006
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Today ANY truncated/stalled staged payload makes every gated hook emit `ask`
unconditionally (UKIT_INPUT_TRUNCATED=1 → `ukit_emit_input_degraded failclosed`
→ `permissionDecision:"ask"`). Under omp that dead-ends (TASK-002); under
Claude Code `bypassPermissions` the `ask` auto-approves = fail-closed gates
silently SKIPPED (under-verification hole, per hook-input.sh TASK-223 comment).
Add a bounded salvage step: when the payload is flagged truncated, attempt a
prefix parse to recover `tool_name` + the decision-relevant `tool_input` field
(`command` for Bash, `file_path` for Edit/Write). If the field is COMPLETE
(recoverable — e.g. closed JSON string value, or tool_input object ended before
the cut), run the gate's normal verdict on it. When the decision-relevant
field is unrecoverable or INCOMPLETE (partial `command`/`file_path` string —
never run a verdict on a partial value: a truncated dangerous command could
parse benign → fail-open), emit `deny`, NOT `ask`: under Claude Code
`bypassPermissions` an `ask` auto-approves = gates silently skipped; `deny` is
the only verdict both hosts treat as closed (review R1-1 decision).

## Target Files

- `.claude/ukit/runtime/hook-input.sh` — new `ukit_salvage_tool_field <field>`
  helper (node-based bounded prefix parse; ≤3s budget; returns field value +
  completeness flag) used by gated hooks on the degraded path.
- `templates/.claude/ukit/runtime/hook-input.sh` — identical (parity).
- `.claude/hooks/block-dangerous.sh` — on degraded input: salvage `tool_input.command`;
  if complete → run normal danger verdict; if the command is incomplete → `deny`
  (never fail open, and never `ask` — `ask` auto-approves under
  `bypassPermissions`; this gate's never-fail-open rule is load-bearing).
- `.claude/hooks/protect-files.sh` — same salvage for `tool_input.file_path`.
- `.claude/hooks/sensitive-data-guard.sh` — same salvage for its scanned field.
- `.claude/hooks/context-hardcap-gate.sh` — salvage `tool_name` only (its verdict
  needs the tool name + token estimate; if tool_name recovered → normal path).
- `templates/.claude/hooks/{block-dangerous,protect-files,sensitive-data-guard,context-hardcap-gate}.sh` — identical changes (parity).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | truncated payload, `command` fully present → normal verdict | gate emits allow/deny per command content, NOT ask | payload JSON cut AFTER `tool_input.command` closes |
| 2 | edge | truncated INSIDE `command` string → `deny`, not `ask` | fail-closed deny; partial `command` value NEVER reaches a verdict (`ask` would auto-approve under bypassPermissions) | payload cut mid-command-value |
| 3 | regression | salvageable `rm -rf /` command → deny, not ask | security posture preserved on truncated input | dangerous command fully present before cut |
| 4 | edge | staged-stall flag (pre-EOF timeout, tiny payload) → salvage attempted | verdict consistent with COMPLETE recoverable fields only | UKIT_HOOK_INPUT_STALLED=1 fixture |
| 5 | edge | salvage helper timeout/malformed prefix → `deny` | bounded time, no hang, fail-closed deny (not ask) | malformed/non-JSON prefix fixture |

## Test Files

- `tests/hooks/hookInputBounds.test.js` — extend (salvage helper cases).
- `tests/hooks/blockDangerous.test.js` — extend (cases 1,2,3 for Bash gate).
- `tests/hooks/protectFiles.test.js` — extend (file_path salvage).
- `tests/hooks/sensitiveDataGuard.test.js` — extend.
- `tests/hooks/contextHardcapGate.test.js` — extend (tool_name salvage).

## Verification Commands

```bash
yarn test tests/hooks/hookInputBounds.test.js tests/hooks/blockDangerous.test.js \
  tests/hooks/protectFiles.test.js tests/hooks/sensitiveDataGuard.test.js \
  tests/hooks/contextHardcapGate.test.js tests/hooks/permissionDecisionEmit.test.mjs
# fallback floor if the above resolve empty: yarn test:release-core
```

## Acceptance Criteria

- [ ] Recoverable (= complete field value) truncated payloads get real gate verdicts (allow/deny), not `ask`/`deny`-by-default.
- [ ] Unrecoverable/incomplete decision field → `deny`, never `ask` (fail-closed on both hosts; `ask` auto-approves under `bypassPermissions`).
- [ ] Partial `command`/`file_path` strings never reach a verdict (truncated-dangerous-parses-benign is tested fail-closed).
- [ ] Dangerous salvaged commands still `deny` — zero fail-open on block-dangerous.
- [ ] Salvage parse is bounded (time + bytes); no new unbounded reads.
- [ ] Installed ↔ template parity for all touched files.
- [ ] Mọi test PASS; reviewer verdict APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- (none) — coordinates with TASK-002 only via the unchanged
  `hookSpecificOutput.permissionDecision` JSON contract.

## Interfaces

- Consumes: `UKIT_INPUT_FILE`, `UKIT_INPUT_TRUNCATED`, `UKIT_HOOK_INPUT_STALLED`,
  `ukit_emit_permission_decision` (existing, `hook-input.sh`).
- Produces: `ukit_salvage_tool_field <json-file> <dotted-field>` → stdout
  `<value>` + exit 0 when complete, exit 3 when unrecoverable/incomplete
  (executor may adjust the exit contract — must document it in the helper
  header and use it identically across the four hooks). Each gated hook maps
  any non-`complete` salvage result to `permissionDecision:"deny"` — never
  `ask` (bypassPermissions auto-approve hole, review R1-1).

---

## Discussion

### 2026-09-20 · planner · unic-smart (orchestrator lane)
Completeness test for a string field: the value's closing quote + a following
`,`/`}` must appear before the cut — otherwise treat as incomplete → `deny`.
A conservative "field looks complete but boundary unprovable" MUST err to
`deny` (review R1-1: `ask` auto-approves under Claude Code `bypassPermissions`,
so it is not a closed verdict there; `deny` is fail-closed on both hosts and
omp surfaces it visibly per TASK-002).
Keep the salvage single-field-per-hook; do not build a general JSON repairer.

---

<!--
Executor Report / Reviewer Verdict appended below.
-->

## Executor Report
EXECUTOR_TOOL: Claude Code (Bash harness)
EXECUTOR_MODEL: claude-sonnet-4-5
EXECUTOR_SUBAGENT: -
RED_OUTPUT: 17 failures across 5 files before implementation, e.g. `expected 127 to be 3` (ukit_salvage_tool_field missing), `permissionDecision === "ask"` where `deny` required: "complete salvaged dangerous command (root force-delete) -> deny, never fail-open" FAIL, "cut INSIDE the command string -> deny, not ask" FAIL, "cut INSIDE the file_path string -> deny, not ask" FAIL, "cut INSIDE tool_name -> structured deny, never ask" FAIL, "complete salvaged benign command -> clean pass, not a refusal" FAIL.
Verification Output: `yarn test tests/hooks/hookInputBounds.test.js tests/hooks/blockDangerous.test.js tests/hooks/protectFiles.test.js tests/hooks/sensitiveDataGuard.test.js tests/hooks/contextHardcapGate.test.js tests/hooks/permissionDecisionEmit.test.mjs` → Test Files 6 passed (6); Tests 172 passed (172). All TASK-003 salvage cases green.
Status: PASS
Note: salvage contract = exit 0 with decoded value only when the field's closing quote AND a following `,`/`}` boundary precede the cut; exit 3 otherwise. Gates map non-complete salvage to `deny` (never `ask`); sensitive-data-guard keeps its exit-2 + systemMessage refusal shape (fail-closed on both hosts). Its staging policy changed refuse→truncate so a cut payload can be salvaged; a SIGKILLed `head -c` stages zero bytes, so stall-only paths deterministically refuse (documented in tests). permissionDecisionEmit cases 5a/5b/5c updated to expect `deny` on degraded paths per review R1-1. Installed ↔ template parity verified byte-identical for all touched files.

## Reviewer Report (Round 1)

REVIEWER_MODEL: claude-opus-4-x (reviewer ≠ executor sonnet-4-5 — holds)
VERDICT: **approved**

Verification evidence (independent re-run on main @ d7e6fe4e):
- `templates/.claude/ukit/runtime/hook-input.sh:189-288` — `ukit_salvage_tool_field` implements a bounded prefix parse: `UKIT_SALVAGE_BUDGET_MS` (default 3000) hard timeout via `setTimeout(...).unref()`; completeness requires closing quote AND following `,`/`}` boundary before the cut (`:274-279`); cut-inside-string, closed-quote-no-boundary, malformed prefix, missing key, non-string value all → exit 3. Contract documented in header (:180-188) matching the Interfaces spec.
- All four gates wire salvage on the degraded path and map failure to `deny`, never `ask`: block-dangerous.sh:28-33 (`tool_input.command`), protect-files.sh:26-31 (`tool_input.file_path`), context-hardcap-gate.sh:53-57 (`tool_name`), sensitive-data-guard.sh:61-88 (`hook_event_name` + channel field → exit-2 refusal, its established fail-closed shape).
- Staging-infra-failure paths also emit `deny` (block-dangerous.sh:20, protect-files.sh:20, context-hardcap-gate.sh:48) — the only remaining `ask` emissions are behind `UKIT_HOOK_CHAIN_RUNNER` (omp chain), where `ask` is a real verdict, not an auto-approve hole. bypassPermissions residual fail-open is closed.
- No unbounded reads: file already capped ≤2MiB by staging; node budget bounded.
- Regression check: `truncate` is the uniform staging policy across all 16+ `ukit_stage_hook_input` call sites — sensitive-data-guard's refuse→truncate change aligns it, and stall-only paths still deterministically refuse (a KILLed reader stages zero bytes → degraded → deny). Verified by test.
- Installed `.claude/` copies byte-identical to templates for all five touched files (diff clean).
- `yarn test tests/hooks/hookInputBounds.test.js tests/hooks/blockDangerous.test.js tests/hooks/protectFiles.test.js tests/hooks/sensitiveDataGuard.test.js tests/hooks/contextHardcapGate.test.js tests/hooks/permissionDecisionEmit.test.mjs` → 172/172 PASS on this reviewer's run, incl. "cut INSIDE the command string -> deny, not ask", "complete salvaged dangerous command -> deny", "complete salvaged benign command -> normal verdict".

Minor note (non-blocking): `findKey` (hook-input.sh:240-253) scans region-wide rather than strictly top-level, so a nested `"command"` key at a deeper depth could theoretically be picked; for the actual PreToolUse schema the boundary proof errs to exit 3 → deny, so the failure direction is still closed. Single-field-per-hook discipline respected — no general JSON repairer was built.
