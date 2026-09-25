# TASK-004 — canary delta review + kill-switch drill + G6 verdict

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-009..FR-010, §7, §11
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Aggregate-only canary delta tooling (baseline vs candidate on the
medium-tier corpus), an automated kill-switch drill proving instant
rollback for read AND writer with zero store mutation, and the signed G6
verdict with pre-declared sample size/confidence/traffic.

## Target Files

- `scripts/bench/memory-canary.mjs` (new) — baseline-vs-candidate delta: counts, latency bands, error codes, token budget classes only
- `tests/bench/memoryCanary.test.js` (new) — delta report shape + kill-switch drill
- `docs/AI_HANDOFF/inventory/g6-verdict.md` (new) — G6 sign-off record

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | delta report on medium corpus | `{baseline, candidate, delta}` with counts/latencyBands/errorCodes/tokenBudget only | medium corpus fixture |
| 2 | security | report schema audit | no content fields (no prompt/body/secret keys or values) | generated report |
| 3 | edge | kill-switch drill — read | flip `killSwitch` between runs → v2 read path off; store unchanged | fixture store + config flip |
| 4 | edge | kill-switch drill — write | flip → writer off; zero store mutation (generation unchanged) | fixture store + config flip |
| 5 | edge | stage `'off'` per plane | same effect as killSwitch for that plane only | per-plane config |
| 6 | edge | canary unlisted project | behaves `'off'` — delta shows no candidate-path receipts for it | canaryProjects `[]` |

## Test Files

- `tests/bench/memoryCanary.test.js` (new)

## Verification Commands

```bash
yarn vitest run tests/bench/memoryCanary.test.js
node scripts/bench/memory-canary.mjs --tier medium --out docs/AI_HANDOFF/inventory/c62-canary.json
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] `inventory/g6-verdict.md` written BEFORE/AFTER run discipline: sample size, confidence, traffic definition declared up front; verdict signed by maintainer; storage downgrade path documented (config revert; no reverse migration needed).
- [ ] Kill switch proven for read and writer; no silent storage reverse-migration.

## Dependencies

- TASK-001 (flag contract + receipts)

## Interfaces

- Consumes: `resolveMemoryStage`, `memoryV2.killSwitch`, `memoryV2.canaryProjects` (TASK-001); bench harness `scripts/bench/memory-corpus.mjs`, `memory-bench.mjs`, `memory-metrics.mjs` (W3).
- Produces: `memory-canary.mjs` CLI (`--tier --out`), G6 verdict — input to TASK-005 release readiness.

---

## Discussion

(chưa có comment)

---
