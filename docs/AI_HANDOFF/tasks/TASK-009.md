# TASK-009 — bug-fix playbook merge pass + completion predicate (BL-011)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-010, §7 (EvidenceRecord classes), ARCH §State Machine + §Failure Modes (cited)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Every "fix X" ends with proof the old failure is gone. Merge PB-U02's fix-loop
escalation sentence into `bug-fix.md` step 5 (DRAFTS §bug-fix verbatim), then make the
floor enforceable: `stop-coordinator.mjs` `evaluateCompletionPolicy` consumes a
`playbookId: bug-fix` completion contract — a green verdict requires `repro-before` +
`repro-after` evidence receipts (verbatim) + named root cause in the exec-ledger;
unreproducible ends `INCONCLUSIVE` with attempts + runtime-forensics follow-on, never
a fabricated pass. Symptom-patching without receipts cannot pass the gate.

## Target Files

- `template_user/playbooks/bug-fix.md` — merge pass: step 5 gains the fix-loop
  escalation sentence per DRAFTS §bug-fix ("When rejections on this same defect cross
  the fix-loop threshold, stop retrying this lane — escalate to runtime-forensics
  (live symptom) or a deeper debug/verify lane."). Nothing else changes.
- `template_project/.claude/ukit/runtime/stop-coordinator.mjs` + `.claude/` mirror —
  `evaluateCompletionPolicy` (or the ledger evaluator it spawns) adds the bug-fix
  predicate: route `playbookId === 'bug-fix'` → VERIFIED requires repro-before +
  repro-after receipts + root-cause record in exec-ledger; missing → not-green
  (INCONCLUSIVE-class result with the missing evidence named).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | green verdict without repro evidence | RED before: ledger with edit receipts but no `repro-*` classes → completion green. GREEN after: predicate demands receipts; verdict not VERIFIED, missing evidence named | seeded exec-ledger fixture, `playbookId: bug-fix` route |
| 2 | happy | full floor evidence | repro-before (fail) + repro-after (pass) same surface + named root cause + rejected hypotheses → VERIFIED | E-05/F-04-style fixture ledger |
| 3 | edge (unreproducible) | repro attempts recorded, none reproduce | `INCONCLUSIVE`-class result + attempts count + runtime-forensics follow-on named; never fabricated pass | fixture ledger with failed repro attempts |
| 4 | edge (non-bug route) | `playbookId` null/other group | predicate not applied — today's generic completion behavior unchanged (no over-blocking) | `playbookId: small-feature` + plain-mode fixtures |
| 5 | edge (contract) | playbook merge pass | step 5 contains the escalation sentence; `id: bug-fix`, `lanes: [find-cause]` unchanged; `Reply:` contract intact | file on disk |

## Test Files

- `tests/hooks/stopCoordinator.test.js` — extend (cases 1-4) OR new
  `tests/hooks/stopCoordinatorPlaybook.test.js` if the fixture needs a ledger harness
  the existing file lacks.
- `tests/handoff/cycle21|cycle22` — not applicable unless predicates touch handoff
  cursor (they must not — single stop authority stays intact).

## Verification Commands

```bash
yarn test tests/hooks/stopCoordinator.test.js tests/hooks/executionLedger.test.js tests/hooks/completionGateWrapper.test.js
yarn test:handoff   # tests/handoff/** excluded from vitest; covers cycle21/cycle22 predicates
yarn test tests/consistency/c33FreezeAudit.test.js
node scripts/install/sync-installed-mirror.mjs --check
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED output pasted for case 1).
- [ ] Green verdict on a `bug-fix` route is impossible without repro-before +
      repro-after verbatim receipts + named root cause.
- [ ] Unreproducible path yields `INCONCLUSIVE` + attempts + follow-on lane, and the
      Stop gate still functions (single stop authority preserved — no second blocker).
- [ ] Non-bug-fix routes unaffected (false-block = 0 on the P2 gate).
- [ ] `bug-fix.md` merge sentence present, file otherwise unchanged.
- [ ] `sync-installed-mirror --check` clean.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-007 (`playbookId: bug-fix` emitted + `find-cause` lane binding already exists
  via `WORKFLOW_POLICY_BY_MODE['find-cause'] = 'bug-fix'`)

## Interfaces

- Consumes: route `playbookId` on route state/ledger (TASK-007); evidence classes
  `repro-before|repro-after|instrumentation|behavioral-check` (ARCH §Evidence Schema);
  TASK-005 `OutcomeRecord.verdict` enum.
- Produces: the bug-fix completion predicate — `evaluateCompletionPolicy`'s result for
  `playbookId: bug-fix` routes carries `verified|inconclusive|blocked` + named
  missing-evidence list; the falsifying bar for E-05 (P2 GO gate c).

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
This is the one hard gate in the slice — the spec explicitly mandates it (BL-011: "a
green verdict without repro evidence is impossible") while everything else stays
advisory to protect `false-block = 0`. Scope the predicate to `playbookId ===
'bug-fix'` ONLY; plain-mode routes keep today's behavior. If the evaluator input
doesn't currently see `playbookId`, read it from `skill-router-state.json` (already
project-local) rather than inventing a new channel — record the choice in the report.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

---
