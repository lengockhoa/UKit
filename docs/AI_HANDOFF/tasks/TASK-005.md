# TASK-005 — `outcome.observed` terminal emitters + `enforcement` field (BL-007)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-005, §7 (OutcomeRecord), §14 (enforcement marker source)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Terminal work paths emit `outcome.observed` records (TM §2: only 1 exists across 3,934
records/199 boots). Wire `emitOutcomeObserved` (TASK-003's module) at the three terminal
points — `record-execution.mjs` completion receipts, `stop-coordinator.mjs` evaluators,
exec-ledger finalizers — so a normal session lands ≥3 records. Each OutcomeRecord
carries `verdict` ∈ VERIFIED|FAILED|BLOCKED|INCONCLUSIVE|INTERRUPTED plus the new
`enforcement` field (`enforced` default; `advisory` when `engine === 'codex'` /
`UKIT_HARNESS=codex`) — the field TASK-006's Codex contract cites.

## Target Files

- `template_project/.claude/hooks/record-execution.mjs` + `.claude/` mirror —
  emit `outcome.observed` on completion receipts (writeSucceeded/verification
  terminal fields).
- `template_project/.claude/ukit/runtime/stop-coordinator.mjs` + `.claude/` mirror —
  emit on the completion-policy evaluator's terminal verdicts.
- `template_project/.claude/ukit/runtime/execution-ledger.mjs` + `.claude/` mirror —
  `OutcomeRecord` schema gains `enforcement` (`enforced|advisory`), `outcomeId`,
  `verdict` set per ARCH §Data Contracts; finalizer emits via the emit module.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `outcome.observed` count per session | RED before: seeded session with 3 terminal events → ≤1 record. GREEN: ≥3 `outcome.observed` in `active.jsonl` | 3 completed-task fixture |
| 2 | happy | record shape | fields `outcomeId, runId, routeFingerprint, ledgerKey, verdict, evidenceIds, cost, enforcement, ts` present | seeded terminal receipt |
| 3 | edge (capability) | engine=codex / `UKIT_HARNESS=codex` | `enforcement: advisory` on the emitted record; `enforced` otherwise | env/engine fixture both ways |
| 4 | edge (missing data) | terminal event without `runId`/`routeFingerprint` | record still emitted with nulls — never blocks the receipt path | minimal ledger fixture |
| 5 | edge (ordering) | INTERRUPTED verdict (session end mid-run) | emitted once with `verdict: INTERRUPTED`, not re-emitted on resume fold | interrupted-run fixture |

## Test Files

- `tests/hooks/outcomeEmitters.test.js` (new) — cases 1, 4, 5.
- `tests/hooks/recordExecutionModule.test.js` — extend (cases 2-3 if cleaner there).
- `tests/core/observability/outcomes.test.js` — extend for `enforcement` + count assertions.

## Verification Commands

```bash
yarn test tests/hooks/outcomeEmitters.test.js tests/hooks/recordExecutionModule.test.js tests/core/observability/outcomes.test.js tests/hooks/stopCoordinator.test.js tests/hooks/executionLedger.test.js
node scripts/install/sync-installed-mirror.mjs --check
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED output pasted).
- [ ] Seeded ≥3-task session produces ≥3 `outcome.observed` records in
      `active.jsonl` via TM §2 semantic-name counter.
- [ ] `enforcement` emitted per contract: `advisory` on Codex engine, `enforced`
      otherwise; field present on exec-ledger OutcomeRecords.
- [ ] Emission is fire-and-forget — a failed emit never blocks a receipt, the Stop
      gate, or session end.
- [ ] `sync-installed-mirror --check` clean.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-003 (imports `emitOutcomeObserved` from `observability-emit.mjs` /
  `sessionBoot.js`)

## Interfaces

- Consumes: TASK-003 `emitOutcomeObserved({projectRoot, record: OutcomeRecord})`.
- Produces: `OutcomeRecord.enforcement: 'enforced'|'advisory'` — consumed by TASK-006
  (contract + doctor), and the `outcome.observed` semantic records measured by the P1
  GO gate.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
Owns the `enforcement` field emission so TASK-006 (Codex contract) stays out of the
emitter files — resolves the route-task/emitter collision that would have chained
TASK-006 behind TASK-007. `recordLedgerEvent` in `route-task.mjs` may also stamp
`enforcement` on its Codex-path records — that edit belongs to TASK-006's call into
the ledger layer ONLY if it avoids `route-task.mjs` (TASK-004/007 own it); otherwise
the record-execution emission here is sufficient for acceptance.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

---
