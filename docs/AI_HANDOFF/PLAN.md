# PLAN — C50: finish v3 reshape leftovers + stale queue cleanup

## §1 Intent

Finish all assigned-but-unfinished work: the three unshipped pstack mechanics
(#6 multi-model diversity review, #7 exit-predicate-first autonomous loop,
#10 mechanical validators), the decision table v2 extension of
`MODEL_TIER_BY_CONTRACT`, and the stale `docs/STATUS.md` queue item claiming
DOC-101..107 are still queued (they shipped as 2.6.7 in C25).

Success looks like: the router emits `execution.effort` resolved through the v2
table; the review phase runs a configured tier panel with consensus aggregation;
the Stop gate mechanically checks a planner-written exit predicate; handoff docs
are structurally validated by a script that exits 1; and STATUS.md tells the
truth. All verified by the commands in §5.

## §2 Scope

**In scope** (5 tasks, all wave-1 parallel — disjoint Target Files):

- TASK-001 — decision table v2: `src/core/executionContracts.js`,
  `src/index/taskRouting.js`, `template_project/.claude/ukit/index/route-task.mjs`,
  `.claude/ukit/index/route-task.mjs`, `tests/consistency/executionContractSync.test.js`,
  `tests/core/decisionTableV2.test.js` (new).
- TASK-002 — mechanic #6 diversity review: `template_project/.claude/agents/code-reviewer.md`,
  `.claude/agents/code-reviewer.md`, `template_project/.omp/agents/code-reviewer.md`,
  `.omp/agents/code-reviewer.md`, `template_project/.claude/commands/ukit/handoff-review.md`,
  `.claude/commands/ukit/handoff-review.md`, `tests/consistency/reviewPanelContract.test.js` (new).
- TASK-003 — mechanic #7 exit predicate: `template_project/.claude/ukit/runtime/stop-coordinator.mjs`,
  `.claude/ukit/runtime/stop-coordinator.mjs`,
  `template_project/.claude/commands/ukit/handoff-fullstack.md`,
  `.claude/commands/ukit/handoff-fullstack.md`,
  `template_project/.claude/agents/handoff-planner.md`, `.claude/agents/handoff-planner.md`,
  `template_project/.omp/agents/handoff-planner.md`, `.omp/agents/handoff-planner.md`,
  `tests/hooks/stopCoordinator.test.js`.
- TASK-004 — mechanic #10 validators + panel aggregation scripts:
  `src/core/handoffDocValidator.js` (new), `src/core/reviewPanelAggregate.js` (new),
  `template_project/.claude/ukit/index/handoff-doc-validator.mjs` (new),
  `.claude/ukit/index/handoff-doc-validator.mjs` (new),
  `template_project/.claude/ukit/index/review-panel-aggregate.mjs` (new),
  `.claude/ukit/index/review-panel-aggregate.mjs` (new),
  `tests/core/handoffDocValidator.test.js` (new), `tests/core/reviewPanelAggregate.test.js` (new).
- TASK-005 — stale queue cleanup: `docs/STATUS.md`.

CONSTRAINT honored: no two tasks share a Target File. TASK-002's aggregation
script lives in TASK-004 (validator task owns all new scripts); TASK-003 owns all
`handoff-fullstack.md` and `handoff-planner.md` edits including the validator
invocation lines, so TASK-004 never touches contract docs.

**Out of scope** (recorded per Phase 0 sweep): mechanic #9 arena (M06 experiment,
deferred by M05.1' verdict), stage promotion shadow→canary (gated on measured
evidence), M04.1/M04.2/M06 (verdict keeps deferred), PT-06/PT-09 pilot (external
spending-cap blocker), C17 context-runtime (external UNIC contract blocker).
Mechanics #1–#5/#8 audited as already shipped — see SPEC.md §1.

## §3 Approach

