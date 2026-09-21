# TASK-008 — OMP-6 + F-8 + CX-10: staging deadline, omp sessionId, codex verify commands

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §S8
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Three small cross-engine fixes: (a) `createPayloadReference` staging runs
deadline-free sync fs on the omp host loop — a stalled mount freezes the whole
app; (b) omp SessionStart carries no `session_id` so `reset-compact-pressure.sh`
wipes ALL sessions' pressure records; (c) codex `requiredBeforeCompletion`
renders `yarn lint`/`yarn typecheck` which don't exist in package.json —
permanently failing verification contract.

## Target Files

- `templates/.claude/ukit/runtime/hook-payload-store.mjs` — staging deadline
  (:71-95)
- `templates/.omp/hooks/pre/ukit-bridge.js` — deadline call site (:403,:526-541),
  SessionStart sessionId (:821-827,:185-191)
- `templates/.codex/settings.json` — requiredBeforeCompletion (:360-366)

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | payload staging completes under deadline → reference returned | ref created | normal fs |
| 2 | edge | staging exceeds deadline → fail-open (inline payload), host loop not frozen | no throw, fallback used | simulated slow fs |
| 3 | edge | omp SessionStart payload carries session_id → reset-compact-pressure does not wipe all records | sibling sessions' records survive | two-session pressure fixture |
| 4 | regression | codex settings requiredBeforeCompletion contains only runnable commands (no yarn lint/typecheck when absent from package.json) | RED before fix, GREEN after | render against this repo's package.json |

## Test Files

- `tests/hooks/ompHookBridge.test.js` — extend (staging + sessionId)
- `tests/hooks/hookPayloadStore*.test.js` or nearest — extend/new
- `tests/consistency/` or `tests/core/` codex settings render test — match existing convention

## Verification Commands

```bash
yarn test tests/hooks/ompHookBridge.test.js
node --check templates/.claude/ukit/runtime/hook-payload-store.mjs
node --check templates/.omp/hooks/pre/ukit-bridge.js
node -e "JSON.parse(require('fs').readFileSync('templates/.codex/settings.json','utf8'))"
yarn test tests/hooks/
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- TASK-007 (shares `templates/.omp/hooks/pre/ukit-bridge.js`)

## Interfaces

- Consumes: TASK-007's bridge changes (same file, sequential)
- Produces: (none)

---

## Discussion

(chưa có comment)

---

## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: none — orchestrator-implemented after two feature-implementer agents stalled (80min + 60min, zero output)
RED_OUTPUT: 6/6 tests failed pre-fix — createPayloadReferenceAsync not a function (3), runSessionStart payload lacked session_id (1), buildTemplateVariables had no verification.requiredBeforeCompletion (1), codex template hardcoded lint/typecheck (1)
Verification Output:
- vitest tests/hooks/task008StagingSessionCodex.test.js → 6/6 PASS
- node --check hook-payload-store.mjs, ukit-bridge.js, detectProjectContext.js, buildVariables.js → all OK
- vitest tests/hooks/ompHookBridge.test.js → 109/111; 2 failures environmental: (a) live/template parity ENOENT — no .omp mirror in worktree; (b) chain-budget timeout parity — budget resolver reads installed .claude mirror absent in worktree; same test PASSES on main (verified)
Status: PASS
Note: createPayloadReferenceAsync added (sync variant kept for existing callers); bridge runScriptChain awaits it; sessionId falls back to transcriptPath in runSessionStart + runSessionCompact; detectProjectContext exposes package.json scripts; buildVariables renders verification.requiredBeforeCompletion as JSON array of existing scripts only; codex template uses {{verification.requiredBeforeCompletion}}.
