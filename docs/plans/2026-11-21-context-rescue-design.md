# Emergency Context Rescue Supervisor — design (advisor #2, P0)

Source of intent: `docs/plans/2026-11-21-context-rescue-advisor.md`. Builds on `2026-11-21-mission-continuity-design.md`. Legend: [D] host-doc verified · [S] source verified · [I] inferred.

## Host facts
- StopFailure [D]: fires instead of Stop on API error; input `error` (rate_limit, authentication_failed, billing_error, invalid_request, model_not_found, server_error, max_output_tokens, unknown, …), `error_details`, `last_assistant_message`; output ignored except `terminalSequence` → detect + side work only.
- PostCompact [D]: `trigger`, `compact_summary`; observe-only. PreCompact stdout = summary instructions (≤10k chars); block cancels compaction (never do it).
- SessionStart [D]: sources startup/resume/clear/compact/fork; `context_tokens`; additionalContext ≤10k chars.
- Headless [D]: `claude -p --session-id <uuid>`, `--resume`, `--fork-session`, `--max-turns`, `--max-budget-usd`, `--append-system-prompt`. No hook can trigger /compact in a live interactive session.
- Auto-compact window [D]: env `CLAUDE_CODE_AUTO_COMPACT_WINDOW` > flag > `/autocompact` > setting; clamp ≥100k.
- Gateway-rewritten context-limit 400 is NOT recognised by the host → no reactive compact-and-retry [D]. Fix at source: window + `CLAUDE_CODE_MAX_OUTPUT_TOKENS` below the real gateway limit.
- omp [S]: `auto_compaction_end{result,willRetry}`, `ctx.compact()`, `ctx.newSession()`, `getContextUsage()` — real in-process rollover possible. Codex: CLI + instructions only.

## Incident root cause [I]
Gateway limit exceeded → gateway rewrote the 400 (`[upstream model: …]` + binary body) → host did not compact-and-retry → auto-compaction itself overflowed → session stuck. UKit contributors: no StopFailure/PostCompact listener; no aggregate cap on per-prompt `additionalContext` (hook-chain-runner.mjs:208-221); window derived without the gateway limit (contextBudget.js:63).

## Design
- **Classifier** (pure): `classifyFailure({error,error_details,message,usage})` → `{cls 1–15, retryable, action: none|wait|reconstruct|rollover|block}`; fingerprint `sha1(error|msgClass|upstreamTag|byteRatioBucket)`, never prompt text.
- **State machine** `.ukit/storage/mission/<mid>/recovery.json` (falls back to `.ukit/storage/rescue/` without a mission): HEALTHY→PRESSURE→CHECKPOINTED→COMPACTING→(HEALTHY|COMPACT_FAILED)→RECOVERING→RECONSTRUCTED→ROLLOVER_PENDING→ROLLED_OVER→RESTORED→HEALTHY; terminal BLOCKED, PAUSED_OWNER_STOP. Allowed-transition table, async lock + tmp/rename, eventId dedupe ring 64, stale `from` → CONFLICT.
- **Breaker**: ≤2 attempts / fingerprint; 3 same-fingerprint failures in 15 min → open 15 min (notice only). Auth/billing/account/model_not_found → BLOCKED, never retried.
- **Lease fencing**: holderSessionId + epoch, 10 min expiry; older epoch writer rejected.
- **Offline reconstruction**: streaming, no model call, copy-only; labels VERIFIED / RECOVERED_FROM_SOURCE / INFERRED_UNVERIFIED / UNKNOWN / BLOCKED; only VERIFIED counts as done.
- **Restoration budget**: L1 1.5k (identity, STOP, active task+AC, next action) · L2 4.5k · L3 pointers; total ≤ min(6000, 3% window). Aggregate UserPromptSubmit injection cap 4000 chars in hook-chain-runner (never trims ACTION/STOP lines).
- **Rollover** (Claude Code): StopFailure hook → classify → reconstruct bundle → if enabled, one detached `claude -p --session-id <uuid> … --max-turns --max-budget-usd` per epoch; always prints `claude --resume <uuid>`. `rescue.autoRollover` default off for conservative/balanced, on for free-run/vibecode/unattended. Never during owner STOP, never repeats denied ops, never push/publish. omp: `ctx.compact()` once, then `ctx.newSession`.
- **STOP integration**: owner STOP wins; RECOVERING/ROLLOVER_PENDING release Stop with an advisory (never a continuation block). StopFailure never enters the Stop coordinator.
- **Events** (registry.js): CONTEXT_PRESSURE_DETECTED … MISSION_COMPLETED_VERIFIED, redacted payloads.

## Work packages
- WP-R1 classifier + StopFailure/PostCompact detect-only hooks — Phase 13 cases 1,2,3,17–20
- WP-R2 recovery state + lease + breaker — 4,15,16,23–26
- WP-R3 reconstruction + bundle + injection cap + reinject hookup — 5,7–13,21,22,27
- WP-R4 rollover + omp adapter + `ukit rescue` CLI + events + STOP hook point + gatewayLimitTokens — 6,14,24,28, scenarios B/E
Real-host proof still required for a gateway-rewritten 400 and a real `-p` rollover.
