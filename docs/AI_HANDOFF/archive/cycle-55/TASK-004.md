# TASK-004 — Policy & metric definitions lock (decision log)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Lock the policy/metric definitions that W1+ must implement against — current recall,
missing/corrupt fallback, user/repo precedence, TTL, episode opt-in, canary cohort,
privacy budget — as a decision log with definition + default + rationale + evidence
pointer per key, plus a vitest doc-test enforcing completeness.

## Target Files

- `docs/AI_HANDOFF/inventory/policy-definitions.md` (new) — the decision log.
- `tests/docs/policyDefinitions.test.js` (new) — completeness/integrity validation.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `all 7 policy keys defined` | Doc contains a section for each of `current-recall`, `missing-corrupt-fallback`, `user-repo-precedence`, `ttl`, `episode-opt-in`, `canary-cohort`, `privacy-budget`; each section has non-empty `definition`, `default`, `rationale`, `evidence` fields | policy md on disk |
| 2 | edge (honesty) | `missing evidence is explicit` | Every `evidence` field is either a pointer to a `baseline-report.json` metric id or the literal `pending-W1` — never empty/`TBD` | policy md + baseline report |
| 3 | edge (consistency) | `evidence pointers resolve` | Every `evidence` value that is not `pending-W1` names a key present in `baseline-report.json` (`commands[].id`, `latency` keys, `writeBurst`, `corruptStore`, `pack`) | baseline-report.json from TASK-003 |

## Test Files

- `tests/docs/policyDefinitions.test.js` — all three cases above.

## Verification Commands

```bash
yarn test tests/docs/policyDefinitions.test.js
# Lint/typecheck: N/A — package.json defines no lint/typecheck script.
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] G0 thresholds recorded as proposed gates to be confirmed by measurement — no advisor numbers presented as achieved.
- [ ] Blockers/unknowns (SMB FS, `project_id=null` legacy policy) recorded explicitly.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-003 (baseline report — `evidence` pointers reference its metric ids)

## Interfaces

- Consumes: `docs/AI_HANDOFF/inventory/baseline-report.json` (TASK-003) — keys
  `commands[].id`, `latency.<probe-id>`, `writeBurst`, `corruptStore`, `pack`.
- Produces: `docs/AI_HANDOFF/inventory/policy-definitions.md` — the locked definitions
  W1+ tasks cite; key ids: `current-recall`, `missing-corrupt-fallback`,
  `user-repo-precedence`, `ttl`, `episode-opt-in`, `canary-cohort`, `privacy-budget`.

---

## Discussion

### 2026-09-24 · planner · @slow (devin/swe-2)
This is a decision log, not code: the deliverable is unambiguous definitions a W1
executor can implement without re-deciding. Where the baseline gives no evidence yet,
`pending-W1` is the honest value — do not invent numbers. Definitions must be
consistent with the roadmap's authority order (owner instructions > explicit user
intent > verified memory > derived facts; memory never grants instruction authority).

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec004 (feature-implementer)
SUMMARY: Wrote the policy/metric decision log locking all 7 keys (current-recall, missing-corrupt-fallback, user-repo-precedence, ttl, episode-opt-in, canary-cohort, privacy-budget) with definition+default+rationale+evidence each, plus G0 proposed gates and open blockers; added vitest doc-test enforcing completeness, explicit `pending-W1`, and evidence-pointer resolution against baseline-report.json.
TEST_PLAN_FOLLOWED: task §Test Cases — all 3 cases implemented verbatim in tests/docs/policyDefinitions.test.js
FILES_CHANGED:
  - docs/AI_HANDOFF/inventory/policy-definitions.md: new decision log (7 keys + G0 proposed gates + open blockers)
  - tests/docs/policyDefinitions.test.js: new doc-test (3 cases)
TESTS_ADDED:
  - tests/docs/policyDefinitions.test.js: `all 7 policy keys defined`, `missing evidence is explicit`, `evidence pointers resolve`
RED_OUTPUT: |
  Before doc existed — `node ../../node_modules/vitest/vitest.mjs run tests/docs/policyDefinitions.test.js`:
  Test Files  1 failed (1) / Tests 3 failed (3) — ENOENT reading policy-definitions.md (expected failure reason).
VERIFICATION:
  command: cd .worktrees/task-004 && node ../../node_modules/vitest/vitest.mjs run tests/docs/policyDefinitions.test.js
  result: 3 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/docs/policyDefinitions.test.js (3 tests) 2ms
    Test Files  1 passed (1)
    Tests  3 passed (3)
  command: cd .worktrees/task-004 && node ../../node_modules/vitest/vitest.mjs run tests/docs/
  result: 7 pass / 0 fail / exit 0 (no regression in memoryInventory.test.js)
  output_excerpt: |
    ✓ tests/docs/policyDefinitions.test.js (3 tests)
    ✓ tests/docs/memoryInventory.test.js (4 tests)
    Test Files  2 passed (2) / Tests 7 passed (7)
ISSUES: worktree has no node_modules — vitest invoked via main repo `../../node_modules/vitest/vitest.mjs` (equivalent to `yarn test`); no lint/typecheck script exists (N/A per task).
HANDOFF_TO_REVIEWER: yes — per handoff pipeline; file-based handoff, reviewer picks up pending_review.
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (same as reviewer — standing Model-Tier Guard Override in PLAN.md applies; independent re-run performed)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/docs/policyDefinitions.test.js
  result: 3 pass / 0 fail (also re-ran tests/docs/ — 7 pass / 0 fail, no regression)
TEST_PLAN_COVERAGE: all-followed — 3/3 cases implemented verbatim; RED_OUTPUT shows real failing output (3 failed, ENOENT pre-doc)
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - file: tests/docs/policyDefinitions.test.js:100-108 — placeholder check is case-sensitive and literal-only (`TBD`/`?`); a lowercase `tbd` or `N/A` evidence token would pass. Acceptable now; tighten if the doc format drifts.
    - file: docs/AI_HANDOFF/inventory/policy-definitions.md — `user-repo-precedence` evidence cites only `cli-search`; `cli-recall`/`route-task` also exercise scope resolution and could be cited. Non-blocking completeness nit.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Verified evidence pointers resolve against baseline-report.json (commands[].id ∪ latency keys ∪ {writeBurst,corruptStore,pack}); doc's sha 37472e94/version 3.0.8/fs local match report meta. G0 gates correctly framed as proposed, blockers (SMB FS, project_id=null) explicit.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host (devin/swe-2) — reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C55 precedent). Reviewer independently re-ran Verification Commands.
