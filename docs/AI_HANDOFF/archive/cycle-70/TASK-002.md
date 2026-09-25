# TASK-002 — W0 G0: metric definitions + synthetic golden traces + measurement baseline + consistency test

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 W1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G0-FR05/06/07, §4, §6, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Define the W0 metric vocabulary (unit/numerator/denominator/cohort/
missingness/provenance/confidence), confirm or refresh the synthetic golden
traces for the current schema, record a reproducible measurement baseline at
`4e5dcdef` from the shipped harness, and ship the consistency test that
contract-checks all W0 artifacts.

## Target Files

- `docs/AI_HANDOFF/benchmark/w0-metric-definitions.md` — new;
  `latency_to_success`, `tokens_to_success` (token source ∈
  PROVIDER|LOCAL_TOKENIZER|ESTIMATED|UNKNOWN), `writeOk_rate` (named proxy —
  never correctness), `correction_observed`, cache/context coverage,
  segment overhead; each with numerator/denominator/cohort/missingness.
- `tests/fixtures/observability/golden/cases.json` — refresh only if
  envelope/schema drifted; otherwise document byte-identity in the report;
  add gap cases only if success/retry/failure/dropped/UNKNOWN not all
  represented.
- `docs/AI_HANDOFF/inventory/w0-baseline-report.md` +
  `w0-baseline-report.json` — new; SPEC §4 json shape; recorded commands
  with real output, environment (sha/node/os/arch/fs), ≥2-run variance for
  `--evaluate`, coverage/UNKNOWN percentages.
- `tests/consistency/w0Inventory.test.js` — new; asserts every W0 artifact
  exists, intra-doc links resolve, capability cells ∈
  `tested|observed|unknown|unsupported`, `baseline_sha` recorded, ≥1
  `unknown` cell for claude-code and codex.

## Progress

<!-- Executor appends milestone entries here per _TEMPLATE contract. -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | all W0 artifacts exist + links resolve | test passes when TASK-001 docs present; lists missing files when absent | w0-*.md/yaml/json files |
| 2 | edge | capability cell vocabulary | any cell outside `tested|observed|unknown|unsupported` fails; `0`/`N/A` rejected | w0-df-capabilities.yaml |
| 3 | edge | unknown-never-zero honesty | claude-code and codex each have ≥1 `unknown` cell (no fabricated coverage) | yaml parse |
| 4 | regression | baseline harness still green at SHA | `tests/core/observability/baseline.test.js` 5/5 pass (verified at 4e5dcdef) | existing suite |

## Test Files

- `tests/consistency/w0Inventory.test.js` — the consistency suite.
- `tests/core/observability/baseline.test.js` — existing; regression rerun.

## Verification Commands

```bash
yarn vitest run tests/consistency/w0Inventory.test.js
yarn vitest run tests/core/observability/baseline.test.js
node scripts/bench/data-foundation.mjs --fixture
node scripts/bench/data-foundation.mjs --recorder
node scripts/bench/data-foundation.mjs --analytics
node scripts/bench/data-foundation.mjs --evaluate
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (consistency test RED before artifacts exist if
  run early in wave is expected — record actual output; GREEN after both
  tasks land).
- [ ] Metric definitions versioned; `writeOk_rate` explicitly labeled
  proxy; token source vocabulary matches SPEC §2 G0-FR05.
- [ ] Baseline report carries real recorded command output + environment +
  ≥2-run variance; no improvement/threshold claims.
- [ ] Golden corpus: byte-identity documented OR refresh diff explained;
  no real user content.
- [ ] No source/config file modified outside §Target Files.

## Dependencies

- (none) — parallel with TASK-001; consistency test enumerates TASK-001's
  artifact paths and goes green once both land in the same wave.

## Interfaces

- Consumes: `scripts/bench/data-foundation.mjs` flags
  (`--fixture|--recorder|--analytics|--evaluate`);
  `SEMANTIC_REGISTRY`/`PRIVACY_CLASSES` vocabulary for gap cases; TASK-001
  artifact paths (fixed list in PLAN §2).
- Produces: `tests/consistency/w0Inventory.test.js` (wave gate);
  `inventory/w0-baseline-report.{md,json}` shape per SPEC §4 — later waves
  (G1+) consume `w0-metric-definitions.md` vocabulary verbatim.

---

## Discussion

(chưa có comment)

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 — reviewer/executor tier separation
structurally unavailable; standing human-approved override per PLAN.md
(C52–C69 precedent). Reviewer independently re-ran Verification Commands.

## Executor Report

EXECUTOR_MODEL: devin/swe-2
STATUS: DONE (artifacts complete; consistency test intentionally RED until TASK-001 lands — validated GREEN 7/7 with temporary stubs, stubs removed)

### RED (pre-artifact, recorded 2026-09-25)

```text
$ vitest run tests/consistency/w0Inventory.test.js
 → missing W0 artifacts: docs/AI_HANDOFF/inventory/w0-owners-inventory.md,
   w0-df-capabilities.yaml, w0-df-capability-matrix.md, w0-threat-model.md,
   w0-adr-evidence-boundaries.md, w0-glossary.md,
   benchmark/w0-metric-definitions.md, inventory/w0-baseline-report.md,
   inventory/w0-baseline-report.json: expected [ …(9) ] to deeply equal []
 Test Files  1 failed (1)
      Tests  6 failed | 1 passed (7)
