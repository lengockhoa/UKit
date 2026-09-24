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
