# TASK-002 — Analytics stage binding + rollback proof + adapter→digest provenance chain

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G3-FR06, G3-FR07; §5
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Bind analytics to the rollout stage ladder (effective at `shadow`, off
below; restrictive-only overrides) and prove rollback: derived output is
droppable while retained segment facts stay byte-untouched. Prove the
adapter→emit→segments→rebuild→storeDigest provenance chain end-to-end.

## Target Files

- `src/core/observability/rollout.js` — analytics stage binding: add an
  `analytics` seam entry (min stage `shadow`, restrictive-only override)
  OR a documented accessor returning the recorder seam's effective stage;
  chosen binding recorded for TASK-003. Malformed resolves `off`;
  override can never promote above global.
- `tests/core/observability/chain.test.js` — NEW.
- `tests/core/observability/rollout.test.js` — extend ONLY if the chosen
  binding adds a seam entry; all existing expectations must stay green.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | owner rows → adapters → emit → flush → rebuildIndex → `renderStoreDigest`: provenance preserved | `applied:false` receipts never rendered as applied; `potentially_unused` context items present; UNKNOWN token source lands in UNKNOWN cohort; causal latency path intact | shaped audit/ledger rows, receipts, context items, hook rows through real `createRecorder` |
| 2 | edge | analytics stage resolution at off/shadow/canary/default + malformed values | `off` → analytics off; `shadow`+ → effective; malformed → `off`; override can lower, never raise above global | config objects per stage |
| 3 | edge | rollback: render digest + drop derived output → segment-root file hashes byte-identical | sha256 per file under root equal before/after; no files created inside segment root by analytics | recorder-written store; hash walk before/after |
| 4 | edge | writer failure mid-chain → typed degradation, chain never throws, coverage shows gaps | flush non-ok typed; rebuild coverage carries degraded/drop counts; digest renders anyway with gaps | failing stub writer + real segments |
| 5 | regression | existing rollout seam semantics unchanged | current rollout.test.js expectations still green | existing suite |

## Test Files

- `tests/core/observability/chain.test.js` — cases 1,3,4
- `tests/core/observability/rollout.test.js` — cases 2,5

## Verification Commands

```bash
yarn vitest run tests/core/observability/chain.test.js tests/core/observability/rollout.test.js
yarn vitest run tests/core/observability/
```

## Acceptance Criteria

- [ ] All Test Cases pass; stage binding tested at every stage + malformed.
- [ ] Rollback proven via segment-root hash invariance (facts untouched).
- [ ] End-to-end chain preserves provenance (receipt≠applied, context usage, UNKNOWN token, causal latency).
- [ ] No regression in `tests/core/observability/`.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `resolveSeamStages(config)`, `resolveSeamConfig(config,seam)`, `killSwitch(config,seam?)` (rollout.js); `createRecorder` (emit/recorder.js); `rebuildIndex`, `renderStoreDigest` (TASK-001 signature — `renderStoreDigest(rebuildResult, opts?) → string`; if TASK-001 lands after this task starts, stub the import name only, never the semantics)
- Produces: analytics stage binding (exact accessor/seam name recorded in Progress for TASK-003); rollback semantics contract (facts untouched, derived droppable)

---

## Discussion

(chưa có comment)
