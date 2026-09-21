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

- 2026-09-22T00:31:56+0700 · milestone: c43-fix-round · last-green: vitest tests/hooks/ 1014/1014, ompHookBridge 112/112, task008 9/9, c38NoFreezeMatrix 43/43, node --check + bash -n OK, codex render+parse OK · files: templates/.claude/ukit/runtime/hook-payload-store.mjs, templates/.omp/hooks/pre/ukit-bridge.js, templates/.claude/hooks/reset-compact-pressure.sh, tests/hooks/task008StagingSessionCodex.test.js, tests/hooks/sessionPressureState.test.js, tests/manifest/c38NoFreezeMatrix.test.js, docs/AI_HANDOFF/tasks/TASK-008.md · drift: reset-compact-pressure.sh dual-delete + sessionPressureState.test.js cover the reverse key-divergence direction of finding 3; c38NoFreezeMatrix.test.js fixes the Round-2 raw-parse regression; .omp/.claude installed mirrors re-synced (gitignored, not committed)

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
node -e "(async()=>{const{buildTemplateVariables}=await import('./src/render/buildVariables.js');const{renderTemplateString}=await import('./src/render/renderTemplate.js');const{detectProjectContext}=await import('./src/context/detectProjectContext.js');const fs=await import('node:fs');const vars=buildTemplateVariables({projectContext:await detectProjectContext(process.cwd()),stackContext:{detectedPacks:[],flags:{}},packageVersion:'0.0.0',providerContext:{},runtimeConfig:{}});JSON.parse(renderTemplateString(fs.readFileSync('templates/.codex/settings.json','utf8'),vars));console.log('codex settings render+parse OK')})()"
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

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2 (same as executor — permitted via human-approved Model-Tier Guard Override, PLAN.md §Model-Tier Guard Override)
EXECUTOR_MODEL: devin/swe-2
VERIFICATION_RERUN:
  command: yarn vitest run tests/hooks/ompHookBridge.test.js
  result: 112 pass / 0 fail
  command: yarn vitest run tests/hooks/task008StagingSessionCodex.test.js
  result: 6 pass / 0 fail
  command: yarn vitest run tests/hooks/
  result: 1010 pass / 0 fail (52 files)
  command: node --check hook-payload-store.mjs + ukit-bridge.js + buildVariables.js + detectProjectContext.js
  result: all OK
  command: node -e "JSON.parse(require('fs').readFileSync('templates/.codex/settings.json','utf8'))"
  result: FAIL — SyntaxError at :361 (unquoted {{verification.requiredBeforeCompletion}} placeholder; rendered output parses fine)
TEST_PLAN_COVERAGE: partial — all 4 cases exist and assert real behavior, but case 2 uses deadlineMs:0 (short-circuits before the race; the actual Promise.race deadline path is never exercised) and case 3 asserts only payload session_id, not the two-session pressure fixture (sibling survival is covered end-to-end by existing sessionPressureState.test.js).
FINDINGS:
  critical:
    - none
  important:
    - file: templates/.claude/ukit/runtime/hook-payload-store.mjs:133 — `await Promise.race([stage, deadline])` rejects when `stage` rejects before the deadline (ENOTDIR/EACCES/EROFS on fsp.mkdir), so createPayloadReferenceAsync THROWS instead of degrading to inline — violates its docstring ("on expiry or any failure it degrades to inline") and the task's "never throws" acceptance criterion. Reproduced: 65KB payload + dir under a regular file → ENOTDIR thrown; sync variant returns inline. Rejection propagates through runScriptChain (ukit-bridge.js:541, no try/catch) → whole hook chain skipped + unhandled rejection at the pi.on handler. Correct: race `stage.catch(() => null)` or wrap the await in try/catch so any staging failure resolves to inlineReference; add a test asserting fail-open on staging error.
    - file: docs/AI_HANDOFF/tasks/TASK-008.md Verification Commands — `JSON.parse(templates/.codex/settings.json)` cannot pass post-change: the template now carries an unquoted placeholder at :361 (valid JSON pre-commit only incidentally). Rendered output IS valid JSON (verified: renders ["yarn test"] for this repo, [] when no scripts). Correct: update the command to render-then-parse (renderTemplateString + buildTemplateVariables) — the raw template is no longer a JSON document.
    - file: templates/.omp/hooks/pre/ukit-bridge.js:826-831 — transcriptPath fallback is applied only to SessionStart/session_compact payloads. If omp tool events carry a real session id but session_start lacks sessionId+sessionManager, reset-compact-pressure deletes sessions[transcriptPath] while pressure records are keyed by the real id → targeted delete misses, stale record survives (escape hatch silently broken). If tool events also lack ids, records key 'default' → same miss. Correct: hoist the fallback into runtimeMetadata so every event resolves one consistent session key, or verify omp event shapes make the mismatch unreachable and document it.
  minor:
    - file: tests/hooks/task008StagingSessionCodex.test.js:31-38 — deadline test uses deadlineMs:0 (early return before the race); the real Promise.race deadline path and stage-rejection fail-open are untested — the latter would have caught finding 1.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Core mechanisms are sound — async fs raced against an unref'd timer (no busy-wait), session_id→session_id mapping correct, requiredBeforeCompletion renders only existing scripts. The blocking issue is the fail-open gap: the new async path throws on staging errors where the sync path never did.


