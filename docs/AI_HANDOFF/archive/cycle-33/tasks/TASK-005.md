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

## Executor Report
EXECUTOR_TOOL: Claude Code (Bash harness)
EXECUTOR_MODEL: claude-sonnet-4-5
EXECUTOR_SUBAGENT: -
RED_OUTPUT: audit task — no new-behavior RED. Post-fix verification found a REGRESSION instead: `yarn test tests/manifest/c33ApprovalSurface.test.js` → 27 failed / 7 passed ("AssertionError: expected 'ask' to be 'allow'") because wave-2 commit 405cc64b had reverted TASK-001/002's template + bridge + test changes; restored via `git checkout a00f0c44 -- templates/.omp/config.yml templates/.omp/hooks/pre/ukit-bridge.js templates/adapter-presets/opencode/opencode.template.json tests/hooks/ompHookBridge.test.js`.
Verification Output:
- `yarn test tests/consistency/c33FreezeAudit.test.js` → Test Files 1 passed (1); Tests 6 passed (6). All 6 contract checks green (surface coverage, verdict labels, fixed-row TASK citations, needs_breakdown follow-ups, bypassPermissions deny row, hook-vs-host split).
- `yarn test:release-core` → Test Files 4 failed / 180 passed (184); Tests 4 failed / 2869 passed (2873). The 4 remaining failures are pre-existing environment state identical on the main repo baseline (verified by running the same files there): tests/core/packageVersion.test.js (live .ukit/storage/config.json still 2.6.9 vs package 2.6.11), tests/core/autoCompactWindow.test.js (installed settings.json carries unrendered `{{compact.autoCompactWindow}}`), tests/integration/installPipeline.test.js ("installs shared route/output reuse guidance for the OpenCode adapter" — also fails on main), tests/consistency/docContracts.test.js (render-vars on the stale live mirror). The worktree shipped no `.claude/`/`.omp/`/`.ukit/` live mirrors (gitignored); they were provisioned from templates + main repo to reach baseline parity — 65 initial failures → 4 baseline failures.
- Post-fix evidence for the required deny row: `yarn test tests/hooks/blockDangerous.test.js` → 25/25 pass incl. "cut INSIDE the command string -> deny, not ask"; `yarn test tests/hooks/contextHardcapGate.test.js tests/hooks/sensitiveDataGuard.test.js` → 96/96 pass; `yarn test tests/hooks/ompHookBridge.test.js tests/manifest/c33ApprovalSurface.test.js` → 98/98 + 34/34 after restore.
Status: PASS
Note: Delivered docs/AI_REPORT/AI_FREEZE_AUDIT.md — 30+ surface rows, verdicts fixed/healthy-verified/host-side-can't-fix, zero needs_breakdown. Report §7 documents the wave-2 accidental revert of TASK-001/002 (found by this audit's verification step, restored in-worktree); orchestrator should confirm the revert is undone on the integration branch. Live-mirror dirs (.claude, .omp, .codex, .ukit) are gitignored so they are not part of the commit; the 4 residual release-core failures equal the main-repo baseline exactly.

## Reviewer Report (Round 1)

REVIEWER_MODEL: claude-opus-4-x (reviewer ≠ executor sonnet-4-5 — holds)
VERDICT: **approved**

Verification evidence (independent re-run on main @ d7e6fe4e):
- `docs/AI_REPORT/AI_FREEZE_AUDIT.md` — every required surface row is present with a verdict + evidence pointer: completion-gate.sh, stop-coordinator.mjs, execution-ledger.mjs (cap-release visibility explicitly confirmed, §1); all PreToolUse gates incl. the mandatory bypassPermissions deny row (§2, row 3 — cites block-dangerous.sh:20,32, protect-files.sh:20,30, context-hardcap-gate.sh:48,57 + test names; reviewer independently verified those deny sites exist in source); auto-allow-bash lock-skip, verification-guard, stale-spec-guard, handoff-model-guard, skill-router (20s timeout), task-watchdog, vision-router, context-window-guard; all six session hooks; omp bridge ask + transport paths; `.omp/config.yml` + `opencode.json` post-TASK-001; tool-call-serialization bug and silent-API-wait as `host-side-can't-fix` with named TASK-004 guidance surfaces; Symptom-1 residual explicit verdict row per planner requirement.
- Spot-checked cited evidence against source: `MAX_CONTINUATIONS = 6` in execution-ledger.mjs, deny sites in the three gates, bridge lines 294-308/636-642 — all accurate.
- `fixed` rows cite the fixing TASK-00x (traceability ✓); verdict labels restricted to the four allowed values; §6 explicitly records zero `needs_breakdown` rows; §7 documents the wave-2 revert and confirms restoration (reviewer verified restored files byte-identical to a00f0c44).
- `yarn test tests/consistency/c33FreezeAudit.test.js` → 6/6 PASS on this reviewer's run.

The audit's §7 finding (wave-2 silent revert of wave-1 work) is itself strong evidence the audit was genuinely verified rather than written from planner notes — the revert would have shipped undetected otherwise. No findings.
