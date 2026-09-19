# PLAN — Cycle C25: documentation roadmap P1 slice (DOC-101..107)

## 1. Intent

Implement the roadmap §9 P1 rows DOC-101..107: assign rule IDs to critical root-contract behavior, build the deterministic core/overlay renderer for the five rendered contract files, migrate parity tests from byte-identity to semantic rule checks, shrink the root contracts ≥25% under that safety net, and complete three independent docs cleanups (WORKLOG rotation + MEMORY cleanup, PI_SPEC archive, README user-first refactor). Per the roadmap: evidence/ordering protects multi-agent behavior — markers before renderer, renderer before semantic tests, semantic tests before shrink.

Autonomy answers (single ask window — none needed; goal and slice are explicit): slice = DOC-101..107 exactly as listed; ordering = dependency-driven below; release/publish = orchestrator at cycle end per repo release policy.

## 2. Scope

In scope: `manifests/instructionRules.yaml`, `templates/instructions/**`, `src/render/instructionRenderer.js`, `scripts/docs/render-instructions.mjs`, `package.json` (scripts), `manifests/platform.full.yaml` (one item), `manifests/documentation.yaml` (entries), the six contract files (five rendered + the install-derived `.omp/RULES.md`), `tests/consistency/{instructionRules,instructionRender,liveStateDocs,docArchiveLinks,rootReadme}.test.js`, `tests/consistency/contextDocsParity.test.js`, `tests/fixtures/doc-benchmark/tasks/*.yaml`, `docs/{WORKLOG,MEMORY,CONTEXT_BUDGET,PROJECT_IMPORTANT_SPEC}.md`, `docs/archive/specs/`, `README.md`, `docs/_baseline/root-instruction-lines.txt`, comment-only edits in `src/core/{projectImportant,uninstall}.js` + `tests/{hooks/projectImportantHook,core/uninstall}.test.js`.

Out of scope: everything in SPEC §3 (DOC-2xx+, live host benchmarks, installer behavior, new `ukit` commands, STATUS.md/CODE_MAP/PROJECT.md, release mechanics).

