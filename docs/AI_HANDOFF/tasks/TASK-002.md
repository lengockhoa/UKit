# TASK-002 — MemoryHit schema + dual-score ranking (M05-01 core, M05-03)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002; §7; §8; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create `src/core/memory/memoryHit.js` — pure module with `buildMemoryHit`
(provenance-carrying hit object: citation, as-of, freshness slot, reason
codes, backward-compat fields) and `rankHits` (eligibility-first composite
ranking: lexical + type + evidence + recency; `confidence` never read;
id-dedup; per-hit `reasons`).

## Target Files

- `src/core/memory/memoryHit.js` (new) —
  `buildMemoryHit(record, { freshness = null, score = 0, reasons = [] } = {})
  → MemoryHit` per SPEC §8: `{id, type, scope, projectId, snippet,
  citation:{kind,locator,observedAt}|null, observedAt, validFrom,
  validUntil, revision, freshness, reasons, relevanceScore, summary,
  source, timestamp}`. Citation = first evidence entry with non-empty
  locator (opaque passthrough). `snippet` = text ≤160 chars.
  `observedAt` = max `evidence[].observed_at` else `created_at`.
  `rankHits(records, { queryTokens, eligibleCtx, policy, scope = 'all',
  limit = 10, now } = {}) → MemoryHit[]` — `eligible()` gate + requested-
  scope narrowing — MUST reuse `LEGACY_SCOPE_MATCH` and
  `RECORD_TYPE_WEIGHTS` via shared export from `retrieval.js` (no
  duplicated constants; add a parity test if export shape changes), then composite
  `lexical(scoreRecordTokens) + typeWeight + evidenceBonus(+1 if any
  locator-bearing evidence) + recencyBonus(bounded decay on created_at)`;
  sort score desc → created_at desc → text asc; dedup by id; slice limit.
  `reasons` collects contributing signals (`'lexical'`, `'type:<type>'`,
  `'evidence'`, `'recency'`). `confidence` MUST NOT be read.
- `tests/core/memoryHit.test.js` (new) — cases 1–10.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | buildMemoryHit on evidenced record | citation `{kind:'file',locator,observedAt}`; observedAt = max observed_at; compat fields `summary`/`source`/`timestamp` set | record with 2 evidence entries |
| 2 | edge (no-citation) | record without evidence | `citation: null`; `observedAt = created_at` | minimal record |
| 3 | edge (locatorless) | evidence entries all lacking locator | `citation: null` | evidence with kind/observed_at only |
| 4 | happy | rankHits on mixed corpus | eligible-only output; composite order (lexical+type+evidence+recency) beats pure lexical where designed | 4-record fixture |
| 5 | edge (confidence) | high-confidence ineligible record vs low-confidence eligible | ineligible excluded; confidence never promotes | record with confidence 1.0 + status 'stale' |
| 6 | edge (dedup) | input array with duplicate id | one hit per id | duplicated record |
| 7 | edge (scope) | `scope:'user'` vs `'project'` requested | requested-scope narrowing matches retrieval.js LEGACY_SCOPE_MATCH semantics | mixed-scope records |
| 8 | edge (reasons) | hit with evidence + recent + type weight | `reasons` contains `'lexical'`, `'type:project_rule'`, `'evidence'`, `'recency'` as applicable | evidenced recent project_rule |
| 9 | edge (empty) | zero eligible records / empty query tokens | `[]`; no throw | empty/ineligible corpus |
| 10 | unit (purity) | rankHits twice on same input | identical output; no I/O (module imports no fs) | same fixture |

## Test Files

- `tests/core/memoryHit.test.js` (new) — cases 1–10.

## Verification Commands

```bash
yarn vitest run tests/core/memoryHit.test.js
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: new module → new dedicated test file (≥1 file floor).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] `buildMemoryHit`/`rankHits` pure — no fs/I/O imports, deterministic.
- [ ] MemoryHit shape exactly per SPEC §8 incl. backward-compat fields.
- [ ] `confidence` never read in ranking (grep-able absence + test 5).
- [ ] `reasons` non-empty on every returned hit (SPEC FR-002).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — wave 1. Parallel with TASK-001 (disjoint files).

## Interfaces

- Consumes: `eligible` from `policy.js`; `scoreRecordTokens`, `tokenize`
  from `recordIndex.js`; record shape from `records.js`.
- Produces: `buildMemoryHit(record, {freshness?, score?, reasons?})
  → MemoryHit`; `rankHits(records, {queryTokens, eligibleCtx, policy,
  scope?, limit?, now?}) → MemoryHit[]` — consumed by TASK-003
  (`retrieval.js` search/expand); `MemoryHit` shape consumed by TASK-004
  (CLI + mirrors).

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Type weights reuse `RECORD_TYPE_WEIGHTS` from retrieval.js (project_rule 7,
derived_fact 5, procedure 5, episode 3) — extract to a shared export or
keep a synced copy guarded by test; do NOT invent a second weighting.
Freshness is a slot on the hit (`freshness` param) — this module stays
pure; TASK-003 injects resolver output post-rank.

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

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (DisappointedFrog) / RED_OUTPUT: `Test Files 1 failed (1) — Failed to resolve import "../../src/core/memory/memoryHit.js"`
- Status: `done` — all 12 tests pass (cases 1–10 + snippet-truncate + parity).
- Files: `src/core/memory/memoryHit.js` (new, pure — no fs/I/O, no `confidence` token), `tests/core/memoryHit.test.js` (new), `src/core/memory/retrieval.js` (added `export` to existing `RECORD_TYPE_WEIGHTS` + `LEGACY_SCOPE_MATCH`; no logic change).
- Design: composite = `scoreRecordTokens` + `typeWeight/10` (≤0.7) + `+1` locator-evidence bonus + exp decay (30-day half-life) on `created_at`; sort score desc → created_at desc → text asc; first-occurrence id dedup; `reasons` always non-empty (`type:<type>` unconditional). Empty `queryTokens` → `[]` (test 9). Freshness stays a slot — TASK-003 injects post-rank.
- Verify: `vitest run tests/core/memoryHit.test.js` → 12/12 pass; `git diff --check` clean; `recordIndex`+`retrieverRrf` suites still pass after export edit. Changes left UNCOMMITTED.

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL: devin/swe-2 — same as reviewer; standing Model-Tier Guard Override (PLAN.md) recorded and applied.
- VERIFICATION_RERUN: `yarn vitest run tests/core/memoryHit.test.js` → 12/12 pass; `git diff --check` clean. PASS.
- FINDINGS:
  - Correctness: `buildMemoryHit` matches SPEC §8 shape incl. compat fields; citation = first locator-bearing evidence (opaque passthrough); `observedAt` = max evidence observed_at else created_at. `rankHits` is eligibility-first (`eligible()` + `LEGACY_SCOPE_MATCH` narrowing), composite = lexical + type/10 + evidence +1 + bounded exp recency; sort/dedup/limit per spec; `confidence` never read (grep-verified).
  - Shared constants: `RECORD_TYPE_WEIGHTS`/`LEGACY_SCOPE_MATCH` exported from retrieval.js, single source — no duplicated weighting; parity test present.
  - Minor (non-blocking): records with missing/duplicate `id` collapse into one hit via `seen` — acceptable given store assigns ids; `matchesRequestedScope` unknown-scope fallback is reasonable.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C59 precedent). Reviewer independently re-ran Verification Commands.
