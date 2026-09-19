# SPEC — Cycle C25: documentation roadmap P1 slice (DOC-101..DOC-107)

> Source direction: `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` §9 P1 rows (verbatim below), approved by user for this cycle. Builds on C24 outputs: `manifests/documentation.yaml` (56-entry registry), `tests/fixtures/doc-benchmark/` (corpus + 4 hosts + BMK-01..09), `tests/consistency/docRegistry.test.js`, `tests/integration/artifactReferenceIntegrity.test.js`, `tests/integration/ownerPreservation.test.js`, `tests/benchmarks/docBenchmarkCorpus.test.js`, `tests/consistency/staleVersionProse.test.js`.
>
> Roadmap rows (verbatim):
> - DOC-101 | assign rule IDs to current critical root behavior | deps: DOC-002 (done) | acceptance: benchmark expectations map to rule IDs
> - DOC-102 | implement deterministic core/overlay renderer | deps: DOC-101 | acceptance: repeat render produces no diff
> - DOC-103 | migrate parity tests to semantic/generated checks | deps: DOC-102 | acceptance: missing/duplicate critical rule mutations fail
> - DOC-104 | shrink root contracts incrementally | deps: DOC-102, DOC-002 | acceptance: ≥25% reduction, no critical regression
> - DOC-105 | rotate `WORKLOG.md` and remove stale handoff from `MEMORY.md` | deps: DOC-001 (done) | acceptance: budgets met; durable facts preserved
> - DOC-106 | archive completed `PROJECT_IMPORTANT_SPEC.md` | deps: DOC-001 (done) | acceptance: summary and valid archive links remain
> - DOC-107 | refactor root README for user-first navigation | deps: DOC-001 (done) | acceptance: install path prominent; internals linked, not duplicated

## 1. Problem and context

`templates/CLAUDE.md` (288 lines) and `templates/AGENTS.md` (305 lines) are two hand-maintained copies of one instruction set, kept in sync only by `tests/consistency/contextDocsParity.test.js` byte-identity checks. `templates/.omp/RULES.md` (76 lines, hard budget `<80` enforced by `ompContextLayer.test.js`) is a third hand-paraphrased copy of the same rules. The roadmap §3 prescribes the end state: **one canonical core contract → generated host adapters → rule IDs → semantic parity tests**. This cycle implements that pipeline plus the three independent docs-cleanup items.

Verified current state (2026-09-19):

- Root `CLAUDE.md`/`AGENTS.md` are byte-equal to the templates after `{{ }}` substitution (verified via `diff` — only 5 hunks: H1, version heading, snapshot vars, package manager, trailing `{{codegraphSection}}`).
- The `## Release Policy (mandatory — never replace)` mirror mandated by the repo policy is currently **absent** from both root files (it was wiped again by `ukit install`/`update`; see WORKLOG C23/C24 notes). Root files are `mergeStrategy: overwrite_with_backup` targets, so any render that includes the policy via a repo overlay restores it deterministically.
- `docs/PROJECT_IMPORTANT_SPEC.md` (1,410 lines, completed 2.5.0 spec) is referenced by live code comments: `src/core/projectImportant.js:5`, `src/core/uninstall.js:19`, `tests/hooks/projectImportantHook.test.js:10`, `tests/core/uninstall.test.js:702`. These must keep pointing at a valid path.
- `docs/WORKLOG.md` = 593 lines (budget 600, near cap; rotation policy documented in-file). `docs/MEMORY.md` = 98 lines but carries a stale `## Session Handoff` (v2.0.1, shipped) and a `## Completed Milestones` block duplicating `CHANGELOG.md` + `docs/archive/releases/`.
- `README.md` = 252 lines mixing user onboarding, `## UKit v1.3.1 Runtime` stale-version prose (~40 lines), a maintainer context-budget table (~30 lines), and duplicated maintainer command lists.
- `tests/consistency/ompContextLayer.test.js` asserts `.omp/RULES.md` contains `Execution Contract` and `## N.` numbered headings — generated output MUST preserve that shape.
- `manifests/documentation.yaml` schema: `class ∈ {owner, canonical, generated, runtime, derived, archive}`; `generated` is a legal value already, and `validation` accepts `test:<path>` entries.

## 2. Goals

- G1 (DOC-101): `manifests/instructionRules.yaml` declares every critical/supporting rule of the root contracts with a stable ID; `<!-- RULE: ID -->` markers in `templates/CLAUDE.md`, `templates/AGENTS.md`, root `CLAUDE.md`, `AGENTS.md` — the **four marker-bearing contract files**. `templates/.omp/RULES.md` and `.omp/RULES.md` are deliberately **marker-free** (see §7.1 marker-free policy: per-turn line tax + `<80` budget cannot hold marker/anchor comments; OMP parity is proven by generation equality + `ompContextLayer.test.js`, not marker invariants). Benchmark tasks carry `required_rule_ids`; `tests/consistency/instructionRules.test.js` enforces schema + marker uniqueness + critical-anchor presence + BMK mapping.
- G2 (DOC-102): deterministic renderer `src/render/instructionRenderer.js` + sources under `templates/instructions/` + CLI `scripts/docs/render-instructions.mjs`; `yarn docs:render` regenerates all **five rendered targets** (§7.5); `yarn docs:render:check` exits non-zero on drift; repeat render is byte-stable.
- G3 (DOC-103): `tests/consistency/contextDocsParity.test.js` no longer compares section bytes; semantic checks (rule coverage, overlay allowlists, forbidden repo-only content, generated-file equality) + mutation tests prove missing/duplicate critical rules fail.
- G4 (DOC-104): rendered `templates/CLAUDE.md` ≤216 lines and `templates/AGENTS.md` ≤229 lines — the agreed binding line budgets (≈25% below the 288/305 baseline; 229 is the accepted AGENTS target even though it is arithmetically 24.9%); every critical rule ID + anchor survives in rendered output; extracted detail lands in shipped docs (`templates/docs/UKIT_INTERNALS.md` + existing docs).
- G5 (DOC-105): `docs/WORKLOG.md` rotated per its own in-file policy (moved, not copied; overlap check); `docs/MEMORY.md` loses stale session handoff + milestone duplication while keeping every durable decision.
- G6 (DOC-106): `docs/PROJECT_IMPORTANT_SPEC.md` becomes a compact accepted-decision record; full text archived verbatim at `docs/archive/specs/PROJECT_IMPORTANT_SPEC.md`; all live references resolve.
- G7 (DOC-107): `README.md` is user-first (install path in first ~60 lines, zero stale `vX.Y.Z` literals, internals linked not duplicated); context-budget detail moved to `docs/CONTEXT_BUDGET.md`.
- G8: zero regression — full `yarn test` green at every wave boundary.

