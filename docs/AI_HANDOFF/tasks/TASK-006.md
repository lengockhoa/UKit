# TASK-006 — DOC-103: migrate parity tests to semantic/generated checks

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (wave 3)
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-008, FR-009, §11 (semantic parity + mutations rows)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Replace `tests/consistency/contextDocsParity.test.js` byte-identity section comparison with semantic checks driven by the renderer + rule IDs: generated-file equality, per-artifact rule coverage, overlay allowlists, forbidden repo-only content — plus mutation tests proving missing/duplicate critical rules fail for the intended reason.

## Target Files

- `tests/consistency/contextDocsParity.test.js` — REWRITE per SPEC FR-008: (a) `checkRenderedInstructions({repoRoot})` returns `[]` (rendered == disk); (b) for every rendered artifact, every rule ID whose `marker_in` includes that artifact occurs exactly once inside `<!-- RULE… -->` markers (in-memory render from `renderInstructionsFromDisk({write:false})` — not just disk bytes); (c) AGENTS-only sections = exactly the heading set of `templates/instructions/overlays/agents.md` and CLAUDE-only = heading set of `overlays/claude.md` (assert the overlay sets match today's `{Session Start — OpenCode, Project Owner Instructions — Codex and OpenCode}` / `{}` and that rendered AGENTS contains them while rendered CLAUDE does not); (d) forbidden repo-only content: `Release Policy` absent from both rendered template outputs; (e) KEEP the still-valid describes: version interpolation (`## UKit v{{ukit.version}} Shared Runtime`, no literal version), manifest `variables` parity between `root-claude-md`/`root-agents-md`, AGENTS owner-instructions verbatim `SPEC_SECTION` block. REMOVE: per-section byte-identity loop + `CLAUDE_ONLY`/`AGENTS_ONLY` allowlist objects (superseded by overlay-source checks).
- `tests/consistency/instructionRender.test.js` — APPEND mutation describe per SPEC FR-009: (i) delete one critical marker from in-memory rendered `templates/AGENTS.md` → coverage report names that ID missing; (ii) duplicate a marker → report names it duplicate; (iii) drop a section reference from layout → `renderAll` unreferenced-section error; (iv) insert `## Release Policy` text into a template output spec → forbidden-content check fails. (Helpers for (i)/(ii) may live in the test file — e.g. a `ruleCoverage(content)` local function counting marker occurrences per ID.)

Explicitly NOT touched: `templates/**`, `src/**`, `manifests/**`, `docs/**` — this task is tests-only.

## Progress

(append milestone entries per RULES.md)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `rendered artifacts byte-equal disk and every applicable rule ID occurs exactly once per artifact` | coverage map has zero missing/duplicate across all five rendered targets | committed generated state |
| 2 | happy | `overlay allowlists exactly define host-only sections` | rendered AGENTS has the two overlay sections; rendered CLAUDE lacks them; overlay heading sets match constants | committed sources |
| 3 | edge — missing rule | `coverage checker flags a deleted critical marker` | removing `<!-- RULE: EXEC-01 -->` from in-memory AGENTS → report lists `EXEC-01` missing | synthetic mutation of rendered string |
| 4 | edge — duplicate rule | `coverage checker flags a duplicated marker` | appending a second `<!-- RULE: IDX-02 -->` → report lists `IDX-02` duplicate | synthetic mutation |
| 5 | edge — dropped section | `layout missing a core heading → renderAll throws` | error names the dropped heading | synthetic layout object |
| 6 | edge — repo leak | `Release Policy inside a template output → forbidden-content check fails` | synthetic template output containing the heading is rejected | synthetic mutation |

## Test Files

- `tests/consistency/contextDocsParity.test.js` — rewritten.
- `tests/consistency/instructionRender.test.js` — mutation describe appended.

## Verification Commands

```bash
yarn test tests/consistency/contextDocsParity.test.js tests/consistency/instructionRender.test.js
yarn test tests/consistency/instructionRules.test.js tests/consistency/ompContextLayer.test.js tests/consistency/staleVersionProse.test.js
node scripts/docs/render-instructions.mjs --check
grep -c "byte-identical\|CLAUDE_ONLY\|AGENTS_ONLY" tests/consistency/contextDocsParity.test.js || true
```

## Acceptance Criteria

- [ ] All §Test Cases PASS; old byte-identity machinery gone (`grep` returns 0 hits for `CLAUDE_ONLY`/`AGENTS_ONLY` — note: a comment explaining the overlay-source replacement is fine).
- [ ] Kept describes (version interpolation, variables parity, owner-instructions verbatim) still present and green.
- [ ] Each mutation test demonstrably fails for the INTENDED reason (assert on the report/error content, not just "throws").
- [ ] `--check` still exits 0.
- [ ] No regression; full `yarn test` at wave boundary.

## Dependencies

- TASK-005 (renderer + generated outputs + `instructionRender.test.js` must exist — this task rewrites parity on top of them).

## Interfaces

- Consumes: `renderInstructionsFromDisk({repoRoot, write:false})`, `checkRenderedInstructions({repoRoot})`, `parseSections` from `src/render/instructionRenderer.js`; `manifests/instructionRules.yaml` `rules[].id`/`marker_in`/`kind`; overlay files under `templates/instructions/overlays/`.
- Produces: semantic parity contract — the safety net TASK-007 relies on (critical-rule coverage + drift detection must be green BEFORE `core.md` is shrunk).

---

## Discussion

(chưa có comment)

---
