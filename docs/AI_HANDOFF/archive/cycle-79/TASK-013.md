# TASK-013 — instructionRenderer: fence-aware scan + lenient overlay rules (C79-17)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-017
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`parseSections`'s `/^## /gm` matches headings inside fenced code blocks, and hard `throw`s on duplicate `## ` headings, unreferenced `## ` sections, and leftover `{{var}}` tokens brick `ukit install`/`docs:render` when a USER overlay (repo.md) is imperfect. Make heading detection fence-aware; downgrade user-input strictness to `console.warn` + sane continuation (keep-first / include / verbatim).

## Target Files

- `src/render/instructionRenderer.js:22,31-58` — `parseSections`: strip/ignore `## ` matches inside fenced code blocks (``` and ~~~ fences; track fence state per line); duplicate heading → `console.warn` + keep FIRST occurrence (no throw).
- `src/render/instructionRenderer.js:158-165` — unreferenced `## ` section in an overlay source → `console.warn` + keep section (no throw). Shipped-source strictness intent preserved via warnings (not silence).
- `src/render/instructionRenderer.js` — leftover `{{var}}` token check (LEFTOVER_TOKEN_RE site) → `console.warn` + emit verbatim (no throw). `template_project/instructions/layout.yaml` touched ONLY if a shipped source trips the new lenient path — check first, prefer no change.

## Progress

- 2026-09-25T23:21:46+07:00 · milestone: fence-aware scan + lenient overlays · last-green: 32/32 instructionRender + 52/52 related suites (contextDocsParity, diagnosticsRender, renderTemplate) + docs:render:check clean · files: src/render/instructionRenderer.js, tests/consistency/instructionRender.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | clean sources + layout render | identical output to today (byte-parity on shipped docs) | shipped template sources |
| 2 | regression | `## ` line inside ``` fenced block in overlay | NOT a section boundary; render succeeds | overlay text with fenced code containing `## Example` |
| 3 | regression | duplicate `## ` heading in user overlay | warn + keep first; render completes; no throw | overlay with two `## Notes` |
| 4 | regression | `{{undefinedVar}}` left after substitution | warn + token emitted verbatim; no throw | overlay with unknown var |
| 5 | edge (deep fence) | `~~~` fenced block + `## ` inside | same fence-awareness for tilde fences | tilde-fenced fixture |
| 6 | edge (unreferenced section) | overlay section no layout output references | warn + section retained in source map; render completes | extra `## Extra` heading |

## Test Files

- `tests/consistency/instructionRender.test.js` — all cases (file exists).

## Verification Commands

```bash
yarn vitest run tests/consistency/instructionRender.test.js && yarn docs:render:check
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Fenced `## ` never splits a section.
- [ ] Duplicate/unreferenced/`{{var}}` produce warnings, not install-bricking throws.
- [ ] `yarn docs:render:check` clean (shipped docs byte-identical).
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `SECTION_HEADING_RE`, `PREAMBLE_KEY`, `SOURCE_FILES` map (:175-181) — unchanged shape.
- Produces: `parseSections(markdown)` → Map, no longer throws on fenced/duplicate headings; `renderAll`/`renderInstructionsFromDisk` return Map<target,content> as today.

---

(chưa có comment)

- Executor note (TASK-013): spec FR-017(c) keeps the strict zero-reference throw for shipped sources — leniency is keyed on the `overlay:` source-name prefix, so `core` still throws and the shipped layout contract is unchanged. Duplicate-heading "keep FIRST" is implemented as dedupe-then-slice: the duplicate `## ` line and its body stay inside the first section's verbatim body, so no user bytes are dropped. `layout.yaml` untouched — shipped sources have no `## ` inside fences (checked).

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec013-2 (feature-implementer)
SUMMARY: parseSections now scans headings line-by-line with CommonMark fence state (``` and ~~~, ≤3-space indent, same-char ≥len closer) so `## ` inside code blocks is never a boundary; duplicate headings warn + keep-first (dedupe-then-slice, no bytes dropped). Zero-reference check throws only for shipped sources — `overlay:*` warns + keeps. Leftover `{{var}}` after resolve_vars warns + emits verbatim.
TEST_PLAN_FOLLOWED: task §Test Cases — all 6 cases implemented (happy byte-parity is the DOC-102/shrink suite; fenced ``` + ~~~, duplicate, leftover var, unreferenced overlay covered by new tests plus fence-char-tracking and post-fence-split edge tests)
FILES_CHANGED:
  - src/render/instructionRenderer.js: SECTION_HEADING_RE → FENCE_OPEN_RE/FENCE_CLOSE_RES; parseSections rewritten as fence-aware line scan + dedupe keep-first; renderOutput leftover-token throw → console.warn; renderAll zero-reference throw scoped to non-overlay sources (overlay:* → warn); doc comments updated
  - tests/consistency/instructionRender.test.js: strictness block updated to FR-017 lenient contract (core still throws); new describe 'fence-aware scan + lenient overlays (TASK-013)' with 6 tests
TESTS_ADDED:
  - tests/consistency/instructionRender.test.js: parseSections warns and keeps FIRST on duplicate ## heading; resolve_vars leftover {{ }} warns + verbatim; `## ` inside ``` and ~~~ fences not a boundary; headings after closed fence still split; tilde does not close backtick fence; unreferenced overlay section warns + retained; duplicate overlay heading warns + renders
RED_OUTPUT: |
  11 failed pre-implementation, including:
  - parseSections warns and keeps FIRST on duplicate → Error: duplicate ## heading in source: Skills
  - `## ` inside ``` fence → Error: source 'overlay:repo': ## section 'Example' referenced by zero outputs
  - leftover {{project.name}} → Error: unresolved template variable '{{project.name}}'
  (3 further failures were environmental: gitignored generated root CLAUDE.md/AGENTS.md absent in fresh worktree; fixed by `yarn docs:render`)
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/consistency/instructionRender.test.js && yarn docs:render:check
  result: 32/32 pass; docs:render:check clean (byte-identical, exit 0)
  output_excerpt: |
    ✓ tests/consistency/instructionRender.test.js (32 tests) 163ms
     Test Files  1 passed (1)
          Tests  32 passed (32)
    $ node scripts/docs/render-instructions.mjs --check
    Done in 0.21s.
  regression: tests/consistency/contextDocsParity.test.js + tests/audit/diagnosticsRender.test.js + tests/render/renderTemplate.test.js → 52/52 pass
ISSUES: none — layout.yaml untouched (no shipped source trips the lenient path)
HANDOFF_TO_REVIEWER: yes — handoff.reviewer flow per orchestrator
NEXT: ready for review
MILESTONE_COMMIT: 7863c6df (handoff/task-013, worktree-only)

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (same-model host — human-approved override per PLAN.md)
EXECUTOR_MODEL: devin/swe-2 (omp:Exec013-2 feature-implementer)
PANEL_MEMBER: solo (panel degenerated — single-model host, override in effect)
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/consistency/instructionRender.test.js && yarn docs:render:check
  result: 32/32 pass; docs:render:check clean (byte-identical). Related suites re-run: contextDocsParity + diagnosticsRender + renderTemplate 52/52 pass.
TEST_PLAN_COVERAGE: all-followed — 6/6 cases implemented (happy byte-parity via DOC-102; fenced ``` + ~~~; duplicate; leftover var; unreferenced overlay) plus 2 extra fence edge tests (closed-fence splits, tilde≠backtick closer). RED_OUTPUT contains real pre-implementation assertion/throw output.
FINDINGS:
  critical: none
  important: none
  minor:
    - src/render/instructionRenderer.js:204 — zero-reference leniency keys on `overlay:` prefix, so shipped overlays (overlay:claude/agents/omp-rules) now warn instead of throw on unreferenced sections; byte-parity check still catches real drift, acceptable per task-file wording ("in an overlay source"), but the shipped-source guardrail is weakened — harden later if FR-017(c) intended user overlays only.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Model isolation check overridden per PLAN.md (single-model host). Duplicate keep-first preserves bytes verbatim inside the first section — no user content dropped; fence scan is byte-offset accurate incl. unclosed fences.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
