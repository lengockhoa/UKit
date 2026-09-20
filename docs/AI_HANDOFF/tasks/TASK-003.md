# TASK-003 — B3: strip `{{...}}` template placeholders before parsing `templates/.omp/config.yml`

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §4 (#8-#10), §7 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Stop `ukit doctor` from emitting Node's `Keys with collection values` warning by
substituting `{{...}}` placeholders with a scalar before the YAML parse of the shipped
template config.

## Target Files

- `src/core/unattendedDoctor.js` — in `readTemplateDenyMatches()`, replace `{{...}}` with a scalar before `parse(text)`

## Progress

(no entries yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | deny patterns still parse after the placeholder strip | returned match list is non-empty and byte-equal to the pre-strip parse result | real `templates/.omp/config.yml` |
| 2 | edge | a `{{placeholder}}` under a brand-new key is stripped (generic, not key-specific) | no throw, no `Keys with collection values` warning | fixture yaml with `{{x.y}}` under a key that has no special handling |
| 3 | regression | `ukit doctor` produces zero YAML process warnings | captured stderr matches no `Keys with collection values` | `runDoctor()` against a temp project root |
| 4 | edge | a config with no placeholders is unchanged by the strip | parse output equals a direct parse of the same text | placeholder-free yaml fixture |

## Test Files

- `tests/core/unattendedDoctor.test.js` — existing suite for `inspectUnattendedMode` and `runDoctor`.

## Verification Commands

```bash
yarn test tests/core/unattendedDoctor.test.js
node ./bin/ukit doctor
```

## Acceptance Criteria

- [ ] All 4 test cases pass with fresh output in the Executor Report.
- [ ] `node ./bin/ukit doctor` writes no `Keys with collection values` line to stderr or stdout.
- [ ] The deny-match list returned from the real template is unchanged by the fix.
- [ ] The strip is generic (`/\{\{[^}]+\}\}/g` → scalar), matching the pattern already used in `tests/consistency/ompAgentParity.test.js`; no key-specific special case is added.

## Dependencies

- (none)

## Interfaces

- Consumes: nothing from other tasks.
- Produces: `readTemplateDenyMatches()` keeps its private `Promise<string[]>` contract inside `src/core/unattendedDoctor.js`; `inspectUnattendedMode({projectRoot, ompPath})` keeps its existing return shape, which `src/cli/commands/doctor.js` renders.

---

## Discussion

### 2026-09-21 · planner · unic/unic-code
Dismissal for the task-budget validator: 1 target file, 4 test cases, 2 verification
commands — within thresholds. No violation to dismiss.

Prefer reusing the existing strip idiom over inventing one. `parse` is the `yaml` package
import already at the top of the file; the fix is a one-line substitution ahead of it, not a
parser swap.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
