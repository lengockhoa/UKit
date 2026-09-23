# TASK-010 — M05.2-rescope remainder: conformance matrix extension + promotion evidence

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-019, FR-020; §6 Integration
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Extend the engine-conformance triangle (manifest ↔ doc ↔ test) with the new C52 mechanisms and add `promotionEvidence` recording — "same logical route + same completion semantics where the host supports blocking; documented degradation elsewhere."

## Target Files

- `manifests/engineConformance.yaml` — add rows `decision-plane-preflight`, `resumable-run-state`, `learning-overlays`, `experiment-flags` under correct classes; add optional `promotionEvidence` map `{stage,evaluatedAt,verdict,evidenceRef}` per mechanism.
- `docs/ENGINE_CONFORMANCE.md` — mirror the new rows + degradation notes per host.
- `tests/consistency/engineConformance.test.js` — extend validator to accept/shape-check `promotionEvidence` and the new rows.

## Progress

<!-- milestone entries appended by executor -->
- 2026-09-24T02:20+07:00 · milestone: red — 4 new conformance tests fail (mechanisms absent), 9 existing pass · last-green: none · files: tests/consistency/engineConformance.test.js · drift: none
- 2026-09-24T02:21+07:00 · milestone: green-verify — 19/19 pass (engineConformance 13 + hostCapabilityMatrix 6) · last-green: yarn test tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js · files: manifests/engineConformance.yaml, docs/ENGINE_CONFORMANCE.md, tests/consistency/engineConformance.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | manifest+doc+test agree on new rows | validator passes; doc↔manifest parity holds | updated manifest/doc |
| 2 | unit (happy) | `promotionEvidence` block shape | `{stage,evaluatedAt,verdict,evidenceRef}` accepted; verdict enum enforced | evidence fixture |
| 3 | edge (degradation) | host without blocking support (e.g. codex stop-gate) | marked `degraded`/`advisory` with a note, never `enforced` | codex row |
| 4 | edge (schema) | `promotionEvidence` with missing/invalid verdict | validator reports the problem | bad evidence fixture |
| 5 | edge (parity) | doc table row missing a manifest mechanism | `docManifestMismatches` reports it | stale doc fixture |

## Test Files

- `tests/consistency/engineConformance.test.js` — extend (in Target Files)

## Verification Commands

```bash
yarn test tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] New mechanisms carry correct class + per-host support + evidence/degradation note.
- [ ] `promotionEvidence` recorded for C52 items (initial `stage:'off'`, `verdict:'not-evaluated'`).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-004, TASK-005, TASK-007, TASK-009, TASK-011, TASK-012 (records conformance for the mechanisms those tasks land; TASK-004 gates the `decision-plane-preflight` row — the mechanism must exist before its conformance row)

## Interfaces

- Consumes: mechanism names/stages landed by TASK-005/007/009/011/012; existing manifest schema (`version:1`, `routeParity`, `classes`, support ∈ `enforced|degraded|advisory`).
- Produces: extended `engineConformance.yaml` rows + `promotionEvidence` map; updated `ENGINE_CONFORMANCE.md`; extended validator.

---

## Discussion

(chưa có comment)


## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:W6T010
SUMMARY: Extended the engine-conformance triangle with the four C52 mechanisms (decision-plane-preflight, resumable-run-state, learning-overlays under state-checked; experiment-flags under advisory), each with per-host support + evidence/degradation notes and a promotionEvidence block {stage:'off', evaluatedAt:null, verdict:'not-evaluated', evidenceRef:null}. Validator now shape-checks mechanisms + promotionEvidence; doc parser/mismatch checker cover mechanism rows.
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases implemented (happy parity, promotionEvidence shape, codex-never-enforced degradation, invalid verdict rejection, stale-doc-row detection)
FILES_CHANGED:
  - manifests/engineConformance.yaml: +mechanisms maps under state-checked (3 rows) and advisory (1 row), each with promotionEvidence
  - docs/ENGINE_CONFORMANCE.md: +4 mechanism tables with degradation notes, +Promotion evidence section
  - tests/consistency/engineConformance.test.js: validateHostCells/validatePromotionEvidence helpers, mechanism row parsing + parity check, 5 new tests
TESTS_ADDED:
  - tests/consistency/engineConformance.test.js: C52 mechanism rows exist+validate; promotionEvidence initial shape; codex-never-enforced; invalid/missing verdict rejected; stale doc row reported
RED_OUTPUT: |
   FAIL  tests/consistency/engineConformance.test.js > C52 mechanism rows exist under their classes and validate (FR-019)
   FAIL  tests/consistency/engineConformance.test.js > every C52 mechanism carries promotionEvidence {stage:off, verdict:not-evaluated} (FR-020)
     TypeError: Cannot read properties of undefined (reading 'resumable-run-state')
   FAIL  tests/consistency/engineConformance.test.js > edge: promotionEvidence with missing/invalid verdict is rejected
     TypeError: Cannot read properties of undefined (reading 'resumable-run-state')
   FAIL  tests/consistency/engineConformance.test.js > edge: a doc mechanism row missing from the manifest is reported
     AssertionError: expected docText not to be docText (no resumable-run-state row yet)
   Test Files  1 failed (1)
        Tests  4 failed | 9 passed (13)
VERIFICATION:
  command: yarn test tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js
  result: 19 pass / 0 fail / exit 0
  output_excerpt: |
     ✓ tests/consistency/hostCapabilityMatrix.test.js (6 tests) 23ms
     ✓ tests/consistency/engineConformance.test.js (13 tests) 78ms
     Test Files  2 passed (2)
          Tests  19 passed (19)
ISSUES: none — codex cells all degraded/advisory (no hook surface); learning-overlays evidence is the shared core-module test (host-agnostic gate)
HANDOFF_TO_REVIEWER: yes — file-based handoff per run procedure
NEXT: ready for review
```
---

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js
  result: 19 pass / 0 fail (engineConformance 13 + hostCapabilityMatrix 6), exit 0
TEST_PLAN_COVERAGE: all-followed — 5/5 cases implemented with real assertions; RED_OUTPUT contains genuine failing-test output (TypeError/AssertionError, 4 failed / 9 passed)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/cli/commands/doctor.js:117-122 — `ukit doctor --conformance` iterates `classEntry.hosts` only, so the four new `mechanisms` rows are silently omitted from the diagnostic surface (verified: output shows only the 9 class cells). Not a contract break — manifest/doc/test triangle is the conformance gate — but the diagnostic no longer reflects the full matrix; consider rendering mechanism rows in a follow-up.
    - file: tests/consistency/engineConformance.test.js:172-184 — rewritten `parseDocTables` accepts any `| a | b | c |` row where cells[1]∈HOSTS and cells[2]∈SUPPORTS as a mechanism row; a malformed class-level row (e.g. `| claude-code | enforced |`) would be misparsed as a mechanism named "claude-code". Acceptable — parity checker would flag it — but the parser is now looser than the old strict regex.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Manifest rows carry correct classes (3× state-checked, 1× advisory), per-host support with real evidence files (all verified to exist) and codex degradation notes; promotionEvidence shape matches FR-020 exactly. Doc mirrors cell-for-cell; `####` subheadings correctly ignored by `#{2,3}` heading regex so mechanism tables inherit parent class. doctor --conformance smoke-tested: no break.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
Reason: single-model harness — the only available model is devin/swe-2, so executor and reviewer cannot differ. Human approved the override on 2026-09-23 for C52 (recorded in docs/AI_HANDOFF/PLAN.md §Model-Tier Guard Override). Review independence preserved via fresh-context reviewer subagent.
