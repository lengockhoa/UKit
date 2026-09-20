# TASK-003 — Regression guard: every chained script's `:N` suffix honors its original timeout

- Status: `ready`  <!-- ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done | cancelled_superseded -->
- Size: `S`        <!-- S | M | L — runtime budgets key off this field; defaults to M when missing -->
- Owner: `-`       <!-- tool đang giữ task -->
- Reviewer: `-`    <!-- model name reviewer dùng, set ở Phase 4 -->
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-004
- Supersedes: `(none)`  <!-- hoặc TASK-xxx — recovery task (-R<n>) thay thế một record kẹt -->
- Superseded by: `(none)` <!-- set khi status = cancelled_superseded -->

## Goal

Lock in the report §3 timeout-mapping constraint: every script arg in every
`settings.json` hook group must carry a `":N"` suffix equal to that script's
original pre-consolidation `timeout`, and each group's outer `timeout` must
be ≥ the sum of its declared suffixes. The existing test only spot-checks
two suffixes on the PreToolUse Edit|Write group — extend coverage to ALL
groups so a drift (e.g. skill-router losing its 20s headroom) fails loudly.

## Target Files

- `tests/hooks/chainTimeoutSuffixes.test.js` — new test file (cases below).
  Do NOT edit `hookChainConsolidation.test.js` (owned elsewhere) — keep the
  guard in its own file.

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone.
-->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | every `"<path>.sh":N` arg in every group of `templates/.claude/settings.json` matches the authoritative script→seconds map (SPEC FR-004: skill-router=20, auto-allow-bash=15, stale-spec-guard=11, compress-output/auto-prune-bash/reset-compact-pressure/vision-router=12, context-window-guard=10, all others=8) | zero mismatches across all 9 hook groups | parse each group command, extract script basename + suffix, compare to map |
| 2 | edge | every group command's script args ALL carry a `:N` suffix (no bare script paths that would silently take the fallback budget) | every extracted arg has a numeric suffix > 0 | same parse; assert suffix present on each |
| 3 | edge (different kind) | each group's outer `timeout` ≥ sum of its scripts' declared suffixes | true for all groups (locks in the "outer must cover declared sum" invariant) | sum declared `:N` per group, compare to `group.hooks[i].timeout` |
| 4 | regression | the guard fails on a mutated fixture where `skill-router.sh` carries `:12` instead of `:20`, and on a fixture where a script arg drops its suffix entirely | assertion rejects both mutated fixtures (guard actually guards — would have caught the skill-router regression the report warns about) | in-memory mutated copies of the settings object fed to the same assertion helper |
| 5 | happy | installed `.claude/settings.json` passes the same suffix check as the template | zero mismatches on the installed file | same assertion run against installed settings |

## Test Files

- `tests/hooks/chainTimeoutSuffixes.test.js` — chứa các test ở trên.

## Verification Commands

```bash
yarn test tests/hooks/chainTimeoutSuffixes.test.js
yarn test tests/hooks/hookChainConsolidation.test.js   # stays green
yarn test tests/hooks/
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Guard demonstrably RED on the mutated fixtures (case 4) and GREEN on
      real template + installed settings.
- [ ] Không regression ở suite liên quan (`tests/hooks/`).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) <!-- hoặc TASK-xxx phải done trước -->

## Interfaces

- Consumes: `templates/.claude/settings.json` + `.claude/settings.json`
  `hooks.<event>[].hooks[].command` — args shaped `"$CLAUDE_PROJECT_DIR/.claude/hooks/<name>.sh":N`;
  `renderTemplateString` + `loadShippedCompactBudget` for rendering
  (same pattern as `tests/hooks/hookChainConsolidation.test.js`).
- Produces: the authoritative `SCRIPT_TIMEOUTS` map inside the test —
  later settings edits must update the map when a script's timeout changes.

---

## Discussion

### 2026-09-20 · planner · claude-opus-4-6 (unic-smart)
Authoritative map lives in SPEC §FR-004 (from the report §3 note). Note the
guard is keyed on ORIGINAL timeouts — if a future cycle legitimately
changes a script timeout, it must update the map deliberately, which is the
point: drift can't happen silently.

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

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)
- RED_OUTPUT:
  Guard proven RED on mutated fixtures (same assertion path as the real guard):
  ```
  MISMATCHES: [
    'PreToolUse/Edit|Write: skill-router.sh has :12 expected :20',
    'Stop/-: completion-gate.sh has :null expected :8'
  ]
  ```
  Vitest case-4 assertions (`collectMismatches` on mutated copies) confirm the
  guard rejects both drift shapes; real template + installed settings produce
  zero mismatches.
- Status: done
- Verification Output:
  ```
  $ yarn test tests/hooks/chainTimeoutSuffixes.test.js
   ✓ tests/hooks/chainTimeoutSuffixes.test.js (5 tests) 2ms
   Test Files  1 passed (1)
        Tests  5 passed (5)

  $ yarn test tests/hooks/hookChainConsolidation.test.js
   Test Files  1 passed (1)
        Tests  11 passed (11)

  $ yarn test tests/hooks/
   Test Files  39 passed (39)
        Tests  764 passed (764)
  ```
- Note: first full-suite run showed one transient failure in
  promptAssemblyDeterminism.test.js (distinctKeys/prompts.length) — passed in
  isolation and on full-suite re-run; pre-existing flake, unrelated to this
  task (this change adds one new test file, touches nothing else). Authoritative
  map lives in tests/hooks/chainTimeoutSuffixes.test.js SCRIPT_TIMEOUTS —
  update deliberately if a future cycle changes a script timeout.
