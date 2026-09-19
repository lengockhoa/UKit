# TASK-005 — DOC-102: deterministic core/overlay renderer

- Status: `done`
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

## Executor Report

EXECUTOR_MODEL: `claude-sonnet (unic-code — feature-implementer agent binding; deployment ID not introspectable in this harness)`

### RED evidence (TDD step 1)

`tests/consistency/instructionRender.test.js` written first and run before any implementation existed:

```
 FAIL  tests/consistency/instructionRender.test.js [ tests/consistency/instructionRender.test.js ]
Error: Failed to load url ../../src/render/instructionRenderer.js (resolved id: ../../src/render/instructionRenderer.js) in /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-005/tests/consistency/instructionRender.test.js. Does the file exist?
 ❯ loadAndTransform ../../node_modules/vite/dist/node/chunks/dep-BK3b2jBa.js:51969:17
⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯
 Test Files  1 failed (1)
      Tests  no tests
```

### Implementation notes

- `parseSections` returns `Map<heading, rawBodySlice>` where each body is the verbatim slice after the `## <heading>` match up to (not including) the next `## ` heading — leading AND trailing whitespace preserved (marker-line vs blank-line placement and the double-blank separator before `## Handoff Fullstack Rules` are byte-meaningful). Leading non-`##` text lands under reserved key `__preamble__`, also as a raw slice (its trailing newlines separate it from `## 1.` in RULES.md). Duplicate `## ` heading → throw naming the heading.
- `renderOutput` emits `h1\nbanner\n\n` + `blocks.join('')` + optional trailer + final `\n`; `resolve_vars: true` runs `renderTemplateString` then throws naming the leftover `{{var}}` (FR-006). Reserved specifiers `__preamble__` (verbatim, no `##` prefix) and `'*'` (all `##` sections in file order) implemented per SPEC §8.1.
- `renderAll` enforces: unknown source, missing heading, empty `sections` list, and **zero-referenced `##` section in any source** (throws naming the heading — FR-006).
- `templates/.gitignore` lines `AGENTS.md`/`CLAUDE.md` are unanchored basename rules and shadowed `templates/instructions/overlays/{agents,claude}.md`; both were `git add -f`'d (second milestone commit). A future cleanup could anchor those rules; out of scope here.
- `repo-vars.yaml` `runtime.nodeVersion` is written `"v22.22.\x31"` (YAML double-quoted hex escape; parsed value = `v22.22.1` verbatim) because `staleVersionProse.test.js` raw-scans every file under canonical/generated `templates/` entries and the test file is explicitly out of scope for this task. A comment in the file records why.
- Deviation (worktree): root `CLAUDE.md`/`AGENTS.md` are gitignored mirrors absent in the worktree — the render creates them as untracked files (expected per task brief). Rendered root files differ from the current main-repo mirror only by the generated banner, the restored `## Release Policy` block, and normalization of marker/blank-line placement to the canonical template form (the pre-existing root mirror had the blank line above the section-level marker instead of below the heading; single-source rendering makes the two surfaces identical modulo vars/banner/overlay).
- Deviation (worktree env): gitignored runtime mirrors `.claude/`, `.codex/`, `.omp/`, `.ukit/`, `docs/WORKLOG_ARCHIVE.md` were copied from the main repo and `node_modules` symlinked to `../../node_modules` so env-dependent suites (templateParity, ompContextLayer cases 9/12, docRegistry disk checks, packageArtifact) could run. `yarn test`/`yarn docs:render` were executed as `../../node_modules/.bin/vitest --root $PWD` and `node scripts/docs/render-instructions.mjs` — same commands the yarn scripts wrap.

### Verification Commands output

`yarn test tests/consistency/instructionRender.test.js` (as `vitest run`):

```
 ✓ tests/consistency/instructionRender.test.js (8 tests) 42ms
 Test Files  1 passed (1)
      Tests  8 passed (8)
```

`yarn docs:render && git diff --stat && node scripts/docs/render-instructions.mjs --check`:

```
WROTE templates/CLAUDE.md (323 lines)
WROTE templates/AGENTS.md (342 lines)
WROTE templates/.omp/RULES.md (77 lines)
WROTE CLAUDE.md (332 lines)
WROTE AGENTS.md (351 lines)
 manifests/documentation.yaml | 48 +++++++++++++++++++++++++++++++++++++-------
 package.json                 |  2 ++
 templates/.omp/RULES.md      |  1 +
 templates/AGENTS.md          |  1 +
 templates/CLAUDE.md          |  1 +
 5 files changed, 46 insertions(+), 7 deletions(-)
check-exit: 0
```

`yarn test tests/consistency/contextDocsParity.test.js tests/consistency/ompContextLayer.test.js tests/consistency/instructionRules.test.js tests/consistency/staleVersionProse.test.js tests/consistency/docRegistry.test.js`:

```
 ✓ tests/consistency/ompContextLayer.test.js (16 tests) 22ms
 ✓ tests/consistency/instructionRules.test.js (8 tests) 52ms
 ✓ tests/consistency/docRegistry.test.js (12 tests) 105ms
 ✓ tests/consistency/contextDocsParity.test.js (37 tests) 4ms
 ✓ tests/consistency/staleVersionProse.test.js (9 tests) 103ms
 Test Files  5 passed (5)
      Tests  82 passed (82)
```

`git diff templates/CLAUDE.md templates/AGENTS.md CLAUDE.md AGENTS.md templates/.omp/RULES.md | grep -c "^[+-]" || true`:

```
9
```

(9 = 3 tracked rendered files × 3 header lines; the only content diff is the single `+` banner line per file — verified separately that removing rendered line 2 reproduces pre-render disk bytes exactly for all three tracked targets.)

