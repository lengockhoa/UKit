# TASK-005 — Failure-surface audit → docs/AI_REPORT/AI_FREEZE_AUDIT.md

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 item 5
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 (all), FR-005
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Deliver `docs/AI_REPORT/AI_FREEZE_AUDIT.md`: every failure surface that can
stall, prompt, or silently wait — audited with a per-surface verdict and the
evidence backing it. Surfaces already fixed by TASK-001..004 are recorded as
`fixed`; surfaces verified healthy get `healthy-verified` + the evidence
(planner's notes in SPEC §1.5 are the starting point, not the verdict);
host-side items get `host-side-can't-fix` + the guidance surface that covers
them; anything unfixed gets `needs_breakdown`.

## Target Files

- `docs/AI_REPORT/AI_FREEZE_AUDIT.md` — new report. Required rows (minimum):
  completion-gate.sh + stop-coordinator.mjs + execution-ledger.mjs
  (continuation cap UX — each cap release is user-visible? confirm); all
  PreToolUse gates incl. truncated-stdin behavior post-TASK-003 — MUST include
  an explicit row proving the unrecoverable-truncated path emits `deny` under
  Claude Code `bypassPermissions` (the review-R1-1 residual fail-open: `ask`
  auto-approves there; verify no `ask` remains on fail-closed-gate degraded
  paths, with test evidence);
  auto-allow-bash lock-skip path; verification-guard, stale-spec-guard,
  handoff-model-guard, skill-router (20s timeouts), task-watchdog,
  vision-router, context-window-guard; session hooks (project-important,
  auto-prune-bash, reset-compact-pressure, handoff-resume, session-episode,
  reinject-context); omp bridge ask/transport paths; `.omp/config.yml` +
  `opencode.json` approval surfaces post-TASK-001; the harness
  tool-call-serialization bug (observed live this cycle — recorded as
  host-side with the TASK-004 guidance mitigation); silent-API-wait surface
  (host-owned; TASK-004 guidance covers the model side).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | report exists with every required surface row | all surfaces listed above present with a verdict | read report |
| 2 | edge | every verdict is one of the four allowed labels | no surface left unverdicted | parse verdict column |
| 3 | regression | `fixed` rows cite the TASK-00x that fixed them | traceability | cross-ref check |

## Test Files

- `tests/consistency/c33FreezeAudit.test.js` — new; table/surface checks.
  (Doc-contract test only — the audit itself is evidence prose.)

## Verification Commands

```bash
yarn test tests/consistency/c33FreezeAudit.test.js
yarn test:release-core   # floor + boundary net
```

## Acceptance Criteria

- [ ] Every listed surface has a verdict + evidence pointer (file:line or test).
- [ ] `needs_breakdown` rows name the concrete follow-up; none silently dropped.
- [ ] Report distinguishes hook-side fixes from host-side can't-fix items.
- [ ] Reviewer verdict APPROVED/APPROVED-WITH-MINOR.

## Dependencies

- TASK-001, TASK-002, TASK-003, TASK-004 (records their outcomes as `fixed`).

## Interfaces

- Consumes: TASK-001 prompt-surface diff, TASK-002 ask-visibility change,
  TASK-003 `ukit_salvage_tool_field` contract, TASK-004 `## Stall & Wait
  Reporting` marker; SPEC §1 verified-evidence notes.
- Produces: `docs/AI_REPORT/AI_FREEZE_AUDIT.md` — the user-facing deliverable.

---

## Discussion

### 2026-09-20 · planner · unic-smart (orchestrator lane)
"Healthy-verified" requires evidence, not vibes: cite the defense mechanism
(deadline, breaker, dedupe) + file:line. If a surface can't be verified inside
the task budget, mark `needs_breakdown` — do not guess. Symptom-1 residual
(model stops between prompts on non-routed chat) must get an explicit verdict
row even if the verdict is `host-side-can't-fix`.

---

<!--
Executor Report / Reviewer Verdict appended below.
-->
