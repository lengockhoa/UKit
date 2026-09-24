# TASK-002 — Synthetic corpus, bench harness and measurement baseline

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (W0)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF-FR09, §7, §11, §12; §14 (memory W0 default)
- Supersedes: `(none)`
- Supersedes by: `(none)`

## Goal

Create the deterministic synthetic trace corpus (success/retry/failure/dropped/secret fixtures), the bench harness CLI skeleton, and the baseline test proving corpus determinism + unknown-vs-zero semantics — the measurement floor every later wave validates against.

## Target Files

- `tests/fixtures/observability/` (new dir) — `corpus.json` (seeded deterministic traces: happy/retry/failure/dropped/secret-leak) + `golden/README.md` (rubric placeholder, filled by TASK-012) — counted as ONE fixture-tree target
- `scripts/bench/data-foundation.mjs` (new) — CLI: `--fixture` regenerates corpus deterministically from seed; `--recorder`/`--analytics` stubs exit 2 until their waves land
- `tests/core/observability/baseline.test.js` (new)

## Progress

<!-- milestone entries per template format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | corpus regenerates byte-identical | two `node scripts/bench/data-foundation.mjs --fixture` runs produce identical corpus.json checksum | seed=42 |
| 2 | unit | corpus covers all five scenario classes | corpus.json contains ≥1 trace each labeled `success`, `retry`, `failure`, `dropped`, `secret` | fixture |
| 3 | edge | missing host usage reports UNKNOWN not zero | every trace without provider usage carries `resource: { source: 'UNKNOWN' }`; no `source: 'PROVIDER'` with value 0 | fixture scan |
| 4 | edge | repeated response with user correction counts whole episode | retry-class trace `tokens_to_success` sums all attempts + includes `correction_observed: true` marker; single-attempt traces have marker false | fixture semantics |
| 5 | edge | unknown CLI subcommand | `node scripts/bench/data-foundation.mjs --analytics` exits 2 with message "not implemented until W2" (stub contract) | CLI |

## Test Files

- `tests/core/observability/baseline.test.js` (new) — all five cases; spawns the CLI via `node` for cases 1/5.

## Verification Commands

```bash
yarn vitest run tests/core/observability/baseline.test.js
node scripts/bench/data-foundation.mjs --fixture
```

Lint/typecheck: N/A (no such script in package.json).

## Acceptance Criteria

- [ ] Corpus is deterministic (seeded), contains no real user content, and marks every unknown measurement `UNKNOWN`.
- [ ] Bench CLI runs `--fixture` green; unimplemented subcommands exit 2 explicitly (never silently succeed).
- [ ] Baseline tests PASS after RED.
- [ ] Metric definitions in corpus carry `metric_version` field (`'df-m1'`).

## Dependencies

- (none)

## Interfaces

- Consumes: (none)
- Produces: `tests/fixtures/observability/corpus.json` (envelope-shaped records, consumed by TASK-003 validation tests, TASK-004 leak tests, TASK-007 recorder tests); `scripts/bench/data-foundation.mjs` (subcommand contract: `--fixture` ok, `--recorder`/`--analytics` exit 2 until implemented by TASK-007/TASK-008).

---

## Discussion

### 2026-09-24 · planner · unic-smart (devin/swe-2)
→ @executor: memory W0 coordination resolved to "own synthetic corpus, no cross-project identity" per SPEC §14 — do NOT read or depend on `.ukit/storage/memory` content. Records here are plain fixture JSON shaped like SPEC §7 envelope but WITHOUT schema validation (TASK-003 adds that).

---

<!-- Phase 3 executor append `## Executor Report` below this separator. -->
