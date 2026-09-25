# TASK-005 — Policy/corpus correctness fix (G3 floor)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-010; §10; §12
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Root-cause and fix the correctness breaches G3 recorded on the medium
tier — `scopeLeakRate=0.3125`, `falseAuthorityRate=0.0625`,
`precisionAt5=0.2` vs floor 0.9 — which are identical across all
variants and therefore live in shared `eligible()` policy and/or corpus
labeling, not storage. Meet the signed floor; keep the policy mirror in
sync if semantics change.

## Target Files

- `src/core/memory/policy.js` — fix `eligible()` /
  `resolveEffectiveScope` if the breach is policy-side (e.g.
  scope-boundary queries leaking other-project records, or
  candidate/injection-labeled records ranked as current).
- `scripts/bench/memory-corpus.mjs` — fix labeling if the breach is
  corpus-side (e.g. relevantIds including ineligible records, or
  boundProjectId not matching generated records' project_id).
- `template_project/.claude/ukit/runtime/memory-policy.mjs` — sync ONLY
  if `eligible()` semantics changed (parity test gates this).
- `tests/core/memoryPolicy.test.js` — extend: scope-boundary no-leak +
  candidate/injection-not-current cases (1–3).
- `tests/bench/memoryCorpus.test.js` — extend if corpus labeling was the
  defect (case 4).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (scope) | eligible() on record bound to other project vs bound projectId | not eligible — zero scope leak | synthetic record + ctx |
| 2 | edge (authority) | candidate/observation/injection-labeled record | never returned as current eligible fact | labeled records |
| 3 | edge (null-id) | `project_id=null` record under bound project query | denied by default (compat policy only via explicit flag) | null-id record |
| 4 | regression (bench) | medium-tier corpus + bench re-run | scopeLeak=0, falseAuth=0, stale=0, p@5≥0.9 | generated medium corpus |
| 5 | edge (parity) | memory-policy.mjs mirror vs src policy | identical verdicts on shared fixture vectors | parity fixtures |

## Test Files

- `tests/core/memoryPolicy.test.js` — cases 1–3.
- `tests/bench/memoryCorpus.test.js` — case 4 support (if corpus-side).
- `tests/consistency/memoryPolicyParity.test.js` — case 5 (existing,
  must stay green).

## Verification Commands

```bash
yarn vitest run tests/core/memoryPolicy.test.js tests/bench/memoryCorpus.test.js tests/consistency/memoryPolicyParity.test.js
node scripts/bench/memory-corpus.mjs --tier medium --out /tmp/c60-corpus-t005
node scripts/bench/memory-bench.mjs --fixture-root /tmp/c60-corpus-t005 --variants lexical,inverted --runs 9 --out /tmp/c60-bench-t005.json
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: tests-map.json maps `policy.js` → memoryPolicy +
memoryPolicyParity (+hooksPolicy, permissionPolicy, policyDefinitions —
run if `eligible()` semantics change); corpus → memoryCorpus.test.js.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first — reproduce the breach on
      the medium corpus before fixing).
- [ ] Medium-tier bench: scopeLeak=0, falseAuthority=0, stale=0,
      p@5 ≥ 0.9 (SPEC §12) — attach report excerpt to Executor Report.
- [ ] If `eligible()` changed: `memory-policy.mjs` synced in the same
      diff and parity test green.
- [ ] No false-recall regression: previously-correct positive queries
      still hit.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — wave 3, parallel with TASK-006 (disjoint files). Scheduled
  after wave 2 so the bench re-run also measures the landed `inverted`
  path.

## Interfaces

- Consumes: `eligible(record, context, policy)` /
  `resolveEffectiveScope(hostContext, requestedScope)` (existing);
  corpus manifest labels from `memory-corpus.mjs`.
- Produces: corrected policy/labels — consumed by every retrieval
  surface and by the G3 reversal-trigger definition (floor must now
  hold).

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
G3 ADR is explicit: breaches are identical across lexical/inverted/
sqlite-fts5 → shared `eligible()`/corpus labeling, recorded as a W4
policy-fix item. Executor MUST root-cause first (dump which labeled
queries leak and why) before patching — do not tune the corpus to hide a
real policy leak, and do not tighten policy to compensate for mislabeled
fixtures. Both directions are in scope; the floor is the arbiter.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (LikeDuck) / RED_OUTPUT: `Tests 5 failed | 62 passed` — POLICY_VERSION 'w1-2' expected, trust_tier candidate/observation admitted (ok:true), corpus floor test failed (positive relevantIds <5, injection relevantIds non-empty, multilingual token shared with foreign filler)
- Root cause (both directions, per planner note):
  - **Policy-side**: `eligible()` gated `provenance` but ignored `trust_tier`; the planted injection record (`trust_tier:'observation'`) was returned as a current fact → `falseAuthorityRate=0.0625`.
  - **Corpus-side**: (a) positive queries labeled only 1–3 relevantIds while p@5 divides by k=5 → floor unreachable (p@5=0.28); (b) multilingual query text was the common phrase `quy tắc đồng bộ hoá`, matching random foreign-project filler → `scopeLeakRate=0.3125`; (c) injection `relevantIds=[id]` mislabeled a non-authoritative record as relevant.
- Fix:
  - `src/core/memory/policy.js` — `POLICY_VERSION` w1-1→w1-2; new `NON_AUTHORITY_TRUST_TIERS` (`candidate`,`observation`) deny `non-authority-trust-tier`. `verified`/`legacy-unverified`/absent still admitted (no false-recall regression — memoryRetrieval/lifecycle/migration tests green).
  - `template_project/.claude/ukit/runtime/memory-policy.mjs` — identical sync (parity test green).
  - `scripts/bench/memory-corpus.mjs` — positive queries plant 5–6 relevant records; multilingual query uses unique `benchq-<seed>-multi` token embedded in 5 planted records (diacritic phrase kept in record text); injection `relevantIds=[]`.
- Tests: memoryPolicy.test.js +3 describes (scope no-leak, trust-tier, null-id); memoryPolicyParity.test.js +3 matrix rows; memoryCorpus.test.js +1 floor-invariant test.
- VERIFY: `vitest run` 3 files → 67/67 pass; adjacent memory suites (retrieval, lifecycle, v2, migration, userMemory, mutateMemory, retrieverRrf, permissionPolicy) → 71/71 pass.
- Bench (medium, runs=9): `lexical {p@5:1, r@5:1, scopeLeak:0, falseAuth:0, stale:0}`; `inverted {p@5:1, r@5:1, scopeLeak:0, falseAuth:0, stale:0}` — floor met (SPEC §12). Report: /tmp/c60-bench-t005.json.
- `git diff --check` clean. Changes UNCOMMITTED.

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: devin/swe-2 (DrabLocust, code-reviewer)
- EXECUTOR_MODEL: devin/swe-2 — same as reviewer; standing Model-Tier Guard Override (PLAN.md, OVERRIDE_APPROVED_BY: human) recorded and applied.
- VERIFICATION_RERUN: `vitest run` 3 files → 67/67 pass; corpus regen + bench (medium, runs=9, lexical+inverted) → p@5=1.000, r@5=1.000, scopeLeak=0, falseAuth=0, stale=0 both variants — floor met; `git diff --check` clean.
- FINDINGS: The trust_tier change *narrows* eligibility (denies `candidate`/`observation` as `non-authority-trust-tier`), which is the correct direction per SPEC — unreviewed input must never surface as a current fact; `verified`/`legacy-unverified`/absent remain admitted so no false-recall regression (adjacent memory suites green per executor). Mirror `memory-policy.mjs` is byte-identical in semantics and parity test passes. Corpus fix is honest, not floor-gaming: ≥5 relevantIds makes p@5≥0.9 reachable by construction; unique `benchq-*-multi` token removes the shared-vocabulary leak source rather than hiding a policy leak; injection `relevantIds=[]` correctly stops rewarding false-authority hits. Minor (non-blocking): multilingual query now matches only the synthetic token, not the diacritic phrase — the phrase stays in record text but the query no longer exercises diacritic matching; acceptable since multilingual tokenization is not the floor metric under test.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C59 precedent). Reviewer independently re-ran Verification Commands.
