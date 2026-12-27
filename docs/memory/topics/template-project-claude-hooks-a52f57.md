# Topic: template_project/.claude/hooks
<!-- ukit-topic dir=template_project/.claude/hooks fingerprint=502ccf6d3621a27a8e8543250c40f6c1dbf0ced7 files=41 -->

Generated skeleton for `template_project/.claude/hooks` (41 files, built 2026-12-27). Facts below come from the index, the edit graph and cited notes; rebuild with `ukit memory topic build template_project/.claude/hooks`. If the module changed since the build the page is stale: verify before relying on it.

## What it is for
- `template_project/.claude/hooks/block-dangerous.mjs`: block-dangerous.mjs — C40 TASK-003 port of block-dangerous.sh into a dual-mode module (SPEC §FR-006, §8): * `runHook(ctx)` — in-proc chain step. ctx = { payload, payloadText,
- `template_project/.claude/hooks/edit-hint.mjs`: edit-hint.mjs — PostToolUse Edit|Write chain step (advisory, always code 0). After a successful edit of file X, hands the MODEL the edit-graph hint once per file per task (mirror to fix, ...
- `template_project/.claude/hooks/mission-capture.mjs`: mission-capture.mjs - UserPromptSubmit + SessionEnd (V5-06 last-reply check) + PostToolUse(TodoWrite|TaskCreate|TaskUpdate|TaskStop, background Bash) chain step (WP4). Records the (redact...
- `template_project/.claude/hooks/owner-stop-gate.mjs`: owner-stop-gate.mjs — PreToolUse chain step (in-proc `runHook(ctx)`), wired on the catch-all `.*` matcher. While an owner STOP stands on a session (route state `ownerControl.kind === 'sto...
- `template_project/.claude/hooks/protect-files.mjs`: protect-files.mjs — UKit file guard: the single PreToolUse policy for concrete dangerous file mutations. UKit v4 contract (one implementation; protect-files.sh is a thin staging wrapper t...
- `template_project/.claude/hooks/sol-review-gate.mjs`: sol-review-gate.mjs — in-proc chain step for `/ukit:sol-review` (see docs/plans/SOL_REVIEW_DESIGN.md). * UserPromptExpansion: preflight + activation for the slash command. Failure blocks ...

## Key files
- `template_project/.claude/hooks/block-dangerous.mjs` exports isDirectRun, runHook; imported by 5+ file(s)
- `template_project/.claude/hooks/edit-hint.mjs` exports runHook; imported by 5+ file(s)
- `template_project/.claude/hooks/mission-capture.mjs` exports runHook; imported by 5+ file(s)
- `template_project/.claude/hooks/owner-stop-gate.mjs` exports runHook; imported by 5+ file(s)
- `template_project/.claude/hooks/protect-files.mjs` exports classifyTarget, evaluateFileGuard, protectedMatch, refusalReason, runHook, shellMutationTargets; imported by 4 file(s)
- `template_project/.claude/hooks/sol-review-gate.mjs` exports runHook; imported by 3 file(s)
- `template_project/.claude/hooks/delegation-gate.mjs` exports extractHeredocs, isSourceTarget, runHook, scanBashMutations, stripLeading, tokenize; imported by 2 file(s)
- `template_project/.claude/hooks/record-execution.mjs` exports isDirectRun, runHook; imported by 2 file(s)
- `template_project/.claude/hooks/sensitive-data-guard.mjs` exports isDirectRun, runHook; imported by 2 file(s)
- `template_project/.claude/hooks/stop-failure-rescue.mjs` exports appendEvent, runHook; imported by 2 file(s)
- `template_project/.claude/hooks/security-batch-guard.mjs` exports runHook; imported by 2 file(s)
- `template_project/.claude/hooks/shell-watch.mjs` exports runHook; imported by 2 file(s)
- `template_project/.claude/hooks/handoff-model-guard.mjs` exports needsFullCheck, runHook; imported by 1 file(s)
- `template_project/.claude/hooks/post-compact-observe.mjs` exports runHook; imported by 1 file(s)
- ... 26 more file(s) under `template_project/.claude/hooks`.

## Entry points (imported from outside the module)
- `template_project/.claude/hooks/block-dangerous.mjs` used by `tests/hooks/blockDangerousHeredoc.test.js`, `tests/hooks/blockDangerousLeftovers5297.test.js`, `tests/hooks/bugHunt5293L3BlockDangerous.test.js` (+2)
- `template_project/.claude/hooks/edit-hint.mjs` used by `tests/core/memoryValidity.test.js`, `tests/core/memoryWriteGate.test.js`, `tests/hooks/editHint.test.js` (+2)
- `template_project/.claude/hooks/mission-capture.mjs` used by `tests/hooks/w62SolCliGoal.test.js`, `tests/mission/a02a03RestoreChildren.test.js`, `tests/mission/a02a03RestoreJourney.test.js` (+2)
- `template_project/.claude/hooks/owner-stop-gate.mjs` used by `tests/contract/v4StopReplacement.test.js`, `tests/decision/acceptStopAndGateway.test.js`, `tests/hooks/ownerStopPreToolGate.test.js` (+2)
- `template_project/.claude/hooks/protect-files.mjs` used by `tests/contract/v4StopReplacement.test.js`, `tests/hooks/bugHunt5293L3ProtectFiles.test.js`, `tests/hooks/bugHunt5293L3Round2ProtectPaths.test.js` (+1)
- `template_project/.claude/hooks/sol-review-gate.mjs` used by `tests/trace/b21/v5-14-owner-choice.test.js`, `tests/trace/b27/d-host-choice.test.js`, `tests/trace/b48/l5-sol-blocked-message.test.js`
- `template_project/.claude/hooks/delegation-gate.mjs` used by `tests/hooks/delegationGate.test.js`
- `template_project/.claude/hooks/record-execution.mjs` used by `tests/handoff/taskClaimWiring.test.mjs`, `tests/hooks/adaptiveDecompositionWiring.test.js`

## Mirrors and tests
- tests (92): `tests/core/bugHunt5293L5Runtime.test.js`, `tests/core/memoryValidity.test.js`, `tests/core/memoryWriteGate.test.js`, `tests/core/observability/c91Observability.test.js`, `tests/core/observability/outcomes.test.js`, `tests/docs/memoryInventory.test.js`, `tests/e2e/journeys/journeysAtoD.test.js`, `tests/handoff/cycle21/runCursorTerminalPhase.test.mjs`, ...

## Notes naming this module
- [docs/MEMORY.md:21] [2026-11-15] Edit graph 3.5.2: template_project/.claude/ukit/index/edit-graph.mjs + template_project/.claude/hooks/edit-hint.mjs attach notes by the paths a note names; bench scripts/bench/edit-hint-history.mjs. Detail: docs/me...
- [docs/memory/memory-system.md:9] [2026-11-15] Edit graph 3.5.2: template_project/.claude/ukit/index/edit-graph.mjs builds .cache/index/edit-graph.json with the index; template_project/.claude/ukit/runtime/memory-lanes.mjs attaches notes to a file by the paths ...

## Evidence
- built from: .cache/index/edit-graph.json, .cache/index/symbols.json, 41 file(s) under `template_project/.claude/hooks`
- notes: docs/MEMORY.md:21, docs/memory/memory-system.md:9

## Agent notes (fill in; kept across rebuilds)
<!-- ukit-topic:agent-start -->
_Not filled in. The agent working in this module may replace this line with what it learned; keep it short and cite files._
<!-- ukit-topic:agent-end -->
