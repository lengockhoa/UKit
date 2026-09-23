# TASK-002 — `ukit doctor --conformance` flag

- Status: `pending_review`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003; §8; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Expose the conformance contract as a diagnostic surface: `ukit doctor --conformance`
prints the enforcement-class matrix per host; missing/malformed manifest degrades to
an `unavailable` line without throwing.

## Target Files

- `src/cli/commands/doctor.js` — add `--conformance` to `KNOWN_FLAGS`, `SUPPORTED_FLAGS_LIST`, `printDoctorHelp`; when present, load `manifests/engineConformance.yaml` via `yaml.parse` (dependency already present) and print `[UKit]   <host> · <class>: <support> (<evidence|note>)` per cell; on missing/malformed manifest print `[UKit]   conformance: unavailable (<reason>)` and continue.
- `tests/cli/doctorCommand.test.js` — extend with the cases below (follow existing flag-test patterns in this file).

## Progress

<!-- Executor appends milestone entries here per tasks/_TEMPLATE.md contract. -->
- 2026-09-23T17:26:00 · milestone: green — doctor --conformance flag + matrix surface · last-green: vitest tests/cli/doctorCommand.test.js 46/46 pass; node bin/ukit doctor --conformance prints 9-cell matrix exit 0 · files: src/cli/commands/doctor.js, tests/cli/doctorCommand.test.js, docs/AI_HANDOFF/tasks/TASK-002.md · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `--conformance` prints one line per host×class | output contains 9 lines matching `/<host> · <class>: (enforced\|degraded\|advisory)/` covering all 3 hosts × 3 classes; exit code 0 | real `manifests/engineConformance.yaml` (TASK-001) |
| 2 | happy | `--help` lists the flag | `printDoctorHelp` output contains `--conformance` | — |
| 3 | happy | flag absent → output unchanged | doctor run without the flag prints no `conformance`/`enforced`/`degraded` lines | fixture project |
| 4 | edge (missing data) | manifest file absent | prints `conformance: unavailable`, does not throw, exit code 0 | packageRoot without `manifests/engineConformance.yaml` |
| 5 | edge (malformed) | manifest parses but is not the expected shape (e.g. `version: 2` or missing `classes`) | prints `conformance: unavailable (<reason>)`, does not throw | fixture manifest with wrong shape |

## Test Files

- `tests/cli/doctorCommand.test.js` — chứa các test ở trên.

## Verification Commands

```bash
yarn vitest run tests/cli/doctorCommand.test.js
node bin/ukit doctor --conformance
node bin/ukit doctor --help
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `node bin/ukit doctor --conformance` prints the matrix against the real manifest.
- [ ] Missing/malformed manifest → `unavailable` line, no throw, exit 0.
- [ ] Không regression ở suite liên quan (`tests/cli/`).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (consumes `manifests/engineConformance.yaml` schema)

## Interfaces

- Consumes: `manifests/engineConformance.yaml` — `version: 1`; `classes.<class>.hosts.<host> = { support: 'enforced'|'degraded'|'advisory', evidence?: string, note?: string }`; class ∈ {`host-enforced`, `state-checked`, `advisory`}; host ∈ {`claude-code`, `codex`, `omp`} (produced by TASK-001).
- Produces: `(none)` — terminal diagnostic surface.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Advisory report only — never fails the run and never gates on `degraded` cells;
degradation is documented state, not a defect. `--json` combination is out of
scope (SPEC §8 pins the human-readable surface; add JSON later only if a consumer
asks).

---

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:ExT002 (feature-implementer)
- RED_OUTPUT: |
    FAIL tests/cli/doctorCommand.test.js > runDoctor --conformance > prints one line per host×class from the real manifest
    Error: Unknown option: --conformance. Supported: --help, -h, --skills, --gateway, --docs, --permissions, --json
     ❯ Module.runDoctor src/cli/commands/doctor.js:77:11
    Test Files  1 failed (1) — Tests 4 failed | 42 passed (46)

STATUS: DONE
SUMMARY: Added `--conformance` to `ukit doctor`: standalone diagnostic surface that prints the 3×3 enforcement-class matrix from `manifests/engineConformance.yaml` (`[UKit]   <host> · <class>: <support> (<evidence|note>)`), degrading to `conformance: unavailable (<reason>)` on missing/malformed manifest without throwing or touching the exit code.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases implemented (matrix, --help listing, flag-absent silence, missing manifest, malformed shape).
FILES_CHANGED:
  - src/cli/commands/doctor.js: `--conformance` added to KNOWN_FLAGS/SUPPORTED_FLAGS_LIST/printDoctorHelp; early-return block parses `manifests/engineConformance.yaml` via `yaml.parse` and prints the matrix or the `unavailable` line.
  - tests/cli/doctorCommand.test.js: new `runDoctor --conformance` describe with 5 tests + `seedPackageRootWithoutConformance` fixture helper.
TESTS_ADDED:
  - tests/cli/doctorCommand.test.js: prints one line per host×class; lists --conformance in --help; prints no conformance lines when flag absent; unavailable on absent manifest; unavailable on wrong shape.
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/cli/doctorCommand.test.js
  result: 46 pass / 0 fail
  output_excerpt: |
    ✓ tests/cli/doctorCommand.test.js (46 tests) 835ms
    Test Files  1 passed (1)
         Tests  46 passed (46)
  command: node bin/ukit doctor --conformance
  result: exit 0 — 9 matrix lines printed (claude-code/codex/omp × host-enforced/state-checked/advisory)
  command: node bin/ukit doctor --help
  result: exit 0 — `--conformance` listed in Options
ISSUES: none — `--conformance` is a standalone surface (early return like `--json`), so a packageRoot missing the manifest still exits 0 with the `unavailable` line.
HANDOFF_TO_REVIEWER: yes — STATUS DONE, fresh PASS output above.
NEXT: ready for review

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
VERIFICATION_RERUN:
  command: yarn vitest run tests/cli/doctorCommand.test.js
  result: 46 pass / 0 fail
  command: node bin/ukit doctor --conformance
  result: exit 0 — 9 matrix lines (3 hosts × 3 classes)
  command: node bin/ukit doctor --help
  result: exit 0 — `--conformance` listed
TEST_PLAN_COVERAGE: all-followed — 5/5 cases (matrix, --help listing, flag-absent silence, missing manifest, malformed shape); RED_OUTPUT contains real failing output (Unknown option + 4 failed tests).
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
NOTES: Executor and reviewer both report devin/swe-2 — same-model gateway; task file carries human-approved Model-Tier Guard Override, so review proceeded per orchestrator instruction. Executor model otherwise unverified — human, please confirm before merge. No lint/typecheck script exists in package.json; verification commands are complete for this stack.