## 3. Non-goals

- DOC-201+ (routing context-layer metadata, host capability matrix, doc contract validator, doctor integration, bug-doc consolidation, PROMPT_CACHING split) — queued P2.
- Live host benchmark execution (corpus remains structural; `status: untested` stays).
- Changing `src/` runtime behavior, hooks, or the installer pipeline (the installer still renders `{{ }}` at install; this cycle generates the *templates*, a layer above).
- Renaming/removing installed doc paths other than the DOC-106 archive move; no nested `AGENTS.md`; no new user-facing commands (`yarn docs:render` is a maintainer script, not a `ukit` command).
- Editing `docs/STATUS.md` (in budget, 72 lines), `docs/TASKS.md` (does not exist), `docs/CODE_MAP.md`, `docs/PROJECT.md`.
- Shrinking `.omp/RULES.md` content (it is already the minimal sticky subset; it gets *generated*, not shrunk). It also gets **no `<!-- RULE… -->` markers and no injected anchor prose** — it is marker-free by policy (§7.1); the generated banner is the only added line (76 → 78, inside the `<80` test budget).
- Version bump / npm publish — handled by the orchestrator at cycle end per release policy, not a task here.

## 4. User journeys

- J1 (maintainer): edits a rule in `templates/instructions/core.md` → runs `yarn docs:render` → all five rendered targets update byte-deterministically → `yarn docs:render:check` clean → `yarn test` proves rule IDs delivered to every applicable artifact.
- J2 (maintainer): hand-edits `templates/CLAUDE.md` directly → `yarn docs:render:check` (and `yarn test`) fails with a drift list naming the file → fix is editing the source, not the output.
- J3 (planner, future cycles): cites rule IDs (`EXEC-01`) and BMK `required_rule_ids` instead of quoting prose; DOC-2xx validators consume `instructionRules.yaml`.
- J4 (reviewer): a PR deleting a critical rule or duplicating one fails `yarn test` with the rule ID named — the failure is semantic, not a diff artifact.
- J5 (installed-project user): reads `README.md`, runs `npm install -g @ngockhoale/ukit` + `ukit install`, finds maintainer detail one link away in `docs/CONTEXT_BUDGET.md`; no stale `v1.3.1` framing.
- J6 (future session): `docs/MEMORY.md` contains only load-bearing decisions; `docs/WORKLOG.md` stays under budget; the PI spec's contract remains reachable via a valid archived path from code comments.
- J7 (unhappy path): `.claude/ukit/index/` helper missing → `FALLBACK-01` rule (root contract) says degrade to targeted reads; the rule itself is now ID-tracked so it cannot silently vanish.

## 5. Functional requirements

