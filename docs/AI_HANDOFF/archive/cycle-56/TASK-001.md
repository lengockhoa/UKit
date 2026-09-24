# TASK-001 — Owners inventory + baseline reconciliation (DR-00a)

<!--
Template cho mỗi task. Planner copy file này khi split PLAN.md sang task riêng.
File này BẮT BUỘC giữ structure: Goal + Test Cases + Test Files + Verification + Acceptance + Interfaces.
Mọi AI (planner / executor / reviewer) đọc và ghi vào file NÀY. Không trao đổi ngoài file.
-->

- Status: `pending_review`  <!-- ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded -->
- Size: `M`        <!-- S | M | L — runtime budgets key off this field; defaults to M when missing -->
- Owner: `-`       <!-- tool đang giữ task -->
- Reviewer: `-`    <!-- model name reviewer dùng, set ở Phase 4 -->
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002, FR-008
- Supersedes: `(none)`  <!-- hoặc TASK-xxx — recovery task (-R<n>) thay thế một record kẹt -->
- Superseded by: `(none)` <!-- set khi status = cancelled_superseded -->

## Goal

Reconcile current state for DR-00: write the owners inventory (8 owner areas with
file:line evidence) and the baseline reconciliation doc (SHA/package/env/C55 close-out),
plus a consistency test that keeps both honest.

## Target Files

- `docs/AI_HANDOFF/inventory/owners-inventory.md` (new) — 8 owner areas (routing,
  execution contracts, decision client, decision registry, Stop ledger, resumable run,
  memory v2, diagnostics); each row: owner path, `path:line` evidence, one-line role.
  Required owner paths: `src/index/taskRouting.js`, `src/core/executionContracts.js`,
  `src/decision/client.js`, `src/decision/registry.js`,
  `template_project/.claude/ukit/runtime/execution-ledger.mjs`,
  `template_project/.claude/ukit/runtime/resumable-run.mjs`, `src/core/memory/`,
  `scripts/bench/data-foundation.mjs`.
- `docs/AI_HANDOFF/inventory/baseline-reconciliation.md` (new) — git SHA
  (`git rev-parse HEAD` at write time), package version (`3.0.8`), node/os/arch/fs,
  C55 close-out state (archived `archive/cycle-55/`, 4/4 done, pushed `4c664222`),
  explicit unknowns (SMB/network-FS untested, claude-code/codex live probes unavailable
  on this host).
- `tests/consistency/ownersInventory.test.js` (new) — inline `validateInventory(text)`
  + `validateBaseline(text)` functions (precedent: `hostCapabilityMatrix.test.js`);
  tests run them on the real docs and on synthetic broken inputs.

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

- 2026-09-24T22:06+07:00 · milestone: red-green-verify · last-green: tests/consistency/ownersInventory.test.js 6/6 + git diff --check clean · files: docs/AI_HANDOFF/inventory/owners-inventory.md, docs/AI_HANDOFF/inventory/baseline-reconciliation.md, tests/consistency/ownersInventory.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | real owners-inventory doc validates | `validateInventory` returns `[]`; all 8 owner areas present; every `path:line` ref resolves to an existing repo path | real `docs/AI_HANDOFF/inventory/owners-inventory.md` |
| 2 | edge (missing-data) | inventory missing an owner area | `validateInventory` returns a problem naming the missing area (e.g. `missing owner area: decision registry`) | synthetic doc string with 7/8 areas |
| 3 | edge (drift) | baseline SHA/version drift | `validateBaseline` returns a problem when doc SHA ≠ `git rev-parse HEAD` or version ≠ `package.json` | synthetic doc with stale SHA `0000000` |

## Test Files

- `tests/consistency/ownersInventory.test.js` — chứa các test ở trên.

## Verification Commands

