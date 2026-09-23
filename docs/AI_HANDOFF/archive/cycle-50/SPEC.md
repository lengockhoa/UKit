# SPEC — C50: finish v3 reshape leftovers (mechanics #6/#7/#10, decision table v2) + stale queue cleanup

<!--
Written by the planner for cycle C50. Executor implements from this spec + task files.
Source of scope: docs/pstack/V3_RESHAPE.md §5 (decision table v2) + §6 (mechanics table)
+ C49 queue note + docs/STATUS.md stale entry.
Audit result (2026-09-23): mechanics #1–#5 and #8 are ALREADY SHIPPED —
  #1 verbatim playbook→todo: WORKFLOW_POLICIES in src/index/taskRouting.js + mirror (C46)
  #2/#3 typed verdicts + patch-id: execution-ledger.mjs (C46)
  #4 role→model inject: modelRoles in src/core/runtimeConfig.js + route-task.mjs block (C47)
  #5 principle index: PRINCIPLE_INDEX + 15 principle-* skills in .claude/skills/ (C47)
  #8 append-only TSV decision log: appendDecision() in execution-ledger.mjs:2126+ (C48)
Remaining: #6 (diversity review), #7 (exit-predicate loop), #10 (mechanical validators),
decision table v2, stale STATUS.md queue item.
-->

## 1. Problem and context

V3_RESHAPE.md approved a six-milestone core plus cross-cutting mechanics ported from
pstack. C46–C49 shipped the core and most mechanics; five leftovers remain assigned but
unfinished. Additionally `docs/STATUS.md` §"Next candidates" item 1 still claims
DOC-101..107 are "queued in INDEX.md" — they shipped as 2.6.7 in cycle C25 (confirmed by
the 2026-09-19 STATUS entry at line 84-93). The stale line misleads every future sweep.

## 2. Goals

- `MODEL_TIER_BY_CONTRACT` extended to decision table v2: `(riskFloor, hostCapabilities)`
  inputs produce `{ tier, effort }` — deterministic, no registry, no leases, no outbound
  calls (V3_RESHAPE §5).
- Mechanic #6: multi-model diversity review — same template+rubric to the `review-panel`
  role panel, consensus≥2 = high signal, lead-judgment buckets (Act on / Consider /
  Noted / Dismissed), Agreement Map. Advisory class; rides the existing
  `modelRoles['review-panel']` config (default `['smart','code','lite']`).
- Mechanic #7: exit-predicate-first autonomous loop — planner writes a checkable
  `ExitPredicate:` line into RUN.md before iteration 1; the stop-coordinator evaluates
  it mechanically; commit-if-advanced/discard-if-not per wave; "plateau is not a stop;
  never relax the predicate". State-checked class.
- Mechanic #10: mechanical validators — script-enforced structure checks for handoff
  docs (PLAN.md sections in order, TASK Task-Gate fields, Executor Report header fields)
  and a review-panel aggregation script; exit 1 on violation. Host-enforced class.
- STATUS.md "Next candidates" item 1 corrected to reflect DOC-101..107 shipped.

## 3. Non-goals

- Mechanic #9 arena pick+graft — M06 experiment, deferred by M05.1' verdict (C49).
- Stage promotion shadow→canary for `routing.*.stage` keys — gated on measured evidence.
- M04.1 compact resumable state, M04.2 delta overlays, M06 experiments — deferred.
- PT-06/PT-09 pilot benchmark — external spending-cap blocker.
- C17 context-runtime layer — external UNIC contract blocker.
- No new model registry, decision leases, cache epochs, or outbound capability calls.
- No changes to hook deadlines, Stop-gate fail-closed posture, or the stalled-cursor
  breaker's existence (it becomes advisory-with-predicate-state, not removed).

## 4. User journeys

- Orchestrator runs `/ukit:handoff-fullstack`: P2 planner now writes `ExitPredicate:` into
  RUN.md; I3 waves commit only when the predicate advanced; R2–R4 spawn the review panel
  and aggregate via script; P2/R5 run the doc validator which exits 1 on malformed docs.
