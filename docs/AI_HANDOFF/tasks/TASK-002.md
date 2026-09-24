# TASK-002 — Host operation-capability matrix (DR-00b)

<!--
Template cho mỗi task. Planner copy file này khi split PLAN.md sang task riêng.
File này BẮT BUỘC giữ structure: Goal + Test Cases + Test Files + Verification + Acceptance + Interfaces.
Mọi AI (planner / executor / reviewer) đọc và ghi vào file NÀY. Không trao đổi ngoài file.
-->

- Status: `ready`  <!-- ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded -->
- Size: `M`        <!-- S | M | L — runtime budgets key off this field; defaults to M when missing -->
- Owner: `-`       <!-- tool đang giữ task -->
- Reviewer: `-`    <!-- model name reviewer dùng, set ở Phase 4 -->
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003, FR-008, §7
- Supersedes: `(none)`  <!-- hoặc TASK-xxx — recovery task (-R<n>) thay thế một record kẹt -->
- Superseded by: `(none)` <!-- set khi status = cancelled_superseded -->

## Goal

Produce the G0 feasibility artifact: a per-host operation-capability matrix
(handle/event/resume axis — distinct from the existing UKit-feature matrix in
`manifests/hostCapabilities.yaml`) with evidence-backed states, plus a parity test.

## Target Files

- `docs/AI_HANDOFF/inventory/operation-capabilities.yaml` (new) — `version: 1`;
  hosts `claude-code`, `codex`, `omp`; capabilities `spawn-owned-process`,
  `operation-handle`, `completion-event`, `cancel-operation`, `resume-continuation`,
  `session-state-across-compact`; per-cell `{state, evidence[], notes?}` where state ∈
  `tested | observed | unsupported | unknown`; top-level `evidence:` map giving each ref
  `{kind: probe|file|doc, detail}`. Schema per SPEC §7.
- `docs/AI_HANDOFF/inventory/operation-capability-matrix.md` (new) — human-readable
  table mirroring the manifest (Capability × 3 hosts), evidence log section, explicit
  unknowns, and a scope note distinguishing this axis from
  `docs/HOST_CAPABILITY_MATRIX.md`.
- `tests/consistency/operationCapabilityMatrix.test.js` (new) — inline
  `validateManifest(doc)` + `parseDocTable(text)` + parity check (precedent:
  `tests/consistency/hostCapabilityMatrix.test.js`); tests run on real files and
  synthetic broken inputs.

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
- 2026-09-24T22:09:00+07:00 · milestone: green · last-green: tests/consistency/operationCapabilityMatrix.test.js 6/6 · files: docs/AI_HANDOFF/inventory/operation-capabilities.yaml, docs/AI_HANDOFF/inventory/operation-capability-matrix.md, tests/consistency/operationCapabilityMatrix.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | real manifest + doc validate and agree | `validateManifest` returns `[]`; doc table cells equal manifest states for all 6 capabilities × 3 hosts | real yaml + md |
| 2 | edge (missing-evidence) | `tested`/`observed` cell without evidence ref | validator returns problem naming host+capability | synthetic manifest with `state: tested, evidence: []` |
| 3 | edge (vocabulary) | state outside the 4-value vocabulary | validator returns problem naming the bad state | synthetic manifest with `state: supported` |

## Test Files

- `tests/consistency/operationCapabilityMatrix.test.js` — chứa các test ở trên.

## Verification Commands

