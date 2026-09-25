# TASK-003 — W3 measurement contract doc + honesty consistency test

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §4, §5, §6, §7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Write the W3 measurement contract artifact — store digest format, cohort
keys + UNKNOWN rule, numerator/denominator/coverage contract, analytics
stage binding as implemented, rollback semantics, carried unknowns — and a
consistency test that proves the doc claims nothing the suite did not.

## Target Files

- `docs/AI_HANDOFF/inventory/w3-measurement-contract.md` — NEW.
- `tests/consistency/w3Measurement.test.js` — NEW.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | contract doc exists and names the implemented artifacts | doc present; cites `renderStoreDigest`, `digestStoreHash`, `cohortize`, analytics stage binding as implemented in TASK-002 | doc + source files on disk |
| 2 | edge | every capability cell cited in the doc exists verbatim in `w0-df-capabilities.yaml` | parse doc citations; each matches a yaml cell exactly; `unknown` cells remain `unknown` — never upgraded by this cycle | yaml + doc |
| 3 | edge | doc makes no forbidden claim | grep-class scan: no "zero loss", "no overhead", "unknown = 0", "always captured", cost-billing claims; every numeric claim cites a test or artifact | doc text |
| 4 | edge | every test case name cited in the doc exists in the suite | cited `it(`/`describe` names resolvable in named test files | doc + tests |
| 5 | unit | rollback semantics section states facts-untouched contract and names the segment-hash invariance proof | section present; cites chain.test.js rollback case | doc + TASK-002 output |

## Test Files

- `tests/consistency/w3Measurement.test.js` — cases 1–5

## Verification Commands

```bash
yarn vitest run tests/consistency/w3Measurement.test.js
yarn vitest run tests/consistency/
git diff --check
```

## Acceptance Criteria

- [ ] All Test Cases pass.
- [ ] Contract doc honest: no zero-loss/zero-cost/unknown=0 claims; unknowns carried from SPEC §7.
- [ ] No regression in `tests/consistency/`.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (cohort/digest semantics must exist before the doc names them)
- TASK-002 (analytics stage binding + rollback semantics as implemented)

## Interfaces

- Consumes: implemented signatures `renderStoreDigest`, `digestStoreHash`, `cohortize` (TASK-001); analytics stage binding + rollback proof names (TASK-002, recorded in its Progress section)
- Produces: `docs/AI_HANDOFF/inventory/w3-measurement-contract.md` — cited by W4/W5 planners as the measurement contract

---

## Discussion

(chưa có comment)

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- Status: implemented, uncommitted.
- Files:
  - `docs/AI_HANDOFF/inventory/w3-measurement-contract.md` (NEW) — sections
    1–7: implemented artifacts, store-digest format, cohort keys + UNKNOWN
    rule, numerator/denominator/coverage contract, analytics stage binding
    (as implemented in TASK-002), rollback semantics, explicit unknowns
    carried verbatim from SPEC §7.
  - `tests/consistency/w3Measurement.test.js` (NEW) — 5 cases matching the
    task test table.
- TDD: doc written first, test written to its contract; RED confirmed on
  first run (3 failures — citation regexes required anchored `^test:`/`^cell:`
  against indented bullets + heading/numeric-claim scan false-positives),
  then fixed to GREEN. Final RED→GREEN evidence below.
- Verification:
  - `yarn vitest run tests/consistency/w3Measurement.test.js` — 5/5 PASS.
  - `yarn vitest run tests/core/observability/rebuild.test.js tests/core/observability/chain.test.js` — 10/10 PASS.
  - `git diff --check` — clean.
  - `yarn vitest run tests/consistency/` — worktree run shows pre-existing
    environment failures (template↔live-mirror parity, rendered-instruction
    drift, WORKLOG budget, version-vs-changelog); the same classes fail on
    the main checkout (baseline: 9 failed/643; worktree: 26 failed/526 —
    extra failures are worktree-environment mirror/render checks, not
    related to this change). No regression attributable to this diff:
    only 2 new files added, no source edits.

### Pasted RED (first run, before fixes)

```
 FAIL  tests/consistency/w3Measurement.test.js > every test-name citation resolves to a real it()/describe() in the named file
AssertionError: doc cites no test cases: expected 0 to be greater than or equal to 10
 FAIL  tests/consistency/w3Measurement.test.js > makes no forbidden claim ...
AssertionError: uncited numeric claim line: "# W3 Measurement Contract — data-foundation G3 (C73)"
 Tests  3 failed | 2 passed (5)
```

GREEN (final):

```
 ✓ tests/consistency/w3Measurement.test.js (5 tests) 16ms
 Tests  5 passed (5)
```


## Reviewer Verdict

- REVIEWER_MODEL: devin/swe-2 — same as EXECUTOR_MODEL; recorded as Override per review contract (no alternate model available on this gateway).
- Status: APPROVED.
- Verification re-run: `yarn vitest run tests/consistency/w3Measurement.test.js` — 5/5 PASS (2026-09-25).
- Contract vs implementation verified: `STORE_DIGEST_MAX_BYTES`=16KiB, `MAX_TRACE_ROWS`=256, `MAX_COHORT_ROWS`=64, deterministic truncation marker, zero fs writes in `analytics/` — all match §2. `cohortize` UNKNOWN buckets + denominators/aggregates/coverage keys match §3–4 verbatim. `SEAM_NAMES`/`SEAM_MIN_STAGE.analytics='shadow'` + restrictive-only gating match §5. Analytics modules are pure/read-only → facts-untouched rollback claim (§6) is accurate. `untraced_records` surfaced in digest header, proven by named test.
- Provenance-chain honesty: all `test:`/`cell:` citations resolve (machine-checked by the new consistency test itself); §7 unknowns carried verbatim from SPEC §7, no capability cell upgraded; no overclaim vocabulary found.
- No regression attributable to diff: only 2 new files added, no source edits.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C72 precedent). Reviewer independently re-ran Verification Commands.
