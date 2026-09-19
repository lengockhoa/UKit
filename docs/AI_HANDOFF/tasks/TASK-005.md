# TASK-005 — DOC-102: deterministic core/overlay renderer

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (wave 2)
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-004, FR-005, FR-006, FR-007, FR-012 (wave-2 list), §7.4 (banner), §7.5 (layout.yaml), §8.1/§8.2 (API+CLI), §9.1, §9.5, §11 (renderer row)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Extract the five rendered outputs' content into `templates/instructions/` sources (canonical `core.md` + per-host overlays + `layout.yaml` + `repo-vars.yaml`), implement `src/render/instructionRenderer.js` + `scripts/docs/render-instructions.mjs`, and prove the first committed render reproduces current bytes (modulo the generated banner and the restored repo Release Policy) — repeat render produces no diff. This task also lands the wave-2 `manifests/documentation.yaml` entries so `docRegistry.test.js` coverage stays green at the wave boundary (see below).

## Target Files

- `src/render/instructionRenderer.js` — NEW; ESM; exports exactly: `parseSections(markdown)`, `renderOutput(outputSpec, sources, vars)`, `renderAll(layout, sourceTexts, varsByResolve)`, `renderInstructionsFromDisk({repoRoot, write=true})`, `checkRenderedInstructions({repoRoot})` — signatures/semantics per SPEC §8.1 (including `parseSections` reserved `__preamble__` key and `renderOutput` reserved specifiers `__preamble__`/`'*'`); imports `renderTemplateString` from `./renderTemplate.js`; `yaml` for layout/repo-vars.
- `scripts/docs/render-instructions.mjs` — NEW CLI: `--write` (default) prints `WROTE <path> (<n> lines)`; `--check` prints `DRIFT <path>` per mismatch and exits 1; unknown flag exits 2 with usage.
- `package.json` — add scripts `"docs:render": "node scripts/docs/render-instructions.mjs --write"` and `"docs:render:check": "node scripts/docs/render-instructions.mjs --check"`.
- `templates/instructions/core.md` — NEW; all current shared `## ` sections of `templates/CLAUDE.md` verbatim (markers from TASK-003 already inline), in current order, no H1.
- `templates/instructions/overlays/agents.md` — NEW; the two AGENTS-only sections verbatim (`Session Start — OpenCode`, `Project Owner Instructions — Codex and OpenCode`).
- `templates/instructions/overlays/claude.md` — NEW; comment-only file (no Claude-only sections today) so the allowlist mechanism is exercised.
- `templates/instructions/overlays/omp-rules.md` — NEW; full `templates/.omp/RULES.md` body after the H1 — the 4-line unnumbered preamble paragraph ("omp re-attaches this file…", current lines 3–6) first, then the `## N.` sections verbatim, numbering preserved. The preamble lands under `parseSections`' reserved `__preamble__` key (SPEC §8.1).
- `templates/instructions/overlays/repo.md` — NEW; exactly one section `## Release Policy (mandatory — never replace)` with the verbatim text from SPEC §9.5.
- `templates/instructions/layout.yaml` — NEW per SPEC §7.5 schema; five outputs (the two templates + `.omp/RULES.md` + root `CLAUDE.md`/`AGENTS.md`); section lists enumerate every core heading in current file order. `sections` is never empty/omitted: the `.omp/RULES.md` output lists `{from: overlay:omp-rules, heading: __preamble__}` then `{from: overlay:omp-rules, heading: '*'}` (reserved specifiers per SPEC §8.1 — preamble emitted verbatim, `*` = all `##` sections in file order).
- `templates/instructions/repo-vars.yaml` — NEW; concrete values matching current root files (`project.name: @ngockhoale/ukit`, `project.root` absolute path, `project.stack: core`, `stack.*: false`, `runtime.packageManager: yarn`, `runtime.os: darwin`, `runtime.nodeVersion: v22.22.1`, `providers.unic: true`, `codegraphSection: ''`).
- `templates/CLAUDE.md`, `templates/AGENTS.md`, `templates/.omp/RULES.md`, `CLAUDE.md`, `AGENTS.md` — REGENERATED output (banner added; root files gain `## Release Policy`; all other bytes identical to pre-render state).
- `tests/consistency/instructionRender.test.js` — NEW; cases below.
- `manifests/documentation.yaml` — wave-2 registry edits (SPEC FR-012 wave-2 list; REQUIRED for `docRegistry.test.js` coverage which walks every `.md` under `templates/`): (a) new `tpl-instructions` dir entry (`path: templates/instructions/`, `class: canonical`, `source_of_truth: templates/instructions/`); (b) new `tpl-instructions-core` file entry (`path: templates/instructions/core.md`, `class: canonical`, `budget: {max_lines: 160, enforcement: warning}` — `warning` never fails the on-disk check, so the pre-shrink core is safe); (c) new `tpl-omp-rules` file entry (`path: templates/.omp/RULES.md`, `class: generated`, `source_of_truth: templates/instructions/overlays/omp-rules.md`, `validation` gains `test:tests/consistency/ompContextLayer.test.js`); (d) `tpl-claude-md`/`tpl-agents-md` → `class: generated`, `source_of_truth: templates/instructions/`, `validation` gains `test:tests/consistency/instructionRender.test.js`.

