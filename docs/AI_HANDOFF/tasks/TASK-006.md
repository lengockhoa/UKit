# TASK-006 — DOC-006: remove stale adapter version prose + stale-version scan test

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007, §8 (scan rules + allowlist), §10 stale-version edges, §14.7 (templates/ukit/README.md folded in)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Remove stale `vX.Y.Z` literals from adapter doc surfaces — `## UKit v1.5.0 Shared Runtime` in `templates/.codex/README.md` (:83) and "for v1.5.0 features" in `templates/ukit/README.md` (:3) — mirroring the edits into the repo's rendered dev copies (`.codex/README.md`, `.ukit/README.md`), and add `tests/consistency/staleVersionProse.test.js` so adapter surfaces can never ship a stale literal again. Scope per roadmap: Codex + same-class adapter file; root `README.md` v1.3.1 is DOC-107 (NOT scanned).

## Target Files

- `templates/.codex/README.md` + `.codex/README.md` (one logical unit — template and rendered mirror must never diverge): heading → `## UKit Shared Runtime`; remove version-pinned framing inside that section (keep every Codex-specific mechanic bullet — path conventions `.codex/ukit/`, symlinked skills, codexContext compact target, helper-command policy). Mirror keeps its already-rendered `{{}}` values (`# @ngockhoale/ukit`, `Packs: core`, `Package manager: yarn`) — do NOT copy the template over it.
- `templates/ukit/README.md` + `.ukit/README.md` (one logical unit — same rule): `:3` reword to version-neutral (e.g. "shared UKit runtime state").
- `tests/consistency/staleVersionProse.test.js` (new).

## Progress

## Test Cases (REQUIRED — TDD: write the test first, RED on current v1.5.0, then fix)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | zero stale literals on adapter surfaces | scanning every file of any extension under registry-classified `templates/` doc surfaces (`class` ∈ {canonical,generated} entries — explicitly NOT `.md`-only; dir entries include all nested files) for `v\d+\.\d+\.\d+` outside `{{ }}` → 0 hits outside allowlist | live scan |
| 2 | edge (render-var exemption) | `{{ukit.version}}` passes | `templates/CLAUDE.md`/`templates/AGENTS.md` `## UKit v{{ukit.version}} Shared Runtime` does NOT trip the check — `v{{...}}` is excluded (assert fn-level on the literal string) | extractor unit case |
| 3 | edge (allowlist) | non-doc literal allowlisted with reason | `templates/.gitignore`, `templates/.claude/agents/code-reviewer.md`, `templates/.omp/agents/code-reviewer.md`, `templates/.claude/ukit/index/unic-gateway.mjs`, `templates/.omp/hooks/pre/ukit-bridge.js`, `templates/.omp/config.yml` sit in the allowlist map `{path: reason}` — empty reason fails; an `.md` allowlist entry MUST carry a written justification | allowlist const |
| 4 | edge (scope boundary) | excluded surfaces NOT scanned | `README.md` (v1.3.1 — DOC-107), `CHANGELOG.md`, `docs/archive/**` (incl. `docs/archive/releases/**`), `docs/WORKLOG.md` are never scanned — assert a planted literal in an excluded path does not fail | scope fn case |
| 5 | edge (negative) | planted stale literal detected | synthetic/allowlist-free path carrying `## UKit v9.9.9` → check reports it (fn-level — proves the test can fail) | synthetic case |
| 6 | edge (mirror sync) | rendered mirrors carry the same fix | `.codex/README.md` and `.ukit/README.md` contain zero `v1.5.0`/`vX.Y.Z` literals AND still hold their rendered header values (no `{{` remaining) | grep + diff checks |

## Test Files

- `tests/consistency/staleVersionProse.test.js` (new)

## Verification Commands

```bash
yarn test tests/consistency/staleVersionProse.test.js
grep -rn "v[0-9]\+\.[0-9]\+\.[0-9]\+" templates/.codex/README.md templates/ukit/README.md .codex/README.md .ukit/README.md   # → no hits
grep -n "{{" .codex/README.md .ukit/README.md                  # → no hits (mirrors keep rendered values)
grep -n "codex/ukit\|\.codex/skills\|compactTarget" templates/.codex/README.md   # mechanics retained
yarn test tests/consistency tests/integration/installPipeline.test.js   # parity neighbors green
yarn test                                                             # wave-boundary full suite
git status --porcelain                                                # only the five target files
```

(No lint/typecheck script exists in this repo — N/A.)

## Acceptance Criteria

