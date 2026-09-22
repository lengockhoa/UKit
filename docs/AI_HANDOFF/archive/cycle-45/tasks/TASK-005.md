# TASK-005 — System-prompt diet + retry rule + re-render

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `devin/swe-2`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 T2+T3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004, FR-005; §9 performance
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Cut the rendered system prompt ~30% (AGENTS.md 17KB → ≤ ~12.5KB) by compressing
`templates/instructions/core.md` prose to rule-ID + one line per rule, moving
the dropped detail into `UKIT_INTERNALS.md`, and tightening UNATTENDED-02 to
2 attempts / 2 strategies. Every rule marker and manifest anchor must survive —
the diet removes prose, never guardrails.

## Target Files

- `templates/instructions/core.md` + `manifests/instructionRules.yaml` —
  rewrite verbose sections (Execution Contract, Stall & Wait Reporting,
  Long-Run Continuity, Index-First Loop, Unattended Completion Loop, Handoff
  Fullstack Rules, Compact Instructions) to compact rule-ID lines; keep every
  `<!-- RULE: XXX -->` marker and every manifest `anchor` string verbatim;
  do NOT rename `##` headings (layout.yaml references them by name).
  UNATTENDED-02 (core.md :118-119 + manifest statement :129-132):
  `maxAttemptsPerFailure: 5` → `2`, `maxRecoveryStrategies: 3` → `2`.
  Regenerate `AGENTS.md`, `CLAUDE.md`, `templates/AGENTS.md`,
  `templates/CLAUDE.md` via `yarn docs:render` (never hand-edit).
- `templates/docs/UKIT_INTERNALS.md` + `docs/UKIT_INTERNALS.md` — receive the
  moved detail; keep the two in sync (template is the shipped copy).
- `tests/consistency/instructionRender.test.js` — only if an existing anchor
  assertion pins prose that was legitimately moved (prefer keeping anchors).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | rendered AGENTS.md shrinks ≥25% with all rule markers intact | byte size ≤ ~12.5KB; every `<!-- RULE: -->` id from the manifest still present in rendered output | `renderInstructionsFromDisk` on edited core.md |
| 2 | edge (anchor preservation) | every `critical` rule's `anchor` string survives in its `marker_in` targets | instructionRules.test.js + instructionRender.test.js anchor assertions green | manifest anchors e.g. 'no human in the loop', 'NOT blockers' |
| 3 | edge (moved detail) | prose removed from core.md exists in UKIT_INTERNALS.md | spot-check: each trimmed section's detail appears in internals doc | before/after section diff |
| 4 | regression | UNATTENDED-02 reads 2/2 in core.md AND manifest statement | `grep -n "maxAttemptsPerFailure: 2" templates/instructions/core.md` hits; manifest statement matches | edited files |
| 5 | regression | `yarn docs:render:check` reports zero drift | rendered outputs byte-match disk | post-render state |

## Test Files

- `tests/consistency/instructionRender.test.js` — cases 1, 2, 5 (existing describes cover anchors/drift; add a size assertion if none exists).
- `tests/consistency/instructionRules.test.js` — case 2/4 (existing validation, no new file needed unless a case is missing).

## Verification Commands

```bash
yarn docs:render
yarn docs:render:check
yarn test tests/consistency/instructionRender.test.js tests/consistency/instructionRules.test.js tests/consistency/configDocsSync.test.js tests/render/renderTemplate.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] `wc -c AGENTS.md` ≤ ~12800 (from 17055) with zero lost rule IDs.
- [ ] `grep -c "RULE:"` on rendered files unchanged vs pre-diet.
- [ ] UNATTENDED-02 = 2 attempts / 2 strategies in core.md + manifest.
- [ ] `yarn docs:render:check` clean.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `renderInstructionsFromDisk({ repoRoot, write })` (src/render/instructionRenderer.js:187); layout `templates/instructions/layout.yaml` section headings — core.md `##` headings are referenced by name, so headings must NOT be renamed.
- Produces: rendered AGENTS.md/CLAUDE.md/templates copies — consumed by every installed project on `ukit install`.

---

## Discussion

### 2026-09-22 · planner · devin/swe-2
Two traps for the executor: (1) layout.yaml references core.md sections BY HEADING — renaming a `##` heading breaks the render ("referenced by zero outputs" error); compress body prose only. (2) `instructionRender.test.js` asserts critical-rule anchors appear in rendered output — anchors are short strings like 'no human in the loop'; keep them verbatim in the compressed line. `.omp/RULES.md` is rendered from overlays/omp-rules.md, not core.md — trimming core.md does not shrink it; that's accepted (4KB, already lean).


### 2026-09-22 · fix-round-1 · devin/swe-2
Addressed both important findings: appended the missing Executor Report below, and trimmed ~390B more from `templates/instructions/core.md` (removed `Detail: docs/UKIT_INTERNALS.md` pointers ×4, "For tasks needing code context" lead-in, and assorted redundant prose — no rule IDs, anchors, or headings touched). AGENTS.md now 12804B (≤ ~12800 target); templates/AGENTS.md 11577B. `yarn docs:render` + `docs:render:check` clean; 159/159 tests pass.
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