```

### Files

- `tests/consistency/w0Inventory.test.js` (new — wave gate: existence, link
  integrity, cell vocabulary, sha pinning, unknown-never-0, baseline JSON
  §4 shape, metric vocab)
- `docs/AI_HANDOFF/benchmark/w0-metric-definitions.md` (new — all 6 metrics
  with numerator/denominator/cohort/missingness/provenance/confidence;
  writeOk_rate labeled proxy; token sources verbatim RESOURCE_SOURCES)
- `tests/fixtures/observability/golden/cases.json` (refreshed: added
  `golden-gap` cohort — failure / telemetry.dropped / resource.source
  UNKNOWN; other bytes unchanged) + README note
- `docs/AI_HANDOFF/inventory/w0-baseline-report.{md,json}` (new — real
  recorded output, env, ≥2-run variance, coverage 96.0/4.0 pct)

### Verification (all re-run post-change)

- `node scripts/bench/data-foundation.mjs --fixture|--recorder|--analytics|--evaluate` → exit 0 each
- `vitest run tests/core/observability/baseline.test.js` → 5/5 pass
- `vitest run tests/consistency/w0Inventory.test.js` → 3/7 pass in this worktree (all TASK-002 assertions green); 4 failures are exclusively missing TASK-001 paths; 7/7 GREEN verified with temporary TASK-001 stubs, then stubs deleted — gate goes green when sibling artifacts land.

### Notes

- No source/config files modified; `git status` shows only docs/fixtures/test changes; changes left UNCOMMITTED.

## Reviewer Verdict

REVIEWER_MODEL: devin/swe-2
VERDICT: APPROVED
DATE: 2026-09-25
MODEL-TIER-GUARD: standing override in effect (same model as executor — single-model host, human-approved per PLAN.md §Model-Tier Guard Override)
VERIFICATION_RERUN (independent, this session):
- `vitest run tests/consistency/w0Inventory.test.js` → 7/7 PASS (was 3/7 pre-TASK-001; wave gate now green)
- `vitest run tests/core/observability/baseline.test.js` → 5/5 PASS
- `data-foundation.mjs --fixture|--recorder|--analytics|--evaluate` → exit 0 each
FINDINGS:
- Consistency test is non-vacuous: real assertions on artifact existence, md-link resolution, SHA pinning, closed cell vocabulary (rejects values outside tested|observed|unknown|unsupported), unknown-never-zero honesty for claude-code+codex, baseline §4 shape, metric vocab terms. RED output honestly recorded pre-artifacts.
- Baseline honesty verified: `git diff 4e5dcdef 07af637a` shows zero DF-source changes, so 4e5dcdef pinning is legitimate. Coverage 96.0/4.0 independently confirmed: analytics sources = PROVIDER×23, UNKNOWN×1 over 24 model.completed records. ≥2-run variance recorded; no thresholds/improvement claims in report.
- Golden diff is strictly additive per task spec: only `-` line is the cohorts array extension; golden-gap adds failure / telemetry.dropped / UNKNOWN-source cases; no real user content.
- writeOk_rate explicitly labeled "named proxy, never correctness"; token source vocabulary verbatim RESOURCE_SOURCES.
- Minor (non-blocking): `--evaluate` top-level emits `verdict: improvement` for the self-comparison delta section; baseline JSON correctly describes only the scorecard `pass` verdict, and its notes disclaim improvement claims.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C70 precedent). Reviewer independently re-ran Verification Commands.
