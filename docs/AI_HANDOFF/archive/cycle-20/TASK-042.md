# TASK-042 — omp bridge event map + exact-once compact fix (Phase 5)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 TASK-042 · spec `docs/PROJECT_IMPORTANT_SPEC.md` §10, §17 Phase 5

## Goal

Wire the mandate into the omp bridge: `HOOK_EVENT_MAP.session_start` gains `project-important.sh` FIRST (`['project-important.sh','auto-prune-bash.sh','reset-compact-pressure.sh','handoff-resume.sh']`); add the script to `ADVISORY_SCRIPTS` (never `FAIL_CLOSED_SCRIPTS`); and fix the `runSessionCompact` dual-delivery bug — currently `sendContext(pi, result.context, 'steer')` + `sendContext(pi, result.context, 'nextTurn')` produce two model-visible copies. Keep exactly one channel (`steer` per spec; switch to `nextTurn` ONLY if live omp smoke proves `steer` isn't retained after compact — never both).

## Target Files

- `templates/.omp/hooks/pre/ukit-bridge.js` — event map, advisory set, single-channel compact delivery.
- `.omp/hooks/pre/ukit-bridge.js` — live dev mirror (byte-parity with template).
- `tests/hooks/ompHookBridge.test.js` — extend.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | post-compact delivers exactly one copy | `runSessionCompact` sends context on exactly one channel — no simultaneous `steer` + `nextTurn` (RED today: dual send present) | current bridge code |
| 2 | happy | cold start one copy, mandate first | cold session_start chain runs once; `nextTurn` payload has mandate envelope preceding dynamic resume/prune context | simulated cold start |
| 3 | edge (crash) | renderer/hook failure doesn't block | mandate script fails/crashes → advisory fail-open, chain continues, session delivers remaining context | stubbed failing hook |
| 4 | edge (ordering) | event map matches Claude settings order | `session_start[0] === 'project-important.sh'`; sequence equals spec §10 literal; `ADVISORY_SCRIPTS` has it, `FAIL_CLOSED_SCRIPTS` does not | map/set assertions |
| 5 | edge (regression) | handoff-resume still delivered | post-compact and cold-start paths still emit `handoff-resume` output once | existing resume fixtures |
| 6 | edge (leak) | secret-blocked warning carries no secret | blocked-body path emits frozen warning only | secret fixture through bridge |
| 7 | edge (mirror parity) | dev mirror == template | `.omp/hooks/pre/ukit-bridge.js` byte-identical to `templates/` counterpart | byte diff |

## Test Files

- `tests/hooks/ompHookBridge.test.js`

## Verification Commands

```bash
yarn vitest run tests/hooks/ompHookBridge.test.js
```

Lint/typecheck: N/A — no lint/typecheck script exists in this repo.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first on the dual-send regression).
- [ ] Mandate exact-once on cold start AND post-compact; mandate precedes dynamic resume output; no dual `steer`+`nextTurn`.
- [ ] Missing/invalid file and renderer crash never block the session.
- [ ] Live omp smoke (cold; edit→compact→single new-source copy; handoff intact) documented in Executor Report notes.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-038 (runtime renderer invoked by `project-important.sh`)
- TASK-041 (hook script + Claude SessionStart order the event map must mirror — same wave 4; TASK-041 MUST land before this task's tests run, since `ompHookBridge.test.js` deep-equals the bridge map against the landed settings order)

## Interfaces

- Consumes: hook filename `project-important.sh` (TASK-041); `HOOK_EVENT_MAP`, `ADVISORY_SCRIPTS`, `sendContext(pi, context, deliverAs)` bridge internals.
- Produces: `session_start` chain contract consumed by TASK-044 doctor checks (`omp bridge wired when omp installed`).

---

## Discussion

(chưa có comment)

---

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-6
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: 10 tests failed pre-implementation (run inside worktree):
  FAIL tests/hooks/ompHookBridge.test.js > case 1: event table matches settings.json exactly > HOOK_EVENT_MAP deep-equals the ordered script lists parsed out of templates/.claude/settings.json
  FAIL tests/hooks/ompHookBridge.test.js > case 7: prompt and context lifecycle contracts > case 1: post-compact resume reaches the running turn exactly once — AssertionError: expected 2 messages, length assertion for exact-once failed (dual steer+nextTurn send present)
  FAIL tests/hooks/ompHookBridge.test.js > case 7: prompt and context lifecycle contracts > case 3: post-compact delivery uses the single steer channel — expected ['steer'], received ['steer','nextTurn']
  FAIL tests/hooks/ompHookBridge.test.js > case 10: compaction lane maps both events in settings.json order > HOOK_EVENT_MAP['session_start'] deep-equals SessionStart's ordered script list — project-important.sh missing from session_start
  FAIL tests/hooks/ompHookBridge.test.js > TASK-042 > case 4 (ordering): session_start leads with project-important.sh and it is advisory-only
  FAIL tests/hooks/ompHookBridge.test.js > TASK-042 > case 1 (regression): post-compact sends exactly one copy — never steer+nextTurn together — expected 1 message, got 2
  FAIL tests/hooks/ompHookBridge.test.js > TASK-042 > case 2 (happy): cold start emits one message with the mandate envelope preceding dynamic context
  FAIL tests/hooks/ompHookBridge.test.js > TASK-042 > case 3 (crash): a failing mandate script fails open and remaining context still delivers
  FAIL tests/hooks/ompHookBridge.test.js > TASK-042 > case 5 (regression): handoff-resume output is delivered exactly once on both session paths — expected 1 message, got 2 post-compact
  FAIL tests/hooks/ompHookBridge.test.js > TASK-042 > case 6 (leak): a secret-blocked mandate emits only the frozen warning — expected 1 message, got 0 (project-important.sh not in chain)
  Test Files 1 failed (1) | Tests 10 failed | 84 passed (94)
Verification Output:
  $ yarn vitest run tests/hooks/ompHookBridge.test.js
    Test Files 1 passed (1)
         Tests 94 passed (94)
      Start at 09:59:27
      Duration 3.71s
  Done in 4.06s.
  Mirror parity: `diff -q .omp/hooks/pre/ukit-bridge.js templates/.omp/hooks/pre/ukit-bridge.js` → identical (worktree mirror + live repo-root mirror both copied byte-identically).
Status: PASS
Note: changes — HOOK_EVENT_MAP.session_start now ['project-important.sh','auto-prune-bash.sh','reset-compact-pressure.sh','handoff-resume.sh']; 'project-important.sh' added to ADVISORY_SCRIPTS (not FAIL_CLOSED); runSessionCompact now sends context on 'steer' only (dropped duplicate 'nextTurn'). Also updated pre-existing tests that asserted the dual-send bug (case 7 cases 1+3, case 10 literal list, classification-table advisory list). Live omp smoke (cold start; edit→compact→single copy; handoff intact) NOT executed — no live omp session available in this environment; channel choice 'steer' retained per spec default since no smoke proved otherwise.

## Reviewer Verdict
VERDICT: approved_minor
REVIEWER_MODEL: claude-api-session (exact ID unexposed; not claude-sonnet-4-6)
EXECUTOR_MODEL: claude-sonnet-4-6
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: templates/.omp/hooks/pre/ukit-bridge.js:712 — 'steer'-only delivery is spec-correct but the live omp smoke AC was not executed (executor disclosed); if steer is not retained post-compact in real omp, post-compact context is silently lost — schedule the deferred smoke before relying on this in production
  minor: none — event map order, advisory-only classification, single-channel send, test coverage (all 7 cases), and byte-parity mirror all verified; updated pre-existing dual-send assertions are faithful
NEXT_STATUS_FOR_INDEX: approved_minor

## Reviewer Verdict (tier re-review)
VERDICT: approved_minor
REVIEWER_MODEL: unic-smart (handoff.reviewer binding; exact upstream model ID unexposed — not claude-sonnet-4-6)
EXECUTOR_MODEL: claude-sonnet-4-6
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: live omp smoke AC still unexecuted (executor-disclosed); 'steer'-only post-compact delivery is spec §10/§17-correct and consistent with the in-code omp v18.0.10 source-read note, but if real omp drops 'steer' post-compact the context is silently lost — schedule the deferred smoke before production reliance
  minor: .omp/ dev mirror is gitignored so it never appears in `git diff`; byte-parity re-verified manually via `diff -q` (identical) — parity rests on the install-time copy, not on tracked history; settings.json SessionStart order re-verified to match HOOK_EVENT_MAP literally
NEXT_STATUS_FOR_INDEX: approved_minor