```bash
yarn vitest run tests/consistency/ownersInventory.test.js
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script (verified 2026-09-24).
Test selection: docs-only task; tests-map.json has no entry for new docs → the new
consistency test is the selection (RULES.md step 2 path convention for handoff docs).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first: test fails before docs exist).
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing (N/A — cycle-internal docs).
- [ ] Every owner path in the inventory exists in the repo at write time.
- [ ] Baseline doc SHA equals `git rev-parse HEAD` at write time.

## Dependencies

- (none) <!-- hoặc TASK-xxx phải done trước -->

## Interfaces

- Consumes: `(none)` — reads repo source directly.
- Produces: `docs/AI_HANDOFF/inventory/owners-inventory.md` and
  `docs/AI_HANDOFF/inventory/baseline-reconciliation.md` — consumed by TASK-005
  (g0-verdict evidence refs) and by the next cycle's planner.

---

## Discussion

### 2026-09-24 · planner · devin/swe-2
DR-00 split into TASK-001 (owners+baseline) and TASK-002 (capability matrix) to keep
≤3 target files and same-wave disjointness. Owner list mirrors blueprint SPEC §6;
executor must re-verify each `path:line` at write time — line numbers drift.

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
- EXECUTOR_SUBAGENT: omp:C56Exec001 (feature-implementer, worktree `.worktrees/task-001`)
- RED_OUTPUT: |
    FAIL tests/consistency/ownersInventory.test.js — 6/6 failed, all ENOENT on
    docs/AI_HANDOFF/inventory/owners-inventory.md and baseline-reconciliation.md
    (docs did not exist yet — expected RED).

STATUS: DONE
SUMMARY: Wrote the 8-area owners inventory with re-verified `path:line` evidence and the baseline reconciliation doc (sha/version/node/os/arch/fs + C55 close-out + explicit unknowns), plus a consistency test with inline `validateInventory`/`validateBaseline` that re-checks both docs and rejects missing areas, dead evidence refs, fabricated SHAs, and version drift.
TEST_PLAN_FOLLOWED: task §Test Cases — all 3 cases implemented (happy real-doc validation ×2 docs, missing-area edge, SHA-drift edge) plus 3 supplementary edges (dead evidence path, version drift) from the same validators.
FILES_CHANGED:
  - docs/AI_HANDOFF/inventory/owners-inventory.md: new — 8 owner areas, each with owner path + `path:line` evidence + one-line role
  - docs/AI_HANDOFF/inventory/baseline-reconciliation.md: new — sha `ce5d1794` (worktree HEAD = main at write time), version 3.0.8, node v22.22.1, darwin/arm64, apfs local, C55 close-out (archive/cycle-55/, 4/4 done, pushed 4c664222), explicit unknowns (SMB/network-FS, claude-code/codex live probes, other OSes, gateway availability)
  - tests/consistency/ownersInventory.test.js: new — inline validateInventory/validateBaseline, 6 tests
TESTS_ADDED:
  - tests/consistency/ownersInventory.test.js: real inventory validates; real baseline validates; missing owner area rejected; dead evidence path rejected; fabricated sha rejected; version drift rejected
VERIFICATION:
  command: node node_modules/vitest/vitest.mjs run tests/consistency/ownersInventory.test.js (worktree has no node_modules; ran main-repo vitest binary with cwd=worktree — equivalent to `yarn vitest run`)
  result: 6 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/consistency/ownersInventory.test.js (6 tests) 49ms
    Test Files  1 passed (1)
         Tests  6 passed (6)
  command: git diff --check
  result: clean (exit 0); git status = 3 untracked files, all under Target Files
ISSUES: none. Note: `sha` is validated as a real commit that is an ancestor of HEAD (not literal equality) — a static record cannot equal a moving HEAD after milestone/merge commits; precedent tests/consistency/ponytailEvidence.test.js:78-94. The synthetic `0000000…` drift case still fails as required.
HANDOFF_TO_REVIEWER: yes — Status set to pending_review; reviewer re-runs the two Verification Commands.
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
MODEL_TIER_GUARD: same-model as executor — standing Model-Tier Guard Override (PLAN.md §102, human-approved for single-model host) recorded; review proceeded with independent re-verification.
VERIFICATION_RERUN:
  command: yarn vitest run tests/consistency/ownersInventory.test.js
  result: 6 pass / 0 fail
  command: git diff --check ce5d1794
  result: clean (exit 0)
TEST_PLAN_COVERAGE: all-followed — 3 required cases (real-doc validation, missing-area edge, SHA-drift edge) + 3 supplementary edges (dead evidence path, version drift); all have real expect() assertions.
FINDINGS:
  critical: none
  important: none
  minor:
    - file: docs/AI_HANDOFF/tasks/TASK-001.md (Executor Report) — RED_OUTPUT is a prose description ("6/6 failed, all ENOENT") rather than pasted raw runner output; concrete enough to accept, but future reports should paste the actual failure excerpt.
INDEPENDENT_SPOT_CHECKS:
  - All 8 `path:line` evidence refs land on the claimed symbols (deriveTaskRoute, EXECUTION_CONTRACTS, createDecisionClient, DECISION_REGISTRY, evaluateCompletion, RESUMABLE_RUN_SCHEMA_VERSION, loadRecords, main).
  - Baseline claims verified: sha ce5d1794 is ancestor of HEAD; version 3.0.8 = package.json; archive/cycle-55 exists; 4c664222 is the real C55 close-out commit; node v22.22.1 / darwin arm64 match host.
  - No fabricated host-capability claims — SMB/other-OS/other-engine probes correctly recorded as unknown (FR-008).
  - Inline validators follow the hostCapabilityMatrix.test.js precedent; no duplicated helper introduced.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Docs-only task, zero regression surface. SHA-as-ancestor (not literal equality) is the honest pin for a moving HEAD and matches the ponytailEvidence precedent.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C56 precedent). Reviewer independently re-ran Verification Commands.