- Router emits `modelTier` + `effort` on the resolved route; high-risk floors escalate
  both. Hosts that cannot bind effort get the advisory text only.
- Human reads STATUS.md and sees the real queue, not a shipped slice.

## 5. Functional requirements

- FR-001 (decision table v2): `src/core/executionContracts.js` exports
  `ROUTE_EFFORTS = new Set(['low','medium','high'])` and
  `resolveModelTier({ executionMode, riskFloor, hostCapabilities })` returning
  `{ tier: 'lite'|'code'|'smart', effort: 'low'|'medium'|'high', advisoryOnly: boolean }`.
  - Given: executionMode 'local-fix', riskFloor `{floor:'none'}`, hostCapabilities `{canBindModel:true, canBindEffort:true}`
  - When: resolveModelTier called
  - Then: `{ tier:'code', effort:'medium', advisoryOnly:false }`
  - Given: riskFloor `{floor:'high-risk'}` on any mode → tier escalates one band
    (lite→code→smart, capped at smart) and effort→'high'.
  - Given: hostCapabilities `{canBindModel:false}` → `advisoryOnly:true`, tier still returned.
  - Error cases: unknown executionMode → `{ tier:null, effort:null, advisoryOnly:true }`;
    missing/undefined riskFloor → treated as `{floor:'none'}`; missing hostCapabilities →
    `{canBindModel:false, canBindEffort:false}` (advisoryOnly:true).
- FR-002 (route emission): `buildResolvedRouteFields` in `src/index/taskRouting.js` and the
  mirror `route-task.mjs` emit `execution.effort` alongside `execution.modelTier`, resolved
  via the v2 table. `validateResolvedRoute` accepts `effort ∈ ROUTE_EFFORTS | null`.
- FR-003 (mirror parity): `template_project/.claude/ukit/index/route-task.mjs` carries a
  literal copy of the v2 table + resolver; `tests/consistency/executionContractSync.test.js`
  extended to lock mirror resolver behavior to canonical outputs.
- FR-004 (diversity review): `code-reviewer.md` (template + live + omp twin) gains a
  "Panel review" section: same rubric (existing Review order + severity ladder) to each
  panel member; verdict block gains `PANEL_MEMBER: <tier>` and `AGREEMENT_MAP` fields.
  `handoff-fullstack.md` R2–R4 and `handoff-review.md` spawn one reviewer per
  `modelRoles['review-panel']` entry; aggregation via `review-panel-aggregate.mjs`
  (FR-007); lead reviewer (first panel entry = judgment tier) applies buckets
  Act on / Consider / Noted / Dismissed; consensus≥2 identical findings = high signal.
- FR-005 (exit predicate): RUN.md gains `ExitPredicate: <expr>` written by the planner at
  P2 (handoff-planner.md + handoff-fullstack.md P2 contract). Grammar:
  `all(<term>[,<term>...])` or a single term; terms: `index:all-done`,
  `git:clean`, `file-exists:<relpath>`. `stop-coordinator.mjs` `evaluateHandoffCursor`
  evaluates it: `Phase: done` + predicate fails → block with predicate-state reason;
  `Phase: done` + predicate passes → release; `Phase: blocked` → release unchanged.
  Missing `ExitPredicate:` line → legacy behavior (phase-only check). Predicate is never
  relaxed: the stalled-cursor advisory release message gains the predicate state.
- FR-006 (commit-if-advanced): handoff-fullstack.md 3d contract text: a wave whose diff
  does not advance the exit predicate is discarded (worktree removed, no commit), and a
  plateau is not a stop — the run continues to the next wave/fix round.