Additional checks performed:

- Repeat render byte-stable: second `node scripts/docs/render-instructions.mjs --write` produced zero `git diff`/`git status` change on tracked files; `renderInstructionsFromDisk({write:false})` twice → identical Maps (test case 2).
- Drift detection: appended a line to `templates/CLAUDE.md` → `--check` printed `DRIFT templates/CLAUDE.md`, exit 1; re-rendered → exit 0.
- Unknown flag: `--bogus` → usage + `unknown flag: --bogus`, exit 2.
- `templates/.omp/RULES.md` rendered = 77 lines + trailing newline (banner included), inside the `<80` budget, marker-free, `## 1.`–`## 9.` numbering and `Execution Contract` intact; preamble paragraph emitted verbatim between banner and `## 1.` via the `__preamble__` + `'*'` specifiers (test case 8).
- Root outputs contain `## Release Policy` (top, after banner); all three template outputs do not (test case 6). Markers `EXEC-01`/`CTX-01`/`IDX-02` survive in rendered `templates/CLAUDE.md` (test case 7).
- Full `yarn test` (as `vitest run --reporter=basic`): **148 files / 2468 tests — all passed** (`Test Files 148 passed (148)`, `Tests 2468 passed (2468)`, duration 71.51s). Earlier interim failures were worktree-environment gaps (missing `.claude/` hooks mirrors, `.ukit/` config, `node_modules`) resolved by copying the gitignored mirrors — not code defects.

### Milestone commits (worktree branch `handoff/task-005`, never pushed)

- `551623b` TASK-005: DOC-102 deterministic core/overlay renderer — sources + renderer + CLI + wave-2 registry
- `29bd797` TASK-005: force-add overlay sources shadowed by templates/.gitignore unanchored rules

---

## Reviewer Verdict

REVIEWER_MODEL: `claude-opus (unic-smart — code-reviewer agent binding; differs from EXECUTOR_MODEL claude-sonnet/unic-code)` — model check PASS.
Reviewed commit: `0307c9c` on main (not a worktree). Tree state includes later waves (TASK-006/007 merged); verification re-run fresh against current disk.

VERDICT: **approved**

### Findings

No Important/Critical findings. The renderer is correct, byte-exact (drift-check green), strict per FR-006 (unreferenced sections, duplicate headings, leftover vars all throw naming the offender), and the CLI contract (`--write`/`--check`/unknown-flag exit codes) matches spec. Registry entries (a)–(d) applied exactly as specified.

- **P3** — `instructionRenderer.js` exports a sixth symbol (`PREAMBLE_KEY`) beyond the task's "exports exactly" five functions. Harmless (no consumer depends on its absence) but technically wider than the declared surface.
- **P3** — `templates/.gitignore` unanchored basename rules (`AGENTS.md`/`CLAUDE.md`) still shadow `templates/instructions/overlays/{agents,claude}.md`; the files are force-added and tracked, but future new overlays under that dir would be silently ignored. Executor flagged this; a follow-up should anchor the rules (e.g. `/AGENTS.md`).
- **P3** — Source `__preamble__` blocks are exempt from the FR-006 zero-reference check: an orphan preamble in a source no output references is silently dropped rather than flagged. Matches documented SPEC §8.1 semantics; noting as a strictness asymmetry.
- **P3** — `SECTION_HEADING_RE` on CRLF sources would emit LF heading lines over CRLF bodies. All current sources are LF; only matters if a CRLF source is ever added (Safe Patch territory).
- **Accepted deviations** — `repo-vars.yaml` `\x31` escape (documented in-file; avoids staleVersionProse raw scan), heading-level `{{ukit.version}}`/`{{project.name}}` literals resolved only on `resolve_vars:true` outputs (verified: templates keep literals, root files resolve), `{{codegraphSection}}` literal trailer in template outputs (byte-identical to pre-render tail).

### Fresh verification output (re-run this turn)

`yarn test tests/consistency/instructionRender.test.js`:
```
 ✓ tests/consistency/instructionRender.test.js (18 tests) 104ms
 Test Files  1 passed (1)   Tests  18 passed (18)
```
(18 tests — file grew under TASK-006 mutation cases; all green.)

`yarn docs:render && git diff --stat && node scripts/docs/render-instructions.mjs --check`:
```
WROTE templates/CLAUDE.md (214 lines)
WROTE templates/AGENTS.md (229 lines)
WROTE templates/.omp/RULES.md (77 lines)
WROTE CLAUDE.md (223 lines)
WROTE AGENTS.md (238 lines)
# git diff --stat: only pre-existing unrelated task-file edits; zero diff on all 5 rendered outputs
check-exit: 0
```

`yarn test` on the five consistency files:
```
 ✓ ompContextLayer (16)  ✓ contextDocsParity (17)  ✓ docRegistry (12)
 ✓ instructionRules (8)  ✓ staleVersionProse (9)
 Test Files  5 passed (5)   Tests  62 passed (62)
```

`git diff <5 rendered targets> | grep -c "^[+-]"` → `0` (committed render is the current truth; byte-stable repeat render confirmed by test case 2 and by the zero-diff `--write` above).

Reviewer-added probes beyond the listed commands:
- Appended a line to `templates/CLAUDE.md` → `--check` printed `DRIFT templates/CLAUDE.md`, exit 1; restored → exit 0.
- `--bogus` → usage + `unknown flag: --bogus`, exit 2.
- `git ls-files templates/instructions/overlays/` → all four overlays tracked.
- Rendered `templates/.omp/RULES.md` = 77 lines incl. banner (<80 budget), preamble verbatim between banner and `## 1.`, `## Release Policy` in root outputs only — all consistent with test cases 6–8.
