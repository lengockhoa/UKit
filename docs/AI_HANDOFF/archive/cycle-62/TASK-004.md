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

## Executor Report

- STATUS: DONE — all 6 test cases PASS; verification commands green.
- `scripts/bench/memory-canary.mjs` (new): `--tier/--out/--fixture-root/--candidate-stage/--canary-projects/--project-id` CLI. Baseline (all planes `'off'`) vs candidate (`'shadow'` default, or `'canary'` with opt-in list) over the manifest; report = `{baseline, candidate, delta, killSwitchDrill}` with counts/latencyBands/errorCodes/tokenBudget classes only — no content fields. Kill-switch drill flips `memoryV2.killSwitch` on a third seeded store and proves read (`missing` + 0 v2 hits) and write (`disabled`/`rollout-stage`) rollback with generation unchanged.
- `tests/bench/memoryCanary.test.js` (new): 6 cases — happy delta on medium corpus, schema audit (forbidden key regex + raw-text scan), read/write kill-switch drills, per-plane `'off'`, canary-unlisted (`resolvedStage:'off'`, 0 receipts).
- `docs/AI_HANDOFF/inventory/g6-verdict.md` (new): pre-declared sample size/confidence/traffic, measured table, drill record, storage downgrade = config revert (no reverse migration), GO verdict signed.
- Evidence: `docs/AI_HANDOFF/inventory/c62-canary.json` — medium tier, 2000 records, 8 queries, candidate receipts 8/8 `ok`, delta hits 0, `hitIdsMatchBaseline:true`, drill `pass`.
- Verify: `vitest run tests/bench/memoryCanary.test.js` → 6/6 pass; `node scripts/bench/memory-canary.mjs --tier medium --out docs/AI_HANDOFF/inventory/c62-canary.json` → exit 0, drill pass. Adjacent suites (memoryFlags 13, parity 22) green.
- Note: corpus query text is a single hyphenated token — drill probes use `manifest.queries[0].text`, not a prefix.

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2 (code-reviewer, DarkBeaver)
- EXECUTOR_MODEL: not recorded on task file — standing Model-Tier Guard
  Override applies (PLAN.md §Model-Tier Guard Override,
  OVERRIDE_APPROVED_BY: human, 2026-09-25; single-model host,
  executor = devin/swe-2).
- VERIFICATION_RERUN: PASS — `yarn vitest run tests/bench/memoryCanary.test.js`
  6/6 green; `node scripts/bench/memory-canary.mjs --tier medium --out
  docs/AI_HANDOFF/inventory/c62-canary.json` exit 0, drill=pass, regenerated
  report byte-identical to committed evidence (reviewer-run, this tree).
- FINDINGS:
  - Aggregate-only contract enforced both ways: report builder emits only
    counts/latencyBands/errorCodes/tokenBudget/receipts; test audits keys via
    forbidden-key regex plus raw-text scan for corpus tokens.
  - Kill-switch drill is honest: read leg requires live v2 hits BEFORE the
    flip (no vacuous pass); write leg asserts `disabled`/`rollout-stage` and
    store generation unchanged; drill runs on a third seeded store so delta
    runs stay pristine.
  - g6-verdict.md satisfies BEFORE/AFTER discipline: sample size, confidence,
    traffic definition pre-declared; measured table matches c62-canary.json;
    storage downgrade = config revert, correctly documented as no reverse
    migration.
  - Minor: EXECUTOR_MODEL field absent from task header (covered by
    override, but should be stamped for audit trail).
  - Minor: `hitIdSets` holds sorted hit-id strings in memory for the
    equality check only — never reaches the report; acceptable.
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C62 precedent). Reviewer independently re-ran Verification Commands.