- FR-007 (mechanical validators): new `src/core/handoffDocValidator.js` (canonical) +
  `template_project/.claude/ukit/index/handoff-doc-validator.mjs` (literal twin, exit 1
  on violation) enforcing: PLAN.md required `§1..§6` headings in order + `## Planner Report`
  footer with `PLANNER_MODEL:`; TASK files required headings (Goal, Target Files,
  Test Cases, Test Files, Verification Commands, Acceptance Criteria, Dependencies,
  Interfaces) + Status field; Executor Report required fields (EXECUTOR_TOOL,
  EXECUTOR_MODEL, EXECUTOR_SUBAGENT, RED_OUTPUT). Output: `FAIL <file>: <rule>` lines,
  `PASS` when clean, exit code 1/0. Invocation wired into handoff-fullstack.md P2 (after
  task writes) and R5 (before push).
- FR-008 (panel aggregation): new `src/core/reviewPanelAggregate.js` (canonical) +
  `template_project/.claude/ukit/index/review-panel-aggregate.mjs` (literal twin):
  reads `## Reviewer Verdict` blocks from task files, emits an Agreement Map
  (finding → set of panel members reporting it) and consensus verdict
  (`approved` when ≥2 members approve and no critical; `changes_requested` when ≥1
  critical or ≥2 request changes; else `approved_minor`). Advisory: exits 0 always.
- FR-009 (STATUS fix): `docs/STATUS.md` "Next candidates" item 1 replaced with the true
  state (DOC-101..107 shipped as 2.6.7 in C25; no doc-slice queue remains) and items
  renumbered.

## 6. Fullstack scope

### Backend
- `src/core/executionContracts.js` — ROUTE_EFFORTS, resolveModelTier, table extension.
- `src/index/taskRouting.js` — emit `execution.effort`, accept in validator.
- `src/core/handoffDocValidator.js` (new), `src/core/reviewPanelAggregate.js` (new).
- `template_project/.claude/ukit/index/route-task.mjs` + `.claude/ukit/index/route-task.mjs` — literal mirror updates.
- `template_project/.claude/ukit/runtime/stop-coordinator.mjs` + `.claude/ukit/runtime/stop-coordinator.mjs` — predicate evaluation.
- `template_project/.claude/ukit/index/{handoff-doc-validator,review-panel-aggregate}.mjs` + `.claude/ukit/index/` twins (new).

### Database / schema / migrations
N/A — no schema changes; config gains no new required keys (review-panel role already exists).

### API contract
N/A — no network API. CLI contracts: `node .claude/ukit/index/handoff-doc-validator.mjs <file...>`,
`node .claude/ukit/index/review-panel-aggregate.mjs <TASK-file...>`.

### Frontend UI and state
N/A — CLI/hook layer only.

### Integration
- stop-coordinator predicate lane integrates with existing `evaluateHandoffCursor` (advisory-on-failure posture preserved).
- Panel aggregation integrates at R4 between per-member verdicts and INDEX status update.

### Security and permissions
- Predicate evaluator reads only repo files (INDEX.md, git status, file existence); no eval, no shell-out of predicate text.
- Validators read-only; never modify the docs they check.

### Performance
- Predicate evaluation: ≤3 file reads + one `git status --porcelain` — inside the existing 3s hook deadline budget.
- Panel review: bounded by `review-panel` array length (default 3) and `handoff.maxParallelAgents`.

### Observability / logging
- Block reason includes predicate expression + per-term pass/fail.
- Aggregator prints Agreement Map to stdout for the task-file record.

### Deployment and rollback
- All changes additive; rollback = revert wave commits. Mirror parity enforced by
  `tests/consistency/templateParity.test.js` + `executionContractSync.test.js`.

## 7. Data model

- RUN.md new optional field: `ExitPredicate: all(index:all-done, git:clean)` (single line).
- Resolved route `execution.effort`: `'low'|'medium'|'high'|null`.
- Reviewer Verdict block new optional fields: `PANEL_MEMBER: <tier>`, `AGREEMENT_MAP: <finding→members>`.

## 8. API contract