**Same-wave file-conflict rule:** wave-1 tasks must not share target files. `manifests/documentation.yaml` edits for the whole wave are batched into TASK-002 (including DOC-106's `notes`/`archive_policy` touch-up); TASK-004 makes no registry edit. `docs/WORKLOG.md` is TASK-001 only; TASK-004 must not touch it. TASK-004 owns BOTH archive indexes: the new `docs/archive/specs/README.md` AND a `specs/` bullet added to the existing `docs/archive/README.md`.

**Wave-2 registry coverage rule:** `docRegistry.test.js` walks every `.md` under `templates/` — TASK-005 must add the `tpl-instructions` + `tpl-instructions-core` + `tpl-omp-rules` entries and the `tpl-claude-md`/`tpl-agents-md` `generated`-class flips in the same wave it creates `templates/instructions/*.md` (SPEC FR-012 wave-2 list). TASK-007 keeps only the wave-4 entries (`tpl-docs-ukit-internals`, root-file notes).

## 3. Approach

Task ↔ DOC mapping is 1:1. Dependency DAG and wave layout:

| Wave | Tasks | DOC | Why |
|------|-------|-----|-----|
| 1 | TASK-001 (DOC-105), TASK-002 (DOC-107), TASK-003 (DOC-101), TASK-004 (DOC-106) | 105,107,101,106 | Independent file sets; wave-1 registry edits batched into TASK-002; all four verifiable in parallel |
| 2 | TASK-005 (DOC-102) | 102 | Depends on TASK-003 markers/manifest; wave-2 `documentation.yaml` entries land here (registry-coverage rule above) |
| 3 | TASK-006 (DOC-103) | 103 | Depends on TASK-005 renderer + rendered outputs |
| 4 | TASK-007 (DOC-104) | 104 | Last, alone — riskiest; semantic net (TASK-006) must exist before shrink |

Rationale: DOC-101 sits in wave 1 (not wave 2) because its files (manifest + markers + fixtures + new test) do not overlap the docs cleanups, and it shortens the critical path by one wave.

## 4. Test Plan (TDD)

Per-task test plans live in each `tasks/TASK-*.md` (each has ≥1 happy + ≥2 edge cases of different kinds). Cross-task TDD notes:

- TASK-003: write `instructionRules.test.js` RED first against a missing manifest, then add manifest + markers + fixture keys → GREEN.
- TASK-005: RED `instructionRender.test.js` (no sources yet) → implement renderer + sources → first render must reproduce current bytes (modulo banner + Release Policy) → GREEN.
- TASK-006: rewrite `contextDocsParity.test.js` — mutation tests are RED-by-design checks on synthetic inputs (pure functions), so they are authored with the semantic checks in one pass; verify the OLD byte-parity assertions are gone.
- TASK-007: extend `instructionRender.test.js` with budget/anchor assertions → RED against the current fat core → shrink `core.md` → `yarn docs:render` → GREEN.
- Wave-boundary regression net: full `yarn test` at the end of every wave (RULES.md §Test selection).

## 5. Verification

- `yarn test` — full suite at each wave boundary (4×).
- `yarn test tests/consistency/instructionRules.test.js` etc. — per-task narrowed lanes as listed in each task's Verification Commands.
- `node scripts/docs/render-instructions.mjs --check` — zero drift after wave 2 and wave 4.
- `yarn docs:render && git diff --stat` — second render produces no diff (DOC-102 acceptance).
- `wc -l templates/CLAUDE.md templates/AGENTS.md templates/.omp/RULES.md docs/WORKLOG.md docs/MEMORY.md docs/PROJECT_IMPORTANT_SPEC.md README.md` — budget evidence (216/229/<80/≤600-target-500/200/120/no-stale-literals).
- `grep -c 'v[0-9]' README.md`-style stale-literal scan via the new rootReadme test.
- `yarn test:artifact` at cycle end — new `templates/docs/UKIT_INTERNALS.md` + `templates/instructions/` scanned refs must resolve.

## 6. Acceptance

- All 7 tasks `done` with fresh PASS evidence in Executor Reports; reviewer verdicts `approved`/`approved_minor`.
- Roadmap row acceptance evidence: BMK `required_rule_ids` map to catalog IDs (DOC-101); `--check` clean + repeat render no diff (DOC-102); missing/duplicate critical-rule mutations fail (DOC-103); rendered templates at/under the agreed ≤216/≤229 budgets (≈25% below baseline) with all critical anchors surviving (DOC-104); budgets met + durable facts preserved (DOC-105); summary + valid archive links (DOC-106); install path prominent + internals linked (DOC-107).
- `yarn test` green; `yarn test:artifact` green; `docRegistry.test.js` green after registry edits.
- Cycle-end docs sync: WORKLOG entry, STATUS.md refresh if warranted, archive `archive/cycle-25/`, RUN.md `Phase: done`.

## Planner Report

PLANNER_MODEL: claude-opus-4-8

## Plan Review Log

### Round 1

Verdict: **Issues Found** — 2 critical, 2 important, 4 minor.

1. **[CRITICAL] `.omp/RULES.md` marker/budget contradiction.** SPEC §7.2 tags 12 rules `+OMP`, but 7+ critical anchors are absent from `templates/.omp/RULES.md` (verified: `Act directly`, `concrete Edit/Write evidence`, `WAITING ON YOU`, `index is fresh`, `auto-activate the matching skill`, `PROJECT_IMPORTANT.md`, `BOM/no-BOM`). FR-001 requires the anchor as a literal substring in every `marker_in` file, so TASK-003 must inject new prose — yet SPEC §3 forbids shrinking/changing RULES.md content and FR-010 asserts it "stays ≤76". Adding a banner + ~12 marker lines to a 76-line file also breaks the `ompContextLayer.test.js` budget (`<80` lines, test line 71). Spec must resolve: inject anchor prose (un-spec'd content change), narrow the `+OMP`/`marker_in` set, or raise the test budget.
2. **[CRITICAL] Registry coverage gap at wave-2 boundary.** TASK-005 creates `templates/instructions/*.md` (~5 .md files) but the `tpl-instructions` registry entry is assigned to FR-012/TASK-007 (wave 4). `docRegistry.test.js` coverage test walks every `.md` under `templates/` (line 164-168) and no `templates/instructions/` dir entry exists → wave-2 `yarn test` boundary fails, violating G8/acceptance. Move the `tpl-instructions` + `tpl-instructions-core` entries into TASK-005.
3. **[IMPORTANT] Rendered-target count inconsistency.** FR-004 correctly lists 5 rendered outputs (`.omp/RULES.md` is a derived install copy), but G2, §7.4 header, and J1 say "all six" rendered/generated outputs. Reconcile to 5.
4. **[IMPORTANT] Archive-index path ambiguity.** PLAN §2 says "`docs/archive/README.md` is TASK-004 only" but SPEC FR-015 specifies a new `docs/archive/specs/README.md`; `docs/archive/README.md` already exists. Clarify whether TASK-004 updates both.
5. [MINOR] §7.1 example `marker_in` for EXEC-01 omits the two OMP files while §7.2 declares EXEC-01 `SHARED +OMP` — example contradicts catalog.
6. [MINOR] FR-012 "`tpl-omp-rules` file entry if needed for clarity" — vague conditional; decide in spec.
7. [MINOR] 305→229 is 24.9%, not strictly "≥25%"; acceptance text should cite the agreed ≤229 budget rather than the percentage.
8. [MINOR] `overlays/claude.md` created empty solely "so the allowlist mechanism is exercised" — mild YAGNI; acceptable but note it adds a file with no content role.

Reviewer: plan-review (REVIEW_TARGET_TYPE=plan). Verified against: roadmap §9 rows (verbatim match), `docRegistry.test.js` coverage/matchEntry semantics, `ompContextLayer.test.js` budget + `## N.` assertions, `contextDocsParity.test.js` kept describes, `platform.full.yaml` item shapes, BMK fixture validator (additive key safe), `.gitignore`/WORKLOG_ARCHIVE, MEMORY headings, PI_SPEC comment refs, root Release Policy absence (confirmed missing — overlay:repo does restore it).

### Round 1 — planner revision

All 8 findings addressed (2026-09-19):

1. **[CRITICAL — resolved]** Chosen policy: **RULES.md is marker-free.** `marker_in` set narrowed to the four files `{templates/CLAUDE.md, templates/AGENTS.md, CLAUDE.md, AGENTS.md}`; all 12 `+OMP` tags dropped from §7.2; no anchor prose injected. OMP rule fidelity is proven by generation parity (`--check` + TASK-005 test case 6/7) + `ompContextLayer.test.js` instead of marker invariants. Documented in SPEC §7.1 (marker-free policy paragraph), §3 non-goal, §14 decision row, §10 edge case; TASK-003 target files/test/verification updated (`grep` expects 0 RULE hits in both RULES.md files). Rendered RULES.md gains only the banner: 76→78 lines, inside the `<80` budget — FR-010/§11/§12/TASK-007 now cite `<80` (=78) instead of the wrong `≤76`.
2. **[CRITICAL — resolved]** FR-012 split by wave: TASK-005 now lands `tpl-instructions` (dir), `tpl-instructions-core` (file, `warning`-enforcement budget — never fails on-disk), `tpl-omp-rules` (REQUIRED file entry — needed to override canonical `tpl-omp-dir` deepest-match now that the file is generated), and the `tpl-claude-md`/`tpl-agents-md` generated-class flips. TASK-007 keeps only `tpl-docs-ukit-internals` + root-file notes. PLAN §2 gained an explicit wave-2 registry-coverage rule; TASK-005 verification runs `docRegistry.test.js`.
3. **[IMPORTANT — resolved]** Reconciled to **5 rendered outputs** everywhere: SPEC G2, J1, §6, §7.4 header, PLAN §1; "six" retained only where it correctly means six physical contract files (PLAN §2, clarified parenthetically). TASK-005 goal + TASK-003 goal/interfaces now say five/four respectively.
4. **[IMPORTANT — resolved]** TASK-004 updates BOTH index files — new `docs/archive/specs/README.md` plus a `specs/` bullet in existing `docs/archive/README.md`; SPEC FR-015 + PLAN §2 now say so explicitly.
5. [MINOR — resolved by policy] The §7.1 `marker_in` example is now correct as written: dropping `+OMP` makes EXEC-01's four-file example consistent with the catalog.
6. [MINOR — resolved] `tpl-omp-rules` conditional removed: entry is REQUIRED in wave 2 (generated file must override the canonical dir entry via deepest-match).
7. [MINOR — resolved] Budget wording fixed: ≤216/≤229 are the binding acceptance numbers; "≥25%" restated as ≈25% in SPEC G4 + §14 + PLAN §6 + TASK-007 goal.
8. [MINOR — accepted] `overlays/claude.md` stays a comment-only file (SPEC §7.5 changed "MAY be created" → "IS created"): deterministic, exercises the allowlist path for zero render cost; documented as an accepted trade-off.

### Round 2

Verdict: **Issues Found** — all 8 Round-1 findings resolved; 2 new findings (1 important, 1 minor).

Round-1 verification: (1) marker-free RULES.md policy is consistent — `marker_in` = the four marker-bearing files in SPEC §7.1/§7.2 (SHARED/AGENTS-set only, zero `+OMP` remain), FR-001/FR-002, §3/§10/§14, and TASK-003 (targets, test exclusion assertion, `grep -c "RULE"` → 0/0). (2) Wave-2 registry coverage closed — TASK-005 owns `tpl-instructions` + `tpl-instructions-core` + REQUIRED `tpl-omp-rules` + `tpl-claude-md`/`tpl-agents-md` flips and runs `docRegistry.test.js`; TASK-007 keeps only `tpl-docs-ukit-internals` + root-file notes. (3) Five rendered targets consistent (SPEC G2/J1/§6/§7.4/FR-004, PLAN §1–2, TASK-005/006). (4) TASK-004 owns both archive indexes (`docs/archive/specs/README.md` NEW + `specs/` bullet in existing `docs/archive/README.md`) and makes no registry edit; TASK-002 owns all wave-1 `documentation.yaml` edits. (5–8) §7.1 example now matches catalog; `tpl-omp-rules` conditional removed; ≤216/≤229 restated as binding budgets with ≈25%; `overlays/claude.md` explicitly created comment-only. `<80` RULES.md budget consistent everywhere (SPEC §1/§3/§7.1/FR-010/§11/§12, PLAN §5, TASK-007); no stray `≤76` outside historical log text.

New findings:

1. **[IMPORTANT] `templates/.omp/RULES.md` preamble has no slot in the renderer spec.** The file carries a 4-line intro paragraph between the H1 and `## 1.` (lines 3–6, "omp re-attaches this file…"). §8.1 `renderOutput` emits only `h1 → banner → sections → trailer` — no preamble field — and `parseSections` operates at `## ` level, so this non-`##` content is either silently dropped (content loss violating FR-007 byte-reproduction and §3's "the generated banner is the only added line") or forces the executor to invent unspecified layout/preamble handling. Related ambiguity: `layout.yaml` gives the omp output `sections: []` with comment "ALL content from overlay:omp-rules" — a literal empty list emits zero sections under §8.1; the spec should say explicitly that an omitted/empty `sections` means all overlay sections in file order, plus where preamble text goes.
2. **[MINOR] Off-by-one in SPEC §1 verified-state:** `templates/.omp/RULES.md` is 76 lines (verified `wc -l`), not 77; the revision's "77→78 post-banner" should read 76→78. `<80` budget unaffected (headroom is actually larger).

Reviewer: plan-review (REVIEW_TARGET_TYPE=plan, round 2). Verified against: TASK-001..007 target-file/test/verification sections, `wc -l` + heading structure of `templates/.omp/RULES.md`, `marker_in`/`+OMP`/`<80`/rendered-count greps across SPEC+PLAN+tasks.

### Round 3 — findings applied without re-review

Loop cap reached (2 rounds); findings applied directly by the executor (2026-09-19):

1. **[IMPORTANT — applied]** RULES.md preamble now has an explicit slot in the layout schema. `parseSections` stores a source's non-`##` leading block under the reserved key `__preamble__`; `renderOutput` accepts reserved specifiers `heading: '__preamble__'` (emitted verbatim, no `##` prefix) and `heading: '*'` (expands to all `##` sections of that source, in file order). `sections` may no longer be empty/omitted — the `templates/.omp/RULES.md` output explicitly lists `{__preamble__}` then `{*}` from `overlay:omp-rules`, so FR-007 byte-reproduction covers the preamble and the `sections: []` "ALL content" ambiguity is gone. Changed: SPEC §7.5 (omp-rules output section list + overlay paragraph describing the preamble), SPEC §8.1 (`parseSections` comment + `renderOutput` reserved-specifier rules + no-empty-`sections` rule), SPEC §11 (renderer row gains preamble case), TASK-005 (renderer target-file line, `overlays/omp-rules.md` line, `layout.yaml` line, new test case 8 `RULES.md preamble block reproduced verbatim`, acceptance bullet noting preamble coverage).
2. **[MINOR — applied]** Off-by-one corrected: `templates/.omp/RULES.md` is 76 lines. Changed: SPEC §1 (`77` → `76`), SPEC §3 (`77 → 78` → `76 → 78`), TASK-007 baseline tuple (`288/305/77` → `288/305/76`), Round-1 revision log line above (`77→78` → `76→78`). `<80` budget unchanged.
