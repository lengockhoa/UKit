# SPEC — C33: AI freezes mid-task (stalls, YOLO prompts, silent API waits)

## 0. Problem

User report (verbatim summary): AI đang chạy đứng im — Claude Code stops mid-task
(user must type "tiếp tục" repeatedly; nothing completes unattended); omp keeps
asking approve/confirm despite YOLO/auto-bypass; user suspects hooks blocking and
wants ALL failure surfaces investigated; user wants visible "waiting for API
response / will retry / check your network" UX that never blames UKit; every fix
must have a real verified root cause; no fix-one-bug-create-another.

COORDINATION NOTE: a parallel session planned a DIFFERENT C33 problem (perf
review, TASK-233..236) and committed it at 4b843f8d — that work is preserved in
git and queued as lane-B rows in INDEX.md. THIS spec governs lane-A (freeze)
tasks TASK-001..005.

## 1. Verified evidence (planner code reads, 2026-09-20)

### 1.1 omp ask-dead-end — CONFIRMED bug class

`.omp/hooks/pre/ukit-bridge.js` (`hook()` → `pi.on('tool_call')`): a chain script
verdict of `permissionDecision: "ask"` is surfaced to omp as `{ block: true }` —
"omp's hook surface has no native `ask`" (comment, line ~952). Sources of `ask`:
`hook-input.sh::ukit_emit_permission_decision` emits `ask` whenever staged stdin
is truncated/stalled (UKIT_INPUT_TRUNCATED / UKIT_HOOK_INPUT_STALLED), used by
block-dangerous.sh, protect-files.sh, sensitive-data-guard.sh,
context-hardcap-gate.sh. Result: an oversized or slow-staged tool payload (Bash
with large heredoc, Write with big content) → gate can't verify → `ask` → omp
hard-blocks with "UKit defers this to a human decision" → under YOLO there is no
human decision path → the model retries the same call or ends the turn = freeze.

Related verified asymmetry (`hook-input.sh` TASK-223 comment): under Claude
Code `bypassPermissions`, `ask` is AUTO-APPROVED → the same truncated payload
silently SKIPS fail-closed gates (block-dangerous, protect-files) — an
under-verification hole, the mirror of the omp freeze.

### 1.2 omp approval prompts under YOLO — CONFIRMED candidate

`.omp/config.yml`: `tools.approvalMode: write` + `tools.approval.eval: prompt`.
The `eval` tool prompts unconditionally per config; `bash.patterns` lets any
compound command (`&&`, `;`, `|`) fall through to `approvalMode` even though a
deny-list + trailing `*` allow exists. These config-level prompts fire before/
independent of the hook layer — consistent with "keeps asking even in YOLO".

### 1.3 opencode permission surface — CONFIRMED candidate

`opencode.json` (mirror: `templates/adapter-presets/opencode/opencode.template.json`):
build agent `bash."*": "ask"` catch-all; `git commit`/`git push` = ask; only a
fixed read/test allowlist auto-passes. Any compound or non-listed command prompts.
Whether `--yolo` overrides is host-version-dependent, but the narrow allowlist
maximizes prompt surface for normal dev commands (`git add`, `mkdir -p` chains,
`mv`, `node <script>`).

### 1.4 Truncated-payload salvage gap — CONFIRMED

`hook-input.sh` stages ≤2MB; `truncate` policy sets UKIT_INPUT_TRUNCATED=1 on
overflow OR pre-EOF staging timeout, and every gated hook then emits `ask`
WITHOUT attempting to parse the staged prefix. JSON field order puts
`tool_name`, `session_id`, `tool_input.command`/`file_path` early — a prefix
parse can often recover the exact fields the gate inspects (command string,
file_path). No salvage path exists anywhere.

### 1.5 Stop/continuation machinery — verified HEALTHY (defenses present)