- `resolveModelTier({executionMode, riskFloor, hostCapabilities}) → {tier, effort, advisoryOnly}`.
- `validateHandoffDoc(markdown, kind) → { ok: boolean, failures: string[] }` where kind ∈ `plan|task|executor-report`.
- `aggregatePanelVerdicts(verdicts[]) → { agreementMap: [{finding, members[]}], verdict, highSignal: [{finding, members[]}] }`.

## 9. UI behavior

N/A — no UI.

## 10. Edge cases

- Predicate references a missing INDEX.md → term fails closed (block), never crashes.
- `git:clean` on a non-git dir → term fails (block) with reason.
- Panel member returns malformed verdict → aggregator counts it as absent, notes `unparsed`.
- `resolveModelTier` with `riskFloor.floor` unknown string → treated as 'none' + advisoryOnly stays per hostCapabilities.
- Validator on a file with zero `##` sections → FAIL listing every missing required section.
- Empty panel array in config → single-reviewer fallback (current behavior), noted in verdict.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| decision table v2 | happy (none→code/medium), edge (high-risk escalation, unknown mode, missing hostCapabilities) | tests/core/decisionTableV2.test.js (new) |
| mirror parity | resolver outputs identical canonical vs mirror | tests/consistency/executionContractSync.test.js (extend) |
| exit predicate | happy (done+pass→release), edge (done+fail→block, missing predicate→legacy, blocked→release, non-git dir) | tests/hooks/stopCoordinator.test.js (extend) |
| doc validator | happy (valid plan/task/report), edge (missing section, out-of-order, missing report field, empty file) | tests/core/handoffDocValidator.test.js (new) |
| panel aggregate | happy (2-approve→approved), edge (1 critical→changes_requested, malformed verdict, empty panel) | tests/core/reviewPanelAggregate.test.js (new) |
| STATUS fix | docs-only — grep assertion | N/A (see task) |

## 12. Acceptance criteria

- [ ] `yarn test tests/core/decisionTableV2.test.js` passes (new resolver behavior).
- [ ] `yarn test tests/consistency/executionContractSync.test.js` passes (mirror locked).
- [ ] `yarn test tests/hooks/stopCoordinator.test.js` passes (predicate lane).
- [ ] `yarn test tests/core/handoffDocValidator.test.js tests/core/reviewPanelAggregate.test.js` passes.
- [ ] `node .claude/ukit/index/handoff-doc-validator.mjs docs/AI_HANDOFF/PLAN.md` exits 0 on this cycle's plan.
- [ ] `grep -n "DOC-101" docs/STATUS.md` shows no "queued" claim in Next candidates.
- [ ] `yarn test tests/consistency/templateParity.test.js` passes (mirrors byte-identical).

## 13. Migration / upgrade steps

N/A — additive fields and new scripts; existing installs unaffected. `ExitPredicate` absent → legacy gate behavior.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Effort enum values | low/medium/high | Matches host effort knobs (omp reasoning effort, Claude thinking budgets) without vendor names |
| Predicate grammar | `all(...)` + 3 terms only | Mechanical evaluation inside 3s hook deadline; no arbitrary shell |
| Panel size source | existing `modelRoles['review-panel']` | Mechanic #4 already ships the role→tier panel config; reuse, don't add a second knob |
| Validator placement | `src/core/` canonical + `.claude/ukit/index/` twin | Same pattern as taskBudgetValidator (C12 precedent) |
| Aggregation placement | script (not orchestrator prose) | Deterministic consensus math; orchestrator stays context-lean |
| high-risk escalation | one band up, cap smart | riskFloor is binary (none/high-risk); one band is the only defined move |

## 15. Review checklist

- [x] Mọi FR testable (Given/When/Then hoặc command).
- [x] Mọi layer fullstack cover hoặc N/A có lý do.
- [x] Không còn instruction mơ hồ.
- [x] Dependencies ghi rõ (file-level, §6).
- [x] Phase 0 sweep: INDEX empty, no TASKS.md, git clean, C49 archived — leftovers all planned here.
