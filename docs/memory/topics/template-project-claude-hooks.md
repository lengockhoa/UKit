# Topic: template_project/.claude/hooks
<!-- ukit-topic dir=template_project/.claude/hooks fingerprint=d5427dacc1fe319353073eb6c8a8a298c150cb29 files=37 -->

Generated skeleton for `template_project/.claude/hooks` (37 files, built 2026-11-28). Facts below come from the index, the edit graph and cited notes; rebuild with `ukit memory topic build template_project/.claude/hooks`. If the module changed since the build the page is stale: verify before relying on it.

## What it is for
- `template_project/.claude/hooks/record-execution.mjs`: record-execution.mjs — C40 TASK-004 dual-mode port of record-execution.sh (SPEC §FR-004, §8): persist session-scoped source/write/verification receipts through ukit/runtime/execution-ledg...
- `template_project/.claude/hooks/edit-hint.mjs`: edit-hint.mjs — PostToolUse Edit|Write chain step (advisory, always code 0). After a successful edit of file X, hands the MODEL the edit-graph hint once per file per task (mirror to fix, ...
- `template_project/.claude/hooks/delegation-gate.mjs`: delegation-gate.mjs — PreToolUse chain step (in-proc `runHook(ctx)`, Claude Code). Turns the feature-implementation Playbook's "delegate the coding to Tier 2" requirement from
- `template_project/.claude/hooks/stop-failure-rescue.mjs`: stop-failure-rescue.mjs - StopFailure chain step (detect + record only, always code 0, fail-open). Classifies the failure, appends a redacted event to .ukit/storage/rescue/events.jsonl (r...
- `template_project/.claude/hooks/block-dangerous.mjs`: block-dangerous.mjs — C40 TASK-003 port of block-dangerous.sh into a dual-mode module (SPEC §FR-006, §8): * `runHook(ctx)` — in-proc chain step. ctx = { payload, payloadText,
- `template_project/.claude/hooks/sensitive-data-guard.mjs`: sensitive-data-guard.mjs — C40 TASK-002 port of sensitive-data-guard.sh's inline-node scan + salvage glue into a dual-mode module (SPEC §FR-005, §8): * `runHook(ctx)` — in-proc chain step...

## Key files
- `template_project/.claude/hooks/record-execution.mjs` exports isDirectRun, runHook; imported by 5+ file(s)
- `template_project/.claude/hooks/edit-hint.mjs` exports runHook; imported by 4 file(s)
- `template_project/.claude/hooks/delegation-gate.mjs` exports isSourceTarget, runHook, scanBashMutations; imported by 2 file(s)
- `template_project/.claude/hooks/stop-failure-rescue.mjs` exports appendEvent, runHook; imported by 2 file(s)
- `template_project/.claude/hooks/block-dangerous.mjs` exports isDirectRun, runHook; imported by 1 file(s)
- `template_project/.claude/hooks/sensitive-data-guard.mjs` exports isDirectRun, runHook; imported by 1 file(s)
- `template_project/.claude/hooks/mission-capture.mjs` exports runHook; imported by 1 file(s)
- `template_project/.claude/hooks/owner-stop-gate.mjs` exports runHook; imported by 1 file(s)
- `template_project/.claude/hooks/post-compact-observe.mjs` exports runHook; imported by 1 file(s)
- `template_project/.claude/hooks/session-episode-start.mjs` exports runHook; imported by 1 file(s)
- `template_project/.claude/hooks/shell-watch.mjs` exports runHook; imported by 1 file(s)
- `template_project/.claude/hooks/observability-emit.mjs` exports runHook; imported by 0 file(s)
- `template_project/.claude/hooks/sol-review-gate.mjs` exports runHook; imported by 0 file(s)
- `template_project/.claude/hooks/auto-allow-bash.sh`; imported by 0 file(s)
- ... 22 more file(s) under `template_project/.claude/hooks`.

## Entry points (imported from outside the module)
- `template_project/.claude/hooks/record-execution.mjs` used by `tests/handoff/taskClaimWiring.test.mjs`, `tests/hooks/adaptiveDecompositionWiring.test.js`, `tests/hooks/operationalCompletionRegression.test.js` (+2)
- `template_project/.claude/hooks/edit-hint.mjs` used by `tests/core/memoryValidity.test.js`, `tests/core/memoryWriteGate.test.js`, `tests/hooks/editHint.test.js` (+1)
- `template_project/.claude/hooks/delegation-gate.mjs` used by `tests/hooks/delegationGate.test.js`
- `template_project/.claude/hooks/stop-failure-rescue.mjs` used by `tests/rescue/injection.test.js`, `tests/rescue/rescueHooks.test.js`
- `template_project/.claude/hooks/block-dangerous.mjs` used by `tests/hooks/blockDangerousHeredoc.test.js`
- `template_project/.claude/hooks/sensitive-data-guard.mjs` used by `tests/hooks/operationalCompletionRegression.test.js`
- `template_project/.claude/hooks/mission-capture.mjs` used by `tests/mission/hooks.test.js`
- `template_project/.claude/hooks/owner-stop-gate.mjs` used by `tests/hooks/ownerStopPreToolGate.test.js`

## Mirrors and tests
- tests (34): `tests/bench/editHintHistory.test.js`, `tests/consistency/packedImportClosure.test.js`, `tests/consistency/sessionBootEmitParity.test.js`, `tests/core/memoryValidity.test.js`, `tests/core/memoryWriteGate.test.js`, `tests/docs/memoryInventory.test.js`, `tests/handoff/taskClaimWiring.test.mjs`, `tests/hooks/adaptiveDecompositionWiring.test.js`, ...

## Notes naming this module
- [docs/MEMORY.md:21] [2026-11-15] Edit graph 3.5.2: template_project/.claude/ukit/index/edit-graph.mjs + template_project/.claude/hooks/edit-hint.mjs attach notes by the paths a note names; bench scripts/bench/edit-hint-history.mjs. Detail: docs/me...
- [docs/memory/memory-system.md:9] [2026-11-15] Edit graph 3.5.2: template_project/.claude/ukit/index/edit-graph.mjs builds .cache/index/edit-graph.json with the index; template_project/.claude/ukit/runtime/memory-lanes.mjs attaches notes to a file by the paths ...

## Evidence
- built from: .cache/index/edit-graph.json, .cache/index/symbols.json, 37 file(s) under `template_project/.claude/hooks`
- notes: docs/MEMORY.md:21, docs/memory/memory-system.md:9

## Agent notes (fill in; kept across rebuilds)
<!-- ukit-topic:agent-start -->
_Not filled in. The agent working in this module may replace this line with what it learned; keep it short and cite files._
<!-- ukit-topic:agent-end -->
