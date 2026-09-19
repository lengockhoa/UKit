# TASK-212 — PROMPT_CACHING shipped/internal split (DOC-206)

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-011, FR-012
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Split `docs/PROMPT_CACHING.md` (378 lines): keep canonical ruleset + adoption matrix + pointer; move vendor evidence sections verbatim to `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md`; replace the hardcoded `>=120` template floor in `instructionRender.test.js` with a registry-derived budget check. Shipped `templates/docs/PROMPT_CACHING.md` is untouched.

## Target Files

- `docs/PROMPT_CACHING.md` — remove `## Anthropic|OpenAI|DeepSeek|GLM|MiniMax|Non-items` sections (lines ~59-253); keep header/provenance, Overview, Evidence labels (summary ok), Unified ruleset (CTX-01..10 + application note + SHOULD + never-do + history boundary + correctness-over-prefix), Runtime tool-call policy, Adoption matrix; add pointer paragraph to the research file; target ≤230 lines
- `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md` — NEW: title + provenance line ("extracted from docs/PROMPT_CACHING.md, DOC-206, 2026-09-19") + moved vendor sections verbatim + Sources + non-items note
- `tests/consistency/instructionRender.test.js` — replace hardcoded `>=120` floor (line ~259) with a check that reads `templates/docs/PROMPT_CACHING.md` budget from `manifests/documentation.yaml` if declared, else keeps an explicit named constant with a comment linking the registry entry

## Progress

<!-- append milestone entries per handoff.milestoneIntervalMin -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `docs/PROMPT_CACHING.md` retains all `CTX-0`..`CTX-10` rows + once-per-epoch note + pointer to `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md` | `releaseDocs.test.js` string assertions pass; pointer exists | real file |
| 2 | happy | research file contains all 5 vendor headings + `checked 2026-09-13` labels | headings present; ≤378+10 lines | real file |
| 3 | edge (no orphan claims) | canonical file no longer carries vendor URLs (anthropic/openai/deepseek/z.ai/minimax) | zero matches for vendor domains in canonical file | grep |
| 4 | edge (budget) | `instructionRender.test.js` floor derives from registry or named constant — no bare magic number | test still guards `templates/docs/PROMPT_CACHING.md` size | modified test |

## Test Files

- `tests/consistency/instructionRender.test.js` — modified
- `tests/core/releaseDocs.test.js` — existing regression net (no edit expected; must stay green)
- `tests/consistency/docContracts.test.js` — owned by TASK-209 (wave 0); its `links` check covers the new cross-file pointer at the wave-1 boundary (no edit here)

## Verification Commands

```bash
./node_modules/.bin/vitest run tests/core/releaseDocs.test.js tests/consistency/instructionRender.test.js tests/integration/artifactReferenceIntegrity.test.js tests/consistency/docRegistry.test.js
wc -l docs/PROMPT_CACHING.md docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md
grep -nE "anthropic|openai|deepseek|z\.ai|minimax" docs/PROMPT_CACHING.md; echo "exit=$?"
```

## Acceptance Criteria

- [ ] `docs/PROMPT_CACHING.md` ≤230 lines, CTX ruleset + adoption matrix + application note + pointer intact.
- [ ] Vendor evidence byte-preserved under `docs/research/` with back-pointer.
- [ ] `templates/docs/PROMPT_CACHING.md` unchanged (shipped content stays concise).
- [ ] No hardcoded magic-number floor in instructionRender.test.js.
- [ ] All §Test Cases PASS; releaseDocs + artifactReferenceIntegrity green.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- Soft: TASK-207 (same wave) adds the registry entry for `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md` — covered at wave boundary by `docRegistry.test.js`.

## Interfaces

- Consumes: `(none)` at runtime.
- Produces: `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md` (registry entry `docs-research-prompt-caching-evidence` added by TASK-207; `docs/research/` dir entry already covers it — file-level entry for ownership clarity).

---

## Discussion

(chưa có comment)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->

## Executor Report

- EXECUTOR_TOOL: Claude Code (API assistant)
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)
- Date: 2026-09-19 | Worktree: `.worktrees/task-212` (branch `handoff/task-212`)

### TDD flow

