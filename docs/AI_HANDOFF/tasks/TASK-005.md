# TASK-005 — M07 installed mirror: standalone unic-decision CLI + route-task shadow hook

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (M07 layering, step 4)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-011, FR-008; §6 Backend/Integration
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship the installed-side adapter: a standalone `unic-decision.mjs` CLI (offline fixture replay + opt-in health probe, protocol parse duplicated per the route-task.mjs precedent) and the stage-gated shadow hook in `route-task.mjs` — zero behavior change at `off`.

## Target Files

- `template_project/.claude/ukit/index/unic-decision.mjs` (new) — standalone CLI: `--health-probe` (no-tools request), `--fixture <path>` (offline replay), stdin batch JSON default; duplicates protocol encode/parse (parity-tested); reuses `unic-gateway.mjs` detection conventions; sync installed copy `.claude/ukit/index/unic-decision.mjs`.
- `template_project/.claude/ukit/index/route-task.mjs` — stage-gated shadow call at route finalize (deadline-bounded, fail-silent to baseline); sync installed copy `.claude/ukit/index/route-task.mjs`.
- `template_project/.claude/ukit/runtime/execution-ledger.mjs` — record shadow/applied/fallback receipts via `appendDecision` (`decisions.tsv`); sync installed copy `.claude/ukit/runtime/execution-ledger.mjs`.

## Progress

<!-- milestone entries appended by executor -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `--fixture` replay of a valid batch response | normalized answers printed, exit 0, zero dispatch | fixture JSON |
| 2 | unit (happy) | `--health-probe` shape | no-tools request built; plain `message.content` accepted only for probe | fake transport |
| 3 | edge (malformed) | fixture with bad-JSON args / dup names | per-question `validationStatus:'invalid'`, batch `status:'partial'`, exit 0 | malformed fixture |
| 4 | edge (off) | `decisionPlane.stage='off'` route-task run | byte-identical route output, zero adapter invocation | off config |
| 5 | edge (parity) | mirror protocol vs `src/decision/protocol.js` | same parse outcome on shared fixtures | shared fixture |
| 6 | edge (receipt) | shadow run writes `decisions.tsv` row | redacted row (codes/bands only), append-only | shadow fixture |

## Test Files

- `tests/index/unicDecision.test.js` (new)
- `tests/index/routeTaskRiskEscalation.test.js` — extend (stage-off byte-identity)

## Verification Commands

```bash
yarn test tests/index/unicDecision.test.js tests/index/routeTaskRiskEscalation.test.js tests/index/routeTaskAtomicWrites.test.js tests/consistency/installedMirrorSync.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] Mirror CLI works offline via `--fixture`; no literal credentials.
- [ ] route-task at `off` is byte-identical; installed copies synced.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-003 (consumes protocol semantics + registry keys for parity)

## Interfaces

- Consumes: protocol contract + `DECISION_REGISTRY` keys (TASK-002/003); `appendDecision` + journal discipline (existing `execution-ledger.mjs`); `detectUnicGateway` conventions (`unic-gateway.mjs`).
- Produces: `unic-decision.mjs` CLI (`--health-probe`, `--fixture`, stdin batch); route-task shadow segment (stage≠off); `decisions.tsv` decision-receipt rows.

---

## Discussion

(chưa có comment)

---