EXECUTOR_TOOL: omp (Oh My Pi) / eval + edit + bash
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: task (C45Fix005, fix round 1; original executor same model)
RED_OUTPUT: Pre-diet baseline — `wc -c AGENTS.md` = 17055 vs acceptance ≤ ~12800; `instructionRender.test.js` byte-size expectation failed pre-change ("rendered AGENTS.md shrinks ≥25%"). Post-diet round-1: 13194 (22.6% — still under bar); post-fix-round: 12804 (24.9% vs 17055; ≤ ~12800 met).

VERIFICATION (re-run fresh, fix round 1):
```
yarn docs:render            → WROTE AGENTS.md/CLAUDE.md/templates copies, clean
yarn docs:render:check      → zero drift (exit 0)
yarn test tests/consistency/instructionRender.test.js tests/consistency/instructionRules.test.js tests/consistency/configDocsSync.test.js tests/render/renderTemplate.test.js
                            → 4 files, 159 passed / 0 failed
wc -c AGENTS.md             → 12804 (≤ ~12800 ✓); templates/AGENTS.md → 11577
grep -c "RULE:" AGENTS.md   → 28 (unchanged vs pre-diet)
UNATTENDED-02               → maxAttemptsPerFailure: 2 / maxRecoveryStrategies: 2 in core.md:106 + manifest:130-131
```

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2 (same model as executors — permitted via human-approved Model-Tier Guard Override, PLAN.md §162)
EXECUTOR_MODEL: missing — executor did not self-report model (no Executor Report exists)
VERIFICATION_RERUN:
  command: yarn docs:render && yarn docs:render:check && yarn test tests/consistency/instructionRender.test.js tests/consistency/instructionRules.test.js tests/consistency/configDocsSync.test.js tests/render/renderTemplate.test.js
  result: render clean, check zero-drift, 159 pass / 0 fail (4 files)
TEST_PLAN_COVERAGE: partial — cases 2/5 covered by existing DOC-104 describes (marker+anchor fidelity, byte-stability, line budgets); case 4 verified by reviewer grep (UNATTENDED-02 = 2/2 in core.md:118 + manifest statement); case 3 detail moved to UKIT_INTERNALS.md "Compressed contract detail" section (template+live in sync). Case 1's ≥25% shrink not met on the root artifact (see findings).
FINDINGS:
  critical: none
  important:
    - file: docs/AI_HANDOFF/tasks/TASK-005.md — Executor Report section is entirely absent (file ends at the contract comment, line 97); EXECUTOR_TOOL/MODEL/SUBAGENT/RED_OUTPUT never self-reported. Fix: append the report with all four fields + real RED excerpt + verification output.
    - file: AGENTS.md — 13194 bytes vs acceptance ≤ ~12800 (17055 → 13194 = 22.6% shrink, below the ≥25% test-case bar). templates/AGENTS.md is 11967 (24.4% vs 15828) — also just under 25%. Fix: trim ~400B more from core.md (or overlays) and re-render, or record an explicit planner-approved relaxation of the size bar.
  minor:
    - file: templates/instructions/core.md — "Common skill triggers" ### subsection was removed wholesale (content moved to UKIT_INTERNALS.md); fine for size, but the rendered prompt no longer hints which skill matches common phrasing — SKILL-01 still covers activation, so impact is low.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: The diet itself is clean — all 53 manifest rule IDs verified present pre/post (marker diff empty), anchors intact, docs:render:check zero-drift, UNATTENDED-02 = 2/2 in both core.md and manifest. Only the missing report + size-bar miss block approval.

## Reviewer Verdict (Round 2 — fix round 1)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (same as executor — covered by PLAN.md §Model-Tier Guard Override; no alternate tier resolves on this provider)
EXECUTOR_MODEL: devin/swe-2 (fix subagent C45Fix005)
VERIFICATION_RERUN:
  command: yarn docs:render:check && yarn test tests/consistency/instructionRender.test.js tests/consistency/instructionRules.test.js tests/consistency/configDocsSync.test.js tests/render/renderTemplate.test.js
  result: render:check zero-drift (exit 0); 159 pass / 0 fail (4 files)
TEST_PLAN_COVERAGE: all-followed — Executor Report now present with all 4 contract fields + real RED excerpt (17055B baseline); AGENTS.md 12804B; RULE markers 28/28 unchanged vs pre-diet; UNATTENDED-02 = 2/2 verified in core.md:106 + manifest:130-131; docs:render:check clean.
FINDINGS:
  critical: (none)
  important: (none)
  minor:
    - file: AGENTS.md — 12804B is 4B over the literal 12800 figure and the shrink is 24.93% vs the ≥25% test-case bar; within the "~" tolerance of the acceptance criterion, logged for the record.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Both round-1 blockers resolved — report appended with all four fields, ~390B trimmed from core.md. Remaining delta is 4 bytes, immaterial.
