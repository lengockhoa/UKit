# Continuity + Rescue — progress cursor (2026-11-21)

Designs: `2026-11-21-mission-continuity-design.md`, `2026-11-21-context-rescue-design.md`. Advisors: `*-mission-continuity-advisor.md`, `*-context-rescue-advisor.md`.

## Landed (uncommitted, on top of local commit eeb1dd68 / 3.5.18 candidate)
- Owner tiers 100k/150k/200k/250k, always auto-compact (CC window 180k, omp 170k), ≥250k persist-only block — tests green (147).
- Shell-watch: interrupted subagents no longer flagged as hung.
- Mission WP1+WP2: runtime/mission/{store,journal,redact,classify,graph,drift}.mjs — tests/mission 36 green.
- Rescue WP-R1..R4: runtime/rescue/{classify-failure,recovery-state,lease,reconstruct,bundle,rollover}.mjs, hooks stop-failure-rescue.mjs + post-compact-observe.mjs (StopFailure/PostCompact in settings + manifest), prompt-injection-cap.mjs (4000 chars), reinject bundle on SessionStart, stop-coordinator rescueStopGate, omp auto_compaction_end (feature-detected), `ukit rescue` CLI, gatewayLimitTokens, 13 observability events — tests/rescue 101 green; ompHookBridge 151 green.

- Mission WP3: working/checkpoint/recall/restore/metrics.mjs — tests/mission 55 green (7 files), mirrors cmp-identical. Note: restore/metrics write active.json/metrics.json unlocked → callers must use withMissionLock.

- Mission WP4: hooks/mission-capture.mjs + mission/hooks.mjs, UserPromptSubmit + PostToolUse(TodoWrite|TaskCreate|TaskUpdate) groups, PreCompact note + SessionStart compact|resume restore (≤6000 combined with rescue), omp bridge. `npx vitest run tests/mission tests/rescue tests/hooks` → 5686/5687, the 1 failure (compactThresholdHook C92-H-01, pre-tier assumption) updated to owner tiers → 7/7.

- WP5 evaluateMissionGate (stop-coordinator, bounded 2 repeats / 20 blocks, fail-open, owner STOP wins) + WP6 `ukit mission status|recall|detail|restore|checkpoint|capture`, Codex rule in core.md (rendered, --check OK, root release policy intact), all 13 events emitted. tests/mission+rescue+cli 561 green.

## In flight
- Full suite `node .claude/ukit/index/test-batches.mjs run` (background) → then release chain (step 3 below).

## Next
1. WP4 hook wiring: mission-capture.mjs on UserPromptSubmit (Claude + omp), PostToolUse todo mirror, PreCompact checkpoint, SessionStart restore via restore.mjs.
2. WP5 mission gate in stop-coordinator + ledger evidence; WP6 `ukit mission` CLI (Codex), core.md rule, metrics events.
3. `node .claude/ukit/index/test-batches.mjs run` alone → fix → bump 3.5.19 → CHANGELOG/WORKLOG/STATUS → commit → release:verify → sonnet review receipt → push/tag/GH release/npm → post-publish.

## Known gaps
- No real-host proof yet: gateway-rewritten 400, real `claude -p` rollover, omp auto_compaction_end existence.
- 11 of 13 observability events registered but not yet emitted.
