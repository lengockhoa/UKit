# PLAN — C76 data-foundation W6 G6 (DF-12/13 closed-loop + rollout, FINAL)

## 1. Intent and scope

Close the W6 G6 gate on main @ `8a57462e`: findings contract with
alternative explanations on the optimization KB, an optional advisory
AI-evaluator findings validator, a pure staged controlled-experiment
planner over the existing off→shadow→canary→default seam ladder, and
the W6 release-evidence doc — over the existing stack
(`evaluation/{optimizationKnowledge,aiPacket,replay,scorecard,
perturbation}.js`, `rollout.js`, `agentRuntime/evaluation.js`,
`scripts/bench/data-foundation.mjs`, rollout/optimization test suites
green). Audit + gap-close + proof, not re-implementation. **Recorder
flag stays `off`; zero producer migration; zero `template_project/`
changes; no model calls; no automatic policy change; prepare-only
release posture (no version bump, no npm publish).** SPEC.md
G6-FR01–09 is normative; gaps GAP-a…d are the work items. Carried
answers: quality > speed > tokens; evaluator advisory-only; unknown
stays UNKNOWN; planner emits actions, never executes.

## 2. Approach and file ownership

- TASK-001 (KB findings contract — wave 1):
  - `src/core/observability/evaluation/optimizationKnowledge.js` —
    add `alternative_explanations` (stringList passthrough, immutable
    once written); when `decision==='promoted'` or `applied===true`,
    additionally require `alternative_explanations` non-empty →
    TypeError otherwise (extends existing evidence_refs guard; keep
    error messages distinct). Keep `unsupported` coercion order:
    supported-check first, then promotion guard.
  - `tests/core/observability/optimization.test.js` — extend:
    happy path promoted record carries alternatives + is listed back
    verbatim; edge: promoted without alternatives → TypeError;
    edge: reversal record via `supersedes` retains original (no erase);
    edge: `applied:true` + no alternatives → TypeError;
    hypothesis records MAY omit alternatives.
- TASK-002 (evaluator findings validator — wave 1, parallel):
  - `src/core/observability/evaluation/findings.js` — NEW pure module:
    `FINDING_CONFIDENCE = Object.freeze(['high','medium','low',
    'unknown'])`; `validateEvaluatorFindings(payload) →
    { findings[], rejected[] }` — each candidate requires `claim`
    (non-empty string) + `evidence_refs` (≥1) + `confidence` in enum
    (missing → `'unknown'`); missing claim/refs → `rejected[]` with
    `{ candidate_index, reason }` (never silently dropped); any input
    `decision`/`applied` is stripped — output findings carry
    `decision:'unsupported'` shape only (advisory; promotion remains
    KB-side with full evidence requirements). No I/O, no fs, no model
    calls; malformed payload → `rejected` all, never throw on data.
  - `tests/core/observability/findings.test.js` — NEW: happy path
    valid finding → `findings[]` advisory shape; edge: missing
    evidence_refs → `rejected[]` + reason; edge: input asserting
    `decision:'promoted'`/`applied:true` → output is stripped to
    advisory, never survives; edge: non-array/garbage payload → all
    rejected, no throw; confidence coercion to `'unknown'`.
- TASK-003 (controlled-experiment planner — wave 1, parallel):
  - `src/core/observability/evaluation/experimentPlan.js` — NEW pure
    module: `planControlledRollout({ optimization, gate }) →
    { actions[] }` where `optimization` is a KB-shaped entry and
    `gate` a `computeGateComparison` result. Actions:
    `{ type:'promote', seam, stage, requires_evidence_refs:true }`
    for each stage in rank order off→shadow→canary→default ONLY when
    `gate.verdict==='pass'` AND `controlled_rollout.evidence_refs`
    non-empty; `{ type:'hold', reason }` when verdict
    `non-inferior`/`unknown`; `{ type:'kill', reason }` when
    `forbiddenFailures>0` or `rollback_criterion` triggered flag is
    passed. Planner NEVER calls `resolveSeamConfig`/`killSwitch`/fs —
    it emits intent; pin purity.
  - `tests/core/observability/experimentPlan.test.js` — NEW: pass+
    evidence → ordered promote actions across seams/stage ladder;
    non-inferior/unknown → hold + zero promote actions; forbidden
    failure → kill action; missing evidence_refs → hold even on
    pass; module does not import rollout/config mutation APIs
    (static import pin or behavior pin).
- TASK-004 (W6 evidence doc + consistency — wave 2, depends on 1–3):
  - `docs/AI_HANDOFF/inventory/w6-closed-loop-evidence.md` — NEW:
    findings contract (evidence_refs + alternative_explanations +
    advisory-only rule), evaluator findings flow (packet → validator
    → rejected/unsupported), staged controlled-experiment action
    vocabulary (promote/hold/kill, emits-not-executes), kill-switch
    semantics recap, release-gate evidence list (cross-engine note:
    machinery is pure Node — engine-agnostic; package parity;
    security gate independence; perf posture), prepare-only release
    statement, explicit unknowns from SPEC §6.
  - `tests/consistency/w6Evidence.test.js` — NEW: cited test/module
    names exist verbatim; `experimentPlan.js` + `findings.js` import
    no `node:fs` (pure pin); promoted-fixture without alternatives →
    TypeError (construction pin); doc's alternative-explanations +
    prepare-only statements present; no version bump —
    `package.json` version unchanged vs git HEAD (or a static
    prepare-only marker consistent with cycle rules).

