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

<!-- milestone entries appended by executor -->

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
