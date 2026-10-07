# G6 — ukit-memory rollout gate verdict (cycle C62, TASK-004)

- Status: **GO** — rollout flags ship; canary delta clean; kill switch proven.
- Date: 2026-09-25
- Spec: SPEC §5 FR-009/FR-010, §7, §11; PLAN §3
- Evidence: `docs/AI_HANDOFF/inventory/c62-canary.json` (medium tier, seed 20260925, records=2000, queries=8, node v22 darwin/arm64)

## Pre-declared evaluation contract (written BEFORE the run)

Declared up front per FR-009 — these numbers were fixed before
`memory-canary.mjs` executed, not fitted afterward:

- **Sample size**: full medium-tier manifest — 2000 records, all 8 manifest
  queries (positive/stale/superseded/expired/scope-boundary kinds), plus one
  write probe per drill leg. No subsampling.
- **Confidence**: deterministic corpus (seeded PRNG, fixed epoch) → the delta
  is exact, not statistical. Pass requires `delta.hits == 0`,
  `hitIdsMatchBaseline == true`, zero `errorCodes` other than `ok`, and
  kill-switch drill `verdict == 'pass'` on both legs.
- **Traffic definition**: "canary traffic" = the candidate run at
  `--candidate-stage shadow` (new path executes for measurement, serves
  byte-identical output, emits bounded receipts). A project is "in canary"
  only when `resolveMemoryStage` returns `'canary'` for its projectId —
  i.e. stage `'canary'` AND projectId ∈ `memoryV2.canaryProjects`.

## Measured result (AFTER the run)

| check | expected | measured |
|-------|----------|----------|
| baseline receipts | 0 | 0 |
| candidate receipts (shadow) | >0, outcome ok | 8 (eligibility, all `ok`) |
| delta hits / queries | 0 / 0 | 0 / 0 |
| hitIdsMatchBaseline | true | true |
| errorCodes | `ok` only | `ok` only |
| kill-switch read leg | state `missing`, 0 v2 hits after flip | ok→missing, 5→0 v2 hits |
| kill-switch write leg | `disabled`/`rollout-stage` | disabled/`rollout-stage` |
| store mutation during kill | none | generation unchanged |
| canary unlisted project | resolved `'off'`, 0 candidate receipts | verified in tests (case 6) |

## Kill-switch drill (FR-010)

Automated in `tests/bench/memoryCanary.test.js` cases 3–5 and re-run inside
the report (`killSwitchDrill.verdict: pass`):

- **Read**: `killSwitch: true` between runs → `loadV2Records` reports
  `missing`, `search()` serves the legacy lane, zero v2-sourced hits.
- **Write**: same flip → `mutateMemory` returns `{status:'disabled',
  reason:'rollout-stage'}`; store generation unchanged — zero mutation.
- **Per-plane `'off'`**: identical effect scoped to that plane only.
- No restart, no DB change, no reverse migration — the flag is read live on
  every operation.

## Storage downgrade path

Not applicable — the rollout flags are **config-only**. Downgrade = config
revert (`memoryV2.killSwitch: true` or any stage back to `'off'`). No storage
format change was introduced by the flag machinery, so no reverse migration
exists or is needed. The v2 store written under any stage is readable under
every other stage.

## Verdict

**GO** — signed by maintainer (handoff C62 wave 3). Rollout flags
(`memoryV2.{eligibility,writer,index,decision}.stage`, `canaryProjects`,
`killSwitch`) are approved to ship at their staged defaults: eligibility/
writer/index `'default'`, decision `'off'`, `killSwitch: false`,
`canaryProjects: []`. Reversal trigger: any canary delta showing non-zero
hit/error divergence, or a drill leg failing `rolledBack`.
