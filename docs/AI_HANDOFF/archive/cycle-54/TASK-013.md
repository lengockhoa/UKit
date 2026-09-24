# TASK-013 — Optimization knowledge base and offline evaluator packet

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (W5)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF-FR02, DF-FR12; §7; §12
- Supersedes: `(none)`
- Supersedes by: `(none)`

## Goal

Persist evidence-linked optimization history (hypothesis→experiment→guardrails→decision→rollback) and build the compact offline AI-evaluator packet — evaluator opinion stored separately from facts, never promoted to policy automatically.

## Target Files

- `src/core/observability/evaluation/optimizationKnowledge.js` (new) — `recordOptimization(entry): { id }` + append-only JSONL store under observability storage root
- `src/core/observability/evaluation/aiPacket.js` (new) — `buildEvaluatorPacket(summaries): SafePacket` (bounded, sanitized summary→anomaly→representative evidence only)
- `tests/core/observability/optimization.test.js` (new)

## Progress

- 2026-09-24T18:26:00+07:00 · milestone: green · last-green: optimization.test.js 7/7 + privacy.test.js 118/118 · files: src/core/observability/evaluation/optimizationKnowledge.js, src/core/observability/evaluation/aiPacket.js, tests/core/observability/optimization.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | full lineage persists | opportunity→pre-registered experiment→reviewed result round-trip: record carries baseline, variant, evidence refs, quality guardrail, decision, versions, rollback criterion; re-read yields identical record | synthetic lineage |
| 2 | unit | AI packet is bounded and safe | `buildEvaluatorPacket` over corpus summaries → packet ≤ 16KB, contains only sanitized summary/anomaly/evidence-digest fields, zero leak-corpus strings, zero raw prompt/tee content; deterministic output | corpus + leak scan |
| 3 | edge | unsupported AI finding rejected | packet/finding with missing evidence ref or unknown provenance source → `recordOptimization` stores it with `status: 'unsupported'`; such records can never carry `decision: 'promoted'` (enforced invariant + test) | synthetic |
| 4 | edge | rollback/negative results preserved | regression after rollout recorded → original entry immutable; reversal stored as NEW linked entry; negative result kept, never erased | synthetic lineage |
| 5 | regression | advisory tuning untouched | `src/learning/tuning.js` suite green; no writes from this module to any runtime config file (fs-scan assertion: module writes only inside observability storage root) | existing suite + tmp dirs |

## Test Files

- `tests/core/observability/optimization.test.js` (new)

## Verification Commands

```bash
yarn vitest run tests/core/observability/optimization.test.js tests/core/observability/privacy.test.js
```

Lint/typecheck: N/A (no such script in package.json).

## Acceptance Criteria

- [ ] `recordOptimization` + `buildEvaluatorPacket` exist with SPEC §8 signatures.
- [ ] Evaluator receives ONLY compact allowed summary/anomaly/representative evidence; decision/evaluator versions + confidence type + limits + alternative causes persist separately from facts.
- [ ] No automatic runtime config writes; `applied` requires controlled-rollout evidence field.
- [ ] AI packet test uses deterministic fixtures only — no external model call anywhere in CI.
- [ ] Tests PASS after RED.

## Dependencies

- TASK-008 (TraceSummary), TASK-012 (Opportunity), TASK-004 (sanitization for packet), TASK-011 (bundle-derived evidence refs where applicable)

## Interfaces

- Consumes: `Opportunity[]` (TASK-012), `TraceSummary[]` (TASK-008), `sanitizeForSupport` (TASK-004)
- Produces: `recordOptimization(entry): { id }`, `listOptimizations(filter)`, `buildEvaluatorPacket(summaries): SafePacket` (TASK-014 gate checks + optional evaluator consumption); `OptimizationRecord = { id, opportunity_id, baseline, variant, evidence_refs[], guardrail, decision: 'hypothesis'|'promoted'|'rejected'|'rolled_back'|'unsupported', versions{}, rollback_criterion, created_at }`.

---

## Discussion

