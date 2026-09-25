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

## Discussion

(chưa có comment)
