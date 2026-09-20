# TASK-007 — C34 audit rows + freeze-audit regex widen

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 D5
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1.2, §1.4, FR-004, FR-005
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Make `docs/AI_REPORT/AI_FREEZE_AUDIT.md` truthful about the C34 state: fix the
now-stale `.omp/config.yml` row, add a C34 row recording the approvalMode fix
and the enumerated residual prompt-capable surfaces, and widen the
freeze-audit test's task-id citation regex so C34 `fixed` rows are legal.

## Target Files

- `docs/AI_REPORT/AI_FREEZE_AUDIT.md` — update `.omp/config.yml` row; append
  C34 row(s) in the omp-surface table
- `tests/consistency/c33FreezeAudit.test.js` — citation regex
  `/TASK-00[1-4]/` → `/TASK-\d+/`

## Progress

<!-- executor appends milestone entries here per the fixed format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `tests/consistency/c33FreezeAudit.test.js` full file PASS | green | after regex widen + doc rows |
| 2 | edge — label contract | every new/edited audit row's verdict cell ∈ {`fixed`, `healthy-verified`, `host-side-can't-fix`, `needs_breakdown`} (the test iterates ALL table rows) | PASS | doc edit |
| 3 | edge — traceability | the `fixed (TASK-006)` row passes the widened citation check — RED if written before regex widen (ordering matters: widen regex first or in same commit) | PASS | regex + row together |
| 4 | regression | every C33 `fixed (TASK-00x)` row still matches — widening must not weaken to matching empty/garbage ids (regex stays `TASK-\d+`, not `.*`) | PASS | existing rows |

## Test Files

- `tests/consistency/c33FreezeAudit.test.js` — modified (regex widen only).
- `tests/manifest/c34ApprovalMode.test.js` — run as evidence the audit's
  claims are true (owned by TASK-006, do not edit here).

## Verification Commands

```bash
yarn test tests/consistency/c33FreezeAudit.test.js
yarn test tests/manifest/c34ApprovalMode.test.js tests/manifest/c33ApprovalSurface.test.js
yarn test tests/hooks/ompHookBridge.test.js
```

## Acceptance Criteria

- [ ] The `.omp/config.yml` row no longer claims `approvalMode: write`
  fallthrough is the current posture — it cites the C34 change
  (`approvalMode: yolo` installed; key omitted from template).
- [ ] New C34 row(s) record: approvalMode fix `fixed (TASK-006)` with
  `tests/manifest/c34ApprovalMode.test.js` as evidence; residual surfaces
  enumerated — bridge ask→block `healthy-verified` (ukit-bridge.js:296-308,
  `tests/hooks/ompHookBridge.test.js`); claude `gh *` ask entries
  `healthy-verified` (intentional human gates); opencode `bash."*":"ask"`
  `needs_breakdown` with explicit follow-up wording (flipping requires a
  deny-set expansion decision — new P0 question); opencode plan-agent
  `edit/bash: "ask"` `healthy-verified` (read-only agent, by design).
- [ ] The C34 `fixed (TASK-006)` row's Notes explicitly record the
  review-verified residual risk: template omission yields effective `yolo`
  for end users with NO global/runtime approvalMode (schema default is
  `yolo`, verified against the installed binary) — fresh installs
  auto-approve everything but the 15 deny patterns + bridge chain.
- [ ] `{{compact.autoCompactWindow}}` unrendered literal in live config noted
  in the row's Notes (observation only — no fix this cycle).
- [ ] Regex widened to `/TASK-\d+/` (or C34-inclusive equivalent that still
  requires a numeric id).
- [ ] All Verification Commands PASS fresh; reviewer verdict
  approved / approved_minor.

## Dependencies

- TASK-006 must be `pending_review` or later (audit cites its files/tests as
  evidence).

## Interfaces

- Consumes: TASK-006 produces the pinned/omitted `approvalMode` file state +
  `tests/manifest/c34ApprovalMode.test.js` (evidence citation in the audit
  row).
- Produces: `needs_breakdown` follow-up entry for a future cycle —
  "opencode `bash."*":"ask"` → `allow` requires deny-set expansion (force-push,
  dd, mkfs, dot-checkout etc.) before it is safe — needs user decision."

---

## Discussion

### 2026-09-20 · planner · unic-smart

@executor — the freeze-audit test hardcodes `/TASK-00[1-4]/` for `fixed` rows;
a C34 `fixed` row fails it unless the regex widens in the same commit. Keep
the `needs_breakdown` row wording explicit about WHY the opencode flip is
deferred (thin deny set: only `git clean`, `git reset`, `rm *`) — a vague
"follow-up" cell is exactly what the contract test is designed to reject.