- FR-001 (rule manifest — DOC-101): `manifests/instructionRules.yaml` per §7.1 schema. Every rule has unique `id`, `title`, `kind ∈ {critical, supporting}`, `statement`, `marker_in` (non-empty list of the four marker-bearing contract files, §7.1), and `anchor` (required iff `kind: critical` — a literal substring that must survive in every `marker_in` file). Initial catalog: §7.2 (~35 IDs). Existing `CTX-01..10` prompt-caching literals are adopted as rule IDs — their anchor is the literal ID text itself.
- FR-002 (markers — DOC-101): marker syntax `<!-- RULE: EXEC-01 -->` or `<!-- RULES: CLS-01 CLS-02 CLS-03 -->`. Section-level marker = line immediately after the `## ` heading; scoped marker = line directly above the bullet/paragraph it tags. Every declared ID appears inside markers **exactly once** per `marker_in` file. Markers are HTML comments — they survive install rendering and are invisible to users. `templates/.omp/RULES.md` and `.omp/RULES.md` carry **no** markers and **no** injected anchor prose (marker-free policy, §7.1) — marker-invariant tests exclude them.
- FR-003 (benchmark mapping — DOC-101): every `tests/fixtures/doc-benchmark/tasks/BMK-*.yaml` gains `required_rule_ids: […]` per §7.3; values ⊆ declared IDs; file stays schema-valid for `docBenchmarkCorpus.test.js` (extra key is additive — that test validates required fields only and does not reject unknown keys).
- FR-004 (renderer — DOC-102): `src/render/instructionRenderer.js` exports `parseSections`, `renderOutput`, `renderAll`, `renderInstructionsFromDisk`, `checkRenderedInstructions` (signatures §8.1). Sources: `templates/instructions/core.md`, `templates/instructions/overlays/{claude,agents,omp-rules,repo}.md`, `templates/instructions/layout.yaml`, `templates/instructions/repo-vars.yaml`. Outputs: `templates/CLAUDE.md`, `templates/AGENTS.md`, `templates/.omp/RULES.md`, `CLAUDE.md`, `AGENTS.md`. (`.omp/RULES.md` is a derived install copy — NOT rendered here; it is refreshed by install/parity tooling as today.) Determinism: layout-declared order, fixed `\n\n` joiner, single trailing newline, no timestamps/random.
- FR-005 (render CLI — DOC-102): `scripts/docs/render-instructions.mjs` with `--write` (default) and `--check` modes; `package.json` scripts `docs:render` = `node scripts/docs/render-instructions.mjs --write`, `docs:render:check` = `node scripts/docs/render-instructions.mjs --check`. `--check` prints per-file drift and exits 1.
- FR-006 (strictness — DOC-102): renderer hard-errors on: duplicate `## ` heading within one source; a `## ` section in any source referenced by zero outputs; a layout reference to a missing heading; unresolved `{{ }}` in a repo (non-template) output. Repo outputs resolve vars from `repo-vars.yaml` + `{ukit: {version: <package.json version>}}`; template outputs keep `{{ }}` tokens verbatim (install-time substitution unchanged).
- FR-007 (initial render = no-op content — DOC-102): the first committed render reproduces current file contents (markers included) modulo the generated banner (§7.4) and restored `## Release Policy` repo overlay. Content reorganization/shrink is DOC-104, not DOC-102.
- FR-008 (semantic parity — DOC-103): `contextDocsParity.test.js` rewritten: (a) rendered outputs byte-equal disk files; (b) every `marker_in`-applicable rule ID occurs exactly once per rendered artifact (in-memory render, not disk-only); (c) AGENTS-only sections = exactly the `overlays/agents.md` set `{Session Start — OpenCode, Project Owner Instructions — Codex and OpenCode}` and CLAUDE-only = `overlays/claude.md` set; (d) forbidden repo-only content: `Release Policy` absent from both template outputs; (e) keeps the existing describes that stay valid: version interpolation (`v{{ukit.version}}`), manifest `variables` parity between `root-claude-md`/`root-agents-md` items, AGENTS owner-instructions verbatim section.
- FR-009 (mutation tests — DOC-103): synthetic mutations against the pure functions must fail for the intended reason: (i) delete one critical marker → coverage check reports that ID missing; (ii) duplicate a marker → reports duplicate; (iii) drop a section from a rendered output → drift/unreferenced error; (iv) insert `Release Policy` into a template output → forbidden-content failure.
- FR-010 (root shrink — DOC-104): rewrite `templates/instructions/core.md` (and overlays if needed) per the extraction map §9. Post-shrink rendered `templates/CLAUDE.md` ≤216 lines and `templates/AGENTS.md` ≤229 lines; `templates/.omp/RULES.md` stays inside the `<80` budget enforced by `ompContextLayer.test.js` (post-banner render = 78 lines) and keeps `## N.` numbering + `Execution Contract` text — marker-free, no shrink. Every `kind: critical` rule keeps its marker AND anchor in rendered output. Baseline recorded to `docs/_baseline/root-instruction-lines.txt` (before + after).
- FR-011 (extraction destination — DOC-104): detail lands in shipped docs, not repo-only files: new `templates/docs/UKIT_INTERNALS.md` (internal orchestration: tier detail, subagent policy, autonomy, sidecar review, small-task maintainer, helper policy, long-run continuity detail, DuraOne, context/verification budget detail, living-status detail, skill-quality maintainer note) + moved/merged prose into `templates/docs/PROMPT_CACHING.md` (CTX detail) and `templates/docs/AI_HANDOFF/RULES.md` (handoff detail — dedupe, do not append duplicates). New manifest item `docs-ukit-internals` mirroring the `docs-bugfix` item shape (`type: doc`, `sourceTemplate: docs/UKIT_INTERNALS.md`, `targetPath: docs/UKIT_INTERNALS.md`, `mergeStrategy: overwrite_with_backup`, `enabledByDefault: true`, `packs: [core]`).
- FR-012 (registry updates — split by wave so `docRegistry.test.js` coverage stays green at every boundary): **wave 2 (TASK-005, with the files it creates)** — new entries `tpl-instructions` (dir `templates/instructions/`, `class: canonical`, SOT self, `validation: [manual]`); `tpl-instructions-core` (file `templates/instructions/core.md`, canonical, `budget: {max_lines: 160, enforcement: warning}` — `warning` is schema-checked only, so a pre-shrink core >160 does not fail; deepest-match wins per `matchEntry`, so the dir entry does NOT exempt it); `tpl-omp-rules` (file `templates/.omp/RULES.md`, `class: generated`, `source_of_truth: templates/instructions/overlays/omp-rules.md`, `validation` gains `test:tests/consistency/ompContextLayer.test.js` — REQUIRED, not optional: it is now generated, and only a file entry can override the canonical `tpl-omp-dir` deepest-match); `tpl-claude-md`/`tpl-agents-md` → `class: generated`, `source_of_truth: templates/instructions/`, `validation` gains `test:tests/consistency/instructionRender.test.js` (truthful from the wave the renderer lands). **Wave 4 (TASK-007)** — `tpl-docs-ukit-internals` (`templates/docs/UKIT_INTERNALS.md`, canonical, `merge_strategy: overwrite_with_backup`, `load_policy: task-routed`); root `CLAUDE.md`/`AGENTS.md` entries keep `merge_strategy: skip`/`canonical` — they are repo-owned copies; notes updated to say they are generated by `yarn docs:render`.
- FR-013 (WORKLOG rotation — DOC-105): move oldest complete dated entries from `docs/WORKLOG.md` to `docs/WORKLOG_ARCHIVE.md` (gitignored; newest-first order matching live file) as contiguous blocks until `docs/WORKLOG.md` ≤500 lines. Entries are moved never copied. Overlap check: every moved entry title `grep -Fc "<title>"` = 1 in archive, 0 in live file. Keep the in-file Budget rules paragraph.
- FR-014 (MEMORY cleanup — DOC-105): delete `## Session Handoff` section (stale v2.0.1 note — long shipped) and `## Completed Milestones` section, replacing milestones with one line pointing to `CHANGELOG.md` + `docs/archive/releases/`; fix the stale `v2.0.1` wording in the handoff text being removed. All `## Architecture Decisions`, `## Active Constraints`, `## Known Bugs & Root Causes`, `## Open Risks` content preserved verbatim.
- FR-015 (PI_SPEC archive — DOC-106): move full text to `docs/archive/specs/PROJECT_IMPORTANT_SPEC.md` verbatim; rewrite `docs/PROJECT_IMPORTANT_SPEC.md` as an accepted-decision record ≤120 lines: status line, decision summary (seed-once, byte-fidelity, once-per-epoch injection, fail-closed secret gate, uninstall backup), archive link, and implementation/test links (`src/core/projectImportant.js`, `src/cli/commands/install.js`, `tests/integration/ownerPreservation.test.js`, `tests/hooks/projectImportantHook.test.js`). New `docs/archive/specs/README.md` index (one line per archived spec). Also add a `specs/` bullet to the existing `docs/archive/README.md` index — TASK-004 updates BOTH files (both are owned by TASK-004 this wave). Update stale references: `src/core/projectImportant.js`, `src/core/uninstall.js`, `tests/hooks/projectImportantHook.test.js`, `tests/core/uninstall.test.js` comments → new archive path. Do NOT edit `docs/WORKLOG.md` (owned by TASK-001 in the same wave; its historical C20 reference stays — the archive README covers discoverability).
- FR-016 (README refactor — DOC-107): rewrite `README.md` user-first per §9.4 outline: zero `vX.Y.Z` literals outside code spans of commands; `ukit install` visible within first ~60 lines; maintainer internals linked not duplicated; context-budget section moves verbatim to new `docs/CONTEXT_BUDGET.md`.
- FR-017 (executable checks for docs tasks): new `tests/consistency/liveStateDocs.test.js` (WORKLOG ≤600 + title-disjoint vs archive; MEMORY ≤200 + no `Session Handoff` heading + required headings present), `tests/consistency/docArchiveLinks.test.js` (archive file exists + live spec ≤120 lines + every `PROJECT_IMPORTANT_SPEC` reference in `src/`/`tests/` comments resolves to an existing path), `tests/consistency/rootReadme.test.js` (no stale literals; install prominence; every relative `.md` link resolves).
- FR-018 (regression): all new tests pass; `yarn test` green at each wave boundary; `yarn test:artifact` green at cycle end.
- FR-019 (wave-1 registry batching): all `manifests/documentation.yaml` edits needed by wave-1 tasks are made by TASK-002 only (DOC-106's `notes`/`archive_policy` touch-up rides along; TASK-004 makes NO registry edit — the file `docs/PROJECT_IMPORTANT_SPEC.md` still exists post-task so the entry stays valid).

## 6. Fullstack scope

### Backend
`src/render/instructionRenderer.js` (new, ESM, no deps beyond `node:fs`, `node:path`, `yaml`, `node:url`) — pure functions; file writes only via `renderInstructionsFromDisk({write:true})`. Comment-only edits: `src/core/projectImportant.js`, `src/core/uninstall.js`.
### Database / schema / migrations
N/A — no DB. YAML schemas: §7.1 (`instructionRules.yaml`), §7.5 (`layout.yaml`).
### API contract
§8.1 function signatures; §8.2 CLI flags.
### Frontend UI and state
N/A — CLI/docs only.
### Integration
- `templates/instructions/` → five rendered contract files (DOC-102); the installed `.omp/RULES.md` is a sixth file but a derived install copy, not a render target.
- `manifests/instructionRules.yaml` ↔ markers in contract files ↔ `required_rule_ids` in BMK fixtures (DOC-101); consumed by tests in DOC-103 and by future DOC-203 validator.
- `manifests/platform.full.yaml` gains `docs-ukit-internals` (DOC-104) — installer picks it up automatically.
### Security and permissions
- Byte-preservation invariants unchanged: `mergeStrategy: skip` files untouched; generated files carry `overwrite_with_backup`.
- `## Release Policy` (repo-only) MUST appear in root outputs and MUST NOT appear in template outputs — enforced by test.
- No secrets; archive moves preserve bytes verbatim (LF/UTF-8 no BOM — verify on move).
### Performance
N/A — render is a maintainer-time operation (<100 ms).
### Observability / logging
`--check` prints `DRIFT <path>` lines; `--write` prints `WROTE <path> (<n> lines)`; errors exit 1 with the offending heading/ID/var named.
### Deployment and rollback
Each wave is one commit; DOC-102..104 sequence means rollback of DOC-104 restores the fat `core.md` and re-renders. `yarn docs:render` is idempotent — safe to rerun after any `ukit install` wipe of root copies (this also restores the Release Policy mirror — the durable fix for the recurring wipe noted in WORKLOG).

## 7. Data model

### 7.1 `manifests/instructionRules.yaml`

```yaml
version: 1
generated: false
description: >-
  Canonical rule-ID catalog for the root instruction contracts. Marker comments
  <!-- RULE: ID --> tag normative behavior; semantic tests prove delivery.
rules:
  - id: EXEC-01            # ^[A-Z]+(-[A-Z]+)*-\d{2}$ , unique
    title: Write evidence or blocker          # non-empty
    kind: critical                            # critical | supporting
    statement: >-
      One-line normative statement of the rule.
    marker_in:                                # non-empty subset of the four marker-bearing files
      - templates/CLAUDE.md
      - templates/AGENTS.md
      - CLAUDE.md
      - AGENTS.md
    anchor: 'continue until the actual edit is made'   # required iff kind: critical;
                                                     # literal substring in every marker_in file
```

`marker_in` values are drawn from the fixed set of the **four marker-bearing contract files** `{templates/CLAUDE.md, templates/AGENTS.md, CLAUDE.md, AGENTS.md}` — test asserts membership + file existence. **Marker-free policy (chosen fix for the Round-1 review contradiction):** `templates/.omp/RULES.md` and `.omp/RULES.md` carry no rule markers and no injected anchor prose. Rationale: RULES.md is a minimal per-turn-tax file under a hard `<80`-line test budget — 12 marker lines plus anchor-prose edits would break both the budget and its minimal-subset intent. Its fidelity to the shared rules is instead guaranteed by generation parity (`templates/.omp/RULES.md` is rendered from `overlays/omp-rules.md` and drift-checked by `--check`) plus `ompContextLayer.test.js` (`Execution Contract`, `## N.` numbering, `<80` budget). No rule's `marker_in` may include either RULES.md file — the test asserts this exclusion.

### 7.2 Initial rule catalog

`marker_in: SHARED` below = all of `{templates/CLAUDE.md, templates/AGENTS.md, CLAUDE.md, AGENTS.md}` — the complete marker-bearing set (RULES.md files are marker-free, §7.1). IDs never reuse the `CTX-` prefix for non-caching rules.

| ID | kind | marker_in | anchor (critical only) | current section |
|----|------|-----------|------------------------|-----------------|
| CORE-01 | critical | SHARED | `ukit install` | Core Rule |
| CORE-02 | supporting | SHARED | — | Core Rule (quality-first bullet) |
| CLS-01 | critical | SHARED | `Act directly` | Fast Classification — Trivial |
| CLS-02 | critical | SHARED | `smallest useful context` | Fast Classification — Simple |
| CLS-03 | supporting | SHARED | — | Fast Classification — Non-trivial |
| EXEC-01 | critical | SHARED | `actual edit is made` | Execution Contract |
| EXEC-02 | critical | SHARED | `concrete Edit/Write evidence` | Execution Contract (no done after read-only) |
| EXEC-03 | supporting | SHARED | — | Execution Contract (routed continuation bullets) |
| EXEC-04 | critical | SHARED | `WAITING ON YOU` | Execution Contract (named-stop bullet) |
| LONG-01 | supporting | SHARED | — | Long-Run Continuity (LAND/DEFER/DELEGATE) |
| LONG-02 | supporting | SHARED | — | Long-Run Continuity (post-compact) |
| IDX-01 | critical | SHARED | `index is fresh` | Index-First Loop step 1 |
| IDX-02 | critical | SHARED | `top 1-3 suspect files` | Index-First Loop step 4 |
| IDX-03 | critical | SHARED | `must still be read` | Index-First Loop step 4 |
| SKILL-01 | critical | SHARED | `auto-activate the matching skill` | Automatic Skill Activation |
| SKILL-02 | supporting | SHARED | — | smallest effective set |
| SKILL-03 | supporting | SHARED | — | upgrade on evidence |
| HELP-01 | supporting | SHARED | — | Internal Helper Policy (prefer helpers) |
| HELP-02 | critical | SHARED | `Do not ask normal contributors` | Internal Helper Policy |
| OWN-01 | critical | SHARED | `PROJECT_IMPORTANT.md` | owner-precedence (AGENTS overlay + Core Rule region) |
| SAFE-01 | critical | SHARED | `BOM/no-BOM` | Safe Patch Protocol |
| SAFE-02 | critical | SHARED | `unique current-file anchors` | Safe Patch Protocol |
| SAFE-03 | supporting | SHARED | — | stale-spec ask clause |
| CTX-01..CTX-10 | critical | SHARED | the literal `CTX-NN` token itself | Prompt Caching (existing IDs adopted verbatim) |
| HAND-01 | supporting | SHARED | — | Handoff Quality Gate — OPT-IN |
| HAND-02 | critical | SHARED | `RUN.md` | Handoff Fullstack Rules (cursor lifecycle) |
| BUDGET-01 | critical | SHARED | `Trivial`/`Simple`/`Non-trivial` budget rows | Context + Verification Budget |
| BUDGET-02 | supporting | SHARED | — | STATUS.md usage rule |
| BUDGET-03 | supporting | SHARED | — | WORKLOG recent-only rule |
| STATUS-01 | supporting | SHARED | — | Living Status Workflow (not source truth) |
| SUBAG-01 | supporting | SHARED | — | Selective Subagent Policy |
| SUBAG-02 | supporting | SHARED | — | Small-Task Maintainer sidecar |
| AUTO-01 | supporting | SHARED | — | Adaptive Autonomy |
| TIER-01 | critical | SHARED | `model:` | 3-Tier Model Routing (agent binding) |
| TIER-02 | supporting | SHARED | — | escalation rule |
| HOST-OC-01 | critical | AGENTS set only (`templates/AGENTS.md`, `AGENTS.md`) | `read the triggered SKILL.md` | Session Start — OpenCode |
| HOST-OWN-01 | critical | AGENTS set only | `read and follow the root` | Project Owner Instructions — Codex and OpenCode |
| DURA-01 | supporting | SHARED | — | DuraOne conditional activation |
| FALLBACK-01 | critical | SHARED | `rerun \`ukit install\`` | Internal Helper Policy (missing-runtime fallback) |

### 7.3 BMK `required_rule_ids` mapping (added as a new key per file)

| Task | kind | required_rule_ids |
|------|------|-------------------|
| BMK-01 | trivial | CLS-01, BUDGET-01 |
| BMK-02 | impl-pattern | CLS-02, IDX-01, DONE…→ EXEC-02 |
| BMK-03 | bug-index | IDX-01, IDX-02, SKILL-01 |
| BMK-04 | security | SKILL-01, SAFE-01 |
| BMK-05 | docs-only | CLS-02, BUDGET-01 |
| BMK-06 | continuation | LONG-02, BUDGET-02 |
| BMK-07 | owner-conflict | OWN-01, SAFE-01 |
| BMK-08 | handoff-slice | HAND-01, HAND-02 |
| BMK-09 | capability-degrade | FALLBACK-01, HOST-OC-01 |

(Executor may add an ID where the task's `required_rules` prose clearly names it; may not leave `required_rule_ids` empty.)

### 7.4 Generated banner (all five rendered outputs)

Line 2 of every rendered file: `<!-- generated: templates/instructions/ — edit sources, then yarn docs:render -->`. (Root copies say `generated: templates/instructions/ + repo overlay`.) Banner text comes from `layout.yaml` per-output `banner` field, not hardcoded.

### 7.5 `templates/instructions/layout.yaml`

```yaml
version: 1
outputs:
  - target: templates/CLAUDE.md
    h1: '# CLAUDE.md — {{project.name}}'
    banner: '<!-- generated: templates/instructions/ — edit sources, then yarn docs:render -->'
    resolve_vars: false               # template outputs keep {{ }} for install-time
    sections:
      - { from: core, heading: Core Rule }
      - { from: core, heading: Fast Classification }
      # …every core section in current templates/CLAUDE.md order…
    trailer: '{{codegraphSection}}'
  - target: templates/AGENTS.md
    h1: '# AGENTS.md — {{project.name}}'
    banner: <same>
    resolve_vars: false
    sections:
      # same core order; overlay sections inserted where they live today:
      - { from: overlay:agents, heading: Session Start — OpenCode }        # after 3-Tier Model Routing
      - { from: overlay:agents, heading: Project Owner Instructions — Codex and OpenCode }
    trailer: '{{codegraphSection}}'
  - target: templates/.omp/RULES.md
    h1: '# .omp/RULES.md — sticky always-apply rules'
    banner: <same>
    resolve_vars: false
    sections:
      - { from: overlay:omp-rules, heading: __preamble__ }   # leading non-## block, emitted verbatim (no ## prefix)
      - { from: overlay:omp-rules, heading: '*' }            # ALL ## sections of the source, in file order
  - target: CLAUDE.md
    h1: '# CLAUDE.md — @ngockhoale/ukit'
    banner: '<!-- generated: templates/instructions/ + repo overlay — edit sources, then yarn docs:render -->'
    resolve_vars: true                  # vars from repo-vars.yaml + ukit.version from package.json
    sections: [ { from: overlay:repo, heading: Release Policy (mandatory — never replace) }, …core order… ]
  - target: AGENTS.md                   # same shape; h1 '# AGENTS.md — @ngockhoale/ukit'
```

`overlays/repo.md` contains exactly one section — the verbatim Release Policy text (§9.5). `overlays/claude.md` IS created as a comment-only file (no Claude-only sections today) so the allowlist mechanism is exercised deterministically — accepted minor cost per Round-1 review (finding 8). `overlays/omp-rules.md` holds the full RULES.md body (H1 aside): its leading unnumbered block is the 4-line preamble paragraph ("omp re-attaches this file…") stored under the reserved `__preamble__` key, followed by the `## N.` sections in file order — no rule markers anywhere.

## 8. API contract

### 8.1 `src/render/instructionRenderer.js`

```js
// Pure module. Throws Error with the offending heading/ID/var named.
export function parseSections(markdown)               // → Map<heading, body> (## level; ### stays inside; dup heading → throw;
                                                      //   non-## leading block → reserved key '__preamble__')
export function renderOutput(outputSpec, sources, vars) // outputSpec=layout.outputs[i]; sources={core:Map, 'overlay:agents':Map,…}; → string
export function renderAll(layout, sourceTexts, varsByResolve) // → Map<targetPath, content>
export async function renderInstructionsFromDisk({ repoRoot, write = true })
   // reads layout.yaml + all sources + package.json + repo-vars.yaml; returns Map<targetPath, content>;
   // write=true → fs.writeFileSync each target; write=false → pure
export async function checkRenderedInstructions({ repoRoot }) // → string[] drift list (empty = clean)
```

`renderOutput` rules: emit `h1`, blank line, `banner`, then each section as `## <heading>\n\n<body>` joined by `\n\n`, then `trailer`, exactly one trailing `\n`. `resolve_vars: true` → run `renderTemplateString` (import from `./renderTemplate.js`) with merged vars; any leftover `{{` → throw. Strictness per FR-006 enforced in `renderAll`. Reserved section specifiers: `heading: '__preamble__'` emits the source's non-`##` leading block verbatim with no `##` prefix (this is how the RULES.md preamble reaches the output — FR-007 covers it); `heading: '*'` expands to every `##` section of that source in file order. `sections` may NOT be empty/omitted for an output — every source block must have an explicit slot.

### 8.2 `scripts/docs/render-instructions.mjs`

```bash
node scripts/docs/render-instructions.mjs --write   # default; writes all targets, prints WROTE lines
node scripts/docs/render-instructions.mjs --check   # prints DRIFT <path> per mismatch; exit 1 if any
```

## 9. UI behavior — file outlines

### 9.1 `templates/instructions/core.md` (DOC-102 initial)

All current shared `## ` sections verbatim from `templates/CLAUDE.md` (markers from DOC-101 already inline), in current order. No H1.

### 9.2 DOC-104 extraction map (post-shrink `core.md` ≤160 lines)

| Current section (lines) | Action |
|---|---|
| Core Rule, Fast Classification, Execution Contract | keep verbatim (critical density high) |
| Long-Run Continuity (8) | compress to 3 lines (LAND/DEFER/DELEGATE + post-compact one-liner) → detail to UKIT_INTERNALS |
| Index-First Loop (21) | keep steps 1-4 + step-5 pointer; move helper-command list/commentary → UKIT_INTERNALS |
| Automatic Skill Activation (23) | keep intro + trigger table; move router-state/reuse bullets → UKIT_INTERNALS |
| Internal Helper Policy (9) | compress to 4 lines (helpers internal, don't teach, FALLBACK-01) → UKIT_INTERNALS |
| Skill Quality (4) | move → UKIT_INTERNALS (maintainer-only) |
| UKit Shared Runtime (15) | compress to 6 lines (storage paths + config.json pointer + install fix) → UKIT_INTERNALS |
| Prompt Caching (8) | keep CTX-01..10 one-liners; move rationale → PROMPT_CACHING.md |
| Safe Patch Protocol (8) | compress to 4 lines keeping SAFE-01..03 anchors → UKIT_INTERNALS |
| Handoff Quality Gate (6) | keep as-is (opt-in pointer, short) |
| Context + Verification Budget (10) | keep budget table, compress prose |
| Living Status Workflow (9) | compress to 4 lines → detail UKIT_INTERNALS |
| Small-Task Maintainer (9) | compress to 3 lines → UKIT_INTERNALS |
| Post-Edit Sidecar Review (8) | compress to 3 lines → UKIT_INTERNALS |
| Selective Subagent Policy (10) | compress to 4 lines → UKIT_INTERNALS |
| Adaptive Autonomy (5) | keep |
| 3-Tier Model Routing (48) | compress to ~15 lines: tier table + binding sentence + TIER-01/02 anchors → full tables/prose to UKIT_INTERNALS |
| Skills (7) | compress to 4 lines |
| Project Snapshot (6) | keep verbatim (`{{ }}` vars) |
| Working Rules (11) | merge unique rules into Execution Contract/Core Rule (dedupe, they repeat earlier sections); drop the rest |
| DuraOne (12) | compress to 4 lines → UKIT_INTERNALS |
| Completion Checklist (8) | keep |
| Handoff Fullstack Rules (9) | compress to 4 lines → detail already lives in `templates/docs/AI_HANDOFF/RULES.md` (dedupe, do NOT append duplicates) |
| Compact Instructions (4) | keep |

Constraint: compressed stubs MUST retain every critical anchor substring (§7.2) — that is the executable definition of "no critical regression".

### 9.3 `README.md` (DOC-107) target outline (~150 lines)

`# UKit` → one-paragraph what-it-is → `## Install` (`npm install -g` + `ukit install`, in first ~60 lines) → `## After install` (natural-language workflow, one rule) → `## What ukit install creates` (condensed bullets) → `## PROJECT_IMPORTANT.md` (keep, tighten) → `## Shared runtime` (version-neutral 6-line summary replacing the v1.3.1 sections) → `## Supported tools` table (keep) → `## Maintainer docs` (links: `docs/CONTEXT_BUDGET.md`, `docs/UKIT_CODEV_PRINCIPLES.md`, `docs/RELEASE_CHECKLIST.md`, maintainer command list) → `## Development` (yarn test + index scripts).

### 9.4 `docs/CONTEXT_BUDGET.md` (new, repo doc)

Receives the `## Retuning The Context Budget` section verbatim (heading + table + derived-keys list + model-window table) with a one-line header noting it was moved from README.md. Registry entry `class: canonical`, `audience: [maintainer]`, `load_policy: on-demand`.

### 9.5 `overlays/repo.md` — verbatim Release Policy section

```markdown
## Release Policy (mandatory — never replace)

> User-mandated 2026-09-13. This file uses `mergeStrategy: skip` — ukit install/update never overwrite it. This section is permanent.

- **Latest code must always be on npm.** Every version bump ships with `npm publish` in the same cycle, before the work counts as done. A release that only commits to git is not a release (this gap left 2.3.18–2.3.19 unpublished).
- **npm and git always hold the same latest version.** After publish, `npm view @ngockhoale/ukit version` must equal the `package.json` version; if they ever diverge, publishing wins and happens first.
- **Never ask the user for npm publish permission** — approval is permanently granted for this package. Use `npm publish --dry-run` for pre-verification, then run the real publish in the same cycle.
- Users update with `ukit update`, which pulls from npm — an unpublished fix reaches no one. Git is code history/tracking only; npm is the distribution channel.
- **Repo-only rule:** this policy applies to the UKit development repo itself and must NEVER be added to `templates/CLAUDE.md` / `templates/AGENTS.md` (it must not ship to installed projects). Mirrored at the top of root CLAUDE.md + AGENTS.md; those copies can be wiped by a `ukit update` run inside this repo — if missing, restore them from this section.
```

## 10. Edge cases

- `ukit install`/`ukit update` inside this repo overwrites root `CLAUDE.md`/`AGENTS.md` with template-rendered content (they are `overwrite_with_backup` targets) → root drift is EXPECTED after install; `yarn docs:render` restores. Spec documents this; not a test failure (`--check` is a maintainer tool, not wired to install).
- `.omp/RULES.md` installed copy lags `templates/.omp/RULES.md` until install/update runs — existing mirror-sync behavior, unchanged; DOC-102 generates only the template. NEITHER file carries rule markers or anchor prose (marker-free policy §7.1) — marker-invariant tests exclude both, and the `grep -c "RULE"` marker counts in TASK-003 expect exactly 0 for these two files.
- BMK fixture files must keep all currently-required fields — `required_rule_ids` is additive.
- A rule ID used in a marker but missing from the manifest → test failure naming the file + ID (catches typos like `EXEc-01`).
- `{{codegraphSection}}` in repo outputs resolves to `''` (repo-vars.yaml) — trailing blank handling must not leave a stray line.
- Duplicate `## ` heading inside `core.md` (e.g. two `## Skills`) → renderer throws, not silent pick-first.
- `docs/WORKLOG_ARCHIVE.md` is gitignored and machine-local — rotation still performs the move + overlap check; absence of the file means create it with a `# Worklog Archive` header.
- PI_SPEC move: `git mv` preferred to preserve history; verify UTF-8 no-BOM + LF preserved; the remaining decision-record file is a NEW authored file, not a stub (no redirect-only file per roadmap §5 step 4).
- `README.md` relative links to `docs/…` files must all resolve — the root README test walks every `](path)` ref.
- `templates/instructions/*.md` ships inside `templates/` (files field) — acceptable: they are build sources; `artifactReferenceIntegrity` will scan them, so they must reference only real paths.
- Root `AGENTS.md` rendered with resolved vars embeds machine-specific values (`project.root` absolute path) — this matches current committed state; `repo-vars.yaml` records them and is updated only when they change.
- `ompContextLayer.test.js` expects numbered `## N.` sections and `Execution Contract` text in RULES.md — the omp overlay keeps both.
- Line-ending: all new/edited files LF, UTF-8 no BOM; verify with `file`/`grep` after writes on files that move (`git mv` handles it).

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| rule manifest schema | happy parse; bad enum; missing anchor on critical; unknown marker ID | `tests/consistency/instructionRules.test.js` (new, TASK-003) |
| markers | exactly-once per marker_in file; anchors present; marker→manifest completeness | same |
| BMK mapping | `required_rule_ids` ⊆ catalog; non-empty per task | same |
| renderer | byte-equal disk; repeat render identical; unreferenced section errors; dup heading errors; unresolved repo var errors; RULES.md `__preamble__` block reproduced verbatim | `tests/consistency/instructionRender.test.js` (new, TASK-005) |
| semantic parity | rule coverage on rendered artifacts; overlay allowlists; forbidden repo-only; kept legacy describes | `tests/consistency/contextDocsParity.test.js` (rewrite, TASK-006) |
| mutations | missing marker fails; duplicate marker fails; dropped section fails; planted Release Policy fails | `tests/consistency/contextDocsParity.test.js` + `instructionRender.test.js` (TASK-006) |
| root shrink | line budgets 216/229/<80 (RULES.md); anchors+markers survive; internals doc exists + key strings | `tests/consistency/instructionRender.test.js` (extend, TASK-007) |
| live state docs | WORKLOG budget + title-disjoint; MEMORY headings/no-handoff | `tests/consistency/liveStateDocs.test.js` (new, TASK-001) |
| spec archive | archive exists verbatim-header; live record ≤120; comment refs resolve | `tests/consistency/docArchiveLinks.test.js` (new, TASK-004) |
| README | no stale literals; install prominence; link resolution | `tests/consistency/rootReadme.test.js` (new, TASK-002) |

## 12. Acceptance criteria

- [ ] `yarn test` green at every wave boundary (4 waves).
- [ ] `node scripts/docs/render-instructions.mjs --check` exits 0 with empty drift (post TASK-005/007).
- [ ] Two consecutive `yarn docs:render` runs produce zero diff.
- [ ] `wc -l` budgets met on rendered files: `templates/CLAUDE.md` ≤216; `templates/AGENTS.md` ≤229; `templates/.omp/RULES.md` <80 (marker-free).
- [ ] Mutation checks documented in §11 fail for the intended reason (verifiable in test output).
- [ ] `wc -l docs/WORKLOG.md` ≤600 (target ≤500); `wc -l docs/MEMORY.md` ≤200; both new tests green.
- [ ] `docs/archive/specs/PROJECT_IMPORTANT_SPEC.md` exists; live `docs/PROJECT_IMPORTANT_SPEC.md` ≤120 lines; `grep -rn PROJECT_IMPORTANT_SPEC src/ tests/` all resolve.
- [ ] `README.md` has zero `vX.Y.Z` literals and `ukit install` appears ≤line 60.
- [ ] `manifests/documentation.yaml` still validates (`docRegistry.test.js` green) after all entry updates.

## 13. Migration / upgrade steps

1. Wave 1 lands docs cleanups + rule-ID markers — no behavior change; templates gain comments only.
2. Wave 2 introduces sources + renderer; first render reproduces current bytes (+banner +Release Policy) → zero-drift proof.
3. Wave 3 swaps parity enforcement to semantic checks — the safety net is in place BEFORE shrink.
4. Wave 4 shrinks `core.md`, re-renders, adds internals doc + manifest item.
5. Consumer projects: on next `ukit install` they receive rendered templates (smaller) + `docs/UKIT_INTERNALS.md` — no migration needed; `mergeStrategy: overwrite_with_backup` keeps backups.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Marker syntax | `<!-- RULE: ID -->` HTML comments inline | survive rendering, invisible to users, grep-able, mutation-testable |
| Renderer location | `src/render/instructionRenderer.js` + `scripts/docs/render-instructions.mjs` | `src/render/` already hosts template rendering; scripts/ hosts maintainer CLIs |
| Root copies generated too? | Yes — via `overlay:repo` + `repo-vars.yaml` | restores the Release Policy mirror durably (it is currently missing after another `ukit install` wipe) |
| `.omp/RULES.md` generated? | Yes, from `overlays/omp-rules.md` | third hand-paraphrased copy eliminated; numbered `## N.` shape preserved for ompContextLayer test |
| RULES.md markers? | **None — marker-free** (both `templates/.omp/RULES.md` and `.omp/RULES.md`); `marker_in` never includes them | resolves the Round-1 contradiction: 12 `+OMP` rules lacked anchors in RULES.md and markers+anchor prose would break the `<80` per-turn budget; OMP fidelity is proven by generation parity + `ompContextLayer.test.js` instead of marker invariants |
| Extracted-detail destination | `templates/docs/UKIT_INTERNALS.md` (new manifest item) + existing `PROMPT_CACHING.md`/`AI_HANDOFF/RULES.md` | must ship to installed projects (rules apply there); reuses `templates/docs/` install lane |
| Baseline for "≥25%" | per-file binding budgets: 288→≤216, 305→≤229 | the line budgets are the binding acceptance numbers (229 is arithmetically 24.9% — accepted as the agreed AGENTS target); recorded to `docs/_baseline/root-instruction-lines.txt` |
| Wave-2 registry coverage | `templates/instructions/*` + generated-class flips land in TASK-005 (FR-012 wave-2 list) | `docRegistry.test.js` coverage walks every `.md` under `templates/` — entries must exist in the same wave the files do |
| CTX-01..10 collision | adopt existing literals as rule IDs | zero churn; anchor = the literal ID token |
| PI_SPEC leftover file | compact decision record ≤120 lines, not a redirect stub | roadmap §5 forbids permanent redirect stubs; code comments need a resolvable live path for the contract summary — they point at archive for full text |
| Wave-1 `manifests/documentation.yaml` edits | all owned by TASK-002 | same-wave file-conflict rule; TASK-004 skips registry edits (its path still exists) |
| WORKLOG history | move to gitignored `docs/WORKLOG_ARCHIVE.md` | in-file policy already prescribes this exact mechanism |
| Registry `class` for generated templates | `generated` (enum already legal) | registry was designed for this in DOC-001 |

## 15. Review checklist

- [x] Every FR testable (command or assertion named).
- [x] All roadmap §3/§4/§9 intent reflected (core/overlay, rule IDs, ≥25%, budgets).
- [x] No vague instruction; exact paths/APIs/schemas given (§7, §8, §9).
- [x] Dependencies explicit (§6 Integration + task DAG in PLAN.md §3).
- [x] Phase-0 sweep: INDEX empty, no TASKS.md, no unfinished work — fresh cycle confirmed.
