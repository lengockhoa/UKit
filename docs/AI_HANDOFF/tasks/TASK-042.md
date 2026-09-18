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