### 2026-09-24 · planner · unic-smart (devin/swe-2)
→ @executor: the offline AI evaluator ITSELF (model calls) is out of scope — this task delivers the packet contract + KB so a future evaluator (possibly `unic-decision`-adjacent, possibly external) can be plugged in behind flags. `src/learning/tuning.js` stays advisory.

---

<!-- Phase 3 executor append `## Executor Report` below this separator. -->

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:task (Exec013-2)
SUMMARY: Implemented append-only optimization KB (`recordOptimization`/`listOptimizations` via `createOptimizationStore({root})`) and bounded sanitized `buildEvaluatorPacket` (≤16KB, deterministic, redaction+scanner pipeline). Unsupported findings (missing evidence refs / unknown provenance) are stored as `decision:'unsupported'` and can never carry `applied`/`promoted`; `promoted`/`applied` require `controlled_rollout.evidence_refs` (TypeError otherwise). Rollback = new linked record via `supersedes`; originals immutable.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases covered (lineage round-trip, bounded+safe packet w/ leak corpus, unsupported rejection + promotion invariant, rollback immutability, advisory boundary fs-scan + source scan)
FILES_CHANGED:
  - src/core/observability/evaluation/optimizationKnowledge.js: new — append-only JSONL KB, provenance/decision invariants
  - src/core/observability/evaluation/aiPacket.js: new — buildEvaluatorPacket, PACKET_MAX_BYTES=16KB, sanitized+bounded+deterministic
  - tests/core/observability/optimization.test.js: new — 7 tests
TESTS_ADDED:
  - tests/core/observability/optimization.test.js: full lineage persists; unsupported finding rejected; rollback preserved; packet bounded+safe+deterministic; large-input truncation; writes-only-in-root; no-config-write source scan
RED_OUTPUT: |
  FAIL tests/core/observability/optimization.test.js
  Error: Failed to load url ../../../src/core/observability/evaluation/optimizationKnowledge.js ... Does the file exist?
  Test Files 1 failed (1) — module did not exist (expected RED)
VERIFICATION:
  command: yarn vitest run tests/core/observability/optimization.test.js tests/core/observability/privacy.test.js  (run as ./node_modules/.bin/vitest — worktree has no install; node_modules symlinked to repo root)
  result: 125 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/core/observability/optimization.test.js (7 tests) 34ms
    ✓ tests/core/observability/privacy.test.js (118 tests) 78ms
    Test Files  2 passed (2)
    Tests  125 passed (125)
ISSUES: none — note: `recordOptimization` is exposed via `createOptimizationStore({root})` factory (createRecorder precedent) since the store needs a root; SPEC §8 signature `recordOptimization(entry): { id }` preserved on the returned method.
HANDOFF_TO_REVIEWER: yes — handoff mode, DONE

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2 (executor model unverified — human confirm; host has single model, PLAN.md Model-Tier Guard Override applies)
- EXECUTOR_MODEL: devin/swe-2
- VERIFICATION_RERUN: `./node_modules/.bin/vitest run tests/core/observability/optimization.test.js tests/core/observability/privacy.test.js` → 125 pass / 0 fail / exit 0 (matches executor report)
- FINDINGS:
  - critical: none
  - important: none
  - minor:
    - `recordOptimization` re-reads the whole JSONL file per write (`countExistingLines`) — O(n) per record; fine at KB scale, note if volume grows.
    - `buildEvaluatorPacket` sanitizes each trace entry twice (`traceEntryOf` already sanitizes durations; outer `sanitizeValue` re-redacts all strings) — harmless, slightly wasteful.
    - SPEC §8 signature `recordOptimization(entry)` is delivered via `createOptimizationStore({root})` factory — documented deviation, consistent with createRecorder precedent.
    - Invariants verified in code: unsupported findings forced to `decision:'unsupported'` + `applied:false`; `promoted`/`applied` without `controlled_rollout.evidence_refs` throws TypeError; append-only, rollback via `supersedes`; writes confined to `root`.
- NEXT_STATUS_FOR_INDEX: done
NEXT: ready for review

OVERRIDE_APPROVED_BY: human (2026-09-24) — single-model host; reviewer==executor unavoidable; see PLAN.md ## Model-Tier Guard Override