completion-gate.sh: bounded stdin staging, bounded coordinator spawn + killer,
crash-streak breaker (loud release after `stopGateMaxCrashStreaks`, default 3).
stop-coordinator.mjs: single decision per Stop, dedupe window, deadline block,
fail-closed completion lane, advisory watchdog + handoff-cursor lanes with
`stopGateMaxStalledBlocks` breaker (default 12). execution-ledger.mjs
`evaluateCompletion`: `IMPLEMENT_MODES` covers all six routed modes; missing
evidence → `continue:true` blocks with actionable reason up to
`MAX_CONTINUATIONS`, then a loud final-notice + capped release; vibecode has a
no-progress breaker; every non-complete path emits a systemMessage (never a
silent release). ⇒ Symptom 1's residual surface is NOT a missing gate verdict:
each "tiếp tục" is a NEW prompt that re-routes. Remaining freeze candidates:
(a) tool-call transport failures (see 1.6), (b) ask→block under omp (1.1),
(c) host/model stalls outside hook reach — audit must confirm or close out.

### 1.6 Harness tool-call serialization bug — OBSERVED LIVE

Multiple parallel tool invokes in one assistant message were concatenated into
one malformed input in THIS harness (planner instruction + live observation).
Malformed tool input → error round-trip or silent stall — matches "stops
mid-task" exactly. Fixable via guidance (one tool call per message) + audit note;
the harness itself is out of UKit's patch reach.

### 1.7 "Waiting for API response" UX — confirmed ABSENT in-repo

No hook/runtime/template emits any API-wait status. API stall visibility is a
host concern; UKit's patchable surface is model-visible guidance (announce
waits, surface errors verbatim, never blame UKit) in shipped templates.

## 2. Requirements

- FR-001: Fix the omp ask-dead-end — an `ask` verdict must never become an
  unrecoverable silent stall under omp; block reasons must be actionable and
  user-visible.
- FR-002: Reduce omp/opencode prompt surface under YOLO to the documented-safe
  set — eval prompts and catch-all `ask` on routine dev commands must not fire;
  destructive deny rules stay.
- FR-003: Truncated-payload salvage — gated hooks must attempt a bounded prefix
  parse of staged input and run their normal verdict on recoverable fields.
  "Recoverable" means the field VALUE IS COMPLETE (closing quote/delimiter
  staged before the cut); a partially-recovered `command`/`file_path` string
  must NEVER reach a verdict — a truncated dangerous command could parse as
  benign = fail-open. When the decision-relevant field is unrecoverable or
  incomplete the gate emits `deny`, NOT `ask`: under Claude Code
  `bypassPermissions` an `ask` is auto-approved (§1.1), so `deny` is the only
  verdict both hosts treat as closed. Preserves fail-closed posture on both
  hosts (unverifiable → blocked, not silently approved), kills spurious asks.
- FR-004: Waiting/error UX guidance — shipped templates gain a written rule:
  announce long waits, surface API/tool errors verbatim, name network/API as
  the suspect on long stalls (never UKit), plus a CONDITIONAL workaround: fall
  back to one tool call per assistant message only when malformed/concatenated
  tool-input errors are observed or the harness is known-affected (§1.6) — it
  must not serialize legitimate parallel calls on healthy hosts.
- FR-005: Failure-surface audit — every Stop/PreToolUse/PostToolUse/session hook
  + permission surfaces enumerated with a verdict (fixed / healthy-verified /
  host-side-can't-fix / needs_breakdown); delivered as
  `docs/AI_REPORT/AI_FREEZE_AUDIT.md`.
- FR-006: No fix-one-bug-create-another — every verdict change keeps fail-closed
  posture for unverifiable input; `yarn test` stays green; template/installed
  parity preserved.

## 3. Constraints

- Fail-closed gates never silently fail open (block-dangerous must never run
  unverified; truncated-and-unrecoverable → `deny`, never `ask`, because `ask`
  auto-approves under `bypassPermissions`).
- Templates and installed copies both updated (`.claude/hooks/*` ↔
  `templates/.claude/hooks/*`; `opencode.json` ↔ `adapter-presets` template;
  `.omp/*` ↔ `templates/.omp/*`).
- npm release stays a cycle-end decision handled per repo release policy.

## 4. Out of scope

- Harness internals (the concatenation bug's root fix lives in the host).
- omp/opencode binary approval-engine internals.
- Changing gate semantics (what is dangerous/protected stays identical).
- Lane-B (perf) task implementation — queued separately in INDEX.md.