- **Decision table v2**: keep `MODEL_TIER_BY_CONTRACT` as the base row; add
  `ROUTE_EFFORTS` + `resolveModelTier({executionMode, riskFloor, hostCapabilities})`
  returning `{tier, effort, advisoryOnly}`. High-risk floor escalates tier one
  band (cap smart) and sets effort high. Hosts that cannot bind a model/effort get
  `advisoryOnly: true` — the table stays deterministic text, per V3_RESHAPE §5's
  "no registry, no leases, no outbound calls". Mirror keeps a literal copy locked
  by the existing sync test (extended to compare resolver outputs).
- **Diversity review**: reuse the shipped `modelRoles['review-panel']` config
  (mechanic #4) as the panel definition — one `code-reviewer` spawn per entry,
  same rubric, `PANEL_MEMBER` field per verdict. Aggregation is a script
  (TASK-004) emitting an Agreement Map + consensus verdict; the lead member
  (judgment tier) applies Act on/Consider/Noted/Dismissed buckets. Rejected
  alternative: orchestrator-prose aggregation — nondeterministic and burns
  orchestrator context.
- **Exit predicate**: RUN.md gains one `ExitPredicate:` line written at P2.
  Grammar is deliberately tiny (`all(index:all-done, git:clean, file-exists:<p>)`)
  so the stop-coordinator evaluates it with ≤3 file reads inside the 3s hook
  deadline — no shell, no eval. `Phase: done` + failing predicate → block;
  missing predicate → legacy phase-only behavior (back-compat). The
  stalled-cursor breaker stays but reports predicate state. Rejected: arbitrary
  shell predicates — unsafe and over-budget inside a hook.
- **Mechanical validators**: canonical `src/core/handoffDocValidator.js` +
  shipped twin (C12 taskBudgetValidator pattern), exit 1 on violation — unlike
  the advisory budget validator, this one is a real gate. Wired at P2 (after task
  writes) and R5 (before push) in the fullstack contract.
- **STATUS fix**: replace the stale item with the shipped truth; renumber.

## §4 Test Plan

| Type | Test Name | Expected |
|------|-----------|----------|
| happy | resolveModelTier local-fix/none/full-caps | `{tier:'code', effort:'medium', advisoryOnly:false}` |
| edge (boundary) | resolveModelTier high-risk on review-release | tier stays 'smart' (cap), effort 'high' |
| edge (invalid input) | resolveModelTier unknown mode / missing hostCapabilities | `{tier:null, effort:null, advisoryOnly:true}` / advisoryOnly true |
| happy | mirror resolver parity | mirror outputs equal canonical for all 7 modes × 2 floors |
| happy | evaluateHandoffCursor done+predicate-pass | `{kind:'none'}` (release) |
| edge (state) | done+predicate-fail | `{kind:'block'}` naming failed term |
| edge (back-compat) | no ExitPredicate line | legacy phase-only release on done |
| edge (environment) | git:clean in non-git dir | term fails → block, no throw |
| happy | validateHandoffDoc on valid plan/task/report | `{ok:true}` |
| edge (structure) | plan missing §4 / task missing Test Cases / report missing RED_OUTPUT | `ok:false` naming the rule |
| edge (ordering) | plan sections out of order | `ok:false` order violation |
| happy | aggregatePanelVerdicts 2×approve | verdict `approved`, agreement map lists finding→members |
| edge (consensus) | 1 critical + 1 approve | `changes_requested`, critical finding high-signal |
| edge (malformed) | unparsable verdict block | counted absent, `unparsed` noted |
| regression | STATUS.md stale item | `grep` shows no "queued" claim for DOC-101..107 |

## §5 Verification

```bash
yarn test tests/core/decisionTableV2.test.js
yarn test tests/consistency/executionContractSync.test.js
yarn test tests/hooks/stopCoordinator.test.js
yarn test tests/core/handoffDocValidator.test.js tests/core/reviewPanelAggregate.test.js
yarn test tests/consistency/templateParity.test.js tests/consistency/ompAgentParity.test.js
node .claude/ukit/index/handoff-doc-validator.mjs docs/AI_HANDOFF/PLAN.md docs/AI_HANDOFF/tasks/TASK-001.md
grep -n "DOC-101" docs/STATUS.md   # must not show a "queued" claim
yarn test:release-core             # wave-boundary regression net
```

No lint/typecheck script exists in `package.json` (scripts: test, test:release-core,
test:artifact, test:liveness, docs:render:check, index:*, release:verify) — the
closest static gate is `yarn docs:render:check`, included where docs surface changes.

## §6 Acceptance

- [ ] `resolveModelTier` exported + mirrored; `execution.effort` emitted and validated.
- [ ] Reviewer contract + both review commands describe panel spawn, consensus≥2, buckets, Agreement Map.
- [ ] RUN.md `ExitPredicate:` evaluated by stop-coordinator; done+fail blocks; absent → legacy.
- [ ] `handoff-doc-validator.mjs` exits 1 on malformed docs, 0 on this cycle's files.
- [ ] `review-panel-aggregate.mjs` prints Agreement Map + consensus verdict.
- [ ] STATUS.md Next candidates item 1 corrected.
- [ ] All §5 commands pass; template/live mirrors byte-identical.

## §7 Global Constraints

- Node ≥18 ESM; no new runtime dependencies (repo ships only `yaml`).
- Every `template_project/.claude/{hooks,runtime,index}` file has a byte-identical
  `.claude/` twin — edit both or parity tests fail.
- `.claude/agents/*.md` and `.omp/agents/*.md` twins must stay semantically equal
  (ompAgentParity); `.claude/commands/` and template copy identical.
- Hook code must respect the 3s `UKIT_HOOK_DEADLINE_MS` budget; no network, no
  unbounded loops, advisory lanes never throw.
- Never write raw provider model IDs into shipped config/docs — role labels and
  tier names only (mechanic #4 rule).
- All 3 engines (Claude Code, Codex, omp) must keep working — contract text is
  tool-agnostic; scripts are POSIX/node only.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host (C46/C49 precedent)

## Planner Report

PLANNER_MODEL: devin/swe-2
PLAN_REVIEW: Approved by devin/swe-2

## Planner Self-Audit

Checklist: 14/14 pass
Fixed during audit: moved review-panel aggregation script from TASK-002 to
TASK-004 and gave TASK-003 sole ownership of handoff-fullstack.md /
handoff-planner.md edits — original split had two same-wave tasks sharing files.
Known gaps: panel diversity is nominal on this host (all tiers resolve to
devin/swe-2 via the gateway) — the contract and aggregation ship correctly, but
real cross-model signal requires a multi-model gateway; recorded, not a blocker.

## Plan Review Log

### Round 1 — 2026-09-23 · devin/swe-2
Status: Approved

COMPLETENESS:
  - SPEC §11 test matrix has no row covering FR-004's reviewer-contract/panel-spawn doc changes; PLAN TASK-002 fills the gap with tests/consistency/reviewPanelContract.test.js — acceptable, the spec matrix is the thinner artifact.
CONSISTENCY:
  - SPEC FR-004 cites "(FR-007)" for review-panel-aggregate.mjs; that script is defined in FR-008 — mislabel only, no scope impact.
CLARITY:
  - FR-006 "wave whose diff does not advance the exit predicate" leaves "advance" undefined; executor should pin a mechanical metric in the contract text (e.g. passing-term count increases, or fail→pass transition).
  - FR-007 requires PLAN.md "§1..§6 headings in order" while this plan carries §7; validator rule should state extra trailing sections are permitted.
SCOPE:
  - none — 5 disjoint-file tasks, non-goals explicit, leftovers match the C49 audit.
YAGNI:
  - none — rejected alternatives documented; no unrequested features.

NOTES: Reviewer and planner both run devin/swe-2 (gateway binds all tiers); same-model isolation waived per the human-approved override recorded above (C46/C49 precedent).