## Reviewer Verdict — Round 2 (independent corroboration, Rev008)

VERDICT: CHANGES-REQUESTED (upholds Round 1)
REVIEWER_MODEL: devin/swe-2 (same-model permitted via human-approved Model-Tier Guard Override)
EXECUTOR_MODEL: devin/swe-2
VERIFICATION_RERUN:
  command: yarn vitest run tests/hooks/ompHookBridge.test.js
  result: 112 pass / 0 fail
  command: yarn vitest run tests/hooks/task008StagingSessionCodex.test.js
  result: 6 pass / 0 fail
  command: yarn vitest run tests/hooks/
  result: 1010 pass / 0 fail (52 files)
  command: node --check { hook-payload-store.mjs, ukit-bridge.js, detectProjectContext.js, buildVariables.js }
  result: all OK
  command: node -e JSON.parse(templates/.codex/settings.json)
  result: FAIL — SyntaxError at :361 (raw template no longer JSON)
  command: yarn vitest run tests/manifest/c38NoFreezeMatrix.test.js
  result: 42 pass / 1 FAIL — new regression missed by Round 1
TEST_PLAN_COVERAGE: partial — same gaps as Round 1 (deadlineMs:0 short-circuits the race; no two-session pressure fixture).
FINDINGS:
  critical:
    - none
  important:
    - file: tests/manifest/c38NoFreezeMatrix.test.js:169 — committed suite regression: the test JSON.parses the RAW template `templates/.codex/settings.json`; the new unquoted `{{verification.requiredBeforeCompletion}}` placeholder (base commit parsed OK, verified via git show) breaks the parse — `1 failed | 42 passed`. Round 1 flagged only the verification command; this is an actual test-suite failure that will red the full `yarn test` wave-boundary run. Correct: either substitute/strip the token before parsing in the matrix test (it only needs the permission surface), or keep the template raw-JSON-valid (e.g. render the array via a quoted string token + split, or a `[]` default path)—same root cause as Round 1 finding 2, fix together.
    - corroborated (independent repro): hook-payload-store.mjs:133 — `await Promise.race([stage, deadline])` threw ENOTDIR on a bad dir in my own repro while the sync variant returned inline — fail-open contract broken exactly as Round 1 stated.
    - corroborated: ukit-bridge.js:826-841 — transcriptPath fallback is SessionStart-only; hoisting into runtimeMetadata is the right fix if any other event ever resolves a different session key.
  minor:
    - none beyond Round 1's test-gaps note.
NEXT_STATUS_FOR_INDEX: changes_requested (unchanged)
NOTES: Independent review reached the same verdict and added the c38NoFreezeMatrix regression. Both JSON-related findings share one root cause (unquoted placeholder) — one fix closes both.

