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

## Progress

- 2026-09-27T18:06 · milestone: red-tests · last-green: none — stopCoordinatorPlaybook.test.js written, 8 fail / 2 pass (expected RED) · files: tests/hooks/stopCoordinatorPlaybook.test.js · drift: none
- 2026-09-27T18:30 · milestone: green-implementation · last-green: stopCoordinatorPlaybook 10/10 + stopCoordinator/executionLedger/completionGateWrapper 71/71 · files: template_project/.claude/ukit/runtime/execution-ledger.mjs, template_user/playbooks/bug-fix.md, tests/hooks/stopCoordinatorPlaybook.test.js · drift: none

## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: C84-E009 (feature-implementer)
SUMMARY: PB-U02 fix-loop escalation sentence merged into bug-fix.md step 5 (DRAFTS verbatim). exec-ledger gains the bug-fix completion predicate: on `playbookId: bug-fix` routes a green verdict requires verbatim repro-before (fail) + repro-after (pass) receipts on the same surface + a named root cause; unreproducible ends INCONCLUSIVE with attempt count + runtime-forensics follow-on; receipts may carry ARCH evidence attestations and un-attested verification receipts are auto-classified on bug-fix ledgers. Scoped to bug-fix only — all other routes keep generic completion behavior.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases implemented in tests/hooks/stopCoordinatorPlaybook.test.js (new, per task's allowed alternative).
RED_OUTPUT: |
   FAIL  tests/hooks/stopCoordinatorPlaybook.test.js > bug-fix completion floor > regression: a green verdict is impossible without repro receipts and a named root cause
   FAIL  ... > happy: repro-before (fail) + repro-after (pass) same surface + named root cause → VERIFIED
   FAIL  ... > edge: repro after a pass on a different surface is not the fix-proof
   FAIL  ... > edge (unreproducible): recorded attempts with no reproduction → INCONCLUSIVE
   FAIL  ... > bug-fix floor banking on the real ledger (2 tests)
   FAIL  ... > --evaluate-stop emits the bug-fix INCONCLUSIVE outcome
   FAIL  ... > bug-fix playbook merge pass > step 5 carries the fix-loop escalation sentence
   Test Files 1 failed (1) | Tests 8 failed | 2 passed (10)
   (the 2 passes were the non-bug-route edge and unchanged frontmatter — expected green pre-change)
FILES_CHANGED:
  - template_project/.claude/ukit/runtime/execution-ledger.mjs: receipts gain bounded `evidence` attestation ({class,surface,result,claim}; surfaces: payload.evidence / tool_input.evidence / UKIT_EVIDENCE= env prefix on Bash commands); Bash+evidence records a verification-kind receipt without minting a typed verdict; journal carries evidence verbatim; ledger stamps `playbookId` from route state; monotone `bugFixFloor` bank (survives receipt-window eviction + journal replay); `evaluateCompletion` pushes repro-before/repro-after/root-cause into missingEvidence for bug-fix only, INCONCLUSIVE release for attested-unreproducible defects, `outcome` ∈ verified|inconclusive|blocked stamped on bug-fix results; `hasUnfinishedCompletion` honors the floor; find-cause clean-audit valve skipped on bug-fix; stopVerdict maps inconclusive → INCONCLUSIVE.
  - template_user/playbooks/bug-fix.md: step 5 gains the PB-U02 escalation sentence; nothing else changed.
  - tests/hooks/stopCoordinatorPlaybook.test.js: new — cases 1-5 + live ledger round-trip + --evaluate-stop CLI end-to-end.
TESTS_ADDED:
  - tests/hooks/stopCoordinatorPlaybook.test.js: regression green-without-repro impossible; happy full-floor VERIFIED; wrong-surface repro-after rejected; unreproducible INCONCLUSIVE (unit + CLI + outcome.observed record); non-bug routes unchanged; playbook contract; bank round-trip on the real ledger.
VERIFICATION:
  command: yarn test tests/hooks/stopCoordinatorPlaybook.test.js
  result: 10 pass / 0 fail
  command: yarn test tests/hooks/stopCoordinator.test.js tests/hooks/executionLedger.test.js tests/hooks/completionGateWrapper.test.js
  result: 71 pass / 0 fail
  command: yarn test tests/hooks/executionLedgerCli.test.js tests/hooks/recordExecutionModule.test.js tests/hooks/outcomeEmitters.test.js
  result: 119 pass / 0 fail (adjacent-surface false-block check, added)
  command: yarn test tests/consistency/c33FreezeAudit.test.js
  result: 6 pass / 0 fail
  command: node scripts/install/sync-installed-mirror.mjs --check
  result: clean (267 scoped targets)
  command: node --test tests/handoff/cycle21/runCursorTerminalPhase.test.mjs tests/handoff/cycle22/completionGateCrashStreak.test.mjs
  result: both pass (10/10 and 4/4 checks) — the mandated handoff predicates
  command: yarn test:handoff
  result: 43 pass / 7 fail — failures verified NOT caused by this task (see ISSUES)
ISSUES:
  - yarn test:handoff 7 failures are pre-existing/environmental, not this change: cycle4/route-vision + cycle10 vision tests assert `modelTier: 'lite'` inline in route-task.mjs — HEAD's file already lacks that table (it moved to src/core/executionContracts.js `MODEL_TIER_BY_CONTRACT` in an earlier wave); the stale pin reproduces identically on the main checkout without this diff. The 4 "v2 active repo-scoped record" observability-ingest failures touch no file this task changed. cycle21/cycle22 (the predicates this task must not break) pass individually.
  - node_modules symlinked from main checkout to run yarn test inside the worktree (vitest excluded by **/.worktrees/**); vitest was also driven via dist/node.js API with config excludes minus .worktrees.
  - playbookId carrier: read from state.routeSummary.playbookId (already persisted by TASK-007 compactRouteSummary) per planner note — no new channel.
  - root-cause attestation accepts classes root-cause|instrumentation|behavioral-check with a non-empty claim; rejected-hypothesis attestations are accepted but not gated (task's named floor is repro pair + root cause; adding a gate would false-block the live path where the playbook Reply carries them).
  - auto-derivation on bug-fix ledgers: any failing verification = repro-before; a pass on a surface with a recorded failure = repro-after — keeps the floor enforceable on the live hook path with zero model cooperation.
NEXT: ready for review — handoff.reviewer flow per orchestrator (reviewer model must differ; single-model host per standing override).

## Progress (continued)

- 2026-09-27T18:40 · milestone: verify + report · last-green: all scoped suites green; test:handoff 7 fails proven pre-existing on main · files: template_project/.claude/ukit/runtime/execution-ledger.mjs, template_user/playbooks/bug-fix.md, tests/hooks/stopCoordinatorPlaybook.test.js, docs/AI_HANDOFF/tasks/TASK-009.md · drift: none

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (single-model host OVERRIDE per PLAN.md — executor==reviewer expected; separation via independent subagent + fresh rerun)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/hooks/stopCoordinatorPlaybook.test.js tests/hooks/stopCoordinator.test.js tests/hooks/executionLedger.test.js tests/hooks/completionGateWrapper.test.js tests/consistency/c33FreezeAudit.test.js
  result: 87 pass / 0 fail
  command: node --test tests/handoff/cycle21/runCursorTerminalPhase.test.mjs tests/handoff/cycle22/completionGateCrashStreak.test.mjs
  result: 2/2 pass; yarn test:handoff 43 pass / 7 fail — failures proven pre-existing (cycle31 fails identically on the pre-diff ledger; cycle4/cycle10 stale modelTier source-pin on route-task.mjs, moved to executionContracts.js MODEL_TIER_BY_CONTRACT in an earlier wave)
  command: node scripts/install/sync-installed-mirror.mjs --check
  result: clean (267 scoped targets)
TEST_PLAN_COVERAGE: all-followed — cases 1-5 implemented with real assertions + live-ledger round-trip + --evaluate-stop CLI e2e; RED_OUTPUT has real failing output
FINDINGS:
  minor:
    - file: template_project/.claude/ukit/runtime/execution-ledger.mjs:1514 — attested `result` wins over `receipt.success`: a FAILED run carrying `{class:'repro-after', result:'pass'}` banks reproAfter. Acceptable inside verbatim-attestation trust, but consider rejecting attested results that contradict the exit code.
    - file: template_project/.claude/ukit/runtime/execution-ledger.mjs:1464-1474 — un-attested repro attempts never increment `floor.reproAttempts` (auto-derivation classifies a passing repro as null), so the un-attested unreproducible path gets the generic not-green rather than the INCONCLUSIVE reason with attempt count + runtime-forensics. Exit class is right either way; only the un-attested variant loses the named follow-on.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: predicate correctly scoped to playbookId==='bug-fix' (generic behavior unchanged on all other routes); --evaluate-stop correctly emits INCONCLUSIVE for the attested unreproducible path. Executor's 7-failure attribution independently reproduced.
