# /ukit:sol-review — design contract (3.5.25)

Roles: Opus 5.5 main session orchestrates · Sonnet (feature-implementer, unic-code) implements · Sol (`codex exec`, alias `solReview.reviewerModel`, default `unic-sol`) reviews read-only.

## Activation (owner-only)
- UserPromptSubmit fires first with prompt `/ukit:sol-review …`: skill-router.sh, record-execution, mission-capture make NO task/state write for a prompt matching `^\s*/(ukit:)?sol-review(\s|$)` (exit 0 early). Quoted/embedded mentions don't match (anchored) and route normally.
- UserPromptExpansion matcher `^(ukit:)?sol-review$` (owner-typed slash command only; model Skill calls blocked by `disable-model-invocation: true`) → chain: `sol-review-gate.mjs` then `skill-router.sh`.
- Gate runs `preflight()`; failure → exit 2 + stdout `{decision:'block', reason:<distinct Vietnamese message>}` (reason also on stderr) — the chain stops, skill-router never runs, nothing written. Success → `writeActivation()` and plain-text protocol context (not `hookSpecificOutput`: the `--emit-verdict` runner would treat it as the chain verdict and skip skill-router); then skill-router routes the goal (`command_args`) and stamps `bindActivation()` with the task id. Empty args + live task in same session → bind to that live task (continuing, evidence kept). Empty args + no live task → block "cần mục tiêu".
- Non-Claude-Code hosts (UKIT_HARNESS omp/codex) → block/explain Claude-Code-only; command md says the same.

## Preflight (before any state write) — codes
not-claude-code · main-model-unknown · wrong-main-model (transcript last assistant `message.model`, else SessionStart-captured `model`; must match /opus-5-5|opus-5\.5/) · codex-cli-missing · codex-cli-unsupported (no --output-schema/--sandbox) · unauthenticated · alias-missing · gateway-error. Light probe (`codex exec` "OK") only here (explicit call). Steps run via async spawn with SIGKILL timers (`PREFLIGHT_TIMEOUTS` version 3s / help 3s / login 5s / probe 17s = 28s, inside the 30s chain-step deadline); a timed-out step → gateway-error block. The gate's deadline race is a backstop.

## Reviewer run
`node .claude/ukit/runtime/sol-review.mjs plan|final|status|cancel --session <sid> [--plan-file f]`.
argv: `codex exec --model <alias> --sandbox read-only -c model_reasoning_effort=<high|actual> -c approval_policy="never" -c mcp_servers={} --disable apps --disable browser_use --disable browser_use_external --disable computer_use --ephemeral --skip-git-repo-check --output-schema <s> -o <out> -C <tmp bundle dir> -` prompt on stdin. Provider/base URL/auth/CODEX_HOME/profile untouched. Input bundle = plan + `git diff HEAD` + untracked/new file contents, filtered by protect/sensitive policy (env files, keys, credentials — tracked ones excluded from the diff by literal pathspec, new ones skipped — and scanText hits). Reviewer has no repo access by default (`repoAccess:false`).
Verdicts schema-validated (plan: ĐỒNG Ý|PHẢN BIỆN; final: ĐẠT|CẦN SỬA|CHƯA ĐỦ BẰNG CHỨNG). Bound to session/task/phase/attempt + planHash (plan) or contentFingerprint (final). Late/stale/malformed/cancelled → rejected, never approval.

## State
`.ukit/storage/sol-review/<sessionSeg>.json` (task-keyed inside). Owner STOP: runner polls ownerStopGovernsStart, kills child, marks cancelled; late results ignored; no auto-restart.

## Gates
- Completion: evaluateCompletionContract adds `sol-review-plan-approval` / `sol-review-final-approval` to missingEvidence when mode active for the task (existing continuation cap = anti-loop). Pending live job → WAIT.
- PreToolUse Edit|Write|MultiEdit|NotebookEdit on source targets before the current plan is approved → deny.
- PreToolUse Agent/Task `codex:codex-rescue` → deny unless the session's last owner prompt was a `/codex:*` command (native plugin commands keep native behavior; Agent tool otherwise untouched).