- RED: extended `instructionRender.test.js` with new test `docs/PROMPT_CACHING.md split: canonical keeps ruleset, vendor evidence moved (DOC-206)` + registry-derived floor (replacing bare `>=120`). RED output:
  ```
  FAIL tests/consistency/instructionRender.test.js > DOC-104 shrink — budgets, anchors, extraction > docs/PROMPT_CACHING.md split: canonical keeps ruleset, vendor evidence moved (DOC-206)
  → expected '# UKit Prompt Caching — canonical rul…' to contain 'docs/research/PROMPT_CACHING_VENDOR_E…'
  Tests  1 failed | 18 passed (19)
  ```
- GREEN: extracted lines 59–253 of `docs/PROMPT_CACHING.md` verbatim into new `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md` (title + provenance/back-pointer header prepended); canonical file got a `## Vendor evidence` pointer paragraph (no vendor names/domains left in canonical). All green.

### Verification output (fresh run)

```
vitest run tests/core/releaseDocs.test.js tests/consistency/instructionRender.test.js tests/integration/artifactReferenceIntegrity.test.js tests/consistency/docRegistry.test.js
 Test Files  4 passed (4)
      Tests  46 passed (46)
wc -l docs/PROMPT_CACHING.md docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md
     190 docs/PROMPT_CACHING.md
     203 docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md
grep -nE "anthropic|openai|deepseek|z\.ai|minimax" docs/PROMPT_CACHING.md → exit=1 (zero matches)
```

### Files changed

- `docs/PROMPT_CACHING.md` — 378→190 lines; vendor sections + Sources removed, `## Vendor evidence` pointer added; header/provenance, Overview, evidence labels, CTX-01..10, application note, SHOULD, never-do, history boundary, correctness-over-prefix, runtime tool-call policy, adoption matrix all retained.
- `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md` — NEW, 203 lines: provenance header + all 5 vendor sections + Non-items verbatim.
- `tests/consistency/instructionRender.test.js` — `>=120` floor replaced by registry-derived `budget.min_lines` lookup (per-file entry → `tpl-docs-dir` fallback → named constant `TPL_PROMPT_CACHING_MIN_LINES_FALLBACK = 120` with registry-link comment); added DOC-206 split test.
- `docs/AI_HANDOFF/tasks/TASK-212.md`, `docs/AI_HANDOFF/INDEX.md` — status → `pending_review`.

### Deviations

- Test case 3 pattern includes vendor *names*, not just domains — pointer paragraph written without any vendor names to keep canonical at zero matches.
- Worktree was missing gitignored install artifacts (`CLAUDE.md`, `AGENTS.md`, `.ukit/README.md`, `.codex/README.md`, `.omp/`, `docs/WORKLOG_ARCHIVE.md`) required by render/registry tests; regenerated/copied from main repo. All are gitignored — no tracked pollution.
- `templates/docs/PROMPT_CACHING.md` untouched. No commits made.

## Reviewer Verdict

- REVIEWER_MODEL: kimi-k2.5 (Moonshot AI) — different model than executor (claude-sonnet-4-6)
- Verdict: `approved`
- Date: 2026-09-19 | Reviewed on main @ 879dc94

### Verification (fresh re-runs on main)

- `vitest run tests/core/releaseDocs.test.js tests/consistency/instructionRender.test.js tests/integration/artifactReferenceIntegrity.test.js tests/consistency/docRegistry.test.js` → 46/46 PASS.
- `wc -l`: `docs/PROMPT_CACHING.md` 190 (≤230 ✓), `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md` 203.
- `grep -nE "anthropic|openai|deepseek|z\.ai|minimax" docs/PROMPT_CACHING.md` → 0 matches (canonical carries no vendor names/URLs; pointer paragraph written vendor-name-free).
- `releaseDocs.test.js` asserted strings verified in canonical file: `renders stable deterministic bytes intended to preserve cacheable prefixes` present (1×), `epoch`/`mandate` regexes pass, no-overclaim loop green.
- `instructionRender.test.js` floor now registry-derived (`budget.min_lines` → tpl-docs-dir fallback → named constant `TPL_PROMPT_CACHING_MIN_LINES_FALLBACK` with registry-link comment) — no bare magic number (FR-012 ✓).
- `templates/docs/PROMPT_CACHING.md` untouched (`git diff` shows no change).

### Findings

- Vendor evidence moved verbatim to research file with provenance/back-pointer header; all 5 vendor sections + Non-items + Sources present.
- Canonical retains: provenance, Overview, evidence labels, CTX-01..10, application note, SHOULD, never-do, history boundary, correctness-over-prefix, runtime tool-call policy, adoption matrix — FR-011 complete.
- Registry entry for the research file landed via TASK-207 batching (verified in documentation.yaml; docRegistry coverage test green).
