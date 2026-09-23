# TASK-003 — M07 decision registry, atomic preflight, lease + cache epoch

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (M07 layering, step 2)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005, FR-006, FR-007; §7 (C13–C17)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add the decision catalog (C17), the atomic preflight bundle builder/validator/applier (C15), and the lease + cache-epoch reducer (C16) — all pure logic over the TASK-002 protocol; no route wiring yet.

## Target Files

- `src/decision/registry.js` (new) — `registerDecision`, `getDecision`, `listDecisions`, `validateRegistry`; ships initial catalog (7 `preflight.*` + `route.intent-kind.v1`, `route.rigor.v1`, `capability.impact.v1`, `verify.depth.v1`, `resume.next-action.v1`, `learn.candidate-class.v1`).
- `src/decision/preflight.js` (new) — `buildPreflightBatch`, `validatePreflightAnswers`, `applyPreflight` (decide→validate→apply→capture→acknowledge→receipt; atomic bundle, never half-applied).
- `src/decision/lease.js` (new) — `createLease`, `consumeLease`, `invalidateLease`, cache-epoch record (`pre-lane|native-cache-safe|new-epoch`).

## Progress

- 2026-09-24T01:11:40 · milestone: red · last-green: none · files: tests/decision/registry.test.js, tests/decision/preflight.test.js, tests/decision/lease.test.js · drift: none
- 2026-09-24T01:16:00 · milestone: green · last-green: yarn test tests/decision/ — 63 pass (24 new + 39 existing) · files: src/decision/registry.js, src/decision/preflight.js, src/decision/lease.js, tests/decision/registry.test.js, tests/decision/preflight.test.js, tests/decision/lease.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | register + validate initial catalog | `validateRegistry()` → `{valid:true}`; all keys unique, families/owners set | catalog fixture |
| 2 | unit (happy) | buildPreflightBatch → valid answers → applyPreflight | atomic bundle `{executionLane,executionModelRole,reasoningEffort,rigor,activeCapabilities,verificationDepth,lease}`; status `applied` after ack | host caps fixture |
| 3 | edge (cross-field) | model that doesn't support chosen effort | bundle rejected, not coerced; status `blocked` | incompatible model/effort |
| 4 | edge (atomicity) | one preflight answer invalid | whole bundle not applied (never half old/half new) | partial-invalid answers |
| 5 | edge (lease) | invalidate on each code; consume to 0 | each invalidation code voids lease; `remaining` decrements; expired lease → re-decide | lease fixture |
| 6 | edge (cache) | unsafe mid-epoch model change | epoch closes, `changeMode:'new-epoch'`, fresh preflight required | epoch fixture |
| 7 | edge (registry) | duplicate key / missing required field | `validateRegistry` reports the violation | bad entry fixture |

## Test Files

- `tests/decision/registry.test.js` (new)
- `tests/decision/preflight.test.js` (new)
- `tests/decision/lease.test.js` (new)

## Verification Commands

