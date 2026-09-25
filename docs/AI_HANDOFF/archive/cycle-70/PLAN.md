# PLAN — C70 data-foundation W0 G0 (DF-00/01 inventory/baseline)

## 1. Intent and scope

Re-establish the DF evidence baseline on main @ `4e5dcdef` (package 3.0.8)
after ukit-memory W0–W6 and decision-first-runtime G0–G7 landed. Slice =
queued `data-foundation/PLAN.md` §3 row W0 G0 (DF-00 + DF-01) only:
owner/reader/writer + host capability inventory across all 3 engines,
privacy threat model, ADRs + provenance/coverage glossary, metric
definitions, synthetic golden traces, and a recorded measurement baseline.
**Evidence-only**: no runtime enablement, no flag/config changes, no new
collector — rollback is deleting docs/fixtures. SPEC.md §2 G0-FR01–07 is
normative.

## 2. Approach and file ownership

- TASK-001 (inventory + governance docs, new `w0-` files, never rewriting
  C54 artifacts in place):
  - `docs/AI_HANDOFF/inventory/w0-owners-inventory.md` — producer/consumer
    rows with `path:line` refs: hook-telemetry, execution-ledger,
    resumable-run, routeOutcomes, diagnostics/*, learning/*, memory/*,
    agentRuntime/* (17 modules incl. diagnostics.js, runtimeSupport.js),
    observability/{schema,emit,privacy,segments,analytics,support,
    evaluation}, output/token, decision/*.
  - `docs/AI_HANDOFF/inventory/w0-df-capabilities.yaml` +
    `w0-df-capability-matrix.md` — DF axis, 3 engines; omp probeable,
    claude-code/codex `unknown`/`not-probed` unless repo evidence exists.
  - `docs/AI_HANDOFF/inventory/w0-threat-model.md` — data-flow + residual
    risk through `sanitizeForSupport`, incl. memory/agentRuntime surfaces.
  - `docs/AI_HANDOFF/inventory/w0-adr-evidence-boundaries.md` +
    `w0-glossary.md`.
- TASK-002 (corpus + metrics + baseline):
  - `docs/AI_HANDOFF/benchmark/w0-metric-definitions.md` — unit/numerator/
    denominator/cohort/missingness/provenance/confidence per metric.
  - `tests/fixtures/observability/golden/cases.json` — refresh only if
    schema drifted; else byte-identity note; gap cases for
    success/retry/failure/dropped/UNKNOWN.
  - `docs/AI_HANDOFF/inventory/w0-baseline-report.md` + `.json` — recorded
    `node scripts/bench/data-foundation.mjs {--fixture,--recorder,
    --analytics,--evaluate}` output, environment, ≥2-run variance,
    coverage/UNKNOWN percentages.
  - `tests/consistency/w0Inventory.test.js` — doc existence, link integrity,
    capability cell vocabulary (`tested|observed|unknown|unsupported`),
    sha pinning, unknown-never-0 spot checks.

## 3. Waves (≤2 parallel)

| Wave | Tasks | Ownership |
|---|---|---|
| W1 | TASK-001 + TASK-002 | Disjoint file sets: TASK-001 owns `inventory/w0-owners|capabilities|matrix|threat-model|adr|glossary.*`; TASK-002 owns `benchmark/w0-metric-definitions.md`, `fixtures/observability/golden/`, `inventory/w0-baseline-*`, `tests/consistency/w0Inventory.test.js` |

Sequential-within-task only: TASK-002's baseline commands need no TASK-001
output (they run against the shipped harness); parallel-safe. TASK-001
consumes TASK-002's metric definitions only for glossary cross-refs —
cross-ref by filename, tolerate landing order (link check is in TASK-002's
consistency test, so it runs after both land in the same wave).

## 4. Test plan

Docs/inventory slice → contract test instead of TDD: TASK-002 ships
`tests/consistency/w0Inventory.test.js` asserting every SPEC §4 artifact
exists, every intra-doc link resolves, capability cells use the closed
vocabulary, `baseline_sha` matches `git rev-parse --short HEAD` recorded at
write time, and ≥1 `unknown` cell exists for claude-code/codex (honesty
probe). Baseline evidence reuses the existing passing harness
(`tests/core/observability/baseline.test.js` verified green at 4e5dcdef).
Full `yarn test` at wave boundary. Lint/typecheck: N/A (no scripts).

## 5. Verification Commands

```bash
yarn vitest run tests/consistency/w0Inventory.test.js
yarn vitest run tests/core/observability/baseline.test.js
node scripts/bench/data-foundation.mjs --fixture
node scripts/bench/data-foundation.mjs --recorder
node scripts/bench/data-foundation.mjs --analytics
node scripts/bench/data-foundation.mjs --evaluate
yarn test            # wave boundary
git diff --check
```

## 6. Acceptance Criteria

- SPEC §2 G0-FR01–07 all satisfied; every producer row has
  owner/reader/privacy/retention/host-visibility; 3-engine map complete
  with honest `unknown` cells.
- Baseline report has recorded commands, real output, environment, ≥2-run
  variance; no threshold/improvement claims.
- Consistency test green; `yarn test` clean at boundary.
- No source/runtime/config file modified; `git status` shows only
  docs/fixtures/test additions.
- Reviewer verdict APPROVED / APPROVED-WITH-MINOR; verification re-run.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C69 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report

PLANNER_MODEL: devin/swe-2

## Planner Self-Audit

Checklist: scope = W0 G0 only (DF-00/01, no G1+ schema/recorder work);
evidence-only constraint honored — zero source/config edits, rollback =
delete docs; all 3 engines in capability map with unknown-not-fabricated
cells; C54 artifacts preserved via `w0-` prefix lineage; waves ≤2 with
disjoint file ownership; each task has named artifacts + verification
commands; consistency test substitutes TDD for docs slice (same convention
as prior inventory cycles); override block present.

## Plan Review

REVIEWER_MODEL: devin/swe-2 · DATE: 2026-09-25 · TARGET: plan
VERDICT: **APPROVED-WITH-MINOR**

Findings:
- Coverage complete: SPEC §2 G0-FR01–07 covers DF-00/01 (owners inventory,
  3-engine capability map, threat model, ADRs+glossary, metric defs, golden
  traces, baseline). INDEX wave map matches PLAN §3; both tasks `ready`.
- Unknown-cell honesty enforced two ways: SPEC §5 (verbatim unknown, never
  rounded to 0) + TASK-002 honesty probe (≥1 `unknown` per non-omp engine).
- Wave/deps consistent: disjoint file ownership verified; TASK-002's
  consistency test gates both artifacts landing in the same wave — correct.
- Acceptance testable; Verification Commands verified runnable on disk
  (`scripts/bench/data-foundation.mjs` flags exist; `tests/consistency/`
  convention established; HEAD = 4e5dcdef matches pinned SHA).
- Model-Tier Guard Override present in PLAN + both task files, C52–C69
  precedent cited.

Minor (non-blocking):
- Cell-vocabulary wording drift: SPEC §4 allows `tested|observed|unknown|
  unsupported` while TASK-001 acceptance writes "unknown/not-probed".
  Executor should emit `unknown` as the cell value ("not-probed" only as a
  note) or TASK-002's closed-vocabulary test fails.
- TASK-002 AC says consistency test "RED before artifacts exist … is
  expected" — fine, but executors should record the RED output before
  claiming the test, per plan §4 TDD-substitute convention.