```bash
yarn vitest run tests/consistency/operationCapabilityMatrix.test.js
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: docs-only task; new consistency test is the selection (RULES.md step 2).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first: test fails before manifest/doc exist).
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing (N/A — cycle-internal docs).
- [ ] Every `tested`/`observed` cell cites ≥1 evidence ref that resolves (file exists or probe command recorded).
- [ ] No `unknown` cell rendered as support anywhere in the doc.
- [ ] omp capabilities probed on this host where possible (`tested`); claude-code/codex capped at `observed` (installed settings/hook files, docs) or `unknown` — never simulated.

## Dependencies

- (none) <!-- hoặc TASK-xxx phải done trước -->

## Interfaces

- Consumes: `manifests/hostCapabilities.yaml` + `docs/HOST_CAPABILITY_MATRIX.md` (read-only, axis reference); installed host settings/hook files under `template_project/.claude/` and `.omp/` as evidence sources.
- Produces: `docs/AI_HANDOFF/inventory/operation-capabilities.yaml` + `operation-capability-matrix.md` — consumed by TASK-005 (verdict evidence) and G1 planning.

---

## Discussion

### 2026-09-24 · planner · devin/swe-2
New inventory-scoped manifest chosen over extending `manifests/hostCapabilities.yaml`:
different axis (operation runtime vs UKit features) and zero blast radius on shipped
parity tests — recorded in SPEC §14. Honest-negative rule: `unknown`/`unsupported` are
valid terminal states; the G0 verdict may legitimately be `deferred_capability`.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:C56Exec002
- RED_OUTPUT: |
    ✗ tests/consistency/operationCapabilityMatrix.test.js (6 tests) — 6 failed
    ENOENT: no such file or directory, open 'docs/AI_HANDOFF/inventory/operation-capabilities.yaml'
    (all 6 tests failed at loadManifest before artifacts existed)
- STATUS: DONE
- SUMMARY: Wrote the G0 operation-capability manifest (version 1, 3 hosts x 6
  capabilities, SPEC §7 schema with nested `capabilities:` map and top-level
  `evidence:` map), the human-readable matrix doc mirroring it cell-for-cell,
  and the parity test (validateManifest + parseDocTable + synthetic broken
  inputs). omp cells live-probed on this host: spawn (async bash → bg_20),
  handle (proc://bg_20 status), cancel (proc://bg_20/kill), completion event
  (injected '## Completed' notice) → `tested`; resume + session-state →
  `observed` (registry/config evidence, not forced). claude-code capped at
  `observed`/`unknown` from settings.json + ENGINE_CONFORMANCE evidence; codex
  `completion-event` is `unsupported` (documented no-hook-surface), handle and
  cancel `unknown`. No cell simulated as support.
- TEST_PLAN_FOLLOWED: task §Test Cases — all 3 rows implemented plus 3 extra
  edge tests (unresolvable evidence ref, unknown host, extra capability)
- FILES_CHANGED:
  - docs/AI_HANDOFF/inventory/operation-capabilities.yaml: new — manifest per SPEC §7
  - docs/AI_HANDOFF/inventory/operation-capability-matrix.md: new — table mirror + evidence log + explicit unknowns + scope note
  - tests/consistency/operationCapabilityMatrix.test.js: new — 6 tests
- TESTS_ADDED:
  - tests/consistency/operationCapabilityMatrix.test.js: manifest parses; doc↔manifest parity; tested/observed-without-evidence rejected; bad-state vocabulary rejected; unresolvable evidence ref rejected; unknown host/capability rejected
- VERIFICATION:
  command: yarn vitest run tests/consistency/operationCapabilityMatrix.test.js && git diff --check
  result: 6 pass / 0 fail (exit 0); diff --check clean
  output_excerpt: |
    ✓ tests/consistency/operationCapabilityMatrix.test.js (6 tests) 18ms
     Test Files  1 passed (1)
          Tests  6 passed (6)
- ISSUES: worktree had no node_modules; symlinked ../../node_modules (gitignored,
  not part of the diff) to run vitest. No src/template_project/bin/manifests/
  package.json modifications.
- HANDOFF_TO_REVIEWER: yes — STATUS DONE, evidence-bound states need independent check
- NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/consistency/operationCapabilityMatrix.test.js && git diff --check
  result: 6 pass / 0 fail; diff --check clean
TEST_PLAN_COVERAGE: all-followed — 3 required cases implemented + 3 extra edges (unresolvable ref, unknown host, extra capability); RED_OUTPUT contains real ENOENT failure output
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - docs/AI_HANDOFF/inventory/operation-capabilities.yaml:23,44 — claude-code `spawn-owned-process`/`cancel-operation` graded `observed` on host-owned surfaces (hook processes, hook timeouts), not the agent-owned axis the capability names; notes disclose the nuance and FR-007's bar is met by omp alone, so non-blocking — a stricter reading would be `unknown`.
    - docs/AI_HANDOFF/inventory/operation-capabilities.yaml:97 — `omp.completion-event` cites `probe-omp-cancel` (a cancellation notice, not a natural completion); detail text is accurate, but a natural-completion probe would be stronger evidence.
    - docs/AI_HANDOFF/inventory/operation-capability-matrix.md:33-49 — Evidence log duplicates the manifest `evidence:` map but is not parity-checked (only state cells are); future edits can drift the two undetected.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Same-model review — standing Model-Tier Guard Override (PLAN.md, human-approved 2026-09-24) recorded and applied; verification re-run independently. All 10 file/doc evidence refs exist and claimed content verified (settings.json hooks/timeouts/autoCompact, codex settings compact config, ENGINE_CONFORMANCE no-hook-surface + resumable-run rows, omp compaction.thresholdTokens). No `unknown` rendered as support; probe claims are plausible host-tool records, not independently re-executable.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C56 precedent). Reviewer independently re-ran Verification Commands.
