# TASK-010 — M05.2-rescope remainder: conformance matrix extension + promotion evidence

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-019, FR-020; §6 Integration
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Extend the engine-conformance triangle (manifest ↔ doc ↔ test) with the new C52 mechanisms and add `promotionEvidence` recording — "same logical route + same completion semantics where the host supports blocking; documented degradation elsewhere."

## Target Files

- `manifests/engineConformance.yaml` — add rows `decision-plane-preflight`, `resumable-run-state`, `learning-overlays`, `experiment-flags` under correct classes; add optional `promotionEvidence` map `{stage,evaluatedAt,verdict,evidenceRef}` per mechanism.
- `docs/ENGINE_CONFORMANCE.md` — mirror the new rows + degradation notes per host.
- `tests/consistency/engineConformance.test.js` — extend validator to accept/shape-check `promotionEvidence` and the new rows.

## Progress

<!-- milestone entries appended by executor -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | manifest+doc+test agree on new rows | validator passes; doc↔manifest parity holds | updated manifest/doc |
| 2 | unit (happy) | `promotionEvidence` block shape | `{stage,evaluatedAt,verdict,evidenceRef}` accepted; verdict enum enforced | evidence fixture |
| 3 | edge (degradation) | host without blocking support (e.g. codex stop-gate) | marked `degraded`/`advisory` with a note, never `enforced` | codex row |
| 4 | edge (schema) | `promotionEvidence` with missing/invalid verdict | validator reports the problem | bad evidence fixture |
| 5 | edge (parity) | doc table row missing a manifest mechanism | `docManifestMismatches` reports it | stale doc fixture |

## Test Files

- `tests/consistency/engineConformance.test.js` — extend (in Target Files)

## Verification Commands

```bash
yarn test tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] New mechanisms carry correct class + per-host support + evidence/degradation note.
- [ ] `promotionEvidence` recorded for C52 items (initial `stage:'off'`, `verdict:'not-evaluated'`).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-004, TASK-005, TASK-007, TASK-009, TASK-011, TASK-012 (records conformance for the mechanisms those tasks land; TASK-004 gates the `decision-plane-preflight` row — the mechanism must exist before its conformance row)

## Interfaces

- Consumes: mechanism names/stages landed by TASK-005/007/009/011/012; existing manifest schema (`version:1`, `routeParity`, `classes`, support ∈ `enforced|degraded|advisory`).
- Produces: extended `engineConformance.yaml` rows + `promotionEvidence` map; updated `ENGINE_CONFORMANCE.md`; extended validator.

---

## Discussion

(chưa có comment)

---