## 3. Waves (≤2 parallel)

| Wave | Tasks | Ownership |
|---|---|---|
| W1 | TASK-001 ∥ TASK-002 ∥ TASK-003 (max 2 live at once; queue third) | Disjoint: 001 owns `optimizationKnowledge.js`+`optimization.test.js`; 002 owns `findings.js`+`findings.test.js` (new); 003 owns `experimentPlan.js`+`experimentPlan.test.js` (new) |
| W2 | TASK-004 | Depends on all W1 (doc names implemented semantics); disjoint files |

## 4. Test plan

TDD where behavior is new: alternatives guard, findings validation,
planner action vocabulary, consistency pins — all RED-before-code.
Existing observability/rollout tests must stay green; audit-justified
edits only (KB guard extension is the only existing-file behavior
change — all other new code is new modules). Findings tests feed
deterministic mock payloads — no external model call in CI (DF-12).
`tests-map.json` sparse for observability; Verification Commands name
files directly. Full `yarn test` at wave boundary. Lint/typecheck:
N/A (no scripts). `npm pack --dry-run --json` parity already covered
by rollout.test.js — rerun at boundary.

## 5. Verification Commands

```bash
yarn vitest run tests/core/observability/optimization.test.js
yarn vitest run tests/core/observability/findings.test.js
yarn vitest run tests/core/observability/experimentPlan.test.js
yarn vitest run tests/consistency/w6Evidence.test.js
yarn vitest run tests/core/observability/ tests/core/agentRuntime/evaluation.test.js   # slice sweep
yarn test                                           # wave boundary
npm pack --dry-run --json
git diff --check
```

## 6. Acceptance Criteria

- SPEC G6-FR01–09 satisfied; gate evidences §4.1–7 proven by named
  tests: alternatives enforced on promotion, findings rejected-not-
  dropped, advisory-stripping by construction, promote/hold/kill
  vocabulary with verdict-gated promotion, kill-switch pins green,
  evidence doc + prepare-only parity.
- Existing observability/agentRuntime tests unchanged-green.
- No diffs in `template_project/`, `emit/`, `segments/`, `privacy/`,
  `support/`, `schema/`, flags, producer call sites, or
  `package.json` version.
- `yarn test` clean at boundary; reviewer APPROVED /
  APPROVED-WITH-MINOR.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/
executor tier separation is structurally unavailable; standing
human-approved override on record for C52–C75 (same host). Reviewer
must still independently re-run Verification Commands and refuse
rubber-stamping.

## Planner Report

PLANNER_MODEL: devin/swe-2

## Planner Self-Audit

Checklist: scope = W6 G6 only (DF-12/13; no new producers/no
auto-policy); flag-off honored; audit-first verified on disk
(`optimizationKnowledge.js` has no `alternative_explanations` — GAP-a
real; `aiPacket.js` outbound-only, no inbound findings validator —
GAP-b real; `rollout.js` stages/kill exist but no controlled-experiment
planner — GAP-c real; no W6 evidence doc — GAP-d real); no-auto-policy
doubled (planner emits actions, never executes + purity pin);
advisory-only doubled (KB coercion + validator stripping); ≤2
parallel with disjoint ownership (3 W1 tasks all-new/disjoint files —
TASK-001 touches only its module+its test); TASK-004 depends on all
W1; each task has exact files, signatures, test files, commands, ≥1
happy + ≥2 edge; override block present.

## Plan Review Log

## Plan Review

Status: **Approved** (reviewer: devin/swe-2 — single-model host, override on record).

Audit re-verified on disk @ 8a57462e: `optimizationKnowledge.js:104–113`
has the supported-coercion + `controlled_rollout.evidence_refs` TypeError
but no `alternative_explanations` (GAP-a real); `findings.js` and
`experimentPlan.js` do not exist (GAP-b/c real); `rollout.js` exports
`SEAM_NAMES`/`SEAM_MIN_STAGE`/`killSwitch` with restrictive-only
overrides + bound-view seam scoping as claimed; `evaluation.js` floor
`0.05`, `COMPARABLE_RUNS=9`, forbidden→unknown→quality→p95 verdict
order confirmed; no `tests/consistency/w6Evidence.test.js` (GAP-d
real). Coverage DF-12/13 complete: evidence-linked findings + alt
explanations, advisory-only evaluator (double-locked: KB coercion +
validator strip), staged emit-only planner, kill-switch pins,
cross-engine/package/security/perf evidence doc, prepare-only release.
Waves disjoint; TASK-004 correctly sequenced on W1; every task testable
(≥1 happy + ≥2 edge, deterministic mocks).

Minor (non-blocking):
- SPEC G6-FR05 signature `{optimization, stages, gate}` vs
  TASK-003/PLAN `{optimization, gate}` — stages are a fixed ladder so
  the drop is harmless, but TASK-004's doc must name the shipped
  signature (consistency test pins verbatim names).
- TASK-003 hardcodes stage→seam mapping; prefer importing frozen
  `SEAM_MIN_STAGE`/`SEAM_NAMES` (already permitted) to avoid drift.
- "pass + forbiddenFailures>0" edge is unreachable from real
  `computeGateComparison` output (forbidden → `non-inferior` hard gate);
  keep as defensive test, note fabrication in test comment.
- INDEX lists TASK-004 `blocked` while the task file says `ready` —
  reconcile status on wave-2 dispatch.

Override block valid; reviewer must still re-run Verification Commands.
