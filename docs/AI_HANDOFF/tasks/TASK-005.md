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


## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:C84-E005
SUMMARY: Wired `outcome.observed` terminal emitters at all three points: completion
receipts (write/verification, via record-execution.mjs + the ledger's --record CLI),
the completion-policy evaluator (--evaluate-stop terminal verdicts), resumable-run
finalizers (INTERRUPTED, deduped per task via a bounded ledger `outcomes` slot so
journal replays and resume folds never re-emit), and the stop coordinator's merged
verdict. Each record is a full ARCH OutcomeRecord payload (outcomeId/runId/routeId/
routeFingerprint/ledgerKey/verdict/evidenceIds/cost/reviewActions/enforcement/ts)
plus the TASK-003 session-boot `request_key` join id; `enforcement` is `advisory`
when engine/env is codex, `enforced` otherwise. Emission is fire-and-forget:
bounded 250ms, returns null on any failure, never blocks a receipt, the Stop gate,
or session end. Bonus fix: evaluateCompletionPolicy's spawned evaluator child now
gets the coordinator's projectRoot pinned via cwd + CLAUDE_PROJECT_DIR — an
in-proc caller whose cwd was another project used to evaluate THAT project's state
and release the wrong stop silently.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases implemented
  (1 regression count≥3, 4 missing-data nulls, 5 INTERRUPTED-once on resume fold
   in tests/hooks/outcomeEmitters.test.js; 2 record shape, 3 codex/advisory in
   tests/hooks/recordExecutionModule.test.js; enforcement + count assertions in
   tests/core/observability/outcomes.test.js)
FILES_CHANGED:
  - template_project/.claude/ukit/runtime/observability-emit.mjs: OUTCOME_VERDICTS,
    deriveEnforcement (codex→advisory), outcomeRunId, buildOutcomeObservedRecord
    — the shared OutcomeRecord constructor all three emitters consume
  - src/core/observability/emit/sessionBoot.js: identical canonical twin
    (parity-locked; sessionBootEmitParity.test.js green)
  - template_project/.claude/ukit/runtime/execution-ledger.mjs: emitTerminalOutcome
    seam (lazy emit-module import, never throws); receipt/resumable-run outcome
    descriptors minted inside the lock; ledger `outcomes` dedupe slot (MAX 16,
    carried across re-keys); --evaluate-stop + --record emit their terminal
    verdicts/receipts
  - template_project/.claude/hooks/record-execution.mjs: emits the committed
    write/verification receipt outcome (runHook + CLI paths, fire-and-forget)
  - template_project/.claude/ukit/runtime/stop-coordinator.mjs: emits merged
    evaluator verdict per coordinated stop (lazy emit import — missing module
    degrades advisory); runEvaluatorChild pins projectRoot via cwd +
    CLAUDE_PROJECT_DIR
  - tests/hooks/outcomeEmitters.test.js: new — cases 1, 4, 5 + coordinator lane
  - tests/hooks/recordExecutionModule.test.js: cases 2, 3 + FAILED verdict,
    source-receipt silence, unwritable-observability-root resilience
  - tests/core/observability/outcomes.test.js: enforcement + ≥3-count + join-key
    assertions on the canonical twin
TESTS_ADDED:
  - tests/hooks/outcomeEmitters.test.js: case 1 (≥3 records per seeded session),
    case 4 (nulls never block), case 4b (absent outcome never throws), case 5
    (INTERRUPTED emitted once, not re-emitted on resume fold), coordinator
    verdict record
  - tests/hooks/recordExecutionModule.test.js: record shape, codex/advisory
    enforcement both ways, FAILED verdict on failed verification, no emit on
    source receipts, fire-and-forget on unwritable observability root
  - tests/core/observability/outcomes.test.js: ≥3 count, enforcement derivation,
    session-boot request_key join
VERIFICATION:
  command: vitest run tests/hooks/outcomeEmitters.test.js tests/hooks/recordExecutionModule.test.js tests/core/observability/outcomes.test.js tests/hooks/stopCoordinator.test.js tests/hooks/executionLedger.test.js
  result: 103 pass / 0 fail (5 test files)
  output_excerpt: |
    ✓ tests/hooks/executionLedger.test.js (24 tests) 639ms
    ✓ tests/hooks/recordExecutionModule.test.js (19 tests) 704ms
    ✓ tests/hooks/outcomeEmitters.test.js (5 tests) 272ms
    ✓ tests/hooks/stopCoordinator.test.js (42 tests) 1695ms
    ✓ tests/core/observability/outcomes.test.js (13 tests) 38ms
    Test Files  5 passed (5)
         Tests  103 passed (103)
    node scripts/install/sync-installed-mirror.mjs --check →
    "ukit mirror check: clean (265 scoped targets)"
  adjacent suites (not in §Verification but covering touched code):
    executionLedgerCli/Concurrency/DrainCommitRace/RiskGate/resumableRunWiring/
    completionGateWrapper/routeAuditSchema → 133 passed;
    ompHookBridge/chainWiringModuleSteps/c23LaneAFixes → 139 passed;
    sessionBootEmitParity/observabilityEmit/installedMirrorSync → 13 passed
RED_OUTPUT: |
  vitest run (before implementation): 11 failed | 26 passed
  - buildOutcomeObservedRecord is not a function (outcomes.test.js ×3)
  - outcomeEmitters.test.js case 1: expected 0 records ≥3
  - emitTerminalOutcome is not a function (cases 4/5, record shape, codex)
ISSUES:
  - evaluateCompletionPolicy child-project-root bug found + fixed (see SUMMARY);
    behavioral change verified by all 42 stopCoordinator tests + the new
    coordinator-emit test.
  - Resumable-run emits INTERRUPTED only for pointers that actually applied
    (newest updatedAt wins); ledger dedupe key is (verdict, taskId).
  - outcomeId uses `oc-<uuid>` (ARCH suggests oc-<ulid>; same uniqueness class,
    no new dependency).
HANDOFF_TO_REVIEWER: yes — file-based handoff per handoff-fullstack I3; INDEX.md
  update is orchestrator-owned.
NEXT: ready for review
```

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

---

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (config `handoff.reviewer.model`=unic-smart unreachable — single-model host; separation via distinct subagent C84-E005 vs reviewer; human override block present on this task file)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: npx vitest run tests/hooks/outcomeEmitters.test.js tests/hooks/recordExecutionModule.test.js tests/core/observability/outcomes.test.js tests/hooks/stopCoordinator.test.js tests/hooks/executionLedger.test.js
  result: 103 pass / 0 fail (5 files); mirror check "ukit mirror check: clean (267 scoped targets)"; sessionBootEmitParity 5/5 pass (re-run)
TEST_PLAN_COVERAGE: all-followed — cases 1/4/5 in outcomeEmitters.test.js, 2/3 in recordExecutionModule.test.js, enforcement+count in outcomes.test.js; RED_OUTPUT contains real failing-test evidence (11 failed: buildOutcomeObservedRecord/emitTerminalOutcome not a function, 0 records ≥3)
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - file: template_project/.claude/ukit/runtime/execution-ledger.mjs:1840-1846 — `lockedRouteState` hoisted and assigned inside the lock but never read; the comment claims the post-commit emitter uses it, but resumable-run emit reads `emittedOutcome`. Remove the dead variable or wire it.
    - file: template_project/.claude/ukit/runtime/execution-ledger.mjs:1910-1935 — `emittedOutcome` and `value.outcome` are two identical 9-field descriptor literals; use `value = { outcome: emittedOutcome }` so a future field change cannot silently diverge the caller-visible descriptor from the emitted one.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Emission contract verified in code: receipts mint descriptor in-lock and emit post-commit via record-execution.mjs + --record CLI; INTERRUPTED deduped per (verdict,taskId) across re-keys; coordinator emits merged verdict; all paths fire-and-forget. Double-emission per stop (ledger --evaluate-stop + coordinator) is per §Goal's "three terminal points". runEvaluatorChild cwd+CLAUDE_PROJECT_DIR fix verified reasonable.