Explicitly NOT touched: `.omp/RULES.md` installed mirror (install-time derived, refreshed by install/parity as today), remaining `manifests/documentation.yaml` edits (TASK-007 owns `tpl-docs-ukit-internals` + root-file notes), any `tests/` file other than the new one, `docs/**`.

## Progress

(append milestone entries per RULES.md)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `checkRenderedInstructions returns [] against disk` | zero drift | committed render on disk |
| 2 | happy | `repeat render is byte-stable` | `renderInstructionsFromDisk({write:false})` run twice → identical Maps; and render output == disk bytes | committed state |
| 3 | edge — unreferenced section | `renderAll throws when a source ## section is referenced by zero outputs` | error names the heading | synthetic sources `{core: {Unused Section}}` + layout omitting it |
| 4 | edge — duplicate heading | `parseSections throws on duplicate ## heading` | error names the heading | synthetic markdown with two `## Skills` |
| 5 | edge — unresolved repo var | `repo output with leftover {{ }} throws` | error names the var | synthetic vars missing `project.name` on a `resolve_vars: true` output |
| 6 | edge — repo boundary | `Release Policy present in root outputs, absent from template outputs` | `CLAUDE.md`/`AGENTS.md` rendered contain `## Release Policy`; `templates/CLAUDE.md`/`templates/AGENTS.md` rendered do not | committed render |
| 7 | happy | `markers from TASK-003 survive rendering` | rendered `templates/CLAUDE.md` contains every `<!-- RULE… -->` marker declared `marker_in` for it (spot-check via manifest: e.g. `EXEC-01`, `CTX-01`, `IDX-02`) | committed render + manifest |
| 8 | happy | `RULES.md preamble block reproduced verbatim` | rendered `templates/.omp/RULES.md` contains the 4-line preamble text (`omp re-attaches this file` … `per-turn tax.`) between the banner and `## 1.`, emitted with no `##` prefix | committed render; covers the `__preamble__`/`'*'` reserved specifiers |

## Test Files

- `tests/consistency/instructionRender.test.js` — all cases above.

## Verification Commands

```bash
yarn test tests/consistency/instructionRender.test.js
yarn docs:render && git diff --stat && node scripts/docs/render-instructions.mjs --check
yarn test tests/consistency/contextDocsParity.test.js tests/consistency/ompContextLayer.test.js tests/consistency/instructionRules.test.js tests/consistency/staleVersionProse.test.js tests/consistency/docRegistry.test.js
git diff templates/CLAUDE.md templates/AGENTS.md CLAUDE.md AGENTS.md templates/.omp/RULES.md | grep -c "^[+-]" || true
```

## Acceptance Criteria

- [ ] All §Test Cases PASS. RED evidence: `instructionRender.test.js` fails before `templates/instructions/` exists.
- [ ] `yarn docs:render` twice → zero diff beyond the first write (`git status` clean after second run).
- [ ] `--check` exits 0 on committed state; deliberate edit to `templates/CLAUDE.md` → `--check` exits 1 naming it (verify manually, revert).
- [ ] First render diff is ONLY: banner lines + `## Release Policy` block in root files. Everything else byte-identical — including the RULES.md 4-line preamble via the `__preamble__` slot (verify with `git diff` excluding those).
- [ ] `contextDocsParity.test.js` (old byte-parity version, still in place this wave) stays green — rendered shared sections remain byte-identical across the two templates.
- [ ] `ompContextLayer.test.js` green (numbered `## N.` + `Execution Contract` preserved; rendered RULES.md = 78 lines incl. banner, inside the `<80` budget, marker-free).
- [ ] `docRegistry.test.js` green at wave-2 boundary — every new `templates/instructions/*.md` classified (`tpl-instructions`/`tpl-instructions-core`), `tpl-omp-rules` + generated-class flips applied.
- [ ] No regression in related suites; full `yarn test` at wave boundary.

## Dependencies

- TASK-003 (rule manifest + markers must exist — the renderer propagates markers and the manifest drives marker-survival assertions).

## Interfaces

- Consumes: `manifests/instructionRules.yaml` (read for marker spot-checks); `src/render/renderTemplate.js` `renderTemplateString(templateString, variables)` for `resolve_vars` outputs; `yaml` package (already a dependency).
- Produces: `renderInstructionsFromDisk({repoRoot, write}) → Promise<Map<string,string>>`, `checkRenderedInstructions({repoRoot}) → Promise<string[]>` — consumed by `instructionRender.test.js`, the rewritten `contextDocsParity.test.js` (TASK-006), and TASK-007 shrink verification; `templates/instructions/` source family consumed by every subsequent contract edit (post-DOC-102, hand-editing generated outputs is forbidden); `yarn docs:render` / `yarn docs:render:check` maintainer scripts; registry entries `tpl-instructions`, `tpl-instructions-core`, `tpl-omp-rules` + generated-class flips on `tpl-claude-md`/`tpl-agents-md`.

---

## Discussion

(chưa có comment)

---
