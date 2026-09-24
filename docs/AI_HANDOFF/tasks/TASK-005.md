# TASK-005 — G0 exit verdict (DR-03/04/06/09 feasibility adjudication)

<!--
Template cho mỗi task. Planner copy file này khi split PLAN.md sang task riêng.
File này BẮT BUỘC giữ structure: Goal + Test Cases + Test Files + Verification + Acceptance + Interfaces.
Mọi AI (planner / executor / reviewer) đọc và ghi vào file NÀY. Không trao đổi ngoài file.
-->

- Status: `ready`  <!-- ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded -->
- Size: `S`        <!-- S | M | L — runtime budgets key off this field; defaults to M when missing -->
- Owner: `-`       <!-- tool đang giữ task -->
- Reviewer: `-`    <!-- model name reviewer dùng, set ở Phase 4 -->
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §6
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007, FR-008, §12
- Supersedes: `(none)`  <!-- hoặc TASK-xxx — recovery task (-R<n>) thay thế một record kẹt -->
- Superseded by: `(none)` <!-- set khi status = cancelled_superseded -->

## Goal

Write the G0 exit evidence: a verdict doc adjudicating DR-03, DR-04, DR-06, DR-09 as
`supported_path_found` or `deferred_capability`, with resolving evidence refs — plus a
consistency test that refuses verdicts without evidence.

## Target Files

- `docs/AI_HANDOFF/inventory/g0-verdict.md` (new) — header (cycle C56, date, baseline
  SHA); one row per DR-03/DR-04/DR-06/DR-09: `{verdict: supported_path_found |
  deferred_capability, evidence: [<refs>], rationale: <one line>}`; a
  `supported_path_found` verdict requires ≥1 `tested`/`observed` cell in
  `operation-capabilities.yaml` covering handle+event+resume for one host; closing
  paragraph states the G0 go/no-go for G1 activation per blueprint §7.
- `tests/consistency/g0Verdict.test.js` (new) — inline `validateVerdict(text)`;
  checks all 4 DR rows present, verdict vocabulary, and that every evidence ref
  resolves to a file produced this cycle.

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone. Format is fixed so
`src/core/taskProgressGuard.js` can audit it:

  - <ISO-8601 local timestamp, e.g. 2026-09-12T10:30+07:00> · milestone: <name> · last-green: <what passed, e.g. tests/core/x.test.js 6/6> · files: <comma-separated paths> · drift: none|<one line why>

Each entry must re-state the files changed since the last entry. If a file appears that is NOT
under `## Target Files`, the `drift:` field MUST carry a one-line reason — otherwise the guard
reports `undeclared-drift`. The newest entry (max parsed timestamp) must be within
`2 × handoff.milestoneIntervalMin` of `now`; one minute beyond → `stale-milestone`.
A respawned executor reads this section and resumes from the last green milestone.
-->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | real g0-verdict doc validates | `validateVerdict` returns `[]`; 4 DR rows; every evidence ref resolves to an existing file | real `g0-verdict.md` + cycle artifacts |
| 2 | edge (missing-evidence) | `supported_path_found` row whose evidence ref does not resolve | validator returns problem naming the DR id + bad ref | synthetic doc with ref `docs/AI_HANDOFF/inventory/NOPE.md` |
| 3 | edge (missing-data) | doc missing a DR row (e.g. no DR-09) | validator returns problem naming the missing DR id | synthetic doc with 3/4 rows |

## Test Files

- `tests/consistency/g0Verdict.test.js` — chứa các test ở trên.

## Verification Commands

```bash
yarn vitest run tests/consistency/g0Verdict.test.js
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: docs-only task; new consistency test is the selection (RULES.md step 2).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first: test fails before verdict doc exists).
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing (N/A — cycle-internal docs).
- [ ] All 4 DR rows carry verdict + ≥1 resolving evidence ref + rationale.
- [ ] No `supported_path_found` without a `tested`/`observed` capability cell covering handle+event+resume.
- [ ] `deferred_capability` is an acceptable, explicitly-recorded outcome — the verdict is the deliverable.

## Dependencies

- TASK-001 — consumes `inventory/owners-inventory.md` + `baseline-reconciliation.md` (evidence refs, baseline SHA).
- TASK-002 — consumes `inventory/operation-capabilities.yaml` + `operation-capability-matrix.md` (capability evidence for verdicts).

## Interfaces

- Consumes: TASK-001 + TASK-002 artifacts (paths above); may cite
  `docs/AI_HANDOFF/benchmark/corpus.yaml` + `metric-spec.md` for measurement-readiness
  context but does not require them.
- Produces: `docs/AI_HANDOFF/inventory/g0-verdict.md` — the G0 exit artifact read by
  the next cycle's planner to decide G1 activation vs `deferred_capability` stop.

---

## Discussion

### 2026-09-24 · planner · devin/swe-2
Kept as its own task (not folded into TASK-002): the verdict is the gate deliverable a
reviewer can approve/reject independently of the matrix mechanics. Depends only on
001+002 so it can run in wave 2 parallel with TASK-004.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