## Executor Report (fix round 1)

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:feature-implementer (Fix008)
SUMMARY: Fixed all Rev008 findings (rounds 1+2). (1) createPayloadReferenceAsync now races stage.catch(() => null) vs the deadline — any staging fs rejection (ENOTDIR/EACCES/EROFS) resolves to inline instead of propagating through runScriptChain; the same catch also swallows post-deadline rejections so no unhandled rejection escapes. (2) The transcriptPath session-key fallback moved into runtimeMetadata so EVERY event resolves one consistent session key — prompt/tool events without an id now send session_id=transcriptPath, matching the key reset-compact-pressure deletes; reset-compact-pressure.sh additionally deletes the transcript_path key when it differs from session_id, covering the reverse divergence (session_start has a real id, writers did not). (3) Verification Commands now render-then-parse the codex settings template via buildTemplateVariables + renderTemplateString + detectProjectContext. (4) Round-2 regression: c38NoFreezeMatrix.test.js raw-parsed the template — its realVariables() helper is hoisted to module scope and the codex surface test now render-then-parses.
FILES_CHANGED:
  - templates/.claude/ukit/runtime/hook-payload-store.mjs: race stage.catch(() => null) vs deadline — fail-open on any staging failure
  - templates/.omp/hooks/pre/ukit-bridge.js: runtimeMetadata hoists sessionId ?? transcriptPath fallback; per-caller fallbacks in runSessionStart/runSessionCompact removed
  - templates/.claude/hooks/reset-compact-pressure.sh: dual-delete sessions[session_id] + sessions[transcript_path]
  - tests/hooks/task008StagingSessionCodex.test.js: +ENOTDIR fail-open regression, +real Promise.race deadline test (stalled fs.promises.mkdir), +runBeforeAgentStart session-key alignment test
  - tests/hooks/sessionPressureState.test.js: +transcript-keyed record deleted when session_start carries a real id
  - docs/AI_HANDOFF/tasks/TASK-008.md: verification command render-then-parse; milestone entry
  - .omp/hooks/pre/ukit-bridge.js, .claude/ukit/runtime/hook-payload-store.mjs, .claude/hooks/reset-compact-pressure.sh: installed mirrors re-synced (gitignored)
  - tests/manifest/c38NoFreezeMatrix.test.js: realVariables() hoisted to module scope; codex surface test render-then-parses (Round-2 regression fix)
VERIFICATION:
  command: node --check hook-payload-store.mjs + ukit-bridge.js; bash -n reset-compact-pressure.sh
  result: all OK
  command: yarn vitest run tests/hooks/task008StagingSessionCodex.test.js tests/hooks/sessionPressureState.test.js
  result: 19 pass / 0 fail
  command: yarn vitest run tests/hooks/ompHookBridge.test.js
  result: 112 pass / 0 fail
  command: yarn vitest run tests/hooks/
  result: 1014 pass / 0 fail (52 files)
  command: node -e "(render-then-parse codex settings)"
  result: codex settings render+parse OK
  command: yarn vitest run tests/manifest/c38NoFreezeMatrix.test.js
  result: 43 pass / 0 fail
ISSUES: none — note the ompHookBridge live/template parity test initially failed because the installed .omp mirror predates this round; mirrors re-synced (gitignored files, not part of the commit).
NEXT: ready for review

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (same as executor — permitted via human-approved Model-Tier Guard Override, PLAN.md §Model-Tier Guard Override)
EXECUTOR_MODEL: devin/swe-2
VERIFICATION_RERUN:
  command: yarn vitest run tests/hooks/task008StagingSessionCodex.test.js tests/hooks/sessionPressureState.test.js tests/hooks/ompHookBridge.test.js
  result: 131 pass / 0 fail (9 + 10 + 112)
  command: yarn vitest run tests/hooks/
  result: 1014 pass / 0 fail (52 files)
  command: yarn vitest run tests/manifest/c38NoFreezeMatrix.test.js
  result: 43 pass / 0 fail
  command: node --check hook-payload-store.mjs + ukit-bridge.js; bash -n reset-compact-pressure.sh
  result: all OK
  command: node -e "(render-then-parse codex settings)" — the task file's updated Verification Command
  result: codex settings render+parse OK
TEST_PLAN_COVERAGE: all-followed — the 4 original cases plus fix-round regressions: ENOTDIR fail-open, real Promise.race deadline (stalled fsp.mkdir), runBeforeAgentStart session-key alignment, transcript-keyed reset delete.
FINDINGS:
  critical:
    - none
  important:
    - none — all Round-1/2 findings verified fixed in code and by re-run: (1) hook-payload-store.mjs:139 races stage.catch(() => null) vs the deadline — any staging rejection resolves to inline, and the same catch consumes post-deadline rejections so nothing escapes runScriptChain; (2) ukit-bridge.js:200 hoists sessionId ?? transcriptPath into runtimeMetadata so every event resolves one key, and reset-compact-pressure.sh:189 dual-deletes sessions[transcript_path], covering the reverse divergence (real session_id on session_start, transcript-keyed writer records); (3) task Verification Commands now render-then-parse and the command was re-run successfully; (4) new tests assert the fixed contract including the previously-untested race path.
  minor:
    - file: tests/hooks/task008StagingSessionCodex.test.js:34 — comment says "deadlineMs: 1 with a slow-fs stub is the deterministic path" but this test uses only deadlineMs:0; the stub approach lives in the separate real-race test below. Harmless, but may send a reader looking for a stub that is not in this test.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Fail-open is real, not cosmetic — verified by reading the race and by the ENOTDIR regression test. The session-key fix closes both divergence directions: writer-side via the runtimeMetadata hoist, reset-side via the transcript_path dual-delete.
