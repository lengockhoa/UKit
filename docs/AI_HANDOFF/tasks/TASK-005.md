# TASK-005 — System-prompt diet + retry rule + re-render

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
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

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
