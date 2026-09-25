# TASK-002 — Analytics stage binding + rollback proof + adapter→digest provenance chain

- Status: `pending_review`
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

- Binding chosen (recorded for TASK-003): `analytics` is a first-class seam
  entry — `SEAM_NAMES = ['recorder','analytics','projector','evaluation']`,
  `SEAM_MIN_STAGE.analytics = 'shadow'`. It resolves through the same
  `resolveSeamStages` / `resolveSeamConfig` / `killSwitch` machinery as the
  other seams: effective at global `shadow`+, restrictive-only override,
  malformed override → `off` for that seam only.
- Rollback contract: derived analytics (rebuildIndex / renderStoreDigest /
  cohortize) writes nothing — rollback is deleting derived output only, and
  segment-root file hashes stay byte-identical (test: chain.test.js
  "rollback" describe).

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

## Executor Report

EXECUTOR_MODEL: devin/swe-2

TDD RED (before rollout.js seam entry):
- `resolveSeamStages()` returned no `analytics` key → updated
  `toEqual({recorder,analytics,projector,evaluation})` expectations failed
  (`SEAM_NAMES` was `['recorder','projector','evaluation']`,
  `SEAM_MIN_STAGE.analytics` undefined → `effectiveStage` threw on
  `SEAM_MIN_STAGE[seam]` lookup producing `off`-rank NaN → 'off').
- chain.test.js `resolveSeamStages(config).analytics` → `undefined` vs
  expected `'shadow'`; `resolveSeamConfig(config,'analytics')` → RangeError
  "unknown seam".

GREEN: after adding `analytics` to `SEAM_NAMES` + `SEAM_MIN_STAGE`
(`min='shadow'`), all new expectations pass.

Verification:
- `yarn vitest run tests/core/observability/chain.test.js
  tests/core/observability/rollout.test.js` → 11/12 pass; the 1 failure is
  the pre-existing "npm pack / docs:render:check" parity test — CLAUDE.md /
  AGENTS.md render drift exists on `main` (verified: `yarn docs:render:check`
  fails identically at repo root), unrelated to this task.
- `yarn vitest run tests/core/observability/` → 387 passed, 1 failed
  (same pre-existing docs parity test).

Uncommitted, as required.

## Reviewer Verdict

Verdict: `APPROVED-WITH-MINOR`
REVIEWER_MODEL: devin/swe-2 (agent GracefulHerring) — Override: EXECUTOR_MODEL equals
reviewer model; review proceeded per batch contract.

- Verification: `yarn vitest run chain.test.js rollout.test.js` → 11/12
  pass; sole failure is the pre-existing `docs:render:check` parity test —
  confirmed via `yarn docs:render:check` failing identically with no
  CLAUDE.md/AGENTS.md changes in `git diff 16b70fc3`. Unrelated.
- Seam binding: `analytics` added to `SEAM_NAMES` + `SEAM_MIN_STAGE` at
  `shadow`; resolves through shared `effectiveStage`/`resolveSeamStages`/
  `resolveSeamConfig`/`killSwitch` machinery — restrictive-only override,
  malformed→`off`, never above global, per-seam gating proven (canary
  recorder + analytics pinned off).
- Rollback: sha256 walk of segment root before/after rebuild+digest+drop —
  same file set, byte-identical; derived output written outside root;
  rebuild reproducible post-rollback. Facts untouched.
- Chain: receipt `selected≠applied`, `potentially_unused` context item +
  caveat, UNKNOWN resource → dedicated UNKNOWN cohort with own denominators
  (never 0), causal path = max branch 40ms not sum 60ms; writer failure →
  typed degradation, digest renders gaps.
- Minor (non-blocking): `@returns` JSDoc on `resolveSeamStages` still lists
  three seams; file-header doc block is correct.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C72 precedent). Reviewer independently re-ran Verification Commands.