```bash
yarn test tests/decision/registry.test.js tests/decision/preflight.test.js tests/decision/lease.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] Preflight is atomic; cross-field incompatible bundles rejected.
- [ ] Lease invalidation covers all spec codes; cache-epoch rules enforced.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-002 (consumes protocol encoders + client)

## Interfaces

- Consumes: `encodeQuestion`, `encodeBatch`, `parseBatchResponse`, `createDecisionClient` from `src/decision/` (TASK-002); `config.decisionPlane` (TASK-001).
- Produces: `registerDecision(entry)`, `getDecision(key)`, `listDecisions({family,stage})`, `validateRegistry()`, `DECISION_REGISTRY`; `buildPreflightBatch({route,hostCapabilities,config})`, `validatePreflightAnswers(answers,{hostCapabilities,riskFloor})`, `applyPreflight(bundle)`; `createLease(granted,unit)`, `consumeLease(lease)`, `invalidateLease(lease,code)`, `CACHE_EPOCH_MODES`.

---

## Discussion

(chưa có comment)

---

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:W3T003 (feature-implementer)
SUMMARY: Implemented src/decision/registry.js (C17 catalog: 13 shipped entries, registerDecision/getDecision/listDecisions/validateRegistry + isolated createDecisionRegistry), src/decision/preflight.js (buildPreflightBatch → atomic C13 batch, validatePreflightAnswers → cross-field bundle validation, applyPreflight → apply→capture→acknowledge→receipt, buildFallbackPreflight deterministic baseline), src/decision/lease.js (createLease/consumeLease/invalidateLease with all 10 spec codes, CACHE_EPOCH_MODES + applyEpochChange pre-lane|native-cache-safe|new-epoch).
TEST_PLAN_FOLLOWED: task §Test Cases — all 7 cases covered (registry happy+violations, atomic apply, cross-field reject, atomicity, lease codes/consume, unsafe mid-epoch change → new-epoch).
FILES_CHANGED:
  - src/decision/registry.js: new — C17 catalog + validators
  - src/decision/preflight.js: new — atomic preflight bundle lifecycle
  - src/decision/lease.js: new — lease + cache-epoch reducer
  - tests/decision/registry.test.js: new — 8 tests
  - tests/decision/preflight.test.js: new — 7 tests
  - tests/decision/lease.test.js: new — 9 tests
TESTS_ADDED:
  - tests/decision/registry.test.js: catalog validates clean, preflight family/owner, getDecision, listDecisions filters, duplicate key, missing fields/bad enums, malformed key, isolated registry
  - tests/decision/preflight.test.js: atomic batch shape, apply+receipt, advisory adapter-applied, model/effort reject, never-half-applied, high-risk floor, deterministic fallback
  - tests/decision/lease.test.js: create/consume to 0, consume-throws-on-dead, bounded choices, all invalidation codes, unknown code, epoch modes, native-cache-safe, new-epoch, pre-lane
RED_OUTPUT: |
   FAIL  tests/decision/preflight.test.js — Failed to load url ../../src/decision/preflight.js. Does the file exist?
   FAIL  tests/decision/registry.test.js — Failed to load url ../../src/decision/registry.js. Does the file exist?
   FAIL  tests/decision/lease.test.js — Failed to load url ../../src/decision/lease.js. Does the file exist?
   Test Files  3 failed (3) · Tests  no tests · exit code 1
VERIFICATION:
  command: yarn test tests/decision/registry.test.js tests/decision/preflight.test.js tests/decision/lease.test.js
  result: 24 pass / 0 fail / exit 0
  output_excerpt: |
     ✓ tests/decision/lease.test.js (9 tests) 4ms
     ✓ tests/decision/registry.test.js (8 tests) 3ms
     ✓ tests/decision/preflight.test.js (7 tests) 4ms
     Test Files  3 passed (3)
     Tests  24 passed (24)
  extra: yarn test tests/decision/ → 6 files, 63 tests, all pass (no regression in TASK-002 suites)
ISSUES: none — one test-side fix during GREEN (languageClass default 'unknown' → 'auto' checkpoint is correct per FR-004; test now passes 'multilingual' explicitly)
HANDOFF_TO_REVIEWER: yes — per handoff pipeline
NEXT: ready for review
```

Status: PASS

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (omp:W3T003, feature-implementer)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/decision/registry.test.js tests/decision/preflight.test.js tests/decision/lease.test.js
  result: 24 pass / 0 fail (exit 0, vitest 2.1.9, re-run on HEAD 30e8d53b)
TEST_PLAN_COVERAGE: all-followed — 7/7 cases; RED_OUTPUT is real (3 module-not-found FAILs, exit 1)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/decision/preflight.js:206-210 vs :272-278 — buildPreflightBatch drops an undecidable question (e.g. model-role when resolveModelTier returns tier:null for an unknown mode and no modelTier fallback), but validatePreflightAnswers unconditionally requires answers for all 7 PREFLIGHT_DECISION_KEYS → such bundles always `blocked` → silent deterministic fallback. Safe, but contradicts the "dropped from the batch and its atomic group" intent; validator should consult batch.questions/atomicQuestionGroups for required keys, or the forced-fallback should be documented.
    - file: src/decision/registry.js:60 — DECISION_REGISTRY is shallow-frozen; entry objects stay mutable, so a consumer can mutate catalog metadata. Deep-freeze entries or document the trust boundary.
    - file: src/decision/lease.js:91 — invalidateLease on a malformed lease record without `invalidationCodes` throws a raw TypeError (undefined.includes) instead of the descriptive guard message; still throws, cosmetic only.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Atomicity verified — blocked bundle is rejected by applyPreflight (never half-applied); cross-field model/effort check and high-risk floors enforced; all 10 lease codes + 3 epoch modes covered. No lint/typecheck script in package.json; test command is the full verification gate.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
Reason: single-model harness — devin/swe-2 is the only model available on this harness; executor and reviewer necessarily share it. Human-approved 2026-09-23 for C52 per docs/AI_HANDOFF/PLAN.md §Model-Tier Guard Override. Reviewer independence preserved via independent re-run of verification commands and fresh diff read.