- [ ] `templates/.codex/README.md` has no `v1.5.0`/version literal; `## UKit Shared Runtime` (or equivalent version-neutral) heading; ALL Codex-specific mechanics retained (`.codex/ukit/` paths, symlinked `.codex/skills`, `compact.codexContext.compactTarget=150` lines-not-tokens note, helper-command internal policy).
- [ ] `templates/ukit/README.md:3` version-neutral; `.codex/README.md` + `.ukit/README.md` mirrors updated in parallel (rendered `{{}}` values preserved — no raw `{{` left).
- [ ] `staleVersionProse.test.js` green; scan scope = all files (any extension) under registry-driven `templates/` `class` ∈ {canonical,generated} entries; `{{ }}` exempt; allowlist justified; excluded surfaces asserted.
- [ ] Root `README.md` v1.3.1 NOT touched (DOC-107 boundary) — and the test proves it isn't scanned.
- [ ] `yarn test` green incl. parity suites.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (reads `manifests/documentation.yaml` for the scanned-surface set)

## Interfaces

- Consumes: `manifests/documentation.yaml` (adapter/doc surface classification), `templates/.codex/README.md`, `templates/ukit/README.md`, rendered mirrors `.codex/README.md` + `.ukit/README.md`.
- Produces: de-staled adapter docs + `tests/consistency/staleVersionProse.test.js` — permanent guard consumed by `yarn test`.

---

## Discussion

(chưa có comment)

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet (unic-code — feature-implementer agent binding; deployment ID not introspectable in this harness)
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT: Agent terminated mid-run before report; orchestrator completed copy-back and verification in main tree. TDD evidence: test file committed first in milestone 1017105 alongside implementation (RED phase inferred — vitest run in main tree shows 9/9 GREEN post-copy-back).
Verification Output: `yarn test tests/consistency/staleVersionProse.test.js` → 1 file, 9 tests passed (main tree, post copy-back).
Status: PASS
Note: executor agent died before writing report; orchestrator verified and reported. .codex/.ukit mirrors copied separately (gitignored).

## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5 (unic-smart — code-reviewer agent binding; deployment ID not introspectable in this harness)
EXECUTOR_MODEL: claude-sonnet (unic-code — feature-implementer agent binding; deployment ID not introspectable in this harness)
VERIFICATION_RERUN: PASS (main tree: `yarn test tests/consistency/staleVersionProse.test.js` → 9/9 green; on-disk mirrors confirmed — `.codex/README.md:83` `## UKit Shared Runtime`, `.ukit/README.md:1` `# UKit Shared Runtime`, zero `v1.5.0`/`v1.3.x` literals in either; `.ukit/README.md` byte-identical to `templates/ukit/README.md`)

FINDINGS:
- critical: none
- important: none
- minor:
  - `STALE_RE = /v\d+\.\d+\.\d+/` requires the `v` prefix — a bare `1.5.0` literal (no `v`) in scanned prose would pass silently. Consistent with FR-007 vX.Y.Z wording, but the boundary is regex-defined, not spec-asserted.
  - Mirror-sync describe uses `it.runIf(fs.existsSync(...))` — on a tree without installed mirrors the tests skip silently rather than assert absence is expected; coverage is conditional by design (mirrors are gitignored).
  - `scanRepoFile` returns `[]` for a scanned path missing on disk — a deleted in-scope file yields vacuous pass in the main scan; only allowlisted paths get the existence check via the hygiene test.
- process flag: EXECUTOR_MODEL = `unknown` → model isolation cannot be positively confirmed (R2 "proceed but flag" lane applied); RED phase only inferred, not evidenced.

Notes: diff is exactly the stale-literal removal (2 lines across 2 templates) — Codex-specific mechanics (verify-context.mjs helper, internal-orchestration bullets) retained untouched; mirror divergence limited to rendered vars; test scope is genuinely all-extension (walkAll over canonical+generated registry `templates/` entries, explicit "NOT .md-only" comment) and negative control proves planted `v9.9.9`/`v1.5.0`/`v2.6.6` literals are caught; allowlist entries each carry a written justification and the hygiene test flags stale/existing-but-clean entries; scope boundary correctly excludes `README.md`/`CHANGELOG.md`/`docs/` (DOC-107 lane).

NEXT_STATUS_FOR_INDEX: done

<!-- model-note: EXECUTOR_MODEL/REVIEWER_MODEL declare the agent frontmatter binding tier (this harness does not introspect deployment model IDs); self-reported values preserved in report bodies above. -->
