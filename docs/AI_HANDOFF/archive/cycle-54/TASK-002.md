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

- 2026-09-24T16:42:09+0700 · milestone: baseline-corpus-green · last-green: yarn vitest run tests/core/observability/baseline.test.js (5/5 pass) + node scripts/bench/data-foundation.mjs --fixture · files: scripts/bench/data-foundation.mjs, tests/core/observability/baseline.test.js, tests/fixtures/observability/corpus.json, tests/fixtures/observability/golden/README.md · drift: none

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

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec002-2
SUMMARY: Built the deterministic seeded (seed=42) synthetic corpus with all five scenario classes (success/retry/failure/dropped/secret), the bench CLI (`--fixture` regenerates byte-identical; `--recorder`/`--analytics`/unknown exit 2 with "not implemented until W2"), and the 5-case baseline test. All records are DF-FR01 envelope-shaped; missing host usage is `source: 'UNKNOWN'` (never PROVIDER=0); retry trace sums both attempts into `tokens_to_success` with `correction_observed: true`; `metric_version: 'df-m1'` on corpus + metric definitions.
TEST_PLAN_FOLLOWED: task §Test Cases (all 5 cases implemented in baseline.test.js)
FILES_CHANGED:
  - scripts/bench/data-foundation.mjs: new CLI — deterministic corpus generator (mulberry32 seed=42, counter IDs, fixed wall-clock epoch) + stub subcommands
  - tests/core/observability/baseline.test.js: new — 5 tests per task Test Cases
  - tests/fixtures/observability/corpus.json: new — generated fixture (5 traces, 24 records)
  - tests/fixtures/observability/golden/README.md: new — rubric placeholder for TASK-012
TESTS_ADDED:
  - tests/core/observability/baseline.test.js: corpus regenerates byte-identical; corpus covers all five scenario classes; missing host usage reports UNKNOWN not zero; repeated response with user correction counts whole episode; stub subcommands exit 2
RED_OUTPUT: |
  Test Files  1 failed (1)
       Tests  5 failed (5)
  (all 5 failed: CLI file absent → spawn exit 1 / corpus.json missing)
VERIFICATION:
  command: yarn vitest run tests/core/observability/baseline.test.js
  result: 5 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/core/observability/baseline.test.js (5 tests) 80ms
    Test Files  1 passed (1)
         Tests  5 passed (5)
  command: node scripts/bench/data-foundation.mjs --fixture
  result: exit 0
  output_excerpt: |
    wrote tests/fixtures/observability/corpus.json (seed=42, traces=5)
  command: node scripts/bench/data-foundation.mjs --analytics
  result: exit 2 — "--analytics: not implemented until W2"
ISSUES: none — note: worktree needed `yarn install --frozen-lockfile` (node_modules not shared); stub message "not implemented until W2" kept verbatim per task Test Case 5 even though recorder/analytics land in later DF waves.
HANDOFF_TO_REVIEWER: yes — handoff mode, STATUS DONE
NEXT: ready for review
```

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: unic/unic-smart
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/core/observability/baseline.test.js
  result: 5 pass / 0 fail
  command: node scripts/bench/data-foundation.mjs --fixture
  result: exit 0 — regenerated corpus byte-identical to committed (sha256 match)
  command: node scripts/bench/data-foundation.mjs (unknown/no flag)
  result: exit 2 with usage — stub contract holds; --recorder exits 0 post-TASK-007
TEST_PLAN_COVERAGE: partial — cases 1-4 implemented as specified; case 5 ("--analytics exits 2, not implemented until W2") superseded by waves 3/4 (TASK-007/008) which implemented the subcommands; baseline test now asserts --analytics exit 0 + rebuild equivalence, a strictly stronger contract; deviation disclosed in executor ISSUES
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - docs/AI_HANDOFF/tasks/TASK-002.md §Test Cases #5 — stale vs shipped test (stub replaced by real analytics bench); no action needed, recorded for plan-quality feedback: baseline tasks with forward references should pin "supersede-on-implementation" clauses in the task body
    - tests/core/observability/baseline.test.js:30-40 — byte-identical test rewrites the committed fixture in-repo during test runs; harmless today (output is deterministic and matches the committed file) but a future generator change would silently mutate the shared fixture on every `yarn test`
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Executor model unverified (single-model host devin/swe-2, reviewer==executor) — covered by PLAN.md Model-Tier Guard Override (OVERRIDE_APPROVED_BY: human, 2026-09-24); human confirm before merge. Determinism, UNKNOWN-vs-zero semantics, retry episode accounting, and metric_version all verified against the actual diff and fresh runs. Later waves (007/008/014) extended TASK-002's files; their extensions are reviewed under their own tasks.
